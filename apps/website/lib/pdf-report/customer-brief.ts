import {
  displayedPriceBasis,
  displayedPriceLabel,
  effectiveBillingModel,
  type BatteryTaxEffect,
  type Country,
} from 'shared'

import { buildExecutiveSummary, type ExecutiveSummary } from './executive-summary'
import type { DailyPeak } from './daily-peaks'
import { headlineStorageOf, taxEffectOf } from './headline-storage'
import { buildOutlookModel, type OutlookScenarioKey } from './outlook-model'
import { hasOutlookChapter } from './outlook'
import type { PeakShavingCapSegment } from './peak-shaving-chart'
import { shownPvInvestmentOf } from './planned-pv'
import { buildSavingsDonut } from './savings-donut'
import { recommendedEntryOf } from './summary'
import type { PdfReportInput } from './types'

/**
 * „Kurzfassung für den Kunden" als Daten: welcher Fall, welche Blöcke, welche Zahlen. Es wird nichts
 * neu gerechnet — jede Zahl stammt aus `buildExecutiveSummary`, der Steuerwirkung der Hauptmaßnahme
 * oder `buildOutlookModel`, jeweils auf dem Eingang NACH `reportInputForDisplay`. Fehlt eine Zahl,
 * fällt ihr Block weg. Gerundet wird erst im Text (`customer-brief-copy.ts`).
 */
export type CustomerBriefCase = 'pv' | 'storage' | 'tariff' | 'none'

/** Die Anschaffung, an der Rückzahlzeit, Kacheln, Rückfluss und Steuer hängen. */
export type BriefMeasure = {
  kind: 'pv' | 'storage'
  /** Investition nach Förderung wie im Report angezeigt (ganze Euro). */
  shownInvestmentEur: number
  /** Ungerundet — Grundlage von Rückzahlzeit und Rückfluss. */
  netInvestmentEur: number
  hasSubsidy: boolean
  /** Eingetragene Förderung wie angezeigt; `null` ohne Eintrag. */
  subsidyEur: number | null
  /** Ersparnis pro Jahr, mit der die Rückzahlzeit gerechnet ist (ungerundet). */
  savingPerYearEur: number
  /** Die Ersparnis enthält Spitzen und ist ein Höchstwert. */
  upperBound: boolean
  paybackYears: number
  horizonYears: number
  /** Netto über den Betrachtungszeitraum, wie der Report ihn rechnet. */
  netOverHorizonEur: number
  /** Nennleistung der Solaranlage bzw. Name und nutzbare Kapazität des Speichers. */
  pvKwp: number | null
  device: { name: string; usableKwh: number } | null
  /** Woraus die Ersparnis des Speichers besteht (nur Beschriftung). */
  parts: { loadShift: boolean; peaks: boolean }
}

export type BriefHero =
  | {
      kind: 'payback'
      subject: 'pv' | 'storage'
      years: number
      atLeast: boolean
      afterLine: boolean
    }
  | {
      kind: 'saving'
      subject: 'pv' | 'tariff'
      eur: number
      /** Basis `measured`: Betrag über so viele Tage statt pro Jahr. */
      measuredDays: number | null
      existingStorage: boolean
    }
  | { kind: 'none'; unknownTariff: boolean }
  /**
   * Fall Speicher, wenn der Tarifwechsel (Jahreswert) mindestens so viel bringt wie der Speicher:
   * links die Gesamtersparnis der Vorderseite, rechts die Rückzahlzeit des Speichers.
   */
  | {
      kind: 'split'
      totalEur: number
      tariffEur: number
      upperBound: boolean
      years: number
      atLeast: boolean
      afterLine: boolean
    }

export type BriefCostBar = {
  id: 'today' | 'new-price' | 'contract' | 'with-pv' | 'recommended'
  eur: number
  emphasis: boolean
}

export type BriefRingPart = { key: 'pv' | 'storage' | 'switch' | 'control' | 'peak'; eur: number }

export type BriefRing = {
  title: 'who' | 'where'
  upperBound: boolean
  /** Summe der ungerundeten Teile (negative eingerechnet). */
  totalEur: number
  parts: BriefRingPart[]
  negatives: BriefRingPart[]
}

/** Ein Anteil allein: statt eines einfarbigen Rings ein Satz mit dem Betrag. */
export type BriefRingSentence = { part: BriefRingPart; upperBound: boolean }

export type BriefStorageAside =
  | {
      kind: 'offer'
      shownInvestmentEur: number
      paybackYears: number
      atLeast: boolean
      adviseLater: boolean
    }
  | { kind: 'verdict' }

export type BriefOutlook = {
  subject: 'pv' | 'storage'
  descriptive: boolean
  rows: { key: Exclude<OutlookScenarioKey, 'unchanged'>; years: number | null }[]
}

export type BriefIncentives = {
  subject: 'pv' | 'storage'
  subsidyEur: number | null
  ifb: { eur: number; percent: number } | null
  depreciation: { eur: number; years: number } | null
  afterTaxYears: number | null
  /** Gewerbe ohne Steuerangaben: ein Satz, dass sie fehlen. Privat: kein Wort. */
  taxMissing: boolean
  taxRatePercent: number | null
  /** Weder Förderung noch Steuerwirkung eingetragen: statt der Karten ein schmaler Kasten. */
  nothingEntered: boolean
  /** Freier Förderhinweis aus der Übergabe, wörtlich; `null` ohne Hinweis. */
  note: string | null
}

export type BriefPeaks = {
  dailyPeaks: DailyPeak[]
  capSegments: PeakShavingCapSegment[] | null
  country?: Country
  fullYear: boolean
  /** Welche Spitze die Netzgebühr bestimmt; `null` ohne Leistungspreis. */
  fee: 'month' | 'year' | null
}

export type CustomerBrief = {
  case: CustomerBriefCase
  customerName: string | null
  gross: boolean
  /** „netto" bzw. „inkl. 20 % USt" — aus `displayedPriceLabel`. */
  priceLabel: string
  privat: boolean
  hasLeistungspreis: boolean
  basis: ExecutiveSummary['header']['basis']
  measuredDays: number
  ratesAsOfDate: string | null
  hero: BriefHero
  measure: BriefMeasure | null
  /** Zwei Kacheln — in Fall PV/Speicher mit Investition. */
  tiles: { investEur: number; savingEur: number; upperBound: boolean } | null
  /** „So kommt Ihr Geld zurück": nur mit Investition und höchstens 20 Jahren. */
  payback: { years: number; points: { year: number; eur: number }[] } | null
  costs: { measuredDays: number | null; bars: BriefCostBar[] } | null
  /**
   * Tarifersparnis neben PV oder Speicher — `prominent`, wenn sie mindestens so gross ist wie die
   * Ersparnis der Hauptmaßnahme (dann eine Kachel statt einer Zeile). Entfällt im geteilten Kasten.
   */
  tariffLine: { eur: number; measuredDays: number | null; prominent: boolean } | null
  peaks: BriefPeaks | null
  ring: BriefRing | null
  ringSentence: BriefRingSentence | null
  storageAside: BriefStorageAside | null
  outlook: BriefOutlook | null
  incentives: BriefIncentives | null
}

/** Höchstens so viele Jahre zeigt der Rückfluss; darüber entfällt er. */
export const PAYBACK_CHART_MAX_YEARS = 20

/** Ab 365 Messtagen heissen die Spitzen „im letzten Jahr". */
const DAYS_PER_YEAR = 365

const stageEur = (s: ExecutiveSummary): number =>
  s.stages.find((stage) => stage.id === 'ohne-anschaffung')?.savingPerYearEur ?? 0

/** Tarifersparnis ohne Anschaffung — volle Seite: Stufe 1, einfache Fassung: Tarifwechsel (Basis der Seite). */
function tariffSavingOf(s: ExecutiveSummary): number {
  return s.simple ? (s.simple.switchSavingEur ?? 0) : stageEur(s)
}

/** Ab 1.000 € auf Hunderter, darunter auf Zehner — dieselbe Rundung wie der Text, hier nur für „> 0?". */
export const roundBriefEur = (eur: number): number =>
  Math.abs(eur) >= 1000 ? Math.round(eur / 100) * 100 : Math.round(eur / 10) * 10

function pvMeasure(input: PdfReportInput, s: ExecutiveSummary): BriefMeasure | null {
  const pv = s.plannedPvFirst
  if (
    !pv ||
    pv.investmentEur === null ||
    pv.netInvestmentEur === null ||
    pv.amortizationYears === null
  )
    return null
  if (!(pv.netInvestmentEur > 0)) return null
  const shown = shownPvInvestmentOf(pv.investmentEur, pv.subsidyEur)
  const horizonYears = input.analysis.assumptions.horizonYears
  return {
    kind: 'pv',
    shownInvestmentEur: shown.netEur,
    netInvestmentEur: pv.netInvestmentEur,
    hasSubsidy: shown.subsidyEur !== null && shown.subsidyEur > 0,
    subsidyEur: shown.subsidyEur,
    savingPerYearEur: pv.rawValueEur,
    upperBound: false,
    paybackYears: pv.amortizationYears,
    horizonYears,
    // Dieselbe Rechnung wie „Preise unverändert" im Ausblick: Jahreswert × Horizont − Investition.
    netOverHorizonEur: pv.rawValueEur * horizonYears - pv.netInvestmentEur,
    pvKwp: input.pvPeakPowerKwp ?? input.estimatedPv?.totalPeakPowerKwp ?? null,
    device: null,
    parts: { loadShift: false, peaks: false },
  }
}

function storageMeasure(s: ExecutiveSummary): BriefMeasure | null {
  const st = s.storage
  if (!st || !(st.netInvestmentEur > 0)) return null
  return {
    kind: 'storage',
    shownInvestmentEur: st.investment.netEur,
    netInvestmentEur: st.netInvestmentEur,
    hasSubsidy: st.hasSubsidy,
    subsidyEur: st.hasSubsidy ? st.investment.subsidyEur : null,
    savingPerYearEur: st.savingPerYearEur,
    upperBound: st.upperBound,
    paybackYears: st.amortizationYears,
    horizonYears: st.horizonYears,
    netOverHorizonEur: st.netSavingOverHorizonEur,
    pvKwp: null,
    device: { name: st.name, usableKwh: st.usableKwh },
    parts: { loadShift: st.loadShiftEur > 0, peaks: st.peakEur > 0 },
  }
}

function caseOf(s: ExecutiveSummary): CustomerBriefCase {
  if (s.plannedPvFirst) return 'pv'
  if (s.storage) return 'storage'
  return roundBriefEur(tariffSavingOf(s)) > 0 ? 'tariff' : 'none'
}

const measuredDaysOf = (s: ExecutiveSummary): number | null =>
  s.header.basis === 'measured' ? s.header.measuredDays : null

/**
 * Bringt der Tarifwechsel allein mindestens so viel wie der Speicher, ist er der grössere Vorteil
 * und gehört nach vorn. Nur auf der vollen Vorderseite: dort ist die Stufe ein Jahreswert.
 */
export function splitHeroApplies(
  c: CustomerBriefCase,
  s: ExecutiveSummary,
  measure: BriefMeasure | null,
) {
  const tariff = stageEur(s)
  return (
    c === 'storage' &&
    measure !== null &&
    !s.simple &&
    s.stages.some((stage) => stage.id === 'ohne-anschaffung') &&
    tariff > 0 &&
    tariff >= measure.savingPerYearEur
  )
}

function heroOf(
  c: CustomerBriefCase,
  s: ExecutiveSummary,
  measure: BriefMeasure | null,
): BriefHero {
  if (measure && splitHeroApplies(c, s, measure)) {
    return {
      kind: 'split',
      totalEur: s.header.savingPerYearEur,
      tariffEur: stageEur(s),
      upperBound: measure.upperBound,
      years: measure.paybackYears,
      atLeast: measure.upperBound,
      afterLine: measure.paybackYears <= measure.horizonYears,
    }
  }
  if (measure) {
    return {
      kind: 'payback',
      subject: measure.kind,
      years: measure.paybackYears,
      atLeast: measure.upperBound,
      afterLine: measure.paybackYears <= measure.horizonYears,
    }
  }
  if (c === 'pv') {
    return {
      kind: 'saving',
      subject: 'pv',
      eur: s.plannedPvFirst!.valueEur,
      measuredDays: null,
      existingStorage: false,
    }
  }
  if (c === 'tariff') {
    return {
      kind: 'saving',
      subject: 'tariff',
      eur: tariffSavingOf(s),
      measuredDays: measuredDaysOf(s),
      existingStorage: s.variant === 'bestandsspeicher',
    }
  }
  // Ein Speicher, der sich rechnet, steht immer in `s.storage` — hier bleibt „keine Ersparnis".
  return { kind: 'none', unknownTariff: s.todayCostPerYearEur === null }
}

/** Kumuliert = −Investition + Jahr × Ersparnis; bis zum Horizont, bei längerer Rückzahlzeit weiter. */
function paybackOf(measure: BriefMeasure): CustomerBrief['payback'] {
  const years =
    measure.paybackYears <= measure.horizonYears
      ? measure.horizonYears
      : Math.ceil(measure.paybackYears) + 2
  if (years > PAYBACK_CHART_MAX_YEARS) return null
  return {
    years,
    points: Array.from({ length: years + 1 }, (_, year) => ({
      year,
      eur: -measure.netInvestmentEur + year * measure.savingPerYearEur,
    })),
  }
}

function costsOf(c: CustomerBriefCase, s: ExecutiveSummary): CustomerBrief['costs'] {
  const way = (id: string) => s.ways.find((w) => w.id === id)
  if (c === 'pv') {
    const today = s.plannedPv?.todayWithoutPvEur ?? null
    // Über den gemessenen Zeitraum stünden Periodenkosten neben einem Jahreswert der Solaranlage.
    if (today === null || s.header.basis === 'measured') return null
    const contract =
      s.ownContract && s.plannedPvFirst!.atContractPrice ? way('comparison') : undefined
    const withPv = contract ?? way('today')
    if (!withPv) return null
    return {
      measuredDays: null,
      bars: [
        { id: 'today', eur: today, emphasis: false },
        ...(contract
          ? [
              {
                id: 'new-price' as const,
                eur: contract.costPerYearEur + s.plannedPvFirst!.valueEur,
                emphasis: false,
              },
            ]
          : []),
        { id: 'with-pv', eur: withPv.costPerYearEur, emphasis: true },
      ],
    }
  }
  if (c === 'storage') return storageCostsOf(s)
  if (c === 'tariff') {
    const today = way('today')
    const recommended = s.ways.find((w) => w.isRecommended)
    if (!today || !recommended) return null
    const contract = s.ownContract ? way('comparison') : undefined
    return {
      measuredDays: measuredDaysOf(s),
      bars: [
        { id: 'today', eur: today.costPerYearEur, emphasis: false },
        ...(contract && contract !== recommended
          ? [{ id: 'new-price' as const, eur: contract.costPerYearEur, emphasis: false }]
          : []),
        { id: 'recommended', eur: recommended.costPerYearEur, emphasis: true },
      ],
    }
  }
  return null
}

/**
 * Fall Speicher: „Heute" (beim eigenen Vertrag dessen neuer Preis) und der Tarif OHNE Speicher, auf
 * den sich die Stufe „ohne Anschaffung" bezieht — der Tarif, auf dem der Speicher läuft. Die
 * Differenz ist der Tarifanteil im Ring; geht die Gleichung nicht auf, entfällt der Block.
 */
function storageCostsOf(s: ExecutiveSummary): CustomerBrief['costs'] {
  const tariff = stageEur(s)
  if (s.simple || !(tariff > 0)) return null
  const way = (id: string) => s.ways.find((w) => w.id === id)
  const reference = s.ownContract ? way('comparison') : way('today')
  const side = s.storage!.fixedSide
  const withoutStorage = way(
    side === 'own' ? 'today' : side === 'comparison' ? 'comparison' : 'spot',
  )
  if (!reference || !withoutStorage) return null
  if (Math.abs(reference.costPerYearEur - withoutStorage.costPerYearEur - tariff) > 1) return null
  return {
    measuredDays: null,
    bars: [
      { id: s.ownContract ? 'contract' : 'today', eur: reference.costPerYearEur, emphasis: false },
      { id: 'recommended', eur: withoutStorage.costPerYearEur, emphasis: true },
    ],
  }
}

function tariffLineOf(
  c: CustomerBriefCase,
  s: ExecutiveSummary,
  hero: BriefHero,
  mainSavingEur: number | null,
): CustomerBrief['tariffLine'] {
  if ((c !== 'pv' && c !== 'storage') || hero.kind === 'split') return null
  const eur = tariffSavingOf(s)
  if (roundBriefEur(eur) <= 0) return null
  return {
    eur,
    measuredDays: s.simple ? measuredDaysOf(s) : null,
    // Ein Betrag über N Tage gegen einen Jahreswert: nur der Vergleich, nie eine Summe.
    prominent: mainSavingEur !== null && eur >= mainSavingEur,
  }
}

function peaksOf(s: ExecutiveSummary): BriefPeaks | null {
  if (s.load.dailyPeaks.length === 0) return null
  const capSegments =
    s.load.capSegments && s.load.capSegments.length > 0 ? s.load.capSegments : null
  return {
    dailyPeaks: s.load.dailyPeaks,
    capSegments,
    ...(s.load.country ? { country: s.load.country } : {}),
    fullYear: s.load.dailyPeaks.length >= DAYS_PER_YEAR,
    fee: !s.hasLeistungspreis
      ? null
      : effectiveBillingModel(s.billingModel ?? null) === 'annual_max'
        ? 'year'
        : 'month',
  }
}

/**
 * Ring Fall PV: Solaranlage, Speicher, besserer Tarif. Die Teile überschneiden sich nicht, sie
 * bilden eine Kette über denselben Lastgang: der PV-Wert ist „Ihr Tarif heute" ohne gegen mit
 * geplanter PV (ohne Speicher, `plannedPvValue`), der Tarifwechsel und der Speicher sind beide auf
 * dem Lastgang NACH der PV gerechnet (`costsIncludePlannedPv`) — Tarif gegen den Tarif des Speichers,
 * Speicher gegen den günstigsten Weg ohne Speicher. Die Summe ist damit höchstens die Differenz
 * „heute ohne PV" zu „mit PV, Speicher und Tarif". Gilt nur, wenn der PV-Wert zum selben Preis
 * steht wie der Bezug der Tarifersparnis; sonst (eigener Vertrag ohne Wert zum Vertragspreis) kein Ring.
 */
function pvRingOf(s: ExecutiveSummary): BriefRing | null {
  const pv = s.plannedPvFirst!
  const st = s.storage
  if (!st || pv.atContractPrice !== (s.ownContract !== undefined)) return null
  const tariff = tariffSavingOf(s)
  const parts: BriefRingPart[] = [
    { key: 'pv' as const, eur: pv.valueEur },
    { key: 'storage' as const, eur: st.savingPerYearEur },
    ...(tariff > 0 && !s.simple ? [{ key: 'switch' as const, eur: tariff }] : []),
  ].filter((p) => p.eur > 0)
  return {
    title: 'who',
    upperBound: st.upperBound,
    totalEur: parts.reduce((sum, p) => sum + p.eur, 0),
    parts,
    negatives: [],
  }
}

/** Ring Fall Speicher: die Anteile aus `buildSavingsDonut`; der Tarifanteil nur als Jahreswert. */
function storageRingOf(s: ExecutiveSummary): BriefRing | null {
  const st = s.storage!
  const donut = buildSavingsDonut({
    switchEur: s.simple ? 0 : stageEur(s),
    controlEur: st.loadShiftEur,
    peakEur: st.peakEur,
  })
  if (!donut) return null
  return {
    title: 'where',
    upperBound: st.upperBound,
    totalEur: donut.totalEur,
    parts: donut.segments.map((seg) => ({ key: seg.key, eur: seg.eur })),
    negatives: donut.negatives.map((n) => ({ key: n.key, eur: n.eur })),
  }
}

function outlookOf(input: PdfReportInput, measure: BriefMeasure | null): BriefOutlook | null {
  if (!measure || !hasOutlookChapter(input)) return null
  const model = buildOutlookModel(input)!
  const scenarioOf = (key: Exclude<OutlookScenarioKey, 'unchanged'>) => model.scenarios[key]
  const side = (key: Exclude<OutlookScenarioKey, 'unchanged'>) =>
    measure.kind === 'pv' ? scenarioOf(key).pv : scenarioOf(key).storage
  if ((['low', 'mid', 'high'] as const).some((key) => side(key) === null)) return null
  const energy = (key: Exclude<OutlookScenarioKey, 'unchanged'>) => scenarioOf(key).rates.energy
  return {
    subject: measure.kind,
    descriptive: energy('low') < 0 && energy('mid') > 0 && energy('high') > energy('mid'),
    rows: (['low', 'mid', 'high'] as const).map((key) => ({
      key,
      years: side(key)!.amortizationYears,
    })),
  }
}

function taxOf(input: PdfReportInput, s: ExecutiveSummary, measure: BriefMeasure) {
  if (measure.kind === 'pv') {
    const pv = s.plannedPvFirst!
    return { effect: pv.taxEffect, tax: pv.tax }
  }
  const entry = recommendedEntryOf(input.analysis)!
  const headline = headlineStorageOf(input.analysis, entry, input)
  return {
    effect: taxEffectOf(input.analysis, entry, headline) ?? null,
    tax: input.analysis.assumptions.tax ?? null,
  }
}

/** Die Steuerwirkung der Hauptmaßnahme — dieselbe Zahl wie im Steuerblock des Reports. */
export function briefTaxEffectOf(
  input: PdfReportInput,
  s: ExecutiveSummary,
  measure: BriefMeasure,
): BatteryTaxEffect | null {
  return taxOf(input, s, measure).effect
}

function incentivesOf(
  input: PdfReportInput,
  s: ExecutiveSummary,
  measure: BriefMeasure | null,
  privat: boolean,
): BriefIncentives | null {
  if (!measure) return null
  const { effect, tax } = taxOf(input, s, measure)
  const showTax = !privat && effect !== null && tax !== null
  const ifbPercent = tax?.investitionsfreibetragPercent ?? null
  const years = tax?.depreciationYears ?? null
  return {
    subject: measure.kind,
    subsidyEur: measure.hasSubsidy ? measure.subsidyEur : null,
    ifb:
      showTax && effect.ifbEffect > 0 && ifbPercent !== null
        ? { eur: effect.ifbEffect, percent: ifbPercent }
        : null,
    depreciation:
      showTax && effect.annualDepreciationEffect > 0 && years !== null
        ? { eur: effect.annualDepreciationEffect, years }
        : null,
    afterTaxYears:
      showTax && Number.isFinite(effect.amortizationYearsAfterTax)
        ? effect.amortizationYearsAfterTax
        : null,
    taxMissing: !privat && !showTax,
    taxRatePercent: showTax ? tax.taxRatePercent : null,
    nothingEntered:
      !measure.hasSubsidy &&
      !(showTax && (effect.ifbEffect > 0 || effect.annualDepreciationEffect > 0)),
    note: input.subsidyNote ?? null,
  }
}

export function buildCustomerBrief(input: PdfReportInput): CustomerBrief {
  const s = buildExecutiveSummary(input)
  const c = caseOf(s)
  const measure = c === 'pv' ? pvMeasure(input, s) : c === 'storage' ? storageMeasure(s) : null
  const privat = displayedPriceBasis(input.analysis) === 'gross'

  const tiles: CustomerBrief['tiles'] = measure
    ? {
        investEur: measure.shownInvestmentEur,
        savingEur: c === 'pv' ? s.plannedPvFirst!.valueEur : measure.savingPerYearEur,
        upperBound: measure.upperBound,
      }
    : null
  const hero = heroOf(c, s, measure)
  const mainSavingEur =
    c === 'pv' ? s.plannedPvFirst!.valueEur : c === 'storage' ? s.storage!.savingPerYearEur : null

  const ring = c === 'pv' ? pvRingOf(s) : c === 'storage' ? storageRingOf(s) : null
  const showRing = ring !== null && ring.parts.length >= 2
  const sentencePart = ring && ring.parts.length === 1 ? ring.parts[0]! : null

  const storageAside: BriefStorageAside | null =
    c === 'pv' && s.storage
      ? {
          kind: 'offer',
          shownInvestmentEur: s.storage.investment.netEur,
          paybackYears: s.storage.amortizationYears,
          atLeast: s.storage.upperBound,
          adviseLater: measure !== null && s.storage.amortizationYears > measure.paybackYears,
        }
      : c !== 'storage' && s.storageVerdict
        ? { kind: 'verdict' }
        : null

  return {
    case: c,
    customerName: s.header.customerName,
    gross: privat,
    priceLabel: displayedPriceLabel(input.analysis),
    privat,
    hasLeistungspreis: s.hasLeistungspreis,
    basis: s.header.basis,
    measuredDays: s.header.measuredDays,
    ratesAsOfDate: s.ratesAsOfDate ?? null,
    hero,
    measure,
    tiles,
    payback: measure ? paybackOf(measure) : null,
    costs: costsOf(c, s),
    tariffLine: tariffLineOf(c, s, hero, mainSavingEur),
    peaks: peaksOf(s),
    ring: showRing ? ring : null,
    ringSentence: sentencePart && ring ? { part: sentencePart, upperBound: ring.upperBound } : null,
    storageAside,
    outlook: outlookOf(input, measure),
    incentives: incentivesOf(input, s, measure, privat),
  }
}
