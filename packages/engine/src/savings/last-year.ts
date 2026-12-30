import {
  analysisWindow,
  lastYearPeriod,
  measuredPeriodDates,
  measuredPeriodDays,
  type LoadProfile,
  type MeasuredPeriod,
} from 'shared'

import { countCoveredMonths } from '../parser/datetime'
import type { DataQuality } from '../parser/types'

/**
 * Ein Lastgang über mehr als 365 Tage wird auf die letzten 365 Tage gekürzt, bevor gerechnet wird —
 * sonst stünde die Summe über 13 Monate unter „pro Jahr" (`annualizationFactor` skaliert nie nach
 * unten). Bewusst nicht im Parser: Rechnungsabgleich, Metadaten und PVGIS brauchen die ganze Datei.
 */

type MeasuredLoad = { profile: LoadProfile; dataQuality: DataQuality }

function measuredPeriodOf(profile: LoadProfile): MeasuredPeriod | null {
  const window = analysisWindow(profile)
  if (window === null) return null
  const endMs = Date.parse(window.endIso) + profile.intervalMinutes * 60_000
  return { fromIso: window.startIso, toIso: new Date(endMs).toISOString() }
}

/** Der ausgewertete Zeitraum, wenn gekürzt werden muss; `null` heisst „der ganze Lastgang". */
export function evaluationPeriodOf(profile: LoadProfile): MeasuredPeriod | null {
  if (profile.source === 'standard_profile') return null
  const period = measuredPeriodOf(profile)
  return period === null ? null : lastYearPeriod(period, profile.timezoneMeta)
}

/** Die Werte einer Reihe innerhalb des (halboffenen) Zeitraums. */
export function readingsInPeriod<T extends { ts: string }>(
  readings: readonly T[],
  period: MeasuredPeriod,
): T[] {
  const fromMs = Date.parse(period.fromIso)
  const toMs = Date.parse(period.toIso)
  return readings.filter(({ ts }) => {
    const ms = Date.parse(ts)
    return ms >= fromMs && ms < toMs
  })
}

/**
 * Der Lastgang ab dem ausgewerteten Zeitraum; ohne Kürzung dasselbe Objekt. `coveredDays` und
 * `coveredMonths` entstehen neu, Lückenangaben und Warnungen bleiben die der ganzen Datei.
 */
export function loadInPeriod<T extends MeasuredLoad>(load: T, period: MeasuredPeriod | null): T {
  const whole = period === null ? null : measuredPeriodOf(load.profile)
  if (period === null || whole === null) return load
  const { profile, dataQuality } = load
  const readings = readingsInPeriod(profile.readings, period)
  return {
    ...load,
    profile: { ...profile, readings },
    dataQuality: {
      ...dataQuality,
      coveredDays: measuredPeriodDays(period),
      coveredMonths: countCoveredMonths(
        readings.map((r) => Date.parse(r.ts)),
        profile.timezoneMeta,
      ),
      warnings: [
        ...dataQuality.warnings,
        lastYearWarning(whole, period, profile.timezoneMeta, dataQuality.gapsInterpolated > 0),
      ],
    },
  }
}

/** Kürzt einen gelesenen Lastgang auf die letzten 365 Tage; bis 365 Tage dasselbe Objekt. */
export function loadOfLastYear<T extends MeasuredLoad>(load: T): T {
  return loadInPeriod(load, evaluationPeriodOf(load.profile))
}

function lastYearWarning(
  whole: MeasuredPeriod,
  used: MeasuredPeriod,
  timeZone: string,
  hasGaps: boolean,
): string {
  const range = (period: MeasuredPeriod) => {
    const { from, to } = measuredPeriodDates(period, timeZone)
    return `${from}–${to}`
  }
  return (
    `Ihr Lastgang umfasst ${measuredPeriodDays(whole)} Tage (${range(whole)}). Ausgewertet sind die ` +
    `letzten 365 Tage (${range(used)}), damit „pro Jahr“ genau ein Jahr ist.` +
    (hasGaps ? ' Die Angaben zu Lücken gelten für die ganze Datei.' : '')
  )
}
