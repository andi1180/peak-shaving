import {
  buildOwnTariffMonthlyComparison,
  chronologicalMonths,
  coveredDaysOf,
  DAYS_PER_YEAR,
  feedInTariffCtPerKwh,
  intervalHours,
  PVGIS_SYSTEM_LOSS_PERCENT,
} from 'engine'
import {
  sumCovered,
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
}

/**
 * Wert der geplanten PV (Regeln: `PlannedPvValue`). `null` ohne bekannten Ist-Tarif oder ohne
 * vollständige Preisdaten — dann entsteht das Feld nicht.
 */
export function buildPlannedPvValue(options: PlannedPvValueOptions): PlannedPvValue | null {
  const { measuredLoad, netLoad, tariff, pricing, investmentEur } = options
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
  const annual = coveredDays >= DAYS_PER_YEAR ? scaled(measured, DAYS_PER_YEAR / coveredDays) : null

  return {
    source: 'estimated',
    yieldSource: { provider: 'PVGIS', systemLossPercent: PVGIS_SYSTEM_LOSS_PERCENT },
    coveredDays,
    selfConsumptionShare:
      measured.generationKwh > 0 ? 1 - measured.feedInKwh / measured.generationKwh : null,
    measured,
    annual,
    months,
    ...(investmentEur === null
      ? {}
      : {
          investmentEur,
          amortizationYears: annual && annual.valueEur > 0 ? investmentEur / annual.valueEur : null,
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
