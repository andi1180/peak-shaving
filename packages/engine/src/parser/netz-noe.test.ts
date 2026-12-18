import {
  NETZ_NOE_AUTUMN_DAY,
  NETZ_NOE_HEADER,
  NETZ_NOE_SPRING_DAY,
  netzNoeLastgangCsv,
  netzNoeLastgangRows,
  type NetzNoeRow,
} from 'shared/fixtures'
import { describe, expect, it } from 'vitest'

import { readLoadProfileMetadata } from './metadata'
import { parseLoadProfile } from './parse'

function parsed(content: string) {
  const out = parseLoadProfile({ content, format: 'csv' })
  if (!out.ok) throw new Error(JSON.stringify(out))
  return out
}
function scanned(content: string) {
  const out = readLoadProfileMetadata({ content, format: 'csv' })
  if (!out.ok || out.needsMapping) throw new Error(JSON.stringify(out))
  return out
}
const totalKwh = (rows: NetzNoeRow[]) => rows.reduce((a, r) => a + r.kwh, 0)
const readKwh = (out: ReturnType<typeof parsed>) =>
  out.profile.readings.reduce((a, r) => a + r.gridPowerKw / 4, 0)
const DUPLICATE_WARNING = /doppelte Zeitstempel entfernt/

describe('Netz-NÖ-Export', () => {
  const day = netzNoeLastgangRows(['2026-01-01'])

  it('erkennt den Kopf, liest kWh und legt den ersten Wert auf 00:00–00:15', () => {
    const csv = netzNoeLastgangCsv(day)
    const out = parsed(csv)
    expect(out.detection).toMatchObject({
      adapterId: 'netz_noe',
      unit: 'kWh',
      source: 'import_only',
      columns: { timestamp: 0, value: 1 },
    })
    expect(out.profile.readings).toHaveLength(96)
    // 00:00 Ortszeit (CET), 10 kWh je Viertelstunde = 40 kW.
    expect(out.profile.readings[0]).toEqual({ ts: '2025-12-31T23:00:00.000Z', gridPowerKw: 40 })
    expect(scanned(csv)).toMatchObject({
      coveredFrom: '2025-12-31T23:00:00.000Z',
      coveredTo: '2026-01-01T23:00:00.000Z',
      rowCount: 96,
      gaps: [],
    })
  })

  it('Qualität und Blindverbrauch ändern nichts; der Kopfvergleich ist tolerant', () => {
    const full = parsed(netzNoeLastgangCsv(day)).profile
    const bare = parsed(netzNoeLastgangCsv(day, 'Messzeitpunkt;Verbrauch (kWh)'))
    const sloppy = parsed(netzNoeLastgangCsv(day, ' MESSZEITPUNKT ;verbrauch(KWH);qualität'))
    expect(bare.detection.adapterId).toBe('netz_noe')
    expect(bare.profile).toEqual(full)
    expect(sloppy.profile).toEqual(full)
  })

  it('Frühjahr: fehlende Stempel 02:00–02:45 sind keine Lücke', () => {
    const rows = netzNoeLastgangRows(['2026-03-28', NETZ_NOE_SPRING_DAY, '2026-03-30'])
    const csv = netzNoeLastgangCsv(rows)
    const out = parsed(csv)
    expect(out.profile.readings).toHaveLength(96 + 92 + 96)
    expect(out.dataQuality.gapsInterpolated).toBe(0)
    expect(readKwh(out)).toBeCloseTo(totalKwh(rows), 6)
    expect(scanned(csv).gaps).toEqual([])
  })

  it('Herbst: alle 8 Werte der Umstellungsstunde bleiben in Dateireihenfolge erhalten', () => {
    const rows = netzNoeLastgangRows([NETZ_NOE_AUTUMN_DAY])
    const csv = netzNoeLastgangCsv(rows)
    const out = parsed(csv)
    expect(out.profile.readings).toHaveLength(100)
    expect(out.profile.readings.map((r) => r.gridPowerKw / 4)).toEqual(
      rows.map((r) => expect.closeTo(r.kwh, 6)),
    )
    expect(out.dataQuality.gapsInterpolated).toBe(0)
    expect(out.dataQuality.warnings.join()).not.toMatch(DUPLICATE_WARNING)
    expect(readKwh(out)).toBeCloseTo(totalKwh(rows), 6)
    expect(scanned(csv)).toMatchObject({ rowCount: 100, gaps: [] })
  })

  it('Herbst: fehlt der erste Sommerzeit-Wert, bleibt der Winterzeit-Wert an seiner Stelle', () => {
    const rows = netzNoeLastgangRows([NETZ_NOE_AUTUMN_DAY])
    const lines = netzNoeLastgangCsv(rows).split('\r\n')
    lines[8] = '25.10.2026 02:00;-;L1;0,030000' // Zeile 8 = erstes 02:00 (Intervall 01:45–02:00)
    const out = parsed(lines.join('\r\n'))
    expect(out.dataQuality.gapsInterpolated).toBe(1)
    expect(out.profile.readings[11]!.gridPowerKw / 4).toBeCloseTo(rows[11]!.kwh, 6)
  })

  it('eine Einspeisespalte wird nicht still ignoriert → generische Erkennung', () => {
    const csv = netzNoeLastgangCsv(day, NETZ_NOE_HEADER.replace('Blindverbrauch (kvarh)', 'Einspeisung (kWh)'))
    expect(parsed(csv).detection).toMatchObject({ adapterId: 'generic', source: 'import_export_split' })
  })
})

describe('ohne Netz-NÖ-Merkmal bleibt alles wie bisher', () => {
  it('„Messzeitpunkt;Wert (kWh)" zählt als Intervallbeginn, der Herbst wird dedupliziert', () => {
    const rows = netzNoeLastgangRows([NETZ_NOE_AUTUMN_DAY])
    const out = parsed(netzNoeLastgangCsv(rows, 'Messzeitpunkt;Wert (kWh)'))
    expect(out.detection.adapterId).toBe('generic')
    expect(out.profile.readings[0]!.ts).toBe('2026-10-24T22:15:00.000Z')
    expect(out.dataQuality.warnings.join()).toMatch(DUPLICATE_WARNING)
  })

  it.each(['Blindverbrauch', 'Wirkung kVArh', 'Q_kvar', 'Q (var)', 'Verbrauch (KVARH)'])(
    'die Blindspalte „%s" ist keine Wert-Spalte',
    (reactive) => {
      const rows = netzNoeLastgangRows(['2026-01-01'])
      const out = parsed(netzNoeLastgangCsv(rows, `Zeitstempel;Wert (kWh);Status;${reactive}`))
      expect(out.detection).toMatchObject({ source: 'import_only', columns: { value: 1 } })
    },
  )

  it('„var" nur als eigenes Wort: „Variante" bleibt eine Wert-Spalte', () => {
    const rows = netzNoeLastgangRows(['2026-01-01'])
    const out = parseLoadProfile({
      content: netzNoeLastgangCsv(rows, 'Zeitstempel;Wert (kWh);Status;Variante'),
      format: 'csv',
    })
    expect(out).toMatchObject({ ok: false, kind: 'needs_mapping' })
  })
})
