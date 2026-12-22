import { readFileSync } from 'node:fs'
import path from 'node:path'
import { resolveOutlookAssumptions, type AnalysisResult } from 'shared'
import { describe, expect, it } from 'vitest'

import { buildReportInputFromRenderRequest, readRenderRequest } from './build-report-input'
import { headlineStorageOf } from './headline-storage'
import { buildOutlookModel, scaleVector, type OutlookModel } from './outlook-model'
import { reportInputForDisplay } from './price-display'

const GOLDEN = path.resolve(import.meta.dirname, '../../../../packages/extractors/test/golden')
const resultOf = (file: string) =>
  (JSON.parse(readFileSync(path.join(GOLDEN, file), 'utf8')) as { result: AnalysisResult }).result
// Synthetischer Golden-Fall (Wizard-Pfad), PV-Investition für den Ausblick ergänzt.
const MEASURED = resultOf('gewerbe-geplante-pv-kappung/expected-measured-peaks.json')
const WITH_PV_INVESTMENT: AnalysisResult = {
  ...MEASURED,
  plannedPvValue: {
    ...MEASURED.plannedPvValue!,
    investmentEur: 145_000,
    amortizationYears: 145_000 / MEASURED.plannedPvValue!.annual!.valueEur,
  },
}
const ASSUMPTIONS = resolveOutlookAssumptions('AT', '2026-12-22', {})!

function inputOf(result: AnalysisResult, meta: Record<string, unknown> = {}) {
  const readout = readRenderRequest({
    data: {
      analysis_result: result,
      load_profile: {
        intervalMinutes: 15,
        source: 'import_only',
        timezoneMeta: 'Europe/Vienna',
        readings: [{ ts: '2025-12-01T00:00:00.000Z', gridPowerKw: 9 }],
        pvSource: 'estimated',
      },
      report_input_meta: {
        hasPv: true,
        pvStage: 'planned',
        outlookAssumptions: ASSUMPTIONS,
        ...meta,
      },
    },
    error: null,
  })
  if (readout.status !== 'ok') throw new Error('Übergabe nicht lesbar')
  return reportInputForDisplay(
    buildReportInputFromRenderRequest(readout.request, new Date('2026-12-22T08:00:00Z')),
  )
}

const modelOf = (result: AnalysisResult, meta?: Record<string, unknown>) =>
  buildOutlookModel(inputOf(result, meta))

describe('Ausblick: Rechnung', () => {
  it('trifft die unabhängig gerechneten Kontrollwerte (Golden, PV 145.000 €, Horizont 10)', () => {
    const model = modelOf(WITH_PV_INVESTMENT)!
    const expected = {
      unchanged: [65_630, 65_630, 31_144, 31_144, 6.42, 80_911, 5.42, 27_041, 59_909, 167_861],
      low: [65_630, 58_377, 31_144, 30_063, 6.82, 60_714, 5.78, 20_472, 54_795, 135_981],
      mid: [65_630, 78_448, 31_144, 40_188, 6.2, 94_880, 5.48, 25_720, 65_599, 186_199],
      high: [65_630, 93_638, 31_144, 48_585, 5.94, 116_091, 5.31, 29_958, 71_927, 217_976],
    } as const
    for (const [key, values] of Object.entries(expected)) {
      const s = model.scenarios[key as keyof OutlookModel['scenarios']]
      const actual = [
        s.years[0]!.withoutEur,
        s.years.at(-1)!.withoutEur,
        s.years[0]!.withEur,
        s.years.at(-1)!.withEur,
        s.pv!.amortizationYears!,
        s.pv!.netEur,
        s.storage!.amortizationYears!,
        s.storage!.netEur,
        s.tariff!.netEur,
        s.totalNetEur!,
      ]
      actual.forEach((value, i) => {
        const tolerance = i === 4 || i === 6 ? 0.01 : 1
        expect(Math.abs(value - values[i]!), `${key}[${i}]: ${value}`).toBeLessThanOrEqual(
          tolerance,
        )
      })
      expect(s.totalNetEur).toBeCloseTo(s.pv!.netEur + s.storage!.netEur + s.tariff!.netEur, 6)
    }
  })

  it('„Preise unverändert" ist die Zahl des Reports', () => {
    const input = inputOf(WITH_PV_INVESTMENT)
    const model = buildOutlookModel(input)!
    const entry = input.analysis.perBattery.find(
      (e) => e.battery.id === input.analysis.recommendation!.batteryId,
    )!
    const headline = headlineStorageOf(input.analysis, entry, input)
    const s = model.scenarios.unchanged
    expect(s.storage!.amortizationYears!).toBeCloseTo(headline.amortizationYears, 3)
    expect(Math.abs(s.storage!.netEur - headline.netSavingOverHorizonEur)).toBeLessThan(0.01)
    expect(s.pv!.amortizationYears!).toBeCloseTo(
      input.analysis.plannedPvValue!.amortizationYears!,
      3,
    )
  })

  it('ohne PV-Investition entfallen PV-Amortisation, PV-Netto und die Summe', () => {
    const model = modelOf(MEASURED)!
    expect(model.pvInvestmentKnown).toBe(false)
    expect(model.scenarios.mid.pv).toBeNull()
    expect(model.scenarios.mid.totalNetEur).toBeNull()
    expect(model.scenarios.mid.storage).not.toBeNull()
  })

  it('Horizont 15 verlängert die Jahresreihe', () => {
    const model = modelOf({
      ...WITH_PV_INVESTMENT,
      assumptions: { ...MEASURED.assumptions, horizonYears: 15 },
    })!
    expect(model.scenarios.high.years).toHaveLength(15)
  })

  it('negatives Netto bleibt negativ, Amortisation über 40 Jahre ist null', () => {
    const rec = MEASURED.recommendation!.batteryId
    const expensive: AnalysisResult = {
      ...WITH_PV_INVESTMENT,
      perBattery: MEASURED.perBattery.map((e) =>
        e.battery.id === rec ? { ...e, netInvestment: 1_000_000 } : e,
      ),
    }
    const s = modelOf(expensive)!.scenarios.mid
    expect(s.storage!.netEur).toBeLessThan(0)
    expect(s.storage!.amortizationYears).toBeNull()
  })

  it('Privatkunde brutto: alle Beträge × 1,2', () => {
    const net = modelOf(WITH_PV_INVESTMENT)!.scenarios.mid
    const gross = modelOf(WITH_PV_INVESTMENT, { priceDisplay: 'gross' })!.scenarios.mid
    expect(gross.years.at(-1)!.withEur).toBeCloseTo(net.years.at(-1)!.withEur * 1.2, 4)
    expect(gross.storage!.amortizationYears!).toBeCloseTo(net.storage!.amortizationYears!, 6)
  })

  it('Jahreskapitel-Fall: Speicher-Teile und Kosten aus dem Jahreslauf, Zahl wie die Hauptzahl', () => {
    const rec = MEASURED.perBattery.find(
      (e) => e.battery.id === MEASURED.recommendation!.batteryId,
    )!
    const c = rec.energySavingComponents!
    const components = {
      energyPartPerYear: c.energyPartPerYear * 1.1,
      gridPartPerYear: c.gridPartPerYear * 1.1,
      leviesPartPerYear: c.leviesPartPerYear * 1.1,
      feedInPartPerYear: c.feedInPartPerYear * 1.1,
    }
    const energy = Object.values(components).reduce((a, b) => a + b, 0)
    const saving = energy + 3000
    const annualScenario = {
      device: { batteryId: rec.battery.id, name: rec.battery.name },
      annualCosts: MEASURED.annualCosts,
      devices: [
        {
          batteryId: rec.battery.id,
          energySavingPerYear: energy,
          energySavingComponents: components,
          peakShavingSavingEur: 3000,
          storagePath: 'dynamic',
          bestWithoutStorage: rec.bestWithoutStorage,
          savingVsBestWithoutStoragePerYear: saving,
          amortizationVsBestYears: rec.netInvestment / saving,
          netVsBestOverHorizon: saving * 10 - rec.netInvestment,
        },
      ],
    } as unknown as AnalysisResult['annualScenario']
    const input = inputOf({ ...WITH_PV_INVESTMENT, annualScenario })
    const model = buildOutlookModel(input)!
    const headline = headlineStorageOf(input.analysis, rec, input)
    expect(model.basis).toBe('annual')
    expect(headline.basis).toBe('annual')
    const s = model.scenarios.unchanged
    expect(Math.abs(s.storage!.netEur - headline.netSavingOverHorizonEur)).toBeLessThan(1)
    expect(Math.abs(s.storage!.amortizationYears! - headline.amortizationYears)).toBeLessThan(0.001)
  })

  it('eigener Vertrag: Start beim Vertragspreis, PV zum Vertragspreis', () => {
    const contractValue = {
      ...MEASURED.plannedPvValue!.annualValueComponents!,
      energyPartPerYear: 12_000,
    }
    const comparison = { ...MEASURED.annualCosts!.ways.own!, energyCostPerYear: 20_000 }
    const result: AnalysisResult = {
      ...WITH_PV_INVESTMENT,
      plannedPvValue: {
        ...WITH_PV_INVESTMENT.plannedPvValue!,
        annualAtContractPrice: { valueEur: 0, valueComponents: contractValue },
      },
      annualCosts: {
        ...MEASURED.annualCosts!,
        ways: { ...MEASURED.annualCosts!.ways, comparison },
      },
      tariffOptimization: {
        ...MEASURED.tariffOptimization!,
        monthlyComparison: {
          ...(MEASURED.tariffOptimization as { monthlyComparison: object }).monthlyComparison,
          comparisonSupplier: 'Vertrag',
          comparisonRelation: 'own_contract',
        },
      } as AnalysisResult['tariffOptimization'],
    }
    const model = modelOf(result)!
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)
    const expected =
      sum({ ...comparison, totalCostPerYear: 0 }) +
      MEASURED.annualCosts!.demand.gridCostPerYear +
      MEASURED.annualCosts!.demand.leviesCostPerYear +
      sum(contractValue)
    expect(model.ownContract).toBe(true)
    expect(model.scenarios.unchanged.years[0]!.withoutEur).toBeCloseTo(expected, 6)
  })

  describe('null, wenn eine Voraussetzung fehlt', () => {
    it('ohne Annahmen', () =>
      expect(modelOf(WITH_PV_INVESTMENT, { outlookAssumptions: undefined })).toBeNull())
    it('mit Bestandsspeicher', () =>
      expect(modelOf({ ...WITH_PV_INVESTMENT, existingBatteryAnalysis: {} as never })).toBeNull())
    it('ohne annualCosts', () =>
      expect(modelOf({ ...WITH_PV_INVESTMENT, annualCosts: undefined })).toBeNull())
    it('geplante PV unter 365 Messtagen', () =>
      expect(
        modelOf({
          ...WITH_PV_INVESTMENT,
          plannedPvValue: { ...WITH_PV_INVESTMENT.plannedPvValue!, annual: null },
        }),
      ).toBeNull())
    it('ohne Komponenten des Speichers', () =>
      expect(
        modelOf({
          ...WITH_PV_INVESTMENT,
          perBattery: MEASURED.perBattery.map(({ energySavingComponents: _, ...e }) => e),
        }),
      ).toBeNull())
    it('weder PV noch Speicher', () =>
      expect(
        modelOf({
          ...WITH_PV_INVESTMENT,
          plannedPvValue: undefined,
          recommendation: null,
          noRecommendationReason: 'no_candidates',
          perBattery: [],
        }),
      ).toBeNull())
  })
})

describe('Ausblick: Fortschreibung', () => {
  const v = { energy: 100, grid: 100, levies: 100, feedIn: -100 }
  it('Jahr 1 unverändert, Abgaben fest, Einspeisung steigt nie', () => {
    expect(scaleVector(v, { energy: 0.04, grid: 0.05 }, 0)).toEqual(v)
    const y3 = scaleVector(v, { energy: 0.04, grid: 0.05 }, 2)
    expect(y3.energy).toBeCloseTo(100 * 1.04 ** 2, 9)
    expect(y3.grid).toBeCloseTo(100 * 1.05 ** 2, 9)
    expect(y3.levies).toBe(100)
    expect(y3.feedIn).toBe(-100)
    expect(scaleVector(v, { energy: -0.02, grid: 0 }, 2).feedIn).toBeCloseTo(-100 * 0.98 ** 2, 9)
  })
  it('dynamischer Pfad: positiver Energie-Teil steigt nicht mit, negativer schon', () => {
    const rates = { energy: 0.04, grid: 0 }
    expect(scaleVector(v, rates, 2, { spreadBound: true }).energy).toBe(100)
    expect(scaleVector({ ...v, energy: -50 }, rates, 2, { spreadBound: true }).energy).toBeCloseTo(
      -50 * 1.04 ** 2,
      9,
    )
    expect(scaleVector(v, { energy: -0.02, grid: 0 }, 2, { spreadBound: true }).energy).toBeCloseTo(
      100 * 0.98 ** 2,
      9,
    )
  })
  it('Alterung wirkt auf alle Teile', () => {
    expect(scaleVector(v, { energy: 0, grid: 0 }, 2, { aging: 0.02 }).levies).toBeCloseTo(
      100 * 0.98 ** 2,
      9,
    )
  })
})
