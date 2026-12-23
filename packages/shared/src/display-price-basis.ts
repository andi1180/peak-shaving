/**
 * H3 — Preisbasis der ANZEIGE und der EINGABE. Gerechnet wird durchgängig netto (`tariff.ts`,
 * Delta 6); die Umsatzsteuer kommt ausschliesslich hier dazu bzw. weg:
 *
 * — Anzeige: Privatkunden (`heim`) sehen Geldbeträge inkl. USt, Betriebe netto. Der Faktor greift
 *   auf Investition UND Ersparnis gleich, die Amortisation bleibt dadurch unverändert.
 * — Eingabe: ein brutto eingetragener Preis wird sofort auf netto umgerechnet; die gewählte Basis
 *   reist daneben mit, damit die Eingabe wiedererkennbar zurückgelesen werden kann.
 */
import type { AnalysisResult } from './analysis-result'
import type { BatteryCatalogCategory } from './battery-catalog-loader'
import type { PriceBasis } from './tariff'

/**
 * Umsatzsteuer-Normalsatz Österreich — die EINE Stelle. Fachlich bestätigt 23.09.2026; offen
 * bleibt, ob für Speicher bei Privatkunden ein Nullsteuersatz greift (dann ist hier nachzuziehen).
 */
export const VAT_RATE = 0.2

/** Wie Geldbeträge einem Kunden gezeigt werden. */
export type DisplayPriceBasis = PriceBasis

/** `heim` → inkl. USt, `gewerbe` → netto. Dieselbe Zuordnung gibt auch die Eingabe-Vorgabe. */
export function displayPriceBasisFor(category: BatteryCatalogCategory): DisplayPriceBasis {
  return category === 'heim' ? 'gross' : 'net'
}

export function vatFactor(basis: DisplayPriceBasis): number {
  return basis === 'gross' ? 1 + VAT_RATE : 1
}

/** „inkl. 20 % USt" — aus `VAT_RATE` gebildet, damit Satz und Beschriftung nicht auseinanderlaufen. */
export const VAT_INCLUSIVE_LABEL = `inkl. ${Math.round(VAT_RATE * 100)} % USt`

/** Der Zusatz an einem Betrag: `netto` oder `inkl. 20 % USt`. */
export function priceBasisLabel(basis: DisplayPriceBasis | undefined): string {
  return basis === 'gross' ? VAT_INCLUSIVE_LABEL : 'netto'
}

/** Ein eingegebener Preis in der Rechenbasis netto. */
export function netFromEntered(value: number, entered: PriceBasis): number {
  return value / vatFactor(entered)
}

/** Die Gegenrichtung fürs Zurücklesen — auf 6 Stellen, damit 10,9008… nicht als 13,080999… zurückkommt. */
export function enteredFromNet(net: number, entered: PriceBasis): number {
  return Math.round(net * vatFactor(entered) * 1e6) / 1e6
}

type NumericLeaf<T, K extends string> = T extends number
  ? K
  : T extends readonly (infer E)[]
    ? NumericLeaf<E, K>
    : T extends object
      ? NumericKeysOf<T>
      : never
type NumericKeysOf<T> = {
  [P in keyof T & string]-?: NumericLeaf<NonNullable<T[P]>, P>
}[keyof T & string]

/** Jeder Name, unter dem im `AnalysisResult` eine Zahl steht (auch verschachtelt, auch in Reihen). */
export type AnalysisNumericKey = NumericKeysOf<AnalysisResult>

/**
 * Welche Zahl ein Geldbetrag ist. VOLLSTÄNDIG über `AnalysisNumericKey` — ein neues Zahlenfeld im
 * Contract bricht den Typecheck, bis es hier eingeordnet ist (sonst stünde es netto unter einem
 * „inkl. USt"-Etikett).
 *
 * `price` sind Bezugspreise je kWh — sie tragen beim Privatkunden USt wie die Beträge daraus.
 * Die Einspeisevergütung NICHT: ein privater Anlagenbetreiber bekommt sie ohne USt.
 */
const FIELD_KIND: Record<AnalysisNumericKey, 'money' | 'price' | 'other'> = {
  demandPriceEurPerKwYear: 'money',
  draftDemandPriceEurPerKwYear: 'money',
  amortizationVsBestYears: 'other',
  amortizationYears: 'other',
  amortizationYearsAfterTax: 'other',
  annualDepreciationEffect: 'money',
  annualEur: 'money',
  annualPeakKw: 'other',
  annualizationFactor: 'other',
  assumed: 'other',
  averageCtPerKwh: 'price',
  awattarBaseFeeEur: 'money',
  awattarFeeEurPerMonth: 'money',
  // Konditionen des dynamischen Tarifs: im Report ausdrücklich netto genannt, nie umgerechnet.
  baseFeeEurPerMonth: 'other',
  markupCtPerKwh: 'other',
  batteryFlowByHourMonth: 'other',
  batteryPowerKw: 'other',
  billedKw: 'other',
  blockWeeks: 'other',
  byHour: 'other',
  byMonth: 'other',
  byWeekday: 'other',
  capKw: 'other',
  capKwByPeriod: 'other',
  chargeCtPerKwh: 'price',
  chargedKwh: 'other',
  comparisonSupplierBaseFeeEur: 'money',
  comparisonTariffEur: 'money',
  consumptionKwh: 'other',
  controlledEur: 'money',
  correctionEur: 'money',
  costPerYearEur: 'money',
  costTier1Eur: 'money',
  costTier2Eur: 'money',
  costWithStoragePerYearEur: 'money',
  costWithoutStoragePerYearEur: 'money',
  coveredDays: 'other',
  coveredMonths: 'other',
  ctPerKwh: 'price',
  currentTariffEur: 'money',
  database: 'other',
  days: 'other',
  daysInWindow: 'other',
  dischargeCtPerKwh: 'price',
  depreciationYears: 'other',
  dischargedKwh: 'other',
  eagFlatFeeEur: 'money',
  eagDemandSavingPerYear: 'money',
  eagGrundpreisCostPerYear: 'money',
  einspeiseverguetungCtPerKwh: 'other',
  energyPriceCtPerKwh: 'price',
  energySavingOverCoveredPeriod: 'money',
  energySavingPerYear: 'money',
  // Teile von `energySavingPerYear`: alle 'money', damit ihre Summe auch brutto zur Gesamtzahl passt.
  energyPartPerYear: 'money',
  gridPartPerYear: 'money',
  leviesPartPerYear: 'money',
  feedInPartPerYear: 'money',
  // Jahreskosten je Tarifweg (`annualCosts`) in Teilen: alle 'money', auch die Einspeisung, damit die
  // Summe brutto zu `totalCostPerYear` passt.
  energyCostPerYear: 'money',
  gridCostPerYear: 'money',
  leviesCostPerYear: 'money',
  feedInCostPerYear: 'money',
  totalCostPerYear: 'money',
  eurPerKwYear: 'money',
  eurPerKwh: 'money',
  estimatedAnnualConsumptionKwh: 'other',
  estimatedGenerationKwh: 'other',
  extraInverterCost: 'money',
  feedInKwh: 'other',
  // Einspeiseerlös: wie die Einspeisevergütung ohne USt.
  feedInRevenueEur: 'other',
  fetched: 'other',
  foundationCost: 'money',
  generationKwh: 'other',
  gapsInterpolated: 'other',
  gridChargeKwh: 'other',
  gridPowerKw: 'other',
  horizonYears: 'other',
  hours: 'other',
  ifbEffect: 'money',
  installationCost: 'money',
  investitionsfreibetragPercent: 'other',
  investmentEur: 'money',
  kw: 'other',
  largestGapSlots: 'other',
  leistungspreisCostPerYear: 'money',
  leistungspreisSavingPerYear: 'money',
  maxKwh: 'other',
  maxPercent: 'other',
  maxPowerKw: 'other',
  measuredDays: 'other',
  measuredEur: 'money',
  meteringFeeEur: 'money',
  missingDays: 'other',
  month: 'other',
  monthlyPeaksKw: 'other',
  netInvestment: 'money',
  netSavingOverHorizon: 'money',
  netSavingOverHorizonAfterTax: 'money',
  netVsBestOverHorizon: 'money',
  networkBaseFeeEur: 'money',
  newBilledKw: 'other',
  originalKw: 'other',
  peakKw: 'other',
  peakShavingEagEur: 'money',
  peakShavingSavingEur: 'money',
  peakShavingSavingPerYear: 'money',
  pricePerKwh: 'money',
  projectedDays: 'other',
  projectedEur: 'money',
  pvGenerationKw: 'other',
  referenceRateKwhPerDay: 'other',
  residualKw: 'other',
  roundTripEfficiency: 'other',
  savingOverCoveredPeriod: 'money',
  savingPerYear: 'money',
  selfConsumptionGainKwh: 'other',
  selfConsumptionKwh: 'other',
  selfConsumptionShare: 'other',
  socKwh: 'other',
  spotWithBatteryEur: 'money',
  spotWithBatteryHindsightEur: 'money',
  spotWithoutControlEur: 'money',
  subsidyAmount: 'money',
  subsidyEur: 'money',
  subsidyProgramAmounts: 'money',
  supplierBaseFeeEur: 'money',
  supplierFeeEurPerMonth: 'money',
  // Im Report ausdrücklich netto genannt, nie umgerechnet.
  supplierSurchargeCtPerKwh: 'other',
  systemLossPercent: 'other',
  taxBenefit: 'money',
  taxRatePercent: 'other',
  thresholdHours: 'other',
  tier: 'other',
  totalEur: 'money',
  totalInvestment: 'money',
  totalSavingPerYear: 'money',
  usableCapacityKwh: 'other',
  usageChargeOnFixedEur: 'money',
  usageHours: 'other',
  valueEur: 'money',
  weight: 'other',
  withPvEur: 'money',
  withoutPvEur: 'money',
  // Tarifwechsel-Plan: Monatsindizes und Anteil bleiben, die Beträge tragen USt wie ihre Reihen.
  months: 'other',
  savingShare: 'other',
  savingVsBestSingleEur: 'money',
  savingVsBestWithoutStoragePerYear: 'money',
  startMonth: 'other',
  year: 'other',
}

function scalesWithVat(key: string | undefined): boolean {
  if (key == null || !Object.hasOwn(FIELD_KIND, key)) return false
  return FIELD_KIND[key as AnalysisNumericKey] !== 'other'
}

/** Jedes Objekt, das `analysisForDisplay` brutto erzeugt hat — samt aller Teilobjekte. */
const GROSS_VIEWS = new WeakSet<object>()

/**
 * Ein Ergebnis (oder ein Ausschnitt davon, etwa `PdfReportAnalysis`) in der Anzeigebasis. Bei
 * `net` unverändert dasselbe Objekt; bei `gross` eine Kopie mit allen Geldbeträgen und Bezugspreisen
 * × (1 + USt). NUR für die Darstellung — nie zurück in eine Rechnung oder ein Archiv.
 */
export function analysisForDisplay<T extends object>(analysis: T, basis: DisplayPriceBasis): T {
  if (basis !== 'gross') return analysis
  const factor = vatFactor(basis)
  const walk = (value: unknown, key: string | undefined): unknown => {
    if (typeof value === 'number') return scalesWithVat(key) ? value * factor : value
    if (Array.isArray(value)) {
      const out = value.map((item) => walk(item, key))
      GROSS_VIEWS.add(out)
      return out
    }
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value)) out[k] = walk(v, k)
      GROSS_VIEWS.add(out)
      return out
    }
    return value
  }
  return walk(analysis, undefined) as T
}

/**
 * In welcher Basis die Zahlen dieses Objekts stehen — abgelesen an den Zahlen selbst, nicht an
 * einem zweiten Parameter. Ein Etikett kann dadurch nicht „netto" sagen, wo brutto steht.
 */
export function displayedPriceBasis(view: object | null | undefined): DisplayPriceBasis {
  return view != null && GROSS_VIEWS.has(view) ? 'gross' : 'net'
}

/** `netto` oder `inkl. 20 % USt`, passend zu den Zahlen in `view`. */
export function displayedPriceLabel(view: object | null | undefined): string {
  return priceBasisLabel(displayedPriceBasis(view))
}
