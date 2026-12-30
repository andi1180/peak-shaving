import { describe, expect, it } from 'vitest'

import { evaluatedFrom, evaluatedPeriodNote } from './evaluated-period'

const LONG = {
  profileSource: 'upload' as const,
  coveredFrom: '2025-10-30T23:00:00.000Z',
  coveredTo: '2026-11-30T23:00:00.000Z',
  draft: {},
}
const ONE_YEAR = { ...LONG, coveredFrom: '2025-11-30T23:00:00.000Z' }
const WITH_REPORTS = {
  _exportReports: {
    documents: [{ documentId: 'bericht', filename: 'bericht.csv' }],
    summary: {
      from: '2025-10-30T23:00:00.000Z',
      to: '2026-11-30T23:00:00.000Z',
      hours: 9504,
      missingHours: 0,
      duplicateHours: 0,
      ambiguousHours: 0,
      skippedRows: 0,
      exportKwh: 0,
      importKwh: 0,
    },
  },
}

describe('Ausgewerteter Zeitraum im Admin', () => {
  it('nennt bei mehr als 365 Tagen die letzten 365 und nimmt deren Beginn als Stichtag', () => {
    expect(evaluatedPeriodNote(LONG)).toBe(
      'Ausgewertet werden die letzten 365 Tage: 01.12.2025 bis 30.11.2026.',
    )
    expect(evaluatedFrom(LONG)).toBe('2025-11-30T23:00:00.000Z')
  })

  it('mit Anlagenberichten: Hinweis ohne Daten, Stichtag bleibt der Dateibeginn', () => {
    const point = { ...LONG, draft: WITH_REPORTS }
    expect(evaluatedPeriodNote(point)).toBe(
      'Ausgewertet werden höchstens die letzten 365 Tage des gemeinsamen Zeitraums mit den Anlagenberichten.',
    )
    expect(evaluatedFrom(point)).toBe(LONG.coveredFrom)
  })

  it.each([
    ['365 Tage', ONE_YEAR],
    ['Standardprofil', { ...LONG, profileSource: 'standard' as const }],
    ['ohne Lastgang', { ...LONG, profileSource: null, coveredFrom: null, coveredTo: null }],
  ])('%s: kein Hinweis, Beginn unverändert', (_name, point) => {
    expect(evaluatedPeriodNote(point)).toBeNull()
    expect(evaluatedFrom(point)).toBe(point.coveredFrom)
  })
})
