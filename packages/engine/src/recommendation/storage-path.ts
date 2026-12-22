import { sumCovered } from 'shared'
import type {
  BatteryRoiSummary,
  FixedTariffSide,
  LoadProfile,
  RecommendedFixedPath,
  StoragePathFields,
  TariffParams,
  TariffPricingInputs,
} from 'shared'

import { annualizationFactor } from '../savings/annualization'
import type { BatterySavings } from '../savings/attribute'
import { buildMonthlyTariffComparison } from '../simulation/monthly-tariff-comparison'

/**
 * Pfadwahl je Gerät: derselbe Speicher am dynamischen Tarif und am günstigeren Festpreis, gezählt
 * wird der Pfad mit den kleineren Jahreskosten. Gemessen wird am besten Weg OHNE Speicher — sonst
 * zählte ein Gerät eine Ersparnis, die nur einen teureren Tarif ausgleicht.
 */
export type StoragePathContext = {
  /** Jahreskosten des dynamischen Tarifs ohne Speicher (€). */
  dynamicCostPerYearEur: number
  /** Der günstigere Festpreis samt Eingaben seines Laufs; `null` ohne bekannten Festpreis. */
  fixed: {
    side: FixedTariffSide
    costPerYearEur: number
    tariff: TariffParams
    pricing: TariffPricingInputs
  } | null
  best: StoragePathFields['bestWithoutStorage']
}

/** `undefined`, wenn der dynamische Tarif nicht angefordert oder nicht rechenbar ist. */
export function storagePathContext(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs | undefined,
): StoragePathContext | undefined {
  // Dieselben Reihen, aus denen der Report die Kosten der Tarife ohne Speicher zeigt.
  const comparison = pricing
    ? buildMonthlyTariffComparison(loadProfile, tariffParams, pricing, undefined)
    : undefined
  if (!pricing || !comparison) return undefined

  const perYear = (series: (number | null)[]) => sumCovered(series) * annualizationFactor(loadProfile)
  const dynamicCostPerYearEur = perYear(comparison.spotWithoutControlEur)
  // Künftiger Preis des eigenen Vertrags: der heutige gilt nicht weiter und ist kein Weg mehr.
  const own =
    comparison.currentTariffEur && comparison.comparisonRelation !== 'own_contract'
      ? perYear(comparison.currentTariffEur)
      : null
  const other = comparison.comparisonTariffEur ? perYear(comparison.comparisonTariffEur) : null

  const side: FixedTariffSide | null =
    other !== null && (own === null || other < own) ? 'comparison' : own !== null ? 'own' : null
  const fixed: StoragePathContext['fixed'] =
    side === null
      ? null
      : {
          side,
          costPerYearEur: side === 'own' ? own! : other!,
          tariff: fixedTariffParams(tariffParams, side),
          pricing: { ...pricing, dynamicTariff: null },
        }

  return {
    dynamicCostPerYearEur,
    fixed,
    best:
      fixed && fixed.costPerYearEur <= dynamicCostPerYearEur
        ? { side: fixed.side, costPerYearEur: fixed.costPerYearEur }
        : { side: 'dynamic', costPerYearEur: dynamicCostPerYearEur },
  }
}

/**
 * Der Tarif des Festpreis-Laufs. Ohne HT/NT-Fenster, weil auch die Kosten ohne Speicher („Ihr Tarif
 * heute") flach gerechnet sind; der Vergleichstarif trägt keinen Aufschlag des heutigen Lieferanten.
 */
export function fixedTariffParams(tariffParams: TariffParams, side: FixedTariffSide): TariffParams {
  const flat = { ...tariffParams, energyPriceNightCtPerKwh: undefined, timeOfUseWindows: undefined }
  if (side === 'own') return flat as TariffParams
  const { energyPriceCtPerKwh, baseFeeEurPerMonth } = tariffParams.comparisonSupplier!
  return {
    ...flat,
    supplierTariff: 'known',
    energyPriceCtPerKwh,
    supplierBaseFeeEurPerMonth: baseFeeEurPerMonth,
    supplierSurchargeCtPerKwh: undefined,
    supplierSurchargeLabel: undefined,
  }
}

export function chooseStoragePath(
  context: StoragePathContext,
  dynamic: BatterySavings,
  fixed: BatterySavings | undefined,
  roiOf: (savingPerYear: number) => BatteryRoiSummary,
): { fields: StoragePathFields; fixedPath: Omit<RecommendedFixedPath, 'batteryId'> | undefined } {
  const dynamicCost = context.dynamicCostPerYearEur - dynamic.totalSavingPerYear
  const fixedPath =
    context.fixed && fixed
      ? {
          tariffSide: context.fixed.side,
          costWithoutStoragePerYearEur: context.fixed.costPerYearEur,
          energySavingPerYear: fixed.energySavingPerYear,
          energySavingComponents: fixed.energySavingComponents,
          peakShavingSavingPerYear: fixed.leistungspreisSavingPerYear + fixed.eagDemandSavingPerYear,
          costWithStoragePerYearEur: context.fixed.costPerYearEur - fixed.totalSavingPerYear,
        }
      : undefined
  const isFixed = fixedPath !== undefined && fixedPath.costWithStoragePerYearEur < dynamicCost
  const saving =
    context.best.costPerYearEur - (isFixed ? fixedPath.costWithStoragePerYearEur : dynamicCost)
  const roi = roiOf(saving)
  return {
    fields: {
      storagePath: isFixed ? 'fixed' : 'dynamic',
      ...(isFixed ? { fixedTariffSide: fixedPath.tariffSide } : {}),
      bestWithoutStorage: context.best,
      savingVsBestWithoutStoragePerYear: saving,
      amortizationVsBestYears: roi.amortizationYears,
      netVsBestOverHorizon: roi.netSavingOverHorizon,
    },
    fixedPath,
  }
}
