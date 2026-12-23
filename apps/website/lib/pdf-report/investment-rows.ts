import type {
  AnalysisSubsidyProgram,
  AnalysisTaxAssumptions,
  BatteryRoiEntry,
  BatteryTaxEffect,
} from 'shared'

import { formatEur } from '@/lib/format'
import type { IfbEffect } from '@/lib/ifb-effect'
import {
  displayedInvestmentOf,
  hasEnteredSubsidy,
  NET_INVESTMENT_AFTER_SUBSIDY_LABEL,
  SUBSIDY_CAP_LABEL,
  taxEffectNoteOf,
  TAX_EFFECT_TITLE,
  taxEffectLines,
} from '@/lib/report-copy'
import type { ReportRow, ReportSubBlock } from './statement'

/** Zeile „Gesamtinvestition" — geteilt mit Weg 4 im Wege-Kapitel (`ways.ts`), damit beide wortgleich bleiben. */
export function totalInvestmentRow(entry: BatteryRoiEntry): ReportRow {
  return { label: 'Gesamtinvestition', value: formatEur(entry.totalInvestment), tone: 'neutral', total: true }
}

/**
 * Förderzeilen (je Programm eine) und Nettoinvestition danach — nur bei eingetragener Förderung,
 * sonst keine Zeile. `programs` aus `assumptions.subsidyPrograms`.
 */
export function subsidyRows(
  entry: BatteryRoiEntry,
  programs: readonly AnalysisSubsidyProgram[] | undefined,
): ReportRow[] {
  if (!hasEnteredSubsidy(entry)) return []
  const shown = displayedInvestmentOf(entry, programs)
  return [
    ...shown.lines.map(
      (line): ReportRow => ({ label: line.label, value: formatEur(-line.amountEur), tone: 'neutral' }),
    ),
    ...(shown.capEur > 0
      ? [{ label: SUBSIDY_CAP_LABEL, value: formatEur(shown.capEur), tone: 'neutral' as const }]
      : []),
    {
      label: NET_INVESTMENT_AFTER_SUBSIDY_LABEL,
      value: formatEur(shown.netEur),
      tone: 'neutral',
      total: true,
    },
  ]
}

/** Zeile „Netto über N Jahre" — geteilt mit Weg 4 im Wege-Kapitel (`ways.ts`). */
export function netOverHorizonRow(
  entry: Pick<BatteryRoiEntry, 'netSavingOverHorizon'>,
  horizonYears: number,
): ReportRow {
  return {
    label: `Netto über ${horizonYears} Jahre`,
    value: formatEur(entry.netSavingOverHorizon),
    /* Vorzeichenbewusst: ein Gerät, das sich im Betrachtungszeitraum nicht einspielt, darf nicht
       grün dastehen — dieselbe Regel wie `deltaRow` in `summary.ts`. */
    tone: entry.netSavingOverHorizon < 0 ? 'warning' : 'positive',
    total: true,
  }
}

/** Der Steuerblock als eigener Zeilenblock — nur, wo die Steuerwirkung gerechnet ist. */
export function taxEffectBlock(
  taxEffect: BatteryTaxEffect | undefined,
  tax: AnalysisTaxAssumptions | undefined,
  horizonYears: number,
  ifb?: IfbEffect | null,
  title: string = TAX_EFFECT_TITLE,
): ReportSubBlock | null {
  if (taxEffect === undefined || tax === undefined) return null
  return {
    title,
    rows: taxEffectLines(taxEffect, tax, horizonYears, ifb).map((line) => ({
      label: line.label,
      value: line.value,
      tone: line.total ? (line.negative ? 'warning' : 'positive') : 'neutral',
      total: line.total,
    })),
    note: taxEffectNoteOf(ifb),
  }
}
