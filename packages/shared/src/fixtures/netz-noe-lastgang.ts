/**
 * Synthetischer Lastgang im Layout eines Netz-NÖ-Exports: UTF-8 mit BOM, CRLF, Zeitstempel = ENDE der
 * Viertelstunde in Ortszeit. Am 29.03.2026 fehlen die Stempel 02:00–02:45, am 25.10.2026 kommen sie
 * zweimal hintereinander vor (Sommer-, dann Winterzeit). Die Stempel sind ausgezählt statt über eine
 * Zeitzonen-Funktion erzeugt, damit die Tests nicht gegen die eigene Umrechnung prüfen.
 */

export const NETZ_NOE_HEADER = 'Messzeitpunkt;Verbrauch (kWh);Qualität;Blindverbrauch (kvarh)'
export const NETZ_NOE_SPRING_DAY = '2026-03-29'
export const NETZ_NOE_AUTUMN_DAY = '2026-10-25'

export type NetzNoeRow = { stamp: string; kwh: number }

const pad = (x: number) => String(x).padStart(2, '0')
const decimal = (x: number) => x.toFixed(6).replace('.', ',')

/** Zeilen eines Ortszeit-Tages (ISO-Datum) in Dateireihenfolge; der letzte Stempel ist 00:00 des Folgetags. */
function rowsOfDay(isoDay: string): string[] {
  const label = (slot: number) => {
    const d = new Date(Date.parse(`${isoDay}T00:00:00Z`) + slot * 15 * 60_000)
    return (
      `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ` +
      `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
    )
  }
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => label(from + i))
  // Stempel 8–11 = 02:00, 02:15, 02:30, 02:45.
  if (isoDay === NETZ_NOE_SPRING_DAY) return [...range(1, 7), ...range(12, 96)]
  if (isoDay === NETZ_NOE_AUTUMN_DAY) return [...range(1, 11), ...range(8, 96)]
  return range(1, 96)
}

/** Aufeinanderfolgende Tage; jeder Wert ist innerhalb der Datei eindeutig. */
export function netzNoeLastgangRows(isoDays: string[]): NetzNoeRow[] {
  return isoDays.flatMap(rowsOfDay).map((stamp, i) => ({ stamp, kwh: 10 + i * 0.01 }))
}

export function netzNoeLastgangCsv(rows: NetzNoeRow[], header = NETZ_NOE_HEADER): string {
  const columns = header.split(';').length
  const lines = rows.map((r, i) =>
    [r.stamp, decimal(r.kwh), 'L1', decimal(0.03 + (i % 5) * 0.5)].slice(0, columns).join(';'),
  )
  return '\uFEFF' + [header, ...lines].join('\r\n') + '\r\n'
}
