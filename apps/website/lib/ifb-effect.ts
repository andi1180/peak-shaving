import { calculateRoi, calculateTaxEffectForBasis } from 'engine'
import type { AnalysisTaxAssumptions, BatteryRoiEntry, BatteryTaxEffect } from 'shared'

/** Die Wirkung des Investitionsfreibetrags auf Amortisation und Netto nach Steuern. */
export type IfbEffect = {
  /** Jahre, um die der IFB die Amortisation nach Steuern verkürzt — `null`, wenn nicht endlich oder < 0,05. */
  deltaYears: number | null
  /** Amortisation nach Steuern (mit IFB) liegt über der vor Steuern — Anlass für den Erklärsatz. */
  taxedLonger: boolean
}

const MIN_DELTA_YEARS = 0.05

/**
 * Differenz zweier `calculateRoi`-Läufe mit identischen Eingaben, einmal mit dem eingetragenen IFB-%,
 * einmal mit 0 % (die Steuerrechnung bleibt dabei aktiv, weil 0 ≠ `undefined`). `null`, wo es keine
 * Wirkung geben soll: kein IFB eingetragen oder kein Netto-Gewinn daraus (z. B. Steuersatz 0).
 */
export function ifbEffectOf(
  entry: Pick<BatteryRoiEntry, 'battery' | 'subsidyAmount'>,
  tax: AnalysisTaxAssumptions | undefined,
  horizonYears: number,
  savingPerYearEur: number,
): IfbEffect | null {
  const ifb = tax?.investitionsfreibetragPercent
  if (tax === undefined || ifb == null || !(ifb > 0)) return null
  const run = (ifbPercent: number) =>
    calculateRoi(entry.battery, savingPerYearEur, horizonYears, {
      fixedSubsidyEur: entry.subsidyAmount,
      taxRatePercent: tax.taxRatePercent,
      investitionsfreibetragPercent: ifbPercent,
      depreciationYears: tax.depreciationYears ?? undefined,
    })
  const withIfb = run(ifb)
  const without = run(0)
  if (withIfb.taxEffect === undefined || without.taxEffect === undefined) return null
  return compareIfb(withIfb.taxEffect, without.taxEffect, withIfb.amortizationYears)
}

/** Dieselbe Wirkung für eine Investition ohne Batterie-Kandidat (geplante PV); `basis` nach Förderung. */
export function ifbEffectForBasis(
  basis: number,
  tax: AnalysisTaxAssumptions,
  horizonYears: number,
  savingPerYearEur: number,
): IfbEffect | null {
  const ifb = tax.investitionsfreibetragPercent
  if (ifb == null || !(ifb > 0)) return null
  const run = (ifbPercent: number) =>
    calculateTaxEffectForBasis(basis, savingPerYearEur, horizonYears, {
      ...tax,
      investitionsfreibetragPercent: ifbPercent,
    })
  const beforeTax = basis <= 0 ? 0 : savingPerYearEur > 0 ? basis / savingPerYearEur : Infinity
  return compareIfb(run(ifb), run(0), beforeTax)
}

function compareIfb(
  withIfb: BatteryTaxEffect,
  without: BatteryTaxEffect,
  amortizationYearsBeforeTax: number,
): IfbEffect | null {
  const deltaNetEur = withIfb.netSavingOverHorizonAfterTax - without.netSavingOverHorizonAfterTax
  if (!(deltaNetEur > 0)) return null

  const deltaYears = without.amortizationYearsAfterTax - withIfb.amortizationYearsAfterTax
  return {
    deltaYears: Number.isFinite(deltaYears) && deltaYears >= MIN_DELTA_YEARS ? deltaYears : null,
    taxedLonger: withIfb.amortizationYearsAfterTax > amortizationYearsBeforeTax,
  }
}
