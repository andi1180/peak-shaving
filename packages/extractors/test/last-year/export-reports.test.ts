import { netzNoeLastgangCsv, netzNoeLastgangRows } from 'shared/fixtures'
import { describe, expect, it, vi } from 'vitest'

import { BASE_DRAFT, BATTERY_CATALOG } from '../golden/gewerbe-geplante-pv-kappung/fixture'

vi.mock('server-only', () => ({}))

/** Mit Anlagenberichten zählt der gemeinsame Zeitraum — gekürzt wird erst danach. */

const daysFrom = (fromDay: string, days: number) =>
  Array.from({ length: days }, (_, d) =>
    new Date(Date.parse(`${fromDay}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10),
  )

/** 383 Tage, 01.11.2025–18.11.2026; mittags kein Bezug. */
const LOAD_CSV = netzNoeLastgangCsv(
  netzNoeLastgangRows(daysFrom('2025-11-01', 383)).map(({ stamp }) => {
    const hour = Number(stamp.slice(11, 13))
    return { stamp, kwh: hour >= 10 && hour < 14 ? 0 : 5 }
  }),
)

const reportCsv = (fromDay: string, days: number) =>
  [
    'Statistischer Zeitraum,Netzeinspeisung (kWh),Netzbezug (kWh)',
    ...daysFrom(fromDay, days).flatMap((day) =>
      Array.from({ length: 24 }, (_, h) => h)
        .filter((h) => !(day === '2026-03-29' && h === 2))
        .map(
          (h) =>
            `${day} ${String(h).padStart(2, '0')}:00:00,${h >= 11 && h < 13 ? 4 : 0},${h >= 10 && h < 14 ? 0 : 20}`,
        ),
    ),
  ].join('\n')

async function run(report: string) {
  const { runAnalysisFromMeteringPointDraft } = await import('../../src/analysis/run-from-draft')
  const draft = {
    ...BASE_DRAFT,
    _exportReports: {
      documents: [{ documentId: 'bericht', filename: 'bericht.csv' }],
      summary: {
        from: '2025-10-31T23:00:00.000Z',
        to: '2026-11-18T23:00:00.000Z',
        hours: 0,
        missingHours: 0,
        duplicateHours: 0,
        ambiguousHours: 0,
        skippedRows: 0,
        exportKwh: 0,
        importKwh: 0,
      },
    },
  }
  return runAnalysisFromMeteringPointDraft('zaehlpunkt', {
    batteryCatalog: BATTERY_CATALOG.slice(0, 1),
    readMeteringPoint: async () => ({ draft, sourceDocumentId: 'lastgang' }),
    readDocument: async (id) => ({
      bytes: new TextEncoder().encode(id === 'lastgang' ? LOAD_CSV : report).buffer as ArrayBuffer,
      filename: id === 'lastgang' ? 'lastgang.csv' : 'bericht.csv',
    }),
  })
}

describe('Lastgang über 383 Tage mit Anlagenbericht', () => {
  it('Überlappung 351 Tage: nichts gekürzt', async () => {
    const { result, loadProfile } = await run(reportCsv('2025-12-03', 351))
    expect(loadProfile.source).toBe('net_signed')
    expect(loadProfile.readings).toHaveLength(351 * 96)
    expect(result.dataQuality.coveredDays).toBe(351)
    expect(result.dataQuality.warnings.join()).not.toContain('Ausgewertet sind')
  })

  it('Überlappung 383 Tage: die letzten 365 Tage', async () => {
    const { result, loadProfile } = await run(reportCsv('2025-11-01', 383))
    expect(loadProfile.source).toBe('net_signed')
    expect(loadProfile.readings).toHaveLength(365 * 96)
    expect(loadProfile.readings[0]!.ts).toBe('2025-11-18T23:00:00.000Z')
    expect(result.dataQuality.coveredDays).toBe(365)
    expect(result.dataQuality.warnings.join()).toContain('Ausgewertet sind die letzten 365 Tage')
  })
})
