import {
  buildOwnTariffMonthlyComparison,
  chronologicalMonths,
  coveredDaysOf,
  DAYS_PER_YEAR,
  energySavingComponentsOf,
  feedInTariffCtPerKwh,
  fixedTariffParams,
  intervalHours,
  ownTariffIntervalPrices,
  PVGIS_SYSTEM_LOSS_PERCENT,
} from 'engine'
import {
  sumCovered,
  type AnalysisTaxAssumptions,
  type EnergySavingComponents,
  type LoadProfile,
  type PlannedPvPeriod,
  type PlannedPvValue,
  type TariffParams,
  type TariffPricingInputs,
} from 'shared'

export type PlannedPvValueOptions = {
  /** Gemessener Lastgang vor dem PV-Abzug („ohne PV"). */
  measuredLoad: LoadProfile
  /** Derselbe Lastgang nach dem Abzug der Schätzreihe („mit PV"), gleiche Zeitstempel. */
  netLoad: LoadProfile
  tariff: TariffParams
  pricing: TariffPricingInputs | undefined
  investmentEur: number | null
  /** Eingetragene Förderung netto; nur mit Investition wirksam. */
  subsidyEur?: number | null
  /** Steuerangaben der PV (`readDraftPlannedPvTax`); nur mit Investition übernommen. */
  tax?: AnalysisTaxAssumptions | null
}

/**
 * Wert der geplanten PV (Regeln: `PlannedPvValue`). `null` ohne bekannten Ist-Tarif oder ohne
 * vollständige Preisdaten — dann entsteht das Feld nicht.
 */
export function buildPlannedPvValue(options: PlannedPvValueOptions): PlannedPvValue | null {
  const { measuredLoad, netLoad, tariff, pricing, investmentEur } = options
  const subsidyEur = investmentEur === null ? null : (options.subsidyEur ?? null)
  const tax = investmentEur === null ? null : (options.tax ?? null)
  if (pricing === undefined || measuredLoad.readings.length === 0) return null

  const periodOf = (without: LoadProfile, withPv: LoadProfile): PlannedPvPeriod | null => {
    const withoutPvEur = ownTariffCostEur(without, tariff, pricing)
    const withPvEur = ownTariffCostEur(withPv, tariff, pricing)
    if (withoutPvEur === null || withPvEur === null) return null
    const hours = intervalHours(without)
    let generationKwh = 0
    let feedInKwh = 0
    withPv.readings.forEach((reading, i) => {
      generationKwh += (without.readings[i]!.gridPowerKw - reading.gridPowerKw) * hours
      feedInKwh += Math.max(0, -reading.gridPowerKw) * hours
    })
    return {
      generationKwh,
      selfConsumptionKwh: generationKwh - feedInKwh,
      feedInKwh,
      feedInRevenueEur: (feedInKwh * feedInTariffCtPerKwh(withPv, tariff)) / 100,
      withoutPvEur,
      withPvEur,
      valueEur: withoutPvEur - withPvEur,
    }
  }

  const measured = periodOf(measuredLoad, netLoad)
  if (measured === null) return null

  // Je Monat ein Ausschnitt durch dieselbe Rechnung: die Reihe des Monatsvergleichs kennt kein Jahr.
  const { months: refs, monthOfInterval } = chronologicalMonths(measuredLoad)
  const monthOf = (load: LoadProfile, m: number): LoadProfile => ({
    ...load,
    readings: load.readings.filter((_, i) => monthOfInterval[i] === m),
  })
  const months: PlannedPvValue['months'] = []
  for (const [m, { year, month }] of refs.entries()) {
    const period = periodOf(monthOf(measuredLoad, m), monthOf(netLoad, m))
    if (period === null) return null
    const { generationKwh, selfConsumptionKwh, valueEur } = period
    months.push({ year, month, generationKwh, selfConsumptionKwh, valueEur })
  }

  const coveredDays = coveredDaysOf(measuredLoad)
  const yearFactor = DAYS_PER_YEAR / coveredDays
  const annual = coveredDays >= DAYS_PER_YEAR ? scaled(measured, yearFactor) : null

  // Jahreswert in Teilen: dieselbe Preisreihe wie „Ihr Tarif heute", Differenz gemessen → mit PV.
  const componentsAt = (t: TariffParams, valuePerYear: number): EnergySavingComponents | null => {
    const prices = ownTariffIntervalPrices(measuredLoad, t, pricing)
    if (prices === null || 'blocker' in prices) return null
    const series = {
      drawCtPerKwh: prices.prices,
      feedInCtPerKwh: feedInTariffCtPerKwh(netLoad, t),
      deltaHours: intervalHours(measuredLoad),
    }
    const raw = (load: LoadProfile) => load.readings.map((r) => r.gridPowerKw)
    return energySavingComponentsOf(raw(measuredLoad), raw(netLoad), series, prices.parts, yearFactor, valuePerYear)
  }
  const annualValueComponents = annual ? componentsAt(tariff, annual.valueEur) : null

  // Künftiger Preis des eigenen Vertrags: derselbe Lauf mit dem Vergleichstarif ohne heutigen Aufschlag.
  const contract = tariff.comparisonSupplier
  const contractTariff =
    annual && contract?.relation === 'own_contract' && contract.priceBasis === 'net'
      ? fixedTariffParams(tariff, 'comparison')
      : null
  const contractWithout = contractTariff ? ownTariffCostEur(measuredLoad, contractTariff, pricing) : null
  const contractWith = contractTariff ? ownTariffCostEur(netLoad, contractTariff, pricing) : null
  const contractValueEur =
    contractWithout !== null && contractWith !== null ? (contractWithout - contractWith) * yearFactor : null
  const contractComponents =
    contractTariff && contractValueEur !== null ? componentsAt(contractTariff, contractValueEur) : null

  return {
    source: 'estimated',
    yieldSource: { provider: 'PVGIS', systemLossPercent: PVGIS_SYSTEM_LOSS_PERCENT },
    coveredDays,
    selfConsumptionShare:
      measured.generationKwh > 0 ? 1 - measured.feedInKwh / measured.generationKwh : null,
    measured,
    annual,
    ...(annualValueComponents ? { annualValueComponents } : {}),
    ...(contractValueEur !== null && contractComponents
      ? { annualAtContractPrice: { valueEur: contractValueEur, valueComponents: contractComponents } }
      : {}),
    months,
    ...(investmentEur === null
      ? {}
      : {
          investmentEur,
          amortizationYears:
            annual && annual.valueEur > 0
              ? Math.max(0, investmentEur - Math.min(subsidyEur ?? 0, investmentEur)) / annual.valueEur
              : null,
          ...(subsidyEur === null ? {} : { subsidyEur }),
          ...(tax === null ? {} : { tax }),
        }),
  }
}

/** „Ihr Tarif heute" eines Lastgangs — auch ohne Konditionen eines dynamischen Tarifs. */
function ownTariffCostEur(
  load: LoadProfile,
  tariff: TariffParams,
  pricing: TariffPricingInputs,
): number | null {
  const series = buildOwnTariffMonthlyComparison(load, tariff, pricing)?.currentTariffEur
  return series ? sumCovered(series) : null
}

const scaled = (period: PlannedPvPeriod, factor: number): PlannedPvPeriod => ({
  generationKwh: period.generationKwh * factor,
  selfConsumptionKwh: period.selfConsumptionKwh * factor,
  feedInKwh: period.feedInKwh * factor,
  feedInRevenueEur: period.feedInRevenueEur * factor,
  withoutPvEur: period.withoutPvEur * factor,
  withPvEur: period.withPvEur * factor,
  valueEur: period.valueEur * factor,
})
