import { describe, expect, it } from 'vitest'

import { fullYear, muster, withPlannedPv } from '@/test/executive-summary-cases'
import { buildReportContext } from './pdf-report/context'
import { reportInputForDisplay } from './pdf-report/price-display'
import { buildReportSummary } from './pdf-report/summary'
import type { PdfReportAnalysis, PdfReportInput } from './pdf-report/types'
import { buildWaysChapter } from './pdf-report/ways'
import { monthlyComparisonTitle } from './report-copy'

/** Kundentexte mit gewähltem Tarifstand: „heute" ist gerechnet, nicht gezahlt. */

const RATES_AS_OF = {
  date: '2027-01-01',
  demandPriceEurPerKwYear: 55,
  draftDemandPriceEurPerKwYear: 66,
}
const DATE = '01.01.2027'
const nbsp = (text: string) => text.replace(/\u00a0/g, ' ')

function withRatesAsOf(source: PdfReportInput, ownContract = false): PdfReportInput {
  const input = structuredClone(source)
  input.analysis.ratesAsOf = RATES_AS_OF
  if (ownContract) {
    const comparison = input.analysis.tariffOptimization!.monthlyComparison!
    comparison.comparisonTariffEur = comparison.currentTariffEur!.map((v) =>
      v === null ? null : v * 1.2,
    )
    comparison.comparisonSupplier = 'Flex Energie'
    comparison.comparisonRelation = 'own_contract'
    const ways = input.analysis.annualScenario!.ways
    ways.comparisonTariffEur = ways.currentTariffEur! * 1.2
    ways.comparisonSupplier = 'Flex Energie'
  }
  return reportInputForDisplay(input)
}

const costToday = (input: PdfReportInput) =>
  nbsp(buildReportSummary(input, buildReportContext(input)).kpis[0]!.caption.join(' | '))
const frontNote = (input: PdfReportInput) =>
  buildReportContext(input).frontPage!.copy.footnotes.summary.join(' ')

describe('Ergebnisseite und Zusammenfassung mit gewähltem Tarifstand', { timeout: 30_000 }, () => {
  const plannedPv = withPlannedPv(fullYear())

  it('ohne Tarifstand nennt keine der beiden einen', () => {
    for (const input of [reportInputForDisplay(muster(true)), reportInputForDisplay(plannedPv)]) {
      expect(costToday(input)).toMatch(/^Ihre Stromkosten heute/)
      expect(costToday(input) + frontNote(input)).not.toMatch(/Tarifstand|zum Stand/)
    }
  })

  it('mit Tarifstand steht er je einmal an den Kosten und unter der Ergebnisseite', () => {
    const cases = {
      'ohne PV': withRatesAsOf(muster(true)),
      'eigener Vertrag': withRatesAsOf(muster(true), true),
      'geplante PV': withRatesAsOf(plannedPv),
    }
    for (const [name, input] of Object.entries(cases)) {
      expect(costToday(input).match(/Tarifstand 01\.01\.2027/g), name).toHaveLength(1)
      expect(frontNote(input).match(/zum Stand 01\.01\.2027/g), name).toHaveLength(1)
    }
    expect(costToday(cases['geplante PV'])).toMatch(
      /^Ihre Stromkosten ohne PV \(Tarifstand 01\.01\.2027\)/,
    )
  })
})

describe('Wege-Kapitel mit gewähltem Tarifstand', () => {
  const analysisOf = (dated: boolean, plannedPv: boolean): PdfReportAnalysis => {
    const input = dated ? withRatesAsOf(muster(false)) : reportInputForDisplay(muster(false))
    const analysis = structuredClone(input.analysis)
    if (plannedPv) {
      analysis.costsIncludePlannedPv = true
      analysis.plannedPvValue = {
        measured: { withoutPvEur: 54_671 },
      } as PdfReportAnalysis['plannedPvValue']
    }
    return analysis
  }
  const current = (analysis: PdfReportAnalysis) => {
    const chapter = buildWaysChapter(analysis)!
    const body = chapter.statements.find((st) => st.id === 'ways_current')!.body
    // Der Absatz ist hier ein reiner String; ein `t`-Text fiele im Test sofort auf.
    return {
      body: nbsp(typeof body === 'string' ? body : JSON.stringify(body)),
      caption: chapter.figure.caption,
    }
  }

  it('ohne geplante PV: Konjunktiv mit Tarifstand, „tatsächlich" entfällt', () => {
    const dated = current(analysisOf(true, false))
    expect(dated.body).toMatch(
      /mit Ihrem heutigen Vertrag hätten Sie über die \d+ gemessenen Tage mit den Netzentgelten und Abgaben ab 01\.01\.2027 € [\d.]+ für Energie, Netz und Abgaben gezahlt, ohne Spitzengebühr\./,
    )
    expect(dated.caption).not.toContain('tatsächlich')
    const plain = current(analysisOf(false, false))
    expect(plain.body).toContain('mit Ihrem heutigen Vertrag haben Sie über die')
    expect(plain.caption).toContain('tatsächlich gezahlt hätten')
  })

  it('geplante PV: „Ohne PV wären es …" statt „Ohne PV, so wie heute, sind es …"', () => {
    const dated = current(analysisOf(true, true))
    expect(dated.body).toMatch(
      /gemessenen Tage mit den Netzentgelten und Abgaben ab 01\.01\.2027 geschätzt € /,
    )
    expect(dated.body).toMatch(/ Ohne PV wären es € 54\.671\.$/)
    expect(dated.body).not.toContain('atsächlich gezahlt')
    expect(current(analysisOf(false, true)).body).toContain(
      'Ohne PV, so wie heute, sind es € 54.671 (gemessen).',
    )
  })
})

describe('Monatsvergleich am Bildschirm', () => {
  it('nennt den Tarifstand statt „Das zahlen Sie jetzt"', () => {
    expect(monthlyComparisonTitle('aWATTar', false, DATE)).toBe(
      'Das hätten Sie gezahlt (Tarifstand 01.01.2027) vs. mit aWATTar',
    )
    expect(monthlyComparisonTitle('aWATTar', false)).toBe('Das zahlen Sie jetzt vs. mit aWATTar')
  })
})
