import { displayedPriceBasis, displayedPriceLabel } from 'shared'
import type { PlannedPvMonth, PlannedPvPeriod } from 'shared'

import { formatEur, formatKwh, formatPercent, formatYears } from '@/lib/format'
import { isOwnContract } from '@/lib/own-contract'
import { ratesAsOfDateText, ratesAsOfLabel } from '@/lib/rates-as-of-copy'
import { hasDemandChargeComponent } from '@/lib/report-copy'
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
 * Quelle: beim eigenen Vertrag zum neuen Vertragspreis, sonst der Wert des Kapitels. Amortisation =
 * Investition ÷ dieser Wert, nur mit Investition und Wert > 0. `null` ohne Jahreswert.
 */
export type PlannedPvYear = {
  /** Gezeigter Jahreswert in Euro (Kapitel: Differenz der gezeigten Kosten bzw. Wert zum Vertragspreis). */
  valueEur: number
  investmentEur: number | null
  amortizationYears: number | null
  atContractPrice: boolean
}

export function plannedPvYearOf(analysis: PdfReportAnalysis): PlannedPvYear | null {
  const pv = analysis.plannedPvValue
  if (!pv?.annual) return null
  const atContract = isOwnContract(analysis) ? pv.annualAtContractPrice : undefined
  const raw = atContract ? atContract.valueEur : pv.annual.valueEur
  const investmentEur = pv.investmentEur ?? null
  return {
    valueEur: atContract ? atContract.valueEur : shownValueEur(pv.annual),
    investmentEur,
    amortizationYears: investmentEur !== null && raw > 0 ? investmentEur / raw : null,
    atContractPrice: atContract !== undefined,
  }
}

/** Die geplante PV als Hauptmaßnahme: in den Kosten enthalten und mit positivem Jahreswert, sonst `null`. */
export function plannedPvFirstOf(analysis: PdfReportAnalysis): PlannedPvYear | null {
  if (!analysis.costsIncludePlannedPv) return null
  const year = plannedPvYearOf(analysis)
  return year && Math.round(year.valueEur) > 0 ? year : null
}

/** Beim eigenen Vertrag: der Jahreswert zum neuen Vertragspreis, mit Amortisation bei bekannter Investition. */
function contractPriceRows(
  analysis: PdfReportAnalysis,
  row: (label: string, value: string) => ReportRow,
): ReportRow[] {
  const year = plannedPvYearOf(analysis)
  if (!year?.atContractPrice) return []
  return [
    row('Wert der PV pro Jahr zum neuen Vertragspreis', formatEur(year.valueEur)),
    ...(year.amortizationYears !== null
      ? [row('Amortisation zum neuen Vertragspreis', formatYears(year.amortizationYears))]
      : []),
  ]
}

export function buildPlannedPvChapter(
  input: Pick<PdfReportInput, 'analysis' | 'estimatedPv'>,
): PlannedPvChapter | null {
  const { analysis } = input
  const pv = analysis.plannedPvValue
  if (!pv) return null

  const { measured, annual } = pv
  const days = `${pv.coveredDays} gemessene Tage`
  const price = displayedPriceLabel(analysis)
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
  const value = shownValueEur(annual ?? measured)

  const figures: ReportStatement = {
    id: 'planned_pv_value',
    title: 'Was die geplante Anlage bringt',
    amount: {
      value: formatEur(Math.abs(value)),
      caption:
        `${value >= 0 ? 'weniger' : 'mehr'} Stromkosten ${annual ? 'pro Jahr' : `über ${days}`}, ` +
        `geschätzt, ${price}`,
      tone: value >= 0 ? 'positive' : 'negative',
    },
    rows: [
      row('Geschätzte Erzeugung', formatKwh(measured.generationKwh), { hint: `über ${days}` }),
      row(`Davon direkt ${site} verbraucht`, `${formatKwh(measured.selfConsumptionKwh)}${share}`),
      row(
        'Einspeisung ins Netz',
        `${formatKwh(measured.feedInKwh)}, Vergütung ${formatEur(measured.feedInRevenueEur)}`,
      ),
      row(`Stromkosten heute, ohne PV ${ratesAsOfDate ? ratesAsOfLabel(ratesAsOfDate) : '(gemessen)'}`, formatEur(measured.withoutPvEur), {
        hint: `über ${days}`,
      }),
      row('Stromkosten mit der geplanten PV (geschätzt)', formatEur(measured.withPvEur), {
        hint: 'derselbe Zeitraum, derselbe Tarif, Einspeisevergütung abgezogen',
      }),
      row(annual ? 'Wert der PV pro Jahr' : `Wert der PV über ${days}`, formatEur(value), {
        total: true,
      }),
      ...(pv.investmentEur === undefined
        ? []
        : [row('Investition PV-Anlage', `${formatEur(pv.investmentEur)} (${price})`)]),
      ...(pv.amortizationYears == null
        ? []
        : [row('Amortisation der PV-Anlage', formatYears(pv.amortizationYears))]),
      ...contractPriceRows(input.analysis, row),
    ],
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
