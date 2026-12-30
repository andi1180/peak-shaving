import { netzNoeLastgangCsv, netzNoeLastgangRows } from 'shared/fixtures'
import { describe, expect, it } from 'vitest'

import { rejectIfBeforeAnchor } from './anchor-rule'
import { readUploadedLoadProfile } from './uploaded-load-profile'

/** Netz-NÖ-Export über `days` Tage ab `fromDay`, gelesen wie im Upload-Schritt. */
function upload(fromDay: string, days: number) {
  const isoDays = Array.from({ length: days }, (_, d) =>
    new Date(Date.parse(`${fromDay}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10),
  )
  const outcome = readUploadedLoadProfile({
    content: netzNoeLastgangCsv(netzNoeLastgangRows(isoDays)),
    fileName: 'lastgang.csv',
  })
  if (!outcome.ok) throw new Error('Fixture nicht lesbar')
  return outcome
}

const rejection = ({ profile }: ReturnType<typeof upload>) =>
  rejectIfBeforeAnchor(profile, profile.timezoneMeta)

describe('Lastgang im öffentlichen Rechner', () => {
  it('Beginn vor dem Preisanker, letzte 365 Tage danach: angenommen und gekürzt', () => {
    const outcome = upload('2024-12-15', 400)
    expect(outcome.dataQuality.coveredDays).toBe(365)
    expect(outcome.dataQuality.warnings.at(-1)).toContain('Ausgewertet sind die letzten 365 Tage')
    expect(rejection(outcome)).toBeNull()
  })

  it('auch die letzten 365 Tage beginnen vor dem Anker: weiter abgelehnt', () => {
    expect(rejection(upload('2024-11-01', 400))).toContain(
      'Ihr Lastgang beginnt am 6. Dezember 2024',
    )
  })
})
