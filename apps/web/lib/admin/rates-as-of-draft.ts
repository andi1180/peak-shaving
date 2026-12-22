import {
  RATES_AS_OF_DRAFT_KEY,
  buildLevySchedule,
  findLevyPeriod,
  isIsoCalendarDate,
  readDraftRatesAsOf,
  type LevyContext,
} from 'shared'

/** Ein wählbarer Tarifstand: Beginn einer gepflegten Netzentgelt-Zeile nach dem letzten Messtag. */
export type RatesAsOfOption = { date: string; leviesMaintained: boolean }

/** Was die Tarif-Station über den Tarifstand anzeigt — serverseitig gebildet. */
export type RatesAsOfChoice = {
  /** Letzter Messtag (lokal), `null` ohne Lastgang. */
  lastMeasuredDate: string | null
  options: RatesAsOfOption[]
  /** Der gespeicherte Stand; `onList: false`, wenn er auf keine wählbare Zeile mehr zeigt. */
  stored: { date: string; onList: boolean } | { invalid: true } | null
}

/** Der lokale Kalendertag des letzten Messintervalls; `coveredTo` ist dessen ENDE (halboffen). */
export function lastMeasuredLocalDate(coveredTo: string | null, timeZone: string): string | null {
  if (coveredTo === null) return null
  const endMs = Date.parse(coveredTo)
  if (!Number.isFinite(endMs)) return null
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(endMs - 1))
}

/** Sind am Datum Abgaben gepflegt — dieselbe Auswahl wie im Analyse-Lauf (`buildLevySchedule`). */
export function leviesMaintainedAt(
  subject: { operatorId: string; netzebene: number; meteringVariant: string | null },
  date: string,
  context: LevyContext,
): boolean {
  const schedule = buildLevySchedule(
    subject.operatorId,
    subject.netzebene,
    date,
    date,
    subject.meteringVariant,
    context,
  )
  return findLevyPeriod(schedule.periods, date) !== null
}

/** Die wählbaren Stände: jedes `valid_from` nach dem letzten Messtag, einmal, aufsteigend. */
export function ratesAsOfChoiceOf(
  validFroms: readonly string[],
  lastMeasuredDate: string | null,
  leviesAt: (date: string) => boolean,
  draft: Record<string, unknown>,
): RatesAsOfChoice {
  const dates =
    lastMeasuredDate === null
      ? []
      : [...new Set(validFroms)].filter((date) => date > lastMeasuredDate).sort()
  const options = dates.map((date) => ({ date, leviesMaintained: leviesAt(date) }))
  const read = readDraftRatesAsOf(draft)
  const stored =
    read.kind === 'absent'
      ? null
      : read.kind === 'invalid'
        ? ({ invalid: true } as const)
        : { date: read.date, onList: dates.includes(read.date) }
  return { lastMeasuredDate, options, stored }
}

export type RatesAsOfSavePlan =
  | { ok: true; set: { field: string; value: string }[]; clear: string[] }
  | { ok: false; formError: string }

/** Leer = „wie bisher" (Schlüssel entfernen); sonst nur ein Datum aus der serverseitigen Liste. */
export function planRatesAsOfSave(
  raw: string,
  options: readonly RatesAsOfOption[],
): RatesAsOfSavePlan {
  const value = raw.trim()
  if (value === '') return { ok: true, set: [], clear: [RATES_AS_OF_DRAFT_KEY] }
  if (!isIsoCalendarDate(value)) {
    return { ok: false, formError: 'Bitte einen Tarifstand aus der Liste wählen.' }
  }
  if (!options.some((option) => option.date === value)) {
    return {
      ok: false,
      formError:
        'Für dieses Datum gibt es keine gepflegte Netzentgelt-Zeile dieses Anschlusses nach dem ' +
        'letzten Messtag. Bitte die Seite neu laden und erneut wählen.',
    }
  }
  return { ok: true, set: [{ field: RATES_AS_OF_DRAFT_KEY, value }], clear: [] }
}

/** `2027-01-01` → `01.01.2027`. */
export function formatRatesAsOfDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}
