import { chronologicalMonths } from 'engine'
import {
  countryDisplay,
  demandChargeKwPerYear,
  displayedPriceLabel,
  MONTHS_PER_YEAR,
  reportSectionEnabled,
} from 'shared'

import { ratesAsOfShortSentence } from '@/lib/rates-as-of-copy'
import { formatEur, formatEur2, formatKw } from '@/lib/format'
import { localDateKey } from '@/lib/local-time'
import { billedKwPerYear } from './basis'
import { peakLoadProfileOf, peaksAreMeasured } from './peak-load'
import type { ReportTable, ReportTableRow } from './statement'
import { primaryEntryOf } from './summary'
import type { PdfReportInput } from './types'

/**
 * Baustein „Monatsspitzen" (Standard aus): je chronologischem Monat die höchste Viertelstunde, die
 * Schwelle mit Speicher und was beides an Leistungspreis kostet. Die Schwellen kommen ausschliesslich
 * aus `monthlyCapsChrono`; fehlt die Liste, steht die Tabelle ohne Speicher-Spalten.
 */
export const MONTHLY_PEAKS_TABLE_ID = 'monthly_peaks'

export type MonthlyPeaksChapter = { table: ReportTable; body: string; notes: string[] }

/** Darunter ist eine Differenz Rechenungenauigkeit (Schwellensuche: 0,0001 kW), kein eigener Posten. */
const RESIDUAL_TOLERANCE_EUR = 0.05

const NO_VALUE = '–'

/** Gewählt UND monatliche Leistungsabrechnung UND Leistungspreis. */
export function hasMonthlyPeaksChapter(input: PdfReportInput): boolean {
  return (
    reportSectionEnabled(input.optionalSections, MONTHLY_PEAKS_TABLE_ID) &&
    buildMonthlyPeaksChapter(input) !== null
  )
}

export type MonthlyPeak = {
  year: number
  /** 1–12. */
  month: number
  /** Anteil des Monats an seinem Kalendermonat (`chronologicalMonths`). */
  share: number
  /** `2026-03` — der Schlüssel von `monthlyCapsChrono`. */
  yearMonth: string
  /** Höchste Viertelstunde des Monats; `ts` ist `null` ohne Bezug. */
  peak: { kw: number; ts: string | null }
}

/** Je chronologischem Monat die höchste Viertelstunde. */
export function monthlyPeaksOf(profile: PdfReportInput['loadProfile']): MonthlyPeak[] {
  const { months, monthOfInterval } = chronologicalMonths(profile)
  const peaks = months.map(() => ({ kw: 0, ts: null as string | null }))
  profile.readings.forEach((reading, i) => {
    const peak = peaks[monthOfInterval[i]!]!
    if (reading.gridPowerKw > peak.kw) {
      peak.kw = reading.gridPowerKw
      peak.ts = reading.ts
    }
  })
  return months.map(({ year, month, share }, i) => ({
    year,
    month,
    share,
    yearMonth: `${year}-${String(month).padStart(2, '0')}`,
    peak: peaks[i]!,
  }))
}

/** Der Baustein unabhängig von der Auswahl; `null` ohne monatlich abgerechneten Leistungspreis. */
export function buildMonthlyPeaksChapter(input: PdfReportInput): MonthlyPeaksChapter | null {
  const { analysis } = input
  const { current, assumptions, dataQuality } = analysis
  const { billingModel } = assumptions
  const tiered = current.networkTier !== undefined
  if (billingModel !== 'monthly_max_sum' && billingModel !== 'monthly_max_average') return null
  if (!(current.leistungspreisCostPerYear > 0) && !tiered) return null
  // Ohne die gemessene Reihe stünden Spitzen nach PV-Abzug neben Schwellen ohne ihn.
  if (peaksAreMeasured(analysis) && !input.measuredLoadProfile) return null

  const profile = peakLoadProfileOf(input)
  if (profile.readings.length === 0) return null
  const timeZone = profile.timezoneMeta
  const { locale } = countryDisplay(input.country)

  const months = monthlyPeaksOf(profile)

  const entry = primaryEntryOf(analysis)
  const capByMonth = new Map(
    entry?.dispatchTrace?.monthlyCapsChrono?.map((month) => [month.yearMonth, month.capKw]),
  )
  const withStorage = entry !== undefined && capByMonth.size > 0

  const firstDay = localDateKey(Date.parse(profile.readings[0]!.ts), timeZone)
  const lastDay = localDateKey(Date.parse(profile.readings.at(-1)!.ts), timeZone)
  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const peakTime = new Intl.DateTimeFormat(locale, {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  // Der Satz wie in der Tarifkomponenten-Tabelle; bei Netzentgelt-Stufen hängt er an der Jahresmenge.
  const showCosts = !tiered
  const rate = showCosts ? current.leistungspreisCostPerYear / billedKwPerYear(analysis) : 0
  const costCells = (today: string, storage: string): string[] =>
    showCosts ? [today, ...(withStorage ? [storage] : [])] : []

  let todayEur = 0
  let storageEur = 0
  const rows: ReportTableRow[] = months.map(({ year, month, share, yearMonth, peak }) => {
    const capKw = capByMonth.get(yearMonth)
    const monthEur = (kw: number) => (kw * rate * share) / MONTHS_PER_YEAR
    todayEur += monthEur(peak.kw)
    if (capKw !== undefined) storageEur += monthEur(capKw)

    const lastOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const from = firstDay.startsWith(yearMonth) ? Number(firstDay.slice(8)) : 1
    const to = lastDay.startsWith(yearMonth) ? Number(lastDay.slice(8)) : lastOfMonth
    const partial = from > 1 || to < lastOfMonth ? ` (${from}.–${to}.)` : ''
    return {
      key: yearMonth,
      cells: [
        `${monthName.format(Date.UTC(year, month - 1, 1))}${partial}`,
        formatKw(peak.kw),
        peak.ts === null ? NO_VALUE : peakTime.format(Date.parse(peak.ts)),
        ...(withStorage ? [capKw === undefined ? NO_VALUE : formatKw(capKw)] : []),
        ...costCells(formatEur2(monthEur(peak.kw)), capKw === undefined ? NO_VALUE : formatEur2(monthEur(capKw))),
      ],
    }
  })

  const notes: string[] = []
  if (showCosts) {
    const { coveredMonths } = dataQuality
    const fullYear = coveredMonths >= MONTHS_PER_YEAR
    const annualToday = current.leistungspreisCostPerYear
    const annualStorage = withStorage
      ? rate * demandChargeKwPerYear(entry.newBilledKw, billingModel, coveredMonths)
      : 0
    const measured = (annualEur: number) => (annualEur * coveredMonths) / MONTHS_PER_YEAR
    const summaryRow = (key: string, label: string, today: number, storage: number, total = true) => ({
      key,
      ...(total ? { total } : {}),
      cells: [
        label,
        '',
        '',
        ...(withStorage ? [''] : []),
        ...costCells(formatEur2(today), formatEur2(storage)),
      ],
    })

    // Was die Abrechnung über Spitze bzw. Schwelle hinaus ansetzt — sonst ginge die Summe nicht auf.
    const residualToday = measured(annualToday) - todayEur
    const residualStorage = withStorage ? measured(annualStorage) - storageEur : 0
    if (Math.max(Math.abs(residualToday), Math.abs(residualStorage)) > RESIDUAL_TOLERANCE_EUR) {
      rows.push(
        summaryRow('residual', 'Weitere abgerechnete Leistung', residualToday, residualStorage, false),
      )
      notes.push(
        'Weitere abgerechnete Leistung: was die Abrechnung zusätzlich zu den gezeigten Werten ' +
          'ansetzt — die Mindestleistung aus Ihrem Tarif oder Spitzen, die der Speicher nicht ganz ' +
          'bis zur Schwelle kappt.',
      )
    }
    rows.push(
      summaryRow(
        'sum',
        fullYear ? 'Leistungspreis pro Jahr' : `Summe über ${coveredMonths} Monate`,
        measured(annualToday),
        measured(annualStorage),
      ),
    )
    if (!fullYear) {
      rows.push(summaryRow('annual', 'Auf ein Jahr hochgerechnet', annualToday, annualStorage))
    }

    const eag = current.eagGrundpreisCostPerYear
    notes.push(
      `Je Monat: Spitze bzw. Schwelle × ${formatEur2(rate)} / kW·a ÷ 12, ` +
        `${displayedPriceLabel(analysis)}, ohne Abgaben darauf.` +
        (eag === undefined
          ? ''
          : ` Nicht enthalten ist der EAG-Förderbeitrag Leistung (heute ${formatEur(eag)} pro Jahr), ` +
            'der am selben abgerechneten Wert hängt.') +
        (months.some((month) => month.share < 1)
          ? ' Kommt ein Kalendermonat zweimal vor, teilen sich die beiden Teile sein Zwölftel nach Tagen.'
          : ''),
    )
  } else {
    notes.push(
      'Beträge je Monat stehen hier nicht: Ihr Netzentgelt ist nach Benutzungsdauer gestuft, der Satz ' +
        'folgt aus der Jahresmenge und nicht aus dem einzelnen Monat.',
    )
  }
  if (withStorage) {
    notes.push(
      `Mit Speicher: ${entry.battery.name}. Die Schwelle ist die höchste Viertelstunde, die nach der ` +
        'Kappung übrig bleibt — vorausgesetzt, der Speicher kennt jede Spitze rechtzeitig.',
    )
  }
  if (peaksAreMeasured(analysis)) {
    notes.push('Alle Spitzen stammen aus dem gemessenen Lastgang, ohne die geplante PV.')
  }
  const ratesAsOf = ratesAsOfShortSentence(analysis)
  if (ratesAsOf) notes.push(ratesAsOf)

  return {
    table: {
      columns: [
        { label: 'Monat', width: 1.75 },
        { label: 'Höchste Viertelstunde', width: 1.15, align: 'right' },
        { label: 'Zeitpunkt', width: 1.5, align: 'right' },
        ...(withStorage
          ? [{ label: 'Schwelle mit Speicher', width: 1.1, align: 'right' as const }]
          : []),
        ...(showCosts
          ? [{ label: 'Leistungspreis heute', width: 1.25, align: 'right' as const }]
          : []),
        ...(showCosts && withStorage
          ? [{ label: 'Leistungspreis mit Speicher', width: 1.25, align: 'right' as const }]
          : []),
      ],
      rows,
    },
    body:
      'Abgerechnet wird je Monat die höchste Viertelstunde. Eine einzelne Spitze bestimmt die ' +
      'Kosten des ganzen Monats.',
    notes,
  }
}
