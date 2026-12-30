import { effectiveBillingModel, type Country } from 'shared'

import { costsIncludePlannedPv } from '@/lib/report-copy'
import { buildCustomerBrief, remainingOf, resultPaybackOf } from './customer-brief'
import type { BriefMeasure, BriefPaybackChart, BriefSteps, CustomerBrief } from './customer-brief'
import { reportAssumptionsOf, type ReportAssumptions } from './customer-report-assumptions'
import {
  measuredUseOf,
  reportConsumptionOf,
  type ReportConsumption,
} from './customer-report-consumption'
import { reportOutlookOf, type ReportOutlook } from './customer-report-outlook'
import {
  reportPvOf,
  reportStorageOf,
  type ReportPv,
  type ReportStorage,
} from './customer-report-plants'
import { reportTariffOf, type ReportTariff } from './customer-report-tariff'
import { buildExecutiveSummary, type ExecutiveSummary } from './executive-summary'
import { monthlyPeaksOf } from './monthly-peaks'
import { peakLoadProfileOf, peaksAreMeasured } from './peak-load'
import type { CostPartKey } from './report-costs'
import { recommendedEntryOf } from './summary'
import type { PdfReportInput } from './types'

/**
 * „Bericht für den Kunden" als Daten, höchstens zehn Seiten. Jede Zahl stammt aus der Kurzfassung
 * (`buildCustomerBrief`) und ihrem Kostenmodell oder steht unverändert im Ergebnis; Eingang ist die
 * Anzeigebasis (NACH `reportInputForDisplay`). Neu gebildet werden nur Verhältnisse gezeigter Zahlen
 * (Cent je kWh, Anteile) und „Das bleibt nach H Jahren".
 */

/** Alle Kapitel in der Reihenfolge des Berichts; welche davon entstehen, sagt `customerReportPages`. */
const CHAPTER_ORDER = [
  'summary',
  'costs',
  'pv',
  'storage',
  'tariff',
  'calculation',
  'outlook',
  'assumptions',
] as const
export type CustomerReportChapterId = (typeof CHAPTER_ORDER)[number]
export type CustomerReportPageId = 'cover' | CustomerReportChapterId | 'closing'

/** Der Satz über „Das Wichtigste auf einer Seite". Beträge in gezeigten Euro. */
export type ReportHeadline =
  /** Ende unter Start; `contractEur`: so viel davon bringt der neue Vertragspreis. */
  | {
      kind: 'falls'
      startEur: number
      endEur: number
      upperBound: boolean
      contractEur: number | null
    }
  /** Der neue Vertragspreis ist teurer als alle Massnahmen zusammen einsparen. */
  | {
      kind: 'rises'
      startEur: number
      endEur: number
      upperBound: boolean
      withoutMeasuresEur: number
      measuredDays: number | null
    }
  | { kind: 'measured'; days: number; savedEur: number }
  | { kind: 'unknown-tariff' }
  | { kind: 'none'; reason: 'cheap' | 'not-compared' | 'unknown-tariff' }
  /** Keine Kosten zum Vergleichen: nur, was die Anschaffungen sparen. */
  | { kind: 'saving'; eur: number; upperBound: boolean }

/** „Was Sie zahlen und was Sie bekommen", vor Förderung und Steuer: je Anlage, bei zwei dazu die Summe. */
export type ReportKeyFigures = {
  plants: ('pv' | 'storage')[]
  investment: number[]
  saving: number[]
  upperBound: boolean[]
  payback: BriefSteps['grossPayback']
  /** Ersparnis × Zeitraum − Investition je Anlage, gezeigte Euro. */
  remaining: number[]
}

export type ReportCostLever = 'pv' | 'tariff' | 'storage'

/** Woraus die heutigen Kosten bestehen und was sie senkt. */
export type ReportToday = {
  /** `null` = pro Jahr, sonst über so viele gemessene Tage. */
  measuredDays: number | null
  totalEur: number
  /** Einspeiseerlös (≤ 0). */
  feedInEur: number
  parts: { key: CostPartKey; eur: number; sharePercent: number; levers: ReportCostLever[] }[]
  /** `null` ohne Verbrauch zum selben Zeitraum (Hochrechnung aus dem Jahreslauf). */
  perKwh: { cent: number; kwh: number; gridOnly: boolean } | null
  peakFeeOmitted: boolean
  supplier: { surcharge: boolean; baseFee: boolean }
}

/** Die Kacheln über dem Diagramm der Stromspitzen. */
export type ReportPeakTiles = {
  highest: { kw: number; utcMs: number; timeZone: string }
  /** Nur bei monatlicher Abrechnung. */
  monthlyMeanKw: number | null
  /** Nur, wenn der Speicher eine Anschaffung ist und Spitzen senkt. */
  withStorage: { kw: number; savingEur: number } | null
}

export type CustomerReport = {
  brief: CustomerBrief
  /** Die Anschaffungen des Berichts; eine PV-Anlage ohne Preis zählt mit. */
  subject: 'both' | 'pv' | 'storage' | 'tariff'
  country: Country | undefined
  cover: {
    company: string | null
    name: string | null
    addressLines: string[]
    period: string | null
    printedAt: string
  }
  headline: ReportHeadline
  keyFigures: ReportKeyFigures | null
  today: ReportToday | null
  peakTiles: ReportPeakTiles | null
  /** Wie die Spitzen zur geplanten PV-Anlage stehen; `null` ohne geplante PV. */
  peaksWithPv: 'not-credited' | 'after-pv' | null
  /** Rückfluss auf der Basis des Endergebnisses, auch bei einer Anlage. */
  resultPayback: BriefPaybackChart | null
  pv: ReportPv | null
  storage: ReportStorage | null
  tariff: ReportTariff | null
  /** „Ihr Stromverbrauch" auf Seite 2, wenn es weder Kosten noch Spitzen zu zeigen gibt. */
  consumption: ReportConsumption | null
  outlook: ReportOutlook | null
  assumptions: ReportAssumptions
  pages: CustomerReportPageId[]
}

const DAYS_PER_YEAR = 365
const round = (eur: number) => Math.round(eur) + 0
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

const measuresOf = (b: CustomerBrief) =>
  [b.measure, b.second].filter((m): m is BriefMeasure => m !== null)
const purchaseOf = (b: CustomerBrief, kind: BriefMeasure['kind']) =>
  measuresOf(b).find((m) => m.kind === kind) ?? null

function headlineOf(b: CustomerBrief): ReportHeadline {
  if (b.hero.kind === 'none') return { kind: 'none', reason: b.hero.reason }
  const { waterfall: w, bars } = b.costs
  if (w) {
    const contract = w.stages.find((stage) => stage.id === 'contract')?.shownEur ?? 0
    const base = { startEur: w.startShownEur, endEur: w.endShownEur, upperBound: w.upperBound }
    return w.endShownEur < w.startShownEur
      ? { kind: 'falls', ...base, contractEur: contract > 0 ? contract : null }
      : {
          kind: 'rises',
          ...base,
          withoutMeasuresEur: w.startShownEur - contract,
          measuredDays: null,
        }
  }
  if (bars) {
    const today = bars.bars.find((bar) => bar.id === 'today')!.shownEur
    const cheapest = Math.min(
      ...bars.bars.filter((bar) => bar.id !== 'today').map((bar) => bar.shownEur),
    )
    if (cheapest < today) {
      return { kind: 'measured', days: bars.measuredDays, savedEur: today - cheapest }
    }
    const contract = bars.bars.find((bar) => bar.id === 'comparison')
    if (b.ownContract && contract) {
      return {
        kind: 'rises',
        startEur: today,
        endEur: cheapest,
        upperBound: false,
        withoutMeasuresEur: contract.shownEur,
        measuredDays: bars.measuredDays,
      }
    }
  }
  if (b.proposals.some((p) => p.kind === 'invoice')) return { kind: 'unknown-tariff' }
  const measures = measuresOf(b)
  return {
    kind: 'saving',
    eur:
      measures.length > 0
        ? sum(measures.map((m) => m.shownSavingEur))
        : b.hero.kind === 'pv-open'
          ? b.hero.savingEur
          : (b.tariff?.eur ?? 0),
    upperBound: measures.some((m) => m.upperBound),
  }
}

function keyFiguresOf(b: CustomerBrief): ReportKeyFigures | null {
  const st = b.steps
  if (!st) return null
  return {
    plants: st.plants,
    investment: st.investment,
    saving: st.saving,
    upperBound: st.upperBound,
    payback: st.grossPayback,
    remaining: measuresOf(b).map(remainingOf),
  }
}

/** Anteile mit einer Nachkommastelle; der Rundungsrest gehört zum grössten Teil. */
function sharesOf(shownEur: number[]): number[] {
  const total = sum(shownEur)
  const tenths = shownEur.map((eur) => Math.round((eur / total) * 1000))
  const largest = shownEur.indexOf(Math.max(...shownEur))
  tenths[largest]! += 1000 - sum(tenths)
  return tenths.map((t) => t / 10)
}

/** Verbrauch zum Zeitraum der gezeigten Kosten; `null` bei ergänzten Monaten. */
function consumptionKwhOf(input: PdfReportInput, b: CustomerBrief): number | null {
  if (b.basis === 'projected') return null
  const { kwh, kind } = measuredUseOf(input)
  if (kind === 'after-pv') return null
  return b.basis === 'linear' ? (kwh * DAYS_PER_YEAR) / b.measuredDays : kwh
}

function todayOf(input: PdfReportInput, b: CustomerBrief, s: ExecutiveSummary): ReportToday | null {
  const c = b.costs.composition
  if (!c) return null
  const { analysis } = input
  const shown = c.parts.map((part) => part.shownEur)
  const shares = sharesOf(shown)
  const kwh = consumptionKwhOf(input, b)
  // Auch der Speicher, den der Bericht neben einer PV-Anlage ohne Preis vorschlägt.
  const storage =
    purchaseOf(b, 'storage') !== null || b.storageAside?.kind === 'offer' ? s.storage : null
  const pv = b.case === 'pv' || b.case === 'both'
  const { waterfall } = b.costs
  const tariff =
    b.fixedStorage?.purchase !== true &&
    (waterfall ? waterfall.stages.some((stage) => stage.id === 'tariff') : b.tariff !== null)
  const leversOf = (key: CostPartKey): ReportCostLever[] =>
    key === 'peaks'
      ? storage && storage.peakEur > 0
        ? ['storage']
        : []
      : [
          ...(pv ? (['pv'] as const) : []),
          ...(key === 'energy' && tariff ? (['tariff'] as const) : []),
          ...(key === 'energy' && storage && storage.loadShiftEur > 0
            ? (['storage'] as const)
            : []),
        ]
  return {
    measuredDays: c.measuredDays,
    totalEur: c.totalShownEur,
    feedInEur: c.feedInShownEur,
    parts: c.parts.map((part, i) => ({
      key: part.key,
      eur: part.shownEur,
      sharePercent: shares[i]!,
      levers: leversOf(part.key),
    })),
    perKwh:
      kwh !== null && kwh > 0
        ? {
            cent: (sum(shown) / kwh) * 100,
            kwh,
            gridOnly: input.hasPv === true && !analysis.costsIncludePlannedPv,
          }
        : null,
    peakFeeOmitted: b.costs.peakFeeOmitted,
    supplier: {
      surcharge: Boolean(analysis.assumptions.supplierSurchargeCtPerKwh),
      baseFee:
        (analysis.tariffOptimization?.monthlyComparison?.fixedCosts.supplierFeeEurPerMonth ?? 0) >
        0,
    },
  }
}

function peakTilesOf(
  input: PdfReportInput,
  b: CustomerBrief,
  s: ExecutiveSummary,
): ReportPeakTiles | null {
  if (!b.peaks) return null
  const { analysis } = input
  const profile = peakLoadProfileOf(input)
  const highest = monthlyPeaksOf(profile)
    .map((m) => m.peak)
    .reduce((max, peak) => (peak.kw > max.kw ? peak : max))
  if (highest.ts === null) return null
  const billingModel = effectiveBillingModel(analysis.assumptions.billingModel)
  const { coveredMonths } = analysis.dataQuality
  // Die Summe der Monatsspitzen ist keine Leistung — gezeigt wird ihr Mittel, wie im vollen Report.
  const perMonth = (billedKw: number) =>
    billingModel === 'monthly_max_sum' && coveredMonths > 0 ? billedKw / coveredMonths : billedKw
  const purchase = purchaseOf(b, 'storage')
  const entry = purchase?.parts.peaks ? recommendedEntryOf(analysis) : null
  return {
    highest: {
      kw: highest.kw,
      utcMs: Date.parse(highest.ts),
      timeZone: profile.timezoneMeta,
    },
    monthlyMeanKw: b.peaks.fee === 'month' ? perMonth(analysis.current.billedKw) : null,
    withStorage: entry
      ? {
          kw: perMonth(entry.newBilledKw),
          savingEur: round(s.storage!.peakEur),
        }
      : null,
  }
}

const subjectOf = (b: CustomerBrief): CustomerReport['subject'] =>
  b.case === 'none' ? 'tariff' : b.offered ? 'both' : b.case

/** Die Seiten des Berichts, vor dem Rendern fest: jedes Kapitel ist genau eine Seite. */
function pagesOf(
  b: CustomerBrief,
  chapters: Pick<CustomerReport, 'pv' | 'storage' | 'tariff' | 'outlook'>,
): CustomerReportPageId[] {
  const purchase = b.case === 'both' || b.case === 'pv' || b.case === 'storage'
  const st = b.steps
  const included: Record<CustomerReportChapterId, boolean> = {
    summary: true,
    costs: purchase && (b.costs.composition !== null || b.peaks !== null),
    pv: chapters.pv !== null,
    storage: chapters.storage !== null,
    tariff: chapters.tariff !== null,
    calculation:
      st !== null &&
      (st.plants.length > 1 || st.tax !== null || st.subsidy.payback !== null || st.note !== null),
    outlook: chapters.outlook !== null,
    assumptions: true,
  }
  return ['cover', ...CHAPTER_ORDER.filter((id) => included[id]), 'closing']
}

/** Seitenzahl eines Kapitels; `null`, wenn es in diesem Bericht nicht vorkommt. */
export function customerReportPageNumber(
  report: Pick<CustomerReport, 'pages'>,
  id: CustomerReportPageId,
): number | null {
  const index = report.pages.indexOf(id)
  return index < 0 ? null : index + 1
}

export function buildCustomerReport(input: PdfReportInput): CustomerReport {
  const brief = buildCustomerBrief(input)
  const summary = buildExecutiveSummary(input)
  const chapters = {
    pv: reportPvOf(input, brief, purchaseOf(brief, 'pv'), consumptionKwhOf(input, brief)),
    storage: reportStorageOf(
      input,
      brief,
      summary,
      purchaseOf(brief, 'storage') ?? brief.offered,
    ),
    tariff: reportTariffOf(input, brief, summary, purchaseOf(brief, 'storage')),
    outlook: reportOutlookOf(input, brief, measuresOf(brief)),
  }
  const { customer, analysis } = input
  const peaksWithPv = !costsIncludePlannedPv(input)
    ? null
    : peaksAreMeasured(analysis)
      ? 'not-credited'
      : 'after-pv'
  return {
    brief,
    subject: subjectOf(brief),
    country: input.country,
    cover: {
      company: customer?.company || null,
      name: customer?.name || null,
      addressLines: (customer?.address ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== ''),
      period: input.period,
      printedAt: input.printedAt,
    },
    headline: headlineOf(brief),
    keyFigures: keyFiguresOf(brief),
    today: todayOf(input, brief, summary),
    peakTiles: peakTilesOf(input, brief, summary),
    peaksWithPv,
    resultPayback: brief.steps ? resultPaybackOf(measuresOf(brief), brief.steps) : null,
    ...chapters,
    consumption: reportConsumptionOf(input, brief),
    assumptions: reportAssumptionsOf(input, {
      brief,
      ...chapters,
      hasOutlook: chapters.outlook !== null,
      peaksAfterPv: peaksWithPv === 'after-pv',
    }),
    pages: pagesOf(brief, chapters),
  }
}
