import { combinedPayback, type CombinedPlant } from 'engine'
import {
  displayedPriceBasis,
  displayedPriceLabel,
  effectiveBillingModel,
  type AnalysisTaxAssumptions,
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
 * „Kurzfassung für den Kunden" als Daten: welcher Fall, welche Blöcke, welche Zahlen. Jede Zahl stammt
 * aus `buildExecutiveSummary`, der Steuerwirkung je Anlage oder `buildOutlookModel`, jeweils auf dem
 * Eingang NACH `reportInputForDisplay`; die Gesamtanlage rechnet allein `combinedPayback` (Engine).
 * Fehlt eine Zahl, fällt ihr Block weg. Gerundet wird erst im Text (`customer-brief-copy.ts`).
 */
export type CustomerBriefCase = 'both' | 'pv' | 'storage' | 'tariff' | 'none'

/** Eine Anschaffung (Solaranlage oder Speicher): Kacheln, Rückfluss, Schritt-Tabelle. */
export type BriefMeasure = {
  kind: 'pv' | 'storage'
  /** Investition VOR Förderung wie angezeigt (ganze Euro) — Seite 1 und 2, Schritt 1. */
  shownInvestmentEur: number
  /** Investition vor Förderung, ungerundet. */
  investmentEur: number
  /** Investition nach Förderung, ungerundet — Grundlage von Schritt 2 und der Steuer. */
  netInvestmentEur: number
  hasSubsidy: boolean
  /** Eingetragene Förderung wie angezeigt; `null` ohne Eintrag. */
  subsidyEur: number | null
  /** Ersparnis pro Jahr, mit der die Rückzahlzeit gerechnet ist (ungerundet). */
  savingPerYearEur: number
  /** Die Ersparnis enthält Spitzen und ist ein Höchstwert. */
  upperBound: boolean
  /** Schritt 1: Investition vor Förderung ÷ Ersparnis — die Zahl von Seite 1 und 2. */
  grossPaybackYears: number
  /** Nach Förderung, wie im Report. */
  paybackYears: number
  horizonYears: number
  /** Netto über den Betrachtungszeitraum nach Förderung, wie der Report ihn rechnet. */
  netOverHorizonEur: number
  /** Steuerwirkung wie im Report und die Angaben dazu; `null`, wenn nicht gerechnet. */
  taxEffect: BatteryTaxEffect | null
  tax: AnalysisTaxAssumptions | null
  /** Nennleistung der Solaranlage bzw. Name und nutzbare Kapazität des Speichers. */
  pvKwp: number | null
  device: { name: string; usableKwh: number } | null
  /** Woraus die Ersparnis des Speichers besteht (nur Beschriftung). */
  parts: { loadShift: boolean; peaks: boolean }
  /** Speicher: wovon die Ersparnis überwiegend kommt (Untertitel des Kapitels). */
  mainly: 'peaks' | 'loadShift' | 'both'
  /** Speicher: rechnet er sich ohne den Spitzen-Anteil nicht? */
  needsPeaks: boolean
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
  /** Solaranlage und Speicher: zwei gleich grosse Hälften, darunter beide zusammen (Schritt 1). */
  | {
      kind: 'dual'
      pvYears: number
      storageYears: number
      storageAtLeast: boolean
      together: { eur: number; upperBound: boolean; years: number }
    }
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

type ScenarioKey = Exclude<OutlookScenarioKey, 'unchanged'>

/** „Bezahlt nach, je nach Strompreis": je Anlage eine Zeile, je Preisfall eine Spalte. */
export type BriefPriceTable = {
  descriptive: boolean
  rows: { kind: 'pv' | 'storage'; years: (number | null)[] }[]
  /** Der Ausblick rechnet mit der Investition nach Förderung. */
  withSubsidy: boolean
}

/** Rückzahlzeit je Anlage und für alle zusammen. */
export type BriefPayback = { plants: number[]; total: number }

/**
 * Die Gesamtrechnung Schritt für Schritt: je Anlage eine Spalte, bei zwei Anlagen dazu die Summe.
 * Beträge auf den Euro gerundet; die Gesamtspalte ist die Summe der gerundeten Werte.
 */
export type BriefSteps = {
  plants: ('pv' | 'storage')[]
  upperBound: boolean[]
  investment: number[]
  saving: number[]
  grossPayback: BriefPayback
  /** Je Anlage die gezeigte Förderung, `null` = noch offen; `payback` nur, wenn eine eingetragen ist. */
  subsidy: { values: (number | null)[]; payback: BriefPayback | null }
  /** Nur, wenn die Steuerwirkung für ALLE Anlagen gerechnet ist (und nie privat). */
  tax: {
    ifb: number[]
    depreciation: number[]
    profitTax: number[]
    payback: BriefPayback
    /** Nach Steuer dauert es länger als im Schritt davor (gezeigte Jahre). */
    longer: boolean
    ratePercent: number
    ifbPercent: number | null
    depreciationYears: (number | null)[]
  } | null
  /** Gewerbe, aber nicht für alle Anlagen Steuerangaben: ein Satz statt Schritt 3. */
  taxMissing: boolean
  /** Freier Förderhinweis, wörtlich; `null` ohne Hinweis. */
  note: string | null
  /** Endergebnis = der letzte gerechnete Schritt. */
  result: {
    years: number
    netEur: number
    upperBound: boolean
    horizonYears: number
    includes: 'subsidy-tax' | 'tax' | 'subsidy' | 'none'
  }
}

/** „Unser Rat" im Speicherkapitel; `null`, wenn keiner der Sätze zutrifft. */
export type BriefAdvice = {
  /** Speicher braucht länger als die Solaranlage; Faktor der Ersparnisse (`null` unter 1,5). */
  buildPvFirst: { factor: number | null } | null
  needsPeaks: boolean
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
  /** Fall beide: der Speicher (Kapitel 2); `measure` ist dann die Solaranlage. */
  second: BriefMeasure | null
  /** Zwei Kacheln — in Fall PV/Speicher mit Investition. */
  tiles: BriefTiles | null
  secondTiles: BriefTiles | null
  /** „So kommt Ihr Geld zurück": nur mit Investition und höchstens 20 Jahren. */
  payback: BriefPaybackChart | null
  secondPayback: BriefPaybackChart | null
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
  priceTable: BriefPriceTable | null
  steps: BriefSteps | null
  advice: BriefAdvice | null
}

export type BriefTiles = { investEur: number; savingEur: number; upperBound: boolean }
export type BriefPaybackChart = { years: number; points: { year: number; eur: number }[] }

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
    shownInvestmentEur: shown.investmentEur,
    investmentEur: pv.investmentEur,
    netInvestmentEur: pv.netInvestmentEur,
    hasSubsidy: shown.subsidyEur !== null && shown.subsidyEur > 0,
    subsidyEur: shown.subsidyEur,
    savingPerYearEur: pv.rawValueEur,
    upperBound: false,
    grossPaybackYears: grossPaybackOf(pv.investmentEur, pv.rawValueEur),
    paybackYears: pv.amortizationYears,
    horizonYears,
    // Dieselbe Rechnung wie „Preise unverändert" im Ausblick: Jahreswert × Horizont − Investition.
    netOverHorizonEur: pv.rawValueEur * horizonYears - pv.netInvestmentEur,
    taxEffect: pv.taxEffect,
    tax: pv.tax,
    pvKwp: input.pvPeakPowerKwp ?? input.estimatedPv?.totalPeakPowerKwp ?? null,
    device: null,
    parts: { loadShift: false, peaks: false },
    mainly: 'loadShift',
    needsPeaks: false,
  }
}

/** Schritt 1: Investition vor Förderung ÷ Ersparnis (dieselbe Regel wie die Engine). */
const grossPaybackOf = (investmentEur: number, savingPerYearEur: number) =>
  combinedPayback([{ basis: investmentEur, savingPerYear: savingPerYearEur, tax: null }], 0)
    .amortizationYears

/** Ab diesem Anteil kommt die Ersparnis des Speichers „überwiegend" aus einer Quelle. */
const MAINLY_SHARE = 0.7

function storageMeasure(input: PdfReportInput, s: ExecutiveSummary): BriefMeasure | null {
  const st = s.storage
  if (!st || !(st.netInvestmentEur > 0)) return null
  const entry = recommendedEntryOf(input.analysis)!
  const headline = headlineStorageOf(input.analysis, entry, input)
  const peaks = Math.max(0, st.peakEur)
  const loadShift = Math.max(0, st.loadShiftEur)
  const parts = peaks + loadShift
  return {
    kind: 'storage',
    shownInvestmentEur: st.investment.investmentEur,
    investmentEur: entry.totalInvestment,
    netInvestmentEur: st.netInvestmentEur,
    hasSubsidy: st.hasSubsidy,
    subsidyEur: st.hasSubsidy ? st.investment.subsidyEur : null,
    savingPerYearEur: st.savingPerYearEur,
    upperBound: st.upperBound,
    grossPaybackYears: grossPaybackOf(entry.totalInvestment, st.savingPerYearEur),
    paybackYears: st.amortizationYears,
    horizonYears: st.horizonYears,
    netOverHorizonEur: st.netSavingOverHorizonEur,
    taxEffect: taxEffectOf(input.analysis, entry, headline) ?? null,
    tax: input.analysis.assumptions.tax ?? null,
    pvKwp: null,
    device: { name: st.name, usableKwh: st.usableKwh },
    parts: { loadShift: st.loadShiftEur > 0, peaks: st.peakEur > 0 },
    mainly:
      parts > 0 && peaks / parts >= MAINLY_SHARE
        ? 'peaks'
        : parts > 0 && loadShift / parts >= MAINLY_SHARE
          ? 'loadShift'
          : 'both',
    needsPeaks:
      st.peakEur > 0 && (st.paybackWithoutPeaksBeyondHorizon || st.savingWithoutPeaksEur <= 0),
  }
}

function caseOf(
  s: ExecutiveSummary,
  pv: BriefMeasure | null,
  storage: BriefMeasure | null,
): CustomerBriefCase {
  if (s.plannedPvFirst) return pv && storage ? 'both' : 'pv'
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
  second: BriefMeasure | null,
): BriefHero {
  if (c === 'both' && measure && second) {
    return {
      kind: 'dual',
      pvYears: measure.grossPaybackYears,
      storageYears: second.grossPaybackYears,
      storageAtLeast: second.upperBound,
      together: {
        eur: measure.savingPerYearEur + second.savingPerYearEur,
        upperBound: second.upperBound,
        years: grossTotalOf([measure, second]),
      },
    }
  }
  if (measure && splitHeroApplies(c, s, measure)) {
    return {
      kind: 'split',
      totalEur: s.header.savingPerYearEur,
      tariffEur: stageEur(s),
      upperBound: measure.upperBound,
      years: measure.grossPaybackYears,
      atLeast: measure.upperBound,
      afterLine: measure.grossPaybackYears <= measure.horizonYears,
    }
  }
  if (measure) {
    return {
      kind: 'payback',
      subject: measure.kind,
      years: measure.grossPaybackYears,
      atLeast: measure.upperBound,
      afterLine: measure.grossPaybackYears <= measure.horizonYears,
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

/**
 * Kumuliert = −Investition + Jahr × Ersparnis, vor Förderung und Steuer (Schritt 1); bis zum
 * Horizont, bei längerer Rückzahlzeit weiter.
 */
function paybackOf(measure: BriefMeasure): BriefPaybackChart | null {
  const years =
    measure.grossPaybackYears <= measure.horizonYears
      ? measure.horizonYears
      : Math.ceil(measure.grossPaybackYears) + 2
  if (years > PAYBACK_CHART_MAX_YEARS) return null
  return {
    years,
    points: Array.from({ length: years + 1 }, (_, year) => ({
      year,
      eur: -measure.investmentEur + year * measure.savingPerYearEur,
    })),
  }
}

/** Schritt 1 für mehrere Anlagen: Summe der Investitionen vor Förderung ÷ Summe der Ersparnisse. */
const grossTotalOf = (measures: BriefMeasure[]) =>
  combinedPayback(
    measures.map((m) => ({ basis: m.investmentEur, savingPerYear: m.savingPerYearEur, tax: null })),
    0,
  ).amortizationYears

function costsOf(c: CustomerBriefCase, s: ExecutiveSummary): CustomerBrief['costs'] {
  const way = (id: string) => s.ways.find((w) => w.id === id)
  if (c === 'pv' || c === 'both') {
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
  if ((c !== 'pv' && c !== 'storage' && c !== 'both') || hero.kind === 'split') return null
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

/** Ring Fall beide: nur Solaranlage und Speicher — der Tarifwechsel ist nie Teil der Gesamtanlage. */
function bothRingOf(pv: BriefMeasure, storage: BriefMeasure): BriefRing | null {
  const parts: BriefRingPart[] = [
    { key: 'pv' as const, eur: pv.savingPerYearEur },
    { key: 'storage' as const, eur: storage.savingPerYearEur },
  ].filter((p) => p.eur > 0)
  return {
    title: 'who',
    upperBound: storage.upperBound,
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
  const scenarioOf = (key: ScenarioKey) => model.scenarios[key]
  const side = (key: ScenarioKey) =>
    measure.kind === 'pv' ? scenarioOf(key).pv : scenarioOf(key).storage
  if ((['low', 'mid', 'high'] as const).some((key) => side(key) === null)) return null
  const energy = (key: ScenarioKey) => scenarioOf(key).rates.energy
  return {
    subject: measure.kind,
    descriptive: energy('low') < 0 && energy('mid') > 0 && energy('high') > energy('mid'),
    rows: (['low', 'mid', 'high'] as const).map((key) => ({
      key,
      years: side(key)!.amortizationYears,
    })),
  }
}

/** Die Preisfälle je Anlage — nur, wenn der Ausblick gewählt ist und für jede Anlage rechnet. */
function priceTableOf(input: PdfReportInput, measures: BriefMeasure[]): BriefPriceTable | null {
  const rows = measures.map((m) => outlookOf(input, m))
  if (rows.length === 0 || rows.some((r) => r === null)) return null
  return {
    descriptive: rows[0]!.descriptive,
    rows: rows.map((r) => ({ kind: r!.subject, years: r!.rows.map((row) => row.years) })),
    withSubsidy: measures.some((m) => m.hasSubsidy),
  }
}

const round = (eur: number) => Math.round(eur)
/** Gezeigte Jahre (eine Nachkommastelle) — „länger" heisst: es steht eine grössere Zahl da. */
const shownYears = (years: number) =>
  Number.isFinite(years) ? Math.round(years * 10) / 10 : Infinity

/**
 * Die Schritt-Tabelle: Schritt 1 vor Förderung und Steuer, Schritt 2 mit der eingetragenen Förderung
 * (Rückzahlzeiten wie im Report), Schritt 3 mit der Steuerwirkung je Anlage (wie im Report). Die
 * Gesamtspalte rechnet `combinedPayback`; das Endergebnis ist der letzte gerechnete Schritt.
 */
function stepsOf(
  input: PdfReportInput,
  measures: BriefMeasure[],
  privat: boolean,
): BriefSteps | null {
  if (measures.length === 0) return null
  const horizonYears = measures[0]!.horizonYears
  const plant = (
    m: BriefMeasure,
    basis: number,
    tax: AnalysisTaxAssumptions | null,
  ): CombinedPlant => ({
    basis,
    savingPerYear: m.savingPerYearEur,
    tax,
  })
  const total = (plants: CombinedPlant[]) => combinedPayback(plants, horizonYears)
  const gross = total(measures.map((m) => plant(m, m.investmentEur, null)))
  const anySubsidy = measures.some((m) => m.hasSubsidy)
  const subsidized = total(measures.map((m) => plant(m, m.netInvestmentEur, null)))
  const showTax = !privat && measures.every((m) => m.taxEffect !== null && m.tax !== null)
  const taxed = showTax ? total(measures.map((m) => plant(m, m.netInvestmentEur, m.tax))) : null
  const before = anySubsidy ? subsidized : gross
  const last = taxed ?? before
  return {
    plants: measures.map((m) => m.kind),
    upperBound: measures.map((m) => m.upperBound),
    investment: measures.map((m) => m.shownInvestmentEur),
    saving: measures.map((m) => round(m.savingPerYearEur)),
    grossPayback: {
      plants: measures.map((m) => m.grossPaybackYears),
      total: gross.amortizationYears,
    },
    subsidy: {
      values: measures.map((m) => (m.hasSubsidy ? m.subsidyEur : null)),
      payback: anySubsidy
        ? { plants: measures.map((m) => m.paybackYears), total: subsidized.amortizationYears }
        : null,
    },
    tax:
      showTax && taxed
        ? {
            ifb: measures.map((m) => round(m.taxEffect!.ifbEffect)),
            depreciation: measures.map((m) => round(m.taxEffect!.annualDepreciationEffect)),
            profitTax: measures.map(
              (m) => -round((m.savingPerYearEur * m.tax!.taxRatePercent) / 100),
            ),
            payback: {
              plants: measures.map((m) => m.taxEffect!.amortizationYearsAfterTax),
              total: taxed.amortizationYears,
            },
            longer: shownYears(taxed.amortizationYears) > shownYears(before.amortizationYears),
            ratePercent: measures[0]!.tax!.taxRatePercent,
            ifbPercent: measures[0]!.tax!.investitionsfreibetragPercent,
            depreciationYears: measures.map((m) => m.tax!.depreciationYears),
          }
        : null,
    taxMissing: !privat && !showTax,
    note: input.subsidyNote ?? null,
    result: {
      years: last.amortizationYears,
      netEur: last.netSavingOverHorizon,
      upperBound: measures.some((m) => m.upperBound),
      horizonYears,
      includes: taxed ? (anySubsidy ? 'subsidy-tax' : 'tax') : anySubsidy ? 'subsidy' : 'none',
    },
  }
}

/** Ersparnisfaktor Solaranlage zu Speicher; unter 1,5 kein Halbsatz. */
const ADVICE_MIN_FACTOR = 1.5

function adviceOf(pv: BriefMeasure, storage: BriefMeasure): BriefAdvice | null {
  const later = storage.grossPaybackYears > pv.grossPaybackYears
  const factor =
    storage.savingPerYearEur > 0 ? pv.savingPerYearEur / storage.savingPerYearEur : null
  if (!later && !storage.needsPeaks) return null
  return {
    buildPvFirst: later
      ? { factor: factor !== null && factor >= ADVICE_MIN_FACTOR ? factor : null }
      : null,
    needsPeaks: storage.needsPeaks,
  }
}

export function buildCustomerBrief(input: PdfReportInput): CustomerBrief {
  const s = buildExecutiveSummary(input)
  const pv = s.plannedPvFirst ? pvMeasure(input, s) : null
  const storage = storageMeasure(input, s)
  const c = caseOf(s, pv, storage)
  const measure = c === 'pv' || c === 'both' ? pv : c === 'storage' ? storage : null
  const second = c === 'both' ? storage : null
  const privat = displayedPriceBasis(input.analysis) === 'gross'

  const tilesOf = (m: BriefMeasure | null): BriefTiles | null =>
    m
      ? {
          investEur: m.shownInvestmentEur,
          savingEur: m.kind === 'pv' ? s.plannedPvFirst!.valueEur : m.savingPerYearEur,
          upperBound: m.upperBound,
        }
      : null
  const hero = heroOf(c, s, measure, second)
  const mainSavingEur =
    c === 'pv' || c === 'both'
      ? s.plannedPvFirst!.valueEur
      : c === 'storage'
        ? s.storage!.savingPerYearEur
        : null

  const ring =
    c === 'both'
      ? bothRingOf(pv!, storage!)
      : c === 'pv'
        ? pvRingOf(s)
        : c === 'storage'
          ? storageRingOf(s)
          : null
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
      : c !== 'storage' && c !== 'both' && s.storageVerdict
        ? { kind: 'verdict' }
        : null
  const measures = [measure, second].filter((m): m is BriefMeasure => m !== null)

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
    second,
    tiles: tilesOf(measure),
    secondTiles: tilesOf(second),
    payback: measure ? paybackOf(measure) : null,
    secondPayback: second ? paybackOf(second) : null,
    costs: costsOf(c, s),
    tariffLine: tariffLineOf(c, s, hero, mainSavingEur),
    peaks: peaksOf(s),
    ring: showRing ? ring : null,
    ringSentence: sentencePart && ring ? { part: sentencePart, upperBound: ring.upperBound } : null,
    storageAside,
    outlook: c === 'storage' ? outlookOf(input, measure) : null,
    priceTable: c === 'both' || (c === 'pv' && measure) ? priceTableOf(input, measures) : null,
    steps: stepsOf(input, measures, privat),
    advice: c === 'both' ? adviceOf(pv!, storage!) : null,
  }
}
