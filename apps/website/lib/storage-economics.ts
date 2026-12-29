import { calculateRoi } from 'engine'
import type {
  AnalysisResult,
  BatteryRoiEntry,
  FixedTariffSide,
  RecommendedFixedPath,
  StoragePathFields,
} from 'shared'

import { isOwnContract, OWN_CONTRACT_NEW_PRICE } from '@/lib/own-contract'
import { currentTariffLabel, dynamicTariffOf } from '@/lib/report-copy'

export type TariffSide = FixedTariffSide | 'dynamic'

/** Auf welchem Tarif ein Gerät gerechnet ist, und der günstigste Weg ohne Speicher. Jahreskosten ohne Leistungspreis. */
export type StoragePath = {
  kind: 'dynamic' | 'fixed'
  /** Der Tarif des gewählten Pfads. */
  side: TariffSide
  best: { side: TariffSide; costPerYearEur: number }
  /** Kosten auf dem Tarif des Pfads, ohne und mit Speicher (mit: nach Energie-Anteil und Kappung). */
  costWithoutStorageEur: number
  costWithStorageEur: number
}

export type StorageEconomics = {
  basis: 'annual' | 'linear'
  savingPerYearEur: number
  amortizationYears: number
  netSavingOverHorizonEur: number
  /** Die Anteile des Speichers auf dem Tarif des Pfads. */
  energyEur: number
  peakEur: number
  /** Um so viel ist der Tarif des Pfads ohne Speicher teurer als der günstigste Weg (≤ 0). `energy + peak + gap = saving`. */
  tariffGapEur: number
  /** `null` ohne Pfadwahl (kein dynamischer Tarif gerechnet, älteres Ergebnis). */
  path: StoragePath | null
}

type EconomicsAnalysis = Pick<AnalysisResult, 'annualScenario' | 'existingBatteryAnalysis'>

/**
 * DIE Auswahl der Speicher-Zahlen: Ersparnis, Amortisation und Netto eines Katalog-Geräts gegen den
 * günstigsten Weg OHNE Speicher. Im Jahresfall alles aus `annualScenario` (`devices` steht nur, wenn
 * das Jahreskapitel steht), sonst alles aus dem gemessenen Lauf; ohne Pfadfelder die bisherigen Zahlen.
 */
export function storageEconomicsOf(
  analysis: EconomicsAnalysis,
  entry: BatteryRoiEntry,
): StorageEconomics {
  const device = annualDeviceOf(analysis, entry.battery.id)
  // Gerundet wie die Zeilen des Jahreskapitels, damit die Vorderseite dieselbe Summe zeigt.
  if (device) {
    return pathEconomics(
      'annual',
      device,
      Math.round(device.energySavingPerYear),
      Math.round(Math.max(0, device.peakShavingSavingEur)),
    )
  }
  const peakEur = entry.leistungspreisSavingPerYear + (entry.eagDemandSavingPerYear ?? 0)
  if (hasPath(entry)) return pathEconomics('linear', entry, entry.energySavingPerYear, peakEur)
  return {
    basis: 'linear',
    savingPerYearEur: entry.totalSavingPerYear,
    amortizationYears: entry.amortizationYears,
    netSavingOverHorizonEur: entry.netSavingOverHorizon,
    energyEur: entry.energySavingPerYear,
    peakEur,
    tariffGapEur: 0,
    path: null,
  }
}

const hasPath = <T extends Partial<StoragePathFields>>(
  fields: T,
): fields is T & StoragePathFields => fields.storagePath !== undefined

function annualDeviceOf(analysis: EconomicsAnalysis, batteryId: string) {
  if (analysis.existingBatteryAnalysis) return undefined
  const device = analysis.annualScenario?.devices?.find((d) => d.batteryId === batteryId)
  return device && hasPath(device) ? device : undefined
}

function pathEconomics(
  basis: StorageEconomics['basis'],
  fields: StoragePathFields,
  energyEur: number,
  peakEur: number,
): StorageEconomics {
  const side: TariffSide = fields.storagePath === 'fixed' ? fields.fixedTariffSide! : 'dynamic'
  const { bestWithoutStorage: best, savingVsBestWithoutStoragePerYear: savingPerYearEur } = fields
  // Derselbe Tarif auf beiden Seiten: exakt 0, kein Rundungsrest.
  const tariffGapEur = side === best.side ? 0 : savingPerYearEur - energyEur - peakEur
  return {
    basis,
    savingPerYearEur,
    amortizationYears: fields.amortizationVsBestYears,
    netSavingOverHorizonEur: fields.netVsBestOverHorizon,
    energyEur,
    peakEur,
    tariffGapEur,
    path: {
      kind: fields.storagePath,
      side,
      best,
      costWithoutStorageEur: best.costPerYearEur - tariffGapEur,
      costWithStorageEur: best.costPerYearEur - savingPerYearEur,
    },
  }
}

/** Das empfohlene Gerät am günstigeren Festpreis — aus demselben Lauf wie seine Speicher-Zahlen. */
export function recommendedFixedPathOf(
  analysis: EconomicsAnalysis & Pick<AnalysisResult, 'recommendation' | 'recommendedFixedPath'>,
): RecommendedFixedPath | undefined {
  const id = analysis.recommendation?.batteryId
  const annual = id !== undefined && annualDeviceOf(analysis, id) !== undefined
  const fixed = annual
    ? analysis.annualScenario?.recommendedFixedPath
    : analysis.recommendedFixedPath
  return fixed?.batteryId === id ? fixed : undefined
}

/**
 * ROI eines Geräts mit einer anderen Jahres-Ersparnis: dieselbe Engine-Funktion, die bereits
 * abgezogene Förderung reist als Festbetrag, die Steuerannahmen aus `assumptions.tax`.
 */
export function roiWithSaving(
  assumptions: Pick<AnalysisResult['assumptions'], 'tax' | 'horizonYears'>,
  entry: BatteryRoiEntry,
  savingPerYear: number,
) {
  const tax = assumptions.tax
  return calculateRoi(entry.battery, savingPerYear, assumptions.horizonYears, {
    fixedSubsidyEur: entry.subsidyAmount,
    ...(tax === undefined
      ? {}
      : {
          taxRatePercent: tax.taxRatePercent,
          investitionsfreibetragPercent: tax.investitionsfreibetragPercent ?? undefined,
          depreciationYears: tax.depreciationYears ?? undefined,
        }),
  })
}

type DisplayAnalysis = EconomicsAnalysis &
  Pick<AnalysisResult, 'perBattery' | 'recommendation' | 'assumptions'>

/**
 * Das Ergebnis mit den Speicher-Zahlen aus `storageEconomicsOf` in den Gesamtfeldern jedes
 * Katalog-Geräts. Genau einmal am Eingang von PDF und Bildschirm-Report: danach zeigt jeder Leser
 * von `totalSavingPerYear`, `amortizationYears`, `netSavingOverHorizon` und `taxEffect` dieselbe
 * Grösse. NUR für die Darstellung. Ohne Pfadfelder unverändert dasselbe Objekt.
 */
export function analysisWithStorageEconomics<T extends DisplayAnalysis>(analysis: T): T {
  const perBattery = analysis.perBattery.map((entry) => entryWithEconomics(analysis, entry))
  if (perBattery.every((entry, i) => entry === analysis.perBattery[i])) return analysis
  const id = analysis.recommendation?.batteryId
  const top = perBattery.find((entry) => entry.battery.id === id)
  return {
    ...analysis,
    perBattery,
    recommendation:
      analysis.recommendation && top
        ? {
            ...analysis.recommendation,
            rationale: {
              ...analysis.recommendation.rationale,
              totalSavingPerYear: top.totalSavingPerYear,
              amortizationYears: top.amortizationYears,
              netSavingOverHorizon: top.netSavingOverHorizon,
            },
          }
        : analysis.recommendation,
  }
}

function entryWithEconomics(analysis: DisplayAnalysis, entry: BatteryRoiEntry): BatteryRoiEntry {
  const economics = storageEconomicsOf(analysis, entry)
  // Derselbe Lauf und derselbe Tarif ohne Speicher: die Zahlen der Engine gelten schon.
  if (!economics.path || (economics.basis === 'linear' && economics.tariffGapEur === 0))
    return entry
  const annual = annualDeviceOf(analysis, entry.battery.id)
  return {
    ...entry,
    // Im Jahresfall auch der Pfad des Jahreslaufs — Texte verzweigen am Eintrag.
    ...(annual && {
      storagePath: annual.storagePath,
      fixedTariffSide: annual.fixedTariffSide,
      bestWithoutStorage: annual.bestWithoutStorage,
      savingVsBestWithoutStoragePerYear: annual.savingVsBestWithoutStoragePerYear,
      amortizationVsBestYears: annual.amortizationVsBestYears,
      netVsBestOverHorizon: annual.netVsBestOverHorizon,
    }),
    totalSavingPerYear: economics.savingPerYearEur,
    amortizationYears: economics.amortizationYears,
    netSavingOverHorizon: economics.netSavingOverHorizonEur,
    ...(entry.taxEffect === undefined
      ? {}
      : {
          taxEffect: roiWithSaving(analysis.assumptions, entry, economics.savingPerYearEur)
            .taxEffect,
        }),
  }
}

type NamedAnalysis = Pick<AnalysisResult, 'tariffOptimization' | 'assumptions'> & {
  costsIncludePlannedPv?: boolean
}

/** Name eines Tarifs im Report; der Vergleichstarif mit Lieferant, sonst als „Ihr Vergleichstarif". */
export function tariffSideName(analysis: NamedAnalysis, side: TariffSide): string {
  if (side === 'own') {
    return currentTariffLabel(analysis.costsIncludePlannedPv === true, isOwnContract(analysis))
  }
  if (side === 'dynamic') return dynamicTariffOf(analysis).name
  return analysis.tariffOptimization?.monthlyComparison?.comparisonSupplier ?? 'Ihr Vergleichstarif'
}

/** Derselbe Tarif als Satzglied im Nominativ: der eigene Vertrag heisst im Fliesstext anders als in Klammern. */
export function tariffSideSubject(analysis: NamedAnalysis, side: TariffSide): string {
  return side === 'comparison' && isOwnContract(analysis)
    ? OWN_CONTRACT_NEW_PRICE
    : tariffSideName(analysis, side)
}

/** Ist der günstigste Weg ohne Speicher derselbe Börsentarif wie mit Speicher? Dann gilt der bisherige Wortlaut. */
export const isPlainDynamic = (path: StoragePath | null): boolean =>
  !path || (path.kind === 'dynamic' && path.best.side === 'dynamic')

/** „gegenüber dem günstigsten Weg ohne Speicher (…)" — leer, wo der bisherige Wortlaut gilt. */
export function againstBestText(analysis: NamedAnalysis, path: StoragePath | null): string {
  if (!path || isPlainDynamic(path)) return ''
  return `gegenüber dem günstigsten Weg ohne Speicher (${tariffSideName(analysis, path.best.side)})`
}

/** Beschriftung des Tarifunterschieds in einer Aufschlüsselung — die Zeile, mit der die Anteile aufgehen. */
export function tariffGapLabel(analysis: NamedAnalysis, path: StoragePath): string {
  return `Tarifunterschied ohne Speicher: ${tariffSideName(analysis, path.side)} statt ${tariffSideName(analysis, path.best.side)}`
}

/** Läuft der EMPFOHLENE Speicher im Festpreis? Dessen Tarifname, sonst `null` (auch beim Bestandsspeicher). */
export function fixedStorageTariffName(
  analysis: NamedAnalysis & Pick<AnalysisResult, 'perBattery' | 'recommendation' | 'existingBatteryAnalysis'>,
): string | null {
  if (analysis.existingBatteryAnalysis) return null
  const id = analysis.recommendation?.batteryId
  const entry = analysis.perBattery.find((e) => e.battery.id === id)
  return entry?.storagePath === 'fixed' ? tariffSideName(analysis, entry.fixedTariffSide!) : null
}

/** Statt des Werts der Ladesteuerung und des Ladepreises, wenn der empfohlene Speicher im Festpreis läuft. */
export function fixedStorageNote(hasPv?: boolean): string {
  return (
    'Im Festpreis lohnt Laden nach Börsenpreis nicht; der Speicher arbeitet für die Spitzen' +
    (hasPv === false ? '.' : ' und für PV-Überschuss.')
  )
}

/** Der Methodik-Absatz zur Pfadwahl — nur, wo sie gerechnet ist. */
export const STORAGE_PATH_METHOD_TITLE = 'Welcher Tarif zum Speicher gerechnet ist'
export const storagePathMethodBody = (ownContract: boolean): string =>
  `Für jedes Gerät zählt der günstigere von zwei Wegen: der Speicher im Festpreis (${
    ownContract
      ? `${OWN_CONTRACT_NEW_PRICE}; der heutige Preis zählt nicht, weil er nicht weiter gilt`
      : 'Ihr heutiger Tarif oder Ihr Vergleichstarif'
  }) oder am Börsenpreis` +
  ' mit Ladesteuerung. Ersparnis, Amortisation und ' +
  'Netto-Ersparnis eines Geräts sind gegen den günstigsten Weg ohne Speicher gerechnet, nicht gegen ' +
  'denselben Tarif ohne Speicher: was ein Tarifwechsel allein bringt, wird dem Speicher nicht zugerechnet.'

/** Beim Bestandsspeicher geht es um Zusatzgeräte — die kennen keine Pfadwahl. */
export const hasStoragePathChoice = (
  analysis: Pick<AnalysisResult, 'perBattery' | 'existingBatteryAnalysis'>,
): boolean =>
  !analysis.existingBatteryAnalysis &&
  analysis.perBattery.some((entry) => entry.storagePath !== undefined)
