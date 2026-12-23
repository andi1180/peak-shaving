import { DEFAULT_COUNTRY, levyRatesAsOfNote, type AnalysisResult, type Country, type LoadProfile } from 'shared'

import { formatDateOnly, formatEur2 } from './format'

/**
 * Die Sätze zum gewählten Tarifstand (`AnalysisResult.ratesAsOf`) — EINE Quelle für PDF und
 * Bildschirm, damit jede Stelle dasselbe Datum nennt. Ohne gewählten Stand liefert alles `null`.
 */

type WithRatesAsOf = Pick<AnalysisResult, 'ratesAsOf'>

/** Das Datum des gewählten Stands als `TT.MM.JJJJ`, sonst `null`. */
export function ratesAsOfDateText(analysis: WithRatesAsOf): string | null {
  return analysis.ratesAsOf ? formatDateOnly(analysis.ratesAsOf.date) : null
}

/** Der kurze Satz für Wirtschaftlichkeit, Monatsspitzen und Ausblick. */
export function ratesAsOfShortSentence(analysis: WithRatesAsOf): string | null {
  const date = ratesAsOfDateText(analysis)
  return date ? `Netzentgelte und Abgaben sind mit den Sätzen ab ${date} gerechnet.` : null
}

const localDate = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat('de-AT', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(ms)

/**
 * Der Hinweis in „Voraussetzungen": Stand, gemessener Zeitraum, Bedeutung von „heute",
 * Leistungspreis und ein Satz zu ausgesetzten Abgaben (`levyRatesAsOfNote`).
 */
export function ratesAsOfNoticeText(
  analysis: WithRatesAsOf,
  loadProfile: Pick<LoadProfile, 'readings' | 'timezoneMeta'>,
  country: Country = DEFAULT_COUNTRY,
): string | null {
  const info = analysis.ratesAsOf
  const date = ratesAsOfDateText(analysis)
  const first = loadProfile.readings[0]
  const last = loadProfile.readings.at(-1)
  if (!info || !date || !first || !last) return null

  const from = localDate(Date.parse(first.ts), loadProfile.timezoneMeta)
  const to = localDate(Date.parse(last.ts), loadProfile.timezoneMeta)
  const demand = info.demandPriceEurPerKwYear
  const before = info.draftDemandPriceEurPerKwYear
  const demandSentence =
    demand > 0 && before !== null && Math.abs(demand - before) > 0.005
      ? ` Der Leistungspreis beträgt damit ${formatEur2(demand)} je kW und Jahr statt bisher ` +
        `${formatEur2(before)}.`
      : ''
  const levyNote = levyRatesAsOfNote(country, info.date)

  return (
    `Netzentgelte und Abgaben sind in diesem Report mit den Sätzen ab ${date} gerechnet. ` +
    `Verbrauch und Börsenpreise stammen aus dem gemessenen Zeitraum vom ${from} bis ${to}. ` +
    '„Heute" bedeutet deshalb: Ihr bisheriger Energiepreis mit diesen Netzentgelten und Abgaben.' +
    demandSentence +
    (levyNote ? ` ${levyNote}` : '')
  )
}

/**
 * Mit gewähltem Stand sind die Kosten „heute" gerechnet, nicht gezahlt — gemessen ist nur der
 * Verbrauch. Die Bausteine dafür; jeder nimmt das Datum aus `ratesAsOfDateText`.
 */
export const ratesAsOfPhrase = (date: string): string =>
  `mit den Netzentgelten und Abgaben ab ${date}`

/** Ersatz für „(gemessen)" an Beschriftungen gerechneter Kosten. */
export const ratesAsOfLabel = (date: string): string => `(Tarifstand ${date})`

/** Vorderseite, geplante PV: die Kosten ohne PV als eigener Satz. */
export const ratesAsOfWithoutPvSentence = (date: string, eur: string): string =>
  `Ohne PV kostet Ihr gemessener Verbrauch mit den Netzentgelten und Abgaben ab ${date} rund ${eur}.`
