import { describe, expect, it } from 'vitest'

import {
  MAX_PEAK_SHAVING_POINTS,
  peakShavingChartCaption,
  peakShavingChartData,
  peakShavingChartPlacement,
} from './peak-shaving-chart'
import type { PdfReportAnalysis } from './types'
import type { WaysChapter } from './ways'

const WITH_WAY_5 = { statements: [{ id: 'ways_peak_shaving' }] } as unknown as WaysChapter
const WITHOUT_WAY_5 = { statements: [{ id: 'ways_today' }] } as unknown as WaysChapter

/** Nur die Felder, die `primaryEntryOf` und die Ableitung lesen. */
function analysisWithCaps(
  capKwByPeriod: number[],
  billingModel: 'monthly_max_sum' | 'annual_max' = 'monthly_max_sum',
): PdfReportAnalysis {
  return {
    perBattery: [{ battery: { id: 'b' }, leistungspreisSavingPerYear: 100, dispatchTrace: { capKwByPeriod, caughtPeaks: [], representativeDays: [] } }],
    recommendation: { batteryId: 'b' },
    assumptions: { billingModel },
  } as unknown as PdfReportAnalysis
}

const profile = (readings: Array<[string, number]>) => ({
  readings: readings.map(([ts, gridPowerKw]) => ({ ts, gridPowerKw })),
  timezoneMeta: 'Europe/Vienna',
})

// Schwellen: März 40 kW, April 30 kW, Mai 0 (belegt, aber ohne Schwelle), Juni unendlich, Juli nicht belegt.
const CAPS = [0, 0, 40, 30, 0, Infinity, 25, 0, 0, 0, 0, 0]

describe('peakShavingChartData', () => {
  it('setzt Punkte nur über der Schwelle des eigenen Ortszeit-Monats', () => {
    const data = peakShavingChartData(
      analysisWithCaps(CAPS),
      profile([
        ['2026-03-15T10:00:00.000Z', 45], // März, über 40
        ['2026-03-15T10:15:00.000Z', 35], // März, unter 40
        // 01.04. 00:00 Ortszeit (CEST) = 31.03. 22:00 UTC — zählt zum April (Schwelle 30)
        ['2026-03-31T22:00:00.000Z', 35],
        ['2026-04-10T10:00:00.000Z', 29], // April, unter 30
        ['2026-05-10T10:00:00.000Z', 99], // Mai: Schwelle 0 → kein Punkt
        ['2026-06-10T10:00:00.000Z', 99], // Juni: Schwelle unendlich → kein Punkt
      ]),
    )!

    expect(data.points.map((p) => [p.ts, p.capKw])).toEqual([
      ['2026-03-15T10:00:00.000Z', 40],
      ['2026-03-31T22:00:00.000Z', 30],
    ])
    expect(data.totalPoints).toBe(2)
    // Juli trägt 25 kW, hat aber keinen Messwert — keine Schwelle, keine Linie.
    expect(data.capKwByPeriod.slice(2, 7)).toEqual([40, 30, Infinity, Infinity, Infinity])
    expect(data.capSegments.map((s) => s.capKw)).toEqual([40, 30])
  })

  it('doppelter Kalendermonat: jeder Teil mit eigener Schwelle aus der chronologischen Liste', () => {
    const readings = profile([
      ['2025-01-10T10:00:00.000Z', 45],
      ['2025-02-10T10:00:00.000Z', 45],
      ['2026-01-02T10:00:00.000Z', 45],
    ])
    const analysis = analysisWithCaps([50, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    // Ältere Ergebnisse ohne Liste: wie bisher die höhere Schwelle, ein Segment über beide Jänner.
    const before = peakShavingChartData(analysis, readings)!
    expect(before.capSegments.map((s) => s.capKw)).toEqual([50, 30])
    expect(before.points.map((p) => p.ts)).toEqual(['2025-02-10T10:00:00.000Z'])

    const month = { daysInWindow: 1, weight: 1 / 12 }
    analysis.perBattery[0]!.dispatchTrace!.monthlyCapsChrono = [
      { yearMonth: '2025-01', capKw: 50, ...month },
      { yearMonth: '2025-02', capKw: 30, ...month },
      { yearMonth: '2026-01', capKw: 40, ...month },
    ]
    const after = peakShavingChartData(analysis, readings)!
    expect(after.capSegments.map((s) => s.capKw)).toEqual([50, 30, 40])
    expect(after.points.map((p) => [p.ts, p.capKw])).toEqual([
      ['2025-02-10T10:00:00.000Z', 30],
      ['2026-01-02T10:00:00.000Z', 40],
    ])
  })

  it('entsteht nur mit gerechneter Kappung: Leistungs-Anteil > 0 und mindestens eine Schwelle > 0', () => {
    const readings = profile([['2026-03-15T10:00:00.000Z', 45]])
    const withoutSaving = analysisWithCaps(CAPS)
    withoutSaving.perBattery[0]!.leistungspreisSavingPerYear = 0
    expect(peakShavingChartData(withoutSaving, readings)).toBeNull()
    expect(peakShavingChartData(analysisWithCaps(new Array(12).fill(0)), readings)).toBeNull()
  })

  it('steht bei Weg 5, sonst in der Empfehlung — beim Bestandsspeicher ohne Weg 5 nirgends', () => {
    const analysis = analysisWithCaps(CAPS)
    expect(peakShavingChartPlacement(analysis, WITH_WAY_5)).toBe('ways')
    expect(peakShavingChartPlacement(analysis, WITHOUT_WAY_5)).toBe('recommendation')
    expect(peakShavingChartPlacement(analysis, null)).toBe('recommendation')
    const existing = { ...analysis, existingBatteryAnalysis: {} } as unknown as PdfReportAnalysis
    expect(peakShavingChartPlacement(existing, null)).toBeNull()
  })

  it('begrenzt auf die höchsten Punkte und sagt das in der Bildunterschrift', () => {
    const readings: Array<[string, number]> = []
    for (let i = 0; i < MAX_PEAK_SHAVING_POINTS + 10; i++) {
      readings.push([new Date(Date.UTC(2026, 2, 2) + i * 900_000).toISOString(), 41 + i / 1000])
    }
    const data = peakShavingChartData(analysisWithCaps(CAPS), profile(readings))!

    expect(data.totalPoints).toBe(MAX_PEAK_SHAVING_POINTS + 10)
    expect(data.points).toHaveLength(MAX_PEAK_SHAVING_POINTS)
    expect(Math.min(...data.points.map((p) => p.kw))).toBeCloseTo(41.01)
    const n = (value: number) => new Intl.NumberFormat('de-AT').format(value)
    expect(peakShavingChartCaption(data)).toContain(
      `${n(1510)} Viertelstunden liegen über der Schwelle. Gezeichnet sind die ${n(1500)} höchsten.`,
    )
  })

  it('Bildunterschrift: Monatsbezug nur bei monatlichem Abrechnungsmodell', () => {
    const readings = profile([['2026-03-15T10:00:00.000Z', 45]])
    const monthly = peakShavingChartData(analysisWithCaps(CAPS), readings)!
    const annual = peakShavingChartData(analysisWithCaps([40], 'annual_max'), readings)!

    expect(peakShavingChartCaption(monthly)).toBe(
      'Rote Punkte: Viertelstunden, die über der Kappschwelle ihres Monats lagen — der Speicher ' +
        'begrenzt sie auf die Schwelle. Die Linie zeigt die Schwelle je Monat. ' +
        '1 Viertelstunden liegen über der Schwelle.',
    )
    expect(peakShavingChartCaption(annual)).toBe(
      'Rote Punkte: Viertelstunden, die über der Kappschwelle lagen — der Speicher ' +
        'begrenzt sie auf die Schwelle. Die Linie zeigt die Schwelle. ' +
        '1 Viertelstunden liegen über der Schwelle.',
    )
  })
})
