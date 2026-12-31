import { describe, expect, it, vi } from 'vitest'

import { EXECUTIVE_SUMMARY_CASES } from '@/test/executive-summary-cases'
import { executiveSummaryPages } from '@/test/executive-summary-render'

/* Positivkontrolle des Ein-Seiten-Tests: mit zwanzigfachem Satz muss der Worst-Case überlaufen. */
vi.mock('./customer-report-copy', async (importOriginal) => {
  const original = await importOriginal<typeof import('./customer-report-copy')>()
  return {
    ...original,
    detailReportCopy: (report: Parameters<typeof original.detailReportCopy>[0]) => {
      const copy = original.detailReportCopy(report)
      return { ...copy, headline: Array.from({ length: 20 }, () => copy.headline).flat() }
    },
  }
})

describe('Vorderseite: Positivkontrolle der Seitenmessung', () => {
  it('schlägt an, wenn der Satz oben zwanzigmal steht', async () => {
    expect(await executiveSummaryPages(EXECUTIVE_SUMMARY_CASES['Worst Case']!)).toBeGreaterThan(
      1,
    )
  }, 30_000) // rendert das ganze Dokument mit Überlauf; unter Volllast über 5 s
})
