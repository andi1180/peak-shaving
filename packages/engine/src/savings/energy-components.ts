import type { EnergySavingComponents } from 'shared'

import type { EnergyPriceSeries } from '../simulation/energy-cost'
import type { IntervalPriceParts } from '../simulation/tou'

/** Σ (Bezug ohne − Bezug mit Speicher) × Preisteil in € — dieselben Reihen wie `energyCostEur`. */
function drawPartEur(
  before: readonly number[],
  after: readonly number[],
  ctPerKwh: readonly number[],
  deltaHours: number,
): number {
  let eur = 0
  for (let i = 0; i < before.length; i++) {
    const kw = Math.max(before[i]!, 0) - Math.max(after[i]!, 0)
    if (kw !== 0) eur += (kw * ctPerKwh[i]! * deltaHours) / 100
  }
  return eur
}

/**
 * `energySavingPerYear` in Energie, Netz, Abgaben und Einspeisung. Die Abgaben sind der Rest, damit
 * die Summe aufgeht; ohne Preisteile (`energy_price_only`) ist der ganze Bezug Energie.
 */
export function energySavingComponentsOf(
  before: readonly number[],
  after: readonly number[],
  prices: EnergyPriceSeries,
  parts: IntervalPriceParts | undefined,
  factor: number,
  energySavingPerYear: number,
): EnergySavingComponents {
  let feedInEur = 0
  for (let i = 0; i < before.length; i++) {
    const kw = Math.min(before[i]!, 0) - Math.min(after[i]!, 0)
    if (kw !== 0) feedInEur += (kw * prices.feedInCtPerKwh * prices.deltaHours) / 100
  }
  const feedInPartPerYear = feedInEur * factor
  if (!parts) {
    return {
      energyPartPerYear: energySavingPerYear - feedInPartPerYear,
      gridPartPerYear: 0,
      leviesPartPerYear: 0,
      feedInPartPerYear,
    }
  }
  const energyPartPerYear =
    drawPartEur(before, after, parts.energyCtPerKwh, prices.deltaHours) * factor
  const gridPartPerYear = drawPartEur(before, after, parts.gridCtPerKwh, prices.deltaHours) * factor
  return {
    energyPartPerYear,
    gridPartPerYear,
    leviesPartPerYear:
      energySavingPerYear - energyPartPerYear - gridPartPerYear - feedInPartPerYear,
    feedInPartPerYear,
  }
}
