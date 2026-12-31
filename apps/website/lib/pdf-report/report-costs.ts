import { buildExecutiveSummary, type ExecutiveSummary } from './executive-summary'
import { peaksAreMeasured } from './peak-load'
import type { PdfReportInput } from './types'

/**
 * Das gemeinsame Kostenmodell der Berichte: Stromkosten heute, die Stufen dazwischen, künftig, und
 * woraus die heutigen Kosten bestehen. Es setzt nur zusammen, was Ergebnis und Vorderseite schon
 * tragen; Eingang ist die Anzeigebasis (NACH `reportInputForDisplay`).
 */
export type CostStageId = 'contract' | 'pv' | 'tariff' | 'storage'

export type CostStage = {
  id: CostStageId
  /** Senkung pro Jahr (positiv = billiger), ungerundet. */
  eur: number
  /** Die gezeigte Senkung in ganzen Euro. */
  shownEur: number
  /** Höchstwert („bis zu"). */
  upperBound: boolean
}

export type CostWaterfall = {
  startEur: number
  startShownEur: number
  stages: CostStage[]
  endEur: number
  /** Gezeigter Start minus gezeigte Stufen. */
  endShownEur: number
  upperBound: boolean
}

export type CostBarId = 'today' | 'with-pv' | 'comparison' | 'spot' | 'storage' | 'existing-storage'

/** Basis `measured`: Kosten je Weg über die gemessenen Tage, ohne Spitzengebühr. */
export type CostBars = {
  measuredDays: number
  bars: {
    id: CostBarId
    shownEur: number
    supplier: string | null
    recommended: boolean
    /** Nur `storage`: der Tarif, in dem der Speicher rechnet (Börsenpreis oder Festpreis). */
    storageWay?: 'spot-storage' | 'fixed-storage'
  }[]
}

export type CostPartKey = 'energy' | 'grid' | 'peaks' | 'levies'

export type CostComposition = {
  /** `null` = pro Jahr, sonst über so viele gemessene Tage. */
  measuredDays: number | null
  totalEur: number
  totalShownEur: number
  parts: { key: CostPartKey; eur: number; shownEur: number }[]
  /** Einspeiseerlös (≤ 0) — eigene Zeile, nie in einem Teil versteckt. */
  feedInEur: number
  feedInShownEur: number
}

export type ReportCosts = {
  /** Gebühr für Stromspitzen pro Jahr (Leistungspreis samt Abgaben). */
  peakFeeEur: number
  peakFeeIncluded: boolean
  /** Es gibt eine Spitzengebühr, sie steht aber nicht in den gezeigten Kosten. */
  peakFeeOmitted: boolean
  waterfall: CostWaterfall | null
  bars: CostBars | null
  composition: CostComposition | null
}

const DAYS_PER_YEAR = 365

/** So weit dürfen ungerundete Summe und Einzelwert auseinander liegen (Vorderseite rundet auf Euro). */
export const COST_TOLERANCE_EUR = 1.5

const round = (eur: number) => Math.round(eur) + 0

const annualCostsOf = (input: PdfReportInput, s: ExecutiveSummary) =>
  s.header.basis === 'projected'
    ? input.analysis.annualScenario?.annualCosts
    : input.analysis.annualCosts

function peakFeeOf(input: PdfReportInput, s: ExecutiveSummary): number {
  const costs = annualCostsOf(input, s)
  if (costs) return costs.demand.gridCostPerYear + costs.demand.leviesCostPerYear
  const { current } = input.analysis
  return current.leistungspreisCostPerYear + (current.eagGrundpreisCostPerYear ?? 0)
}

const wayEur = (s: ExecutiveSummary, id: string): number | null =>
  s.ways.find((way) => way.id === id)?.costPerYearEur ?? null

/**
 * Was der Tarif allein spart: bis zum günstigsten Weg OHNE Speicher. Die Stufe „ohne Anschaffung"
 * rechnet bis zum Tarif des Speichers; läuft er auf einem anderen, steht der Unterschied in seiner
 * Ersparnis. Die einfachere Fassung hat keine Stufen, dort gilt ihr Tarifwechsel.
 */
export function tariffSavingOf(s: ExecutiveSummary): number {
  if (s.simple) return s.simple.switchSavingEur ?? 0
  const stage = s.stages.find((st) => st.id === 'ohne-anschaffung')?.savingPerYearEur
  if (stage === undefined) return 0
  const st = s.storage
  return st ? stage - (st.savingPerYearEur - st.loadShiftEur - st.peakEur) : stage
}

/** `storageIsPurchase`: der Speicher ist in diesem Bericht eine Anschaffung, nicht nur ein Hinweis. */
export function buildReportCosts(
  input: PdfReportInput,
  s: ExecutiveSummary = buildExecutiveSummary(input),
  storageIsPurchase: boolean = s.storage !== null,
): ReportCosts {
  const peakFeeEur = peakFeeOf(input, s)
  // Mit geplanter PV stammen die Spitzen sonst aus dem Lastgang NACH ihr — die Gebühr wäre nicht die heutige.
  const peaksAreToday = !s.plannedPv || peaksAreMeasured(input.analysis)
  const measured = s.header.basis === 'measured'
  const peakFeeIncluded =
    peakFeeEur > 0 && peaksAreToday && !measured && s.todayCostPerYearEur !== null
  const fee = peakFeeIncluded ? peakFeeEur : 0
  const known = s.todayCostPerYearEur !== null
  const waterfall = known && !measured ? waterfallOf(s, fee, storageIsPurchase) : null
  const bars = known && measured ? barsOf(s, storageIsPurchase) : null
  return {
    peakFeeEur,
    peakFeeIncluded,
    peakFeeOmitted: s.hasLeistungspreis && !peakFeeIncluded,
    waterfall,
    bars,
    composition: known
      ? compositionOf(input, s, fee, waterfall?.startShownEur ?? bars?.bars[0]!.shownEur ?? null)
      : null,
  }
}

/** „Heute" ohne Spitzengebühr: gemessene Kosten, bei geplanter PV die ohne sie. */
const todayEurOf = (s: ExecutiveSummary): number | null =>
  s.plannedPv ? s.plannedPv.todayWithoutPvEur : s.todayCostPerYearEur

function waterfallOf(
  s: ExecutiveSummary,
  fee: number,
  storageIsPurchase: boolean,
): CostWaterfall | null {
  const today = todayEurOf(s)
  // Geplante PV ohne Jahreswert: zwischen „heute" und den Wegen fehlte eine Stufe.
  if (today === null || (s.plannedPv && !s.plannedPvFirst)) return null
  const pvEur = s.plannedPvFirst?.valueEur ?? 0
  const stages: CostStage[] = []
  const push = (id: CostStageId, eur: number, upperBound = false) =>
    stages.push({ id, eur, shownEur: round(eur), upperBound })

  const contract = s.ownContract ? wayEur(s, 'comparison') : null
  if (contract !== null && Math.abs(today - pvEur - contract) >= 1) {
    push('contract', today - pvEur - contract)
  }
  if (s.plannedPvFirst) push('pv', pvEur)
  const tariff = tariffSavingOf(s)
  if (round(tariff) > 0) push('tariff', tariff)
  if (storageIsPurchase && s.storage) {
    push('storage', s.storage.savingPerYearEur, s.storage.upperBound)
  }
  if (stages.length === 0) return null

  const startEur = today + fee
  const startShownEur = round(startEur)
  return {
    startEur,
    startShownEur,
    stages,
    endEur: stages.reduce((rest, stage) => rest - stage.eur, startEur),
    endShownEur: stages.reduce((rest, stage) => rest - stage.shownEur, startShownEur),
    upperBound: stages.some((stage) => stage.upperBound),
  }
}

function barsOf(s: ExecutiveSummary, storageIsPurchase: boolean): CostBars | null {
  const today = todayEurOf(s)
  if (today === null) return null
  const bar = (
    id: CostBarId,
    eur: number,
    recommended = false,
    supplier: string | null = null,
  ): CostBars['bars'][number] => ({ id, shownEur: round(eur), supplier, recommended })
  const bars = [bar('today', today)]
  if (s.plannedPv) bars.push(bar('with-pv', s.todayCostPerYearEur!))
  if (s.variant === 'bestandsspeicher') {
    const best = s.ways.find((way) => way.isRecommended)
    if (best) bars.push(bar('existing-storage', best.costPerYearEur, true))
  } else {
    for (const way of s.ways) {
      const eur = way.costPerYearEur
      if (way.id === 'comparison') bars.push(bar('comparison', eur, way.isRecommended, way.supplier))
      if (way.id === 'spot') bars.push(bar('spot', eur, way.isRecommended))
      if ((way.id === 'spot-storage' || way.id === 'fixed-storage') && storageIsPurchase) {
        bars.push({
          ...bar('storage', eur, way.isRecommended, way.supplier),
          storageWay: way.id,
        })
      }
    }
  }
  return bars.length > 1 ? { measuredDays: s.header.measuredDays, bars } : null
}

function compositionOf(
  input: PdfReportInput,
  s: ExecutiveSummary,
  fee: number,
  /** „Heute" aus Wasserfall oder Balken: derselbe Betrag steht auch im Ring. */
  todayShownEur: number | null,
): CostComposition | null {
  const own = annualCostsOf(input, s)?.ways.own
  if (!own) return null
  const measuredDays = s.header.basis === 'measured' ? s.header.measuredDays : null
  const pv = s.plannedPv ? input.analysis.plannedPvValue?.annualValueComponents : undefined
  // Mit geplanter PV enthalten die Kosten sie schon; ohne ihre Teile gäbe es kein „heute".
  if (s.plannedPv && !pv) return null
  const perPeriod = (eur: number) =>
    measuredDays === null ? eur : eur / (DAYS_PER_YEAR / measuredDays)
  const values: { key: CostPartKey; eur: number }[] = [
    { key: 'energy', eur: perPeriod(own.energyCostPerYear + (pv?.energyPartPerYear ?? 0)) },
    { key: 'grid', eur: perPeriod(own.gridCostPerYear + (pv?.gridPartPerYear ?? 0)) },
    { key: 'peaks', eur: fee },
    { key: 'levies', eur: perPeriod(own.leviesCostPerYear + (pv?.leviesPartPerYear ?? 0)) },
  ]
  const feedInEur = perPeriod(own.feedInCostPerYear + (pv?.feedInPartPerYear ?? 0))
  const totalEur = values.reduce((sum, part) => sum + part.eur, feedInEur)
  const totalShownEur =
    todayShownEur !== null && Math.abs(todayShownEur - totalEur) <= COST_TOLERANCE_EUR
      ? todayShownEur
      : round(totalEur)
  const feedInShownEur = round(feedInEur)
  const parts = values
    .filter((part) => round(part.eur) !== 0)
    .map((part) => ({ ...part, shownEur: round(part.eur) }))
  if (parts.length === 0) return null
  // Der Rundungsrest gehört zum grössten Teil: die gezeigten Zahlen ergeben den gezeigten Betrag.
  const largest = parts.reduce((max, part) => (part.eur > max.eur ? part : max))
  largest.shownEur +=
    totalShownEur - feedInShownEur - parts.reduce((sum, part) => sum + part.shownEur, 0)
  return { measuredDays, totalEur, totalShownEur, parts, feedInEur, feedInShownEur }
}
