import { Line, Path, Polyline, Rect, Svg, Text, View } from '@react-pdf/renderer'
import { countryDisplay } from 'shared'

import type { BriefPeaks, BriefRingPart, CustomerBrief } from './customer-brief'
import type { CustomerBriefCopy } from './customer-brief-copy'
import {
  BRIEF_CONTENT_WIDTH,
  fitText,
  GRAY,
  muted,
  RED,
  SMALL_PT,
  text,
  TEXT_PT,
  title,
} from './customer-brief-style'
import { arcPath } from './executive-summary-donut'
import { textWidthAt } from './executive-summary-charts'
import { capOfDay, niceCeil, splitAtCap } from './executive-summary-load-chart'
import { CHART_COLORS, PDF_COLORS } from './theme'

export const RING_SIZE = 108

/** Die Diagramme der Kurzfassung: native react-pdf-Zeichnung, Beschriftung als Text, nichts unter 9 pt. */

// ── „So kommt Ihr Geld zurück" ──────────────────────────────────────────────────────────────────

const PB_LABEL_PT = 10
const PB_AMOUNT_PT = 12
const PB_BAND = 16
const PB_LABEL_ROW = 14

type Box = { x: number; y: number; w: number; h: number }
const overlaps = (a: Box, b: Box, pad = 2) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h && b.y < a.y + a.h

export type PaybackLabel = {
  text: string
  x: number
  y: number
  w: number
  bold: boolean
  color: string
  size: number
}

export type PaybackChartLayout = {
  axisY: number
  bars: { x: number; y: number; w: number; h: number; positive: boolean }[]
  marker: { x: number; y1: number; y2: number }
  labels: PaybackLabel[]
}

/** Geometrie des Rückflusses: Balken je Jahr, Marke „bezahlt", Beschriftungen ohne Überdeckung. */
export function paybackChartOf(
  points: { year: number; eur: number }[],
  paybackYears: number,
  texts: Pick<
    NonNullable<CustomerBriefCopy['payback']>,
    'startAmount' | 'endAmount' | 'paid' | 'yearLabels'
  >,
  width: number,
  height: number,
): PaybackChartLayout {
  const values = points.map((p) => p.eur)
  const minV = Math.min(0, ...values)
  const maxV = Math.max(0, ...values)
  const top = PB_BAND + 4
  const bottom = height - PB_BAND - 4
  let scale = (bottom - top) / (maxV - minV || 1)
  let axisY = top + maxV * scale
  if (axisY - top < PB_LABEL_ROW) {
    axisY = top + PB_LABEL_ROW
    scale = (bottom - axisY) / (-minV || 1)
  }
  if (maxV > 0 && bottom - axisY < PB_LABEL_ROW) {
    axisY = bottom - PB_LABEL_ROW
    scale = (axisY - top) / maxV
  }
  const slot = width / points.length
  const barW = Math.min(slot * 0.64, 40)
  const center = (k: number) => slot * (k + 0.5)
  const bars = points.map((p, k) => {
    const h = Math.abs(p.eur) * scale
    return {
      x: center(k) - barW / 2,
      y: p.eur >= 0 ? axisY - h : axisY,
      w: barW,
      h,
      positive: p.eur > 0,
    }
  })
  const markerX = center(0) + paybackYears * slot

  const labels: PaybackLabel[] = []
  const place = (label: PaybackLabel) => {
    const box = { x: label.x, y: label.y, w: label.w, h: label.size * 1.2 }
    if (labels.some((l) => overlaps(box, { x: l.x, y: l.y, w: l.w, h: l.size * 1.2 }))) return false
    labels.push(label)
    return true
  }
  const clampX = (x: number, w: number) => Math.min(Math.max(x, 0), width - w)

  // Beträge zuerst: Start unter dem ersten Balken, Ende über dem letzten.
  const startW = textWidthAt(texts.startAmount, PB_AMOUNT_PT, true)
  place({
    text: texts.startAmount,
    x: 0,
    y: axisY - minV * scale + 3,
    w: startW,
    bold: true,
    color: muted,
    size: PB_AMOUNT_PT,
  })
  const endW = textWidthAt(texts.endAmount, PB_AMOUNT_PT + 1, true)
  const endY = bars.at(-1)!.y - (PB_AMOUNT_PT + 1) * 1.2 - 2
  place({
    text: texts.endAmount,
    x: width - endW,
    y: endY,
    w: endW,
    bold: true,
    color: PDF_COLORS.accent,
    size: PB_AMOUNT_PT + 1,
  })

  // „bezahlt" mittig über der Marke; stösst es an den Endbetrag, links daneben, sonst eine Zeile tiefer.
  const paidW = textWidthAt(texts.paid, 11, true)
  const markerTop = Math.min(top, endY)
  const paid = (x: number, y: number) =>
    place({
      text: texts.paid,
      x: clampX(x, paidW),
      y,
      w: paidW,
      bold: true,
      color: PDF_COLORS.ink,
      size: 11,
    })
  // Reicht der Platz über der Achse nicht, steht „bezahlt" unter ihr, rechts der Marke: dort liegen
  // nur die Jahreszahlen der Balken über null, die Balken unter null stehen links der Marke.
  const above = [markerX - paidW / 2, markerX - paidW - 4].some((x) => paid(x, markerTop - 2))
  const belowY = axisY + PB_LABEL_ROW + 4
  if (!above) [markerX + 4, markerX - paidW / 2].some((x) => paid(x, belowY))

  // Jahreszahlen an der Achse: über ihr bei Balken unter null, darunter bei Balken über null.
  const yearLabel = (k: number) => {
    const t = texts.yearLabels[k]!
    const w = textWidthAt(t, PB_LABEL_PT)
    const positive = points[k]!.eur > 0
    const x = clampX(center(k) - w / 2, w)
    // Die Marke darf keine Zahl durchstreichen.
    if (markerX > x - 2 && markerX < x + w + 2) return
    place({
      text: t,
      x,
      y: positive ? axisY + 3 : axisY - PB_LABEL_PT * 1.2 - 2,
      w,
      bold: false,
      color: muted,
      size: PB_LABEL_PT,
    })
  }
  yearLabel(0)
  yearLabel(points.length - 1)
  for (let k = 1; k < points.length - 1; k += 1) yearLabel(k)

  const paidLabel = labels.find((l) => l.text === texts.paid)
  const marker =
    paidLabel && paidLabel.y > axisY
      ? { x: markerX, y1: axisY, y2: paidLabel.y + 12 }
      : { x: markerX, y1: markerTop + 12, y2: axisY }
  return { axisY, bars, marker, labels }
}

export function PaybackBlock({
  points,
  paybackYears,
  copy,
  height,
}: {
  points: { year: number; eur: number }[]
  paybackYears: number
  copy: NonNullable<CustomerBriefCopy['payback']>
  height: number
}) {
  const width = BRIEF_CONTENT_WIDTH
  const l = paybackChartOf(points, paybackYears, copy, width, height)
  return (
    <View>
      <Text style={title}>{copy.title}</Text>
      <View style={{ width, height, position: 'relative' }}>
        <Svg width={width} height={height} style={{ position: 'absolute', top: 0, left: 0 }}>
          {l.bars.map((bar, i) => (
            <Rect
              key={i}
              x={bar.x}
              y={bar.y}
              width={bar.w}
              height={Math.max(bar.h, 0.5)}
              fill={bar.positive ? PDF_COLORS.accent : GRAY}
            />
          ))}
          <Line
            x1={0}
            y1={l.axisY}
            x2={width}
            y2={l.axisY}
            stroke={PDF_COLORS.ink}
            strokeWidth={1}
          />
          <Line
            x1={l.marker.x}
            y1={l.marker.y1}
            x2={l.marker.x}
            y2={l.marker.y2}
            stroke={PDF_COLORS.ink}
            strokeWidth={1}
            strokeDasharray="2 2"
          />
        </Svg>
        {l.labels.map((label) => (
          <Text
            key={label.text + label.x}
            style={{
              position: 'absolute',
              left: label.x,
              top: label.y,
              fontSize: label.size,
              lineHeight: 1.2,
              fontWeight: label.bold ? 700 : 400,
              color: label.color,
            }}
          >
            {label.text}
          </Text>
        ))}
      </View>
    </View>
  )
}

// ── Waagrechte Balken (Stromkosten, Preisszenarien) ──────────────────────────────────────────────

const H_LABEL_W = 180
const H_VALUE_W = 92

export function HBars({
  rows,
  rowH,
  size,
  colors,
}: {
  rows: { label: string; value: string; share: number | null; emphasis: boolean }[]
  rowH: number
  size: number
  colors: string[]
}) {
  const barArea = BRIEF_CONTENT_WIDTH - H_LABEL_W - H_VALUE_W
  const barH = Math.min(rowH - 6, 22)
  return (
    <View>
      {rows.map((row, i) => (
        <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', height: rowH }}>
          <Text
            style={{
              width: H_LABEL_W,
              fontSize: size,
              lineHeight: 1.2,
              fontWeight: row.emphasis ? 700 : 400,
              color: PDF_COLORS.ink,
            }}
          >
            {fitText(row.label, H_LABEL_W - 8, size, row.emphasis)}
          </Text>
          {row.share !== null && (
            <View
              style={{
                width: Math.max(2, barArea * row.share),
                height: barH,
                backgroundColor: colors[i] ?? PDF_COLORS.accent,
                borderRadius: 3,
              }}
            />
          )}
          <Text
            style={{
              marginLeft: 8,
              fontSize: size,
              lineHeight: 1.2,
              fontWeight: 700,
              color: row.emphasis ? PDF_COLORS.accent : row.share === null ? muted : PDF_COLORS.ink,
            }}
          >
            {row.value}
          </Text>
        </View>
      ))}
    </View>
  )
}

export function CostsBlock({
  costs,
  brief,
  rowH,
}: {
  costs: NonNullable<CustomerBriefCopy['costs']>
  brief: NonNullable<CustomerBrief['costs']>
  rowH: number
}) {
  const max = Math.max(...brief.bars.map((bar) => bar.eur), 1)
  return (
    <View>
      <Text style={title}>{costs.title}</Text>
      <HBars
        rows={costs.rows.map((row, i) => ({
          label: row.label,
          value: row.amount,
          share: Math.max(0, brief.bars[i]!.eur) / max,
          emphasis: row.emphasis,
        }))}
        rowH={rowH}
        size={13}
        colors={brief.bars.map((bar) =>
          bar.emphasis ? PDF_COLORS.accent : bar.id === 'today' ? GRAY : CHART_COLORS.seriesSoft,
        )}
      />
    </View>
  )
}

export function OutlookBlock({
  outlook,
  rowH,
}: {
  outlook: NonNullable<CustomerBriefCopy['outlook']>
  rowH: number
}) {
  const max = Math.max(1, ...outlook.rows.map((row) => row.years ?? 0))
  return (
    <View>
      <Text style={title}>{outlook.title}</Text>
      <Text style={[text(TEXT_PT), { marginBottom: 6 }]}>{outlook.sentence}</Text>
      <HBars
        rows={outlook.rows.map((row) => ({
          label: row.label,
          value: row.value,
          share: row.years === null ? null : row.years / max,
          emphasis: false,
        }))}
        rowH={rowH}
        size={12}
        colors={[CHART_COLORS.seriesSoft, CHART_COLORS.seriesMid, PDF_COLORS.accent]}
      />
    </View>
  )
}

// ── Ring ────────────────────────────────────────────────────────────────────────────────────────

const RING_COLORS: Record<BriefRingPart['key'], string> = {
  pv: PDF_COLORS.accent,
  storage: RED,
  switch: CHART_COLORS.seriesSoft,
  control: PDF_COLORS.accent,
  peak: RED,
}

export function Ring({
  ring,
  parts,
}: {
  ring: NonNullable<CustomerBriefCopy['ring']>
  parts: BriefRingPart[]
}) {
  const size = RING_SIZE
  const stroke = 17
  const r = (size - stroke) / 2
  const total = parts.reduce((sum, p) => sum + p.eur, 0)
  let angle = 0
  const arcs = parts.map((p) => {
    const sweep = (p.eur / total) * 360
    const arc = { key: p.key, start: angle, end: angle + sweep }
    angle += sweep
    return arc
  })
  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', top: 0, left: 0 }}>
        {arcs.map((arc) => (
          <Path
            key={arc.key}
            d={arcPath(size / 2, size / 2, r, arc.start, Math.min(arc.end, arc.start + 359.99))}
            stroke={RING_COLORS[arc.key]}
            strokeWidth={stroke}
            fill="none"
          />
        ))}
      </Svg>
      <View
        style={{
          position: 'absolute',
          top: size / 2 - 21,
          left: stroke,
          width: size - 2 * stroke,
          alignItems: 'center',
        }}
      >
        <Text style={{ fontSize: 9, lineHeight: 1.2, color: muted }}>{ring.qualifier}</Text>
        <Text style={{ fontSize: 12.5, lineHeight: 1.2, fontWeight: 700, color: PDF_COLORS.ink }}>
          {fitText(ring.total, size - 2 * stroke - 4, 12.5, true)}
        </Text>
        <Text style={{ fontSize: 9, lineHeight: 1.2, color: muted }}>{ring.perYear}</Text>
      </View>
    </View>
  )
}

/** Legende untereinander, oder mit `columns` nebeneinander über die ganze Breite. */
export function RingLegend({
  ring,
  width,
  columns = false,
}: {
  ring: NonNullable<CustomerBriefCopy['ring']>
  width: number
  columns?: boolean
}) {
  const itemW = columns ? width / ring.legend.length : undefined
  return (
    <View style={{ width, flexDirection: columns ? 'row' : 'column' }}>
      {ring.legend.map((item) => (
        <View
          key={item.key}
          style={{ flexDirection: 'row', marginBottom: 6, ...(itemW ? { width: itemW } : {}) }}
        >
          <View
            style={{
              width: 9,
              height: 9,
              backgroundColor: RING_COLORS[item.key],
              borderRadius: 2,
              marginTop: 2.5,
              marginRight: 6,
            }}
          />
          <View style={itemW ? { width: itemW - 21 } : {}}>
            <Text style={{ fontSize: 11, lineHeight: 1.25, color: PDF_COLORS.text }}>
              {item.label}
            </Text>
            <Text
              style={{ fontSize: 12, lineHeight: 1.25, fontWeight: 700, color: PDF_COLORS.ink }}
            >
              {item.amount}
            </Text>
          </View>
        </View>
      ))}
    </View>
  )
}

// ── Stromspitzen ────────────────────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`)
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const PEAK_LABEL_PT = 10
const Y_GUTTER = 34

export type PeaksChartLayout = {
  plot: { left: number; right: number; top: number; bottom: number }
  yMaxKw: number
  bars: { day: string; x: number; w: number; baseTop: number; peakTop: number; above: number }[]
  capLines: { x: number; y: number }[][]
  months: { text: string; x: number; w: number }[]
}

/** Ein Balken je Tag über die volle Breite, Begrenzung als Treppenlinie, Monatsnamen ohne Überdeckung. */
export function peaksChartOf(peaks: BriefPeaks, width: number, height: number): PeaksChartLayout {
  const plot = { left: Y_GUTTER, right: width, top: 6, bottom: height - PEAK_LABEL_PT * 1.3 - 2 }
  const first = dayMs(peaks.dailyPeaks[0]!.day)
  const last = dayMs(peaks.dailyPeaks.at(-1)!.day)
  const days = Math.round((last - first) / DAY_MS) + 1
  const slot = (plot.right - plot.left) / days
  const gap = slot >= 2 ? slot * 0.25 : 0
  const barW = gap > 0 ? slot - gap : slot + 0.3
  const xOf = (i: number) => plot.left + i * slot

  const capByDay = new Map<string, number>()
  for (let i = 0; i < days; i += 1) {
    const day = dayKey(first + i * DAY_MS)
    const cap = capOfDay(day, peaks.capSegments)
    if (cap !== null) capByDay.set(day, cap)
  }
  const yMaxKw = niceCeil(Math.max(...peaks.dailyPeaks.map((p) => p.peakKw), ...capByDay.values()))
  const y = (kw: number) => plot.bottom - (Math.max(0, kw) / yMaxKw) * (plot.bottom - plot.top)

  const bars = peaks.dailyPeaks.map((p) => {
    const i = Math.round((dayMs(p.day) - first) / DAY_MS)
    const split = splitAtCap(p.peakKw, capByDay.get(p.day) ?? null)
    return {
      day: p.day,
      x: xOf(i) + gap / 2,
      w: barW,
      baseTop: y(split.base),
      peakTop: y(p.peakKw),
      above: split.above,
    }
  })

  const capLines: { x: number; y: number }[][] = []
  let current: { x: number; y: number }[] | null = null
  let previous: number | null = null
  for (let i = 0; i <= days; i += 1) {
    const cap = i < days ? (capByDay.get(dayKey(first + i * DAY_MS)) ?? null) : null
    if (current && cap !== previous) current.push({ x: xOf(i), y: y(previous!) })
    if (cap === null) {
      current = null
    } else {
      if (!current) capLines.push((current = []))
      if (cap !== previous || current.length === 0) current.push({ x: xOf(i), y: y(cap) })
    }
    previous = cap
  }

  const names = countryDisplay(peaks.country).monthsShort
  const months: PeaksChartLayout['months'] = []
  for (let i = 0; i < days;) {
    const month = new Date(first + i * DAY_MS).getUTCMonth()
    let end = i
    while (end + 1 < days && new Date(first + (end + 1) * DAY_MS).getUTCMonth() === month) end += 1
    const label = names[month]!
    const w = textWidthAt(label, PEAK_LABEL_PT)
    const x = Math.min(Math.max((xOf(i) + xOf(end + 1)) / 2 - w / 2, plot.left), plot.right - w)
    const prev = months.at(-1)
    if (!prev || x >= prev.x + prev.w + 4) months.push({ text: label, x, w })
    i = end + 1
  }
  return { plot, yMaxKw, bars, capLines, months }
}

export function PeaksBlock({
  peaks,
  copy,
  chartH,
}: {
  peaks: BriefPeaks
  copy: NonNullable<CustomerBriefCopy['peaks']>
  chartH: number
}) {
  const width = BRIEF_CONTENT_WIDTH
  const height = chartH + PEAK_LABEL_PT * 1.3 + 2
  const l = peaksChartOf(peaks, width, height)
  const kw = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 })
  const legend = [
    { text: copy.legendBase, color: GRAY },
    ...(copy.legendAbove ? [{ text: copy.legendAbove, color: RED }] : []),
  ]
  return (
    <View>
      <Text style={title}>{copy.title}</Text>
      <Text style={[text(TEXT_PT), { marginBottom: 6 }]}>{copy.sentence}</Text>
      {copy.legendAbove && (
        <View style={{ flexDirection: 'row', height: 16 }}>
          {legend.map((item) => (
            <View
              key={item.text}
              style={{ flexDirection: 'row', alignItems: 'center', marginRight: 18 }}
            >
              <View
                style={{
                  width: 9,
                  height: 9,
                  backgroundColor: item.color,
                  borderRadius: 2,
                  marginRight: 5,
                }}
              />
              <Text style={{ fontSize: SMALL_PT, lineHeight: 1.2, color: muted }}>{item.text}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={{ width, height, position: 'relative' }}>
        <Svg width={width} height={height} style={{ position: 'absolute', top: 0, left: 0 }}>
          <Line
            x1={l.plot.left}
            y1={l.plot.top}
            x2={l.plot.right}
            y2={l.plot.top}
            stroke={PDF_COLORS.border}
            strokeWidth={0.5}
          />
          {l.bars.map((bar) => (
            <Rect
              key={bar.day}
              x={bar.x}
              y={bar.baseTop}
              width={bar.w}
              height={l.plot.bottom - bar.baseTop}
              fill={GRAY}
            />
          ))}
          {l.bars
            .filter((bar) => bar.above > 0)
            .map((bar) => (
              <Rect
                key={`a-${bar.day}`}
                x={bar.x}
                y={bar.peakTop}
                width={bar.w}
                height={bar.baseTop - bar.peakTop}
                fill={RED}
              />
            ))}
          <Line
            x1={l.plot.left}
            y1={l.plot.bottom}
            x2={l.plot.right}
            y2={l.plot.bottom}
            stroke={muted}
            strokeWidth={0.6}
          />
          {l.capLines.map((pts, i) => (
            <Polyline
              key={`h-${i}`}
              points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
              stroke="#ffffff"
              strokeWidth={3}
              fill="none"
            />
          ))}
          {l.capLines.map((pts, i) => (
            <Polyline
              key={`c-${i}`}
              points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
              stroke={PDF_COLORS.accent}
              strokeWidth={1.5}
              fill="none"
            />
          ))}
        </Svg>
        <Text
          style={{
            position: 'absolute',
            left: 0,
            top: l.plot.top - 5,
            width: Y_GUTTER - 5,
            textAlign: 'right',
            fontSize: PEAK_LABEL_PT,
            lineHeight: 1.15,
            color: muted,
          }}
        >
          {`${kw.format(l.yMaxKw)}\nkW`}
        </Text>
        <Text
          style={{
            position: 'absolute',
            left: 0,
            top: l.plot.bottom - 7,
            width: Y_GUTTER - 5,
            textAlign: 'right',
            fontSize: PEAK_LABEL_PT,
            lineHeight: 1.2,
            color: muted,
          }}
        >
          0
        </Text>
        {l.months.map((m) => (
          <Text
            key={m.text + m.x}
            style={{
              position: 'absolute',
              left: m.x,
              top: l.plot.bottom + 2,
              fontSize: PEAK_LABEL_PT,
              lineHeight: 1.2,
              color: muted,
            }}
          >
            {m.text}
          </Text>
        ))}
      </View>
    </View>
  )
}
