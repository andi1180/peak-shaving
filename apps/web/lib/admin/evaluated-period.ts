import {
  lastYearPeriod,
  measuredPeriodDates,
  readStoredExportReports,
  type MeasuredPeriod,
} from 'shared'

import type { MeteringPointSummary } from './metering-points'

type LoadPeriod = Pick<
  MeteringPointSummary,
  'profileSource' | 'coveredFrom' | 'coveredTo' | 'draft'
>

const TIME_ZONE = 'Europe/Vienna'

/** Die letzten 365 Tage eines längeren Lastgangs — dieselbe Regel wie im Analyse-Lauf; sonst `null`. */
function lastYearOf(point: LoadPeriod): MeasuredPeriod | null {
  if (point.profileSource !== 'upload') return null
  if (point.coveredFrom === null || point.coveredTo === null) return null
  return lastYearPeriod({ fromIso: point.coveredFrom, toIso: point.coveredTo }, TIME_ZONE)
}

/** Hinweis der Lastgang-Station; `null` bis 365 Tage und beim Standardprofil. */
export function evaluatedPeriodNote(point: LoadPeriod): string | null {
  const period = lastYearOf(point)
  if (period === null) return null
  if (readStoredExportReports(point.draft) !== null) {
    return (
      'Ausgewertet werden höchstens die letzten 365 Tage des gemeinsamen Zeitraums mit den ' +
      'Anlagenberichten.'
    )
  }
  const { from, to } = measuredPeriodDates(period, TIME_ZONE)
  return `Ausgewertet werden die letzten 365 Tage: ${from} bis ${to}.`
}

/** Beginn des ausgewerteten Zeitraums; mit Anlagenberichten unverändert der Beginn der Datei. */
export function evaluatedFrom(point: LoadPeriod): string | null {
  if (readStoredExportReports(point.draft) !== null) return point.coveredFrom
  return lastYearOf(point)?.fromIso ?? point.coveredFrom
}
