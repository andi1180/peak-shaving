import type { OutlookOrigin, OutlookBasis, OutlookValueKey } from 'shared'

import { formatDateOnly } from '@/lib/format'
import { remainingOf, type BriefMeasure, type CustomerBrief } from './customer-brief'
import { exactEur, PLANT_NAME, signedEur, yearsDative } from './customer-brief-copy'
import type { ReportTableCopy } from './customer-report-text'
import { signedPercent } from './outlook'
import { buildOutlookModel, type OutlookScenarioKey } from './outlook-model'
import type { PdfReportInput } from './types'

/** Das Kapitel „Ausblick: Wenn sich die Preise ändern": die Anschaffungen über H Jahre, ohne Tarifwechsel. */

/** In der Reihenfolge der Tabellenspalten. */
const SCENARIOS = ['low', 'unchanged', 'mid', 'high'] as const satisfies OutlookScenarioKey[]

export type ReportOutlookScenario = {
  key: OutlookScenarioKey
  /** Anteile pro Jahr. */
  energy: number
  grid: number
  aging: boolean
  /** Je Anlage, vor Förderung; `null` = in absehbarer Zeit nicht. */
  paybackYears: (number | null)[]
  /** Kontostand am Start und nach jedem Jahr, vor Förderung und Steuer. */
  points: number[]
  remainingEur: number
}

export type ReportOutlookReason = {
  key: OutlookValueKey
  percentPerYear: number
  basis: OutlookBasis
  origin: OutlookOrigin
  reason: string
}

export type ReportOutlook = {
  plants: BriefMeasure['kind'][]
  horizonYears: number
  privat: boolean
  descriptive: boolean
  scenarios: ReportOutlookScenario[]
  /** Dasselbe Ende aus dem Preismodell gerechnet — nur zur Prüfung gegen Seite 2. */
  unchangedModelEur: number
  reasons: ReportOutlookReason[]
  statedOn: string | null
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

/** Bedingung wie die Tabelle „Bezahlt nach, je nach Strompreis" der Kurzfassung. */
export function reportOutlookOf(
  input: PdfReportInput,
  b: CustomerBrief,
  measures: BriefMeasure[],
): ReportOutlook | null {
  if (!b.priceTable) return null
  const { scenarios, assumptions, horizonYears } = buildOutlookModel(input)!
  const plants = measures.map((m) => m.kind)
  const investmentEur = sum(measures.map((m) => m.investmentEur))
  const reasonKeys: OutlookValueKey[] = [
    'energyLow',
    'energyMid',
    'energyHigh',
    'gridLow',
    'gridMid',
    'gridHigh',
    ...(plants.includes('pv') ? (['agingPv'] as const) : []),
    ...(plants.includes('storage') ? (['agingStorage'] as const) : []),
  ]
  const plantTotal = (key: OutlookScenarioKey) =>
    sum(plants.map((kind) => sum(scenarios[key].plantYears[kind])))
  return {
    plants,
    horizonYears,
    privat: b.privat,
    unchangedModelEur: plantTotal('unchanged') - investmentEur,
    descriptive: b.priceTable.descriptive,
    scenarios: SCENARIOS.map((key) => {
      const s = scenarios[key]
      let level = -investmentEur
      const points = [
        level,
        ...s.years.map((_, i) => (level += sum(plants.map((kind) => s.plantYears[kind][i]!)))),
      ]
      // „bleibt gleich" sind die Zahlen von „Das Wichtigste auf einer Seite".
      const unchanged = key === 'unchanged'
      const remainingEur = unchanged ? sum(measures.map(remainingOf)) : Math.round(level) + 0
      return {
        key,
        energy: s.rates.energy,
        grid: s.rates.grid,
        aging: !unchanged,
        paybackYears: measures.map((m) => {
          const years = unchanged ? m.grossPaybackYears : s[m.kind]!.amortizationYearsBeforeSubsidy
          return years !== null && Number.isFinite(years) ? years : null
        }),
        points: [...points.slice(0, -1), remainingEur],
        remainingEur,
      }
    }),
    reasons: reasonKeys.map((key) => ({ key, ...assumptions.values[key] })),
    statedOn: assumptions.statedOn,
  }
}

// ── Texte ───────────────────────────────────────────────────────────────────────────────────────

export type ReportOutlookCopy = {
  subtitle: string
  /** Die drei Linien; `points` gehören zu `scenarios` mit demselben Schlüssel. */
  lines: { key: OutlookScenarioKey; name: string; amount: string }[]
  /** Beschriftung unter dem Startpunkt; danach stehen die Jahre. */
  start: string
  table: ReportTableCopy
  reasonsTitle: string
  reasons: { name: string; rate: string; text: string }[]
  footnotes: string[]
}

const NAMES: Record<'descriptive' | 'neutral', Record<OutlookScenarioKey, string>> = {
  descriptive: {
    low: 'billiger',
    unchanged: 'bleibt gleich',
    mid: 'etwas teurer',
    high: 'viel teurer',
  },
  neutral: { low: 'niedrig', unchanged: 'bleibt gleich', mid: 'mittel', high: 'hoch' },
}

/** Von oben nach unten, wie die Linien bei steigenden Preisen enden. */
const LINES = ['high', 'unchanged', 'low'] as const

const percent = (share: number) => signedPercent(share).replace(' ', '\u00a0')

function reasonName(key: OutlookValueKey, names: Record<OutlookScenarioKey, string>): string {
  switch (key) {
    case 'energyLow':
      return `Energie, ${names.low}`
    case 'energyMid':
      return `Energie, ${names.mid}`
    case 'energyHigh':
      return `Energie, ${names.high}`
    case 'gridLow':
      return `Netz, ${names.low}`
    case 'gridMid':
      return `Netz, ${names.mid}`
    case 'gridHigh':
      return `Netz, ${names.high}`
    case 'agingPv':
      return 'Alterung PV-Anlage'
    case 'agingStorage':
      return 'Alterung Speicher'
  }
}

const basisWord = ({ origin, basis }: ReportOutlookReason) =>
  origin === 'project' ? 'Angabe für Ihr Projekt.' : basis === 'sourced' ? 'Belegt.' : 'Annahme.'

export function reportOutlookCopy(o: ReportOutlook): ReportOutlookCopy {
  const names = NAMES[o.descriptive ? 'descriptive' : 'neutral']
  const h = o.horizonYears
  const scenarioOf = (key: OutlookScenarioKey) => o.scenarios.find((s) => s.key === key)!
  const row = (
    label: string,
    value: (s: ReportOutlookScenario) => string,
    emphasis = false,
  ): ReportTableCopy['rows'][number] => ({
    cells: [label, ...o.scenarios.map(value)].map((text) => ({ text })),
    emphasis,
  })
  return {
    subtitle:
      `So kommt Ihr Geld zurück${o.plants.length > 1 ? ', PV-Anlage und Speicher zusammen' : ''}, ` +
      `vor Förderung${o.privat ? '' : ' und Steuer'}.`,
    lines: LINES.map((key) => ({
      key,
      name: names[key],
      amount: signedEur(scenarioOf(key).remainingEur),
    })),
    start: 'Start',
    table: {
      columns: ['', ...o.scenarios.map((s) => names[s.key])],
      rows: [
        row('Energiepreis pro Jahr', (s) => percent(s.energy)),
        row('Netzpreise pro Jahr', (s) => percent(s.grid)),
        row('Alterung eingerechnet', (s) => (s.aging ? 'ja' : 'nein')),
        ...o.plants.map((kind, i) =>
          row(`${PLANT_NAME[kind]} bezahlt nach`, (s) => {
            const years = s.paybackYears[i]!
            return years === null ? 'gar nicht' : yearsDative(years)
          }),
        ),
        row(
          `Das bleibt nach ${h} ${h === 1 ? 'Jahr' : 'Jahren'}`,
          (s) => exactEur(s.remainingEur),
          true,
        ),
      ],
    },
    reasonsTitle: 'Warum diese Werte',
    reasons: o.reasons.map((reason) => {
      const aging = reason.key === 'agingPv' || reason.key === 'agingStorage'
      const share = reason.percentPerYear / 100
      return {
        name: reasonName(reason.key, names),
        rate: `${percent(aging ? -share : share)} pro Jahr`,
        text: `${basisWord(reason)} ${reason.reason}`,
      }
    }),
    footnotes: [
      'Szenarien, keine Vorhersage. „Bleibt gleich“ sind die Zahlen dieses Berichts, ohne Alterung der Anlagen.' +
        (o.statedOn ? ` Stand der Annahmen: ${formatDateOnly(o.statedOn)}.` : ''),
    ],
  }
}
