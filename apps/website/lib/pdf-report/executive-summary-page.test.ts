import { describe, expect, it } from 'vitest'

import { EXECUTIVE_SUMMARY_CASES, PLANNED_PV_SUMMARY_CASES } from '@/test/executive-summary-cases'
import { executiveSummaryPages } from '@/test/executive-summary-render'

describe('Vorderseite des Detailberichts', () => {
  const cases = { ...EXECUTIVE_SUMMARY_CASES, ...PLANNED_PV_SUMMARY_CASES }
  it.each(Object.keys(cases))('%s: belegt genau eine Seite', async (name) => {
    expect(await executiveSummaryPages(cases[name]!)).toBe(1)
  }, 30_000)
})
