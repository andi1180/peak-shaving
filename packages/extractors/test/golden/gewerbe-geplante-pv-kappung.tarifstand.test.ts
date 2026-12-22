import { readFileSync } from 'node:fs'
import {
  buildLevySchedule,
  type GridTariffRowInput,
  type LevyPeriodInput,
  type LevySchedule,
} from 'shared'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import type {
  MeteringPointAnalysisRun,
  TariffPricingRequest,
} from '../../src/analysis/run-from-draft'
import { buildGeneratedPvSeriesFile } from '../../src/pv-reference/generated-series'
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
 * Gewählter Tarifstand (`ratesAsOfDate`) auf dem Golden-Fall „Gewerbe, geplante PV mit Kappung".
 * Alle Sätze für 2027 sind synthetisch und gelten nur hier.
 */

const DIR = new URL('./gewerbe-geplante-pv-kappung/', import.meta.url)
const TIMEOUT_MS = 180_000

const csv = buildLoadProfileCsv()
const spotPrices = buildSpotPrices()
const levies = JSON.parse(readFileSync(new URL('levies.json', DIR), 'utf8')) as LevySchedule
const DRAFT = { ...PLANNED_PV_DRAFT, estimatedPvPeakMode: 'measured_peaks' }

/** Ein einziger Abgabenzeitraum über das ganze Fenster (Sätze des 2026er Zeitraums). */
const SINGLE_LEVY: LevySchedule = {
  periods: [{ ...levies.periods[1]!, validFrom: '2025-01-01', validUntil: null }],
}

/** Synthetische Netzentgelt-Zeile 2027: 55 €/kW·a, 1,8 ct Arbeitspreis, 0,25 ct Netzverlust, kein Messpreis. */
const ROW_2027: GridTariffRowInput = {
  validFrom: '2027-01-01',
  validUntil: null,
  netzverlustCtPerKwh: 0.25,
  grundpreisAmount: 55,
  grundpreisUnit: 'eur_per_kw_year',
  priceBasis: 'net',
  windows: [{ ...GRID_TARIFF_ROWS[0]!.windows[0]!, ctPerKwh: 1.8 }],
}
const ROWS_UNTIL_2026: GridTariffRowInput[] = [
  { ...GRID_TARIFF_ROWS[0]!, validUntil: '2026-12-31' },
]

/** Synthetische Abgaben 2027: Elektrizitätsabgabe 1,5 ct, alles andere 0. */
const LEVY_2027: LevyPeriodInput = {
  validFrom: '2027-01-01',
  validUntil: '2027-12-31',
  elektrizitaetsabgabeCtPerKwh: 1.5,
  eagFoerderbeitragCtPerKwh: 0,
  eagFoerderbeitragGrundpreisAmount: 0,
  eagFoerderbeitragGrundpreisUnit: 'eur_per_kw_year',
  eagPauschaleEurPerYear: 0,
  gebrauchsabgabeRate: 0,
}

type Pricing = { gridTariffRows: GridTariffRowInput[]; levies: LevySchedule }

async function run(
  draft: Record<string, unknown>,
  pvJson: string,
  pricing: Pricing | null,
  requests: TariffPricingRequest[] = [],
): Promise<MeteringPointAnalysisRun> {
  const { runAnalysisFromMeteringPointDraft } = await import('../../src/analysis/run-from-draft')
  return runAnalysisFromMeteringPointDraft(
    'zaehlpunkt',
    {
      batteryCatalog: BATTERY_CATALOG,
      readMeteringPoint: async () => ({ draft, sourceDocumentId: 'lastgang' }),
      readDocument: async (id) => ({
        bytes: new TextEncoder().encode(id === 'lastgang' ? csv : pvJson).buffer as ArrayBuffer,
        filename: id === 'lastgang' ? 'lastgang.csv' : 'pv-erzeugung.json',
      }),
      ...(pricing === null
        ? {}
        : {
            fetchTariffPricing: async (request: TariffPricingRequest) => {
              requests.push(request)
              return { ...pricing, spotPrices }
            },
          }),
    },
    { category: 'gewerbe' },
  )
}

const releaseEventLoop = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Ergebnis ohne die zwei Stellen, an denen der gewählte Stand stehen darf. */
function withoutRatesAsOf(result: MeteringPointAnalysisRun['result']) {
  const { ratesAsOf: _info, annualScenario, ...rest } = result
  if (!annualScenario) return rest
  const { ratesAsOf: _date, ...scenario } = annualScenario
  return { ...rest, annualScenario: scenario }
}

describe('Gewählter Tarifstand — Gewerbe, geplante PV mit Kappung', () => {
  let pvJson: string

  beforeAll(async () => {
    const withoutPv = await run(BASE_DRAFT, '', { gridTariffRows: GRID_TARIFF_ROWS, levies })
    pvJson = buildGeneratedPvSeriesFile({
      hourlySeries: buildPvHourlySeries(),
      timestamps: withoutPv.loadProfile.readings.map((r) => r.ts),
      weatherYears: { from: 2014, to: 2023 },
      smoothingOptimismPercent: 4.9,
    }).text
  }, TIMEOUT_MS)

  it(
    'V2: Stand im Fenster bei einem Abgabenzeitraum = Lauf ohne Stand, bis auf die Datumsangaben',
    async () => {
      const pricing = { gridTariffRows: GRID_TARIFF_ROWS, levies: SINGLE_LEVY }
      const plain = await run(DRAFT, pvJson, pricing)
      await releaseEventLoop()
      const chosen = await run({ ...DRAFT, ratesAsOfDate: '2026-06-01' }, pvJson, pricing)

      expect(chosen.result.ratesAsOf).toEqual({
        date: '2026-06-01',
        demandPriceEurPerKwYear: 66,
        draftDemandPriceEurPerKwYear: 66,
      })
      // Ein volles Messjahr hat keine Jahres-Hochrechnung; die Ausnahme greift dort nicht.
      expect(chosen.result.annualScenario).toBeUndefined()
      expect(plain.result).not.toHaveProperty('ratesAsOf')
      expect(JSON.parse(JSON.stringify(withoutRatesAsOf(chosen.result)))).toEqual(
        JSON.parse(JSON.stringify(withoutRatesAsOf(plain.result))),
      )
    },
    TIMEOUT_MS,
  )

  it(
    'V3: Stand 01.01.2027 rechnet Netz, Abgaben und Leistungspreis aus 2027',
    async () => {
      const requests: TariffPricingRequest[] = []
      const { result } = await run(
        { ...DRAFT, ratesAsOfDate: '2027-01-01' },
        pvJson,
        {
          gridTariffRows: [...ROWS_UNTIL_2026, ROW_2027],
          levies: { periods: [...levies.periods, LEVY_2027] },
        },
        requests,
      )
      expect(requests.length).toBeGreaterThan(0)
      expect(requests.every((r) => r.ratesAsOf === '2027-01-01')).toBe(true)

      expect(result.ratesAsOf).toEqual({
        date: '2027-01-01',
        demandPriceEurPerKwYear: 55,
        draftDemandPriceEurPerKwYear: 66,
      })

      const costs = result.annualCosts!
      expect(costs.demand.gridCostPerYear).toBeCloseTo(7517.92, 2)
      expect(costs.demand.leviesCostPerYear).toBeCloseTo(0, 2)
      const own = costs.ways.own!
      expect(own.energyCostPerYear).toBeCloseTo(26739.65, 2)
      expect(own.gridCostPerYear).toBeCloseTo(3899.93, 2)
      expect(own.leviesCostPerYear).toBeCloseTo(2853.61, 2)
      expect(own.feedInCostPerYear).toBeCloseTo(-1462.3, 2)
      expect(own.totalCostPerYear).toBeCloseTo(32030.9, 2)

      const saving = (id: string) =>
        result.perBattery.find((e) => e.battery.id === id)!.leistungspreisSavingPerYear
      expect(saving('synthetisch-30-15')).toBeCloseTo(825, 2)
      expect(saving('synthetisch-60-30')).toBeCloseTo(1650, 2)
      expect(saving('synthetisch-100-50')).toBeCloseTo(2750, 2)
      expect(saving('synthetisch-200-100')).toBeCloseTo(4274.73, 2)

      expect(result.plannedPvValue!.annual!.valueEur).toBeCloseTo(22640.04, 2)
      const parts = result.plannedPvValue!.annualValueComponents!
      expect(parts.energyPartPerYear).toBeCloseTo(16889.03, 2)
      expect(parts.gridPartPerYear).toBeCloseTo(2476.58, 2)
      expect(parts.leviesPartPerYear).toBeCloseTo(1812.13, 2)
      expect(parts.feedInPartPerYear).toBeCloseTo(1462.3, 2)
    },
    TIMEOUT_MS,
  )

  describe('V4: benannter Abbruch vor der Rechnung', () => {
    const errorOf = (promise: Promise<unknown>) =>
      promise.then(
        () => null,
        (error: Error & { reason?: string }) => ({ reason: error.reason, message: error.message }),
      )

    it('Netzentgelt-Zeile fehlt am Stichtag', async () => {
      const error = await errorOf(
        run({ ...DRAFT, ratesAsOfDate: '2027-01-01' }, pvJson, {
          gridTariffRows: ROWS_UNTIL_2026,
          levies: { periods: [...levies.periods, LEVY_2027] },
        }),
      )
      expect(error).toEqual({
        reason: 'rates_as_of_unavailable',
        message: 'Tarifstand 01.01.2027: Die Netzentgelt-Zeile ist noch nicht gepflegt.',
      })
    })

    it('Abgabenzeitraum fehlt am Stichtag', async () => {
      const farAway = buildLevySchedule('netz_noe', 6, '2099-01-01', '2099-01-01', null, {
        category: 'gewerbe',
        postalCode: null,
      })
      const error = await errorOf(
        run({ ...DRAFT, ratesAsOfDate: '2099-01-01' }, pvJson, {
          gridTariffRows: GRID_TARIFF_ROWS,
          levies: farAway,
        }),
      )
      expect(error).toEqual({
        reason: 'rates_as_of_unavailable',
        message: 'Tarifstand 01.01.2099: Abgabensätze sind noch nicht gepflegt.',
      })
    })

    it('kein Preis-Port gesetzt', async () => {
      const error = await errorOf(run({ ...DRAFT, ratesAsOfDate: '2027-01-01' }, pvJson, null))
      expect(error?.reason).toBe('rates_as_of_unavailable')
      expect(error?.message).toMatch(/^Tarifstand 01\.01\.2027: /)
    })

    it('kein gültiges Datum im Entwurf', async () => {
      const error = await errorOf(
        run({ ...DRAFT, ratesAsOfDate: '2027-02-30' }, pvJson, {
          gridTariffRows: GRID_TARIFF_ROWS,
          levies,
        }),
      )
      expect(error?.reason).toBe('rates_as_of_invalid')
    })

    it('Netzentgelt-Zeile nicht netto gepflegt', async () => {
      const error = await errorOf(
        run({ ...DRAFT, ratesAsOfDate: '2027-01-01' }, pvJson, {
          gridTariffRows: [...ROWS_UNTIL_2026, { ...ROW_2027, priceBasis: 'gross' }],
          levies: { periods: [...levies.periods, LEVY_2027] },
        }),
      )
      expect(error?.reason).toBe('rates_as_of_price_basis')
    })
  })
})
