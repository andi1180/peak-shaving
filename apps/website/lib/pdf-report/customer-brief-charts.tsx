import { Line, Path, Rect, Svg, Text, View } from '@react-pdf/renderer'

import type { BriefPeaks } from './customer-brief'
import type {
  BriefCostsCopy,
  BriefPaybackCopy,
  BriefWaterfallColumn,
  CustomerBriefCopy,
} from './customer-brief-copy'
import {
  BRIEF_CONTENT_WIDTH,
  fitSize,
  GRAY,
  Label,
  LABEL_LINE,
  linesOf,
  muted,
  RED,
  SECTION_H,
  sectionTitle,
  SLATE,
  SMALL_PT,
  STAGE_COLOR,
  text,
  TEXT_PT,
  type ChartLabel,
} from './customer-brief-style'
import { textWidthAt } from './chart-text'
import { PDF_COLORS } from './theme'

/** Die Diagramme der Kurzfassung: native react-pdf-Zeichnung, Beschriftung als Text, nichts unter 9 pt. */

const W = BRIEF_CONTENT_WIDTH

// ── Stromkosten: Wasserfall ─────────────────────────────────────────────────────────────────────

const WF_END_PT = 15
const WF_STAGE_PT = 12.75
const WF_NAME_PT = 11.25
const WF_SUB_PT = 9.4
/** Sehr kleine Stufen bleiben sichtbar. */
const WF_MIN_BAR = 1.5
const WF_BAR_SHARE = 0.6
const isEnd = (c: BriefWaterfallColumn) => c.id === 'today' || c.id === 'future'

export type WaterfallLayout = {
  bars: { id: BriefWaterfallColumn['id']; x: number; y: number; w: number; h: number }[]
  connectors: { x1: number; x2: number; y: number }[]
  labels: ChartLabel[]
  slot: number
}

/** Geometrie des Wasserfalls: Balken ab null, Stufen schwebend, Beträge darüber. */
export function waterfallChartOf(
  columns: BriefWaterfallColumn[],
  width: number,
  height: number,
): WaterfallLayout {
  const slot = width / columns.length
  const w = slot * WF_BAR_SHARE
  const sizeOf = (c: BriefWaterfallColumn) => (isEnd(c) ? WF_END_PT : WF_STAGE_PT)
  const amountW = (c: BriefWaterfallColumn, size: number) => textWidthAt(c.amount, size, true)
  const shrink = Math.min(1, ...columns.map((c) => (slot - 4) / amountW(c, sizeOf(c))))
  const amountSize = (c: BriefWaterfallColumn) => Math.max(9, sizeOf(c) * shrink)
  const labelH = (c: BriefWaterfallColumn) =>
    amountSize(c) * LABEL_LINE + (c.qualifier ? SMALL_PT * LABEL_LINE : 0) + 3

  const topOf = (c: BriefWaterfallColumn) => Math.max(c.fromEur, c.toEur)
  const max = Math.max(1, ...columns.map(topOf))
  // So viel Rand oben, dass jede Beschriftung über ihrem Balken Platz hat.
  let pad = 0
  for (let i = 0; i < 4; i += 1) {
    const scale = (height - pad) / max
    pad = Math.max(pad, ...columns.map((c) => labelH(c) - (max - topOf(c)) * scale))
  }
  const y = (eur: number) => height - (Math.max(0, eur) / max) * (height - pad)

  const bars = columns.map((c, i) => {
    const top = y(topOf(c))
    const h = Math.max(WF_MIN_BAR, y(Math.min(c.fromEur, c.toEur)) - top)
    return { id: c.id, x: slot * i + (slot - w) / 2, y: top, w, h }
  })
  const connectors = columns.slice(0, -1).map((c, i) => ({
    x1: bars[i]!.x + w + 2,
    x2: bars[i + 1]!.x - 2,
    y: y(c.toEur),
  }))
  const labels = columns.flatMap((c, i): ChartLabel[] => {
    const size = amountSize(c)
    const top = bars[i]!.y - labelH(c)
    const center = slot * (i + 0.5)
    const label = (value: string, at: number, pt: number, bold: boolean, color: string) => {
      const lw = Math.min(slot - 4, textWidthAt(value, pt, bold))
      return { text: value, x: center - lw / 2, y: at, w: lw, size: pt, bold, color }
    }
    return [
      ...(c.qualifier ? [label(c.qualifier, top, SMALL_PT, false, muted)] : []),
      label(
        c.amount,
        top + (c.qualifier ? SMALL_PT * LABEL_LINE : 0),
        size,
        true,
        PDF_COLORS.ink,
      ),
    ]
  })
  return { bars, connectors, labels, slot }
}

const nameSizeOf = (columns: BriefWaterfallColumn[], slot: number) =>
  fitSize(columns.flatMap((c) => c.name.split(' ')), slot - 4, WF_NAME_PT, true)

const waterfallNamesH = (columns: BriefWaterfallColumn[]) => {
  const slot = W / columns.length
  const size = nameSizeOf(columns, slot)
  return (
    5 +
    Math.max(
      ...columns.map(
        (c) =>
          linesOf(c.name, size, slot - 4, true) * size * 1.25 +
          linesOf(c.sub, WF_SUB_PT, slot - 4) * WF_SUB_PT * 1.3,
      ),
    )
  )
}

function Waterfall({ columns, height }: { columns: BriefWaterfallColumn[]; height: number }) {
  const l = waterfallChartOf(columns, W, height)
  const nameSize = nameSizeOf(columns, l.slot)
  return (
    <View>
      <View style={{ width: W, height, position: 'relative' }}>
        <Svg width={W} height={height + 1} style={{ position: 'absolute', top: 0, left: 0 }}>
          {l.connectors.map((c, i) => (
            <Line
              key={i}
              x1={c.x1}
              x2={c.x2}
              y1={c.y}
              y2={c.y}
              stroke={GRAY}
              strokeWidth={1}
              strokeDasharray="3 2.5"
            />
          ))}
          {l.bars.map((bar) => (
            <Rect
              key={bar.id}
              x={bar.x}
              y={bar.y}
              width={bar.w}
              height={bar.h}
              rx={bar.h > 5 ? 2 : 0}
              fill={STAGE_COLOR[bar.id]}
            />
          ))}
          <Line x1={0} x2={W} y1={height} y2={height} stroke={PDF_COLORS.ink} strokeWidth={1} />
        </Svg>
        {l.labels.map((label) => (
          <Label key={`${label.text}-${label.x}`} label={label} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 5 }}>
        {columns.map((c) => (
          <View key={c.id} style={{ width: l.slot, paddingHorizontal: 2, alignItems: 'center' }}>
            <Text
              style={{
                fontSize: nameSize,
                lineHeight: 1.25,
                fontWeight: 700,
                color: PDF_COLORS.text,
                textAlign: 'center',
              }}
            >
              {c.name}
            </Text>
            <Text style={{ fontSize: WF_SUB_PT, lineHeight: 1.3, color: muted, textAlign: 'center' }}>
              {c.sub}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

// ── Stromkosten: Balken über die gemessenen Tage ────────────────────────────────────────────────

const HB_LABEL_W = 153
const HB_VALUE_W = 85
const HB_PT = 11.25

const NOTE_H = SMALL_PT * 1.3 + 2

/** `showTitle: false`: der Seitentitel trägt die Überschrift schon (Bericht). */
export const costsH = (
  costs: BriefCostsCopy,
  waterfallH: number,
  rowH: number,
  showTitle = true,
): number =>
  (showTitle ? SECTION_H : 0) +
  (costs.note ? NOTE_H : 0) +
  8 +
  (costs.waterfall
    ? waterfallH + waterfallNamesH(costs.waterfall)
    : costs.bars!.length * rowH)

export function CostsBlock({
  costs,
  waterfallH,
  rowH,
  showTitle = true,
}: {
  costs: BriefCostsCopy
  waterfallH: number
  rowH: number
  showTitle?: boolean
}) {
  const max = Math.max(1, ...(costs.bars ?? []).map((bar) => bar.eur))
  return (
    <View>
      {showTitle && <Text style={sectionTitle}>{costs.title}</Text>}
      {costs.note && (
        <Text style={{ fontSize: SMALL_PT, lineHeight: 1.3, color: muted, marginTop: 2 }}>
          {costs.note}
        </Text>
      )}
      <View style={{ marginTop: 8 }}>
        {costs.waterfall && <Waterfall columns={costs.waterfall} height={waterfallH} />}
        {costs.bars?.map((bar) => (
          <View
            key={bar.label}
            style={{ flexDirection: 'row', alignItems: 'center', height: rowH }}
          >
            <Text
              style={{
                width: HB_LABEL_W,
                paddingRight: 8,
                fontSize: HB_PT,
                lineHeight: 1.2,
                fontWeight: bar.emphasis ? 700 : 400,
                color: PDF_COLORS.text,
              }}
            >
              {bar.label}
            </Text>
            <View
              style={{
                width: Math.max(2, ((W - HB_LABEL_W - HB_VALUE_W) * Math.max(0, bar.eur)) / max),
                height: Math.min(20, rowH - 6),
                backgroundColor: bar.emphasis ? PDF_COLORS.navy : SLATE,
                borderRadius: 2,
              }}
            />
            <Text
              style={{
                marginLeft: 8,
                fontSize: 12.5,
                lineHeight: 1.2,
                fontWeight: 700,
                color: PDF_COLORS.ink,
              }}
            >
              {bar.amount}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

// ── Ring ────────────────────────────────────────────────────────────────────────────────────────

function pointOf(cx: number, cy: number, r: number, deg: number) {
  const rad = (deg * Math.PI) / 180
  return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) }
}

/** Ein Ringsegment als Bogen (Mittellinie des Strichs). */
function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const a = pointOf(cx, cy, r, startDeg)
  const b = pointOf(cx, cy, r, endDeg)
  const large = endDeg - startDeg > 180 ? 1 : 0
  return `M ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y}`
}

/** Ring mit weissen Fugen; die Mitte trägt bis zu drei zentrierte Zeilen. */
export function Ring({
  size,
  parts,
  center,
}: {
  size: number
  parts: { key: string; value: number; color: string }[]
  center: { text: string; bold: boolean }[]
}) {
  const stroke = size * 0.165
  const r = (size - stroke) / 2
  const shown = parts.filter((p) => p.value > 0)
  const total = shown.reduce((sum, p) => sum + p.value, 0)
  const gap = shown.length > 1 ? 1.4 : 0
  let angle = 0
  const arcs = shown.map((p) => {
    const sweep = (p.value / total) * 360
    const from = angle
    angle += sweep
    return { ...p, from: from + gap / 2, to: Math.max(from + gap / 2 + 0.6, angle - gap / 2) }
  })
  const inner = size - 2 * stroke - 6
  const boldSize = fitSize(center.filter((c) => c.bold).map((c) => c.text), inner, 12, true)
  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', top: 0, left: 0 }}>
        {arcs.map((arc) => (
          <Path
            key={arc.key}
            d={arcPath(size / 2, size / 2, r, arc.from, Math.min(arc.to, arc.from + 359.99))}
            stroke={arc.color}
            strokeWidth={stroke}
            fill="none"
          />
        ))}
      </Svg>
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {center.map((line) => (
          <Text
            key={line.text}
            style={{
              fontSize: line.bold ? boldSize : 9,
              lineHeight: 1.2,
              fontWeight: line.bold ? 700 : 400,
              color: line.bold ? PDF_COLORS.ink : muted,
            }}
          >
            {line.text}
          </Text>
        ))}
      </View>
    </View>
  )
}

export function Swatch({ color }: { color: string }) {
  return (
    <View
      style={{ width: 8.2, height: 8.2, borderRadius: 2, backgroundColor: color, marginRight: 6 }}
    />
  )
}

// ── „So kommt das Geld zurück" ──────────────────────────────────────────────────────────────────

const PB_YEAR_PT = 9.4
const PB_PAID_PT = 9.75
const PB_START_PT = 10
const PB_END_PT = 11
/** Zeile über dem Diagramm: „bezahlt" und Endbetrag. */
const PB_TOP = PB_END_PT * LABEL_LINE + 2
const PB_YEAR_ROW = PB_YEAR_PT * LABEL_LINE + 3
const PB_START_ROW = PB_START_PT * LABEL_LINE + 3

export type PaybackChartLayout = {
  axisY: number
  bars: { x: number; y: number; w: number; h: number; positive: boolean }[]
  marker: { x: number; y1: number; y2: number }
  labels: ChartLabel[]
}

/**
 * Geometrie des Rückflusses. Oben eine Zeile für „bezahlt" und den Endbetrag: „bezahlt" weicht nach
 * links aus, bis beide nebeneinander passen; die Marke beginnt erst unter dieser Zeile.
 */
export function paybackChartOf(
  points: { year: number; eur: number }[],
  paybackYears: number,
  texts: Pick<BriefPaybackCopy, 'startAmount' | 'endAmount' | 'paid' | 'yearLabels'>,
  width: number,
  height: number,
): PaybackChartLayout {
  const slot = width / points.length
  const barW = Math.min(slot * 0.58, 30)
  const center = (k: number) => slot * (k + 0.5)
  const minV = Math.min(0, ...points.map((p) => p.eur))
  const maxV = Math.max(0, ...points.map((p) => p.eur))
  // Über und unter der Achse bleibt immer eine Zeile für die Jahreszahlen.
  const top = PB_TOP + 2
  const bottom = height - PB_START_ROW
  const usable = bottom - top
  const share = maxV / (maxV - minV || 1)
  const axisY = Math.min(
    bottom - PB_YEAR_ROW,
    Math.max(top + PB_YEAR_ROW + 2, top + usable * share),
  )
  const scale = Math.min(
    maxV > 0 ? (axisY - top) / maxV : Infinity,
    minV < 0 ? (bottom - axisY) / -minV : Infinity,
  )
  const bars = points.map((p, k) => {
    const h = Math.abs(p.eur) * scale
    return {
      x: center(k) - barW / 2,
      y: p.eur >= 0 ? axisY - h : axisY,
      w: barW,
      h: Math.max(h, 0.5),
      positive: p.eur >= 0,
    }
  })
  const markerX = Math.min(width, center(0) + paybackYears * slot)

  const label = (
    value: string,
    size: number,
    bold: boolean,
    color: string,
    y: number,
    xOf: (w: number) => number,
  ): ChartLabel => {
    const w = textWidthAt(value, size, bold)
    return { text: value, x: Math.min(Math.max(xOf(w), 0), width - w), y, w, size, bold, color }
  }
  const end = label(texts.endAmount, PB_END_PT, true, PDF_COLORS.ink, 0, (w) => width - w)
  const paid = label(texts.paid, PB_PAID_PT, true, PDF_COLORS.ink, 1, (w) =>
    Math.min(markerX - w / 2, end.x - 8 - w),
  )
  const start = label(
    texts.startAmount,
    PB_START_PT,
    true,
    PDF_COLORS.ink,
    Math.max(bars[0]!.y + bars[0]!.h, axisY + PB_YEAR_ROW) + 2,
    () => bars[0]!.x,
  )

  // Jahreszahlen: über der Achse bei Balken unter null, sonst darunter; bei Enge nur jede zweite, fünfte …
  const last = points.length - 1
  const widest = Math.max(...texts.yearLabels.slice(1, -1).map((t) => textWidthAt(t, PB_YEAR_PT)), 0)
  const step = [1, 2, 5, 10].find((n) => n * slot >= widest + 3) ?? 10
  const years: ChartLabel[] = []
  const apart = (a: ChartLabel, b: ChartLabel) =>
    a.x + a.w + 1.5 <= b.x || b.x + b.w + 1.5 <= a.x || Math.abs(a.y - b.y) >= PB_YEAR_ROW
  for (const k of [0, last, ...points.map((_, i) => i).filter((i) => i > 0 && i < last && i % step === 0)]) {
    const above = !bars[k]!.positive
    const y = above ? axisY - PB_YEAR_ROW + 1 : axisY + 2
    const year = label(texts.yearLabels[k]!, PB_YEAR_PT, false, muted, y, (w) => center(k) - w / 2)
    // Die Marke steht nur über der Achse; die Zahl an ihrer Stelle rückt vor sie.
    if (above && markerX > year.x - 2 && markerX < year.x + year.w + 2) {
      year.x = markerX >= year.w + 2 ? markerX - year.w - 2 : markerX + 2
    }
    if (years.every((other) => apart(year, other))) years.push(year)
  }
  return {
    axisY,
    bars,
    marker: { x: markerX, y1: PB_TOP, y2: axisY },
    labels: [end, paid, start, ...years],
  }
}

export const PB_TITLE_H = 11.6 * 1.3

export const paybackH = (copy: BriefPaybackCopy, chartH: number) =>
  PB_TITLE_H + (copy.subtitle ? NOTE_H : 0) + 2 + chartH

export function PaybackBlock({
  chart,
  copy,
  width,
  height,
  color,
}: {
  chart: { points: { year: number; eur: number }[]; paybackYears: number }
  copy: BriefPaybackCopy
  width: number
  height: number
  color: string
}) {
  const l = paybackChartOf(chart.points, chart.paybackYears, copy, width, height)
  return (
    <View>
      <PaybackTitle title={copy.title} />
      {copy.subtitle && (
        <Text style={{ fontSize: SMALL_PT, lineHeight: 1.3, color: muted, marginTop: 2 }}>
          {copy.subtitle}
        </Text>
      )}
      <View style={{ width, height, position: 'relative', marginTop: 2 }}>
        <Svg width={width} height={height} style={{ position: 'absolute', top: 0, left: 0 }}>
          {l.bars.map((bar, i) => (
            <Rect
              key={i}
              x={bar.x}
              y={bar.y}
              width={bar.w}
              height={bar.h}
              rx={bar.h > 4 ? 1.5 : 0}
              fill={bar.positive ? color : GRAY}
            />
          ))}
          <Line
            x1={0}
            x2={width}
            y1={l.axisY}
            y2={l.axisY}
            stroke={PDF_COLORS.ink}
            strokeWidth={0.9}
          />
          <Line
            x1={l.marker.x}
            x2={l.marker.x}
            y1={l.marker.y1}
            y2={l.marker.y2}
            stroke={PDF_COLORS.ink}
            strokeWidth={1}
            strokeDasharray="2.5 2"
          />
        </Svg>
        {l.labels.map((label) => (
          <Label key={`${label.text}-${label.x}`} label={label} />
        ))}
      </View>
    </View>
  )
}

export function PaybackTitle({ title }: { title: string }) {
  return (
    <Text style={{ fontSize: 11.6, lineHeight: 1.3, fontWeight: 700, color: PDF_COLORS.text }}>
      {title}
    </Text>
  )
}

// ── Stromspitzen ────────────────────────────────────────────────────────────────────────────────

const PK_NUMBER_PT = 9.75
const PK_MONTH_PT = 9.4
const PK_MONTH_H = PK_MONTH_PT * 1.3 + 3
/** Weisse Fuge zwischen dem, was bleibt, und dem roten Teil. */
const PK_SEAM = 1.5
const PK_LEGEND_H = 14

export type PeaksChartLayout = {
  bars: { x: number; w: number; top: number; baseTop: number; above: boolean; highest: boolean }[]
  labels: ChartLabel[]
}

/** Ein Balken je Monat, darüber die höchste Leistung; `height` ohne die Monatsnamen. */
export function peaksChartOf(
  peaks: BriefPeaks,
  values: string[],
  width: number,
  height: number,
): PeaksChartLayout {
  const slot = width / peaks.months.length
  const w = Math.min(slot * 0.6, 26)
  const max = Math.max(...peaks.months.map((m) => m.kw), 0.001)
  const top = PK_NUMBER_PT * LABEL_LINE + 2
  const y = (kw: number) => height - (Math.max(0, kw) / max) * (height - top)
  const highest = peaks.months.findIndex((m) => m.kw === max)
  const size = fitSize(values, slot - 2, PK_NUMBER_PT, true)
  const bars = peaks.months.map((m, i) => ({
    x: slot * i + (slot - w) / 2,
    w,
    top: y(m.kw),
    baseTop: y(m.kw - m.aboveKw),
    above: m.aboveKw > 0,
    highest: i === highest,
  }))
  const labels = values.map((value, i): ChartLabel => {
    const bold = i === highest
    const lw = textWidthAt(value, size, bold)
    return {
      text: value,
      x: slot * (i + 0.5) - lw / 2,
      y: bars[i]!.top - size * LABEL_LINE - 1,
      w: lw,
      size,
      bold,
      color: PDF_COLORS.ink,
    }
  })
  return { bars, labels }
}

type PeaksCopy = NonNullable<CustomerBriefCopy['peaks']>

/** Satz, Legende und Diagramm ohne die Überschrift. */
export const peaksBodyH = (copy: PeaksCopy, chartH: number) =>
  linesOf(copy.sentence, TEXT_PT, W) * TEXT_PT * 1.4 + 4 + PK_LEGEND_H + 2 + chartH + PK_MONTH_H

export const peaksH = (copy: PeaksCopy, chartH: number) => SECTION_H + 5 + peaksBodyH(copy, chartH)

type PeaksProps = { peaks: BriefPeaks; copy: PeaksCopy; chartH: number }

export function PeaksBlock(props: PeaksProps) {
  return (
    <View>
      <Text style={{ ...sectionTitle, marginBottom: 5 }}>{props.copy.title}</Text>
      <PeaksBody {...props} />
    </View>
  )
}

export function PeaksBody({ peaks, copy, chartH }: PeaksProps) {
  const l = peaksChartOf(peaks, copy.months.map((m) => m.value), W, chartH)
  const slot = W / copy.months.length
  const legend = [
    ...(copy.legendBase ? [{ text: copy.legendBase, color: GRAY }] : []),
    ...(copy.legendAbove ? [{ text: copy.legendAbove, color: RED }] : []),
    { text: copy.legendNumber, color: null },
  ]
  return (
    <View>
      <Text style={text(TEXT_PT)}>{copy.sentence}</Text>
      <View style={{ flexDirection: 'row', height: PK_LEGEND_H, marginTop: 4, marginBottom: 2 }}>
        {legend.map((item) => (
          <View
            key={item.text}
            style={{ flexDirection: 'row', alignItems: 'center', marginRight: 15 }}
          >
            {item.color && <Swatch color={item.color} />}
            <Text style={{ fontSize: SMALL_PT, lineHeight: 1.2, color: muted }}>{item.text}</Text>
          </View>
        ))}
      </View>
      <View style={{ width: W, height: chartH, position: 'relative' }}>
        <Svg width={W} height={chartH + 1} style={{ position: 'absolute', top: 0, left: 0 }}>
          {l.bars.map((bar, i) => (
            <Rect
              key={`b-${i}`}
              x={bar.x}
              y={bar.baseTop}
              width={bar.w}
              height={Math.max(0, chartH - bar.baseTop)}
              rx={bar.above ? 0 : 1.5}
              fill={bar.highest && !peaks.hasAbove ? SLATE : GRAY}
            />
          ))}
          {l.bars.map((bar, i) =>
            bar.above ? (
              <Rect
                key={`a-${i}`}
                x={bar.x}
                y={bar.top}
                width={bar.w}
                height={Math.max(1.5, bar.baseTop - bar.top - PK_SEAM)}
                rx={bar.baseTop - bar.top > 6 ? 1.5 : 0}
                fill={RED}
              />
            ) : null,
          )}
          <Line x1={0} x2={W} y1={chartH} y2={chartH} stroke={PDF_COLORS.ink} strokeWidth={0.9} />
        </Svg>
        {l.labels.map((label, i) => (
          <Label key={i} label={label} />
        ))}
      </View>
      {/* 1 pt Luft: fehlt der Zeile beim Runden ein Bruchteil, lässt react-pdf die Monate weg. */}
      <View style={{ flexDirection: 'row', height: PK_MONTH_H + 1, marginBottom: -1, paddingTop: 3 }}>
        {copy.months.map((month, i) => (
          <Text
            key={i}
            style={{
              width: slot,
              textAlign: 'center',
              fontSize: PK_MONTH_PT,
              lineHeight: 1.3,
              color: muted,
            }}
          >
            {month.label}
          </Text>
        ))}
      </View>
    </View>
  )
}
