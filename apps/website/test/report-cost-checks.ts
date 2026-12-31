import { contractChangeWithoutPvOf } from '@/lib/own-contract'
import { buildCustomerBrief } from '@/lib/pdf-report/customer-brief'
import { buildReportContext } from '@/lib/pdf-report/context'
import { buildOutlookModel } from '@/lib/pdf-report/outlook-model'
import { fixedStorageWayOf, buildReportSummary } from '@/lib/pdf-report/summary'
import type { PdfReportInput } from '@/lib/pdf-report/types'
import { buildWaysChapter } from '@/lib/pdf-report/ways'

/** Ganze Euro aus einem gezeigten Betrag („-€ 3.572"). */
export const eurOf = (text: string): number => {
  const match = /(-?)€\s?([\d.]+)/.exec(text)!
  return (match[1] ? -1 : 1) * Number(match[2]!.replace(/\./g, ''))
}

/** Was der volle Report an Kostenständen zeigt; `null`, wo er es nicht zeigt. */
export type ShownCosts = {
  /** „Ihre Stromkosten heute" in der Zusammenfassung. */
  today: { eur: number; caption: string } | null
  /** Änderung durch den neuen Vertragspreis ohne geplante PV. */
  contractChangeEur: number | null
  /** Linke Kopfzahl der Zusammenfassung und ihre Zeilen. */
  summary: { labels: string[]; chain: number[] } | null
  /** Kostenzeilen des Speichers im Festpreis bis zur Summe, und was danach steht. */
  storage: { labels: string[]; values: number[]; afterTotal: string[] } | null
  outlookYear1: { withoutEur: number; withEur: number } | null
}

export function shownCostsOf(input: PdfReportInput): ShownCosts {
  const context = buildReportContext(input)
  const kpi = buildReportSummary(input, context).kpis.find((k) => k.id === 'cost_today')
  const staged = input.analysis.costsIncludePlannedPv && context.costs?.waterfall
  const rows = buildWaysChapter(input.analysis, input, false, context.costs)?.statements.find(
    (s) => s.id === 'ways_fixed_storage',
  )?.rows
  const total = rows?.findIndex((row) => row.label.startsWith('Kosten mit Speicher')) ?? -1
  const change = contractChangeWithoutPvOf(input.analysis)
  const year1 = buildOutlookModel(input)?.scenarios.unchanged.years[0]
  return {
    today: kpi ? { eur: eurOf(kpi.value), caption: kpi.caption[1] } : null,
    contractChangeEur: change === null ? null : Math.round(change),
    summary:
      staged && kpi
        ? {
            labels: kpi.breakdown!.map((row) => row.label),
            chain: [eurOf(kpi.value), ...kpi.breakdown!.map((row) => eurOf(row.value))],
          }
        : null,
    storage: rows
      ? {
          labels: rows.slice(0, total + 1).map((row) => row.label),
          values: rows.slice(0, total + 1).map((row) => eurOf(row.value)),
          afterTotal: rows.slice(total + 1).map((row) => row.label),
        }
      : null,
    outlookYear1: year1 ? { withoutEur: year1.withoutEur, withEur: year1.withEur } : null,
  }
}

/** Jeder gezeigte Kostenstand gegen das Kostenmodell; leer = alles stimmt. */
export function reportCostErrors(input: PdfReportInput, shown = shownCostsOf(input)): string[] {
  const errors: string[] = []
  const check = (label: string, a: number, b: number, tolerance = 0) => {
    if (Math.abs(a - b) > tolerance) errors.push(`${label}: ${a} ≠ ${b}`)
  }
  const { costs, executiveSummary } = buildReportContext(input)
  const waterfall = costs!.waterfall
  const levels = waterfall?.stages.reduce<number[]>(
    (all, stage) => [...all, all.at(-1)! - stage.shownEur],
    [waterfall.startShownEur],
  )

  // Ohne Jahreswert daneben (Bestandsspeicher mit Teiljahr) bleiben es die gemessenen Tage ohne Gebühr.
  const yearly =
    input.analysis.costsIncludePlannedPv ||
    !executiveSummary!.simple ||
    executiveSummary!.header.basis === 'annual'
  if (shown.today && waterfall && costs!.peakFeeIncluded && yearly) {
    check('Zusammenfassung heute = Vorderseite', shown.today.eur, waterfall.startShownEur)
  }
  if (shown.today?.caption.includes('mit Spitzengebühr') && !(waterfall && yearly)) {
    errors.push('Zusammenfassung heute mit Spitzengebühr ohne Jahreswert')
  }

  if (shown.contractChangeEur !== null && waterfall) {
    const stage = waterfall.stages.find((s) => s.id === 'contract')
    check('Vertragspreis = Stufe „contract"', shown.contractChangeEur, stage?.shownEur ?? 0)
    const { annualAtContractPrice, measured } = input.analysis.plannedPvValue!
    const comparison = executiveSummary!.ways.find((way) => way.id === 'comparison')!.costPerYearEur
    check(
      'heute ohne PV − Änderung − PV-Wert = neuer Preis mit PV',
      measured.withoutPvEur - shown.contractChangeEur - annualAtContractPrice!.valueEur,
      comparison,
      1,
    )
  }

  if (shown.summary && levels) {
    shown.summary.chain.forEach((eur, i) => check(`Zusammenfassung Stand ${i}`, eur, levels[i]!))
    const brief = buildCustomerBrief(input).costs.waterfall
    const ids = (w: typeof brief) => w?.stages.map((s) => s.id).join()
    if (brief && ids(brief) === ids(waterfall)) {
      check('Zusammenfassung = Kurzfassung', shown.summary.chain.at(-1)!, brief.endShownEur)
    }
  }

  if (shown.storage) {
    const { labels, values, afterTotal } = shown.storage
    const peakInside = labels.slice(1, -1).some((label) => label.includes('(Obergrenze)'))
    const withFee = labels[0]!.includes('mit Spitzengebühr')
    if (peakInside && !withFee) errors.push('Kappung von Kosten ohne Spitzengebühr abgezogen')
    if (labels[0]!.split(',')[1] !== labels.at(-1)!.split(',')[1]) errors.push('Zusatz der Kostenzeilen')
    if (withFee && afterTotal.some((label) => label.includes('(Obergrenze)'))) errors.push('Kappung doppelt')
    check('Tabelle geht auf', values.slice(0, -1).reduce((a, b) => a + b, 0), values.at(-1)!)
    if (withFee) {
      check('Speicher-Tabelle = Endstand', values.at(-1)!, waterfall!.endShownEur)
      const { costWithoutStoragePerYearEur } = fixedStorageWayOf(input.analysis)!.yearly
      check('Kosten ohne Speicher', values[0]!, costWithoutStoragePerYearEur + costs!.peakFeeEur, 1)
    }
  }

  // Der Ausblick rechnet ab dem neuen Vertragspreis ohne PV; ohne eigenen Vertrag ab „heute ohne PV".
  if (shown.outlookYear1 && shown.summary) {
    const contract = waterfall!.stages[0]!.id === 'contract'
    check('Ausblick Jahr 1 ohne Maßnahmen', shown.outlookYear1.withoutEur, shown.summary.chain[contract ? 1 : 0]!, 1)
    check('Ausblick Jahr 1 mit Maßnahmen', shown.outlookYear1.withEur, shown.summary.chain.at(-1)!, 1)
  }
  return errors
}
