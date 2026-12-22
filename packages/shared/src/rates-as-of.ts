import { findGridTariffRow } from './grid-tariff-row'
import { findLevyPeriod } from './levies'
import type { GridTariffRowInput, TariffPricingInputs } from './tariff-pricing'

/**
 * Satzstand zum Stichtag für die Jahres-Hochrechnung: die Netzentgelt-Zeile und der Abgabenzeitraum,
 * die am `ratesAsOf` gelten, werden über das ganze Fenster gelegt; Marktpreise bleiben zum echten
 * Datum.
 *
 * Gilt am Stichtag keine Zeile bzw. kein Abgabensatz, bleibt die Seite leer und die Engine verweigert
 * — kein Rückfall auf eine ältere oder neuere Zeile.
 */
export function pinRatesToDate(
  pricing: TariffPricingInputs,
  ratesAsOf: string,
  window: { fromDate: string; toDate: string },
): TariffPricingInputs {
  const span = { validFrom: window.fromDate, validUntil: window.toDate }

  const row = pricing.gridTariffRows && findGridTariffRow(pricing.gridTariffRows, ratesAsOf)
  const period = pricing.levies && findLevyPeriod(pricing.levies.periods, ratesAsOf)

  return {
    ...pricing,
    gridTariffRows: pricing.gridTariffRows && (row ? [{ ...row, ...span }] : []),
    levies: pricing.levies && {
      ...pricing.levies,
      periods: period ? [{ ...period, ...span }] : [],
    },
  }
}

/** Was am gewählten Tarifstand fehlt — leer heisst: beide Seiten gepflegt. */
export type RatesAsOfGap = 'grid_tariff_row' | 'levies'

/** Prüft, ob am Stichtag eine Netzentgelt-Zeile und ein Abgabenzeitraum gelten. */
export function ratesAsOfGaps(pricing: TariffPricingInputs, ratesAsOf: string): RatesAsOfGap[] {
  const gaps: RatesAsOfGap[] = []
  if (!pricing.gridTariffRows || !findGridTariffRow(pricing.gridTariffRows, ratesAsOf)) {
    gaps.push('grid_tariff_row')
  }
  if (!pricing.levies || !findLevyPeriod(pricing.levies.periods, ratesAsOf)) gaps.push('levies')
  return gaps
}

/** Leistungspreis einer Netzentgelt-Zeile in €/kW·a: nur `eur_per_kw_year` ist einer, sonst 0. */
export function demandPriceOfGridTariffRow(
  row: Pick<GridTariffRowInput, 'grundpreisAmount' | 'grundpreisUnit'>,
): number {
  return row.grundpreisUnit === 'eur_per_kw_year' ? (row.grundpreisAmount ?? 0) : 0
}
