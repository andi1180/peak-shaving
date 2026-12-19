import { MONTHS_PER_YEAR, type LoadProfile } from 'shared'

import { utcMsToLocalFields } from '../parser/datetime'

/**
 * Die Abrechnungsmonate eines Lastgangs — die EINE Stelle für Abrechnung (`strategy.ts`),
 * Schwellensuche (`cap-search.ts`) und, über `billedKw`, den EAG-Förderbeitrag Leistung.
 *
 * Gezählt wird CHRONOLOGISCH (Jahr + Monat, lokale Zeit): ein Fenster 05.01.2025–04.01.2026 trägt
 * zwei Jänner mit je eigener Spitze, Schwelle und Reserve. In der Jahressumme teilen sie sich das
 * Zwölftel ihres Kalendermonats nach Tagen; kommt ein Kalendermonat nur einmal vor, trägt er es
 * allein — auch wenn er angebrochen ist.
 */
export type ChronologicalMonth = {
  year: number
  /** 1–12. */
  month: number
  /** Kalendertage des Monats zwischen erstem und letztem Messtag, beide inklusiv. */
  daysInWindow: number
  /** Anteil am Kalendermonat: `daysInWindow` ÷ Tage aller Monate mit demselben Kalendermonat. */
  share: number
}

export type ChronologicalMonths = {
  /** Nur Monate mit mindestens einem Messwert, in der Reihenfolge des Auftretens. */
  months: ChronologicalMonth[]
  /** Je Intervall der Index in `months`. */
  monthOfInterval: number[]
}

const DAY_MS = 24 * 60 * 60_000

export function chronologicalMonths(loadProfile: LoadProfile): ChronologicalMonths {
  const indexByKey = new Map<number, number>()
  const found: Array<{ year: number; month: number }> = []
  let firstDay = Infinity
  let lastDay = -Infinity

  const monthOfInterval = loadProfile.readings.map((r) => {
    const { year, month, day } = utcMsToLocalFields(Date.parse(r.ts), loadProfile.timezoneMeta)
    const dayMs = Date.UTC(year, month - 1, day)
    if (dayMs < firstDay) firstDay = dayMs
    if (dayMs > lastDay) lastDay = dayMs
    const key = year * MONTHS_PER_YEAR + month
    let index = indexByKey.get(key)
    if (index === undefined) {
      index = found.length
      indexByKey.set(key, index)
      found.push({ year, month })
    }
    return index
  })

  const daysByCalendarMonth = new Map<number, number>()
  const days = found.map(({ year, month }) => {
    const from = Math.max(firstDay, Date.UTC(year, month - 1, 1))
    const to = Math.min(lastDay, Date.UTC(year, month, 0))
    const count = Math.round((to - from) / DAY_MS) + 1
    daysByCalendarMonth.set(month, (daysByCalendarMonth.get(month) ?? 0) + count)
    return count
  })

  const months = found.map(({ year, month }, i) => ({
    year,
    month,
    daysInWindow: days[i]!,
    share: days[i]! / daysByCalendarMonth.get(month)!,
  }))
  return { months, monthOfInterval }
}

/** Trägt das Fenster denselben Kalendermonat mehr als einmal? */
export const hasRepeatedCalendarMonth = (months: ChronologicalMonth[]): boolean =>
  new Set(months.map((m) => m.month)).size < months.length

/** Die Monatsangaben, wie der Contract sie trägt (`MonthlyPeakChrono`, `MonthlyCapChrono`). */
export const chronoMonthFields = ({ year, month, daysInWindow, share }: ChronologicalMonth) => ({
  yearMonth: `${year}-${String(month).padStart(2, '0')}`,
  daysInWindow,
  weight: share / MONTHS_PER_YEAR,
})
