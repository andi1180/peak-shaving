import { sumCovered } from 'shared'
import type { AnnualCosts, LevySchedule, LoadProfile, MonthlyCostComparison, WayCostComponents } from 'shared'

import type { MonthlyComparisonParts, WayCostParts } from '../simulation/monthly-tariff-comparison'
import { usageLevyFactor } from '../tariff/usage-levy'
import { annualizationFactor } from './annualization'

/**
 * Jahreskosten ohne Speicher je Tarifweg in Teilen. `totalCostPerYear` ist dieselbe Rechnung wie in
 * `storagePathContext` (Monatsreihe × `annualizationFactor`); die Abgaben sind der Rest.
 */
export function annualCostsOf(
  loadProfile: LoadProfile,
  comparison: MonthlyCostComparison,
  parts: MonthlyComparisonParts,
  current: { leistungspreisCostPerYear: number; eagGrundpreisCostPerYear?: number },
  levies: LevySchedule | undefined,
): AnnualCosts {
  const factor = annualizationFactor(loadProfile)
  const way = (
    series: (number | null)[] | null | undefined,
    wayParts: WayCostParts | undefined,
  ): WayCostComponents | undefined => {
    if (!series || !wayParts) return undefined
    const totalCostPerYear = sumCovered(series) * factor
    const energyCostPerYear = wayParts.energyEur * factor
    const gridCostPerYear = wayParts.gridEur * factor
    const feedInCostPerYear = wayParts.feedInEur * factor
    return {
      energyCostPerYear,
      gridCostPerYear,
      leviesCostPerYear: totalCostPerYear - energyCostPerYear - gridCostPerYear - feedInCostPerYear,
      feedInCostPerYear,
      totalCostPerYear,
    }
  }
  const own = way(comparison.currentTariffEur, parts.own)
  const other = way(comparison.comparisonTariffEur, parts.comparison)
  const dynamic = way(comparison.spotWithoutControlEur, parts.dynamic)
  return {
    ways: {
      ...(own ? { own } : {}),
      ...(other ? { comparison: other } : {}),
      ...(dynamic ? { dynamic } : {}),
    },
    demand: {
      gridCostPerYear: current.leistungspreisCostPerYear * usageLevyFactor(loadProfile, levies),
      leviesCostPerYear: current.eagGrundpreisCostPerYear ?? 0,
    },
  }
}
