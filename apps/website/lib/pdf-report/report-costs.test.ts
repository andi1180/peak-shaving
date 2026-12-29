import { describe, expect, it } from 'vitest'

import {
  EXECUTIVE_SUMMARY_CASES,
  PLANNED_PV_SUMMARY_CASES,
} from '@/test/executive-summary-cases'
import { buildExecutiveSummary } from './executive-summary'
import { buildReportCosts } from './report-costs'
import type { PdfReportInput } from './types'

/** Jahreskosten in Teilen, passend zu „Ihr Tarif heute" des Falls; Einspeisung 100,40 €. */
function withAnnualCosts(input: PdfReportInput): PdfReportInput {
  const out = structuredClone(input)
  const total = buildExecutiveSummary(out).todayCostPerYearEur!
  const own = {
    energyCostPerYear: total * 0.6,
    gridCostPerYear: total * 0.3,
    leviesCostPerYear: total * 0.1 + 100.4,
    feedInCostPerYear: -100.4,
    totalCostPerYear: total,
  }
  out.analysis.annualCosts = {
    ways: { own },
    demand: { gridCostPerYear: 1_000.4, leviesCostPerYear: 200.4 },
  }
  return out
}

const YEAR = withAnnualCosts(EXECUTIVE_SUMMARY_CASES['volles Jahr (konstruiert)']!)

describe('Kostenmodell der Berichte', () => {
  it('Spitzengebühr aus annualCosts, ohne sie aus den Ist-Kosten', () => {
    expect(buildReportCosts(YEAR).peakFeeEur).toBeCloseTo(1_200.8, 6)
    const old = structuredClone(YEAR)
    delete old.analysis.annualCosts
    const { current } = old.analysis
    const costs = buildReportCosts(old)
    expect(costs.peakFeeEur).toBe(
      current.leistungspreisCostPerYear + (current.eagGrundpreisCostPerYear ?? 0),
    )
    expect(costs.composition).toBeNull()
  })

  it('Endwert = gezeigter Start − gezeigte Stufen; der Rundungsrest liegt im grössten Teil', () => {
    const { waterfall, composition } = buildReportCosts(YEAR)
    expect(waterfall!.endShownEur).toBe(
      waterfall!.stages.reduce((rest, s) => rest - s.shownEur, waterfall!.startShownEur),
    )
    const c = composition!
    expect(c.feedInShownEur).toBe(-100)
    expect(c.parts.reduce((sum, p) => sum + p.shownEur, c.feedInShownEur)).toBe(c.totalShownEur)
    expect(c.totalShownEur).toBe(waterfall!.startShownEur)
    // Nur der grösste Teil weicht vom kaufmännisch gerundeten Wert ab.
    const off = c.parts.filter((p) => p.shownEur !== Math.round(p.eur)).map((p) => p.key)
    expect(off.every((key) => key === 'energy')).toBe(true)
  })

  it('der Speicher ist nur eine Stufe, wenn er eine Anschaffung ist', () => {
    const ids = (purchase: boolean) =>
      buildReportCosts(YEAR, undefined, purchase).waterfall!.stages.map((s) => s.id)
    expect(ids(true)).toContain('storage')
    expect(ids(false)).not.toContain('storage')
  })

  it('geplante PV mit Spitzen aus dem Lastgang nach ihr: Gebühr nirgends eingerechnet', () => {
    const planned = PLANNED_PV_SUMMARY_CASES['geplante PV mit Speicher und Tarifwechsel']!
    const measured = structuredClone(planned)
    measured.analysis.assumptions.estimatedPvPeakMode = 'measured_peaks'
    const blocked = structuredClone(planned)
    delete blocked.analysis.assumptions.estimatedPvPeakMode
    const [a, b] = [buildReportCosts(measured), buildReportCosts(blocked)]
    expect([a.peakFeeIncluded, a.peakFeeOmitted]).toEqual([true, false])
    expect([b.peakFeeIncluded, b.peakFeeOmitted]).toEqual([false, true])
    expect(a.waterfall!.startEur - b.waterfall!.startEur).toBeCloseTo(a.peakFeeEur, 6)
  })

  it('gemessene Tage: Balken statt Wasserfall, ohne Gebühr; Tarif unbekannt: nichts davon', () => {
    const measured = buildReportCosts(EXECUTIVE_SUMMARY_CASES['messzeitraum']!)
    expect(measured.waterfall).toBeNull()
    expect(measured.bars!.bars.map((bar) => bar.id)).toEqual(['today', 'spot', 'storage'])
    expect(measured.peakFeeOmitted).toBe(true)
    const unknown = buildReportCosts(EXECUTIVE_SUMMARY_CASES['tarif-unbekannt (konstruiert)']!)
    expect([unknown.waterfall, unknown.bars, unknown.composition]).toEqual([null, null, null])
  })
})
