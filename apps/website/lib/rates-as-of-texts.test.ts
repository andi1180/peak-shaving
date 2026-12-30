import { describe, expect, it } from 'vitest'

import { muster } from '@/test/executive-summary-cases'
import { buildExecutiveSummary, type ExecutiveSummary } from './pdf-report/executive-summary'
import { executiveSummaryCopy } from './pdf-report/executive-summary-copy'
import { reportInputForDisplay } from './pdf-report/price-display'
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

const front = (input: PdfReportInput, plannedPv = false): ExecutiveSummary => {
  const s = buildExecutiveSummary(input)!
  return plannedPv ? { ...s, plannedPv: { todayWithoutPvEur: 54_671 } } : s
}
const waysSentence = (s: ExecutiveSummary) => nbsp(executiveSummaryCopy(s).waysSentence)

describe('Vorderseite mit gewähltem Tarifstand', () => {
  const plain = reportInputForDisplay(muster(true))
  const dated = withRatesAsOf(muster(true))

  it('ohne Tarifstand bleibt jeder Text gleich', () => {
    const before = buildExecutiveSummary(plain)!
    expect(before.ratesAsOfDate).toBeUndefined()
    expect(waysSentence(front(plain, true))).toMatch(
      /^Heute, ohne PV, zahlen Sie rund € 54.671 \(gemessen\)\. /,
    )
    expect(waysSentence(before)).not.toContain('Netzentgelten')
  })

  it('geplante PV: der Satz ohne PV nennt den Tarifstand, der Folgesatz nicht noch einmal', () => {
    const text = waysSentence(front(dated, true))
    expect(text).toMatch(
      /^Ohne PV kostet Ihr gemessener Verbrauch mit den Netzentgelten und Abgaben ab 01\.01\.2027 rund € 54\.671\. /,
    )
    expect(text).not.toContain('zahlen Sie')
    expect(text.match(/01\.01\.2027/g)).toHaveLength(1)
  })

  it('ohne geplante PV: die Überschrift über den heutigen Kosten trägt den Tarifstand', () => {
    // Im Wege-Satz bräche der Stand die zwei Zeilen; er steht einmal in der Überschrift darüber.
    const copy = executiveSummaryCopy(front(dated))
    expect(copy.waysTitle).toBe('Ihre Stromkosten pro Jahr (Tarifstand 01.01.2027)')
    expect(copy.waysSentence).not.toContain('01.01.2027')
    expect(executiveSummaryCopy(front(plain)).waysTitle).toBeUndefined()
    expect(executiveSummaryCopy(front(dated, true)).waysTitle).toBeUndefined()
  })

  it('eigener Vertrag: mit geplanter PV vorangestellt, ohne PV kein Satz über heute', () => {
    const own = withRatesAsOf(muster(true), true)
    expect(waysSentence(front(own, true))).toMatch(
      /^Ohne PV kostet Ihr gemessener Verbrauch mit den Netzentgelten und Abgaben ab 01\.01\.2027 rund € 54\.671\. Zum neuen Preis Ihres eigenen Vertrags/,
    )
    const noPv = waysSentence(front(own))
    expect(noPv).toMatch(/^Zum neuen Preis Ihres eigenen Vertrags/)
    expect(noPv).not.toContain('zahlen Sie')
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
