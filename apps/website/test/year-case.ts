import { calculateRoi } from 'engine'
import type { AnnualScenarioDevice, StoragePathFields } from 'shared'

import type { PdfReportInput } from '@/lib/pdf-report/types'
import { editRecommended, fullYear, variant } from '@/test/executive-summary-cases'
import { reportInputForDisplay } from '@/lib/pdf-report/price-display'

/** Jahreslauf mit 9/14/18 ct eigenem Arbeitspreis (synthetisch, gemessen in `annual-scenario.test.ts`, extractors). */
export const SPOT = { spot: 23698, controlled: 19913 }
export const YEARS = [
  { ct: 9, today: 15829, energy: -99, path: 'fixed', best: 'own', saving: 1145, total: 1145 },
  { ct: 14, today: 20574, energy: 3785, path: 'dynamic', best: 'own', saving: 1905, total: 1905 },
  {
    ct: 18,
    today: 24370,
    energy: 3785,
    path: 'dynamic',
    best: 'dynamic',
    saving: 5029,
    total: 5701,
  },
] as const

export interface YearCase {
  today: number
  energy: number
  path: 'fixed' | 'dynamic'
  best: 'own' | 'dynamic'
  saving: number
  /** Kosten mit gesteuertem Speicher am Börsenpreis; fehlt = `SPOT.controlled`. */
  controlled?: number
  /** Der Festpreis des Speichers ist dieser Tarif (`today` gilt dann nur bis zum Wechsel). */
  comparison?: { costEur: number; relation: 'own_contract' | 'other_supplier' }
}

/** Der Börsenpreis ist ohne Speicher der günstigste Weg, der Speicher rechnet trotzdem im heutigen Tarif. */
export const FIXED_STORAGE_YEAR: YearCase = {
  today: 24_000,
  energy: 1_500,
  path: 'fixed',
  best: 'dynamic',
  saving: 1_244 + 1_500 - (24_000 - SPOT.spot),
  controlled: 23_600,
}

const COMPARISON = { costEur: 24_000 }
export const FIXED_STORAGE_CONTRACT: YearCase = {
  ...FIXED_STORAGE_YEAR,
  today: 22_000,
  comparison: { ...COMPARISON, relation: 'own_contract' },
}
export const FIXED_STORAGE_SUPPLIER: YearCase = {
  ...FIXED_STORAGE_YEAR,
  today: 26_000,
  comparison: { ...COMPARISON, relation: 'other_supplier' },
}

export function yearCase(c: YearCase): PdfReportInput {
  return variant(({ analysis }) => {
    const id = analysis.recommendation!.batteryId
    const scenario = analysis.annualScenario!
    const entry = analysis.perBattery.find((e) => e.battery.id === id)!
    const roi = calculateRoi(entry.battery, c.saving, analysis.assumptions.horizonYears, undefined)
    const fields: StoragePathFields = {
      storagePath: c.path,
      ...(c.path === 'fixed'
        ? { fixedTariffSide: c.comparison ? ('comparison' as const) : ('own' as const) }
        : {}),
      bestWithoutStorage: { side: c.best, costPerYearEur: c.best === 'own' ? c.today : SPOT.spot },
      savingVsBestWithoutStoragePerYear: c.saving,
      amortizationVsBestYears: roi.amortizationYears,
      netVsBestOverHorizon: roi.netSavingOverHorizon,
    }
    // Der gemessene Lauf wählt absichtlich anders: gelesen werden darf er im Jahresfall nicht.
    Object.assign(entry, {
      ...fields,
      storagePath: 'dynamic',
      fixedTariffSide: undefined,
      savingVsBestWithoutStoragePerYear: 99_999,
    })
    const device: AnnualScenarioDevice = {
      batteryId: id,
      energySavingPerYear: c.energy,
      peakShavingSavingEur: 1244,
      ...fields,
    }
    scenario.devices = [device]
    Object.assign(scenario.ways, {
      currentTariffEur: c.today,
      spotWithoutControlEur: SPOT.spot,
      controlledEur: c.controlled ?? SPOT.controlled,
      peakShavingSavingEur: 1244,
      ...(c.comparison && {
        comparisonTariffEur: c.comparison.costEur,
        comparisonSupplier: 'Synthetik Energie',
      }),
    })
    if (c.comparison) {
      const monthly = analysis.tariffOptimization!.monthlyComparison!
      const factor = c.comparison.costEur / c.today
      monthly.comparisonTariffEur = monthly.currentTariffEur!.map((v) => v && v * factor)
      monthly.comparisonSupplier = 'Synthetik Energie'
      if (c.comparison.relation === 'own_contract') monthly.comparisonRelation = 'own_contract'
    }
  })
}

/** Der empfohlene Speicher rechnet im heutigen Tarif; `best` ist der günstigste Weg ohne ihn. */
export function withStorageOnOwnTariff(
  base: PdfReportInput,
  best: 'own' | 'dynamic' = 'own',
): PdfReportInput {
  const input = structuredClone(base)
  const monthly = input.analysis.tariffOptimization!.monthlyComparison!
  const costs = best === 'own' ? monthly.currentTariffEur! : monthly.spotWithoutControlEur!
  editRecommended(input, (entry) =>
    Object.assign(entry, {
      storagePath: 'fixed',
      fixedTariffSide: 'own',
      bestWithoutStorage: {
        side: best,
        costPerYearEur: costs.reduce<number>((sum, v) => sum + (v ?? 0), 0),
      },
      savingVsBestWithoutStoragePerYear: entry.totalSavingPerYear,
      amortizationVsBestYears: entry.amortizationYears,
      netVsBestOverHorizon: entry.netSavingOverHorizon,
    }),
  )
  return input
}

/** Eigener Vertrag, dessen neuer Preis ohne Speicher am günstigsten ist; der Speicher rechnet am Börsenpreis. */
export function ownContractOnSpot(storagePath: 'dynamic' | 'fixed' = 'dynamic'): PdfReportInput {
  const input = fullYear(({ analysis }) => {
    const monthly = analysis.tariffOptimization!.monthlyComparison!
    monthly.comparisonTariffEur = monthly.currentTariffEur!.map((v) => v && v * 0.7)
    monthly.comparisonSupplier = 'Synthetik Energie'
    monthly.comparisonRelation = 'own_contract'
  })
  const monthly = input.analysis.tariffOptimization!.monthlyComparison!
  const total = (values: (number | null)[]) => values.reduce<number>((sum, v) => sum + (v ?? 0), 0)
  const contractEur = total(monthly.comparisonTariffEur!)
  editRecommended(input, (entry) => {
    // Am Börsenpreis fehlt der Ersparnis, was der Vertrag ohne Speicher günstiger wäre.
    const gapEur = contractEur - total(monthly.spotWithoutControlEur!)
    const saving = entry.totalSavingPerYear + (storagePath === 'fixed' ? 0 : gapEur)
    const roi = calculateRoi(
      entry.battery,
      saving,
      input.analysis.assumptions.horizonYears,
      undefined,
    )
    Object.assign(entry, {
      storagePath,
      ...(storagePath === 'fixed' ? { fixedTariffSide: 'comparison' as const } : {}),
      bestWithoutStorage: { side: 'comparison', costPerYearEur: contractEur },
      savingVsBestWithoutStoragePerYear: saving,
      amortizationVsBestYears: roi.amortizationYears,
      netVsBestOverHorizon: roi.netSavingOverHorizon,
    })
  })
  return reportInputForDisplay(input)
}
