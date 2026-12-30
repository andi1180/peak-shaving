import { combinedPayback, type CombinedPlant } from 'engine'
import {
  displayedPriceBasis,
  displayedPriceLabel,
  effectiveBillingModel,
  type AnalysisTaxAssumptions,
  type BatteryTaxEffect,
  type Country,
} from 'shared'

import { contractStartDateOf } from '@/lib/own-contract'
import { tariffSideName, type TariffSide } from '@/lib/storage-economics'
import { buildExecutiveSummary, type ExecutiveSummary } from './executive-summary'
import { headlineStorageOf, taxEffectOf } from './headline-storage'
import { monthlyPeaksOf } from './monthly-peaks'
import { buildOutlookModel, type OutlookScenarioKey } from './outlook-model'
import { hasOutlookChapter } from './outlook'
import { peakLoadProfileOf } from './peak-load'
import { shownPvInvestmentOf } from './planned-pv'
import { buildReportCosts, tariffSavingOf, type ReportCosts } from './report-costs'
import { recommendedEntryOf } from './summary'
import type { PdfReportInput } from './types'

/**
 * „Kurzfassung für den Kunden" als Daten: welcher Fall, welche Blöcke, welche Zahlen. Jede Zahl stammt
 * aus `buildExecutiveSummary`, `buildReportCosts`, der Steuerwirkung je Anlage oder
 * `buildOutlookModel`, jeweils auf dem Eingang NACH `reportInputForDisplay`; die Gesamtanlage rechnet
 * allein `combinedPayback` (Engine). Fehlt eine Zahl, fällt ihr Block weg. Gezeigt werden ganze Euro;
 * jede Summe ist die der gezeigten Zahlen.
 */
export type CustomerBriefCase = 'both' | 'pv' | 'storage' | 'tariff' | 'none'

/** Eine Anschaffung (PV-Anlage oder Speicher): Kennzahlen, Rückfluss, Schritt-Tabelle. */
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
  /** Dieselbe Ersparnis, wie sie überall steht (ganze Euro). */
  shownSavingEur: number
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
  /** Nennleistung der PV-Anlage bzw. Name und nutzbare Kapazität des Speichers. */
  pvKwp: number | null
  device: { name: string; usableKwh: number } | null
  /** Woraus die Ersparnis des Speichers besteht (nur Beschriftung). */
  parts: { loadShift: boolean; peaks: boolean }
  /** Speicher: wovon die Ersparnis überwiegend kommt (Untertitel des Kapitels). */
  mainly: 'peaks' | 'loadShift' | 'both'
  /** Speicher: rechnet er sich ohne den Spitzen-Anteil nicht? */
  needsPeaks: boolean
}

/** Der blaue Kasten: zwei Hälften und eine Zeile, oder nur ein Satz. Beträge in ganzen Euro. */
export type BriefHero =
  /** PV-Anlage und Speicher: beide Rückzahlzeiten, darunter beide zusammen (Schritt 1). */
  | {
      kind: 'dual'
      pvYears: number
      storageYears: number
      storageAtLeast: boolean
      together: { eur: number; upperBound: boolean; years: number }
    }
  /** Eine Anschaffung: Rückzahlzeit und Ersparnis. */
  | {
      kind: 'payback'
      subject: 'pv' | 'storage'
      years: number
      savingEur: number
      upperBound: boolean
    }
  /**
   * Fall Speicher, wenn der Tarifwechsel (Jahreswert) mindestens so viel bringt wie der Speicher:
   * links beides zusammen, rechts die Rückzahlzeit des Speichers.
   */
  | {
      kind: 'split'
      totalEur: number
      tariffEur: number
      upperBound: boolean
      years: number
    }
  /** Geplante PV-Anlage ohne Preis. */
  | { kind: 'pv-open'; savingEur: number }
  /** Nur der Tarif; `measuredDays`: Betrag über so viele Tage statt pro Jahr. */
  | { kind: 'tariff'; eur: number; measuredDays: number | null; existingStorage: boolean }
  | { kind: 'none'; reason: 'cheap' | 'not-compared' | 'unknown-tariff' }

/** Der Tarifwechsel ohne Anschaffung: gezeigter Betrag und wohin. */
export type BriefTariff = {
  eur: number
  measuredDays: number | null
  /** `null` = Börsenpreis-Tarif, sonst der Lieferant des Festpreises. */
  supplier: string | null
  existingStorage: boolean
}

/** Ein Punkt in „Unser Vorschlag" — schon in der Reihenfolge, in der er steht. */
export type BriefProposal =
  | { kind: 'invoice' }
  | {
      kind: 'pv'
      action: 'build' | 'check' | 'quote'
      savingEur: number
      /** Ersparnis PV-Anlage zu Speicher, nur ab 1,5. */
      factor: number | null
      payback: BriefProposalPayback | null
    }
  | { kind: 'tariff'; tariff: BriefTariff }
  | {
      kind: 'storage'
      action: 'later' | 'with-pv' | 'plan' | 'check' | 'skip'
      /** Nur beim Hinweis neben einer PV-Anlage ohne Preis. */
      investEur: number | null
      payback: BriefProposalPayback | null
      needsPeaks: boolean
    }
  | { kind: 'stay-contract'; spotDearer: boolean }
  | { kind: 'stay-tariff' }
  /** Kein Tarif verglichen: weder Wechsel noch Bleiben ist belegt. */
  | { kind: 'compare-tariff' }

/** `withSubsidy`: erst mit Förderung innerhalb des Zeitraums — dann gilt die Zeit nach Förderung. */
export type BriefProposalPayback = { years: number; atLeast: boolean; withSubsidy: boolean }

export type BriefRingPart = { key: 'pv' | 'storage'; eur: number }

/** Ring der Gesamtanlage (Seite 3). */
export type BriefRing = { upperBound: boolean; totalEur: number; parts: BriefRingPart[] }

/** „Und ein Speicher?" neben der PV-Anlage. */
export type BriefStorageAside =
  | { kind: 'offer'; investEur: number; payback: BriefProposalPayback }
  | { kind: 'verdict' }

type ScenarioKey = Exclude<OutlookScenarioKey, 'unchanged'>

/** „Bezahlt nach, je nach Strompreis", vor Förderung: je Anlage eine Zeile, je Preisfall eine Spalte. */
export type BriefPriceTable = {
  descriptive: boolean
  rows: { kind: 'pv' | 'storage'; years: (number | null)[] }[]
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

export type BriefPeakMonth = {
  yearMonth: string
  /** 1–12. */
  month: number
  kw: number
  /** Was der Speicher unter die Schwelle dieses Monats drückt; 0 ohne Schwelle. */
  aboveKw: number
}

/** Höchste Viertelstunde je Monat — nur mit einer Gebühr für Stromspitzen. */
export type BriefPeaks = {
  months: BriefPeakMonth[]
  /** Mindestens ein Monat trägt einen Teil, den der Speicher abfängt. */
  hasAbove: boolean
  country?: Country
  fee: 'month' | 'year'
}

/** Der Speicher rechnet im Festpreis, ohne ihn wäre aber ein anderer Tarif günstiger. */
export type BriefFixedStorage = {
  /** Heutiger Tarif, neuer Preis des eigenen Vertrags oder Tarif eines anderen Lieferanten. */
  runsOn: 'today' | 'contract' | 'supplier'
  /** Name des Festpreis-Tarifs, in dem er läuft. */
  tariffName: string
  cheaper: { side: TariffSide; name: string }
  /** Er ist eine Anschaffung, nicht nur der Hinweis neben einer PV-Anlage ohne Preis. */
  purchase: boolean
}

export type CustomerBrief = {
  case: CustomerBriefCase
  customerName: string | null
  /** „netto" bzw. „inkl. 20 % USt" — aus `displayedPriceLabel`. */
  priceLabel: string
  privat: boolean
  basis: ExecutiveSummary['header']['basis']
  measuredDays: number
  horizonYears: number
  ratesAsOfDate: string | null
  hero: BriefHero
  costs: ReportCosts
  tariff: BriefTariff | null
  /** Der neue Preis des eigenen Vertrags ist einer der Wege. */
  ownContract: boolean
  /** Beginn des neuen Preises, wenn der eingetragene Name genau ein Datum nennt (`contractStartDateOf`). */
  contractStartDate: string | null
  proposals: BriefProposal[]
  /** Der vorgeschlagene Speicher rechnet sich nur am Börsenpreis, ohne ihn wäre ein Festpreis günstiger. */
  needsSpotTariff: boolean
  fixedStorage: BriefFixedStorage | null
  measure: BriefMeasure | null
  /** Fall beide: der Speicher (Kapitel 2); `measure` ist dann die PV-Anlage. */
  second: BriefMeasure | null
  /** „So kommt das Geld zurück"; `null`, wenn es länger als `PAYBACK_CHART_LIMIT_YEARS` dauert. */
  payback: BriefPaybackChart | null
  secondPayback: BriefPaybackChart | null
  /** Der Speicher, der neben einer PV-Anlage ohne Preis vorgeschlagen wird — keine Anschaffung dieses Berichts. */
  offered: BriefMeasure | null
  offeredPayback: BriefPaybackChart | null
  /** Beide Anlagen zusammen, auf der Basis des Endergebnisses. */
  totalPayback: BriefPaybackChart | null
  peaks: BriefPeaks | null
  ring: BriefRing | null
  storageAside: BriefStorageAside | null
  priceTable: BriefPriceTable | null
  steps: BriefSteps | null
  /** Die Rechnung hat mehr als Schritt 1: eigenes Kapitel mit Schritt-Tabelle. */
  detailed: boolean
}

export type BriefPaybackChart = {
  years: number
  paybackYears: number
  points: { year: number; eur: number }[]
}

/** Über dem Betrachtungszeitraum zeigt der Rückfluss höchstens eine so lange Rückzahlzeit. */
export const PAYBACK_CHART_LIMIT_YEARS = 18

const round = (eur: number) => Math.round(eur) + 0

/** „Das bleibt nach H Jahren": Ersparnis × Zeitraum − Investition, vor Förderung und Steuer. */
export const remainingOf = (m: BriefMeasure): number =>
  round(m.savingPerYearEur * m.horizonYears - m.investmentEur)

function pvMeasure(input: PdfReportInput, s: ExecutiveSummary): BriefMeasure | null {
  const pv = s.plannedPvFirst
  if (
    !pv ||
    pv.investmentEur === null ||
    pv.netInvestmentEur === null ||
    pv.amortizationYears === null
  )
    return null
  if (!(pv.investmentEur > 0)) return null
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
    shownSavingEur: round(pv.valueEur),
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
  if (!st) return null
  const entry = recommendedEntryOf(input.analysis)!
  if (!(entry.totalInvestment > 0)) return null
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
    shownSavingEur: round(st.savingPerYearEur),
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

/**
 * Der Tarifwechsel ohne Anschaffung. Über den gemessenen Zeitraum ist der Betrag der Unterschied der
 * zwei gezeigten Balken, sonst die Stufe des Wasserfalls.
 */
function tariffOf(s: ExecutiveSummary): BriefTariff | null {
  const saving = tariffSavingOf(s)
  const reference = s.ways.find((way) => way.id === (s.ownContract ? 'comparison' : 'today'))
  const existingStorage = s.variant === 'bestandsspeicher'
  if (!(saving > 0) || !reference) return null
  // Welcher Weg diese Ersparnis trägt: der, dessen Kosten um genau sie unter dem Bezug liegen.
  const target = s.ways
    .filter(
      (way) =>
        way.id === 'spot' ||
        (way.id === 'comparison' && !s.ownContract) ||
        (way.id === 'spot-storage' && existingStorage),
    )
    .map((way) => ({ way, off: Math.abs(reference.costPerYearEur - saving - way.costPerYearEur) }))
    .sort((a, b) => a.off - b.off)[0]?.way
  if (!target) return null
  const measured = s.header.basis === 'measured'
  const eur = measured
    ? round(reference.costPerYearEur) - round(target.costPerYearEur)
    : round(saving)
  if (eur <= 0) return null
  return {
    eur,
    measuredDays: measured ? s.header.measuredDays : null,
    supplier: target.id === 'comparison' ? target.supplier : null,
    existingStorage,
  }
}

function caseOf(
  s: ExecutiveSummary,
  pv: BriefMeasure | null,
  storage: BriefMeasure | null,
  tariff: BriefTariff | null,
): CustomerBriefCase {
  if (s.plannedPvFirst) return pv && storage ? 'both' : 'pv'
  if (storage) return 'storage'
  return tariff ? 'tariff' : 'none'
}

/**
 * Bringt der Tarifwechsel allein mindestens so viel wie der Speicher, ist er der grössere Vorteil
 * und gehört nach vorn — nur als Jahreswert, nie ein Betrag über N Tage neben einem pro Jahr.
 */
export function splitHeroApplies(
  c: CustomerBriefCase,
  measure: BriefMeasure | null,
  tariff: BriefTariff | null,
): boolean {
  return (
    c === 'storage' &&
    measure !== null &&
    tariff !== null &&
    tariff.measuredDays === null &&
    tariff.eur >= measure.shownSavingEur
  )
}

function heroOf(
  c: CustomerBriefCase,
  s: ExecutiveSummary,
  measure: BriefMeasure | null,
  second: BriefMeasure | null,
  tariff: BriefTariff | null,
): BriefHero {
  if (c === 'both' && measure && second) {
    return {
      kind: 'dual',
      pvYears: measure.grossPaybackYears,
      storageYears: second.grossPaybackYears,
      storageAtLeast: second.upperBound,
      together: {
        eur: measure.shownSavingEur + second.shownSavingEur,
        upperBound: second.upperBound,
        years: grossTotalOf([measure, second]),
      },
    }
  }
  if (measure && tariff && splitHeroApplies(c, measure, tariff)) {
    return {
      kind: 'split',
      totalEur: tariff.eur + measure.shownSavingEur,
      tariffEur: tariff.eur,
      upperBound: measure.upperBound,
      years: measure.grossPaybackYears,
    }
  }
  if (measure) {
    return {
      kind: 'payback',
      subject: measure.kind,
      years: measure.grossPaybackYears,
      savingEur: measure.shownSavingEur,
      upperBound: measure.upperBound,
    }
  }
  if (c === 'pv') return { kind: 'pv-open', savingEur: round(s.plannedPvFirst!.valueEur) }
  if (tariff) {
    return {
      kind: 'tariff',
      eur: tariff.eur,
      measuredDays: tariff.measuredDays,
      existingStorage: tariff.existingStorage,
    }
  }
  return {
    kind: 'none',
    reason:
      s.todayCostPerYearEur === null
        ? 'unknown-tariff'
        : s.ways.some((way) => way.id === 'comparison' || way.id === 'spot')
          ? 'cheap'
          : 'not-compared',
  }
}

/** Bis zum Horizont, bei längerer Rückzahlzeit zwei Jahre über sie hinaus. */
function chartYearsOf(paybackYears: number, horizonYears: number): number | null {
  if (paybackYears <= horizonYears) return horizonYears
  return paybackYears <= PAYBACK_CHART_LIMIT_YEARS ? Math.ceil(paybackYears) + 2 : null
}

/** Kumuliert = −Investition + Jahr × Ersparnis, vor Förderung und Steuer (Schritt 1). */
function paybackOf(measure: BriefMeasure): BriefPaybackChart | null {
  const years = chartYearsOf(measure.grossPaybackYears, measure.horizonYears)
  if (years === null) return null
  return {
    years,
    paybackYears: measure.grossPaybackYears,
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

/** Die höchste Viertelstunde je Monat; die Schwelle nur mit einem Speicher, der eine Anschaffung ist. */
function peaksOf(
  input: PdfReportInput,
  s: ExecutiveSummary,
  storage: BriefMeasure | null,
): BriefPeaks | null {
  if (!s.hasLeistungspreis) return null
  const months = monthlyPeaksOf(peakLoadProfileOf(input)).filter((m) => m.peak.ts !== null)
  if (months.length === 0) return null
  const yearly = effectiveBillingModel(s.billingModel ?? null) === 'annual_max'
  const trace = storage ? recommendedEntryOf(input.analysis)?.dispatchTrace : undefined
  const chrono = new Map((trace?.monthlyCapsChrono ?? []).map((m) => [m.yearMonth, m.capKw]))
  const capOf = (yearMonth: string) => (yearly ? trace?.capKwByPeriod[0] : chrono.get(yearMonth))
  const shown = months.map(({ yearMonth, month, peak }): BriefPeakMonth => {
    const cap = capOf(yearMonth)
    return {
      yearMonth,
      month,
      kw: peak.kw,
      aboveKw: cap === undefined ? 0 : Math.max(0, peak.kw - Math.max(0, cap)),
    }
  })
  return {
    months: shown,
    hasAbove: shown.some((m) => m.aboveKw > 0),
    ...(s.load.country ? { country: s.load.country } : {}),
    fee: yearly ? 'year' : 'month',
  }
}

/** Nur PV-Anlage und Speicher, neben der Strompreis-Tabelle — der Tarifwechsel ist nie Teil davon. */
function bothRingOf(pv: BriefMeasure, storage: BriefMeasure): BriefRing {
  const parts: BriefRingPart[] = [
    { key: 'pv', eur: pv.shownSavingEur },
    { key: 'storage', eur: storage.shownSavingEur },
  ]
  return {
    upperBound: storage.upperBound,
    totalEur: parts.reduce((sum, p) => sum + p.eur, 0),
    parts,
  }
}

const SCENARIOS: ScenarioKey[] = ['low', 'mid', 'high']

/** Die Preisfälle je Anlage — nur, wenn der Ausblick gewählt ist und für jede Anlage rechnet. */
function priceTableOf(input: PdfReportInput, measures: BriefMeasure[]): BriefPriceTable | null {
  if (measures.length === 0 || !hasOutlookChapter(input)) return null
  const { scenarios } = buildOutlookModel(input)!
  const rows = measures.map((m) => ({
    kind: m.kind,
    plants: SCENARIOS.map((key) => scenarios[key][m.kind]),
  }))
  if (rows.some((row) => row.plants.some((plant) => plant === null))) return null
  const energy = (key: ScenarioKey) => scenarios[key].rates.energy
  return {
    descriptive: energy('low') < 0 && energy('mid') > 0 && energy('high') > energy('mid'),
    rows: rows.map((row) => ({
      kind: row.kind,
      years: row.plants.map((plant) => plant!.amortizationYearsBeforeSubsidy),
    })),
  }
}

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
  const includes = taxed ? (anySubsidy ? 'subsidy-tax' : 'tax') : anySubsidy ? 'subsidy' : 'none'
  return {
    plants: measures.map((m) => m.kind),
    upperBound: measures.map((m) => m.upperBound),
    investment: measures.map((m) => m.shownInvestmentEur),
    saving: measures.map((m) => m.shownSavingEur),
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
      // Ohne Förderung und Steuer stehen die Beträge je Anlage daneben: ihre Summe gilt.
      netEur:
        includes === 'none'
          ? measures.reduce((sum, m) => sum + remainingOf(m), 0)
          : last.netSavingOverHorizon,
      upperBound: measures.some((m) => m.upperBound),
      horizonYears,
      includes,
    },
  }
}

/** Alle Anlagen zusammen auf der Basis des Endergebnisses; jeder Punkt ist das Netto bis zu diesem Jahr. */
export function resultPaybackOf(
  measures: BriefMeasure[],
  steps: BriefSteps,
): BriefPaybackChart | null {
  const years = chartYearsOf(steps.result.years, steps.result.horizonYears)
  if (years === null) return null
  const plants = measures.map((m) => ({
    basis: m.netInvestmentEur,
    savingPerYear: m.savingPerYearEur,
    tax: steps.tax ? m.tax : null,
  }))
  return {
    years,
    paybackYears: steps.result.years,
    points: Array.from({ length: years + 1 }, (_, year) => ({
      year,
      eur:
        year === 0
          ? -plants.reduce((sum, p) => sum + p.basis, 0)
          : year === steps.result.horizonYears && steps.result.includes === 'none'
            ? steps.result.netEur
            : combinedPayback(plants, year).netSavingOverHorizon,
    })),
  }
}

/** Unter diesem Faktor steht statt „X-mal so viel" die Rückzahlzeit. */
const MIN_FACTOR = 1.5

const proposalPaybackOf = (m: BriefMeasure): BriefProposalPayback => {
  const withSubsidy = m.hasSubsidy && m.grossPaybackYears > m.horizonYears
  return {
    years: withSubsidy ? m.paybackYears : m.grossPaybackYears,
    atLeast: m.upperBound,
    withSubsidy,
  }
}

function proposalsOf(
  s: ExecutiveSummary,
  c: CustomerBriefCase,
  hero: BriefHero,
  measures: BriefMeasure[],
  offered: BriefMeasure | null,
  tariff: BriefTariff | null,
  steps: BriefSteps | null,
  needsSpotTariff: boolean,
  /** Der Speicher ist eine Anschaffung und bleibt im Festpreis: kein Rat zum Tarif daneben. */
  storageKeepsTariff: boolean,
): BriefProposal[] {
  const pv = measures.find((m) => m.kind === 'pv') ?? null
  const storage = measures.find((m) => m.kind === 'storage') ?? null
  /** Bezahlt im letzten gerechneten Schritt innerhalb des Zeitraums? */
  const paysOff = (m: BriefMeasure) => {
    const last = steps!.tax?.payback ?? steps!.subsidy.payback ?? steps!.grossPayback
    return last.plants[measures.indexOf(m)]! <= m.horizonYears
  }
  const out: BriefProposal[] = []
  if (s.todayCostPerYearEur === null) out.push({ kind: 'invoice' })
  if (c === 'pv' || c === 'both') {
    const factor =
      pv && storage && storage.savingPerYearEur > 0
        ? pv.savingPerYearEur / storage.savingPerYearEur
        : null
    out.push({
      kind: 'pv',
      action: pv === null ? 'quote' : paysOff(pv) ? 'build' : 'check',
      savingEur: round(s.plannedPvFirst!.valueEur),
      factor: factor !== null && factor >= MIN_FACTOR ? factor : null,
      payback: pv ? proposalPaybackOf(pv) : null,
    })
  }
  if (tariff && !storageKeepsTariff) out.push({ kind: 'tariff', tariff })
  if (storage) {
    out.push({
      kind: 'storage',
      action:
        pv && storage.grossPaybackYears > pv.grossPaybackYears
          ? 'later'
          : !paysOff(storage)
            ? 'check'
            : pv
              ? 'with-pv'
              : 'plan',
      investEur: null,
      payback: proposalPaybackOf(storage),
      needsPeaks: storage.needsPeaks,
    })
  } else if (offered) {
    out.push({
      kind: 'storage',
      action: 'with-pv',
      investEur: offered.shownInvestmentEur,
      payback: proposalPaybackOf(offered),
      needsPeaks: offered.needsPeaks,
    })
  } else if (s.storageVerdict) {
    out.push({ kind: 'storage', action: 'skip', investEur: null, payback: null, needsPeaks: false })
  }
  if (needsSpotTariff || storageKeepsTariff) return out.slice(0, 3)
  if (s.ownContract && !tariff && s.todayCostPerYearEur !== null) {
    const cost = (id: string) => s.ways.find((way) => way.id === id)?.costPerYearEur
    const spot = cost('spot')
    const contract = cost('comparison')
    out.push({
      kind: 'stay-contract',
      spotDearer: spot !== undefined && contract !== undefined && spot > contract,
    })
  } else if (hero.kind === 'none' && hero.reason !== 'unknown-tariff') {
    out.push({ kind: hero.reason === 'cheap' ? 'stay-tariff' : 'compare-tariff' })
  }
  return out.slice(0, 3)
}

function fixedStorageOf(
  input: PdfReportInput,
  s: ExecutiveSummary,
  purchase: boolean,
): BriefFixedStorage | null {
  const side = s.storage?.fixedSide
  const cheaper = s.storage?.bestWithoutStorage
  if (!side || !cheaper || cheaper.side === side) return null
  return {
    runsOn: side === 'own' ? 'today' : s.ownContract ? 'contract' : 'supplier',
    tariffName: tariffSideName(input.analysis, side),
    cheaper,
    purchase,
  }
}

export function buildCustomerBrief(input: PdfReportInput): CustomerBrief {
  const s = buildExecutiveSummary(input)
  const pv = s.plannedPvFirst ? pvMeasure(input, s) : null
  const storage = storageMeasure(input, s)
  const tariff = tariffOf(s)
  const c = caseOf(s, pv, storage, tariff)
  const measure = c === 'pv' || c === 'both' ? pv : c === 'storage' ? storage : null
  const second = c === 'both' ? storage : null
  const measures = [measure, second].filter((m): m is BriefMeasure => m !== null)
  const purchase = measures.find((m) => m.kind === 'storage') ?? null
  const offered = c === 'pv' ? storage : null
  const privat = displayedPriceBasis(input.analysis) === 'gross'
  const steps = stepsOf(input, measures, privat)
  const priceTable = priceTableOf(input, measures)
  const fixedStorage =
    purchase || offered ? fixedStorageOf(input, s, purchase !== null) : null
  const storageKeepsTariff = fixedStorage?.purchase === true
  const hero = heroOf(c, s, measure, second, storageKeepsTariff ? null : tariff)
  const needsSpotTariff =
    (purchase ?? offered) !== null &&
    s.storage?.fixedSide === null &&
    s.storage.bestWithoutStorage !== null

  return {
    case: c,
    customerName: s.header.customerName,
    priceLabel: displayedPriceLabel(input.analysis),
    privat,
    basis: s.header.basis,
    measuredDays: s.header.measuredDays,
    horizonYears: input.analysis.assumptions.horizonYears,
    ratesAsOfDate: s.ratesAsOfDate ?? null,
    hero,
    costs: buildReportCosts(input, s, purchase !== null),
    tariff,
    ownContract: s.ownContract !== undefined,
    contractStartDate: contractStartDateOf(input.analysis.ownContractEnteredName),
    proposals: proposalsOf(
      s,
      c,
      hero,
      measures,
      offered,
      tariff,
      steps,
      needsSpotTariff,
      storageKeepsTariff,
    ),
    needsSpotTariff,
    fixedStorage,
    measure,
    second,
    payback: measure ? paybackOf(measure) : null,
    secondPayback: second ? paybackOf(second) : null,
    offered,
    offeredPayback: offered ? paybackOf(offered) : null,
    totalPayback: steps && measures.length > 1 ? resultPaybackOf(measures, steps) : null,
    peaks: peaksOf(input, s, purchase),
    ring: c === 'both' && priceTable ? bothRingOf(pv!, storage!) : null,
    storageAside: offered
      ? { kind: 'offer', investEur: offered.shownInvestmentEur, payback: proposalPaybackOf(offered) }
      : c === 'pv' && s.storageVerdict
        ? { kind: 'verdict' }
        : null,
    priceTable,
    steps,
    detailed:
      steps !== null &&
      (c === 'both' ||
        steps.tax !== null ||
        steps.subsidy.payback !== null ||
        steps.note !== null ||
        priceTable !== null),
  }
}
