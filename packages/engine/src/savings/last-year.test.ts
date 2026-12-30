import type { LoadProfile } from 'shared'
import { netzNoeLastgangCsv, netzNoeLastgangRows } from 'shared/fixtures'
import { describe, expect, it } from 'vitest'

import { parseLoadProfile } from '../parser'
import { coveredDaysOf } from './annualization'
import { loadOfLastYear } from './last-year'

const STEP_MS = 900_000
const END_MS = Date.parse('2026-11-30T23:00:00Z') // 01.12.2026 00:00 Ortszeit

/** Lastgang mit `slots` Viertelstunden bis `END_MS`. */
function load(slots: number, patch: Partial<LoadProfile> = {}, gapsInterpolated = 0) {
  const profile: LoadProfile = {
    readings: Array.from({ length: slots }, (_, i) => ({
      ts: new Date(END_MS - (slots - i) * STEP_MS).toISOString(),
      gridPowerKw: i,
    })),
    intervalMinutes: 15,
    timezoneMeta: 'Europe/Vienna',
    source: 'import_only',
    ...patch,
  }
  return {
    ok: true as const,
    profile,
    dataQuality: {
      coveredDays: coveredDaysOf(profile),
      coveredMonths: 12,
      gapsInterpolated,
      largestGapSlots: gapsInterpolated,
      warnings: ['Warnung der Datei'],
    },
  }
}

const days = (n: number) => Math.round(n * 96)

describe('loadOfLastYear', () => {
  it.each([days(364), days(365), days(365) + 1, days(365.4)])(
    '%d Viertelstunden: dasselbe Objekt',
    (slots) => {
      const input = load(slots)
      expect(loadOfLastYear(input)).toBe(input)
    },
  )

  it.each([366, 396, 730])('%d Tage: die letzten 365 Tage, Abdeckung neu gebildet', (n) => {
    const input = load(days(n), {}, 3)
    const out = loadOfLastYear(input)
    expect(out.profile.readings).toEqual(input.profile.readings.slice(-days(365)))
    expect(out.dataQuality).toMatchObject({
      coveredDays: 365,
      coveredMonths: 12,
      gapsInterpolated: 3,
      largestGapSlots: 3,
    })
    expect(coveredDaysOf(out.profile)).toBe(365)
    expect(input.profile.readings).toHaveLength(days(n))
  })

  it('nennt beide Zeiträume, den Satz zu Lücken nur bei gemeldeten Lücken', () => {
    const sentence =
      'Ihr Lastgang umfasst 396 Tage (31.10.2025–30.11.2026). Ausgewertet sind die letzten 365 Tage ' +
      '(01.12.2025–30.11.2026), damit „pro Jahr“ genau ein Jahr ist.'
    expect(loadOfLastYear(load(days(396))).dataQuality.warnings).toEqual([
      'Warnung der Datei',
      sentence,
    ])
    expect(loadOfLastYear(load(days(396), {}, 1)).dataQuality.warnings.at(-1)).toBe(
      `${sentence} Die Angaben zu Lücken gelten für die ganze Datei.`,
    )
  })

  it('ein Standardprofil wird nie gekürzt', () => {
    const input = load(days(396), { source: 'standard_profile' })
    expect(loadOfLastYear(input)).toBe(input)
  })

  it('Datei mit Stempeln am Intervallende: Beginn ist lokale Mitternacht', () => {
    const isoDays = Array.from({ length: 396 }, (_, d) =>
      new Date(Date.parse('2025-10-31T00:00:00Z') + d * 86_400_000).toISOString().slice(0, 10),
    )
    const parsed = parseLoadProfile({
      content: netzNoeLastgangCsv(netzNoeLastgangRows(isoDays)),
      fileName: 'lastgang.csv',
    })
    if (!parsed.ok) throw new Error('Fixture nicht lesbar')
    const { profile, dataQuality } = loadOfLastYear(parsed)
    expect(profile.readings[0]!.ts).toBe('2025-11-30T23:00:00.000Z')
    expect(dataQuality.coveredDays).toBe(365)
  })
})
