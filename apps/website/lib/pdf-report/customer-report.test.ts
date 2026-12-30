import { describe, expect, it } from 'vitest'

import {
  editRecommended,
  EXECUTIVE_SUMMARY_CASES,
  fullYear,
  muster,
  PLANNED_PV_SUMMARY_CASES,
  privatYear,
  withPlannedPv,
} from '@/test/executive-summary-cases'
import {
  briefMismatches,
  consumptionErrors,
  printedErrors,
  resultChartErrors,
  tableSumErrors,
} from '@/test/customer-report-checks'
import { renderCustomerReport } from '@/test/customer-report-render'
import { textsIn } from './customer-brief-copy'
import { buildCustomerReport, type CustomerReport } from './customer-report'
import { customerReportCopy, type CustomerReportCopy } from './customer-report-copy'
import { customerReportPageFill } from './customer-report-document'
import { buildExecutiveSummary } from './executive-summary'
import type { PdfReportInput } from './types'

/** Jahreskosten in Teilen, die „heute" ergeben; die Fixtures sind älter als das Feld. */
function withCostParts(raw: PdfReportInput, feedInCostPerYear = 0): PdfReportInput {
  const input = structuredClone(raw)
  const s = buildExecutiveSummary(input)
  const totalCostPerYear = s.todayCostPerYearEur!
  const own = {
    energyCostPerYear: totalCostPerYear * 0.6 - feedInCostPerYear,
    gridCostPerYear: totalCostPerYear * 0.3,
    leviesCostPerYear: totalCostPerYear * 0.1,
    feedInCostPerYear,
    totalCostPerYear,
  }
  const costs = { ways: { own }, demand: { gridCostPerYear: 3_000, leviesCostPerYear: 200 } }
  input.analysis.annualCosts = costs
  if (input.analysis.annualScenario) input.analysis.annualScenario.annualCosts = costs
  return input
}

const CASES: Record<string, PdfReportInput> = {
  ...EXECUTIVE_SUMMARY_CASES,
  ...PLANNED_PV_SUMMARY_CASES,
  'privat (brutto, Bestands-PV) mit Kostenteilen': withCostParts(privatYear(), -200),
  'Speicher und Tarif mit Kostenteilen': withCostParts(fullYear()),
  'hochgerechnetes Jahr mit Kostenteilen': withCostParts(muster(true)),
}
const build = (input: PdfReportInput) => {
  const report = buildCustomerReport(input)
  return { report, copy: customerReportCopy(report) }
}
const sentence = (runs: { text: string }[] | null | undefined) =>
  (runs ?? [])
    .map((run) => run.text)
    .join('')
    .replaceAll('\u00a0', ' ')
const BOTH = 'geplante PV mit Speicher und Tarifwechsel'

describe('Bericht für den Kunden', () => {
  it.each(Object.keys(CASES))(
    '%s: Seiten wie in der Seitenliste, Zahlen wie in der Kurzfassung, Summen gehen auf',
    async (name) => {
      const { pages, report, copy } = await renderCustomerReport(CASES[name]!, name)
      expect(pages).toBe(report.pages.length)
      expect(pages).toBeLessThanOrEqual(10)
      for (const { id, fill } of customerReportPageFill(report, copy)) {
        expect(fill, `Seite „${id}"`).toBeLessThanOrEqual(1.0001)
      }
      expect(briefMismatches(copy, report.brief)).toEqual([])
      expect(tableSumErrors(copy)).toEqual([])
      expect(resultChartErrors(report)).toEqual([])
    },
    30_000,
  )

  it('Seite 2 = Kurzfassung (Positivkontrolle: jeder verfälschte Wert fällt auf)', () => {
    const { report, copy } = build(CASES[BOTH]!)
    const tampered = (edit: (c: CustomerReportCopy) => void) => {
      const c = structuredClone(copy)
      edit(c)
      return briefMismatches(c, report.brief)
    }
    expect(tampered(() => {})).toEqual([])
    const amounts = copy.headline.flatMap((run, i) => (run.bold ? [i] : []))
    for (const i of amounts.slice(0, 2)) {
      expect(tampered((c) => (c.headline[i]!.text = '1 €'))).toHaveLength(1)
    }
    const { waterfall } = copy.brief.costs!
    for (let i = 0; i < waterfall!.length; i += 1) {
      expect(tampered((c) => (c.brief.costs!.waterfall![i]!.amount = '1 €'))).toHaveLength(1)
    }
    for (const row of [0, 1, 2]) {
      const cell = (c: CustomerReportCopy) => c.keyFigures!.table.rows[row]!.cells[1]!
      expect(tampered((c) => (cell(c).text = '1 €'))).toHaveLength(1)
    }
  })

  it('Summe der gezeigten Teile = Gesamtwert (Positivkontrolle: eine verfälschte Zelle fällt auf)', () => {
    const { copy } = build(CASES[BOTH]!)
    expect(tableSumErrors(copy)).toEqual([])
    const wrong = structuredClone(copy)
    wrong.keyFigures!.table.rows[3]!.cells[2]!.text = 'bis zu 1\u00a0€'
    expect(tableSumErrors(wrong)).toHaveLength(1)

    const today = build(withCostParts(privatYear(), -200)).copy
    const eur = structuredClone(today)
    eur.today!.table.rows[0]!.cells[2]!.text = '1\u00a0€'
    expect(tableSumErrors(eur)).toHaveLength(1)
    const share = structuredClone(today)
    share.today!.table.rows[0]!.cells[3]!.text = '1,0\u00a0%'
    expect(tableSumErrors(share)).toHaveLength(1)
  })

  it('Diagramm der Gesamtrechnung endet auf dem Endergebnis (Positivkontrolle)', () => {
    const { report } = build(CASES[BOTH]!)
    expect(report.resultPayback).not.toBeNull()
    expect(resultChartErrors(report)).toEqual([])
    const wrong: CustomerReport = structuredClone(report)
    wrong.resultPayback!.points.at(-1)!.eur += 10
    expect(resultChartErrors(wrong)).toHaveLength(1)
  })

  it('teurer neuer Vertragspreis: ein Satz für Ende unter Start, einer für Ende über Start', () => {
    /** Der neue Preis macht den Strom um `dearerEur` teurer. */
    const at = (dearerEur: number) => {
      const input = withPlannedPv(fullYear(), { ownContract: true })
      const s = buildExecutiveSummary(input)
      input.analysis.plannedPvValue!.measured.withoutPvEur =
        s.ways.find((way) => way.id === 'comparison')!.costPerYearEur +
        s.plannedPvFirst!.valueEur -
        dearerEur
      const { report, copy } = build(input)
      const w = report.brief.costs.waterfall!
      expect(w.stages.find((stage) => stage.id === 'contract')!.shownEur).toBe(-dearerEur)
      expect(briefMismatches(copy, report.brief)).toEqual([])
      return { w, text: sentence(copy.headline) }
    }
    const eur = (value: number) => `${value.toLocaleString('de-DE')} €`

    const under = at(1_000)
    expect(under.w.endShownEur).toBeLessThan(under.w.startShownEur)
    const saved = under.w.startShownEur - under.w.endShownEur
    expect(under.text.replaceAll(/bestenfalls |bis zu /g, '')).toBe(
      `Ihre Stromkosten sinken von ${eur(under.w.startShownEur)} auf ${eur(under.w.endShownEur)} pro Jahr. Das sind ${eur(saved)} weniger.`,
    )
    const over = at(25_000)
    expect(over.w.endShownEur).toBeGreaterThan(over.w.startShownEur)
    expect(over.text.replaceAll('bestenfalls ', '')).toBe(
      `Durch Ihren neuen Vertragspreis steigen Ihre Stromkosten von ${eur(over.w.startShownEur)} auf ${eur(over.w.endShownEur)} pro Jahr. ` +
        `Ohne die Maßnahmen wären es ${eur(over.w.startShownEur + 25_000)}.`,
    )
  })

  it('bestehende PV mit Einspeiseerlös: eigene Zeile, Anteile weiter 100,0 %', () => {
    const { report, copy } = build(withCostParts(privatYear(), -200))
    expect(report.today!.feedInEur).toBeLessThan(0)
    const rows = copy.today!.table.rows
    expect(rows.at(-2)!.cells[0]!.text).toBe('Einspeisung')
    expect(rows.at(-2)!.cells[3]!.text).toBe('')
    expect(rows.at(-1)!.cells[3]!.text).toBe('100,0\u00a0%')
    expect(tableSumErrors(copy)).toEqual([])
    const text = sentence(copy.today!.sentence)
    expect(text).toMatch(/Bezug aus dem Netz: [\d.]+ kWh/)
    expect(text).toMatch(/Für eingespeisten Strom bekommen Sie [\d.]+ € zurück/)
  })

  it('hochgerechnetes Jahr: der Ring steht ohne Satz, weil der Verbrauch dazu fehlt', () => {
    const { report, copy } = build(CASES['hochgerechnetes Jahr mit Kostenteilen']!)
    expect(report.brief.basis).toBe('projected')
    expect(report.pages).toContain('costs')
    expect(report.today!.perKwh).toBeNull()
    expect(copy.today!.sentence).toBeNull()
    expect(tableSumErrors(copy)).toEqual([])
  })

  it('Verbrauch gegen die gemessene Reihe (Positivkontrolle: abweichende Reihe fällt auf)', () => {
    const input = withCostParts(privatYear())
    const { report } = build(input)
    input.measuredLoadProfile = input.loadProfile
    expect(consumptionErrors(input, report)).toEqual([])
    const readings = input.loadProfile.readings.map((r) => ({
      ...r,
      gridPowerKw: r.gridPowerKw * 1.1,
    }))
    input.measuredLoadProfile = { ...input.loadProfile, readings }
    expect(consumptionErrors(input, report)).toHaveLength(1)
  })

  it('Inhaltsverzeichnis: falsche Seite und fehlendes Wort fallen auf', () => {
    const { report, copy } = build(EXECUTIVE_SUMMARY_CASES['nur-kosten']!)
    const [entry] = copy.cover.contents
    const page = [
      ...textsIn([copy.titles.summary, copy.headline, copy.brief.proposal]),
      ...copy.footnotes.summary,
    ].join(' ')
    const printed = (toc: string, body: string) =>
      printedErrors(
        { ...report, pages: ['cover', 'summary', 'closing'] },
        copy,
        `${toc}\f${body}\f`,
      )
    expect(printed(`${entry!.title} 2`, page)).toEqual([])
    expect(printed(`${entry!.title} 3`, page)).toHaveLength(1)
    expect(printed(`${entry!.title} 2`, page.replace(entry!.title, ''))).not.toEqual([])
  })

  it('ohne Kundendaten: „Bericht" in der Kopfzeile, kein leeres „Erstellt für"', async () => {
    const input = structuredClone(CASES[BOTH]!)
    delete input.customer
    const { pages, report, copy } = await renderCustomerReport(input, 'ohne Kunde')
    expect(copy.headerRight).toBe('Bericht')
    expect(report.cover).toMatchObject({ company: null, name: null, addressLines: [] })
    expect(pages).toBe(report.pages.length)
  })

  it('privat: „Vor Förderung", nirgends „Steuer"', () => {
    const input = privatYear()
    editRecommended(input, (e) => {
      e.subsidyAmount = 2_000
      e.netInvestment = e.totalInvestment - 2_000
    })
    const { report, copy } = build(input)
    expect(report.brief.privat).toBe(true)
    expect(report.pages).toContain('calculation')
    expect(copy.keyFigures!.note).toMatch(
      /^Vor Förderung\. Die ganze Rechnung steht auf Seite \d\.$/,
    )
    expect(textsIn(copy).join(' ')).not.toMatch(/Steuer/)
  })

  /** Einzige erlaubte Stelle: „Leistungspreis" in der Tabelle der Kostenteile. */
  const FORBIDDEN = /Amortisation|Lastgang|Leistungspreis|Kappung|Dispatch|EPEX|HOURLY/i
  it('kein Fachbegriff ausser „Leistungspreis" in der Tabelle der Kostenteile', () => {
    expect(FORBIDDEN.test('der Leistungspreis')).toBe(true)
    let allowed = 0
    for (const [name, input] of Object.entries(CASES)) {
      const { copy } = build(input)
      for (const row of copy.today?.table.rows ?? []) {
        if (row.cells[0]!.part !== 'peaks') continue
        expect(row.cells[1]!.text).toMatch(/^Leistungspreis (und Förderbeitrag )?auf die höchste/)
        row.cells[1]!.text = ''
        allowed += 1
      }
      expect(textsIn(copy).join(' ').match(FORBIDDEN), name).toBeNull()
      expect(textsIn(copy).join(' '), name).not.toMatch(/Solaranlage/)
    }
    expect(allowed).toBeGreaterThan(0)
  })
})
