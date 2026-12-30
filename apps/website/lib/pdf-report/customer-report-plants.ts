import { localMonthIndex } from '@/lib/local-time'
import { storageEconomicsOf, tariffSideName, type TariffSide } from '@/lib/storage-economics'
import type { BriefMeasure, CustomerBrief } from './customer-brief'
import type { ExecutiveSummary } from './executive-summary'
import { amortizationYearsOf, annualCatalogEntriesOf, headlineStorageOf } from './headline-storage'
import { plannedPvYearOf } from './planned-pv'
import { recommendedEntryOf } from './summary'
import type { PdfReportInput } from './types'

/**
 * Die Kapitel „Ihre PV-Anlage" und „Ihr Batteriespeicher" als Daten. Kennzahlen kommen aus der
 * Anlage der Kurzfassung (`BriefMeasure`), alles Übrige steht unverändert im Ergebnis.
 */

/** Ein Posten in ganzen Euro. */
export type ReportAmount<K extends string> = { key: K; eur: number }

const round = (eur: number) => Math.round(eur) + 0
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

/** Ganze Euro, die `totalEur` ergeben; der Rundungsrest gehört zum grössten Betrag. */
export function roundedTo(values: number[], totalEur: number): number[] {
  const shown = values.map(round)
  if (shown.length === 0) return shown
  const sizes = shown.map(Math.abs)
  shown[sizes.indexOf(Math.max(...sizes))]! += totalEur - sum(shown)
  return shown
}

/** Die Posten einer Tabelle in ganzen Euro; Zeilen mit 0 € entfallen. */
export function shownPartsOf<K extends string>(
  parts: { key: K; eur: number }[],
  totalEur: number,
): ReportAmount<K>[] {
  const kept = parts.filter((part) => round(part.eur) !== 0)
  const shown = roundedTo(
    kept.map((part) => part.eur),
    totalEur,
  )
  return kept.map((part, i) => ({ key: part.key, eur: shown[i]! }))
}

/** Rückzahlzeit im letzten gerechneten Schritt dieser Anlage; `null` = nur Schritt 1. */
export type ReportLastStep = { years: number; subsidy: boolean; tax: boolean }

export function lastStepOf(b: CustomerBrief, kind: BriefMeasure['kind']): ReportLastStep | null {
  // Der Speicher neben einer PV-Anlage ohne Preis steht in keiner Schritt-Tabelle.
  if (kind === 'storage' && b.offered) {
    const { hasSubsidy: subsidy, taxEffect, paybackYears } = b.offered
    if (taxEffect && !b.privat) {
      return { years: taxEffect.amortizationYearsAfterTax, subsidy, tax: true }
    }
    return subsidy ? { years: paybackYears, subsidy, tax: false } : null
  }
  const st = b.steps
  const i = st?.plants.indexOf(kind) ?? -1
  if (!st || i < 0) return null
  const subsidy = st.subsidy.values[i] !== null
  if (st.tax) return { years: st.tax.payback.plants[i]!, subsidy, tax: true }
  return subsidy ? { years: st.subsidy.payback!.plants[i]!, subsidy, tax: false } : null
}

// ── Ihre PV-Anlage ──────────────────────────────────────────────────────────────────────────────

export type ReportPvPart = 'energy' | 'grid' | 'levies' | 'feed-in'

export type ReportPvMonth = {
  /** 1–12. */
  month: number
  ownKwh: number
  gridKwh: number
}

/** „Was darf die Anlage kosten?": Ersparnis × Jahre, je kWp abgerundet. */
export type ReportPvLimit = { years: number; priceEur: number; perKwpEur: number | null }

export type ReportPv = {
  atContractPrice: boolean
  lastStep: ReportLastStep | null
  generationKwh: number
  /** Anteil am Verbrauch (0–1); `null`, wenn der Verbrauch zum Zeitraum fehlt. */
  coverage: number | null
  /** Anteil der Erzeugung, den der Kunde selbst verbraucht (0–1). */
  selfShare: number
  months: ReportPvMonth[]
  parts: ReportAmount<ReportPvPart>[]
  savingEur: number
  /** Was eine selbst verbrauchte Kilowattstunde spart. */
  centPerKwh: number | null
  weather: { from: number; to: number } | null
  locationName: string | null
  spreadPercent: number | null
  /** Nur ohne Preis: Nennleistung (falls bekannt) und die Höchstpreise. */
  open: { kwp: number | null; limits: ReportPvLimit[] } | null
}

/** Rückzahlzeiten der Höchstpreise als Anteil des Betrachtungszeitraums. */
const LIMIT_SHARES = [0.6, 0.8, 1]

export function pvLimitsOf(
  savingEur: number,
  horizonYears: number,
  kwp: number | null,
): ReportPvLimit[] {
  const years = LIMIT_SHARES.map((share) => Math.max(1, Math.round(share * horizonYears)))
  return [...new Set(years)].map((y) => ({
    years: y,
    priceEur: savingEur * y,
    perKwpEur: kwp === null ? null : Math.floor((savingEur * y) / kwp),
  }))
}

/**
 * Eigener PV-Strom und Netzbezug je Kalendermonat. Kommt ein Kalendermonat zweimal vor (Messung
 * beginnt mitten im Monat), zählt er zusammen; die Reihenfolge ist die des ersten Auftretens.
 */
export function pvMonthsOf(input: PdfReportInput): ReportPvMonth[] {
  const { readings, intervalMinutes, timezoneMeta } = input.loadProfile
  const byMonth = new Map<number, ReportPvMonth>()
  const at = (month: number) => {
    const found = byMonth.get(month) ?? { month, ownKwh: 0, gridKwh: 0 }
    byMonth.set(month, found)
    return found
  }
  for (const { ts, gridPowerKw } of readings) {
    at(localMonthIndex(Date.parse(ts), timezoneMeta) + 1).gridKwh +=
      (Math.max(0, gridPowerKw) * intervalMinutes) / 60
  }
  for (const m of input.analysis.plannedPvValue?.months ?? []) {
    at(m.month).ownKwh += m.selfConsumptionKwh
  }
  return [...byMonth.values()]
}

export function reportPvOf(
  input: PdfReportInput,
  b: CustomerBrief,
  measure: BriefMeasure | null,
  consumptionKwh: number | null,
): ReportPv | null {
  const pv = input.analysis.plannedPvValue
  const year = plannedPvYearOf(input.analysis)
  if (!pv?.annual || !year) return null
  // Ohne Preis gibt es keine Anschaffung, aber dieselbe Ersparnis.
  const saving = measure
    ? { shownEur: measure.shownSavingEur, rawEur: measure.savingPerYearEur }
    : b.hero.kind === 'pv-open'
      ? { shownEur: b.hero.savingEur, rawEur: year.rawValueEur }
      : null
  if (!saving) return null
  const components = year.atContractPrice
    ? pv.annualAtContractPrice!.valueComponents
    : pv.annualValueComponents
  if (!components) return null
  const { generationKwh, selfConsumptionKwh } = pv.annual
  const estimate = input.estimatedPv
  const kwp = input.pvPeakPowerKwp ?? estimate?.totalPeakPowerKwp ?? null
  const knownKwp = kwp !== null && kwp > 0 ? kwp : null
  return {
    atContractPrice: year.atContractPrice,
    lastStep: lastStepOf(b, 'pv'),
    generationKwh,
    coverage: consumptionKwh ? selfConsumptionKwh / consumptionKwh : null,
    selfShare: generationKwh > 0 ? selfConsumptionKwh / generationKwh : 1,
    months: pvMonthsOf(input),
    parts: shownPartsOf(
      [
        { key: 'energy', eur: components.energyPartPerYear },
        { key: 'grid', eur: components.gridPartPerYear },
        { key: 'levies', eur: components.leviesPartPerYear },
        { key: 'feed-in', eur: components.feedInPartPerYear },
      ],
      saving.shownEur,
    ),
    savingEur: saving.shownEur,
    centPerKwh:
      selfConsumptionKwh > 0
        ? ((saving.rawEur - components.feedInPartPerYear) / selfConsumptionKwh) * 100
        : null,
    weather: estimate?.weatherYears ?? null,
    locationName: estimate?.locationName || null,
    spreadPercent: estimate?.spread?.spreadPercent ?? null,
    open: measure
      ? null
      : { kwp: knownKwp, limits: pvLimitsOf(saving.shownEur, b.horizonYears, knownKwp) },
  }
}

// ── Ihr Batteriespeicher ────────────────────────────────────────────────────────────────────────

export type ReportStorageCost = 'device' | 'inverter' | 'foundation' | 'installation'
/** `charging`: günstiger laden, mehr eigener PV-Strom oder (negativ) der Verlust beim Laden. */
export type ReportStorageBenefit = 'peaks' | 'charging' | 'tariff-gap'

export type ReportDevice = {
  id: string
  name: string
  kwh: number
  investmentEur: number
  savingEur: number
  paybackYears: number
  /** Ersparnis × Zeitraum − Investition, vor Förderung (ganze Euro). */
  remainingEur: number
}

export type ReportStorage = {
  lastStep: ReportLastStep | null
  device: { kwh: number; kw: number }
  costs: ReportAmount<ReportStorageCost>[]
  investmentEur: number
  benefits: ReportAmount<ReportStorageBenefit>[]
  savingEur: number
  /** Läuft der Speicher am Börsenpreis, und gibt es eine PV-Anlage (geplant oder vorhanden)? */
  atSpotPrice: boolean
  withPv: boolean
  /** Der Tarif, dessen Mehrkosten in `tariff-gap` stehen. */
  gapTariff: { side: TariffSide; name: string } | null
  /** Empfohlenes Gerät zuerst, dann die drei mit dem höchsten Betrag, der bleibt; `null` unter zwei. */
  comparison: {
    checked: number
    paid: number
    /** Mindestens eine gezeigte Ersparnis enthält Spitzen und ist ein Höchstwert. */
    upperBound: boolean
    devices: ReportDevice[]
  } | null
  /** Ein kleineres gezeigtes Gerät, das schneller bezahlt ist und weniger bringt. */
  smaller: { kwh: number; years: number } | null
  /** Preisstand und angenommene Wirkungsgrade; `null` ohne Katalogangaben. */
  catalog: {
    priceAsOf: string | null
    assumedEfficiency: 'all' | 'others' | 'recommended' | 'some' | null
  } | null
}

const OTHERS_SHOWN = 3
/** Gezeigte Jahre (eine Nachkommastelle). */
const shownYears = (years: number) => Math.round(years * 10) / 10

export function reportStorageOf(
  input: PdfReportInput,
  b: CustomerBrief,
  s: ExecutiveSummary,
  measure: BriefMeasure | null,
): ReportStorage | null {
  const { analysis } = input
  const entry = recommendedEntryOf(analysis)
  if (!measure || !entry || !s.storage) return null
  const { battery } = entry
  const peaks = round(s.storage.peakEur)
  const { tariffGapEur, path, basis } = headlineStorageOf(analysis, entry, input)
  const gap = round(tariffGapEur)
  // Der Rundungsrest gehört hier zum Laden, ohne diese Zeile zu den Spitzen.
  const rest = measure.shownSavingEur - peaks - gap
  const charging = round(s.storage.loadShiftEur) === 0 ? 0 : rest
  const benefits: ReportAmount<ReportStorageBenefit>[] = [
    { key: 'peaks', eur: charging === 0 ? peaks + rest : peaks },
    { key: 'charging', eur: charging },
    { key: 'tariff-gap', eur: gap },
  ]

  const annualEntries = annualCatalogEntriesOf(analysis)
  // Jahreszahl ohne Jahreswerte je Gerät (ältere Ergebnisse): kein Vergleich auf zwei Grundlagen.
  const comparable = annualEntries !== null || basis !== 'annual'
  const all = (annualEntries ?? analysis.perBattery).map((e): ReportDevice => ({
    id: e.battery.id,
    name: e.battery.name,
    kwh: e.battery.usableCapacityKwh,
    investmentEur: round(e.totalInvestment),
    savingEur: round(e.totalSavingPerYear),
    paybackYears: amortizationYearsOf(e.totalInvestment, e.totalSavingPerYear),
    remainingEur: round(e.totalSavingPerYear * measure.horizonYears - e.totalInvestment),
  }))
  const recommended = all.find((device) => device.id === battery.id)
  const devices =
    all.length < 2 || !recommended || !comparable
      ? []
      : [
          recommended,
          ...all
            .filter((device) => device !== recommended)
            .sort((x, y) => y.remainingEur - x.remainingEur)
            .slice(0, OTHERS_SHOWN),
        ]
  const upperBound = analysis.perBattery.some(
    (e) =>
      devices.some((device) => device.id === e.battery.id) &&
      storageEconomicsOf(analysis, e).peakEur > 0,
  )
  const smaller = devices
    .filter(
      (device) =>
        Math.round(device.kwh) < Math.round(recommended!.kwh) &&
        device.remainingEur < recommended!.remainingEur &&
        shownYears(device.paybackYears) < shownYears(recommended!.paybackYears),
    )
    .sort((x, y) => x.paybackYears - y.paybackYears)[0]

  return {
    lastStep: lastStepOf(b, 'storage'),
    device: { kwh: battery.usableCapacityKwh, kw: battery.maxPowerKw },
    // Dieselben Bedingungen wie die Kostenzeilen in `recommendation.ts`.
    costs: shownPartsOf(
      [
        { key: 'device', eur: battery.usableCapacityKwh * battery.pricePerKwh },
        { key: 'inverter', eur: battery.inverterIncluded ? 0 : (battery.extraInverterCost ?? 0) },
        { key: 'foundation', eur: battery.requiresFoundation ? (battery.foundationCost ?? 0) : 0 },
        { key: 'installation', eur: battery.installationCost ?? 0 },
      ],
      measure.shownInvestmentEur,
    ),
    investmentEur: measure.shownInvestmentEur,
    benefits: benefits.filter((part) => part.eur !== 0),
    savingEur: measure.shownSavingEur,
    atSpotPrice: s.ways.some((way) => way.id === 'spot-storage'),
    withPv: analysis.costsIncludePlannedPv === true || input.hasPv === true,
    gapTariff:
      gap !== 0 && path ? { side: path.side, name: tariffSideName(analysis, path.side) } : null,
    comparison:
      devices.length > 0
        ? {
            checked: all.length,
            paid: all.filter((device) => device.remainingEur >= 0).length,
            upperBound,
            devices,
          }
        : null,
    smaller: smaller ? { kwh: smaller.kwh, years: smaller.paybackYears } : null,
    catalog: catalogOf(input, battery.id, devices),
  }
}

function catalogOf(
  input: PdfReportInput,
  recommendedId: string,
  devices: ReportDevice[],
): ReportStorage['catalog'] {
  const meta = input.batteryCatalogMeta
  if (!meta) return null
  const assumed = (id: string) => meta[id]?.rteSource === 'annahme'
  const own = assumed(recommendedId)
  const others = devices.filter((device) => device.id !== recommendedId)
  const assumedOthers = others.filter((device) => assumed(device.id)).length
  return {
    priceAsOf: meta[recommendedId]?.priceAsOf ?? null,
    assumedEfficiency: own
      ? assumedOthers === 0
        ? 'recommended'
        : assumedOthers === others.length
          ? 'all'
          : 'some'
      : assumedOthers > 0
        ? 'others'
        : null,
  }
}
