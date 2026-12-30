import { Line, Rect, Svg, Text, View } from '@react-pdf/renderer'

import { Swatch } from './customer-brief-charts'
import {
  BRIEF_CONTENT_WIDTH,
  fitSize,
  GRAY,
  Label,
  LABEL_LINE,
  linesOf,
  muted,
  SLATE,
  SMALL_PT,
  type ChartLabel,
} from './customer-brief-style'
import type { ReportPvMonth } from './customer-report-plants'
import type { ReportTariffCopy, ReportTariffTone } from './customer-report-chapters-copy'
import { textWidthAt } from './executive-summary-charts'
import { CHART_COLORS, PDF_COLORS } from './theme'

/** Die Diagramme, die nur der Bericht hat; neben jeder Komponente steht ihre Höhenschätzung. */

const W = BRIEF_CONTENT_WIDTH
const AXIS_PT = 9.4
const NUMBER_PT = 9.75
const MONTH_H = AXIS_PT * 1.3 + 3

// ── Legende und Monatszeile ─────────────────────────────────────────────────────────────────────

export const LEGEND_H = SMALL_PT * 1.4

export function Legend({ items }: { items: { text: string; color: string | null }[] }) {
  return (
    <View style={{ flexDirection: 'row', height: LEGEND_H }}>
      {items.map((item) => (
        <View
          key={item.text}
          style={{ flexDirection: 'row', alignItems: 'center', marginRight: 15 }}
        >
          {item.color && <Swatch color={item.color} />}
          <Text style={{ fontSize: SMALL_PT, lineHeight: 1.2, color: muted }}>{item.text}</Text>
        </View>
      ))}
    </View>
  )
}

/** 1 pt Luft: fehlt der Zeile beim Runden ein Bruchteil, lässt react-pdf die Monate weg. */
function MonthRow({ months, left = 0 }: { months: string[]; left?: number }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        height: MONTH_H + 1,
        marginBottom: -1,
        paddingTop: 3,
        paddingLeft: left,
      }}
    >
      {months.map((month, i) => (
        <Text
          key={i}
          style={{
            width: (W - left) / months.length,
            textAlign: 'center',
            fontSize: AXIS_PT,
            lineHeight: 1.3,
            color: muted,
          }}
        >
          {month}
        </Text>
      ))}
    </View>
  )
}

// ── Eigener PV-Strom und Netzbezug je Monat ─────────────────────────────────────────────────────

const YIELD_LEFT = 50
/** Weisse Fuge zwischen den zwei Teilen einer Säule. */
const SEAM = 1.5
const AXIS_FORMAT = new Intl.NumberFormat('de-DE')

/** Runde Achsenwerte von 0 bis über `max`, vier bis sechs Stufen. */
export function axisTicksOf(max: number): number[] {
  if (!(max > 0)) return [0, 1]
  const power = 10 ** Math.floor(Math.log10(max / 4))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * power).find((s) => max / s <= 5)!
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step)
}

export const yieldH = (chartH: number) => chartH + MONTH_H

export function YieldChart({
  months,
  labels,
  chartH,
}: {
  months: ReportPvMonth[]
  labels: string[]
  chartH: number
}) {
  const ticks = axisTicksOf(Math.max(...months.map((m) => m.ownKwh + m.gridKwh)))
  const top = (AXIS_PT * LABEL_LINE) / 2
  const y = (kwh: number) => chartH - (kwh / ticks.at(-1)!) * (chartH - top)
  const slot = (W - YIELD_LEFT) / months.length
  const w = Math.min(slot * 0.62, 26)
  return (
    <View>
      <View style={{ width: W, height: chartH, position: 'relative' }}>
        <Svg width={W} height={chartH + 1} style={{ position: 'absolute', top: 0, left: 0 }}>
          {ticks.slice(1).map((tick) => (
            <Line
              key={tick}
              x1={YIELD_LEFT}
              x2={W}
              y1={y(tick)}
              y2={y(tick)}
              stroke={PDF_COLORS.border}
              strokeWidth={0.8}
            />
          ))}
          {months.map((m, i) => {
            const x = YIELD_LEFT + slot * i + (slot - w) / 2
            const seam = y(m.ownKwh)
            const seamH = m.ownKwh > 0 && m.gridKwh > 0 ? SEAM : 0
            return [
              <Rect
                key={`g-${i}`}
                x={x}
                y={y(m.ownKwh + m.gridKwh)}
                width={w}
                height={Math.max(0, seam - y(m.ownKwh + m.gridKwh) - seamH)}
                rx={1.5}
                fill={GRAY}
              />,
              <Rect
                key={`o-${i}`}
                x={x}
                y={seam}
                width={w}
                height={Math.max(0, chartH - seam)}
                fill={PDF_COLORS.accent}
              />,
            ]
          })}
          <Line
            x1={YIELD_LEFT}
            x2={W}
            y1={chartH}
            y2={chartH}
            stroke={PDF_COLORS.ink}
            strokeWidth={0.9}
          />
        </Svg>
        {ticks.map((tick) => (
          <Text
            key={tick}
            style={{
              position: 'absolute',
              left: 0,
              top: y(tick) - top,
              width: YIELD_LEFT - 6,
              textAlign: 'right',
              fontSize: AXIS_PT,
              lineHeight: LABEL_LINE,
              color: muted,
            }}
          >
            {AXIS_FORMAT.format(tick)}
          </Text>
        ))}
      </View>
      <MonthRow months={labels} left={YIELD_LEFT} />
    </View>
  )
}

// ── Kosten je Tarif ─────────────────────────────────────────────────────────────────────────────

const TONE_COLOR: Record<ReportTariffTone, string> = {
  best: PDF_COLORS.navy,
  contract: '#5b78bf',
  spot: CHART_COLORS.seriesSoft,
  today: SLATE,
  'contract-today': GRAY,
}
const NAME_PT = 10.8
const SUB_PT = 9.4
const AMOUNT_PT = 11.6
const NAME_W = 190
const BAR_X = 205
const AMOUNT_GAP = 9
const BAR_H = 22

type TariffBarCopy = ReportTariffCopy['bars'][number]

const nameLines = (bar: TariffBarCopy) => linesOf(bar.name, NAME_PT, NAME_W, true)
const tariffRowH = (bar: TariffBarCopy, rowH: number) =>
  Math.max(rowH, nameLines(bar) * NAME_PT * 1.25 + (bar.sub ? SUB_PT * 1.3 : 0) + 7)

export const tariffBarsH = (bars: TariffBarCopy[], rowH: number): number =>
  bars.reduce((sum, bar) => sum + tariffRowH(bar, rowH), 0)

/** Balkenbreiten im selben Massstab; jeder Betrag hat rechts neben seinem Balken Platz. */
export function tariffBarWidths(amounts: string[], values: number[]): number[] {
  const scale = Math.min(
    ...values.map(
      (value, i) =>
        (W - BAR_X - AMOUNT_GAP - textWidthAt(amounts[i]!, AMOUNT_PT, true)) / Math.max(value, 1),
    ),
  )
  return values.map((value) => Math.max(1, value * scale))
}

export function TariffBars({
  bars,
  values,
  rowH,
}: {
  bars: TariffBarCopy[]
  values: number[]
  rowH: number
}) {
  const widths = tariffBarWidths(
    bars.map((bar) => bar.amount),
    values,
  )
  return (
    <View>
      {bars.map((bar, i) => (
        <View
          key={bar.name}
          style={{ flexDirection: 'row', alignItems: 'center', height: tariffRowH(bar, rowH) }}
        >
          <View style={{ width: BAR_X, paddingRight: BAR_X - NAME_W }}>
            <Text
              style={{
                fontSize: NAME_PT,
                lineHeight: 1.25,
                fontWeight: 700,
                color: PDF_COLORS.text,
              }}
            >
              {bar.name}
            </Text>
            {bar.sub && (
              <Text
                style={{
                  fontSize: fitSize([bar.sub], NAME_W / 0.95, SUB_PT),
                  lineHeight: 1.3,
                  color: muted,
                }}
              >
                {bar.sub}
              </Text>
            )}
          </View>
          <View
            style={{
              width: widths[i]!,
              height: BAR_H,
              borderRadius: 2,
              backgroundColor: TONE_COLOR[bar.tone],
            }}
          />
          <Text
            style={{
              marginLeft: AMOUNT_GAP,
              fontSize: AMOUNT_PT,
              lineHeight: 1.25,
              fontWeight: 700,
              color: PDF_COLORS.ink,
            }}
          >
            {bar.amount}
          </Text>
        </View>
      ))}
    </View>
  )
}

// ── Börsenpreis gegen den Bezug, je Monat ───────────────────────────────────────────────────────

export type SpotChartLayout = {
  axisY: number
  bars: { x: number; y: number; w: number; h: number; dearer: boolean }[]
  labels: ChartLabel[]
}

/** Teurer nach oben, billiger nach unten; jede Säule trägt ihre Zahl. */
export function spotChartOf(eur: number[], values: string[], height: number): SpotChartLayout {
  const slot = W / eur.length
  const w = Math.min(slot * 0.6, 26)
  const size = fitSize(values, slot - 2, NUMBER_PT, true)
  const labelH = size * LABEL_LINE + 2
  const up = Math.max(0, ...eur)
  const down = Math.max(0, ...eur.map((v) => -v))
  // Eine Null steht mit ihrer Zahl über der Achse.
  const top = eur.some((v) => v >= 0) ? labelH : 1
  const bottom = down > 0 ? labelH : 1
  const scale = (height - top - bottom) / Math.max(up + down, 1)
  const axisY = top + up * scale
  const bars = eur.map((v, i) => ({
    x: slot * i + (slot - w) / 2,
    y: v > 0 ? axisY - v * scale : axisY,
    w,
    h: Math.abs(v) * scale,
    dearer: v > 0,
  }))
  const labels = values.map((value, i): ChartLabel => {
    const width = textWidthAt(value, size, true)
    const bar = bars[i]!
    return {
      text: value,
      x: slot * (i + 0.5) - width / 2,
      y: eur[i]! < 0 ? bar.y + bar.h + 2 : bar.y - labelH + 1,
      w: width,
      size,
      bold: true,
      color: PDF_COLORS.ink,
    }
  })
  return { axisY, bars, labels }
}

export const spotChartH = (chartH: number) => chartH + MONTH_H

export function SpotChart({
  eur,
  months,
  chartH,
}: {
  eur: number[]
  months: { label: string; value: string }[]
  chartH: number
}) {
  const l = spotChartOf(
    eur,
    months.map((m) => m.value),
    chartH,
  )
  return (
    <View>
      <View style={{ width: W, height: chartH, position: 'relative' }}>
        <Svg width={W} height={chartH} style={{ position: 'absolute', top: 0, left: 0 }}>
          {l.bars.map((bar, i) => (
            <Rect
              key={i}
              x={bar.x}
              y={bar.y}
              width={bar.w}
              height={bar.h}
              rx={bar.h > 4 ? 1.5 : 0}
              fill={bar.dearer ? GRAY : PDF_COLORS.accent}
            />
          ))}
          <Line x1={0} x2={W} y1={l.axisY} y2={l.axisY} stroke={PDF_COLORS.ink} strokeWidth={0.9} />
        </Svg>
        {l.labels.map((label, i) => (
          <Label key={i} label={label} />
        ))}
      </View>
      <MonthRow months={months.map((m) => m.label)} />
    </View>
  )
}
