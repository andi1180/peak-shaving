import { describe, expect, it } from 'vitest'

import {
  REPORT_OPTIONAL_SECTIONS,
  reportSectionEnabled,
  reportSectionOnByDefault,
  readReportSectionSelection,
} from './report-sections'

describe('Auswahl der Report-Bausteine', () => {
  it('fehlende Liste: alle ausser „Monatsspitzen" und „Ausblick" — dieselbe Vorgabe wie die Häkchen im Admin', () => {
    const off = REPORT_OPTIONAL_SECTIONS.filter((id) => !reportSectionEnabled(undefined, id))
    expect(off).toEqual(['monthly_peaks', 'outlook'])
    expect(REPORT_OPTIONAL_SECTIONS.filter((id) => !reportSectionOnByDefault(id))).toEqual(off)
  })

  it('ausdrücklich gewählt steht der Baustein, eine leere Liste zeigt keinen', () => {
    const chosen = readReportSectionSelection(['monthly_peaks', 'erfunden'])
    expect(chosen).toEqual(['monthly_peaks'])
    expect(reportSectionEnabled(chosen, 'monthly_peaks')).toBe(true)
    expect(reportSectionEnabled([], 'addon')).toBe(false)
  })
})
