import { readFileSync } from 'node:fs'
import { mapDraftToTariffParams, simulateBattery } from 'engine'
import { AWATTAR_HOURLY_AT_DYNAMIC, sumCovered, type LevySchedule } from 'shared'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { MeteringPointAnalysisRun } from '../../src/analysis/run-from-draft'
import { buildGeneratedPvSeriesFile } from '../../src/pv-reference/generated-series'
import { expectGolden } from './expect-golden'
import {
  BASE_DRAFT,
  BATTERY_CATALOG,
  buildLoadProfileCsv,
  buildPvHourlySeries,
  buildSpotPrices,
  GRID_TARIFF_ROWS,
  PLANNED_PV_DRAFT,
} from './gewerbe-geplante-pv-kappung/fixture'

vi.mock('server-only', () => ({}))

/**
 * Golden File — Gewerbe NE 6 mit geplanter PV und Spitzenkappung über den Wizard-Pfad, synthetisch.
 * Zwei Läufe desselben Entwurfs: mit `estimatedPvPeakMode: 'measured_peaks'` und ohne den Schlüssel.
 * Herkunft und Kennzahlen: `gewerbe-geplante-pv-kappung/README.md`.
 */

const DIR = new URL('./gewerbe-geplante-pv-kappung/', import.meta.url)
const TIMEOUT_MS = 120_000

const csv = buildLoadProfileCsv()
const spotPrices = buildSpotPrices()
const levies = JSON.parse(readFileSync(new URL('levies.json', DIR), 'utf8')) as LevySchedule

async function run(
  draft: Record<string, unknown>,
  pvJson = '',
  batteryCatalog = BATTERY_CATALOG,
  dynamicTariff?: typeof AWATTAR_HOURLY_AT_DYNAMIC,
): Promise<MeteringPointAnalysisRun> {
  const { runAnalysisFromMeteringPointDraft } = await import('../../src/analysis/run-from-draft')
  return runAnalysisFromMeteringPointDraft(
    'zaehlpunkt',
    {
      batteryCatalog,
      readMeteringPoint: async () => ({ draft, sourceDocumentId: 'lastgang' }),
      readDocument: async (id) => ({
        bytes: new TextEncoder().encode(id === 'lastgang' ? csv : pvJson).buffer as ArrayBuffer,
        filename: id === 'lastgang' ? 'lastgang.csv' : 'pv-erzeugung.json',
      }),
      fetchTariffPricing: async () => ({
        gridTariffRows: GRID_TARIFF_ROWS,
        spotPrices,
        levies,
        ...(dynamicTariff ? { dynamicTariff } : {}),
      }),
    },
    { category: 'gewerbe' },
  )
}

const goldenValue = ({
  result,
  estimatedPvMetadata,
  gridProfileContainsPv,
}: MeteringPointAnalysisRun) => ({
  result,
  estimatedPvMetadata,
  gridProfileContainsPv,
})

/** Lange Rechenstrecken am Stück lassen den vitest-Worker in CI mit „onTaskUpdate" ablaufen. */
const releaseEventLoop = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('Golden File — Gewerbe, geplante PV mit Spitzenkappung', () => {
  let withoutPv: MeteringPointAnalysisRun
  let measuredPeaks: MeteringPointAnalysisRun
  let blocked: MeteringPointAnalysisRun
  let pvJson: string

  beforeAll(async () => {
    withoutPv = await run(BASE_DRAFT)
    await releaseEventLoop()
    pvJson = buildGeneratedPvSeriesFile({
      hourlySeries: buildPvHourlySeries(),
      timestamps: withoutPv.loadProfile.readings.map((r) => r.ts),
      weatherYears: { from: 2014, to: 2023 },
      smoothingOptimismPercent: 4.9,
    }).text
    measuredPeaks = await run(
      { ...PLANNED_PV_DRAFT, estimatedPvPeakMode: 'measured_peaks' },
      pvJson,
    )
    await releaseEventLoop()
    blocked = await run(PLANNED_PV_DRAFT, pvJson)
  }, TIMEOUT_MS)
  afterEach(releaseEventLoop)

  it('Entwurf mit `measured_peaks`: exakt das eingefrorene Ergebnis', () => {
    expectGolden(new URL('expected-measured-peaks.json', DIR), goldenValue(measuredPeaks))
  })

  it('derselbe Entwurf ohne Schlüssel (`blocked`): exakt das eingefrorene Ergebnis', () => {
    expectGolden(new URL('expected-blocked.json', DIR), goldenValue(blocked))
  })

  it('⚠ Pessimismus-Regel: Leistungs-Ersparnis je Gerät wie ohne PV, im Lauf `blocked` 0', () => {
    expect(measuredPeaks.loadProfile.pvSource).toBe('estimated')
    expect(measuredPeaks.result.assumptions.estimatedPvPeakMode).toBe('measured_peaks')
    expect(measuredPeaks.result.current.billedKw).toBe(withoutPv.result.current.billedKw)

    const entryOf = ({ result }: MeteringPointAnalysisRun, id: string) =>
      result.perBattery.find((e) => e.battery.id === id)!
    for (const { id } of BATTERY_CATALOG) {
      const plain = entryOf(withoutPv, id)
      const active = entryOf(measuredPeaks, id)
      expect(active.leistungspreisSavingPerYear).toBeCloseTo(plain.leistungspreisSavingPerYear, 8)
      expect(active.eagDemandSavingPerYear).toBeCloseTo(plain.eagDemandSavingPerYear!, 8)
      // Gegenprobe: die Gleichheit ist nicht 0 = 0.
      expect(plain.leistungspreisSavingPerYear).toBeGreaterThan(100)
      expect(plain.eagDemandSavingPerYear).toBeGreaterThan(10)
      expect(entryOf(blocked, id).leistungspreisSavingPerYear).toBe(0)
      expect(entryOf(blocked, id).eagDemandSavingPerYear ?? 0).toBe(0)
    }
  })

  it.each([
    ['synthetisch-100-50', 3300.0, 271.54],
    ['synthetisch-200-100', 5129.67, 422.1],
    ['synthetisch-60-30', 1980.0, 162.93],
  ])(
    '%s: Schwelle und Reserve halten, Wert der Ladesteuerung ≤ Obergrenze',
    async (id, demandEur, eagEur) => {
      const battery = BATTERY_CATALOG.find((b) => b.id === id)!
      const draft = { ...PLANNED_PV_DRAFT, estimatedPvPeakMode: 'measured_peaks' }
      const { result, loadProfile, measuredLoadProfile } = await run(draft, pvJson, [battery])

      expect(result.perBattery[0]!.leistungspreisSavingPerYear).toBeCloseTo(demandEur, 2)
      expect(result.perBattery[0]!.eagDemandSavingPerYear).toBeCloseTo(eagEur, 2)

      const status = result.tariffOptimization
      const months = status?.computable === true ? status.monthlyComparison! : undefined
      const uncontrolledEur = sumCovered(months!.spotWithoutControlEur)
      expect(uncontrolledEur - sumCovered(months!.spotWithBatteryHindsightEur!)).toBeGreaterThan(
        uncontrolledEur - sumCovered(months!.spotWithBatteryEur!),
      )

      const { dispatch, capForInterval, socFloorKwh } = simulateBattery(
        loadProfile,
        battery,
        mapDraftToTariffParams(draft, { category: 'gewerbe' }),
        undefined,
        { gridTariffRows: GRID_TARIFF_ROWS, spotPrices, levies },
        undefined,
        measuredLoadProfile,
      )
      expect(capForInterval.every(Number.isFinite)).toBe(true)
      expect(dispatch.gridAfterKw.filter((kw, i) => kw > capForInterval[i]! + 1e-6)).toHaveLength(0)
      expect(
        dispatch.socKwh.filter((soc, i) => soc < (socFloorKwh[i + 1] ?? 0) - 1e-6),
      ).toHaveLength(0)
    },
  )

  it('günstiger Vergleichstarif: Speicher am Festpreis, gemessen am besten Weg ohne Speicher', async () => {
    const { result } = await run(
      {
        ...PLANNED_PV_DRAFT,
        estimatedPvPeakMode: 'measured_peaks',
        energyPriceCtPerKwh: 8,
        supplierSurchargeCtPerKwh: 2.35,
        tariffComparisonProviderName: 'Synthetik Energie',
        tariffComparisonEnergyPriceCtPerKwh: 7,
        tariffComparisonBaseFeeEurPerMonth: 12,
        tariffComparisonPriceBasis: 'net',
      },
      pvJson,
      BATTERY_CATALOG,
      AWATTAR_HOURLY_AT_DYNAMIC,
    )
    const top = result.perBattery[0]!
    expect(top).toMatchObject({ storagePath: 'fixed', fixedTariffSide: 'comparison' })
    expect(result.recommendation!.batteryId).toBe(top.battery.id)

    const status = result.tariffOptimization
    const months = status?.computable === true ? status.monthlyComparison! : undefined
    const own = sumCovered(months!.currentTariffEur!)
    const comparison = sumCovered(months!.comparisonTariffEur!)
    expect(top.bestWithoutStorage).toEqual({ side: 'comparison', costPerYearEur: comparison })

    // bester Weg ohne Speicher − Kosten mit Speicher am Festpreis = Kappung + Energie des Speichers.
    const path = result.recommendedFixedPath!
    expect(path.peakShavingSavingPerYear).toBeCloseTo(3571.54, 2)
    expect(path.energySavingPerYear).toBeCloseTo(497.26, 2)
    expect(top.savingVsBestWithoutStoragePerYear).toBeCloseTo(
      comparison - path.costWithStoragePerYearEur,
      8,
    )
    expect(top.savingVsBestWithoutStoragePerYear).toBeCloseTo(4068.8, 2)
    // Der Tarifwechsel (Ist − Vergleich) steckt nicht darin; gegen „heute" kommt er dazu.
    expect(own - comparison).toBeCloseTo(6373.06, 2)
    expect(own - path.costWithStoragePerYearEur).toBeCloseTo(10441.86, 2)
  }, TIMEOUT_MS)
})
