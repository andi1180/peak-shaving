import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type {
  AnalysisResult,
  EnergySavingComponents,
  GridTariffRowInput,
  LevySchedule,
  LoadProfile,
  TariffParams,
  TariffPricingInputs,
  WayCostComponents,
} from 'shared'

import { annualCostsOf } from '../src/savings/annual-costs'
import {
  buildMonthlyTariffComparison,
  buildMonthlyTariffComparisonWithParts,
} from '../src/simulation/monthly-tariff-comparison'

const EPS = 1e-6
const STEP_MS = 15 * 60 * 1000

/** Vier Viertelstunden am 10.03.2026, 11:00 Ortszeit: 2,5 + 5 kWh Bezug, 2 kWh Einspeisung. */
const LOAD: LoadProfile = {
  readings: [10, 20, -8, 0].map((kw, i) => ({
    ts: new Date(Date.parse('2026-03-10T10:00:00Z') + i * STEP_MS).toISOString(),
    gridPowerKw: kw,
  })),
  intervalMinutes: 15,
  timezoneMeta: 'Europe/Vienna',
  source: 'import_only',
}

const ROW: GridTariffRowInput = {
  validFrom: '2026-01-01',
  validUntil: null,
  netzverlustCtPerKwh: 0.5,
  priceBasis: 'net',
  grundpreisAmount: 36.5,
  grundpreisUnit: 'eur_per_year',
  messpreisAmount: 3.1,
  messpreisUnit: 'eur_per_month',
  windows: [
    { label: 'normal', monthDayFrom: null, monthDayTo: null, timeFrom: '00:00:00', timeTo: '24:00:00', ctPerKwh: 4 },
  ],
}

const LEVIES: LevySchedule = {
  periods: [
    {
      validFrom: '2026-01-01',
      validUntil: null,
      elektrizitaetsabgabeCtPerKwh: 1.5,
      eagFoerderbeitragCtPerKwh: 0.8,
      eagFoerderbeitragGrundpreisAmount: 7.3,
      eagFoerderbeitragGrundpreisUnit: 'eur_per_year',
      eagPauschaleEurPerYear: 36.5,
      gebrauchsabgabeRate: 0.07,
    },
  ],
}

const PRICING: TariffPricingInputs = {
  gridTariffRows: [ROW],
  spotPrices: {
    prices: [
      { tsStart: '2026-03-10T10:00:00Z', tsEnd: '2026-03-10T11:00:00Z', ctPerKwh: 8, priceBasis: 'net' },
    ],
    complete: true,
    missingRanges: [],
  },
  levies: LEVIES,
  dynamicTariff: { supplier: 'Börse', markupCtPerKwh: 1, baseFeeEurPerMonth: 6.2 },
}

const TARIFF: TariffParams = {
  leistungspreisEurPerKwYear: 0,
  billingModel: 'annual_max',
  minBillableKw: 0,
  energyPriceCtPerKwh: 10,
  supplierSurchargeCtPerKwh: 1,
  supplierBaseFeeEurPerMonth: 3.1,
  einspeiseverguetungCtPerKwh: 5,
}

const sumOf = (w: WayCostComponents) =>
  w.energyCostPerYear + w.gridCostPerYear + w.leviesCostPerYear + w.feedInCostPerYear

describe('annualCosts — Handrechnung', () => {
  it('teilt die Kosten je Weg in Energie, Netz, Abgaben und Einspeisung', () => {
    const built = buildMonthlyTariffComparisonWithParts(LOAD, TARIFF, PRICING, undefined)!
    const costs = annualCostsOf(LOAD, built.comparison, built.parts, {
      leistungspreisCostPerYear: 100,
      eagGrundpreisCostPerYear: 5,
    }, LEVIES)

    // Ein belegter Tag (März, 31 Tage; 2026: 365 Tage); Faktor 1 (unter einem Tag).
    const kwh = 7.5
    const ga = 1.07
    const grid = (kwh * 4.5 * ga) / 100 + (36.5 / 365 + 3.1 / 31) * ga // 0,361125 + 0,214
    const levies = (kwh * 2.3) / 100 + 36.5 / 365 + 7.3 / 365 // 0,1725 + 0,1 + 0,02
    const feedIn = (-2 * 5) / 100

    const own = costs.ways.own!
    expect(own.energyCostPerYear).toBeCloseTo((kwh * 11 * ga) / 100 + (3.1 / 31) * ga, 12)
    expect(own.gridCostPerYear).toBeCloseTo(grid, 12)
    expect(own.leviesCostPerYear).toBeCloseTo(levies, 12)
    expect(own.feedInCostPerYear).toBeCloseTo(feedIn, 12)
    expect(own.totalCostPerYear).toBeCloseTo(1.757375, 12)

    const dynamic = costs.ways.dynamic!
    expect(dynamic.energyCostPerYear).toBeCloseTo((kwh * 9 * ga) / 100 + (6.2 / 31) * ga, 12)
    expect(dynamic.gridCostPerYear).toBeCloseTo(grid, 12)
    expect(dynamic.leviesCostPerYear).toBeCloseTo(levies, 12)
    expect(costs.ways.comparison).toBeUndefined()

    expect(costs.demand.gridCostPerYear).toBeCloseTo(107, 12)
    expect(costs.demand.leviesCostPerYear).toBe(5)

    // Die bestehenden Reihen sind unverändert.
    expect(built.comparison).toEqual(buildMonthlyTariffComparison(LOAD, TARIFF, PRICING, undefined))
  })
})

const ROOT = new URL('../../', import.meta.url)
const GOLDENS = [
  'engine/test/golden/baeckerei/expected.json',
  'engine/test/golden/de-benutzungsdauer-knick/expected.json',
  'engine/test/golden/de-benutzungsdauer-knick/expected-ohne-stufen.json',
  'engine/test/golden/gewerbe-tarif-unbekannt/expected.json',
  'engine/test/golden/gewerbe-tarif-unbekannt/expected-mit-vergleichstarif.json',
  'extractors/test/golden/privat-bestand-pv-wien/expected.json',
  'extractors/test/golden/gewerbe-geplante-pv-kappung/expected-measured-peaks.json',
  'extractors/test/golden/gewerbe-geplante-pv-kappung/expected-blocked.json',
]
const readResult = (path: string): AnalysisResult => {
  const json = JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'))
  return (json.result ?? json) as AnalysisResult
}
const componentSum = (c: EnergySavingComponents) =>
  c.energyPartPerYear + c.gridPartPerYear + c.leviesPartPerYear + c.feedInPartPerYear

describe('annualCosts — Abgleich mit den Golden-Fällen', () => {
  it.each(GOLDENS)('%s: Summen und Jahreskosten der Pfadwahl', (path) => {
    const result = readResult(path)
    const { annualCosts } = result
    expect(annualCosts).toBeDefined()
    const ways = annualCosts!.ways
    for (const way of Object.values(ways)) expect(Math.abs(sumOf(way!) - way!.totalCostPerYear)).toBeLessThan(EPS)

    const bestOf = (side: 'own' | 'comparison' | 'dynamic') => ways[side]!.totalCostPerYear
    for (const entry of result.perBattery) {
      if (entry.bestWithoutStorage) {
        expect(entry.bestWithoutStorage.costPerYearEur).toBe(bestOf(entry.bestWithoutStorage.side))
      }
    }
    if (result.recommendedFixedPath) {
      expect(result.recommendedFixedPath.costWithoutStoragePerYearEur).toBe(
        bestOf(result.recommendedFixedPath.tariffSide),
      )
    }
    const scenario = result.annualScenario
    if (scenario?.annualCosts) {
      for (const way of Object.values(scenario.annualCosts.ways)) {
        expect(Math.abs(sumOf(way!) - way!.totalCostPerYear)).toBeLessThan(EPS)
      }
      for (const device of scenario.devices ?? []) {
        if (device.bestWithoutStorage) {
          expect(device.bestWithoutStorage.costPerYearEur).toBe(
            scenario.annualCosts.ways[device.bestWithoutStorage.side]!.totalCostPerYear,
          )
        }
      }
    }
    const pv = result.plannedPvValue
    if (pv?.annual) {
      expect(Math.abs(componentSum(pv.annualValueComponents!) - pv.annual.valueEur)).toBeLessThan(EPS)
    }
  })

  it('geplante PV: Kosten mit PV + Wert der PV = Kosten ohne PV', () => {
    const result = readResult(GOLDENS[6]!)
    const pv = result.plannedPvValue!.annual!
    expect(Math.abs(result.annualCosts!.ways.own!.totalCostPerYear + pv.valueEur - pv.withoutPvEur)).toBeLessThan(EPS)
  })

  it('DE-Stufen: Netz-Arbeitspreis (AP Stufe 1) + Stufenkorrektur = Netzkosten der gewählten Stufe', () => {
    const result = readResult(GOLDENS[1]!)
    const tier = result.current.networkTier!
    const chosen = tier.tier === 1 ? tier.costTier1Eur : tier.costTier2Eur
    // Die Zeile trägt keine Netz-Fixposten und keine Gebrauchsabgabe (DE).
    expect(
      Math.abs(result.annualCosts!.ways.own!.gridCostPerYear + result.annualCosts!.demand.gridCostPerYear - chosen),
    ).toBeLessThan(EPS)
  })
})
