import {
  OUTLOOK_ALL_DRAFT_KEYS,
  OUTLOOK_DRAFT_KEYS,
  OUTLOOK_REASON_DRAFT_KEY,
  OUTLOOK_REASON_MAX_LENGTH,
  OUTLOOK_REASON_MIN_LENGTH,
  OUTLOOK_VALUE_KEYS,
  outlookScenariosOrdered,
  outlookValueLimits,
  readDraftOutlookReason,
  readDraftOutlookValue,
  type OutlookValueKey,
  type PriceOutlookEntry,
} from 'shared'
import { parseAmountInput } from './analysis-assumptions-draft'

/** Formularfeld je Wert — gleich dem Entwurfsschlüssel. */
export const OUTLOOK_FORM_FIELDS: Record<OutlookValueKey, string> = OUTLOOK_DRAFT_KEYS

/** Eine Prozent-Eingabe; das typografische Minus (U+2212) gilt wie „-". */
export function parseOutlookPercentInput(raw: string): number {
  return parseAmountInput(raw.replace(/\u2212/g, '-'))
}

export type OutlookSavePlan =
  | {
      ok: true
      set: { field: string; value: number | string }[]
      clear: string[]
    }
  | {
      ok: false
      fieldErrors: Record<string, string>
      formError?: string
    }

/**
 * Prüft die acht Eingaben und die Begründung gegen die Tabelle und liefert, was zu schreiben und
 * was zu entfernen ist. Leer = Standardwert; ein Wert gleich dem Standard ist keine Abweichung und
 * wird geleert. Weicht mindestens ein Feld ab, ist die Begründung Pflicht.
 */
export function planOutlookSave(
  raw: Record<OutlookValueKey, string> & { reason: string },
  entry: PriceOutlookEntry | null,
): OutlookSavePlan {
  const fieldErrors: Record<string, string> = {}
  const deviations = new Map<OutlookValueKey, number>()
  const effective = new Map<OutlookValueKey, number>()

  for (const key of OUTLOOK_VALUE_KEYS) {
    const field = OUTLOOK_FORM_FIELDS[key]
    const input = raw[key].trim()
    const fallback = entry?.values[key].percentPerYear
    if (input === '') {
      if (fallback !== undefined) effective.set(key, fallback)
      continue
    }
    const value = parseOutlookPercentInput(input)
    const { min, max } = outlookValueLimits(key)
    if (!(Number.isFinite(value) && value >= min && value <= max)) {
      fieldErrors[field] = `Bitte eine Zahl von ${min} bis ${max} % angeben.`
      continue
    }
    effective.set(key, value)
    if (fallback === undefined || value !== fallback) deviations.set(key, value)
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  if (deviations.size === 0) return { ok: true, set: [], clear: [...OUTLOOK_ALL_DRAFT_KEYS] }

  if (effective.size < OUTLOOK_VALUE_KEYS.length) {
    return {
      ok: false,
      fieldErrors,
      formError:
        'Für dieses Land sind keine Standardwerte hinterlegt. Bitte alle acht Werte eintragen.',
    }
  }
  if (!outlookScenariosOrdered((key) => effective.get(key)!)) {
    return {
      ok: false,
      fieldErrors,
      formError:
        'Die Szenarien müssen aufsteigen: Niedrig ≤ Mittel ≤ Hoch, je für Energie und Netz (Standardwerte eingerechnet).',
    }
  }
  const reason = raw.reason.trim()
  if (reason.length < OUTLOOK_REASON_MIN_LENGTH || reason.length > OUTLOOK_REASON_MAX_LENGTH) {
    fieldErrors[OUTLOOK_REASON_DRAFT_KEY] =
      `Bei einer Abweichung ist eine Begründung Pflicht (${OUTLOOK_REASON_MIN_LENGTH} bis ${OUTLOOK_REASON_MAX_LENGTH} Zeichen).`
    return { ok: false, fieldErrors }
  }

  const set: { field: string; value: number | string }[] = [
    ...[...deviations].map(([key, value]) => ({ field: OUTLOOK_DRAFT_KEYS[key], value })),
    { field: OUTLOOK_REASON_DRAFT_KEY, value: reason },
  ]
  const written = new Set(set.map((item) => item.field))
  return { ok: true, set, clear: OUTLOOK_ALL_DRAFT_KEYS.filter((key) => !written.has(key)) }
}

/** Der gespeicherte Stand fürs Formular (leer = Standard). */
export function readOutlookForm(draft: Record<string, unknown>): {
  values: Record<OutlookValueKey, number | null>
  reason: string | null
} {
  const values = {} as Record<OutlookValueKey, number | null>
  for (const key of OUTLOOK_VALUE_KEYS) values[key] = readDraftOutlookValue(draft, key)
  return { values, reason: readDraftOutlookReason(draft) }
}

/** Ist der Tabellenstand älter als 12 Monate (Stichtag als ISO-Datum)? */
export function outlookStatedOnIsStale(statedOn: string, today: string): boolean {
  const [y, m, d] = statedOn.split('-').map(Number)
  const limit = `${String(y! + 1).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return today > limit
}
