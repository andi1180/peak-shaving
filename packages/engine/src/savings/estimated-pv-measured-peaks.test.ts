import { readFileSync } from 'node:fs'

import {
  buildLevySchedule,
  type AnalysisResult,
  type BatteryCandidate,
  type LoadProfile,
  type TariffParams,
  type TariffPricingInputs,
} from 'shared'
import { describe, expect, it } from 'vitest'

import { computeAnalysis, type ComputeAnalysisOptions } from '../compute-analysis'
import { applyEstimatedPv } from '../pv-generation'
import { peakConstraints } from '../simulation/peak-constraints'
import { simulateBattery } from '../simulation/simulate'
import {
  middayPeakLoad,
  PEAK_DEVICES,
  STATIC_DEVICE,
  syntheticPvKw,
} from './__fixtures__/midday-peak-load'

/**
 * Modus `estimatedPvPeakMode: 'measured_peaks'` (`simulation/peak-mode.ts`): die geschätzte PV darf
 * eine abgerechnete Spitze nie senken. Alle Lastgänge und PV-Reihen hier sind synthetisch.
 */

const tariff: TariffParams = {
  billingModel: 'monthly_max_sum',
  leistungspreisEurPerKwYear: 82.92,
  minBillableKw: 0,
  energyPriceCtPerKwh: 25,
  energyPriceNightCtPerKwh: 12,
  einspeiseverguetungCtPerKwh: 8,
}

// NE 6: der EAG-Förderbeitrag hängt dort an der abgerechneten Leistung.
const levies = buildLevySchedule('wiener_netze', 6, '2025-01-05', '2025-12-31', null, {
  category: 'gewerbe',
  postalCode: null,
})
const pricing: TariffPricingInputs = {
  ...(JSON.parse(
    readFileSync(new URL('../../test/golden/baeckerei/tariff-pricing.json', import.meta.url), 'utf8'),
  ) as TariffPricingInputs),
  levies,
}

const measured = middayPeakLoad(120)
const net = applyEstimatedPv(measured, syntheticPvKw(measured, 120))
const CATALOG: BatteryCandidate[] = [...PEAK_DEVICES, STATIC_DEVICE]
const MEASURED_PEAKS: ComputeAnalysisOptions = {
  estimatedPvPeakMode: 'measured_peaks',
  measuredLoad: measured,
}

function analyze(
  profile: LoadProfile,
  options?: ComputeAnalysisOptions,
  withPricing = true,
): AnalysisResult {
  return computeAnalysis(
    {
      tariff,
      ...(withPricing ? { tariffPricing: pricing } : {}),
      levies,
      pv: null,
      load: {
        fileName: 'synthetisch.csv',
        profile,
        dataQuality: { warnings: [] } as unknown as AnalysisResult['dataQuality'],
      },
    },
    10,
    CATALOG,
    options,
  )
}

const entryOf = (result: AnalysisResult, id: string) =>
  result.perBattery.find((e) => e.battery.id === id)!

/** Verletzungen von Schwelle und Reserve, gemessen an den Schranken des gemessenen Lastgangs. */
function violations(load: LoadProfile, pvKw: number[], battery: BatteryCandidate) {
  const netLoad = applyEstimatedPv(load, pvKw)
  const { capForInterval, socFloorKwh } = peakConstraints(netLoad, battery, tariff, undefined, load)
  const { dispatch } = simulateBattery(
    netLoad,
    battery,
    tariff,
    undefined,
    undefined,
    undefined,
    load,
  )
  return {
    overCap: dispatch.gridAfterKw.filter((kw, i) => kw > capForInterval[i]! + 1e-6).length,
    belowReserve: dispatch.socKwh.filter((soc, i) => soc < (socFloorKwh[i + 1] ?? 0) - 1e-6).length,
  }
}

describe('Modus fehlt oder `blocked` — nichts ändert sich', () => {
  it.each([
    ['mit geschätzter PV', net],
    ['ohne PV', measured],
  ])('%s: tief gleich, ohne Kennzeichnung', (_, profile) => {
    const without = analyze(profile)
    expect(analyze(profile, { estimatedPvPeakMode: 'blocked' })).toEqual(without)
    expect(without.assumptions).not.toHaveProperty('estimatedPvPeakMode')
  })
})

describe('Modus `measured_peaks` mit geschätzter PV', () => {
  it.each([
    ['mit Preiskurve', true],
    ['ohne Preisdaten', false],
  ])('⚠ Kern-Invariante (%s): Spitzen-Ersparnis wie auf dem gemessenen Lastgang ohne PV', (_, withPricing) => {
    const withoutPv = analyze(measured, undefined, withPricing)
    const withPv = analyze(net, MEASURED_PEAKS, withPricing)

    expect(withPv.current).toEqual(withoutPv.current)
    expect(withPv.peaks).toEqual(withoutPv.peaks)
    expect(withPv.assumptions.estimatedPvPeakMode).toBe('measured_peaks')
    for (const { id } of CATALOG) {
      const a = entryOf(withoutPv, id)
      const b = entryOf(withPv, id)
      expect(b.newBilledKw).toBeCloseTo(a.newBilledKw, 6)
      expect(b.leistungspreisSavingPerYear).toBeCloseTo(a.leistungspreisSavingPerYear, 6)
      expect(b.eagDemandSavingPerYear ?? 0).toBeCloseTo(a.eagDemandSavingPerYear ?? 0, 6)
    }
    // Gegenprobe: hier wird wirklich gekappt, die Gleichheit ist nicht 0 = 0.
    for (const { id } of PEAK_DEVICES) {
      expect(entryOf(withPv, id).leistungspreisSavingPerYear).toBeGreaterThan(100)
      expect(entryOf(withPv, id).eagDemandSavingPerYear).toBeGreaterThan(10)
    }
  })

  it('die Energie-Ersparnis ist nie höher als im Modus `blocked` (die Reserve bindet Kapazität)', () => {
    const blocked = analyze(net)
    const active = analyze(net, MEASURED_PEAKS)
    for (const { id } of PEAK_DEVICES) {
      expect(entryOf(blocked, id).leistungspreisSavingPerYear).toBe(0)
      expect(entryOf(active, id).energySavingPerYear).toBeLessThanOrEqual(
        entryOf(blocked, id).energySavingPerYear,
      )
    }
  })

  it('verlangt den gemessenen Lastgang mit denselben Zeitstempeln', () => {
    expect(() => analyze(net, { estimatedPvPeakMode: 'measured_peaks' })).toThrow(/gemessenen Lastgang/)
    expect(() => analyze(net, { ...MEASURED_PEAKS, measuredLoad: middayPeakLoad(60) })).toThrow(
      /Zeitstempel/,
    )
  })
})

/*
 * `it.fails` = bekannter, offener Befund: im PV-Überschuss lädt der Dispatch nur aus dem Überschuss
 * (Schritt 3) und nie aus dem Netz nach, die Reserve rechnet dort aber mit Netz-Nachladen. Die Tests
 * schlagen um, sobald das behoben ist — dann `.fails` entfernen.
 */
describe('Schwelle und Reserve im Fahrplan auf dem Netto-Lastgang', () => {
  const load = middayPeakLoad()
  const pvKw = syntheticPvKw(load, 120)

  it('Mittagsspitzen: der Netzbezug überschreitet die Schwelle nie', () => {
    for (const battery of PEAK_DEVICES) expect(violations(load, pvKw, battery).overCap).toBe(0)
  })

  it.fails('OFFEN: Mittagsspitzen — der Ladezustand bleibt über der Reserve', () => {
    for (const battery of PEAK_DEVICES) expect(violations(load, pvKw, battery).belowReserve).toBe(0)
  })

  it.fails('OFFEN: Abendspitze nach knappem PV-Überschuss — der Netzbezug hält die Schwelle', () => {
    const hourOf = (i: number) => (i % 96) / 4
    const evening: LoadProfile = {
      ...measured,
      readings: measured.readings.map((r, i) => ({
        ts: r.ts,
        gridPowerKw: hourOf(i) >= 17 && hourOf(i) < 18 ? 100 : 10,
      })),
    }
    const slightSurplus = evening.readings.map((_, i) =>
      hourOf(i) >= 7 && hourOf(i) < 17 ? 10.5 : 0,
    )
    for (const battery of PEAK_DEVICES) {
      expect(violations(evening, slightSurplus, battery).overCap).toBe(0)
    }
  })
})

describe('bestehende PV (gemessene Einspeisung, nicht geschätzt)', () => {
  it('rechnet in jedem Modus gleich', () => {
    const { pvSource: _, ...existingPv } = net
    const reference = analyze(existingPv)
    expect(analyze(existingPv, MEASURED_PEAKS)).toEqual(reference)
    expect(entryOf(reference, PEAK_DEVICES[0]!.id).leistungspreisSavingPerYear).toBeGreaterThan(0)
  })
})
