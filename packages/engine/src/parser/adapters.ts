import type { LoadSource } from 'shared'

import type { DateFormat } from './datetime'
import { classifyRole, isReactiveHeader } from './detect'
import type { DecimalSeparator } from './number'
import type { ColumnMapping, RawCell, TimestampMarks, Unit } from './types'

export type AdapterContext = {
  matrix: RawCell[][]
  headerRow: number | null
  /** Kleingeschriebene Header-Zellen (leer, wenn kein Header). */
  headers: string[]
  fileName?: string
}

export type AdapterHints = Partial<{
  columns: ColumnMapping
  unit: Unit
  source: LoadSource
  dateFormat: DateFormat
  decimal: DecimalSeparator
  timezone: string
  /**
   * Zeitstempel-Konvention des Anbieters; ohne Angabe entscheidet wie bisher der Spaltenkopf. Nur mit
   * `interval_end` von hier wird auch die doppelte Herbststunde nach Dateireihenfolge aufgelöst.
   */
  timestampMarks: TimestampMarks
}>

export interface FormatAdapter {
  id: string
  label: string
  /** Erkennt ein konkretes Anbieter-Format. `null` = kein Match → nächster Adapter bzw. generische Erkennung. */
  match(ctx: AdapterContext): AdapterHints | null
}

/** Kopfvergleich ohne Gross-/Kleinschreibung, Leerzeichen und BOM (`\s` schliesst U+FEFF ein). */
function headerKey(header: string): string {
  return header.toLowerCase().replace(/\s+/g, '')
}

/** Index der EINZIGEN Spalte mit diesem Kopf; bei keiner oder mehreren `null`. */
function uniqueColumn(headers: string[], key: string): number | null {
  const hits = headers.flatMap((h, i) => (headerKey(h) === key ? [i] : []))
  return hits.length === 1 ? hits[0]! : null
}

/**
 * Netz NÖ: „Messzeitpunkt;Verbrauch (kWh)[;Qualität][;Blindverbrauch (kvarh)]". Der Messzeitpunkt ist
 * das Intervall-ENDE (erster Wert eines Tages 00:15), was der Kopf nicht verrät.
 */
const netzNoe: FormatAdapter = {
  id: 'netz_noe',
  label: 'Netz NÖ',
  match({ headers }) {
    const timestamp = uniqueColumn(headers, 'messzeitpunkt')
    const value = uniqueColumn(headers, 'verbrauch(kwh)')
    if (timestamp == null || value == null) return null
    // Eine Einspeisespalte still zu ignorieren verfälschte den Lastgang → generische Erkennung.
    if (headers.some((h) => !isReactiveHeader(h) && classifyRole(h) === 'feed_in')) return null
    return {
      columns: { timestamp, value },
      unit: 'kWh',
      source: 'import_only',
      timestampMarks: 'interval_end',
    }
  },
}

/**
 * Adapter-Registry (§3.2) — Erweiterungspunkt für Anbieter-Formate, deren Konvention sich nicht aus
 * der Datei selbst ergibt. Alles andere (u. a. Wiener Netze) trägt die generische Erkennung in
 * `detect.ts`; weitere Formate (OP#4) kommen hier dazu, ohne sie zu ändern.
 */
export const adapters: FormatAdapter[] = [netzNoe]

/** Erster Adapter, der matcht, gewinnt; sonst null (→ generische Erkennung). */
export function matchAdapter(ctx: AdapterContext): { id: string; hints: AdapterHints } | null {
  for (const a of adapters) {
    const hints = a.match(ctx)
    if (hints) return { id: a.id, hints }
  }
  return null
}
