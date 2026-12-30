import { displayedPriceLabel, reportSectionEnabled, type OutlookValueKey } from 'shared'

import { ratesAsOfShortSentence } from '@/lib/rates-as-of-copy'
import { formatDateOnly, formatEur, formatYears } from '@/lib/format'
import { OWN_CONTRACT_NEW_PRICE_DATIVE } from '@/lib/own-contract'
import { hasDemandChargeComponent } from '@/lib/report-copy'
import {
  buildOutlookModel,
  OUTLOOK_SCENARIO_KEYS,
  type OutlookModel,
  type OutlookScenario,
  type OutlookScenarioKey,
} from './outlook-model'
import type { ReportTable, ReportTableRow } from './statement'
import type { PdfReportInput } from './types'

/** Baustein „Ausblick" (Standard aus): Texte, Tabelle und Diagrammdaten aus `outlook-model.ts`. */
export const OUTLOOK_TABLE_ID = 'outlook'

export const OUTLOOK_SCENARIO_LABELS: Record<OutlookScenarioKey, string> = {
  unchanged: 'Preise unverändert',
  low: 'Niedrig',
  mid: 'Mittel',
  high: 'Hoch',
}

export type OutlookChartPanel = {
  key: Exclude<OutlookScenarioKey, 'unchanged'>
  title: string
  subtitle: string
  highlighted: boolean
  withoutEur: number[]
  withEur: number[]
}

export type OutlookChapter = {
  summary: string
  panels: OutlookChartPanel[]
  chartCaption: string
  table: ReportTable
  reasons: ReportTable
  reasonsNote: string | null
  notes: string
}

/** Gewählt UND rechenbar. */
export function hasOutlookChapter(input: PdfReportInput): boolean {
  return (
    reportSectionEnabled(input.optionalSections, OUTLOOK_TABLE_ID) &&
    buildOutlookChapter(input) !== null
  )
}

const percentFormat = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 })
/** „+2 %", „−2 %", „0 %" — Anteil pro Jahr. */
export function signedPercent(share: number): string {
  const value = Math.round(share * 1000) / 10
  if (value === 0) return '0 %'
  return `${value > 0 ? '+' : '−'}${percentFormat.format(Math.abs(value))} %`
}

/** Darüber steht keine Jahreszahl mehr, auch nicht bei „nicht bis Jahr 40". */
export const OUTLOOK_AMORTIZATION_SHOWN_YEARS = 20

export const amortizationText = (years: number | null): string =>
  years === null || years > OUTLOOK_AMORTIZATION_SHOWN_YEARS
    ? `über ${OUTLOOK_AMORTIZATION_SHOWN_YEARS} Jahre`
    : formatYears(years)

/** „a", „a und b", „a, b und c". */
const listOf = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} und ${items.at(-1)}`

export type OutlookNetPart = { kind: 'pv' | 'storage' | 'tariff'; netEur: number }

const PART_SUBJECT: Record<OutlookNetPart['kind'], string> = {
  pv: 'Die PV-Anlage',
  storage: 'Der Speicher',
  tariff: 'Die Tarifwahl',
}
const PART_INVESTMENT: Record<OutlookNetPart['kind'], string | null> = {
  pv: 'ihrer Investition',
  storage: 'seiner Investition',
  tariff: null,
}

/** Die Netto-Sätze der Einleitung; jede Maßnahme mit negativem Netto wird genannt, auch bei positiver Summe. */
export function netSentences(
  parts: OutlookNetPart[],
  totalNetEur: number,
  horizonYears: number,
  investments: number,
): string[] {
  const h = horizonYears
  const net = Math.round(totalNetEur)
  const what = investments > 1 ? 'der Investitionen' : 'der Investition'
  if (parts.length <= 1) {
    return [
      net >= 0
        ? `Über ${h} Jahre bleiben nach Abzug ${what} rund ${formatEur(net)}.`
        : `Über ${h} Jahre rechnet sich das in diesem Szenario nicht: nach Abzug ${what} fehlen rund ${formatEur(-net)}.`,
    ]
  }
  const rounded = parts.map((part) => ({ ...part, net: Math.round(part.netEur) }))
  const losing = rounded.filter((part) => part.net < 0)
  const gaining = rounded.filter((part) => part.net >= 0)
  if (net >= 0) {
    return [
      `Über ${h} Jahre bleiben nach Abzug ${what} rund ${formatEur(net)}.`,
      ...losing.map(
        (part) =>
          `${PART_SUBJECT[part.kind]} für sich rechnet sich dabei nicht: Es fehlen rund ${formatEur(-part.net)}.`,
      ),
    ]
  }
  return [
    ...losing.map(
      (part) =>
        `${PART_SUBJECT[part.kind]} rechnet sich in diesem Szenario über ${h} Jahre nicht: Es fehlen rund ${formatEur(-part.net)}.`,
    ),
    ...gaining.map((part) => {
      const investment = PART_INVESTMENT[part.kind]
      return `${PART_SUBJECT[part.kind]} allein bringt ${investment ? `nach Abzug ${investment} ` : ''}rund ${formatEur(part.net)}.`
    }),
    `Zusammen fehlen nach Abzug ${what} rund ${formatEur(-net)}.`,
  ]
}

function summaryOf(model: OutlookModel, price: string, hasDemandCharge: boolean): string {
  const mid = model.scenarios.mid
  const first = mid.years[0]!
  const last = mid.years.at(-1)!
  const h = model.horizonYears
  const measures = [
    ...(model.hasPv ? ['der geplanten PV-Anlage'] : []),
    ...(model.hasStorage ? ['dem Speicher'] : []),
    ...(model.hasTariff ? ['der Tarifwahl'] : []),
  ]
  const sentences = [
    `Im mittleren Szenario (Energiepreis ${signedPercent(mid.rates.energy)}, Netzentgelt ` +
      `${signedPercent(mid.rates.grid)} pro Jahr) liegen Ihre Stromkosten im Jahr ${h} bei rund ` +
      `${formatEur(last.withoutEur)} ohne Maßnahmen und bei rund ${formatEur(last.withEur)} mit ` +
      `${listOf(measures)} (${price}).`,
    `Im ersten Jahr sind es rund ${formatEur(first.withoutEur)} ohne und rund ` +
      `${formatEur(first.withEur)} mit Maßnahmen.` +
      (hasDemandCharge ? ' Der Leistungspreis ist hier eingerechnet, anders als bei den Tarifvergleichen davor.' : ''),
  ]
  const investments = (model.hasPv ? 1 : 0) + (model.hasStorage ? 1 : 0)
  if (mid.totalNetEur !== null) {
    const parts: OutlookNetPart[] = [
      ...(mid.pv ? [{ kind: 'pv' as const, netEur: mid.pv.netEur }] : []),
      ...(mid.storage ? [{ kind: 'storage' as const, netEur: mid.storage.netEur }] : []),
      ...(mid.tariff ? [{ kind: 'tariff' as const, netEur: mid.tariff.netEur }] : []),
    ]
    sentences.push(...netSentences(parts, mid.totalNetEur, h, investments))
  } else if (mid.storage) {
    const net = Math.round(mid.storage.netEur)
    sentences.push(
      net >= 0
        ? `Der Speicher allein bringt über ${h} Jahre nach Abzug seiner Investition rund ${formatEur(net)}.`
        : `Der Speicher rechnet sich in diesem Szenario über ${h} Jahre nicht: nach Abzug seiner Investition fehlen rund ${formatEur(-net)}.`,
    )
  }
  if (model.ownContract) {
    sentences.push(
      `Gerechnet ist ab ${OWN_CONTRACT_NEW_PRICE_DATIVE}` +
        (model.hasPv ? '; auch der Wert der PV startet mit diesem Preis.' : '.'),
    )
  }
  return sentences.join(' ')
}

function tableOf(model: OutlookModel): ReportTable {
  const h = model.horizonYears
  const scenarios = OUTLOOK_SCENARIO_KEYS.map((key) => model.scenarios[key])
  const row = (
    key: string,
    label: string,
    cell: (s: OutlookScenario) => string,
    extra: Partial<ReportTableRow> = {},
  ): ReportTableRow => ({ key, cells: [label, ...scenarios.map(cell)], ...extra })

  const first = model.scenarios.mid
  const rows: ReportTableRow[] = [
    row('energy', 'Energiepreis pro Jahr', (s) => signedPercent(s.rates.energy)),
    row('grid', 'Netzentgelt pro Jahr', (s) => signedPercent(s.rates.grid)),
    row('without', `Stromkosten ohne Maßnahmen, Jahr ${h}`, (s) =>
      formatEur(s.years.at(-1)!.withoutEur),
    ),
    row('with', `Stromkosten mit Maßnahmen, Jahr ${h}`, (s) => formatEur(s.years.at(-1)!.withEur)),
    ...(first.pv
      ? [
          row('pv_amortization', 'Amortisation PV', (s) =>
            amortizationText(s.pv!.amortizationYears),
          ),
        ]
      : []),
    ...(first.storage
      ? [
          row('storage_amortization', 'Amortisation Speicher', (s) =>
            amortizationText(s.storage!.amortizationYears),
          ),
        ]
      : []),
    ...(first.pv
      ? [row('pv_net', `Netto über ${h} Jahre: PV`, (s) => formatEur(s.pv!.netEur))]
      : []),
    ...(first.storage
      ? [row('storage_net', `Netto über ${h} Jahre: Speicher`, (s) => formatEur(s.storage!.netEur))]
      : []),
    ...(first.tariff
      ? [row('tariff_net', `Netto über ${h} Jahre: Tarifwahl`, (s) => formatEur(s.tariff!.netEur))]
      : []),
  ]
  const parts = [first.pv, first.storage, first.tariff].filter(Boolean).length
  if (first.totalNetEur !== null && parts > 1) {
    rows.push(
      row('total_net', `Netto über ${h} Jahre: zusammen`, (s) => formatEur(s.totalNetEur!), {
        total: true,
      }),
    )
  }
  return {
    columns: [
      { label: '', width: 2.4 },
      ...OUTLOOK_SCENARIO_KEYS.map((key) => ({
        label: OUTLOOK_SCENARIO_LABELS[key],
        width: 1,
        align: 'right' as const,
      })),
    ],
    rows,
  }
}

const VALUE_LABELS: Record<OutlookValueKey, string> = {
  energyLow: 'Energiepreis, niedrig',
  energyMid: 'Energiepreis, mittel',
  energyHigh: 'Energiepreis, hoch',
  gridLow: 'Netzentgelt, niedrig',
  gridMid: 'Netzentgelt, mittel',
  gridHigh: 'Netzentgelt, hoch',
  agingPv: 'Alterung PV',
  agingStorage: 'Alterung Speicher',
}

function reasonsOf(model: OutlookModel): ReportTable {
  const keys: OutlookValueKey[] = [
    'energyLow',
    'energyMid',
    'energyHigh',
    'gridLow',
    'gridMid',
    'gridHigh',
    ...(model.hasPv ? (['agingPv'] as const) : []),
    ...(model.hasStorage ? (['agingStorage'] as const) : []),
  ]
  return {
    columns: [
      { label: 'Wert', width: 1.5 },
      { label: 'pro Jahr', width: 0.9, align: 'right' },
      { label: 'Einordnung', width: 1.4 },
      { label: 'Begründung', width: 4.6 },
    ],
    rows: keys.map((key) => {
      const value = model.assumptions.values[key]
      const aging = key === 'agingPv' || key === 'agingStorage'
      const rate = aging
        ? `−${percentFormat.format(value.percentPerYear)} %`
        : signedPercent(value.percentPerYear / 100)
      const kind =
        value.origin === 'project'
          ? 'Angabe für Ihr Projekt'
          : value.basis === 'sourced'
            ? 'belegt'
            : 'unsere Annahme'
      return { key, cells: [VALUE_LABELS[key], rate, kind, value.reason] }
    }),
  }
}

function notesOf(model: OutlookModel, input: PdfReportInput): string {
  const { analysis } = input
  const entry = analysis.perBattery.find((e) => e.battery.id === analysis.recommendation?.batteryId)
  const aging = [
    model.hasPv ? 'der PV-Anlage' : null,
    model.hasStorage ? 'des Speichers' : null,
  ].filter((item): item is string => item !== null)
  return [
    'Szenarien, keine Vorhersage.',
    'Jahr 1 entspricht den Zahlen dieses Reports, Änderungen gelten ab Jahr 2.',
    ratesAsOfShortSentence(analysis),
    `„${OUTLOOK_SCENARIO_LABELS.unchanged}" rechnet ohne Alterung ${listOf(aging)}.`,
    'Abgaben bleiben gleich.',
    'Die Einspeisevergütung steigt nicht; sie sinkt mit, wenn der Energiepreis sinkt.',
    ...(model.hasStorage ? ['Der Speicher fährt jedes Jahr wie im ersten.'] : []),
    ...(model.storagePath === 'dynamic'
      ? ['Beim dynamischen Tarif steigt der Vorteil der Ladesteuerung nicht mit dem Preisniveau.']
      : []),
    ...(entry?.taxEffect !== undefined ? ['Alle Beträge vor Steuern.'] : []),
  ]
    .filter((sentence): sentence is string => sentence !== null)
    .join(' ')
}

/** Das Kapitel unabhängig von der Auswahl; `null`, wenn das Modell nicht rechenbar ist. */
export function buildOutlookChapter(input: PdfReportInput): OutlookChapter | null {
  const model = buildOutlookModel(input)
  if (!model) return null
  const price = displayedPriceLabel(input.analysis)
  const panels: OutlookChartPanel[] = (['low', 'mid', 'high'] as const).map((key) => {
    const s = model.scenarios[key]
    return {
      key,
      title: OUTLOOK_SCENARIO_LABELS[key],
      subtitle: `Energie ${signedPercent(s.rates.energy)}, Netz ${signedPercent(s.rates.grid)}`,
      highlighted: key === 'mid',
      withoutEur: s.years.map((y) => y.withoutEur),
      withEur: s.years.map((y) => y.withEur),
    }
  })
  return {
    summary: summaryOf(model, price, hasDemandChargeComponent(input.analysis.current)),
    panels,
    chartCaption:
      `Jährliche Stromkosten über ${model.horizonYears} Jahre in drei Szenarien, ${price}. ` +
      'Alle drei Felder haben dieselbe Skala.',
    table: tableOf(model),
    reasons: reasonsOf(model),
    reasonsNote: model.assumptions.statedOn
      ? `Stand der Annahmen: ${formatDateOnly(model.assumptions.statedOn)}.`
      : null,
    notes: notesOf(model, input),
  }
}
