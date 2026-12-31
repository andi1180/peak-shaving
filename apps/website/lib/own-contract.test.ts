import { sumCovered } from 'shared'
import { describe, expect, it } from 'vitest'

import {
  EXECUTIVE_SUMMARY_CASES,
  existingBattery,
  muster,
  unknownTariffYear,
} from '@/test/executive-summary-cases'
import { executiveSummaryPages } from '@/test/executive-summary-render'
import { analysisWithOwnContract, contractStartDateOf, ownContractNewLabel } from './own-contract'
import { buildAdviceChapter } from './pdf-report/advice'
import { buildAnnualScenarioChapter } from './pdf-report/annual-scenario'
import { buildReportContext } from './pdf-report/context'
import { buildExecutiveSummary } from './pdf-report/executive-summary'
import { reportInputForDisplay } from './pdf-report/price-display'
import { comparisonTariffHintsOf } from './pdf-report/seasonal-switch'
import { buildReportSummary } from './pdf-report/summary'
import type { PdfReportInput } from './pdf-report/types'
import { buildWaysChapter } from './pdf-report/ways'

/** Der Vergleichstarif als neuer Preis des eigenen Vertrags, `factor` mal so teuer wie heute. */
function ownContract(source: PdfReportInput, factor: number): PdfReportInput {
  const input = structuredClone(source)
  const comparison = input.analysis.tariffOptimization!.monthlyComparison!
  const base = comparison.currentTariffEur ?? comparison.spotWithoutControlEur!
  comparison.comparisonTariffEur = base.map((v) => (v === null ? null : v * factor))
  comparison.comparisonSupplier = 'Flex Energie'
  comparison.comparisonRelation = 'own_contract'
  const ways = input.analysis.annualScenario?.ways
  if (ways) {
    ways.comparisonTariffEur = ways.currentTariffEur! * factor
    ways.comparisonSupplier = 'Flex Energie'
  }
  return reportInputForDisplay(input)
}

const textOf = (input: PdfReportInput): string => {
  const context = buildReportContext(input)
  const { headerRight, titles, headline, keyFigures, consumption, brief, footnotes } =
    context.frontPage!.copy
  return JSON.stringify([
    // Was auf Seite 2 steht; dieselben Texte tragen auch die übrigen Kapitel des Berichts.
    [headerRight, titles.summary, headline, keyFigures, consumption, footnotes.summary],
    [brief.costs, brief.composition, brief.proposal],
    buildReportSummary(input, context),
    buildWaysChapter(input.analysis, input),
    buildAdviceChapter(input),
    buildAnnualScenarioChapter(input),
    comparisonTariffHintsOf(input.analysis, input),
  ])
}

describe('Vergleichstarif als künftiger Preis des eigenen Vertrags', () => {
  it.each([
    ['Jahr-Fall, Preiserhöhung', ownContract(muster(true), 1.2)],
    ['Jahr-Fall, Preissenkung', ownContract(muster(true), 0.6)],
    ['nur Messzeitraum', ownContract(muster(false), 0.9)],
    ['Bestandsspeicher', ownContract(existingBattery(), 0.9)],
    ['heutiger Tarif unbekannt', ownContract(unknownTariffYear(), 0.9)],
  ])('%s: „Ihr Vertrag, neuer Preis", nirgends als gefundenes Angebot', (_, input) => {
    const text = textOf(input)
    expect(text).toContain('Ihr Vertrag, neuer Preis')
    expect(text).toContain('Flex Energie')
    expect(text).not.toMatch(/Ihr(em)? eigener/)
    expect(text).not.toMatch(/gefunden|Ihr(em)? Vergleichstarif|Wechsel zu Flex|Tarifwechsel zu Flex/)
    expect(text).not.toContain('undefined')
  })

  it.each([
    ['Muster Energie – Preis ab 01.01.2027', '01.01.2027'],
    ['Muster Energie', null],
    ['Muster ab 01.01.2027 und ab 01.07.2027', null],
    ['Muster Energie, Bindung bis 01.01.2027', null],
    ['Muster ab 31.13.2027', null],
    ['Muster Rab 01.01.2027', null],
    [null, null],
  ])('Datum im Tarifnamen „%s": %s', (name, date) => {
    expect(contractStartDateOf(name)).toBe(date)
    expect(ownContractNewLabel(name)).toBe(`Ihr Vertrag, neuer Preis${date ? ` ab ${date}` : ''}`)
  })

  it('Preiserhöhung, Speicher am Börsentarif: Ersparnis ab dem neuen Preis, Vorderseite = Jahreskapitel', () => {
    const plain = buildExecutiveSummary(reportInputForDisplay(muster(true)))
    const input = ownContract(muster(true), 1.2)
    const front = buildExecutiveSummary(input)
    const increase = front.todayCostPerYearEur! * 0.2

    // Auf die Rundung der Zeilen genau.
    expect(
      Math.abs(front.header.savingPerYearEur - plain.header.savingPerYearEur - increase),
    ).toBeLessThan(2)
    expect(front.ownContract!.changeEur).toBeCloseTo(-increase, 6)
    const saving = buildReportSummary(input, buildReportContext(input)).kpis[1]!
    expect(saving.note).toMatch(/^Ihr neuer Vertragspreis: rund .+ pro Jahr mehr, ohne Ihr Zutun\.$/)
    expect(buildAnnualScenarioChapter(input)!.totalSavingEur).toBe(front.header.savingPerYearEur)
  })

  it('ohne günstigeren Weg: keine Ersparnis und kein empfohlener Weg, die Information bleibt', () => {
    const source = structuredClone(muster(true))
    source.analysis.perBattery = []
    source.analysis.recommendation = null
    const input = ownContract(source, 0.3)
    const front = buildExecutiveSummary(input)
    expect(front.header.savingPerYearEur).toBe(0)
    expect(front.ways.some((way) => way.isRecommended)).toBe(false)
    const titles = buildAdviceChapter(input).proposal!.points!.map((p) => p.title)
    expect(titles[0]).toBe('Ihr neuer Vertragspreis')
    expect(titles).not.toContain('Wollen Sie es einfach halten')
  })

  it('die Vorderseite bleibt mit eigenem Vertrag und längsten Texten eine Seite', async () => {
    const input = ownContract(EXECUTIVE_SUMMARY_CASES['Worst Case']!, 1.2)
    expect(buildExecutiveSummary(input).ownContract).toBeDefined()
    expect(await executiveSummaryPages(input)).toBe(1)
  }, 30_000)

  it('ohne die Angabe bleibt das Ergebnis dasselbe Objekt', () => {
    const { analysis } = muster(true)
    expect(analysisWithOwnContract(analysis)).toBe(analysis)
    expect(sumCovered(analysis.tariffOptimization!.monthlyComparison!.currentTariffEur!)).toBeGreaterThan(0)
  })
})
