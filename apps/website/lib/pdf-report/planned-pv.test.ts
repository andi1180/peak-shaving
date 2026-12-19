import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AnalysisResult, PlannedPvValue } from 'shared'
import { describe, expect, it } from 'vitest'

import { buildReportInputFromRenderRequest, readRenderRequest } from './build-report-input'
import { buildReportContext } from './context'
import { PLANNED_PV_SECTION, buildReportAgenda } from './content'
import { buildPlannedPvChapter } from './planned-pv'
import { reportInputForDisplay } from './price-display'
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

  it('nennt die Kosten mit der geplanten PV und daneben die gemessenen ohne', () => {
    const display = reportInputForDisplay(inputOf(PLANNED))
    const [cost] = summaryOf(inputOf(PLANNED)).kpis
    expect(cost!.caption[0]).toBe('Ihre Stromkosten mit der geplanten PV')
    expect(cost!.breakdown!.map((r) => [r.label, plain(r.value)])).toEqual([
      ['Heute, ohne PV (gemessen)', '€ 55.866'],
    ])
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
      expect(reportInputForDisplay(input)).toBe(input)
      expect(input.analysis).not.toHaveProperty('plannedPvValue')
      expect(input.analysis).not.toHaveProperty('costsIncludePlannedPv')
      expect(buildWaysChapter(input.analysis)!.bars[0]!.label).toBe('Ihr Tarif heute')
    }
    // Standardprofil einer bestehenden Anlage: die Schätzung ist abgezogen, „heute" stimmt trotzdem.
    const existing = inputOf(PLANNED, { hasPv: true, pvStage: 'existing' })
    expect(reportInputForDisplay(existing)).toBe(existing)
  })
})
