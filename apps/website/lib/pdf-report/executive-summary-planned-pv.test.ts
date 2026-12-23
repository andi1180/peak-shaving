import { describe, expect, it } from 'vitest'

import { fullYear, muster, withPlannedPv } from '@/test/executive-summary-cases'
import { buildProposal } from './advice'
import { buildExecutiveSummary, type ExecutiveSummary } from './executive-summary'
import { executiveSummaryCopy } from './executive-summary-copy'
import { buildReportContext } from './context'
import { buildReportSummary } from './summary'
import type { PdfReportInput } from './types'

/** Geplante PV als Hauptmaßnahme: eigene Box, nie Teil einer Summe. */

const nbsp = (text: string) => text.replace(/\u00a0/g, ' ')
const copyOf = (input: PdfReportInput, edit: (s: ExecutiveSummary) => void = () => {}) => {
  const s = buildExecutiveSummary(input)
  edit(s)
  return JSON.parse(nbsp(JSON.stringify(executiveSummaryCopy(s)))) as ReturnType<
    typeof executiveSummaryCopy
  >
}
const noStorage = (input: PdfReportInput) => {
  input.analysis.recommendation = null
  input.analysis.perBattery = []
}

describe('Vorderseite mit geplanter PV', () => {
  it('PV mit Investition, Speicher, Tarifwechsel: zwei Boxen und die Tarifwechsel-Zeile', () => {
    const copy = copyOf(withPlannedPv(fullYear()))
    expect(copy.savingBox).toEqual({
      label: 'Geplante PV-Anlage',
      qualifier: 'rund',
      amount: '€ 22.591',
      sub: 'pro Jahr · € 145.000 Investition,\nbezahlt nach ca. 6,4 Jahren',
    })
    expect(copy.paybackBox).toEqual({
      label: 'Speicher',
      prefix: 'bis zu',
      value: '€ 2.495',
      sub: 'pro Jahr · € 8.550 Investition,\nbezahlt nach frühestens ca. 3,4 Jahren',
    })
    expect(copy.switchLine).toBe('Dazu der Tarifwechsel: rund € 4.183 pro Jahr, ohne Investition.')
    expect(copy.basisLine).toBe('gerechnet mit Ihren Messwerten von 365 Tagen; PV-Erzeugung geschätzt')
    expect(copy.donutTitle).toBe('Woher die Ersparnis kommt (ohne PV)')
  })

  it('ohne Investition nur die Ersparnis; ohne Tarifwechsel keine Zeile', () => {
    const copy = copyOf(withPlannedPv(fullYear(), { investmentEur: null }), (s) => {
      s.stages[0]!.savingPerYearEur = 0
    })
    expect(copy.savingBox.sub).toBe('pro Jahr')
    expect(copy.switchLine).toBeUndefined()
  })

  it('ohne Speicher: rechts der Tarifwechsel, ohne Ersparnis die PV über die volle Breite', () => {
    const withSwitch = copyOf(withPlannedPv(fullYear(noStorage)))
    expect(withSwitch.paybackBox).toMatchObject({ label: 'Ersparnis pro Jahr', value: '€ 4.183' })
    expect(withSwitch.switchLine).toBeUndefined()
    const nothing = copyOf(withPlannedPv(fullYear(noStorage)), (s) => {
      s.header.savingPerYearEur = 0
    })
    expect(nothing.paybackBox).toBeNull()
    expect(nothing.savingBox.label).toBe('Geplante PV-Anlage')
  })

  it('eigener Vertrag: Wert und Amortisation zum neuen Vertragspreis', () => {
    const copy = copyOf(withPlannedPv(fullYear(), { ownContract: true }))
    expect(copy.savingBox.amount).toBe('€ 14.159')
    expect(copy.savingBox.sub).toBe('pro Jahr · € 145.000 Investition,\nbezahlt nach ca. 10,2 Jahren')
  })

  it('ohne Jahreswert (unter 365 Tagen) und ohne PV in den Kosten bleibt alles wie heute', () => {
    for (const input of [
      withPlannedPv(fullYear(), { withoutAnnual: true }),
      fullYear(),
      muster(true),
    ]) {
      const copy = copyOf(input)
      expect(copy.savingBox.label).not.toBe('Geplante PV-Anlage')
      expect(copy.switchLine).toBeUndefined()
      expect(copy.donutTitle).toBe('Woher die Ersparnis kommt')
      expect(copy.basisLine).not.toContain('PV-Erzeugung geschätzt')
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
