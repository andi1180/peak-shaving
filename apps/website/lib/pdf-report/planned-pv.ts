import { calculateTaxEffectForBasis } from 'engine'
import { displayedPriceBasis, displayedPriceLabel } from 'shared'
import type { AnalysisTaxAssumptions, BatteryTaxEffect, PlannedPvMonth, PlannedPvPeriod } from 'shared'

import { formatEur, formatKwh, formatPercent, formatYears } from '@/lib/format'
import { ifbEffectForBasis, type IfbEffect } from '@/lib/ifb-effect'
import { isOwnContract } from '@/lib/own-contract'
import { ratesAsOfDateText, ratesAsOfLabel } from '@/lib/rates-as-of-copy'
import { hasDemandChargeComponent, withoutPeakFeeSuffix } from '@/lib/report-copy'
import { taxEffectBlock } from './investment-rows'
import type { ReportFigure, ReportRow, ReportStatement } from './statement'
import type { PdfReportAnalysis, PdfReportInput } from './types'

/**
 * Das Kapitel „Ihre geplante PV-Anlage": die Anlage ALLEIN, ohne Speicher — gemessener Lastgang gegen
 * denselben mit geschätzter Erzeugung. Gerechnet ist alles im Contract (`plannedPvValue`), hier wird
 * ausgewählt und formuliert. Die Beträge stehen unabhängig von `SHOW_PV_VALUE_AMOUNTS`: der Schalter
 * betrifft die Rekonstruktion einer BESTEHENDEN Anlage (`pv-value.ts`).
 */
export type PlannedPvChapter = {
  months: PlannedPvMonth[]
  /** Kennzahlen; das Diagramm steht darunter. */
  figures: ReportStatement
  figure: ReportFigure
  basis: ReportStatement
}

export function hasPlannedPvChapter(analysis: PdfReportAnalysis): boolean {
  return analysis.plannedPvValue != null
}

/** Der Wert als Differenz der gezeigten Kosten, damit die Zeilen sichtbar aufgehen. */
export const shownValueEur = (period: PlannedPvPeriod): number =>
  Math.round(period.withoutPvEur) - Math.round(period.withPvEur)

/** Wo der Eigenverbrauch stattfindet — Haushalt oder Betrieb, abgelesen an der Anzeigebasis. */
export const selfConsumptionSite = (analysis: PdfReportAnalysis): string =>
  displayedPriceBasis(analysis) === 'gross' ? 'im Haushalt' : 'im Betrieb'

/**
 * Der Jahreswert der geplanten PV, wie ihn Vorderseite, Zusammenfassung und Vorschlag nennen — EINE
 * Quelle: beim eigenen Vertrag zum neuen Vertragspreis, sonst der Wert des Kapitels. Amortisation und
 * Steuerwirkung rechnen auf die Investition nach Förderung und diesen Wert. `null` ohne Jahreswert.
 */
export type PlannedPvYear = {
  /** Gezeigter Jahreswert in Euro (Kapitel: Differenz der gezeigten Kosten bzw. Wert zum Vertragspreis). */
  valueEur: number
  /** Der ungerundete Jahreswert, mit dem Amortisation und Steuerwirkung rechnen. */
  rawValueEur: number
  investmentEur: number | null
  /** Eingetragene Förderung, auf die Investition begrenzt; `null` ohne Förderung oder Investition. */
  subsidyEur: number | null
  /** Investition − Förderung; `null` ohne Investition. */
  netInvestmentEur: number | null
  amortizationYears: number | null
  /** Steuerwirkung (Richtwert); `null`, wenn nicht gerechnet. */
  taxEffect: BatteryTaxEffect | null
  /** Die Steuerangaben dazu — Steuersatz und Freibetrag wie im übrigen Report. */
  tax: AnalysisTaxAssumptions | null
  ifb: IfbEffect | null
  atContractPrice: boolean
}

/** Die Steuerangaben der PV; zeigt der Report schon Steuersatz und Freibetrag, gelten diese. */
function plannedPvTaxOf(analysis: PdfReportAnalysis): AnalysisTaxAssumptions | null {
  const tax = analysis.plannedPvValue?.tax
  if (!tax) return null
  const shared = analysis.assumptions.tax
  return shared
    ? {
        ...tax,
        taxRatePercent: shared.taxRatePercent,
        investitionsfreibetragPercent: shared.investitionsfreibetragPercent,
      }
    : tax
}

export function plannedPvYearOf(analysis: PdfReportAnalysis): PlannedPvYear | null {
  const pv = analysis.plannedPvValue
  if (!pv?.annual) return null
  const atContract = isOwnContract(analysis) ? pv.annualAtContractPrice : undefined
  const raw = atContract ? atContract.valueEur : pv.annual.valueEur
  const investmentEur = pv.investmentEur ?? null
  const subsidyEur =
    investmentEur !== null && pv.subsidyEur !== undefined ? Math.min(pv.subsidyEur, investmentEur) : null
  const netInvestmentEur = investmentEur === null ? null : investmentEur - (subsidyEur ?? 0)
  const tax = netInvestmentEur === null ? null : plannedPvTaxOf(analysis)
  const horizonYears = analysis.assumptions.horizonYears
  return {
    valueEur: atContract ? atContract.valueEur : shownValueEur(pv.annual),
    rawValueEur: raw,
    investmentEur,
    subsidyEur,
    netInvestmentEur,
    amortizationYears: netInvestmentEur !== null && raw > 0 ? netInvestmentEur / raw : null,
    taxEffect:
      tax && netInvestmentEur !== null
        ? calculateTaxEffectForBasis(netInvestmentEur, raw, horizonYears, tax)
        : null,
    tax,
    ifb: tax && netInvestmentEur !== null ? ifbEffectForBasis(netInvestmentEur, tax, horizonYears, raw) : null,
    atContractPrice: atContract !== undefined,
  }
}

/** Investition, Förderung und Nettoinvestition wie gezeigt: ganze Euro, Netto = Investition − Förderung. */
export function shownPvInvestmentOf(
  investmentEur: number,
  subsidyEur: number | null | undefined,
): { investmentEur: number; subsidyEur: number | null; netEur: number } {
  const investment = Math.round(investmentEur)
  const subsidy = subsidyEur == null ? null : Math.min(Math.round(subsidyEur), investment)
  return { investmentEur: investment, subsidyEur: subsidy, netEur: investment - (subsidy ?? 0) }
}

/** Die geplante PV als Hauptmaßnahme: in den Kosten enthalten und mit positivem Jahreswert, sonst `null`. */
export function plannedPvFirstOf(analysis: PdfReportAnalysis): PlannedPvYear | null {
  if (!analysis.costsIncludePlannedPv) return null
  const year = plannedPvYearOf(analysis)
  return year && Math.round(year.valueEur) > 0 ? year : null
}

/** Investition, Förderung, Investition nach Förderung und Amortisation — je nach Angabe. */
function investmentRows(
  analysis: PdfReportAnalysis,
  year: PlannedPvYear | null,
  row: (label: string, value: string) => ReportRow,
): ReportRow[] {
  const pv = analysis.plannedPvValue!
  if (pv.investmentEur === undefined) return []
  const price = displayedPriceLabel(analysis)
  const shown = shownPvInvestmentOf(pv.investmentEur, pv.subsidyEur)
  const subsidized = shown.subsidyEur !== null
  const afterSubsidy = subsidized ? ' nach Förderung' : ''
  const contract = year?.atContractPrice === true
  return [
    row('Investition PV-Anlage', `${formatEur(shown.investmentEur)} (${price})`),
    ...(subsidized
      ? [
          row('Förderung PV-Anlage', formatEur(-shown.subsidyEur!)),
          row('Investition nach Förderung', formatEur(shown.netEur)),
        ]
      : []),
    ...(pv.amortizationYears == null
      ? []
      : [
          row(
            contract ? `Amortisation${afterSubsidy}, zum heutigen Preis` : `Amortisation der PV-Anlage${afterSubsidy}`,
            formatYears(pv.amortizationYears),
          ),
        ]),
    ...(contract && year.amortizationYears !== null
      ? [row(`Amortisation${afterSubsidy}, zum neuen Vertragspreis`, formatYears(year.amortizationYears))]
      : []),
  ]
}

export const PLANNED_PV_TAX_TITLE = 'Steuerliche Wirkung der PV-Anlage (Richtwert)'

export function buildPlannedPvChapter(
  input: Pick<PdfReportInput, 'analysis' | 'estimatedPv'>,
): PlannedPvChapter | null {
  const { analysis } = input
  const pv = analysis.plannedPvValue
  if (!pv) return null

  const { measured, annual } = pv
  const days = `${pv.coveredDays} gemessene Tage`
  const price = displayedPriceLabel(analysis)
  const withoutPeakFee = withoutPeakFeeSuffix(analysis.current)
  const ratesAsOfDate = ratesAsOfDateText(analysis)
  const site = selfConsumptionSite(analysis)
  const row = (label: string, value: string, extra: Partial<ReportRow> = {}): ReportRow => ({
    label,
    value,
    tone: 'neutral',
    ...extra,
  })
  const share =
    pv.selfConsumptionShare === null ? '' : ` (${formatPercent(pv.selfConsumptionShare * 100)})`
  const todayValue = shownValueEur(annual ?? measured)
  const year = plannedPvYearOf(analysis)
  const contract = year?.atContractPrice === true
  // Beim eigenen Vertrag gehört die grosse Zahl zum neuen Vertragspreis, die heutigen Werte bleiben Zeilen.
  const value = contract ? year.valueEur : todayValue
  const today = contract ? 'zum heutigen Preis' : 'heute'
  const atToday = contract ? ', zum heutigen Preis' : ''
  const taxBlock = year
    ? taxEffectBlock(
        year.taxEffect ?? undefined,
        year.tax ?? undefined,
        analysis.assumptions.horizonYears,
        year.ifb,
        PLANNED_PV_TAX_TITLE,
      )
    : null

  const figures: ReportStatement = {
    id: 'planned_pv_value',
    title: 'Was die geplante Anlage bringt',
    amount: {
      value: formatEur(Math.abs(value)),
      caption:
        `${value >= 0 ? 'weniger' : 'mehr'} Stromkosten ${annual ? 'pro Jahr' : `über ${days}`}` +
        `${contract ? ' zum neuen Vertragspreis' : ''}, geschätzt, ${price}`,
      tone: value >= 0 ? 'positive' : 'negative',
    },
    rows: [
      row('Geschätzte Erzeugung', formatKwh(measured.generationKwh), { hint: `über ${days}` }),
      row(`Davon direkt ${site} verbraucht`, `${formatKwh(measured.selfConsumptionKwh)}${share}`),
      row(
        'Einspeisung ins Netz',
        `${formatKwh(measured.feedInKwh)}, Vergütung ${formatEur(measured.feedInRevenueEur)}`,
      ),
      row(`Stromkosten ${today}, ohne PV ${ratesAsOfDate ? ratesAsOfLabel(ratesAsOfDate) : '(gemessen)'}`, formatEur(measured.withoutPvEur), {
        hint: `über ${days}${withoutPeakFee}`,
      }),
      row(`Stromkosten mit der geplanten PV${atToday} (geschätzt)`, formatEur(measured.withPvEur), {
        hint: `derselbe Zeitraum, derselbe Tarif, Einspeisevergütung abgezogen${withoutPeakFee}`,
      }),
      row(`${annual ? 'Wert der PV pro Jahr' : `Wert der PV über ${days}`}${contract ? ' zum heutigen Preis' : ''}`, formatEur(todayValue), {
        total: !contract,
      }),
      ...(contract
        ? [row('Wert der PV pro Jahr zum neuen Vertragspreis', formatEur(year.valueEur), { total: true })]
        : []),
      ...investmentRows(analysis, year, row),
    ],
    ...(taxBlock ? { subBlock: taxBlock } : {}),
    body: annual
      ? ''
      : `Ihr Lastgang deckt ${pv.coveredDays} Tage ab. Einen Jahreswert und eine Amortisation nennen ` +
        'wir deshalb nicht: die Erzeugung hängt an der Jahreszeit, und die fehlenden Monate liessen ' +
        'sich nur raten.',
  }

  const weather = input.estimatedPv?.weatherYears
  const hasStorage = analysis.perBattery.length > 0 || analysis.existingBatteryAnalysis != null
  const basis: ReportStatement = {
    id: 'planned_pv_basis',
    title: 'Einordnung',
    amount: null,
    rows: [],
    aside: true,
    body: [
      `Die Erzeugung ist geschätzt, nicht gemessen: Sie stammt vom EU-Dienst ${pv.yieldSource.provider}, ` +
        (weather
          ? `als Mittel der Wetterjahre ${weather.from}–${weather.to}`
          : 'als Mittel mehrerer Wetterjahre') +
        ` mit ${formatPercent(pv.yieldSource.systemLossPercent)} Systemverlust. Einzelne Jahre weichen ` +
        'davon ab.',
      'Der Wert gilt für die PV-Anlage allein, ohne Speicher.' +
        (hasStorage
          ? ' Was ein Speicher zusätzlich bringt, steht in den folgenden Kapiteln.'
          : ''),
      ...(hasDemandChargeComponent(analysis.current)
        ? [
            'Der Leistungspreis ist darin nicht enthalten, weil die PV eine Lastspitze nicht ' +
              'verlässlich senkt — eine vorsichtige Annahme.',
          ]
        : []),
    ].join(' '),
  }

  return {
    months: pv.months,
    figures,
    figure: {
      caption:
        'Geschätzte Erzeugung je Monat (hell) und der Teil davon, den Sie direkt selbst ' +
        'verbrauchen (kräftig). Der Abstand ist die Einspeisung ins Netz.',
      note: null,
    },
    basis,
  }
}
