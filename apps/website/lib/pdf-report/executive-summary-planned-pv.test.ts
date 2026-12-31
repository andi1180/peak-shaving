import { describe, expect, it } from 'vitest'

import { fullYear, muster, withPlannedPv } from '@/test/executive-summary-cases'
import { buildProposal } from './advice'
import { buildReportContext } from './context'
import { buildReportSummary } from './summary'
import type { PdfReportInput } from './types'

/** Geplante PV als Hauptmaßnahme: eigene Box, nie Teil einer Summe. */

const nbsp = (text: string) => text.replace(/\u00a0/g, ' ')
/** Die Kennzahlentabelle der Ergebnisseite als Text, je Zeile die Spalten. */
const tableOf = (input: PdfReportInput) => {
  const table = buildReportContext(input).frontPage!.copy.keyFigures?.table
  return table && [table.columns, ...table.rows.map((r) => r.cells.map((c) => nbsp(c.text)))]
}
const stagesOf = (input: PdfReportInput) =>
  buildReportContext(input).frontPage!.copy.brief.costs!.waterfall!.map((c) =>
    nbsp(`${c.name} ${c.amount}`),
  )
const noStorage = (input: PdfReportInput) => {
  input.analysis.recommendation = null
  input.analysis.perBattery = []
}

describe('Ergebnisseite mit geplanter PV', () => {
  it('PV mit Investition, Speicher, Tarifwechsel: eigene Spalten, der Tarifwechsel als Stufe', () => {
    const input = withPlannedPv(fullYear())
    expect(tableOf(input)!.slice(0, 4).map((row) => row.slice(0, 3))).toEqual([
      ['', 'PV-Anlage', 'Speicher'],
      ['Einmalige Investition', '145.000 €', '8.550 €'],
      ['Ersparnis pro Jahr', '22.591 €', 'bis zu 2.495 €'],
      ['Bezahlt nach', '6,4 Jahren', 'frühestens 3,4 Jahren'],
    ])
    expect(stagesOf(input)).toContain('Tarifwechsel −4.183 €')
    expect(buildReportContext(input).frontPage!.copy.footnotes.summary.join(' ')).toContain(
      'Erzeugung der PV-Anlage geschätzt.',
    )
  })

  it('ohne Investition nur die Ersparnis; ohne Speicher nur die PV-Spalte', () => {
    const open = withPlannedPv(fullYear(), { investmentEur: null })
    expect(tableOf(open)).toBeUndefined()
    expect(stagesOf(open)).toContain('PV-Anlage −22.591 €')
    const single = withPlannedPv(fullYear(noStorage))
    expect(tableOf(single)![0]).toEqual(['', 'PV-Anlage'])
    expect(stagesOf(single)).toContain('Tarifwechsel −4.183 €')
  })

  it('eigener Vertrag: Wert und Amortisation zum neuen Vertragspreis', () => {
    const table = tableOf(withPlannedPv(fullYear(), { ownContract: true }))!
    expect(table[2]![1]).toBe('14.159 €')
    expect(table[3]![1]).toBe('10,2 Jahren')
  })

  it('ohne Jahreswert (unter 365 Tagen) und ohne PV in den Kosten: keine PV-Spalte, keine PV-Stufe', () => {
    for (const input of [
      withPlannedPv(fullYear(), { withoutAnnual: true }),
      fullYear(),
      muster(true),
    ]) {
      const { copy } = buildReportContext(input).frontPage!
      expect(tableOf(input)![0]).toEqual(['', 'Speicher'])
      expect(copy.brief.costs?.waterfall?.map((c) => c.id) ?? []).not.toContain('pv')
    }
  })
})

describe('Zusammenfassung und Vorschlag mit geplanter PV', () => {
  const summaryOf = (input: PdfReportInput) =>
    buildReportSummary(input, buildReportContext(input)).kpis.find((k) => k.id === 'possible_saving')!

  it('„Mögliche Ersparnis" ohne PV, die PV als Hinweiszeile', () => {
    const kpi = summaryOf(withPlannedPv(fullYear()))
    expect(kpi.caption[1]).toBe('Tarif und Speicher, zusätzlich zur geplanten PV, pro Jahr')
    expect(nbsp(kpi.note!)).toBe('Dazu die geplante PV-Anlage: rund € 22.591 pro Jahr.')
    expect(summaryOf(fullYear()).caption[1]).toBe('alle Maßnahmen zusammen, pro Jahr')
  })

  it('der PV-Punkt steht auch mit Tarifvergleich, nach dem Vertragspreis', () => {
    const titles = (input: PdfReportInput) => buildProposal(input)!.points!.map((p) => p.title)
    expect(titles(withPlannedPv(fullYear()))[0]).toBe('Geplante PV-Anlage')
    const own = buildProposal(withPlannedPv(fullYear(), { ownContract: true }))!.points!
    expect(own.slice(0, 2).map((p) => p.title)).toEqual(['Ihr neuer Vertragspreis', 'Geplante PV-Anlage'])
    expect(nbsp(String(own[1]!.text))).toContain(
      '€ 14.159 pro Jahr (netto), gerechnet zum neuen Vertragspreis, ohne Speicher.',
    )
    expect(nbsp(String(own[1]!.text))).toContain('amortisiert sie sich nach 10,2 Jahren')
    expect(titles(fullYear())).not.toContain('Geplante PV-Anlage')
  })
})
