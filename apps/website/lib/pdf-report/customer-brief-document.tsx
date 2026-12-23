import { Document, Line, Page, Path, Polyline, Rect, Svg, Text, View } from '@react-pdf/renderer'
import { countryDisplay } from 'shared'

import type { BriefPeaks, BriefRingPart, CustomerBrief } from './customer-brief'
import type { BriefRun, CustomerBriefCopy } from './customer-brief-copy'
import { arcPath } from './executive-summary-donut'
import { textWidthAt } from './executive-summary-charts'
import { capOfDay, niceCeil, splitAtCap } from './executive-summary-load-chart'
import { CHART_COLORS, PDF_COLORS, PDF_TYPE } from './theme'

/**
 * Die Kurzfassung als react-pdf-Dokument: A4, Rand 42 pt, ein oder zwei Seiten. Alle Diagramme sind
 * native Zeichnung (Svg) mit Beschriftung als Text in der Report-Schrift; nichts unter 9 pt.
 * Welche Blöcke auf welcher Seite stehen, entscheidet `customerBriefLayout` vor dem Rendern.
 */

const PAGE_W = 595
const PAGE_H = 842
const MARGIN = 42
export const BRIEF_CONTENT_WIDTH = PAGE_W - 2 * MARGIN

const HEADER_H = 14
const HEADER_GAP = 18
const FOOT_GAP = 8
const FOOT_PT = 9
const FOOT_LINE = FOOT_PT * 1.3
const PAGE_NUMBER_W = 64

const TITLE_PT = 17
const TEXT_PT = 12
const SMALL_PT = 10

const GRAY = '#94a3b8'
const RED = '#e5484d'

// ── Text-Masse ──────────────────────────────────────────────────────────────────────────────────

/** Zeilen eines Satzes bei Wortumbruch (konservativ geschätzt). */
export function linesOf(text: string, size: number, width: number, bold = false): number {
  let lines = 1
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && textWidthAt(next, size, bold) > width) {
      lines += 1
      line = word
    } else {
      line = next
    }
  }
  return lines
}

/** Kürzt auf die Breite, mit „…" am Ende. */
export function fitText(text: string, width: number, size: number, bold = false): string {
  if (textWidthAt(text, size, bold) <= width) return text
  let cut = text
  while (cut.length > 1 && textWidthAt(`${cut}…`, size, bold) > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

const runsText = (runs: BriefRun[]) => runs.map((r) => r.text).join('')

// ── Masse der Blöcke ────────────────────────────────────────────────────────────────────────────

const HERO_PAD_V = 20
const HERO_PAD_H = 26
const HERO_LABEL_PT = 19
const HERO_NUMBER_MAX = 96
const HERO_UNIT_PT = 44
const HERO_AT_LEAST_PT = 22
const HERO_SUB_PT = 13
const HERO_INNER = BRIEF_CONTENT_WIDTH - 2 * HERO_PAD_H
/** Platz unter der grossen Zahl für das Komma, das unter die Zeile reicht. */
const HERO_COMMA = 0.14

const TILE_GAP = 14
const TILE_PAD = 15
const TILE_INNER = (BRIEF_CONTENT_WIDTH - TILE_GAP) / 2 - 2 * TILE_PAD - 2

export const PEAKS_CHART_MIN = 105

type Spacing = { gap: number; paybackChart: number; peaksChart: number; outlookRow: number }
const NORMAL: Spacing = { gap: 18, paybackChart: 150, peaksChart: 125, outlookRow: 22 }
const COMPACT: Spacing = { gap: 11, paybackChart: 120, peaksChart: PEAKS_CHART_MIN, outlookRow: 17 }

const titleH = TITLE_PT * 1.25 + 7
const textH = (text: string, size = TEXT_PT, width = BRIEF_CONTENT_WIDTH) =>
  linesOf(text, size, width) * size * 1.35

/** Die Schriftgrösse der grossen Zahl: höchstens 96 pt, einzeilig in der Breite des Kastens. */
export function heroNumberSize(hero: CustomerBriefCopy['hero']): number {
  if (!hero.number) return 0
  const others =
    (hero.atLeast ? textWidthAt(hero.atLeast, HERO_AT_LEAST_PT, true) + 12 : 0) +
    (hero.unit ? textWidthAt(hero.unit, HERO_UNIT_PT, true) + 14 : 0)
  const perPt = textWidthAt(hero.number, 1, true)
  return Math.min(HERO_NUMBER_MAX, Math.floor(((HERO_INNER - others) / perPt) * 10) / 10)
}

function heroH(copy: CustomerBriefCopy): number {
  const h = copy.hero
  const label = linesOf(h.label, HERO_LABEL_PT, HERO_INNER, true) * HERO_LABEL_PT * 1.25
  const number = h.number ? heroNumberSize(h) * (1 + HERO_COMMA) + 6 : 0
  const sub = h.sub ? HERO_SUB_PT * 1.35 + 8 : 0
  return 2 * HERO_PAD_V + label + number + sub
}

function tilesH(copy: CustomerBriefCopy): number {
  const t = copy.tiles!
  const subLines = (lines: string[]) =>
    lines.reduce((sum, l) => sum + linesOf(l, 12, TILE_INNER), 0)
  const sub = Math.max(subLines(t.invest.sub) + 1, subLines(t.saving.sub))
  const label = Math.max(
    linesOf(t.invest.label, 13, TILE_INNER),
    linesOf(t.saving.label, 13, TILE_INNER),
  )
  return 2 * TILE_PAD + label * 13 * 1.3 + 4 + 32 * 1.15 + 4 + sub * 12 * 1.35 + 2
}

const RING_SIZE = 108

type BlockId =
  | 'hero'
  | 'tiles'
  | 'payback'
  | 'ring'
  | 'costs'
  | 'tariffLine'
  | 'peaks'
  | 'aside'
  | 'outlook'
  | 'incentives'

const ASIDE_RING_W = 250
const ASIDE_PAD = 14
const CARD_GAP = 10
const CARD_PAD = 12

function asideTextWidth(withRing: boolean): number {
  return BRIEF_CONTENT_WIDTH - 2 * ASIDE_PAD - 2 - (withRing ? ASIDE_RING_W + 12 : 0)
}

function blockH(id: BlockId, b: CustomerBrief, copy: CustomerBriefCopy, sp: Spacing): number {
  switch (id) {
    case 'hero':
      return heroH(copy)
    case 'tiles':
      return tilesH(copy)
    case 'payback':
      return titleH + sp.paybackChart
    case 'ring':
      return copy.ring
        ? titleH + RING_SIZE + copy.ring.notes.reduce((sum, n) => sum + textH(n, SMALL_PT), 0)
        : titleH + textH(copy.ringSentence!)
    case 'costs':
      return titleH + copy.costs!.rows.length * 27
    case 'tariffLine':
      return textH(copy.tariffLine!, 13)
    case 'peaks': {
      const p = copy.peaks!
      return titleH + textH(p.sentence) + 6 + (p.legendAbove ? 16 : 0) + sp.peaksChart + 14
    }
    case 'aside': {
      const a = copy.storageAside!
      const withRing = b.case === 'pv' && copy.ring !== null
      const text = 16 * 1.25 + 6 + textH(runsText(a.body), TEXT_PT, asideTextWidth(withRing))
      return 2 * ASIDE_PAD + 2 + Math.max(text, withRing ? RING_SIZE : 0)
    }
    case 'outlook': {
      const o = copy.outlook!
      return titleH + textH(o.sentence) + 6 + o.rows.length * sp.outlookRow
    }
    case 'incentives': {
      const i = copy.incentives!
      const cardW = (BRIEF_CONTENT_WIDTH - 2 * CARD_GAP) / 3 - 2 * CARD_PAD
      const cardText = Math.max(...i.cards.map((c) => linesOf(c.text, 11, cardW))) * 11 * 1.3
      const card = 2 * CARD_PAD + 12 * 1.3 + 4 + 22 * 1.15 + 4 + cardText
      return titleH + card + (i.sentence ? 10 + textH(runsText(i.sentence)) : 0)
    }
  }
}

function footerH(lines: string[]): number {
  return (
    FOOT_GAP +
    1 +
    linesOf(lines.join(' '), FOOT_PT, BRIEF_CONTENT_WIDTH - PAGE_NUMBER_W) * FOOT_LINE
  )
}

const available = (footer: string[]) =>
  PAGE_H - 2 * MARGIN - HEADER_H - HEADER_GAP - footerH(footer) - 6

function pageH(ids: BlockId[], b: CustomerBrief, copy: CustomerBriefCopy, sp: Spacing): number {
  return ids.reduce((sum, id) => sum + blockH(id, b, copy, sp), 0) + sp.gap * (ids.length - 1)
}

export type CustomerBriefLayout = {
  pages: { blocks: BlockId[]; footnotes: string[]; spacing: Spacing }[]
}

/**
 * Seite 1: Hauptaussage und was dazu gehört; Seite 2: Stromspitzen, Speicher, Preisszenarien,
 * Förderung und Steuer. Passt alles auf eine Seite — immer dann, wenn für Seite 2 nur die
 * Stromspitzen blieben —, hat das PDF eine Seite. Reicht der Platz nicht, werden Abstände und
 * Diagramme kleiner, nie die Stromspitzen unter 105 pt.
 */
export function customerBriefLayout(
  b: CustomerBrief,
  copy: CustomerBriefCopy,
): CustomerBriefLayout {
  const page1: BlockId[] = [
    'hero',
    ...(copy.tiles ? (['tiles'] as const) : []),
    ...(copy.payback ? (['payback'] as const) : []),
    ...(b.case === 'storage' && (copy.ring || copy.ringSentence) ? (['ring'] as const) : []),
    ...(copy.costs ? (['costs'] as const) : []),
    ...(copy.tariffLine ? (['tariffLine'] as const) : []),
  ]
  const page2: BlockId[] = [
    ...(copy.peaks ? (['peaks'] as const) : []),
    ...(copy.storageAside ? (['aside'] as const) : []),
    ...(copy.outlook ? (['outlook'] as const) : []),
    ...(copy.incentives ? (['incentives'] as const) : []),
  ]
  const { page1: foot1, page2: foot2 } = copy.footnotes
  const single = [...page1, ...page2]
  const singleFoot = [...foot1, ...foot2]
  const fits = (ids: BlockId[], foot: string[], sp: Spacing) =>
    pageH(ids, b, copy, sp) <= available(foot)
  const onlyPeaks = page2.length === 0 || (page2.length === 1 && page2[0] === 'peaks')

  if (fits(single, singleFoot, NORMAL))
    return { pages: [{ blocks: single, footnotes: singleFoot, spacing: NORMAL }] }
  if (onlyPeaks) return { pages: [{ blocks: single, footnotes: singleFoot, spacing: COMPACT }] }
  const spacing = (ids: BlockId[], foot: string[]) => (fits(ids, foot, NORMAL) ? NORMAL : COMPACT)
  return {
    pages: [
      { blocks: page1, footnotes: foot1, spacing: spacing(page1, foot1) },
      { blocks: page2, footnotes: foot2, spacing: spacing(page2, foot2) },
    ],
  }
}

// ── Stile ───────────────────────────────────────────────────────────────────────────────────────

const text = (size: number, extra: Record<string, unknown> = {}) => ({
  fontSize: size,
  lineHeight: 1.35,
  color: PDF_COLORS.text,
  ...extra,
})
const title = {
  fontSize: TITLE_PT,
  lineHeight: 1.25,
  fontWeight: 700,
  color: PDF_COLORS.ink,
  marginBottom: 7,
}
const muted = PDF_COLORS.textMuted

function Runs({ runs, size = TEXT_PT }: { runs: BriefRun[]; size?: number }) {
  return (
    <Text style={text(size)}>
      {runs.map((run, i) => (
        <Text key={i} style={run.bold ? { fontWeight: 700, color: PDF_COLORS.ink } : {}}>
          {run.text}
        </Text>
      ))}
    </Text>
  )
}

// ── Kopf und Fuss ───────────────────────────────────────────────────────────────────────────────

const BRAND_PT = 11
const HEADER_PT = 10

function Header({ right }: { right: string }) {
  const brandW = textWidthAt('COOLiN ENERGY', BRAND_PT, true) + 16
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        height: HEADER_H,
        marginBottom: HEADER_GAP,
      }}
    >
      <Text style={{ fontSize: BRAND_PT, lineHeight: 1.2, fontWeight: 700, color: PDF_COLORS.ink }}>
        COOLiN <Text style={{ color: PDF_COLORS.accent }}>ENERGY</Text>
      </Text>
      <Text style={{ fontSize: HEADER_PT, lineHeight: 1.2, color: muted }}>
        {fitText(right, BRIEF_CONTENT_WIDTH - brandW, HEADER_PT)}
      </Text>
    </View>
  )
}

function Footer({ lines, page, total }: { lines: string[]; page: number; total: number }) {
  return (
    <View
      fixed
      style={{
        position: 'absolute',
        left: MARGIN,
        right: MARGIN,
        bottom: MARGIN,
        borderTopWidth: 1,
        borderTopColor: PDF_COLORS.border,
        paddingTop: FOOT_GAP,
        flexDirection: 'row',
      }}
    >
      <Text
        style={{
          fontSize: FOOT_PT,
          lineHeight: 1.3,
          color: muted,
          width: BRIEF_CONTENT_WIDTH - PAGE_NUMBER_W,
        }}
      >
        {lines.join(' ')}
      </Text>
      <Text
        style={{
          fontSize: FOOT_PT,
          lineHeight: 1.3,
          color: muted,
          width: PAGE_NUMBER_W,
          textAlign: 'right',
        }}
      >
        {`Seite ${page} von ${total}`}
      </Text>
    </View>
  )
}

// ── Hauptaussage und Kacheln ────────────────────────────────────────────────────────────────────

/** Abstand von der Unterkante zur Grundlinie bei Zeilenhöhe 1 (Inter: Unterlänge ≈ 0,24 em). */
const descent = (size: number) => size * 0.24

function Hero({ hero }: { hero: CustomerBriefCopy['hero'] }) {
  const size = heroNumberSize(hero)
  const big = hero.number !== null
  return (
    <View
      style={{
        backgroundColor: PDF_COLORS.navy,
        borderRadius: 14,
        paddingVertical: HERO_PAD_V,
        paddingHorizontal: HERO_PAD_H,
      }}
    >
      <Text
        style={{
          fontSize: big ? HERO_LABEL_PT : 20,
          lineHeight: big ? 1.25 : 1.3,
          fontWeight: 600,
          color: PDF_COLORS.onNavy,
        }}
      >
        {hero.label}
      </Text>
      {big && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            marginTop: 6,
            marginBottom: size * HERO_COMMA,
          }}
        >
          {hero.atLeast && (
            <Text
              style={{
                fontSize: HERO_AT_LEAST_PT,
                lineHeight: 1,
                fontWeight: 600,
                color: PDF_COLORS.onNavy,
                marginRight: 12,
                marginBottom: descent(size) - descent(HERO_AT_LEAST_PT),
              }}
            >
              {hero.atLeast}
            </Text>
          )}
          <Text
            style={{ fontSize: size, lineHeight: 1, fontWeight: 700, color: PDF_COLORS.onNavy }}
          >
            {hero.number}
          </Text>
          {hero.unit && (
            <Text
              style={{
                fontSize: HERO_UNIT_PT,
                lineHeight: 1,
                fontWeight: 700,
                color: PDF_COLORS.onNavy,
                marginLeft: 14,
                marginBottom: descent(size) - descent(HERO_UNIT_PT),
              }}
            >
              {hero.unit}
            </Text>
          )}
        </View>
      )}
      {hero.sub && (
        <Text
          style={{
            fontSize: HERO_SUB_PT,
            lineHeight: 1.35,
            color: PDF_COLORS.onNavy,
            marginTop: 8,
          }}
        >
          {hero.sub}
        </Text>
      )}
    </View>
  )
}

function Tile({
  tile,
  accent,
}: {
  tile: { label: string; amount: string; sub: string[]; detail: string | null }
  accent: boolean
}) {
  return (
    <View
      style={{
        flex: 1,
        borderWidth: 1,
        borderColor: accent ? CHART_COLORS.modelTint : PDF_COLORS.border,
        backgroundColor: accent ? PDF_COLORS.accentSubtle : '#ffffff',
        borderRadius: 10,
        padding: TILE_PAD,
      }}
    >
      <Text style={{ fontSize: 13, lineHeight: 1.3, color: muted }}>{tile.label}</Text>
      <Text
        style={{
          fontSize: 32,
          lineHeight: 1.15,
          fontWeight: 700,
          color: accent ? PDF_COLORS.accent : PDF_COLORS.ink,
          marginTop: 4,
          marginBottom: 4,
        }}
      >
        {tile.amount}
      </Text>
      {tile.sub.map((line) => (
        <Text key={line} style={{ fontSize: 12, lineHeight: 1.35, color: muted }}>
          {line}
        </Text>
      ))}
      {tile.detail && (
        <Text style={{ fontSize: 12, lineHeight: 1.35, color: muted }}>
          {fitText(tile.detail, TILE_INNER, 12)}
        </Text>
      )}
    </View>
  )
}

function Tiles({ tiles }: { tiles: NonNullable<CustomerBriefCopy['tiles']> }) {
  return (
    <View style={{ flexDirection: 'row', gap: TILE_GAP }}>
      <Tile tile={tiles.invest} accent={false} />
      <Tile tile={tiles.saving} accent />
    </View>
  )
}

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

function PaybackBlock({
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

function HBars({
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

function CostsBlock({
  costs,
  brief,
}: {
  costs: NonNullable<CustomerBriefCopy['costs']>
  brief: NonNullable<CustomerBrief['costs']>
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
        rowH={27}
        size={13}
        colors={brief.bars.map((bar) =>
          bar.emphasis ? PDF_COLORS.accent : bar.id === 'today' ? GRAY : CHART_COLORS.seriesSoft,
        )}
      />
    </View>
  )
}

function OutlookBlock({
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

function Ring({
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

function RingLegend({
  ring,
  width,
}: {
  ring: NonNullable<CustomerBriefCopy['ring']>
  width: number
}) {
  return (
    <View style={{ width }}>
      {ring.legend.map((item) => (
        <View key={item.key} style={{ flexDirection: 'row', marginBottom: 6 }}>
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
          <View>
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

function RingBlock({
  ring,
  sentence,
  parts,
}: {
  ring: CustomerBriefCopy['ring']
  sentence: string | null
  parts: BriefRingPart[]
}) {
  if (!ring) {
    return (
      <View>
        <Text style={title}>Woher Ihre Ersparnis kommt</Text>
        <Text style={text(TEXT_PT)}>{sentence}</Text>
      </View>
    )
  }
  return (
    <View>
      <Text style={title}>{ring.title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ring ring={ring} parts={parts} />
        <View style={{ marginLeft: 22 }}>
          <RingLegend ring={ring} width={BRIEF_CONTENT_WIDTH - RING_SIZE - 22} />
        </View>
      </View>
      {ring.notes.map((note) => (
        <Text key={note} style={{ fontSize: SMALL_PT, lineHeight: 1.35, color: muted }}>
          {note}
        </Text>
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

function PeaksBlock({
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

// ── Speicher-Kasten, Förderung und Steuer ───────────────────────────────────────────────────────

function AsideBlock({
  aside,
  ring,
  parts,
}: {
  aside: NonNullable<CustomerBriefCopy['storageAside']>
  ring: CustomerBriefCopy['ring']
  parts: BriefRingPart[]
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: PDF_COLORS.border,
        borderRadius: 10,
        padding: ASIDE_PAD,
      }}
    >
      <View style={{ width: asideTextWidth(ring !== null) }}>
        <Text
          style={{
            fontSize: 16,
            lineHeight: 1.25,
            fontWeight: 700,
            color: PDF_COLORS.ink,
            marginBottom: 6,
          }}
        >
          {aside.title}
        </Text>
        <Runs runs={aside.body} />
      </View>
      {ring && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            marginLeft: 12,
            width: ASIDE_RING_W,
          }}
        >
          <Ring ring={ring} parts={parts} />
          <View style={{ marginLeft: 12 }}>
            <Text
              style={{
                fontSize: 11,
                lineHeight: 1.25,
                fontWeight: 700,
                color: PDF_COLORS.ink,
                marginBottom: 5,
              }}
            >
              {ring.title}
            </Text>
            <RingLegend ring={ring} width={ASIDE_RING_W - RING_SIZE - 12} />
          </View>
        </View>
      )}
    </View>
  )
}

function IncentivesBlock({
  incentives,
}: {
  incentives: NonNullable<CustomerBriefCopy['incentives']>
}) {
  const cardW = (BRIEF_CONTENT_WIDTH - 2 * CARD_GAP) / 3
  return (
    <View>
      <Text style={title}>{incentives.title}</Text>
      <View style={{ flexDirection: 'row', gap: CARD_GAP }}>
        {incentives.cards.map((card) => (
          <View
            key={card.label}
            style={{
              width: cardW,
              backgroundColor: PDF_COLORS.accentSubtle,
              borderRadius: 10,
              padding: CARD_PAD,
            }}
          >
            <Text style={{ fontSize: 12, lineHeight: 1.3, fontWeight: 600, color: PDF_COLORS.ink }}>
              {card.label}
            </Text>
            <Text
              style={{
                fontSize: Math.min(
                  22,
                  Math.floor(((cardW - 2 * CARD_PAD) / textWidthAt(card.amount, 1, true)) * 10) /
                    10,
                ),
                lineHeight: 1.15,
                fontWeight: 700,
                color: PDF_COLORS.accent,
                marginTop: 4,
                marginBottom: 4,
              }}
            >
              {card.amount}
            </Text>
            <Text style={{ fontSize: 11, lineHeight: 1.3, color: muted }}>{card.text}</Text>
          </View>
        ))}
      </View>
      {incentives.sentence && (
        <View style={{ marginTop: 10 }}>
          <Runs runs={incentives.sentence} />
        </View>
      )}
    </View>
  )
}

// ── Dokument ────────────────────────────────────────────────────────────────────────────────────

function Block({
  id,
  brief,
  copy,
  spacing,
}: {
  id: BlockId
  brief: CustomerBrief
  copy: CustomerBriefCopy
  spacing: Spacing
}) {
  const parts = brief.ring?.parts ?? []
  switch (id) {
    case 'hero':
      return <Hero hero={copy.hero} />
    case 'tiles':
      return <Tiles tiles={copy.tiles!} />
    case 'payback':
      return (
        <PaybackBlock
          points={brief.payback!.points}
          paybackYears={brief.measure!.paybackYears}
          copy={copy.payback!}
          height={spacing.paybackChart}
        />
      )
    case 'ring':
      return <RingBlock ring={copy.ring} sentence={copy.ringSentence} parts={parts} />
    case 'costs':
      return <CostsBlock costs={copy.costs!} brief={brief.costs!} />
    case 'tariffLine':
      return <Text style={text(13)}>{copy.tariffLine}</Text>
    case 'peaks':
      return <PeaksBlock peaks={brief.peaks!} copy={copy.peaks!} chartH={spacing.peaksChart} />
    case 'aside':
      return (
        <AsideBlock
          aside={copy.storageAside!}
          ring={brief.case === 'pv' ? copy.ring : null}
          parts={parts}
        />
      )
    case 'outlook':
      return <OutlookBlock outlook={copy.outlook!} rowH={spacing.outlookRow} />
    case 'incentives':
      return <IncentivesBlock incentives={copy.incentives!} />
  }
}

export function CustomerBriefDocument({
  brief,
  copy,
  layout,
}: {
  brief: CustomerBrief
  copy: CustomerBriefCopy
  layout: CustomerBriefLayout
}) {
  const total = layout.pages.length
  return (
    <Document title="Kurzfassung" author="COOLiN ENERGY">
      {layout.pages.map((page, i) => (
        <Page
          key={i}
          size="A4"
          style={{
            fontFamily: PDF_TYPE.family,
            paddingTop: MARGIN,
            paddingHorizontal: MARGIN,
            paddingBottom: MARGIN + footerH(page.footnotes) + 6,
          }}
        >
          <Header right={copy.headerRight} />
          {page.blocks.map((id, j) => (
            <View key={id} style={{ marginTop: j === 0 ? 0 : page.spacing.gap }} wrap={false}>
              <Block id={id} brief={brief} copy={copy} spacing={page.spacing} />
            </View>
          ))}
          <Footer lines={page.footnotes} page={i + 1} total={total} />
        </Page>
      ))}
    </Document>
  )
}
