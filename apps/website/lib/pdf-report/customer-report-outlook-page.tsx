import { Circle, Line, Path, Svg, Text, View } from '@react-pdf/renderer'

import {
  BRIEF_CONTENT_WIDTH,
  GRAY,
  Label,
  LABEL_LINE,
  linesOf,
  muted,
  type ChartLabel,
} from './customer-brief-style'
import { number } from './customer-brief-copy'
import { ReportTable, tableH, type TableColumn } from './customer-report-blocks'
import { sectionBlock, titleBlock, type Block, type Context } from './customer-report-layout'
import type { ReportOutlook, ReportOutlookCopy } from './customer-report-outlook'
import { textWidthAt } from './executive-summary-charts'
import type { OutlookScenarioKey } from './outlook-model'
import { CHART_COLORS, PDF_COLORS } from './theme'

/** Die Blöcke des Kapitels „Ausblick": drei Linien, die Tabelle der Szenarien und die Begründungen. */

const W = BRIEF_CONTENT_WIDTH
const AXIS_PT = 9.4
const NAME_PT = 10.4
const YEARS_H = AXIS_PT * 1.3 + 4
const LEFT = 58
const NAME_GAP = 9
/** Mindestabstand zwischen Linienname und Betrag. */
const AMOUNT_GAP = 10

// ── Liniendiagramm ──────────────────────────────────────────────────────────────────────────────

const LINE_STYLE: Record<OutlookScenarioKey, { color: string; width: number }> = {
  low: { color: GRAY, width: 1.6 },
  unchanged: { color: PDF_COLORS.accent, width: 2.6 },
  mid: { color: CHART_COLORS.seriesSoft, width: 1.6 },
  high: { color: CHART_COLORS.seriesSoft, width: 1.6 },
}

/** Die runden Achsenwerte zwischen `low` (≤ 0) und `high` (≥ 0). */
export function signedTicksOf(low: number, high: number): number[] {
  const range = high - low || 1
  const power = 10 ** Math.floor(Math.log10(range / 4))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * power).find((s) => range / s <= 5)!
  const first = Math.ceil(low / step)
  const last = Math.floor(high / step)
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step + 0)
}

/** Schiebt Beschriftungen auseinander, ohne ihre Reihenfolge zu ändern; `tops` aufsteigend. */
export function spreadLabels(tops: number[], lineH: number, bottom: number): number[] {
  const out = [...tops]
  for (let i = 1; i < out.length; i += 1) out[i] = Math.max(out[i]!, out[i - 1]! + lineH)
  if (out.length > 0) out[out.length - 1] = Math.min(out.at(-1)!, bottom)
  for (let i = out.length - 2; i >= 0; i -= 1) out[i] = Math.min(out[i]!, out[i + 1]! - lineH)
  return out
}

export type OutlookChartLayout = {
  plotRight: number
  ticks: { eur: number; y: number }[]
  lines: { key: OutlookScenarioKey; points: [number, number][] }[]
  labels: ChartLabel[]
  /** Name links, Betrag rechts, von oben nach unten. */
  ends: { name: string; amount: string; bold: boolean; y: number }[]
}

export function outlookChartOf(
  o: ReportOutlook,
  copy: ReportOutlookCopy,
  height: number,
): OutlookChartLayout {
  const lines = copy.lines.map((line) => ({
    ...line,
    points: o.scenarios.find((s) => s.key === line.key)!.points,
    bold: line.key === 'unchanged',
  }))
  const all = lines.flatMap((line) => line.points)
  // Die Achse reicht genau so weit wie die Linien, sonst bliebe unter ihnen ein leerer Streifen.
  const low = Math.min(0, ...all)
  const high = Math.max(0, ...all)
  const values = signedTicksOf(low, high)
  const pad = (AXIS_PT * LABEL_LINE) / 2 + 1
  const y = (eur: number) => pad + ((high - eur) / (high - low || 1)) * (height - 2 * pad)
  const nameW = Math.max(...lines.map((line) => textWidthAt(line.name, NAME_PT, line.bold)))
  const amountW = Math.max(...lines.map((line) => textWidthAt(line.amount, NAME_PT, true)))
  const plotRight = W - nameW - amountW - AMOUNT_GAP - NAME_GAP
  const x = (year: number) => LEFT + (year / o.horizonYears) * (plotRight - LEFT)

  const lineH = NAME_PT * LABEL_LINE + 2
  const byEnd = [...lines].sort((a, b) => b.points.at(-1)! - a.points.at(-1)!)
  const tops = spreadLabels(
    byEnd.map((line) => y(line.points.at(-1)!) - (NAME_PT * LABEL_LINE) / 2),
    lineH,
    height - lineH,
  )
  // Bei langen Zeiträumen trägt nicht jedes Jahr eine Zahl.
  const every = Math.ceil(o.horizonYears / 15)
  const years = Array.from({ length: o.horizonYears + 1 }, (_, year) => year).filter(
    (year) => year === 0 || (o.horizonYears - year) % every === 0,
  )
  const centered = (text: string, cx: number): ChartLabel => {
    const w = textWidthAt(text, AXIS_PT, false)
    return { text, x: cx - w / 2, y: height + 3, w, size: AXIS_PT, bold: false, color: muted }
  }
  return {
    plotRight,
    ticks: values.map((eur) => ({ eur, y: y(eur) })),
    lines: lines.map((line) => ({
      key: line.key,
      points: line.points.map((eur, year): [number, number] => [x(year), y(eur)]),
    })),
    labels: [
      ...values.map((eur): ChartLabel => {
        const text = `${eur < 0 ? '−' : ''}${number(Math.abs(eur))}\u00a0€`
        const w = textWidthAt(text, AXIS_PT, false)
        return {
          text,
          x: Math.max(0, LEFT - 8 - w),
          y: y(eur) - (AXIS_PT * LABEL_LINE) / 2,
          w,
          size: AXIS_PT,
          bold: false,
          color: muted,
        }
      }),
      ...years.map((year) => centered(year === 0 ? copy.start : String(year), x(year))),
    ],
    ends: byEnd.map((line, i) => ({
      name: line.name,
      amount: line.amount,
      bold: line.bold,
      y: tops[i]!,
    })),
  }
}

function OutlookChart({
  outlook,
  copy,
  height,
}: {
  outlook: ReportOutlook
  copy: ReportOutlookCopy
  height: number
}) {
  const l = outlookChartOf(outlook, copy, height)
  const last = (line: OutlookChartLayout['lines'][number]) => line.points.at(-1)!
  // „bleibt gleich" liegt über den anderen Linien.
  const lines = [...l.lines].sort(
    (a, b) => Number(a.key === 'unchanged') - Number(b.key === 'unchanged'),
  )
  return (
    <View style={{ width: W, height: height + YEARS_H, position: 'relative' }}>
      <Svg width={W} height={height + 1} style={{ position: 'absolute', top: 0, left: 0 }}>
        {l.ticks.map((tick) => (
          <Line
            key={tick.eur}
            x1={LEFT}
            x2={l.plotRight}
            y1={tick.y}
            y2={tick.y}
            stroke={tick.eur === 0 ? PDF_COLORS.ink : PDF_COLORS.border}
            strokeWidth={tick.eur === 0 ? 0.9 : 0.8}
          />
        ))}
        {lines.map((line) => (
          <Path
            key={line.key}
            d={line.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ')}
            fill="none"
            stroke={LINE_STYLE[line.key].color}
            strokeWidth={LINE_STYLE[line.key].width}
          />
        ))}
        {lines.map((line) => (
          <Circle
            key={line.key}
            cx={last(line)[0]}
            cy={last(line)[1]}
            r={line.key === 'unchanged' ? 3.6 : 2.6}
            fill={LINE_STYLE[line.key].color}
            stroke="#ffffff"
            strokeWidth={0.8}
          />
        ))}
      </Svg>
      {l.labels.map((label, i) => (
        <Label key={i} label={label} />
      ))}
      {l.ends.map((end) => (
        <View
          key={end.name}
          style={{
            position: 'absolute',
            top: end.y,
            left: l.plotRight + NAME_GAP,
            width: W - l.plotRight - NAME_GAP,
            flexDirection: 'row',
            justifyContent: 'space-between',
          }}
        >
          <Text
            style={{
              fontSize: NAME_PT,
              lineHeight: LABEL_LINE,
              fontWeight: end.bold ? 700 : 400,
              color: end.bold ? PDF_COLORS.ink : PDF_COLORS.text,
            }}
          >
            {end.name}
          </Text>
          <Text
            style={{
              fontSize: NAME_PT,
              lineHeight: LABEL_LINE,
              fontWeight: 700,
              color: PDF_COLORS.ink,
            }}
          >
            {end.amount}
          </Text>
        </View>
      ))}
    </View>
  )
}

// ── Begründungen ────────────────────────────────────────────────────────────────────────────────

const REASON_PT = 10
const REASON_LINE = 1.3
const REASON_NAME_W = 111
/** An den Texten der Annahmen-Tabelle gemessen: Die echte Breite ist höchstens 91,7 % der geschätzten. */
const REASON_WIDTH_FACTOR = 0.92
const REASON_TEXT_W = W - REASON_NAME_W - 10
const REASON_PAD = 2.6

/** Geschätzt, nur zum Planen der Seite; gesetzt wird jede Zeile so hoch wie ihr Text. */
const reasonH = (reason: ReportOutlookCopy['reasons'][number]) =>
  Math.max(2, linesOf(reason.text, REASON_PT * REASON_WIDTH_FACTOR, REASON_TEXT_W)) *
    REASON_PT *
    REASON_LINE +
  2 * REASON_PAD +
  1.8

function Reasons({ reasons }: { reasons: ReportOutlookCopy['reasons'] }) {
  const style = (extra: Record<string, unknown> = {}) => ({
    fontSize: REASON_PT,
    lineHeight: REASON_LINE,
    color: PDF_COLORS.text,
    ...extra,
  })
  return (
    <View>
      {reasons.map((reason) => (
        <View
          key={reason.name}
          style={{
            flexDirection: 'row',
            paddingVertical: REASON_PAD,
            paddingHorizontal: 5,
            borderBottomWidth: 0.8,
            borderBottomColor: PDF_COLORS.border,
          }}
        >
          <View style={{ width: REASON_NAME_W }}>
            <Text style={style({ fontWeight: 700, color: PDF_COLORS.ink })}>{reason.name}</Text>
            <Text style={style()}>{reason.rate}</Text>
          </View>
          <Text style={style({ width: REASON_TEXT_W })}>{reason.text}</Text>
        </View>
      ))}
    </View>
  )
}

// ── Seite ───────────────────────────────────────────────────────────────────────────────────────

const LABEL_W = 143
const COLUMNS: TableColumn[] = [
  { width: LABEL_W, align: 'left' },
  ...Array.from({ length: 4 }, (): TableColumn => ({ width: (W - LABEL_W) / 4, align: 'right' })),
]

export function outlookBlocks({ report, copy }: Context): Block[] {
  const outlook = report.outlook!
  const c = copy.outlook!
  return [
    titleBlock(copy.titles.outlook, c.subtitle),
    {
      id: 'lines',
      uses: ['outlook'],
      h: (sp) => sp.outlook + YEARS_H,
      view: (sp) => <OutlookChart outlook={outlook} copy={c} height={sp.outlook} />,
    },
    {
      id: 'scenarios',
      uses: ['row'],
      h: (sp) => tableH({ table: c.table, columns: COLUMNS, rowH: sp.row }),
      view: (sp) => <ReportTable table={c.table} columns={COLUMNS} rowH={sp.row} />,
    },
    sectionBlock(c.reasonsTitle),
    {
      id: 'reasons',
      tight: 4,
      h: () => c.reasons.reduce((sum, reason) => sum + reasonH(reason), 0),
      view: () => <Reasons reasons={c.reasons} />,
    },
  ]
}
