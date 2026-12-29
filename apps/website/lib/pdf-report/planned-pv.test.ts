import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AnalysisResult, PlannedPvValue } from 'shared'
import { describe, expect, it } from 'vitest'

import { buildAdviceChapter } from './advice'
import { dataQualityNoticeOf } from './basis'
import { buildReportInputFromRenderRequest, readRenderRequest } from './build-report-input'
import { eurOf } from '@/test/report-cost-checks'
import { buildReportContext } from './context'
import { PLANNED_PV_SECTION, buildReportAgenda } from './content'
import { buildExecutiveSummary } from './executive-summary'
import { peakShavingChartData, peakShavingChartPlacement } from './peak-shaving-chart'
import { PLANNED_PV_TAX_TITLE, buildPlannedPvChapter, plannedPvYearOf } from './planned-pv'
import { reportInputForDisplay } from './price-display'
import { buildReportLayout } from './layout'
import { buildReportRegistry } from './registry'
import { statementPoints } from './statement'
import { buildRecommendation } from './recommendation'
import { buildReportSummary } from './summary'
import { buildWaysChapter } from './ways'

const GOLDEN = path.resolve(import.meta.dirname, '../../../../packages/extractors/test/golden')
const resultOf = (file: string) =>
  (JSON.parse(readFileSync(path.join(GOLDEN, file), 'utf8')) as { result: AnalysisResult }).result
const PLANNED = resultOf('gewerbe-geplante-pv-kappung/expected-blocked.json')
const EXISTING = resultOf('privat-bestand-pv-wien/expected.json')

const ESTIMATED_PV = {
  weatherYears: { from: 2014, to: 2023 },
  arrayCount: 2,
  totalPeakPowerKwp: 145,
  postalCode: '1010',
  locationName: 'Wien, Innere Stadt',
  spread: { meanKwh: 150_000, spreadPercent: 5.8 },
}

function inputOf(
  result: AnalysisResult,
  meta: Record<string, unknown> = { hasPv: true, pvStage: 'planned', estimatedPv: ESTIMATED_PV },
  pvSource: 'estimated' | null = 'estimated',
) {
  const readout = readRenderRequest({
    data: {
      analysis_result: result,
      load_profile: {
        intervalMinutes: 15,
        source: 'import_only',
        timezoneMeta: 'Europe/Vienna',
        readings: [{ ts: '2025-12-01T00:00:00.000Z', gridPowerKw: 9 }],
        ...(pvSource ? { pvSource } : {}),
      },
      report_input_meta: meta,
    },
    error: null,
  })
  if (readout.status !== 'ok') throw new Error('Übergabe nicht lesbar')
  return buildReportInputFromRenderRequest(readout.request, new Date('2026-12-18T08:00:00Z'))
}

const plain = (value: string) => value.replace(/\u00a0/g, ' ')
const withPv = (patch: Partial<PlannedPvValue>): AnalysisResult => ({
  ...PLANNED,
  plannedPvValue: { ...PLANNED.plannedPvValue!, ...patch },
})
const rowsOf = (result: AnalysisResult) =>
  Object.fromEntries(
    buildPlannedPvChapter(inputOf(result))!.figures.rows.map((r) => [r.label, plain(r.value)]),
  )

describe('Kapitel „Ihre geplante PV-Anlage"', () => {
  it('steht zwischen Lastgang und Wegen, mit Kennzahlen aus dem Ergebnis', () => {
    const context = buildReportContext(inputOf(PLANNED))
    expect(context.hasPlannedPv).toBe(true)
    const titles = buildReportAgenda({
      plannedPv: true, ways: true, waysCount: 2, annualScenario: false, pvValue: false, monthlyPeaks: false,
      recommendation: true, detail: true, monthly: true, insight: false, comparison: false, advice: false,
    }).map((s) => s.id)
    expect(titles.slice(2, 5)).toEqual(['lastgang', PLANNED_PV_SECTION.id, 'wege'])

    const chapter = buildPlannedPvChapter(inputOf(PLANNED))!
    expect(plain(chapter.figures.amount!.value)).toBe('€ 22.591')
    expect(chapter.figures.amount!.caption).toContain('weniger Stromkosten pro Jahr')
    expect(rowsOf(PLANNED)).toMatchObject({
      'Stromkosten heute, ohne PV (gemessen)': '€ 55.866',
      'Stromkosten mit der geplanten PV (geschätzt)': '€ 33.275',
      'Wert der PV pro Jahr': '€ 22.591',
    })
    expect(String(chapter.basis.body)).toContain('Wetterjahre 2014–2023 mit 14 % Systemverlust')
    expect(String(chapter.basis.body)).toContain('Leistungspreis ist darin nicht enthalten')
  })

  it('zeigt Investition und Amortisation nur, wo das Ergebnis sie trägt', () => {
    expect(Object.keys(rowsOf(PLANNED)).join()).not.toMatch(/Investition|Amortisation/)
    expect(rowsOf(withPv({ investmentEur: 145_000, amortizationYears: 6.42 }))).toMatchObject({
      'Investition PV-Anlage': '€ 145.000 (netto)',
      'Amortisation der PV-Anlage': '6,4 Jahre',
    })
  })

  describe('Förderung und Steuerwirkung (Kontrollwerte: 10 Jahre, 23 %, IFB 15 %, 20 Jahre, 27.137,50 €/Jahr)', () => {
    const TAX = { taxRatePercent: 23, investitionsfreibetragPercent: 15, depreciationYears: 20 }
    const caseOf = (patch: Partial<PlannedPvValue>): AnalysisResult => {
      const base = withPv({ investmentEur: 173_500, ...patch })
      return {
        ...base,
        assumptions: { ...base.assumptions, horizonYears: 10, tax: undefined },
        plannedPvValue: {
          ...base.plannedPvValue!,
          annual: { ...base.plannedPvValue!.annual!, valueEur: 27_137.5 },
        },
      }
    }

    it.each([
      [undefined, 5_985.75, 1_995.25, 6.393, 7.318, 61_397],
      [20_000, 5_295.75, 1_765.25, 5.656, 6.54, 78_407],
    ])('Förderung %s', (subsidyEur, ifb, afa, before, after, net) => {
      const year = plannedPvYearOf(caseOf({ tax: TAX, ...(subsidyEur ? { subsidyEur } : {}) }))!
      expect(year.netInvestmentEur).toBe(173_500 - (subsidyEur ?? 0))
      expect(year.amortizationYears).toBeCloseTo(before, 3)
      expect(year.taxEffect!.ifbEffect).toBeCloseTo(ifb, 6)
      expect(year.taxEffect!.annualDepreciationEffect).toBeCloseTo(afa, 6)
      expect(year.taxEffect!.amortizationYearsAfterTax).toBeCloseTo(after, 3)
      expect(year.taxEffect!.netSavingOverHorizonAfterTax).toBeCloseTo(net, 6)
    })

    it('Kapitel: Förderzeilen gehen gerundet auf, Steuerblock nur mit PV-Steuerangaben', () => {
      const rows = rowsOf(caseOf({ subsidyEur: 20_000.4, tax: TAX }))
      expect(rows).toMatchObject({
        'Investition PV-Anlage': '€ 173.500 (netto)',
        'Förderung PV-Anlage': '-€ 20.000',
        'Investition nach Förderung': '€ 153.500',
      })
      const withTax = buildPlannedPvChapter(inputOf(caseOf({ tax: TAX })))!.figures.subBlock!
      expect(withTax.title).toBe(PLANNED_PV_TAX_TITLE)
      expect(withTax.rows.map((r) => r.label)).toContain('Steuerersparnis durch Abschreibung, über 20 Jahre')
      // Ohne PV-Abschreibungsdauer entsteht im Ergebnis kein `tax` — und dann kein Block.
      expect(buildPlannedPvChapter(inputOf(caseOf({})))!.figures.subBlock).toBeUndefined()
    })

    it('nur die PV mit Steuerwirkung: der Steuer-Punkt der Empfehlung sagt, dass er den Speicher meint', () => {
      const titlesOf = (result: AnalysisResult) => {
        const input = inputOf(result)
        const entry = input.analysis.perBattery.find((e) => e.battery.id === input.analysis.recommendation!.batteryId)!
        return (buildRecommendation(input.analysis, entry, input.loadProfile).points ?? []).map((p) => p.title)
      }
      expect(titlesOf(caseOf({ tax: TAX }))).toContain('Speicher ohne Steuervorteil gerechnet')
      expect(titlesOf(caseOf({}))).toContain('Ohne Steuervorteil gerechnet')
      // Die PV-Steuer belegt einen Steuersatz: dem Speicher fehlt die Abschreibungsdauer, und das steht da.
      const input = inputOf(caseOf({ tax: TAX }))
      const entry = input.analysis.perBattery.find((e) => e.battery.id === input.analysis.recommendation!.batteryId)!
      const point = buildRecommendation(input.analysis, entry, input.loadProfile).points!.find(
        (p) => p.title === 'Speicher ohne Steuervorteil gerechnet',
      )!
      expect(JSON.stringify(point)).toContain('keine Abschreibungsdauer angegeben')
    })

    it('Steuersatz und Freibetrag des Reports gelten auch für die PV', () => {
      const base = caseOf({ tax: TAX })
      const shared = { ...base, assumptions: { ...base.assumptions, tax: { ...TAX, taxRatePercent: 25, depreciationYears: 10 } } }
      expect(plannedPvYearOf(shared)!.tax).toEqual({ ...TAX, taxRatePercent: 25 })
    })
  })

  it('unter 365 Messtagen: Werte über den Zeitraum, kein Jahreswert, keine Amortisation', () => {
    const partial = withPv({
      coveredDays: 200, annual: null, investmentEur: 145_000, amortizationYears: null,
    })
    const { figures } = buildPlannedPvChapter(inputOf(partial))!
    expect(figures.amount!.caption).toContain('über 200 gemessene Tage')
    expect(String(figures.body)).toContain('Einen Jahreswert und eine Amortisation nennen wir deshalb nicht')
    const labels = figures.rows.map((r) => r.label).join()
    expect(labels).not.toMatch(/pro Jahr|Amortisation/)
  })

  it('fehlt ohne `plannedPvValue` und bei bestehender Anlage', () => {
    const { plannedPvValue: _drop, ...without } = PLANNED
    expect(buildReportContext(inputOf(without)).hasPlannedPv).toBe(false)
    expect(buildPlannedPvChapter(inputOf(without))).toBeNull()
    expect(inputOf(PLANNED, { hasPv: true, pvStage: 'existing' }).analysis).not.toHaveProperty(
      'plannedPvValue',
    )
  })

  it('das Monatsdiagramm führt die Monate zeitlich, mit Jahr', async () => {
    ;(globalThis as { React?: typeof React }).React = React
    const { PlannedPvChart } = await import('@/components/report/planned-pv-chart')
    const months = PLANNED.plannedPvValue!.months
    expect(renderToStaticMarkup(createElement(PlannedPvChart, { months }))).toContain('recharts')
    expect(months.map((m) => m.year * 12 + m.month)).toEqual(
      months.map((m) => m.year * 12 + m.month).sort((a, b) => a - b),
    )
  })
})

describe('Beschriftung „heute" bei geschätzter PV', () => {
  const summaryOf = (input: ReturnType<typeof inputOf>) => {
    const display = reportInputForDisplay(input)
    return buildReportSummary(display, buildReportContext(display))
  }

  it('nennt die Kosten heute ohne PV und darunter die Kostenstände je Stufe', () => {
    const display = reportInputForDisplay(inputOf(PLANNED))
    const [cost] = summaryOf(inputOf(PLANNED)).kpis
    expect(cost!.caption[0]).toBe('Ihre Stromkosten heute, ohne PV')
    const { waterfall, peakFeeIncluded, peakFeeEur } = buildReportContext(display).costs!
    expect(eurOf(cost!.value)).toBe(waterfall!.startShownEur)
    expect(waterfall!.startShownEur).toBe(Math.round(55_866.25 + (peakFeeIncluded ? peakFeeEur : 0)))
    expect(cost!.breakdown![0]!.label).toBe('Mit PV-Anlage')
    expect(cost!.breakdown!.slice(1).every((r) => r.label.startsWith('Dazu '))).toBe(true)
    expect(eurOf(cost!.breakdown!.at(-1)!.value)).toBe(waterfall!.endShownEur)
    expect(buildWaysChapter(display.analysis)!.bars[0]!.label).toBe('Ihr Tarif mit der geplanten PV')
    expect(buildReportContext(display).executiveSummary!.plannedPv!.todayWithoutPvEur).toBeCloseTo(
      55_866.25, 1,
    )
  })

  it('der Hinweiskasten nennt Wetterjahre, Standort und Streuung der Übergabe', () => {
    const notice = summaryOf(inputOf(PLANNED)).notices.find((n) => n.id === 'estimated_pv')!
    expect(notice.title).toBe('PV-Erzeugung geschätzt — nicht gemessen')
    expect(plain(notice.body)).toContain('2014–2023 des EU-Dienstes PVGIS für 145 kWp am Standort 1010 Wien')
    expect(plain(notice.hints[0]!)).toContain('± 5,8 %')
    expect(summaryOf(inputOf(EXISTING, undefined, null)).notices).not.toContainEqual(
      expect.objectContaining({ id: 'estimated_pv' }),
    )
  })

  it('ohne geplante PV bleibt der Report-Eingang dasselbe Objekt, und „heute" steht wie bisher', () => {
    for (const meta of [{ hasPv: false }, { hasPv: true, pvStage: 'existing' }]) {
      const input = inputOf(EXISTING, meta, null)
      expect(reportInputForDisplay(input).analysis).not.toHaveProperty('costsIncludePlannedPv')
      expect(input.analysis).not.toHaveProperty('plannedPvValue')
      expect(input.analysis).not.toHaveProperty('costsIncludePlannedPv')
      expect(buildWaysChapter(input.analysis)!.bars[0]!.label).toBe('Ihr Tarif heute')
    }
    // Standardprofil einer bestehenden Anlage: die Schätzung ist abgezogen, „heute" stimmt trotzdem.
    const existing = inputOf(PLANNED, { hasPv: true, pvStage: 'existing' })
    expect(reportInputForDisplay(existing).analysis).not.toHaveProperty('costsIncludePlannedPv')
  })
})

describe('„Unser Vorschlag" ohne Tarifvergleich', () => {
  const CAPPED = resultOf('gewerbe-geplante-pv-kappung/expected-measured-peaks.json')
  const ownTariffOnly = (result: AnalysisResult): AnalysisResult => ({
    ...result,
    tariffOptimization: {
      computable: false,
      kind: 'unavailable',
      side: 'dynamic_tariff',
      ranges: [],
      message: '',
    },
  })
  const pointsOf = (result: AnalysisResult) => {
    const input = inputOf(result)
    const context = buildReportContext(input)
    const layout = buildReportLayout(input, context, buildReportRegistry(input, context))
    return statementPoints(buildAdviceChapter(input).proposal!, layout).map((point) => ({
      title: point.title,
      text: plain(point.segments.map((segment) => segment.text).join('')),
    }))
  }

  it('nennt geplante PV und Speicher mit den Zahlen des Ergebnisses, der grössere Wert zuerst', () => {
    const [pv, storage, ...rest] = pointsOf(ownTariffOnly(CAPPED))
    expect(rest).toEqual([])
    expect(pv!.title).toBe('Geplante PV-Anlage')
    expect(pv!.text).toContain('€ 22.591 pro Jahr (netto)')
    expect(pv!.text).toContain('80,5 % der Erzeugung verbrauchen Sie direkt im Betrieb')
    expect(pv!.text).not.toContain('amortisiert')
    expect(storage!.title).toBe('Speicher')
    expect(storage!.text).toContain('Synthetik 100 kWh / 50 kW spart voraussichtlich')
    expect(storage!.text).toContain('dem Kappen Ihrer Monatsspitzen: € 3.572 pro Jahr')

    const small = { ...CAPPED.plannedPvValue!.annual!, withoutPvEur: 1000, withPvEur: 900 }
    const order = pointsOf(
      ownTariffOnly({ ...CAPPED, plannedPvValue: { ...CAPPED.plannedPvValue!, annual: small } }),
    )
    expect(order.map((p) => p.title)).toEqual(['Speicher', 'Geplante PV-Anlage'])
  })

  it('PV-Amortisation nur mit Investition und Jahreswert; ohne PV bleibt der Speicher-Punkt', () => {
    const value = { ...CAPPED.plannedPvValue!, investmentEur: 145_000, amortizationYears: 6.42 }
    const withInvestment = ownTariffOnly({ ...CAPPED, plannedPvValue: value })
    expect(pointsOf(withInvestment)[0]!.text).toContain(
      'Investition von € 145.000 amortisiert sie sich nach 6,4 Jahren.',
    )
    const partial = ownTariffOnly({ ...CAPPED, plannedPvValue: { ...value, annual: null } })
    expect(pointsOf(partial)[0]!.text).not.toContain('amortisiert')

    const { plannedPvValue: _drop, ...without } = CAPPED
    expect(pointsOf(ownTariffOnly(without)).map((p) => p.title)).toEqual(['Speicher'])
  })

  it('mit Tarifvergleich bleiben die Punkte wie bisher', () => {
    expect(pointsOf(CAPPED).map((p) => p.title)).toEqual([
      'Wollen Sie es einfach halten',
      'Wollen Sie das Maximum',
    ])
  })

  it('rechnet sich kein Gerät, steht weiter nur der Verweis', () => {
    const none = {
      ...CAPPED,
      perBattery: CAPPED.perBattery.map((e) => ({
        ...e,
        netSavingOverHorizon: -1,
        netVsBestOverHorizon: -1,
      })),
    }
    const storage = pointsOf(ownTariffOnly(none)).filter((p) => p.title === 'Speicher')
    expect(storage).toHaveLength(1)
    expect(storage[0]!.text).toContain('Derzeit nicht wirtschaftlich')
  })

  it('Kappung ohne Wege-Kapitel: Diagramm in der Empfehlung, Schwellenlinie auf der Vorderseite', () => {
    const status = CAPPED.tariffOptimization
    const monthlyComparison = status?.computable ? status.monthlyComparison : undefined
    const own = ownTariffOnly(CAPPED)
    const input = inputOf({
      ...own,
      tariffOptimization: { ...own.tariffOptimization, monthlyComparison } as typeof status,
    })
    const ways = buildWaysChapter(input.analysis, input)
    expect(ways).toBeNull()
    expect(peakShavingChartPlacement(input.analysis, ways)).toBe('recommendation')
    expect(buildExecutiveSummary(input).load.capSegments).toHaveLength(1)

    const withWays = inputOf(CAPPED)
    expect(
      peakShavingChartPlacement(withWays.analysis, buildWaysChapter(withWays.analysis, withWays)),
    ).toBe('ways')

    // Ohne gerechnete Kappung (Modus `blocked`): weder Diagramm noch Linie.
    const blocked = inputOf(PLANNED)
    expect(peakShavingChartData(blocked.analysis, blocked.loadProfile)).toBeNull()
    expect(buildExecutiveSummary(blocked).load.capSegments).toBeNull()
  })

  it('Datenqualität: kein Einspeise-Hinweis bei geplanter, abgezogener PV', () => {
    const textOf = (meta: Record<string, unknown>) =>
      dataQualityNoticeOf(inputOf(CAPPED, meta))?.list?.items.join(' ') ?? ''
    expect(textOf({ hasPv: true, pvStage: 'planned', estimatedPv: ESTIMATED_PV })).not.toContain(
      'Ihr Lastgang enthält nur den Bezug',
    )
    expect(textOf({ hasPv: true, pvStage: 'existing' })).toContain(
      'was Ihre PV-Anlage ins Netz einspeist',
    )
  })
})
