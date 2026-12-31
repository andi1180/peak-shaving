import { readFileSync } from 'node:fs'
import path from 'node:path'
import { resolveOutlookAssumptions, type AnalysisResult } from 'shared'
import { describe, expect, it } from 'vitest'

import {
  editRecommended,
  existingBattery,
  EXECUTIVE_SUMMARY_CASES,
  fullYear,
  muster,
  PLANNED_PV_SUMMARY_CASES,
  privatYear,
  withPlannedPv,
} from '@/test/executive-summary-cases'
import {
  adviceErrors,
  briefMismatches,
  consumptionBarErrors,
  consumptionErrors,
  deviceErrors,
  limitErrors,
  outlookErrors,
  pageReferenceErrors,
  printedErrors,
  reportErrors,
  resultChartErrors,
  tableSumErrors,
  tariffBarErrors,
  yieldErrors,
} from '@/test/customer-report-checks'
import { renderCustomerReport } from '@/test/customer-report-render'
import {
  FIXED_STORAGE_CONTRACT,
  FIXED_STORAGE_SUPPLIER,
  FIXED_STORAGE_YEAR,
  ownContractOnSpot,
  withStorageOnOwnTariff,
  yearCase,
  YEARS,
} from '@/test/year-case'
import { textsIn } from './customer-brief-copy'
import { buildCustomerReport, type CustomerReport } from './customer-report'
import { comparisonPriceOf } from './customer-report-assumptions'
import { customerReportCopy, type CustomerReportCopy } from './customer-report-copy'
import { customerReportPageFill } from './customer-report-document'
import { buildExecutiveSummary } from './executive-summary'
import { totalGridImportKwh } from './load'
import { reportInputForDisplay } from './price-display'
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

// Synthetischer Golden-Fall (Wizard-Pfad): der einzige mit allen Feldern, die der Ausblick braucht.
const GOLDEN = (
  JSON.parse(
    readFileSync(
      path.resolve(
        import.meta.dirname,
        '../../../../packages/extractors/test/golden/gewerbe-geplante-pv-kappung/expected-measured-peaks.json',
      ),
      'utf8',
    ),
  ) as { result: AnalysisResult }
).result

function withOutlook(edit: (result: AnalysisResult) => void = () => {}): PdfReportInput {
  const analysis = structuredClone(GOLDEN)
  const pv = analysis.plannedPvValue!
  pv.investmentEur = 145_000
  pv.amortizationYears = 145_000 / pv.annual!.valueEur
  edit(analysis)
  const base = fullYear()
  const start = Date.UTC(2025, 11, 1)
  return reportInputForDisplay({
    ...base,
    analysis,
    hasPv: true,
    pvStage: 'planned',
    optionalSections: ['outlook'],
    outlookAssumptions: resolveOutlookAssumptions('AT', '2026-12-22', {})!,
    loadProfile: {
      ...base.loadProfile,
      pvSource: 'estimated',
      readings: Array.from({ length: 365 * 96 }, (_, i) => ({
        ts: new Date(start + i * 900_000).toISOString(),
        gridPowerKw: 9,
      })),
    },
  })
}

const PV_OPEN = withPlannedPv(fullYear(), { investmentEur: null })
const UNKNOWN_TARIFF = EXECUTIVE_SUMMARY_CASES['tarif-unbekannt-ohne-speicher']!

const CASES: Record<string, PdfReportInput> = {
  ...EXECUTIVE_SUMMARY_CASES,
  ...PLANNED_PV_SUMMARY_CASES,
  'privat (brutto, Bestands-PV) mit Kostenteilen': withCostParts(privatYear(), -200),
  'Speicher und Tarif mit Kostenteilen': withCostParts(fullYear()),
  'hochgerechnetes Jahr mit Kostenteilen': withCostParts(muster(true)),
  Bestandsspeicher: existingBattery(),
  '9 ct': yearCase(YEARS[0]),
  '14 ct': yearCase(YEARS[1]),
  '18 ct': yearCase(YEARS[2]),
  'eigener Vertrag, Speicher nur am Börsenpreis': ownContractOnSpot(),
  'Speicher im Festpreis': yearCase(FIXED_STORAGE_YEAR),
  'Speicher im neuen Vertrag': reportInputForDisplay(yearCase(FIXED_STORAGE_CONTRACT)),
  'Speicher im Tarif eines anderen Lieferanten': yearCase(FIXED_STORAGE_SUPPLIER),
  'PV ohne Preis, Speicher daneben': PV_OPEN,
  'mit Ausblick': withOutlook(),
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

// Auf der CI-Maschine dauern Tests über alle Fälle mehr als die 5 s der Vorgabe.
describe('Bericht für den Kunden', { timeout: 30_000 }, () => {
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
      expect(reportErrors(report, copy)).toEqual([])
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
    for (const plant of ['pv', 'storage'] as const) {
      for (const tile of [0, 1, 2]) {
        expect(tampered((c) => (c[plant]!.tiles[tile]!.value = '1 €'))).toHaveLength(1)
      }
      expect(tampered((c) => (c[plant]!.plant.payback!.endAmount = '1 €'))).toHaveLength(1)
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

    const chapters: ((c: CustomerReportCopy) => void)[] = [
      (c) => (c.pv!.parts.rows[0]!.cells[1]!.text = '1\u00a0€'),
      (c) => (c.storage!.costs.rows[0]!.cells[1]!.text = '1\u00a0€'),
      (c) => (c.storage!.benefits.rows[1]!.cells[1]!.text = '1\u00a0€'),
      (c) => (c.tariff!.spot!.months[0]!.value = '+1'),
    ]
    for (const edit of chapters) {
      const c = structuredClone(copy)
      edit(c)
      expect(tableSumErrors(c)).toHaveLength(1)
    }
  })

  it('Zeile 1 des Gerätevergleichs = Speicher auf Seite 2 (Positivkontrolle)', () => {
    const { copy } = build(CASES[BOTH]!)
    expect(copy.storage!.comparison).not.toBeNull()
    expect(deviceErrors(copy)).toEqual([])
    for (const cell of [2, 3, 4, 5]) {
      const wrong = structuredClone(copy)
      wrong.storage!.comparison!.table.rows[0]!.cells[cell]!.text = '1\u00a0€'
      expect(deviceErrors(wrong)).toHaveLength(1)
    }
  })

  it('Balken = Stand des Wasserfalls (Positivkontrolle: 1 € daneben fällt auf)', () => {
    const { report } = build(CASES['14 ct']!)
    expect(report.tariff!.bars.map((bar) => bar.shownEur)).toEqual([22_443, 24_348, 27_472])
    expect(tariffBarErrors(report)).toEqual([])
    for (const i of [0, 1]) {
      const wrong = structuredClone(report)
      wrong.tariff!.bars[i]!.shownEur += 1
      expect(tariffBarErrors(wrong)).toHaveLength(1)
    }
  })

  it('Messung ab Monatsmitte: zwölf Säulen, eigener Strom + Netz = Verbrauch (Positivkontrolle)', () => {
    const input = structuredClone(withCostParts(fullYear()))
    const start = Date.UTC(2025, 2, 14, 23)
    input.loadProfile.readings = Array.from({ length: 365 * 96 }, (_, i) => ({
      ts: new Date(start + i * 900_000).toISOString(),
      gridPowerKw: 10 + (i % 96) / 4,
    }))
    const planned = withPlannedPv(input)
    const pv = planned.analysis.plannedPvValue!
    const at = (k: number) => ({ year: 2025 + Math.floor((2 + k) / 12), month: ((2 + k) % 12) + 1 })
    pv.months = Array.from({ length: 13 }, (_, k) => ({
      ...at(k),
      generationKwh: 1_000,
      selfConsumptionKwh: 800 + k,
      valueEur: 100,
    }))
    const ownKwh = pv.months.reduce((total, m) => total + m.selfConsumptionKwh, 0)
    pv.annual!.selfConsumptionKwh = ownKwh
    pv.measured.selfConsumptionKwh = ownKwh
    const { report } = build(planned)
    const months = report.pv!.months
    expect(months.map((m) => m.month)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2])
    expect(months[0]!.ownKwh).toBe(800 + 812)
    const kwh = months.reduce((total, m) => total + m.ownKwh + m.gridKwh, 0)
    expect(kwh).toBeCloseTo(totalGridImportKwh(planned.loadProfile) + ownKwh, 3)
    expect(report.today!.perKwh!.kwh).toBeCloseTo(kwh, 3)
    expect(yieldErrors(report)).toEqual([])
    const wrong = structuredClone(report)
    wrong.pv!.months[4]!.gridKwh += 10
    expect(yieldErrors(wrong)).toHaveLength(1)
  })

  it('„Unser Rat" passt zu „Unser Vorschlag", jede Verzweigung (Positivkontrolle: falscher Rat fällt auf)', () => {
    const comparison = (factor: number, own: boolean) => {
      const input = fullYear(({ analysis }) => {
        analysis.recommendation = null
        analysis.perBattery = []
        const monthly = analysis.tariffOptimization!.monthlyComparison!
        monthly.comparisonTariffEur = monthly.currentTariffEur!.map((v) => v && v * factor)
        monthly.comparisonSupplier = 'Synthetik Energie'
        if (own) monthly.comparisonRelation = 'own_contract'
      })
      return reportInputForDisplay(input)
    }
    const cheapToday = fullYear(({ analysis }) => {
      analysis.recommendation = null
      analysis.perBattery = []
      const monthly = analysis.tariffOptimization!.monthlyComparison!
      monthly.currentTariffEur = monthly.currentTariffEur!.map((v) => v && v / 2)
    })
    const inputs: Record<string, PdfReportInput> = {
      'existing-storage': CASES.Bestandsspeicher!,
      'spot-with-storage': CASES['14 ct']!,
      spot: CASES['18 ct']!,
      supplier: comparison(0.5, false),
      'own-contract': comparison(0.5, true),
      stay: cheapToday,
      'fixed-with-storage': CASES['Speicher im Festpreis']!,
    }
    for (const [kind, input] of Object.entries(inputs)) {
      const { report, copy } = build(input)
      expect(report.tariff!.advice?.kind, kind).toBe(kind)
      expect(adviceErrors(report), kind).toEqual([])
      expect(copy.tariff!.advice, kind).not.toBeNull()
      const wrong = structuredClone(report)
      wrong.tariff!.advice = { kind: kind === 'spot' ? 'stay' : 'spot' }
      expect(adviceErrors(wrong), kind).toHaveLength(1)
    }
  })

  it('Verweis auf die Gesamtrechnung zeigt auf ihre Seite (Positivkontrolle)', () => {
    const { report, copy } = build(CASES[BOTH]!)
    expect(copy.keyFigures!.note).toContain(`Seite ${report.pages.indexOf('calculation') + 1}.`)
    expect(pageReferenceErrors(copy)).toEqual([])
    const wrong = structuredClone(copy)
    wrong.keyFigures!.note = 'Die ganze Rechnung steht auf Seite 3.'
    expect(pageReferenceErrors(wrong)).toHaveLength(1)
  })

  it('„Das senkt": Speicher neben einer PV-Anlage ohne Preis zählt mit, ohne Hebel keine Spalte', () => {
    const offer = withCostParts(fullYear())
    offer.analysis.assumptions.estimatedPvPeakMode = 'measured_peaks'
    const { report } = build(withPlannedPv(offer, { investmentEur: null }))
    expect(report.brief.storageAside?.kind).toBe('offer')
    const levers = (key: string) => report.today!.parts.find((part) => part.key === key)!.levers
    expect(levers('energy')).toContain('storage')
    expect(levers('peaks')).toEqual(['storage'])
    const none = withCostParts(
      fullYear(({ analysis }) => {
        analysis.recommendation = null
        analysis.perBattery = []
        const monthly = analysis.tariffOptimization!.monthlyComparison!
        monthly.currentTariffEur = monthly.currentTariffEur!.map((v) => v && v / 2)
      }),
    )
    expect(build(none).copy.today!.table.columns).toHaveLength(4)
  })

  it('Spitzen nach Abzug der geplanten PV: die Kacheln sagen es, das Datum bleibt', () => {
    const tilesOf = (mode?: 'measured_peaks') => {
      const input = fullYear()
      input.analysis.assumptions.estimatedPvPeakMode = mode
      return build(withPlannedPv(input)).copy.tiles
    }
    expect(tilesOf()[0]!.label).toBe('Höchste Spitze mit PV-Anlage')
    expect(tilesOf()[0]!.sub).toMatch(/\d{4}/)
    expect(tilesOf()[1]!.sub).toBe('mit PV-Anlage, geschätzt')
    expect(tilesOf('measured_peaks')[0]!.label).toBe('Höchste Spitze')
  })

  it('Teiljahr mit teurerem Vertrag: der Satz steht in der Vergangenheit', () => {
    const input = structuredClone(muster(false))
    input.analysis.recommendation = null
    input.analysis.perBattery = []
    const monthly = input.analysis.tariffOptimization!.monthlyComparison!
    monthly.comparisonTariffEur = monthly.currentTariffEur!.map((v) => v && v * 2)
    monthly.comparisonSupplier = 'Synthetik Energie'
    monthly.comparisonRelation = 'own_contract'
    monthly.spotWithoutControlEur = monthly.currentTariffEur!.map((v) => v && v * 1.5)
    const { copy } = build(reportInputForDisplay(input))
    expect(sentence(copy.headline)).toMatch(
      /gestiegen\. Ohne die Maßnahmen wären es [\d.]+ € gewesen\.$/,
    )
  })

  it('Speicher nur am Börsenpreis: Kosten, Ersparnis, Balken und der Satz zum Tarif', () => {
    const { report, copy } = build(CASES['14 ct']!)
    expect(report.storage!.benefits.map((row) => row.eur)).toEqual([1_244, 3_785, -3_124])
    expect(report.storage!.savingEur).toBe(1_905)
    const texts = (c: CustomerReportCopy) =>
      textsIn([c.brief.proposal, c.storage!.notice]).join(' ')
    expect(texts(copy).split('Diese Rechnung gilt nur mit einem Börsenpreis-Tarif.')).toHaveLength(
      3,
    )
    for (const name of ['9 ct', '18 ct']) {
      expect(texts(build(CASES[name]!).copy)).not.toContain('gilt nur mit einem Börsenpreis-Tarif')
    }
  })

  it('Jahreszahl ohne Jahreswerte je Gerät: kein Gerätevergleich', () => {
    const { report, copy } = build(EXECUTIVE_SUMMARY_CASES['jahr (Müldür)']!)
    expect(report.storage!.comparison).toBeNull()
    expect(copy.storage!.comparison).toBeNull()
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
    copy.cover.contents = [entry!]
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

  it('Ausblick: „bleibt gleich" = Seite 2, Linien enden auf der Tabelle (Positivkontrolle)', () => {
    const { report, copy } = build(CASES['mit Ausblick']!)
    expect(report.outlook!.plants).toEqual(['pv', 'storage'])
    expect(outlookErrors(report, copy)).toEqual([])
    const unchanged = (r: CustomerReport) => r.outlook!.scenarios.find((s) => s.key === 'unchanged')!
    const tampered = (edit: (r: CustomerReport, c: CustomerReportCopy) => void) => {
      const r = structuredClone(report)
      const c = structuredClone(copy)
      edit(r, c)
      return outlookErrors(r, c).length
    }
    expect(tampered((r) => (unchanged(r).points[10]! += 1))).toBeGreaterThan(0)
    expect(tampered((r) => (r.outlook!.unchangedModelEur += 3))).toBe(1)
    for (const row of [3, 4, 5]) {
      expect(
        tampered((_, c) => (c.outlook!.table.rows[row]!.cells[2]!.text = '1 Jahren')),
      ).toBeGreaterThan(0)
    }
  })

  it('Ausblick: Förderung und Tarifwechsel ändern nichts (Positivkontrolle: die Investition schon)', () => {
    const scenariosOf = (edit?: (result: AnalysisResult) => void) =>
      build(withOutlook(edit)).report.outlook!.scenarios
    const base = scenariosOf()
    const recommended = (a: AnalysisResult) =>
      a.perBattery.find((e) => e.battery.id === a.recommendation!.batteryId)!
    const subsidized = scenariosOf((a) => {
      const entry = recommended(a)
      entry.subsidyAmount = 2_000
      entry.netInvestment = entry.totalInvestment - 2_000
      a.plannedPvValue!.subsidyEur = 20_000
    })
    expect(subsidized).toEqual(base)
    const dearerToday = scenariosOf((a) => {
      const monthly = a.tariffOptimization!.monthlyComparison!
      monthly.currentTariffEur = monthly.currentTariffEur!.map((v) => v && v + 500)
      a.annualCosts!.ways.own!.energyCostPerYear += 6_000
      a.annualCosts!.ways.own!.totalCostPerYear += 6_000
    })
    expect(dearerToday).toEqual(base)
    expect(scenariosOf((a) => (a.plannedPvValue!.investmentEur = 150_000))).not.toEqual(base)
  })

  it('PV-Anlage ohne Preis: Preis ÷ Ersparnis = Jahre, je kWp abgerundet (Positivkontrolle)', () => {
    const { report, copy } = build({ ...PV_OPEN, pvPeakPowerKwp: 145 })
    expect(copy.pv!.limits!.table.rows).toHaveLength(3)
    expect(limitErrors(report, copy)).toEqual([])
    const tampered = (cell: number, text: string) => {
      const c = structuredClone(copy)
      c.pv!.limits!.table.rows[1]!.cells[cell]!.text = text
      return limitErrors(report, c).length
    }
    const eur = (text: string) => Number(text.replace(/\D/g, ''))
    const cells = copy.pv!.limits!.table.rows[1]!.cells
    expect(tampered(1, `${eur(cells[1]!.text) + 1} €`)).toBeGreaterThan(0)
    expect(tampered(2, `${eur(cells[2]!.text) + 1} €`)).toBe(1)
    const unsized = build({ ...PV_OPEN, pvPeakPowerKwp: undefined }).copy
    expect(unsized.pv!.limits!.table.columns).toHaveLength(2)
  })

  it('PV-Anlage: der Hinweis zum Tarif steht nur, wenn der Bericht zu einem Wechsel rät (Positivkontrolle)', () => {
    const CHANGE = 'Wechseln Sie in einen billigeren Tarif, spart die Anlage meist weniger.'
    const at = (input: PdfReportInput) => {
      const { report, copy } = build(input)
      return { report, copy, notice: copy.pv!.notice.text.replaceAll('\u00a0', ' ') }
    }
    const today = at(PV_OPEN)
    expect(today.report.brief.proposals.map((p) => p.kind)).toContain('tariff')
    expect(today.notice).toMatch(
      new RegExp(
        `als vorsichtig\\. Gerechnet ist mit Ihrem heutigen Tarif\\. ${CHANGE} Lassen Sie beim Preis deshalb etwas Luft\\.$`,
      ),
    )

    const contractToSpot = at(withPlannedPv(fullYear(), { ownContract: true }))
    expect(contractToSpot.notice).toContain(
      `Gerechnet ist mit Ihrem neuen Vertragspreis. ${CHANGE}`,
    )

    // Eigener Vertrag ohne Wechsel; Speicher im Festpreis.
    const contract = at(withPlannedPv(ownContractOnSpot('fixed'), { ownContract: false }))
    expect(contract.report.brief.ownContract).toBe(true)
    expect(contract.notice).not.toContain('Gerechnet ist')
    const fixed = at(withPlannedPv(withStorageOnOwnTariff(fullYear(), 'dynamic')))
    expect(textsIn(fixed.copy.brief.proposal).join(' ')).toContain(
      'Mit dem Speicher bleiben Sie bei Ihrem Tarif.',
    )
    expect(fixed.notice).not.toContain('Gerechnet ist')
  })

  it('zurückgerechneter Preis des Vergleichstarifs auf 0,01 ct, mit und ohne Gebrauchsabgabe', () => {
    const IMPORT_KWH = 9 * 0.25 * 365 * 96
    for (const levyFactor of [1, 1.06, 1.07]) {
      for (const [price, surcharge] of [
        [7, 2.35],
        [14.5, 0],
      ] as const) {
        const input = withOutlook((a) => {
          a.assumptions.energyPriceCtPerKwh = 8
          a.assumptions.supplierSurchargeCtPerKwh = surcharge
          const fees = a.tariffOptimization!.monthlyComparison!.fixedCosts!
          fees.supplierBaseFeeEur = 144
          fees.comparisonSupplierBaseFeeEur = 60
          const cost = (ct: number, feeEur: number) =>
            ((ct / 100) * IMPORT_KWH + feeEur) * levyFactor
          const { ways } = a.annualCosts!
          ways.own!.energyCostPerYear = cost(8 + surcharge, 144)
          ways.comparison = { ...ways.own!, energyCostPerYear: cost(price, 60) }
        })
        expect(Math.abs(comparisonPriceOf(input)! - price)).toBeLessThanOrEqual(0.01)
      }
    }
  })

  it('Einspeisevergütung: nur bei bestehender Anlage „Ihre Angabe"; Aufschlag-Bezeichnung nach einem Komma', () => {
    const rowOf = (input: PdfReportInput, id: string) =>
      build(input).report.assumptions.rows.find((row) => row.id === id)
    const planned = withOutlook((a) => {
      a.assumptions.supplierSurchargeCtPerKwh = 2.62
      a.assumptions.supplierSurchargeLabel = 'Mehraufwand (Zone)'
    })
    expect(rowOf(planned, 'feed-in')?.source).toBe('Angabe im Projekt')
    expect(rowOf({ ...planned, hasPv: false }, 'feed-in')?.source).toBe('Angabe im Projekt')
    expect(rowOf({ ...planned, pvStage: 'existing' }, 'feed-in')?.source).toBe('Ihre Angabe')
    expect(rowOf(planned, 'surcharge')?.value).toMatch(/^2,62\sct\/kWh, Mehraufwand \(Zone\)$/)
  })

  it('altes Ergebnis ohne die neueren Felder: der Bericht entsteht, die Angaben entfallen', async () => {
    const input = withOutlook((a) => {
      delete a.annualCosts
    })
    delete input.tariffProvenance
    delete input.batteryCatalogMeta
    delete input.estimatedPv
    delete input.outlookAssumptions
    const { pages, report } = await renderCustomerReport(input, 'altes Ergebnis')
    expect(pages).toBe(report.pages.length)
    expect(report.pages).not.toContain('outlook')
    expect(report.pages).toContain('assumptions')
    for (const row of report.assumptions.rows) {
      expect(`${row.value} ${row.source}`).not.toMatch(/undefined|null|NaN/)
    }
  })

  it('Zeitraum 15 Jahre: Ausblick, Preistabelle und Annahmen folgen (Positivkontrolle: 10)', () => {
    const TEN = /(nach|in) 10\s+Jahren|^10\s+Jahre$/
    const textsAt = (years: number) => {
      const outlook = build(
        withOutlook((a) => {
          a.assumptions.horizonYears = years
        }),
      )
      const open = structuredClone(PV_OPEN)
      open.analysis.assumptions.horizonYears = years
      const pv = build(open)
      expect(outlookErrors(outlook.report, outlook.copy)).toEqual([])
      expect(limitErrors(pv.report, pv.copy)).toEqual([])
      expect(outlook.report.outlook!.scenarios[0]!.points).toHaveLength(years + 1)
      const rows = outlook.report.assumptions.rows.map((row) => row.value)
      return textsIn([outlook.copy.outlook, pv.copy.pv!.limits, pv.copy.pv!.tiles, rows])
    }
    expect(textsAt(10).some((text) => TEN.test(text))).toBe(true)
    const fifteen = textsAt(15)
    expect(fifteen.filter((text) => TEN.test(text))).toEqual([])
    expect(fifteen.join(' ')).toMatch(/9\s+Jahren.*12\s+Jahren.*15\s+Jahren/)
  })

  it('unbekannter Tarif: Verbrauch auf Seite 2, die Säulen ergeben ihn (Positivkontrolle)', () => {
    const input = structuredClone(UNKNOWN_TARIFF)
    input.analysis.current = { ...input.analysis.current, leistungspreisCostPerYear: 0 }
    const { copy } = build(input)
    expect(copy.consumption).not.toBeNull()
    expect(consumptionBarErrors(copy)).toEqual([])
    copy.consumption!.chart.months[0]!.value = '1'
    expect(consumptionBarErrors(copy)).toHaveLength(1)
  })

  it('Speicher im Festpreis: Zahlen, Balken und der Satz zum Tarif', () => {
    const { report, copy } = build(CASES['Speicher im Festpreis']!)
    expect(report.storage!.benefits.map((row) => row.eur)).toEqual([1_244, 1_500, -302])
    expect(report.storage!.savingEur).toBe(2_442)
    expect(copy.storage!.benefits.rows[2]!.cells[0]!.text).toBe(
      'Mehrkosten gegenüber dem Börsenpreis-Tarif',
    )
    expect(report.tariff!.bars.map((bar) => bar.shownEur)).toEqual([25_030, 26_130, 27_472, 27_774])
    const S = 'Mit dem Speicher bleiben Sie bei Ihrem Tarif.'
    for (const part of [copy.brief.proposal, copy.storage!.notice, copy.tariff!.advice]) {
      expect(textsIn(part).join(' ')).toContain(S)
    }
    for (const name of ['9 ct', '14 ct', '18 ct']) {
      expect(textsIn(build(CASES[name]!).copy).join(' ')).not.toContain(S)
    }
    const contract = textsIn(build(CASES['Speicher im neuen Vertrag']!).copy).join(' ')
    expect(contract).toContain('Mit dem Speicher bleiben Sie bei Ihrem Vertrag.')
  })

  /**
   * Erlaubt sind nur „Leistungspreis" in der Tabelle der Kostenteile, der Tarifname (unter einem Balken
   * und in den Annahmen) und die wörtlichen Begründungen des Ausblicks.
   */
  const FORBIDDEN = /Amortisation|Lastgang|Leistungspreis|Kappung|Dispatch|EPEX|HOURLY/i
  it('kein Fachbegriff ausser „Leistungspreis" bei den Kostenteilen und dem Tarifnamen', () => {
    expect(FORBIDDEN.test('der Leistungspreis')).toBe(true)
    let allowed = 0
    for (const [name, input] of Object.entries(CASES)) {
      const { report, copy } = build(input)
      for (const row of copy.today?.table.rows ?? []) {
        if (row.cells[0]!.part !== 'peaks') continue
        expect(row.cells[1]!.text).toMatch(/^Leistungspreis (und Förderbeitrag )?auf die höchste/)
        row.cells[1]!.text = ''
        allowed += 1
      }
      for (const bar of copy.tariff?.bars ?? []) bar.sub = null
      if (copy.outlook) copy.outlook.reasons = []
      const { rows } = report.assumptions
      expect(
        textsIn(rows.filter((row) => row.id !== 'spot-tariff')).join(' ').match(FORBIDDEN),
        name,
      ).toBeNull()
      expect(textsIn(copy).join(' ').match(FORBIDDEN), name).toBeNull()
      expect(textsIn(copy).join(' '), name).not.toMatch(/Solaranlage/)
    }
    expect(allowed).toBeGreaterThan(0)
  })
})
