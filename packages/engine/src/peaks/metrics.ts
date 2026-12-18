import { MONTHS_PER_YEAR, type AnalysisResult, type LoadProfile, type PeakDistribution } from 'shared'

import { utcMsToLocalFields } from '../parser/datetime'
import {
  chronologicalMonths,
  hasRepeatedCalendarMonth,
  type ChronologicalMonth,
} from './chronological-months'

// Spitzenerkennung (§3.4). Reine, deterministische Funktionen über den Ist-Lastgang.
// Nur der POSITIVE Anteil von `gridPowerKw` zählt als Bezug — Einspeisung (negativ)
// bleibt für Spitzen/Kosten irrelevant.

const drawKw = (gridPowerKw: number): number => Math.max(0, gridPowerKw)

/** Jahreshöchstwert des Bezugs (§3.4). 0 bei leerem oder rein einspeisendem Profil. */
export function positiveAnnualPeakKw(loadProfile: LoadProfile): number {
  let max = 0
  for (const r of loadProfile.readings) {
    const d = drawKw(r.gridPowerKw)
    if (d > max) max = d
  }
  return max
}

/**
 * 12 Monats-Höchstwerte des Bezugs (§3.4), Index 0 = Jänner.
 * Monatsgrenzen nach LOKALER Zeit (`loadProfile.timezoneMeta`), nicht UTC — österreichische
 * Abrechnungsperioden folgen der lokalen Wanduhr, nicht dem UTC-Kalendertag. Nur für die ANZEIGE:
 * kommt ein Kalendermonat zweimal vor, steht hier das Maximum. Abgerechnet wird chronologisch
 * (`coveredMonthlyPeaksKw`).
 */
export function positiveMonthlyPeaksKw(loadProfile: LoadProfile): number[] {
  const peaks = new Array(12).fill(0) as number[]
  for (const r of loadProfile.readings) {
    const d = drawKw(r.gridPowerKw)
    if (d === 0) continue
    const { month } = utcMsToLocalFields(Date.parse(r.ts), loadProfile.timezoneMeta)
    const idx = month - 1
    if (d > (peaks[idx] ?? 0)) peaks[idx] = d
  }
  return peaks
}

/** Die Bezugsspitze je chronologischem Monat, in der Reihenfolge von `chronologicalMonths`. */
function chronologicalPeaks(loadProfile: LoadProfile): Array<ChronologicalMonth & { peakKw: number }> {
  const { months, monthOfInterval } = chronologicalMonths(loadProfile)
  const peaks = new Array<number>(months.length).fill(0)
  loadProfile.readings.forEach((r, i) => {
    const m = monthOfInterval[i]!
    const d = drawKw(r.gridPowerKw)
    if (d > peaks[m]!) peaks[m] = d
  })
  return months.map((m, i) => ({ ...m, peakKw: peaks[i]! }))
}

/**
 * Abgerechnete Bezugsspitze je BELEGTEM Kalendermonat (§3.5), in Kalenderreihenfolge. Ein Monat gilt
 * als belegt, sobald er mindestens EINEN Messwert trägt — auch mit Bezugsspitze 0 (reiner
 * Einspeise-Monat). Monate GANZ OHNE Messwert erscheinen NICHT: ein Teiljahr verdünnte die Spitze
 * unter `monthly_max_average` sonst durch strukturelle Nullen.
 *
 * Kommt ein Kalendermonat zweimal vor, hat jeder Teil seine eigene Spitze, und der Wert ist ihr
 * nach Tagen gewichtetes Mittel (`chronologicalMonths`) — nicht ihr Maximum wie in
 * `positiveMonthlyPeaksKw`, das nur die Anzeige speist. Die Mindestleistung greift je Teil.
 */
export function coveredMonthlyPeaksKw(loadProfile: LoadProfile, minBillableKw = 0): number[] {
  const billed = new Array<number | undefined>(MONTHS_PER_YEAR).fill(undefined)
  for (const { month, share, peakKw } of chronologicalPeaks(loadProfile)) {
    billed[month - 1] = (billed[month - 1] ?? 0) + Math.max(peakKw, minBillableKw) * share
  }
  return billed.filter((kw): kw is number => kw !== undefined)
}

/** Anzahl der Kalendermonate mit mindestens einem Messwert — die Monate, die `billedKw` abdeckt. */
export function coveredMonthCount(loadProfile: LoadProfile): number {
  return new Set(chronologicalMonths(loadProfile).months.map((m) => m.month)).size
}

/**
 * Das Contract-Feld `current.monthlyPeaksChrono` — nur gesetzt, wenn ein Kalendermonat mehrfach
 * vorkommt; alle übrigen Ergebnisse bleiben bitgleich.
 */
export function monthlyPeaksChronoField(
  loadProfile: LoadProfile,
): Pick<AnalysisResult['current'], 'monthlyPeaksChrono'> {
  const peaks = chronologicalPeaks(loadProfile)
  if (!hasRepeatedCalendarMonth(peaks)) return {}
  return {
    monthlyPeaksChrono: peaks.map(({ year, month, daysInWindow, share, peakKw }) => ({
      yearMonth: `${year}-${String(month).padStart(2, '0')}`,
      peakKw,
      daysInWindow,
      weight: share / MONTHS_PER_YEAR,
    })),
  }
}

/** [ANNAHME] N=10 — im Pflichtenheft §3.4 nicht beziffert, folgt CLAUDE_PEAKSHAVING.md. */
export const TOP_PEAKS_N = 10

/** Top-N Bezugsspitzen mit Zeitstempel, absteigend sortiert (§3.4). */
export function topPeaksKw(
  loadProfile: LoadProfile,
  n: number = TOP_PEAKS_N,
): Array<{ ts: string; kw: number }> {
  const draws = loadProfile.readings
    .map((r) => ({ ts: r.ts, kw: drawKw(r.gridPowerKw) }))
    .filter((r) => r.kw > 0)
  draws.sort((a, b) => b.kw - a.kw)
  return draws.slice(0, n)
}

/**
 * [ANNAHME, fixiert mit dieser Implementierung] Verteilung der Bezugsspitzen — je Bucket
 * der MAXIMALE Bezug (kW), nicht Anzahl der Intervalle oder aufsummierte Energie (siehe
 * Begründung am `PeakDistribution`-Typ in packages/shared).
 */
export function peakDistribution(loadProfile: LoadProfile): PeakDistribution {
  const byWeekday = new Array(7).fill(0) as number[]
  const byHour = new Array(24).fill(0) as number[]
  const byMonth = new Array(12).fill(0) as number[]
  for (const r of loadProfile.readings) {
    const d = drawKw(r.gridPowerKw)
    if (d === 0) continue
    const { weekday, hour, month } = utcMsToLocalFields(Date.parse(r.ts), loadProfile.timezoneMeta)
    if (d > (byWeekday[weekday] ?? 0)) byWeekday[weekday] = d
    if (d > (byHour[hour] ?? 0)) byHour[hour] = d
    if (d > (byMonth[month - 1] ?? 0)) byMonth[month - 1] = d
  }
  return { byWeekday, byHour, byMonth }
}
