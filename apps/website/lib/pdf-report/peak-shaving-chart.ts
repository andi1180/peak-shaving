import { effectiveBillingModel, type LoadProfile } from 'shared'

import { capPeriodsOf } from '@/lib/cap-periods'
import { primaryEntryOf } from './summary'
import type { PdfReportAnalysis } from './types'
import { peakWayShown, type WaysChapter } from './ways'

/** Mehr Punkte zeichnet das Bild nicht — bei mehr bleiben die höchsten. */
export const MAX_PEAK_SHAVING_POINTS = 1500

/** Eine Viertelstunde über der Kappschwelle ihrer Abrechnungsperiode. */
export type PeakShavingPoint = { ts: string; kw: number; capKw: number }

/** Die Schwelle einer belegten Periode, vom ersten bis zum letzten Messwert darin. */
export type PeakShavingCapSegment = { startMs: number; endMs: number; capKw: number }

export type PeakShavingChartData = {
  /** Je Periode (`capPeriodsOf`) die Schwelle; `Infinity` ohne Messwert oder ohne Schwelle > 0. */
  capKwByPeriod: number[]
  /** Chronologisch, nur Perioden mit endlicher Schwelle. */
  capSegments: PeakShavingCapSegment[]
  /** Chronologisch, höchstens `MAX_PEAK_SHAVING_POINTS`. */
  points: PeakShavingPoint[]
  /** Alle Viertelstunden über der Schwelle, vor der Begrenzung. */
  totalPoints: number
  /** `annual_max`: eine Schwelle fürs ganze Jahr — die Bildunterschrift spricht dann nicht von Monaten. */
  annualMax: boolean
}

/**
 * Die Punkte und Schwellen des Kappungs-Diagramms — auch die Linie der Vorderseite. `null`, wenn für
 * das gezeigte Gerät keine Kappung gerechnet ist (`peakWayShown`, dieselbe Bedingung wie Weg 5) oder
 * keine belegte Periode eine Schwelle > 0 hat.
 */
export function peakShavingChartData(
  analysis: PdfReportAnalysis,
  loadProfile: Pick<LoadProfile, 'readings' | 'timezoneMeta'>,
): PeakShavingChartData | null {
  if (!peakWayShown(analysis)) return null
  const billingModel = effectiveBillingModel(analysis.assumptions.billingModel)
  const annualMax = billingModel === 'annual_max'
  const { capKw: caps, slotOf } = capPeriodsOf(
    primaryEntryOf(analysis)?.dispatchTrace,
    billingModel,
    loadProfile.timezoneMeta,
  )
  if (caps.length === 0) return null

  // „Belegt" wie im Lastgang-Chart: Periode mit mindestens einem Messwert.
  const slots = loadProfile.readings.map((r) => slotOf(Date.parse(r.ts)))
  const covered = new Set(slots)
  const capKwByPeriod = caps.map((kw, slot) =>
    covered.has(slot) && Number.isFinite(kw) && kw > 0 ? kw : Infinity,
  )
  if (!capKwByPeriod.some((kw) => Number.isFinite(kw))) return null

  const bounds = new Map<number, { startMs: number; endMs: number }>()
  loadProfile.readings.forEach((r, i) => {
    const ms = Date.parse(r.ts)
    const b = bounds.get(slots[i]!)
    if (!b) bounds.set(slots[i]!, { startMs: ms, endMs: ms })
    else b.endMs = Math.max(b.endMs, ms)
  })
  const capSegments = [...bounds.entries()]
    .filter(([slot]) => Number.isFinite(capKwByPeriod[slot]))
    .map(([slot, b]) => ({ ...b, capKw: capKwByPeriod[slot]! }))
    .sort((a, b) => a.startMs - b.startMs)

  const above: PeakShavingPoint[] = []
  loadProfile.readings.forEach((r, i) => {
    const capKw = capKwByPeriod[slots[i]!] ?? Infinity
    if (r.gridPowerKw > capKw) above.push({ ts: r.ts, kw: r.gridPowerKw, capKw })
  })

  const points =
    above.length > MAX_PEAK_SHAVING_POINTS
      ? [...above]
          .sort((a, b) => b.kw - a.kw)
          .slice(0, MAX_PEAK_SHAVING_POINTS)
          .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts))
      : above
  return { capKwByPeriod, capSegments, points, totalPoints: above.length, annualMax }
}

/**
 * In welchem Kapitel das Kappungs-Diagramm steht — immer genau eines: bei Weg 5, sonst unter den
 * Kapp-Zeilen der Empfehlung. `null` beim Bestandsspeicher ohne Weg 5: die Empfehlung beschreibt dort
 * ein anderes Gerät als das Diagramm.
 */
export function peakShavingChartPlacement(
  analysis: PdfReportAnalysis,
  waysChapter: WaysChapter | null,
): 'ways' | 'recommendation' | null {
  if (waysChapter?.statements.some((statement) => statement.id === 'ways_peak_shaving')) return 'ways'
  return analysis.existingBatteryAnalysis ? null : 'recommendation'
}

/** Die Bildunterschrift — die Anzahl steht immer dabei, die Begrenzung nur, wenn sie greift. */
export function peakShavingChartCaption(data: PeakShavingChartData, peaksMeasured = false): string {
  const count = new Intl.NumberFormat('de-AT').format(data.totalPoints)
  const limited =
    data.totalPoints > data.points.length
      ? ` Gezeichnet sind die ${new Intl.NumberFormat('de-AT').format(data.points.length)} höchsten.`
      : ''
  return (
    `Rote Punkte: Viertelstunden, die über der Kappschwelle${data.annualMax ? '' : ' ihres Monats'} lagen — der Speicher ` +
    `begrenzt sie auf die Schwelle. Die Linie zeigt die Schwelle${data.annualMax ? '' : ' je Monat'}. ` +
    `${count} Viertelstunden liegen über der Schwelle.${limited}` +
    (peaksMeasured ? ' Gezeigt ist der gemessene Lastgang, ohne die geplante PV.' : '')
  )
}
