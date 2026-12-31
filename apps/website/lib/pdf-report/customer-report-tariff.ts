import { localMonthIndex } from '@/lib/local-time'
import type { BriefMeasure, CustomerBrief } from './customer-brief'
import { roundedTo } from './customer-report-plants'
import {
  yearlyWaysOf,
  type ExecutiveSummary,
  type ExecutiveSummaryWay,
  type ExecutiveSummaryWayId,
} from './executive-summary'
import type { PdfReportInput } from './types'

/** Das Kapitel „Ihr Stromtarif" als Daten: die Wege der Vorderseite und der Monatsvergleich. */

export type ReportTariffBar = {
  id: ExecutiveSummaryWayId
  supplier: string | null
  fixedSide: ExecutiveSummaryWay['fixedSide'] | null
  shownEur: number
  /** Der günstigste Fall mit einem neuen Speicher („bestenfalls"). */
  upperBound: boolean
}

export type ReportSpotComparison = {
  /** Börsenpreis minus Bezug in ganzen Euro (positiv = teurer); die Monate ergeben ihn. */
  differenceEur: number
  /** 1–12, in der Reihenfolge des Messzeitraums. */
  months: { month: number; eur: number }[]
}

/** „Unser Rat": der erste zutreffende Fall. */
export type ReportTariffAdvice =
  | { kind: 'existing-storage'; eur: number }
  | { kind: 'spot-with-storage' }
  /** Der Speicher bleibt im Festpreis, ohne ihn wäre ein anderer Tarif günstiger. */
  | { kind: 'fixed-with-storage' }
  | { kind: 'spot' }
  | { kind: 'supplier'; supplier: string }
  | { kind: 'own-contract' }
  | { kind: 'stay' }

export type ReportTariff = {
  basis: CustomerBrief['basis']
  /** Günstigster zuerst. */
  bars: ReportTariffBar[]
  spotName: string | null
  existingStorage: boolean
  withPlannedPv: boolean
  peakFeeOmitted: boolean
  spot: ReportSpotComparison | null
  advice: ReportTariffAdvice | null
}

const round = (eur: number) => Math.round(eur) + 0
export const hasStorage = (id: ExecutiveSummaryWayId) =>
  id === 'spot-storage' || id === 'fixed-storage'

/** So nah an einem gezeigten Stand des Wasserfalls gilt dessen Betrag. */
const LEVEL_TOLERANCE_EUR = 2

/** Die gezeigten Stände des Wasserfalls: Start, nach jeder Stufe, Ende. */
function shownLevelsOf(b: CustomerBrief): number[] {
  const w = b.costs.waterfall
  if (!w) return []
  let level = w.startShownEur
  return [level, ...w.stages.map((stage) => (level -= stage.shownEur))]
}

export function reportTariffOf(
  input: PdfReportInput,
  b: CustomerBrief,
  s: ExecutiveSummary,
  purchase: BriefMeasure | null,
): ReportTariff | null {
  if (s.ways.filter((way) => !hasStorage(way.id)).length < 2) return null
  const existingStorage = s.variant === 'bestandsspeicher'
  const ways: Pick<ExecutiveSummaryWay, 'id' | 'supplier' | 'fixedSide' | 'costPerYearEur'>[] =
    s.ways.filter((way) => !hasStorage(way.id) || purchase !== null || existingStorage)
  if (purchase && ways.some((way) => way.id === 'fixed-storage')) {
    const eur = yearlyWaysOf(input)?.spotStorageEur
    if (eur != null) ways.push({ id: 'spot-storage', supplier: null, costPerYearEur: eur })
  }
  const measured = b.basis === 'measured'
  const levels = shownLevelsOf(b)
  const shownEurOf = ({ id, costPerYearEur }: (typeof ways)[number]): number => {
    if (measured) return round(costPerYearEur)
    const eur =
      costPerYearEur +
      (b.costs.peakFeeIncluded ? b.costs.peakFeeEur : 0) -
      (hasStorage(id) ? (s.storage?.peakEur ?? 0) : 0)
    return levels.find((level) => Math.abs(level - eur) <= LEVEL_TOLERANCE_EUR) ?? round(eur)
  }
  const bars = ways
    .map((way): ReportTariffBar => ({
      id: way.id,
      supplier: way.supplier,
      fixedSide: way.fixedSide ?? null,
      shownEur: shownEurOf(way),
      upperBound: hasStorage(way.id) && purchase?.upperBound === true,
    }))
    .sort((x, y) => x.shownEur - y.shownEur)
  return {
    basis: b.basis,
    bars,
    spotName: s.tariffName ?? null,
    existingStorage,
    withPlannedPv: s.plannedPv !== undefined,
    peakFeeOmitted: b.costs.peakFeeOmitted,
    spot: spotComparisonOf(input, b, bars),
    advice: adviceOf(b, bars),
  }
}

function spotComparisonOf(
  input: PdfReportInput,
  b: CustomerBrief,
  bars: ReportTariffBar[],
): ReportSpotComparison | null {
  const barEur = (id: ExecutiveSummaryWayId) => bars.find((bar) => bar.id === id)?.shownEur
  const spotEur = barEur('spot')
  const referenceEur = barEur(b.ownContract ? 'comparison' : 'today')
  const monthly = input.analysis.tariffOptimization?.monthlyComparison
  const spot = monthly?.spotWithoutControlEur
  const reference = b.ownContract ? monthly?.comparisonTariffEur : monthly?.currentTariffEur
  if (spotEur === undefined || referenceEur === undefined || !spot || !reference) return null

  const { readings, timezoneMeta } = input.loadProfile
  const order = [...new Set(readings.map((r) => localMonthIndex(Date.parse(r.ts), timezoneMeta)))]
  const months = order.flatMap((i) => {
    const [x, y] = [spot[i], reference[i]]
    return x == null || y == null ? [] : [{ month: i + 1, eur: x - y }]
  })
  if (months.length < 2) return null
  // Bei hochgerechneten Balken gehört der Unterschied zu den gemessenen Monaten, nicht zum Jahr.
  const differenceEur =
    b.basis === 'projected' || b.basis === 'linear'
      ? round(months.reduce((total, m) => total + m.eur, 0))
      : spotEur - referenceEur
  const shown = roundedTo(
    months.map((m) => m.eur),
    differenceEur,
  )
  return { differenceEur, months: months.map((m, i) => ({ month: m.month, eur: shown[i]! })) }
}

function adviceOf(b: CustomerBrief, bars: ReportTariffBar[]): ReportTariffAdvice | null {
  const { tariff } = b
  if (tariff?.existingStorage && tariff.supplier === null) {
    return { kind: 'existing-storage', eur: tariff.eur }
  }
  if (b.fixedStorage) return { kind: 'fixed-with-storage' }
  if (b.needsSpotTariff) return { kind: 'spot-with-storage' }
  if (tariff) {
    return tariff.supplier === null
      ? { kind: 'spot' }
      : { kind: 'supplier', supplier: tariff.supplier }
  }
  if (!bars.some((bar) => bar.id === 'today')) return null
  if (b.ownContract) return { kind: 'own-contract' }
  const cheapest = bars.find((bar) => !hasStorage(bar.id))
  return cheapest?.id === 'today' ? { kind: 'stay' } : null
}
