import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// Die echten Server-Actions ziehen `server-only`; die Darstellung braucht sie nicht.
vi.mock('@/lib/admin/data-entry-actions', () => ({}))

import type { MeteringPointSummary } from '@/lib/admin/metering-points'
import { LoadProfileSummary } from './data-entry-load-profile'

const render = (coveredFrom: string) =>
  renderToStaticMarkup(
    <LoadProfileSummary
      number={1}
      point={
        {
          id: 'zp',
          profileSource: 'upload',
          sourceDocumentId: 'lastgang',
          intervalMinutes: 15,
          coveredFrom,
          coveredTo: '2026-11-30T23:00:00.000Z',
          gaps: [],
          draft: {},
        } as unknown as MeteringPointSummary
      }
    />,
  )

describe('Lastgang-Station: ausgewerteter Zeitraum', () => {
  it('steht nur bei mehr als 365 Tagen unter dem Zeitraum', () => {
    expect(render('2025-10-30T23:00:00.000Z')).toContain(
      'Ausgewertet werden die letzten 365 Tage: 01.12.2025 bis 30.11.2026.',
    )
    expect(render('2025-11-30T23:00:00.000Z')).not.toContain('Ausgewertet werden')
  })
})
