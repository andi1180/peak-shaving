import type { BatteryResultEntry, BatteryRoiEntry, BatteryTaxEffect } from 'shared'

import { ifbEffectOf, type IfbEffect } from '@/lib/ifb-effect'
import { loadControlValueOf } from '@/lib/report-copy'
import { roiWithSaving, storageEconomicsOf, type StoragePath } from '@/lib/storage-economics'
import {
  annualDeviceSavingEur,
  annualScenarioSavingsOf,
  type AnnualScenarioPvInput,
} from './annual-scenario'
import { SHOW_ANNUAL_SCENARIO_CHAPTER } from './report-flags'
import type { PdfReportAnalysis } from './types'
import { peakShavingSavingOf } from './ways'

/**
 * Die Speicher-Hauptzahl des Reports: Ersparnis pro Jahr, Amortisation und Netto über den Horizont
 * des gezeigten Geräts. Steht das Jahreskapitel im Report und rechnet es mit diesem Gerät, ist sie
 * dessen Speicher-Anteil („Davon durch den Speicher"), sonst die lineare Hochrechnung der Engine.
 * Jede Stelle, die eine dieser Zahlen zeigt, nimmt sie von hier — zwei Zahlen für dieselbe Sache
 * in einem Dokument sind der Fehler, den diese Datei verhindert. Mit Pfadfeldern im Ergebnis gelten
 * die Zahlen gegen den günstigsten Weg ohne Speicher (`storageEconomicsOf`).
 */
export type HeadlineStorage = {
  basis: 'annual' | 'linear'
  savingPerYearEur: number
  amortizationYears: number
  netSavingOverHorizonEur: number
  /** Energie-Anteil: unter dem dynamischen Tarif die Ladesteuerung, im Festpreis der Speicher dort. */
  ladesteuerungEur: number
  spitzenEur: number
  /** Mehrkosten des Pfad-Tarifs gegenüber dem günstigsten Weg ohne Speicher (≤ 0). */
  tariffGapEur: number
  /** `null` ohne Pfadwahl im Ergebnis. */
  path: StoragePath | null
}

/** Ohne `pv` ist die Bedingung des Jahreskapitels nicht prüfbar — dann gilt `linear`. */
export function headlineStorageOf(
  analysis: PdfReportAnalysis,
  entry: BatteryRoiEntry,
  pv?: AnnualScenarioPvInput,
): HeadlineStorage {
  const economics = storageEconomicsOf(analysis, entry)
  if (economics.path) {
    return {
      basis: economics.basis,
      savingPerYearEur: economics.savingPerYearEur,
      amortizationYears: economics.amortizationYears,
      netSavingOverHorizonEur: economics.netSavingOverHorizonEur,
      ladesteuerungEur: economics.energyEur,
      spitzenEur: economics.peakEur,
      tariffGapEur: economics.tariffGapEur,
      path: economics.path,
    }
  }

  const annual = annualFor(analysis, entry, pv)
  if (annual) {
    const saving = annual.controlEur + annual.peakEur
    return {
      basis: 'annual',
      savingPerYearEur: saving,
      amortizationYears: amortizationYearsOf(entry.netInvestment, saving),
      netSavingOverHorizonEur: saving * analysis.assumptions.horizonYears - entry.netInvestment,
      ladesteuerungEur: annual.controlEur,
      spitzenEur: annual.peakEur,
      tariffGapEur: 0,
      path: null,
    }
  }

  return {
    basis: 'linear',
    savingPerYearEur: entry.totalSavingPerYear,
    amortizationYears: entry.amortizationYears,
    netSavingOverHorizonEur: entry.netSavingOverHorizon,
    ladesteuerungEur: headlineLoadControlEur(analysis, entry, pv),
    spitzenEur: peakShavingSavingOf(analysis),
    tariffGapEur: 0,
    path: null,
  }
}

/** Der Ladesteuerungs-Anteil allein — auch für einen Bestandsspeicher, der keine ROI-Felder trägt. */
export function headlineLoadControlEur(
  analysis: PdfReportAnalysis,
  entry: BatteryResultEntry,
  pv?: AnnualScenarioPvInput,
): number {
  const annual = annualFor(analysis, entry, pv)
  if (annual) return annual.controlEur
  const comparison =
    analysis.tariffOptimization?.computable === true
      ? analysis.tariffOptimization.monthlyComparison
      : undefined
  const control = loadControlValueOf(entry, comparison)
  return control.annualizedEur ?? control.overCoveredDaysEur
}

function annualFor(
  analysis: PdfReportAnalysis,
  entry: Pick<BatteryResultEntry, 'battery'>,
  pv: AnnualScenarioPvInput | undefined,
) {
  const annual = pv && SHOW_ANNUAL_SCENARIO_CHAPTER ? annualScenarioSavingsOf(analysis, pv) : null
  return annual && annual.scenario.device?.batteryId === entry.battery.id ? annual : null
}

/**
 * Derselbe Eintrag mit den Zahlen der Speicher-Hauptzahl in den Gesamtfeldern — für Leser, die einen
 * ganzen Eintrag nehmen (Kostenkurve, Urteil neben den Kopfzahlen).
 */
export function headlineEntryOf(
  analysis: PdfReportAnalysis,
  entry: BatteryRoiEntry,
  pv?: AnnualScenarioPvInput,
): BatteryRoiEntry {
  const headline = headlineStorageOf(analysis, entry, pv)
  if (headline.basis === 'linear' && !headline.path) return entry
  return {
    ...entry,
    totalSavingPerYear: headline.savingPerYearEur,
    amortizationYears: headline.amortizationYears,
    netSavingOverHorizon: headline.netSavingOverHorizonEur,
  }
}

/** Dieselbe Rechnung wie `calculateAmortizationYears` in `engine/src/roi/roi.ts` (dort nicht exportiert). */
export function amortizationYearsOf(netInvestment: number, savingPerYear: number): number {
  if (netInvestment <= 0) return 0
  if (savingPerYear <= 0) return Infinity
  return netInvestment / savingPerYear
}

/**
 * Die Steuerwirkung des Steuerblocks, gerechnet mit der Ersparnis der Überschrift. Ist das die Ersparnis
 * des Eintrags, gilt die Zahl der Engine unverändert; sonst läuft dieselbe Engine-Funktion mit ihr.
 */
export function taxEffectOf(
  analysis: PdfReportAnalysis,
  entry: BatteryRoiEntry,
  headline: HeadlineStorage,
): BatteryTaxEffect | undefined {
  if (
    headline.savingPerYearEur === entry.totalSavingPerYear ||
    analysis.assumptions.tax === undefined ||
    entry.taxEffect === undefined
  ) {
    return entry.taxEffect
  }
  return roiWithSaving(analysis.assumptions, entry, headline.savingPerYearEur).taxEffect ?? entry.taxEffect
}

/**
 * Die Katalog-Geräte auf Jahresbasis, in der Reihung des Jahreslaufs — `null` ohne Jahresreihung
 * (`annualScenario.devices` steht nur, wenn das Jahreskapitel steht). Für „Speichergrösse und
 * Gerätewahl": Kurve, Tabelle, Abstand und Nach-Steuer-Satz auf derselben Basis wie die Empfehlung.
 */
export function annualCatalogEntriesOf(analysis: PdfReportAnalysis): BatteryRoiEntry[] | null {
  const scenario = analysis.annualScenario
  if (!scenario?.devices || analysis.existingBatteryAnalysis) return null
  if (scenario.device?.batteryId !== analysis.recommendation?.batteryId) return null
  return scenario.devices.flatMap((device) => {
    const entry = analysis.perBattery.find((p) => p.battery.id === device.batteryId)
    if (!entry) return []
    const economics = storageEconomicsOf(analysis, entry)
    const saving = economics.path
      ? economics.savingPerYearEur
      : annualDeviceSavingEur(scenario, device.batteryId)
    if (saving === null) return []
    return [{ ...entry, ...roiWithSaving(analysis.assumptions, entry, saving), totalSavingPerYear: saving }]
  })
}

/** Die IFB-Wirkung zum Steuerblock — dieselbe Ersparnis-Basis wie `taxEffectOf`. */
export function ifbEffectForHeadline(
  analysis: PdfReportAnalysis,
  entry: BatteryRoiEntry,
  headline: HeadlineStorage,
): IfbEffect | null {
  return ifbEffectOf(
    entry,
    analysis.assumptions.tax,
    analysis.assumptions.horizonYears,
    headline.savingPerYearEur,
  )
}
