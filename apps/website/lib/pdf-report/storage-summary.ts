import { effectiveBillingModel, type BatteryRoiEntry, type MonthlyTariffComparison } from 'shared'

import { formatEur, formatYears } from '@/lib/format'
import { isOwnContract } from '@/lib/own-contract'
import { dynamicTariffHintKind, dynamicTariffOf, loadControlValueOf } from '@/lib/report-copy'
import {
  isPlainDynamic,
  tariffGapLabel,
  tariffSideName,
} from '@/lib/storage-economics'
import { totalInvestmentRow } from './investment-rows'
import type { ReportRow, ReportStatement } from './statement'
import { measureWaysOf, recommendedEntryOf, summaryWaysOf } from './summary'
import type { AnnualScenarioPvInput } from './annual-scenario'
import { headlineStorageOf } from './headline-storage'
import type { PdfReportAnalysis } from './types'
import { buildWaysChapter } from './ways'
import { TIER_CHANGE_SHARE_LABEL, tierChangesWithStorage } from './tier-change'

export const STORAGE_SUMMARY_ID = 'storage_result'

/**
 * Zusammenfassung — was der empfohlene Speicher zusätzlich bringt. Nur, wo Weg 5 im Wege-Kapitel
 * steht (dieselbe Bedingung wie Seite 7) und Seite 8 dieses Gerät aufschlüsselt; jede Zahl ist die
 * der Seiten 7–9, hier nur neu zusammengestellt.
 */
/** Das Gerät des Blocks samt Monatsvergleich — `null`, wo der Block entfällt. Auch „Unser Vorschlag" liest hier. */
export function storageSummarySource(
  analysis: PdfReportAnalysis,
): { entry: BatteryRoiEntry; comparison: MonthlyTariffComparison } | null {
  const ways = buildWaysChapter(analysis)
  if (!ways?.statements.some((statement) => statement.id === 'ways_peak_shaving')) return null
  // Im Bestandsfall gibt es keinen empfohlenen Speicher, mit Tarif-Hinweis kein Gerät auf Seite 8.
  if (analysis.existingBatteryAnalysis || dynamicTariffHintKind(analysis)) return null
  const entry = recommendedEntryOf(analysis)
  const comparison =
    analysis.tariffOptimization?.computable === true
      ? analysis.tariffOptimization.monthlyComparison
      : undefined
  return entry && comparison ? { entry, comparison } : null
}

export function buildStorageSummary(
  analysis: PdfReportAnalysis,
  pv?: AnnualScenarioPvInput,
): ReportStatement | null {
  const source = storageSummarySource(analysis)
  if (!source) return null
  const { entry, comparison } = source

  const control = loadControlValueOf(entry, comparison)
  const headline = headlineStorageOf(analysis, entry, pv)
  const annualized = control.annualizedEur !== null
  const path = headline.path
  const fixed = path?.kind === 'fixed'
  // Im Festpreis ist der gemessene Anteil der des Festpreis-Laufs, nicht der Abstand der Börsentarif-Wege.
  const measuredEur = fixed
    ? headline.ladesteuerungEur / entry.annualizationFactor
    : control.overCoveredDaysEur
  const gapEur = Math.round(headline.tariffGapEur)
  const row = (label: string, value: string, extra: Partial<ReportRow> = {}): ReportRow => ({
    label,
    value,
    tone: 'neutral',
    ...extra,
  })

  const summaryWays = summaryWaysOf(analysis)
  const tariffSwitch =
    summaryWays && measureWaysOf(summaryWays).find((way) => way.id === 'tariff_switch')
  const days = control.coveredDays
  const tierChange = tierChangesWithStorage(analysis.current, entry)
  const annualMax = effectiveBillingModel(analysis.assumptions.billingModel) === 'annual_max'

  return {
    id: STORAGE_SUMMARY_ID,
    title: 'Was der empfohlene Speicher zusätzlich bringt',
    amount: null,
    rows: [
      row(entry.battery.name, totalInvestmentRow(entry).value, { hint: 'Gesamtinvestition' }),
      row(
        fixed
          ? `Speicher im Festpreis (${tariffSideName(analysis, path.side)})`
          : `Ladesteuerung (${dynamicTariffOf(analysis).name})`,
        formatEur(headline.ladesteuerungEur), {
        ...(annualized
          ? {
              hint: `hochgerechnet aus ${days} gemessenen Tagen; gemessen ${formatEur(measuredEur)}`,
            }
          : {}),
      }),
      row(
        tierChange ? TIER_CHANGE_SHARE_LABEL : 'Kappung der Lastspitzen',
        formatEur(headline.spitzenEur),
      ),
      ...(path && gapEur !== 0 ? [row(tariffGapLabel(analysis, path), formatEur(gapEur))] : []),
      row('Zusammen pro Jahr', formatEur(headline.savingPerYearEur), {
        hint: 'Beträge gerundet',
        total: true,
      }),
      row('Amortisation', formatYears(headline.amortizationYears)),
    ],
    body:
      (path && !isPlainDynamic(path)
        ? `Gerechnet ${isOwnContract(analysis) && analysis.costsIncludePlannedPv ? 'mit der geplanten PV und ' : ''}gegen den günstigsten Weg ohne Speicher (${tariffSideName(analysis, path.best.side)}). `
        : tariffSwitch && tariffSwitch.eur > 0
        ? `Der Tarifwechsel (${formatEur(tariffSwitch.eur)} über die ${summaryWays!.coveredDays} ` +
          'gemessenen Tage) ' +
          'wirkt auch ohne Speicher und ist in diesen Zahlen nicht enthalten. '
        : '') +
      `Vorausberechnung, keine Zusage: Der ${tierChange ? 'Anteil aus Kappung und Stufenwechsel' : 'Kappungs-Anteil'} ist eine Obergrenze, weil er voraussetzt, ` +
      `dass der Speicher ${annualMax ? 'die Jahresspitze' : 'jede Monatsspitze'} rechtzeitig kennt` +
      (annualized
        ? `; der ${fixed ? 'Anteil des Speichers im Festpreis' : 'Ladesteuerungs-Anteil'} ist auf ein Jahr hochgerechnet.`
        : '.'),
  }
}
