import {
  annualScenarioInvolvesPv,
  displayedPriceBasis,
  effectiveBillingModel,
  type BatteryRoiEntry,
  type BillingModel,
  type Country,
  type FixedTariffSide,
} from 'shared'

import { buildYearSeries } from '@/components/report/cost-chart'
import { localMonthIndex } from '@/lib/local-time'
import {
  hasDemandChargeComponent,
  displayedInvestmentOf,
  dynamicTariffHintKind,
  dynamicTariffHintText,
  hasEnteredSubsidy,
  perYearText,
  storageJudgementText,
  storagePaysOff,
  dynamicTariffOf,
} from '@/lib/report-copy'
import { contractChangeWithoutPvOf, isOwnContract } from '@/lib/own-contract'
import { ratesAsOfDateText } from '@/lib/rates-as-of-copy'
import { isPlainDynamic, tariffSideName, type StoragePath, type TariffSide } from '@/lib/storage-economics'
import { annualScenarioSavingsOf } from './annual-scenario'
import { dailyPeaksOf, type DailyPeak } from './daily-peaks'
import { detailChartPlan } from './detail'
import { amortizationYearsOf, headlineStorageOf } from './headline-storage'
import { peakLoadProfileOf } from './peak-load'
import { peakShavingChartData, type PeakShavingCapSegment } from './peak-shaving-chart'
import { plannedPvFirstOf, type PlannedPvYear } from './planned-pv'
import { SHOW_ANNUAL_SCENARIO_CHAPTER } from './report-flags'
import { seasonalSwitchReviewOf } from './seasonal-switch'
import { tierChangesWithStorage } from './tier-change'
import {
  ownTariffCostTodayOf,
  recommendedEntryOf,
  summaryWaysOf,
  unknownTariffWaysOf,
} from './summary'
import type { PdfReportInput } from './types'

/**
 * Die Zahlen der Vorderseite, von Kurzfassung und Bericht — nichts neu gerechnet, jede kommt aus einer
 * bestehenden Funktion. Jeder Report hat eine; die volle Fassung braucht eine Jahresbasis, sonst
 * steht eine einfachere (`measured`: Beträge über den gemessenen Zeitraum, nichts hochgerechnet).
 */
export type ExecutiveSummaryBasis = 'projected' | 'annual' | 'linear' | 'measured'

/**
 * `tarif-unbekannt`: Liefertarif unbekannt, ein ganzes gemessenes Jahr, Speicher rechnet sich — die
 * Ersparnis ist allein die des Speichers gegenüber aWATTar ohne Speicher; ein Tarifwechsel ist nicht
 * bewertbar. Teiljahr oder ohne Speicherempfehlung gibt es bei unbekanntem Tarif keine Vorderseite.
 */
export type ExecutiveSummaryVariant =
  | 'tarif-und-speicher'
  | 'nur-tarif'
  | 'speicher-lohnt-nicht'
  | 'tarif-unbekannt'
  /** Ohne Konditionen des dynamischen Tarifs: kein Tarifwechsel, der Speicher rechnet sich im eigenen Tarif. */
  | 'nur-speicher'
  | SimpleVariant

/**
 * Die einfacheren Fassungen (`simpleSummaryOf`), je eine für jeden Grund, aus dem die volle entfällt:
 * kein Jahr (`messzeitraum`), Jahreslauf mit anderem Gerät (`messzeitraum-anderes-geraet`),
 * unbekannter Tarif im Teiljahr, Bestandsspeicher, weder Börsenseite noch Speicher, unbekannter
 * Tarif ohne lohnenden Speicher.
 */
export type SimpleVariant =
  | 'messzeitraum'
  | 'messzeitraum-anderes-geraet'
  | 'tarif-unbekannt-messzeitraum'
  | 'bestandsspeicher'
  | 'nur-kosten'
  | 'tarif-unbekannt-ohne-speicher'

type SimpleReason =
  | 'keine-jahresbasis'
  | 'bestandsspeicher'
  | 'anderes-geraet'
  | 'nur-kosten'
  | 'tarif-unbekannt-ohne-speicher'

export type ExecutiveSummaryWayId = 
  | 'today'
  | 'comparison'
  | 'spot'
  | 'spot-storage'
  /** Der empfohlene Speicher im Festpreis — nur, wenn er dort günstiger ist als am Börsentarif. */
  | 'fixed-storage'

export type ExecutiveSummaryWay = {
  id: ExecutiveSummaryWayId
  /** Name des Lieferanten, nur beim selbst gefundenen Vergleichstarif. */
  supplier: string | null
  /** Welcher Festpreis — nur bei `fixed-storage`. */
  fixedSide?: FixedTariffSide
  /** Stromkosten pro Jahr (bei Basis `measured`: über den gemessenen Zeitraum), ohne Leistungspreis. */
  costPerYearEur: number
  isToday: boolean
  isRecommended: boolean
}

export type ExecutiveSummaryStage = {
  id: 'ohne-anschaffung' | 'mit-speicher'
  savingPerYearEur: number
}

export type ExecutiveSummaryStorage = {
  name: string
  /** Der Speicher wechselt die Netzentgelt-Stufe (`tierChangesWithStorage`) — nur Beschriftung. */
  tierChange: boolean
  usableKwh: number
  investment: ReturnType<typeof displayedInvestmentOf>
  hasSubsidy: boolean
  /** Investition nach Förderung, ungerundet — Grundlage jeder Rückzahlzeit dieser Seite. */
  netInvestmentEur: number
  includes: { installation: boolean; foundation: boolean; extraInverter: boolean }
  /** Gegen den günstigsten Weg ohne Speicher (`headline-storage.ts`). */
  savingPerYearEur: number
  /** Anteile auf dem Tarif des Speichers; ihre Summe weicht um den Tarifunterschied von der Ersparnis ab. */
  loadShiftEur: number
  peakEur: number
  /** Ersparnis ohne den Spitzen-Anteil, ebenfalls gegen den günstigsten Weg ohne Speicher. */
  savingWithoutPeaksEur: number
  /** Läuft der Speicher im Festpreis? */
  fixedSide: FixedTariffSide | null
  /** Der günstigste Tarif ohne Speicher — `null`, wo es der Börsentarif des Speichers selbst ist. */
  bestWithoutStorage: { side: TariffSide; name: string } | null
  amortizationYears: number
  /**
   * Rückzahlzeit allein aus dem günstigen Laden (ohne Spitzenersparnis) — nur gesetzt, wenn die
   * Spitzenersparnis enthalten ist und das Laden etwas bringt; dieselbe Rechnung wie `amortizationYears`.
   */
  paybackWithoutPeaksYears: number | null
  paybackWithoutPeaksBeyondHorizon: boolean
  /** Die Spitzenersparnis ist enthalten und eine Obergrenze. */
  upperBound: boolean
  netSavingOverHorizonEur: number
  horizonYears: number
  breakEven: { year: number; withoutStorageEur: number; withStorageEur: number }[]
}

export type ExecutiveSummary = {
  variant: ExecutiveSummaryVariant
  /**
   * Nur bei abgezogener geplanter PV: „heute" auf dieser Seite meint dann den heutigen Tarif MIT ihr.
   * `todayWithoutPvEur` sind die gemessenen Kosten ohne PV in der Basis der Seite (`null` = unbekannt).
   */
  plannedPv?: { todayWithoutPvEur: number | null }
  /** Die geplante PV als Hauptmaßnahme (`plannedPvFirstOf`): eigene Box, nie Teil einer Summe. */
  plannedPvFirst?: PlannedPvYear
  /**
   * Nur, wenn der Vergleichstarif der künftige Preis des eigenen Vertrags ist: dann zählt jede
   * Ersparnis gegenüber ihm. `changeEur` = heute minus neuer Preis, in der Basis der Seite
   * (`null` ohne bekannten heutigen Tarif) — eine Information, nie Teil der Ersparnis. Mit geplanter PV
   * die Änderung OHNE sie; `withPlannedPv`, wo nur die mit PV bekannt ist.
   */
  ownContract?: { changeEur: number | null; withPlannedPv?: true }
  /** Gewählter Tarifstand als `TT.MM.JJJJ` (`ratesAsOfDateText`): die Kosten „heute" sind dann gerechnet, nicht gezahlt. */
  ratesAsOfDate?: string
  /** Nur in Stufe 1 — steht unter den Wegen und ist keine Empfehlung (`seasonalSwitchReviewOf`). */
  switchReview?: string
  /** Anzeigebasis der Beträge; fehlt = netto. */
  priceBasis?: 'gross'
  /** Nur bei einer einfacheren Fassung; ihre Leser im Report-Körper behandeln sie wie „keine Vorderseite". */
  simple?: {
    /** Tarifwechsel gegenüber heute in der Basis der Seite; `null` ohne Tarifvergleich. */
    switchSavingEur: number | null
    /** Bezug der Speicher-Ersparnis wie im Körper („pro Jahr (auf ein Jahr hochgerechnet)"). */
    storagePerYear: string | null
    /** Warum kein Speichervorschlag dasteht — nur bei `nur-kosten`. */
    noStorageNote: string | null
  }
  header: {
    customerName: string | null
    period: string | null
    printedAt: string
    savingPerYearEur: number
    /** Vorerst immer `undefined`: „Ihr Tarif heute" enthält den Leistungspreis nicht. */
    savingPercent?: number
    basis: ExecutiveSummaryBasis
    measuredDays: number
    projectedDays: number
  }
  stages: ExecutiveSummaryStage[]
  ways: ExecutiveSummaryWay[]
  /** `null` bei unbekanntem Liefertarif. */
  todayCostPerYearEur: number | null
  hasLeistungspreis: boolean
  /** Wählt den Satz, welche Spitze die Gebühr bestimmt; fehlt = Monatsmodell (Satz wie bisher). */
  billingModel?: BillingModel
  /** Name des dynamischen Tarifs (`dynamicTariffOf`); fehlt = Fallback-Name. */
  tariffName?: string
  storage: ExecutiveSummaryStorage | null
  /** Bewertung des Katalog-Speichers, wenn er sich nicht rechnet. */
  storageVerdict: { name: string; savingPerYearEur: number; judgement: string } | null
  load: {
    dailyPeaks: DailyPeak[]
    capSegments: PeakShavingCapSegment[] | null
    /** Fehlt = Vorgabeland. */
    country?: Country
  }
  confidence: {
    measuredDays: number
    projectedDays: number
    isProjected: boolean
    hasUpperBound: boolean
    spotTariffRecommended: boolean
    /** Lokale Monate (0 = Jänner) mit Messwerten. */
    measuredMonths: number[]
  }
}

/** Jahreskosten je Weg, aus dem Jahresszenario oder aus einem ganzen gemessenen Jahr. */
export type YearlyWays = {
  basis: ExecutiveSummaryBasis
  measuredDays: number
  projectedDays: number
  /** `null` bei unbekanntem Liefertarif. */
  todayEur: number | null
  comparison: { eur: number; supplier: string | null } | null
  /** `null` ohne Börsenseite (Konditionen des dynamischen Tarifs fehlen). */
  spotEur: number | null
  spotStorageEur: number | null
}

/** Ab 365 Tagen gilt der Lastgang als Jahr — dieselbe Grenze wie `annualizationFactor` (Engine). */
const DAYS_PER_YEAR = 365

/** Untergrenze der linearen Hochrechnung: darunter fehlt zu viel vom Jahresgang. */
export const MIN_DAYS_LINEAR_ANNUAL = 335

export function yearlyWaysOf(input: PdfReportInput): YearlyWays | null {
  const analysis = input.analysis
  const measured = summaryWaysOf(analysis)
  const own = measured ? null : ownTariffCostTodayOf(analysis)
  if (own) return ownTariffYearlyOf(input, own)
  if (!measured) {
    // Liefertarif unbekannt: nur mit einem ganzen gemessenen Jahr, sonst fehlt die Jahresbasis.
    const unknown = unknownTariffWaysOf(analysis)
    if (!unknown || unknown.coveredDays < DAYS_PER_YEAR) return null
    return {
      basis: 'annual',
      measuredDays: unknown.coveredDays,
      projectedDays: 0,
      todayEur: null,
      comparison: unknown.baseline,
      spotEur: unknown.uncontrolledEur,
      spotStorageEur: unknown.controlledEur,
    }
  }
  const annual = SHOW_ANNUAL_SCENARIO_CHAPTER ? annualScenarioSavingsOf(analysis, input) : null
  if (annual) {
    const ways = annual.scenario.ways
    return {
      basis: 'projected',
      measuredDays: annual.scenario.measuredDays,
      projectedDays: annual.scenario.projectedDays,
      todayEur: annual.currentTariffEur,
      comparison:
        ways.comparisonTariffEur === null
          ? null
          : { eur: ways.comparisonTariffEur, supplier: ways.comparisonSupplier },
      spotEur: annual.spotWithoutControlEur,
      spotStorageEur: annual.controlledEur,
    }
  }
  if (measured.coveredDays >= DAYS_PER_YEAR) return measuredYearlyWays(measured, 'annual', 1)
  // Mit PV entfällt das Jahresszenario; fast ein ganzes Jahr trägt dann eine lineare Streckung.
  if (annualScenarioInvolvesPv(input) && measured.coveredDays >= MIN_DAYS_LINEAR_ANNUAL) {
    return measuredYearlyWays(measured, 'linear', DAYS_PER_YEAR / measured.coveredDays)
  }
  return null
}

/** Ohne Börsenseite: nur „Ihr Tarif heute", aus dem Jahreslauf oder dem gemessenen Zeitraum. */
function ownTariffYearlyOf(
  input: PdfReportInput,
  own: NonNullable<ReturnType<typeof ownTariffCostTodayOf>>,
): YearlyWays | null {
  const ownWays = (
    basis: ExecutiveSummaryBasis,
    todayEur: number,
    measuredDays: number,
    projectedDays = 0,
  ) => ({
    basis,
    measuredDays,
    projectedDays,
    todayEur,
    comparison: null,
    spotEur: null,
    spotStorageEur: null,
  })
  const annual = SHOW_ANNUAL_SCENARIO_CHAPTER
    ? annualScenarioSavingsOf(input.analysis, input)
    : null
  if (annual) {
    return ownWays(
      'projected',
      annual.currentTariffEur,
      annual.scenario.measuredDays,
      annual.scenario.projectedDays,
    )
  }
  if (own.coveredDays >= DAYS_PER_YEAR) return ownWays('annual', own.costTodayEur, own.coveredDays)
  if (annualScenarioInvolvesPv(input) && own.coveredDays >= MIN_DAYS_LINEAR_ANNUAL) {
    return ownWays('linear', (own.costTodayEur * DAYS_PER_YEAR) / own.coveredDays, own.coveredDays)
  }
  return null
}

/** Wogegen die Seite Ersparnis zählt: „Ihr Tarif heute", beim eigenen Vertrag dessen neuer Preis. */
const referenceEurOf = (
  analysis: PdfReportInput['analysis'],
  yearly: YearlyWays | null,
): number | null =>
  yearly && yearly.todayEur !== null && yearly.comparison && isOwnContract(analysis)
    ? yearly.comparison.eur
    : (yearly?.todayEur ?? null)

function ownContractOf(
  analysis: PdfReportInput['analysis'],
  yearly: YearlyWays | null,
): Pick<ExecutiveSummary, 'ownContract'> {
  if (!yearly?.comparison || !isOwnContract(analysis)) return {}
  if (yearly.todayEur === null) return { ownContract: { changeEur: null } }
  const withoutPv = contractChangeWithoutPvOf(analysis)
  return {
    ownContract: {
      changeEur: withoutPv ?? yearly.todayEur - yearly.comparison.eur,
      ...(analysis.costsIncludePlannedPv && withoutPv === null ? { withPlannedPv: true as const } : {}),
    },
  }
}

/** Die gemessenen Wege als Jahreskosten, mit `factor` auf ein Jahr gestreckt (1 bei einem ganzen Jahr). */
function measuredYearlyWays(
  measured: NonNullable<ReturnType<typeof summaryWaysOf>>,
  basis: ExecutiveSummaryBasis,
  factor: number,
): YearlyWays {
  const byId = (id: string) => measured.ways.find((way) => way.id === id)
  const comparison = byId('comparison_tariff')
  const controlled = byId('controlled')
  return {
    basis,
    measuredDays: measured.coveredDays,
    projectedDays: 0,
    todayEur: measured.costTodayEur * factor,
    comparison: comparison
      ? { eur: comparison.costEur * factor, supplier: measured.comparisonSupplier }
      : null,
    spotEur: byId('tariff_switch')!.costEur * factor,
    spotStorageEur: controlled ? controlled.costEur * factor : null,
  }
}

const euros = (value: number): number => Math.round(value)

function storageOf(
  input: PdfReportInput,
  entry: BatteryRoiEntry,
  headline: ReturnType<typeof headlineStorageOf>,
): ExecutiveSummaryStorage {
  const plan = detailChartPlan(input.analysis, input).cost
  const series =
    plan?.kind === 'cumulative'
      ? buildYearSeries(plan.entry, plan.currentLeistungspreisCostPerYear, plan.horizonYears)
      : []
  const b = entry.battery
  const horizonYears = input.analysis.assumptions.horizonYears
  const savingWithoutPeaksEur = headline.ladesteuerungEur + headline.tariffGapEur
  const paybackWithoutPeaksYears =
    headline.spitzenEur > 0 && savingWithoutPeaksEur > 0
      ? amortizationYearsOf(entry.netInvestment, savingWithoutPeaksEur)
      : null
  const path = headline.path
  return {
    name: b.name,
    tierChange: tierChangesWithStorage(input.analysis.current, entry),
    usableKwh: b.usableCapacityKwh,
    investment: displayedInvestmentOf(entry, input.analysis.assumptions.subsidyPrograms),
    hasSubsidy: hasEnteredSubsidy(entry),
    netInvestmentEur: entry.netInvestment,
    includes: {
      installation: (b.installationCost ?? 0) > 0,
      foundation: b.requiresFoundation === true && (b.foundationCost ?? 0) > 0,
      extraInverter: !b.inverterIncluded && (b.extraInverterCost ?? 0) > 0,
    },
    savingPerYearEur: headline.savingPerYearEur,
    loadShiftEur: headline.ladesteuerungEur,
    peakEur: headline.spitzenEur,
    savingWithoutPeaksEur,
    fixedSide: fixedSideOf(path),
    bestWithoutStorage:
      path && !isPlainDynamic(path)
        ? { side: path.best.side, name: tariffSideName(input.analysis, path.best.side) }
        : null,
    amortizationYears: headline.amortizationYears,
    paybackWithoutPeaksYears,
    paybackWithoutPeaksBeyondHorizon:
      paybackWithoutPeaksYears !== null
        ? paybackWithoutPeaksYears > horizonYears
        : !isPlainDynamic(path) && headline.spitzenEur > 0,
    upperBound: headline.spitzenEur > 0,
    netSavingOverHorizonEur: headline.netSavingOverHorizonEur,
    horizonYears,
    breakEven: series.map((point) => ({
      year: point.year,
      withoutStorageEur: point.without,
      withStorageEur: point.with,
    })),
  }
}

const fixedSideOf = (path: StoragePath | null): FixedTariffSide | null =>
  path?.kind === 'fixed' ? (path.side as FixedTariffSide) : null

/** Kosten des Tarifs, auf dem der Speicher läuft, ohne Speicher — in der Basis der Seite. */
function tariffCostOf(yearly: YearlyWays, side: TariffSide): number | null {
  if (side === 'own') return yearly.todayEur
  return side === 'comparison' ? (yearly.comparison?.eur ?? null) : yearly.spotEur
}

/** Der Weg „Festpreis mit Speicher" ohne Spitzenersparnis (wie jeder Balken); `energyEur` in der Basis der Seite. */
function fixedStorageWayOf(
  yearly: YearlyWays | null,
  path: StoragePath | null,
  energyEur: number,
): { side: FixedTariffSide; eur: number; supplier: string | null } | null {
  const side = fixedSideOf(path)
  const cost = side && yearly ? tariffCostOf(yearly, side) : null
  if (side === null || cost === null) return null
  return {
    side,
    eur: cost - energyEur,
    supplier: side === 'comparison' ? (yearly?.comparison?.supplier ?? null) : null,
  }
}

/** Jeder Report hat eine Vorderseite: die volle, sonst eine einfachere Fassung (`simpleSummaryOf`). */
export function buildExecutiveSummary(input: PdfReportInput): ExecutiveSummary {
  const full = fullSummaryOf(input)
  return typeof full === 'string' ? simpleSummaryOf(input, full) : full
}

/** Die volle Vorderseite mit Jahresbasis — oder der Grund, warum es nur die einfachere Fassung gibt. */
function fullSummaryOf(input: PdfReportInput): ExecutiveSummary | SimpleReason {
  const analysis = input.analysis
  const yearly = yearlyWaysOf(input)
  if (!yearly) return 'keine-jahresbasis'

  // Mit Bestandsspeicher ist offen, wohin dessen Spitzenersparnis gehört — dafür die einfachere Fassung.
  if (analysis.existingBatteryAnalysis != null) return 'bestandsspeicher'
  const entry = recommendedEntryOf(analysis)
  const catalogStorage =
    analysis.recommendation && entry && !dynamicTariffHintKind(analysis) ? entry : undefined
  const headline = catalogStorage ? headlineStorageOf(analysis, catalogStorage, input) : null
  // Rechnet das Jahresszenario mit einem anderen Gerät, stünden Jahres- und lineare Zahlen nebeneinander.
  if (yearly.basis === 'projected' && headline && headline.basis !== 'annual') return 'anderes-geraet'
  const paysOff =
    headline !== null && storagePaysOff({ netSavingOverHorizon: headline.netSavingOverHorizonEur })

  const tariffKnown = yearly.todayEur !== null
  // Ohne Börsenseite gibt es keinen Tarifwechsel; ohne Speicher dann auch nichts für diese Seite.
  const spotEur = yearly.spotEur
  if (spotEur === null && !headline) return 'nur-kosten'
  if (!tariffKnown && !(paysOff && yearly.spotStorageEur !== null)) return 'tarif-unbekannt-ohne-speicher'
  const variant: ExecutiveSummaryVariant = !tariffKnown
    ? 'tarif-unbekannt'
    : !headline
      ? 'nur-tarif'
      : paysOff
        ? spotEur === null
          ? 'nur-speicher'
          : 'tarif-und-speicher'
        : 'speicher-lohnt-nicht'

  const path = headline?.path ?? null
  const fixedStorage = fixedStorageWayOf(yearly, path, headline?.ladesteuerungEur ?? 0)
  // Stufe 1: ohne neue Anschaffung — mit Speicher dessen Tarif, sonst der günstigere der beiden.
  const withStorage =
    variant === 'nur-speicher' ||
    ((variant === 'tarif-und-speicher' || variant === 'tarif-unbekannt') &&
      (yearly.spotStorageEur !== null || fixedStorage !== null))
  const bestTariff =
    spotEur === null
      ? null
      : yearly.comparison && yearly.comparison.eur < spotEur
        ? ('comparison' as const)
        : ('spot' as const)
  const tariffCost = withStorage
    ? tariffCostOf(yearly, path?.side ?? 'dynamic')
    : bestTariff === 'comparison'
      ? yearly.comparison!.eur
      : spotEur
  const referenceEur = referenceEurOf(analysis, yearly)
  const stages: ExecutiveSummaryStage[] =
    referenceEur === null || tariffCost === null
      ? []
      : [{ id: 'ohne-anschaffung', savingPerYearEur: euros(referenceEur - tariffCost) }]
  const storage = withStorage && headline ? storageOf(input, catalogStorage!, headline) : null
  if (storage) {
    stages.push({
      id: 'mit-speicher',
      // Neben der Tarifwahl zählen die Anteile auf dem Tarif des Speichers; ohne sie die Ersparnis selbst.
      savingPerYearEur:
        path && stages.length > 0 ? storage.loadShiftEur + storage.peakEur : storage.savingPerYearEur,
    })
  }

  // Ohne Börsenseite steht nur „Ihr Tarif heute" da, und es gibt keinen empfohlenen Weg.
  const recommendedWay: ExecutiveSummaryWayId | null =
    spotEur === null
      ? null
      : withStorage
        ? fixedStorage
          ? 'fixed-storage'
          : 'spot-storage'
        : bestTariff === 'comparison' && isOwnContract(analysis)
          ? null // Der eigene Vertrag ist kein Weg, den man wählt.
          : bestTariff
  const ways = waysOf(yearly, recommendedWay, withStorage ? fixedStorage : null)

  const switchReview = seasonalSwitchReviewOf(analysis, input)

  return {
    variant,
    ...plannedPvOf(analysis, yearly.basis, yearly.measuredDays),
    ...ratesAsOfOf(analysis),
    ...ownContractOf(analysis, yearly),
    ...(switchReview ? { switchReview } : {}),
    // Abgelesen an den Zahlen selbst; nur bei Brutto gesetzt, damit die Netto-Seite bitgleich bleibt.
    ...(displayedPriceBasis(analysis) === 'gross' ? { priceBasis: 'gross' as const } : {}),
    header: {
      customerName: input.customer?.company ?? input.customer?.name ?? null,
      period: input.period,
      printedAt: input.printedAt,
      savingPerYearEur: stages.reduce((sum, stage) => sum + stage.savingPerYearEur, 0),
      basis: yearly.basis,
      measuredDays: yearly.measuredDays,
      projectedDays: yearly.projectedDays,
    },
    stages,
    ways,
    todayCostPerYearEur: yearly.todayEur,
    hasLeistungspreis: hasDemandChargeComponent(analysis.current),
    billingModel: effectiveBillingModel(analysis.assumptions.billingModel),
    tariffName: dynamicTariffOf(analysis).name,
    storage,
    storageVerdict:
      variant === 'speicher-lohnt-nicht' && headline
        ? {
            name: catalogStorage!.battery.name,
            savingPerYearEur: headline.savingPerYearEur,
            judgement: storageJudgementText(
              { netSavingOverHorizon: headline.netSavingOverHorizonEur },
              analysis.assumptions.horizonYears,
            ),
          }
        : null,
    load: loadOf(input, storage),
    confidence: {
      measuredDays: yearly.measuredDays,
      projectedDays: yearly.projectedDays,
      isProjected: yearly.basis === 'projected',
      hasUpperBound: storage?.upperBound ?? false,
      spotTariffRecommended: recommendedWay === 'spot' || recommendedWay === 'spot-storage',
      measuredMonths: measuredMonthsOf(input),
    },
  }
}

/** Die Wege der Seite. Läuft der Speicher im Festpreis, steht der Börsentarif mit Speicher nur im Wege-Kapitel. */
function waysOf(
  yearly: YearlyWays,
  recommendedWay: ExecutiveSummaryWayId | null,
  fixedStorage: ReturnType<typeof fixedStorageWayOf>,
): ExecutiveSummaryWay[] {
  const way = (
    id: ExecutiveSummaryWayId,
    costPerYearEur: number,
    supplier: string | null = null,
  ): ExecutiveSummaryWay => ({
    id,
    supplier,
    costPerYearEur,
    isToday: id === 'today',
    isRecommended: id === recommendedWay,
  })
  return [
    ...(yearly.todayEur !== null ? [way('today', yearly.todayEur)] : []),
    ...(yearly.comparison
      ? [way('comparison', yearly.comparison.eur, yearly.comparison.supplier)]
      : []),
    ...(yearly.spotEur !== null ? [way('spot', yearly.spotEur)] : []),
    ...(fixedStorage
      ? [
          {
            ...way('fixed-storage', fixedStorage.eur, fixedStorage.supplier),
            fixedSide: fixedStorage.side,
          },
        ]
      : yearly.spotStorageEur !== null
        ? [way('spot-storage', yearly.spotStorageEur)]
        : []),
  ]
}

/** Marke und heutige Kosten ohne PV; `factor` bringt den gemessenen Zeitraum auf die Basis der Seite. */
function plannedPvOf(
  analysis: PdfReportInput['analysis'],
  basis: ExecutiveSummaryBasis,
  measuredDays: number,
): Pick<ExecutiveSummary, 'plannedPv' | 'plannedPvFirst'> {
  if (!analysis.costsIncludePlannedPv) return {}
  const measured = analysis.plannedPvValue?.measured.withoutPvEur
  const factor = basis === 'linear' ? DAYS_PER_YEAR / measuredDays : 1
  const first = plannedPvFirstOf(analysis)
  return {
    plannedPv: {
      todayWithoutPvEur: measured === undefined || basis === 'projected' ? null : measured * factor,
    },
    ...(first ? { plannedPvFirst: first } : {}),
  }
}

function ratesAsOfOf(analysis: PdfReportInput['analysis']): Pick<ExecutiveSummary, 'ratesAsOfDate'> {
  const date = ratesAsOfDateText(analysis)
  return date ? { ratesAsOfDate: date } : {}
}

/** Lastgang-Block: Tagesspitzen, mit Kappung die Linie des Speichers. */
function loadOf(input: PdfReportInput, storage: ExecutiveSummaryStorage | null): ExecutiveSummary['load'] {
  const analysis = input.analysis
  const capSegments =
    storage && storage.peakEur > 0
      ? (peakShavingChartData(analysis, peakLoadProfileOf(input))?.capSegments ?? null)
      : null
  return {
    dailyPeaks: dailyPeaksOf(peakLoadProfileOf(input)),
    capSegments,
    ...(input.country ? { country: input.country } : {}),
  }
}

/** Lokale Monate (0 = Jänner) mit Messwerten. */
function measuredMonthsOf(input: PdfReportInput): number[] {
  const tz = input.loadProfile.timezoneMeta
  return [
    ...new Set(input.loadProfile.readings.map((r) => localMonthIndex(Date.parse(r.ts), tz))),
  ].sort((a, b) => a - b)
}

/** Die Wege über den gemessenen Zeitraum, nicht hochgerechnet; `null` ohne jeden Tarifvergleich. */
function measuredWaysOf(analysis: PdfReportInput['analysis']): YearlyWays | null {
  const measured = summaryWaysOf(analysis)
  if (measured) return measuredYearlyWays(measured, 'measured', 1)
  const blank = { basis: 'measured' as const, projectedDays: 0, comparison: null }
  const own = ownTariffCostTodayOf(analysis)
  if (own) {
    const days = own.coveredDays
    return { ...blank, measuredDays: days, todayEur: own.costTodayEur, spotEur: null, spotStorageEur: null }
  }
  const unknown = unknownTariffWaysOf(analysis)
  if (unknown) {
    return {
      ...blank,
      measuredDays: unknown.coveredDays,
      todayEur: null,
      comparison: unknown.baseline,
      spotEur: unknown.uncontrolledEur,
      spotStorageEur: unknown.controlledEur,
    }
  }
  return null
}

function simpleVariantOf(
  analysis: PdfReportInput['analysis'],
  reason: SimpleReason,
  storagePays: boolean,
  measured: YearlyWays | null,
  hasStorage: boolean,
): SimpleVariant {
  // Vor „keine Jahresbasis": ein Bestandsspeicher bestimmt die Fassung auch im Teiljahr.
  if (reason === 'bestandsspeicher' || analysis.existingBatteryAnalysis != null) {
    return 'bestandsspeicher'
  }
  if (unknownTariffWaysOf(analysis)) {
    return storagePays && measured?.spotStorageEur != null
      ? 'tarif-unbekannt-messzeitraum'
      : 'tarif-unbekannt-ohne-speicher'
  }
  if (reason === 'nur-kosten' || (measured?.spotEur == null && !hasStorage)) return 'nur-kosten'
  if (reason === 'anderes-geraet') return 'messzeitraum-anderes-geraet'
  return 'messzeitraum'
}

/** Warum bei `nur-kosten` kein Speicher dasteht — Wortlaut angelehnt an „Annahmen und Datengrundlage". */
function noStorageNoteOf(analysis: PdfReportInput['analysis']): string | null {
  const hint = dynamicTariffHintKind(analysis)
  if (hint) return dynamicTariffHintText(hint)
  return analysis.noRecommendationReason === 'no_candidates'
    ? 'Ein Speichervorschlag ist nicht enthalten, weil für diese Kundenkategorie noch kein Speicher im Katalog freigegeben ist.'
    : null
}

/**
 * Die einfachere Vorderseite. Jahreswerte nur, wo die volle Seite sie ebenso hätte (Bestandsspeicher,
 * nur Kosten, unbekannter Tarif ohne Speicher); die Messzeitraum-Fassungen zeigen die Wege über den
 * gemessenen Zeitraum und den Speicher mit seinem Jahreswert aus dem Körper. Kein Tarifwechsel-Anteil
 * in `stages`, damit nichts Perioden- und Jahreswert addiert.
 */
function simpleSummaryOf(input: PdfReportInput, reason: SimpleReason): ExecutiveSummary {
  const analysis = input.analysis
  const entry = recommendedEntryOf(analysis)
  const catalogStorage =
    analysis.existingBatteryAnalysis == null &&
    analysis.recommendation &&
    entry &&
    !dynamicTariffHintKind(analysis)
      ? entry
      : undefined
  const headline = catalogStorage ? headlineStorageOf(analysis, catalogStorage, input) : null
  const paysOff =
    headline !== null && storagePaysOff({ netSavingOverHorizon: headline.netSavingOverHorizonEur })
  const measured = measuredWaysOf(analysis)
  const variant = simpleVariantOf(analysis, reason, paysOff, measured, headline !== null)
  const keepsYear =
    variant === 'bestandsspeicher' ||
    variant === 'nur-kosten' ||
    variant === 'tarif-unbekannt-ohne-speicher'
  const yearly = (keepsYear ? yearlyWaysOf(input) : null) ?? measured
  const basis: ExecutiveSummaryBasis = yearly?.basis ?? 'measured'

  const showsStorage =
    variant === 'messzeitraum' ||
    variant === 'messzeitraum-anderes-geraet' ||
    variant === 'tarif-unbekannt-messzeitraum'
  const storage =
    showsStorage && paysOff && headline ? storageOf(input, catalogStorage!, headline) : null

  const path = storage && headline ? headline.path : null
  const fixedStorage = fixedStorageWayOf(
    yearly,
    path,
    basis === 'measured' && path
      ? headline!.ladesteuerungEur / catalogStorage!.annualizationFactor
      : (headline?.ladesteuerungEur ?? 0),
  )

  const today = yearly?.todayEur ?? null
  const referenceEur = referenceEurOf(analysis, yearly)
  const spotEur = yearly?.spotEur ?? null
  const candidates: { id: ExecutiveSummaryWayId; eur: number }[] = [
    ...(yearly?.comparison ? [{ id: 'comparison' as const, eur: yearly.comparison.eur }] : []),
    ...(spotEur !== null ? [{ id: 'spot' as const, eur: spotEur }] : []),
    ...(yearly?.spotStorageEur != null ? [{ id: 'spot-storage' as const, eur: yearly.spotStorageEur }] : []),
  ]
  const cheapest = (ids: ExecutiveSummaryWayId[]) =>
    candidates
      .filter((c) => ids.includes(c.id))
      .reduce<{ id: ExecutiveSummaryWayId; eur: number } | null>(
        (best, c) => (best === null || c.eur < best.eur ? c : best),
        null,
      )
  // Der Tarifweg ohne neuen Speicher; beim Bestandsspeicher zählt dessen Ladesteuerung dazu.
  const tariffWay =
    variant === 'nur-kosten' || variant === 'tarif-unbekannt-ohne-speicher'
      ? null
      : cheapest(
          variant === 'bestandsspeicher'
            ? ['comparison', 'spot', 'spot-storage']
            : storage && !(path && path.side !== 'dynamic')
              ? ['spot']
              : storage
                ? ['comparison']
                : ['comparison', 'spot'],
        )
  const recommendedWay: ExecutiveSummaryWayId | null =
    storage && fixedStorage
      ? 'fixed-storage'
      : storage && yearly?.spotStorageEur != null
      ? 'spot-storage'
      : tariffWay && (referenceEur === null || tariffWay.eur < referenceEur)
        ? tariffWay.id
        : null
  const switchSavingEur =
    referenceEur !== null && tariffWay && variant !== 'tarif-unbekannt-messzeitraum'
      ? referenceEur - tariffWay.eur
      : null

  const ways = yearly ? waysOf(yearly, recommendedWay, fixedStorage) : []

  const storageVerdict =
    headline && !paysOff && variant !== 'bestandsspeicher'
      ? {
          name: catalogStorage!.battery.name,
          savingPerYearEur: headline.savingPerYearEur,
          judgement: storageJudgementText(
            { netSavingOverHorizon: headline.netSavingOverHorizonEur },
            analysis.assumptions.horizonYears,
          ),
        }
      : null

  return {
    variant,
    ...plannedPvOf(analysis, basis, yearly?.measuredDays ?? analysis.dataQuality.coveredDays),
    ...ratesAsOfOf(analysis),
    ...ownContractOf(analysis, yearly),
    ...(displayedPriceBasis(analysis) === 'gross' ? { priceBasis: 'gross' as const } : {}),
    simple: {
      switchSavingEur,
      storagePerYear: headline
        ? headline.basis === 'annual'
          ? 'pro Jahr'
          : perYearText(catalogStorage!)
        : null,
      noStorageNote: variant === 'nur-kosten' ? noStorageNoteOf(analysis) : null,
    },
    header: {
      customerName: input.customer?.company ?? input.customer?.name ?? null,
      period: input.period,
      printedAt: input.printedAt,
      savingPerYearEur: storage?.savingPerYearEur ?? switchSavingEur ?? 0,
      basis,
      measuredDays: yearly?.measuredDays ?? analysis.dataQuality.coveredDays,
      projectedDays: yearly?.projectedDays ?? 0,
    },
    stages: [],
    ways,
    todayCostPerYearEur: today,
    hasLeistungspreis: hasDemandChargeComponent(analysis.current),
    billingModel: effectiveBillingModel(analysis.assumptions.billingModel),
    tariffName: dynamicTariffOf(analysis).name,
    storage,
    storageVerdict,
    load: loadOf(input, storage),
    confidence: {
      measuredDays: yearly?.measuredDays ?? analysis.dataQuality.coveredDays,
      projectedDays: yearly?.projectedDays ?? 0,
      isProjected: basis === 'projected',
      hasUpperBound: storage?.upperBound ?? false,
      spotTariffRecommended: recommendedWay === 'spot' || recommendedWay === 'spot-storage',
      measuredMonths: measuredMonthsOf(input),
    },
  }
}
