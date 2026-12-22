import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import type {
  BatteryCandidate,
  EnergySavingComponents,
  GridTariffRowInput,
  LevySchedule,
  LoadProfile,
  TariffParams,
  TariffPricingInputs,
} from 'shared'
import { describe, expect, it } from 'vitest'

import type { BatterySimulationResult } from '../simulation/simulate'
import { computeBatterySavings } from './attribute'

/*
 * Vier Stunden (60 min, Faktor 1), Fahrplan vorgegeben: Stunde 1 entlädt 4 kW, Stunde 2 lädt 2 kW aus
 * dem Netz, Stunde 3 lädt 3 kW aus dem PV-Überschuss (weniger Einspeisung), Stunde 4 ruht.
 */
const START_MS = Date.parse('2026-01-14T23:00:00Z') // 15.01.2026 00:00 Ortszeit
const BEFORE_KW = [10, 10, -4, 10]
const AFTER_KW = [6, 12, -1, 10]
const SPOT_CT = [10, 4, 6, 12]
const MARKUP_CT = 1.5
const NETZ_CT = 6.98
const NETZVERLUST_CT = 0.7
const ELEKTRIZITAETSABGABE_CT = 0.82
const EAG_CT = 0.62
const GA = 0.07
const FEED_IN_CT = 5

const iso = (ms: number) => new Date(ms).toISOString()
const STEP_ONE_HOUR = 3_600_000

const lp: LoadProfile = {
  readings: BEFORE_KW.map((kw, i) => ({ ts: iso(START_MS + i * STEP_ONE_HOUR), gridPowerKw: kw })),
  intervalMinutes: 60,
  timezoneMeta: 'Europe/Vienna',
  source: 'net_signed',
}

const battery: BatteryCandidate = {
  id: 'test',
  name: 'Test',
  manufacturer: 'Test',
  class: 'commercial',
  usableCapacityKwh: 10,
  maxPowerKw: 5,
  roundTripEfficiency: 0.9,
  pricePerKwh: 350,
  inverterIncluded: true,
  requiresFoundation: false,
  controlType: 'dynamic',
}

const tariff: TariffParams = {
  billingModel: 'annual_max',
  minBillableKw: 0,
  leistungspreisEurPerKwYear: 0,
  energyPriceCtPerKwh: 20,
  einspeiseverguetungCtPerKwh: FEED_IN_CT,
}

const sim = {
  newBilledKw: 10,
  dispatch: { gridAfterKw: AFTER_KW },
} as unknown as BatterySimulationResult

function gridRow(netzFactor: number): GridTariffRowInput {
  return {
    validFrom: '2026-01-01',
    validUntil: null,
    netzverlustCtPerKwh: NETZVERLUST_CT * netzFactor,
    grundpreisAmount: 0,
    grundpreisUnit: 'eur_per_year',
    priceBasis: 'net',
    windows: [
      {
        label: 'normal',
        monthDayFrom: null,
        monthDayTo: null,
        timeFrom: '00:00:00',
        timeTo: '24:00:00',
        ctPerKwh: NETZ_CT * netzFactor,
      },
    ],
  }
}

const levies: LevySchedule = {
  periods: [
    {
      validFrom: '2026-01-01',
      validUntil: null,
      elektrizitaetsabgabeCtPerKwh: ELEKTRIZITAETSABGABE_CT,
      eagFoerderbeitragCtPerKwh: EAG_CT,
      eagFoerderbeitragGrundpreisAmount: 0,
      eagFoerderbeitragGrundpreisUnit: 'eur_per_year',
      eagPauschaleEurPerYear: 0,
      gebrauchsabgabeRate: GA,
    },
  ],
}

const pricing = (netzFactor = 1): TariffPricingInputs => ({
  gridTariffRows: [gridRow(netzFactor)],
  spotPrices: {
    prices: SPOT_CT.map((ct, h) => ({
      tsStart: iso(START_MS + h * STEP_ONE_HOUR),
      tsEnd: iso(START_MS + (h + 1) * STEP_ONE_HOUR),
      ctPerKwh: ct,
      priceBasis: 'net',
    })),
    complete: true,
    missingRanges: [],
  },
  levies,
  dynamicTariff: { markupCtPerKwh: MARKUP_CT, baseFeeEurPerMonth: 0 },
})

const sumOf = (c: EnergySavingComponents) =>
  c.energyPartPerYear + c.gridPartPerYear + c.leviesPartPerYear + c.feedInPartPerYear

describe('energySavingComponents — Handrechnung', () => {
  it('teilt die Energie-Ersparnis in Energie, Netz, Abgaben und Einspeisung', () => {
    const s = computeBatterySavings(lp, battery, tariff, sim, pricing(), levies)
    expect(s.energySavingBasis).toBe('full_price')
    expect(s.annualizationFactor).toBe(1)
    const c = s.energySavingComponents

    // Bezug ohne − mit Speicher: +4 kWh (Stunde 1, Börse 10), −2 kWh (Stunde 2, Börse 4).
    // Energie: (4 × (10 + 1,5) − 2 × (4 + 1,5)) × 1,07 / 100 = 0,3745 €
    expect(c.energyPartPerYear).toBeCloseTo(0.3745, 12)
    // Netz: (4 − 2) × (6,98 + 0,7) × 1,07 / 100 = 0,164352 €
    expect(c.gridPartPerYear).toBeCloseTo(0.164352, 12)
    // Abgaben: (4 − 2) × (0,82 + 0,62) / 100 = 0,0288 € — hier unabhängig gerechnet, im Ergebnis der Rest.
    expect(Math.abs(c.leviesPartPerYear - 0.0288)).toBeLessThan(1e-6)
    // Einspeisung: 3 kWh weniger eingespeist × 5 ct = −0,15 €
    expect(c.feedInPartPerYear).toBeCloseTo(-0.15, 12)
    expect(s.energySavingPerYear).toBeCloseTo(0.417652, 12)
    expect(Math.abs(sumOf(c) - s.energySavingPerYear)).toBeLessThan(1e-12)
  })

  it('Netzentgelt verdoppelt bei festem Fahrplan: nur der Netz-Teil ändert sich, genau aufs Doppelte', () => {
    const einfach = computeBatterySavings(
      lp,
      battery,
      tariff,
      sim,
      pricing(1),
      levies,
    ).energySavingComponents
    const doppelt = computeBatterySavings(
      lp,
      battery,
      tariff,
      sim,
      pricing(2),
      levies,
    ).energySavingComponents
    expect(doppelt.gridPartPerYear).toBeCloseTo(2 * einfach.gridPartPerYear, 12)
    expect(doppelt.energyPartPerYear).toBe(einfach.energyPartPerYear)
    expect(doppelt.feedInPartPerYear).toBe(einfach.feedInPartPerYear)
    expect(doppelt.leviesPartPerYear).toBeCloseTo(einfach.leviesPartPerYear, 12)
  })

  it('ohne Preisdaten (`energy_price_only`): alles in Energie und Einspeisung, Netz und Abgaben exakt 0', () => {
    const s = computeBatterySavings(lp, battery, tariff, sim, undefined, levies)
    expect(s.energySavingBasis).toBe('energy_price_only')
    const c = s.energySavingComponents
    expect(c.gridPartPerYear).toBe(0)
    expect(c.leviesPartPerYear).toBe(0)
    // (4 − 2) × 20 ct = 0,40 € Energie, −0,15 € Einspeisung.
    expect(c.energyPartPerYear).toBeCloseTo(0.4, 12)
    expect(c.feedInPartPerYear).toBeCloseTo(-0.15, 12)
  })
})

/** Jedes Objekt mit `energySavingComponents` neben `energySavingPerYear`, rekursiv. */
function componentHolders(
  node: unknown,
  out: Array<{ energySavingPerYear: number; energySavingComponents: EnergySavingComponents }> = [],
) {
  if (node === null || typeof node !== 'object') return out
  const rec = node as Record<string, unknown>
  if (rec.energySavingComponents && typeof rec.energySavingPerYear === 'number') {
    out.push(rec as never)
  }
  for (const value of Object.values(rec)) componentHolders(value, out)
  return out
}

const GOLDEN_DIRS = [
  path.resolve(import.meta.dirname, '../../test/golden'),
  path.resolve(import.meta.dirname, '../../../extractors/test/golden'),
]

describe('energySavingComponents — Summe in allen Golden-Fällen', () => {
  const files = GOLDEN_DIRS.flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.startsWith('expected') || /\/expected[^/]*\.json$/.test(f))
      .map((f) => path.join(dir, f)),
  )

  it('findet alle acht Golden-Dateien', () => {
    expect(files).toHaveLength(8)
  })

  it.each(files.map((f) => [path.relative(path.resolve(import.meta.dirname, '../../..'), f), f]))(
    '%s: Energie + Netz + Abgaben + Einspeisung = energySavingPerYear',
    (_name, file) => {
      const holders = componentHolders(JSON.parse(readFileSync(file, 'utf8')))
      expect(holders.length).toBeGreaterThan(0)
      for (const h of holders) {
        expect(Math.abs(sumOf(h.energySavingComponents) - h.energySavingPerYear)).toBeLessThan(1e-9)
      }
    },
  )
})
