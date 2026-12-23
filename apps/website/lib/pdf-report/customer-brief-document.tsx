import { Document, Page, Text, View } from '@react-pdf/renderer'

import type { BriefRingPart, CustomerBrief } from './customer-brief'
import type { CustomerBriefCopy } from './customer-brief-copy'
import {
  CostsBlock,
  OutlookBlock,
  PaybackBlock,
  PeaksBlock,
  Ring,
  RING_SIZE,
  RingLegend,
} from './customer-brief-charts'
import {
  BRIEF_CONTENT_WIDTH,
  fitText,
  FOOT_GAP,
  FOOT_LINE,
  FOOT_PT,
  HEADER_GAP,
  HEADER_H,
  linesOf,
  MARGIN,
  muted,
  PAGE_H,
  PAGE_NUMBER_W,
  Runs,
  runsText,
  SMALL_PT,
  text,
  TEXT_PT,
  TITLE_PT,
  title,
} from './customer-brief-style'
import { textWidthAt } from './executive-summary-charts'
import { CHART_COLORS, PDF_COLORS, PDF_TYPE } from './theme'

/**
 * Die Kurzfassung als react-pdf-Dokument: A4, Rand 42 pt, ein oder zwei Seiten. Alle Diagramme sind
 * native Zeichnung (Svg) mit Beschriftung als Text in der Report-Schrift; nichts unter 9 pt.
 * Welche Blöcke auf welcher Seite stehen, entscheidet `customerBriefLayout` vor dem Rendern.
 */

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

type Spacing = {
  gap: number
  paybackChart: number
  peaksChart: number
  outlookRow: number
  costsRow: number
}
const NORMAL: Spacing = {
  gap: 18,
  paybackChart: 150,
  peaksChart: 125,
  outlookRow: 22,
  costsRow: 27,
}
const COMPACT: Spacing = {
  gap: 11,
  paybackChart: 120,
  peaksChart: PEAKS_CHART_MIN,
  outlookRow: 17,
  costsRow: 27,
}
/** Bis hierhin wachsen Diagramme und Abstände, wenn eine Seite sonst leer bliebe. */
const GROWN = { paybackChart: 190, peaksChart: 180, costsRow: 36, gap: 34 }
const GROW_RESERVE = 30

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

// Geteilter Kasten: zwei gleich breite Hälften, dazwischen eine feine Linie.
const SPLIT_PAD_H = 18
const SPLIT_GAP = 12
const SPLIT_HALF = (BRIEF_CONTENT_WIDTH - 2 * SPLIT_PAD_H - 2 * SPLIT_GAP - 1) / 2
const SPLIT_LABEL_PT = 15
const SPLIT_NUMBER_MAX = 58
const SPLIT_UNIT_PT = 22
const SPLIT_SUB_PT = 12

/** Breite einer Zahl in Inter Bold in em, mit fontkit gemessen (Ziffern, Trenner, €) plus 2 %. */
function numberWidthEm(text: string): number {
  const em: Record<string, number> = { '.': 0.334, ',': 0.334, ' ': 0.237, '€': 0.685 }
  return [...text].reduce((sum, ch) => sum + (/[0-9]/.test(ch) ? 0.62 : (em[ch] ?? 0.6)), 0) * 1.02
}

/** Beide Zahlen in derselben Grösse: höchstens 58 pt, jede einzeilig in ihrer Hälfte. */
export function splitNumberSize(split: NonNullable<CustomerBriefCopy['hero']['split']>): number {
  const left = SPLIT_HALF / numberWidthEm(split.left.amount)
  const right =
    (SPLIT_HALF - textWidthAt(split.right.unit, SPLIT_UNIT_PT, true) - 8) /
    numberWidthEm(split.right.number)
  return Math.min(SPLIT_NUMBER_MAX, Math.floor(Math.min(left, right) * 10) / 10)
}

function heroH(copy: CustomerBriefCopy): number {
  const h = copy.hero
  if (h.split) {
    const subLines = Math.max(
      linesOf(h.split.left.sub, SPLIT_SUB_PT, SPLIT_HALF),
      h.split.right.sub ? linesOf(h.split.right.sub, SPLIT_SUB_PT, SPLIT_HALF) : 0,
    )
    return (
      2 * HERO_PAD_V +
      2 * SPLIT_LABEL_PT * 1.25 +
      6 +
      splitNumberSize(h.split) * (1 + HERO_COMMA) +
      8 +
      subLines * SPLIT_SUB_PT * 1.35
    )
  }
  const label = linesOf(h.label, HERO_LABEL_PT, HERO_INNER, true) * HERO_LABEL_PT * 1.25
  const number = h.number ? heroNumberSize(h) * (1 + HERO_COMMA) + 6 : 0
  const sub = h.sub.length > 0 ? h.sub.length * HERO_SUB_PT * 1.35 + 8 : 0
  return 2 * HERO_PAD_V + label + number + sub
}

function tilesH(copy: CustomerBriefCopy): number {
  const t = copy.tiles!
  const subLines = (lines: string[]) =>
    lines.reduce((sum, l) => sum + linesOf(l, 12, TILE_INNER), 0)
  const sub = Math.max(subLines(t.invest.sub), subLines(t.saving.sub))
  const label = Math.max(
    linesOf(t.invest.label, 13, TILE_INNER),
    linesOf(t.saving.label, 13, TILE_INNER),
  )
  return 2 * TILE_PAD + label * 13 * 1.3 + 4 + 32 * 1.15 + 4 + sub * 12 * 1.35 + 2
}

type BlockId =
  | 'hero'
  | 'tiles'
  | 'payback'
  | 'ring'
  | 'costs'
  | 'tariffLine'
  | 'tariffTile'
  | 'peaks'
  | 'aside'
  | 'outlook'
  | 'incentives'

const ASIDE_RING_W = 250
const ASIDE_PAD = 14
const CARD_GAP = 10
const CARD_PAD = 12

/** Eine Karte allein steht über die volle Breite, sonst je ein Drittel. */
const cardWidthOf = (count: number) =>
  count === 1 ? BRIEF_CONTENT_WIDTH : (BRIEF_CONTENT_WIDTH - 2 * CARD_GAP) / 3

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
    case 'ring': {
      const box = 2 * ASIDE_PAD + 2 + 16 * 1.25 + 8
      return copy.ring
        ? box + RING_SIZE + copy.ring.notes.reduce((sum, n) => sum + textH(n, SMALL_PT), 0)
        : box + textH(copy.ringSentence!, TEXT_PT, BRIEF_CONTENT_WIDTH - 2 * ASIDE_PAD)
    }
    case 'costs':
      return titleH + copy.costs!.rows.length * sp.costsRow
    case 'tariffLine':
      return textH(copy.tariffLine!, 13)
    case 'tariffTile':
      return 2 * TILE_PAD + 2 + 13 * 1.3 + 4 + 32 * 1.15 + 4 + 12 * 1.35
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
      if (i.slim) {
        return (
          2 * CARD_PAD +
          15 * 1.25 +
          4 +
          textH(i.slim.text, TEXT_PT, BRIEF_CONTENT_WIDTH - 2 * CARD_PAD)
        )
      }
      const cardW = cardWidthOf(i.cards.length) - 2 * CARD_PAD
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
  const storageRing = b.case === 'storage' && (copy.ring !== null || copy.ringSentence !== null)
  const page1: BlockId[] = [
    'hero',
    ...(copy.tiles ? (['tiles'] as const) : []),
    ...(copy.payback ? (['payback'] as const) : []),
    ...(copy.costs ? (['costs'] as const) : []),
    ...(copy.tariffLine ? (['tariffLine'] as const) : []),
    ...(copy.tariffTile ? (['tariffTile'] as const) : []),
  ]
  const page2: BlockId[] = [
    ...(copy.peaks ? (['peaks'] as const) : []),
    ...(storageRing ? (['ring'] as const) : []),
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

  const grow = (ids: BlockId[], foot: string[], sp: Spacing) =>
    b.case === 'pv' ? sp : grownSpacing(ids, foot, sp, b, copy)
  if (fits(single, singleFoot, NORMAL))
    return {
      pages: [{ blocks: single, footnotes: singleFoot, spacing: grow(single, singleFoot, NORMAL) }],
    }
  if (onlyPeaks) return { pages: [{ blocks: single, footnotes: singleFoot, spacing: COMPACT }] }
  const spacing = (ids: BlockId[], foot: string[]) =>
    fits(ids, foot, NORMAL) ? grow(ids, foot, NORMAL) : COMPACT
  return {
    pages: [
      { blocks: page1, footnotes: foot1, spacing: spacing(page1, foot1) },
      { blocks: page2, footnotes: foot2, spacing: spacing(page2, foot2) },
    ],
  }
}

/**
 * Bleibt eine Seite sonst halb leer, wachsen der Reihe nach: der Rückfluss (bis 190 pt), die
 * Stromspitzen (bis 180 pt), die Zeilen der Stromkosten, zuletzt die Abstände. Fall PV bleibt fest.
 */
function grownSpacing(
  ids: BlockId[],
  foot: string[],
  sp: Spacing,
  b: CustomerBrief,
  copy: CustomerBriefCopy,
): Spacing {
  // Reserve: ein Block ohne Umbruch, der ein paar Punkte zu hoch ist, wandert sonst ganz auf eine neue Seite.
  let extra = available(foot) - pageH(ids, b, copy, sp) - GROW_RESERVE
  const next = { ...sp }
  const take = (current: number, max: number, times = 1) => {
    const step = Math.max(0, Math.min(extra / times, max - current))
    extra -= step * times
    return current + step
  }
  if (ids.includes('payback')) next.paybackChart = take(sp.paybackChart, GROWN.paybackChart)
  if (ids.includes('peaks')) next.peaksChart = take(sp.peaksChart, GROWN.peaksChart)
  if (ids.includes('costs')) {
    next.costsRow = take(sp.costsRow, GROWN.costsRow, copy.costs!.rows.length)
  }
  if (ids.length > 1) next.gap = take(sp.gap, GROWN.gap, ids.length - 1)
  return next
}

/** Wie voll eine Seite nach der Aufteilung ist (geschätzt, 0–1) — für die Prüfung „nie fast leer". */
export function customerBriefPageFill(
  b: CustomerBrief,
  copy: CustomerBriefCopy,
  layout: CustomerBriefLayout,
): number[] {
  return layout.pages.map(
    (page) => pageH(page.blocks, b, copy, page.spacing) / available(page.footnotes),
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

const splitLabel = {
  fontSize: SPLIT_LABEL_PT,
  lineHeight: 1.25,
  fontWeight: 600,
  color: PDF_COLORS.onNavy,
  minHeight: 2 * SPLIT_LABEL_PT * 1.25,
}
const splitSub = {
  fontSize: SPLIT_SUB_PT,
  lineHeight: 1.35,
  color: PDF_COLORS.onNavy,
  marginTop: 8,
}

function SplitHero({ split }: { split: NonNullable<CustomerBriefCopy['hero']['split']> }) {
  const size = splitNumberSize(split)
  // Feste Breite, sonst bricht react-pdf „3,7" am Komma um und zeigt nur die letzte Zeile.
  const number = (text: string) => ({
    fontSize: size,
    lineHeight: 1,
    fontWeight: 700,
    color: PDF_COLORS.onNavy,
    width: numberWidthEm(text) * size + 2,
    flexShrink: 0,
  })
  return (
    <View
      style={{
        backgroundColor: PDF_COLORS.navy,
        borderRadius: 14,
        paddingVertical: HERO_PAD_V,
        paddingHorizontal: SPLIT_PAD_H,
        flexDirection: 'row',
      }}
    >
      <View style={{ width: SPLIT_HALF }}>
        <Text style={splitLabel}>{split.left.label}</Text>
        <View style={{ marginTop: 6, marginBottom: size * HERO_COMMA }}>
          <Text style={number(split.left.amount)}>{split.left.amount}</Text>
        </View>
        <Text style={splitSub}>{split.left.sub}</Text>
      </View>
      <View
        style={{ width: 1, marginHorizontal: SPLIT_GAP, backgroundColor: PDF_COLORS.navyRule }}
      />
      <View style={{ width: SPLIT_HALF }}>
        <Text style={splitLabel}>{split.right.label}</Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            marginTop: 6,
            marginBottom: size * HERO_COMMA,
          }}
        >
          <Text style={number(split.right.number)}>{split.right.number}</Text>
          <Text
            style={{
              fontSize: SPLIT_UNIT_PT,
              lineHeight: 1,
              fontWeight: 700,
              color: PDF_COLORS.onNavy,
              marginLeft: 8,
              marginBottom: descent(size) - descent(SPLIT_UNIT_PT),
            }}
          >
            {split.right.unit}
          </Text>
        </View>
        {split.right.sub && <Text style={splitSub}>{split.right.sub}</Text>}
      </View>
    </View>
  )
}

function Hero({ hero }: { hero: CustomerBriefCopy['hero'] }) {
  if (hero.split) return <SplitHero split={hero.split} />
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
      {hero.sub.length > 0 && (
        <View style={{ marginTop: 8 }}>
          {hero.sub.map((line) => (
            <Text
              key={line}
              style={{ fontSize: HERO_SUB_PT, lineHeight: 1.35, color: PDF_COLORS.onNavy }}
            >
              {line}
            </Text>
          ))}
        </View>
      )}
    </View>
  )
}

function Tile({
  tile,
  accent,
  labelLines = 1,
}: {
  tile: { label: string; amount: string; sub: string[] }
  accent: boolean
  /** Beide Kacheln reservieren gleich viele Zeilen, damit die Beträge auf einer Höhe stehen. */
  labelLines?: number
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
      <Text
        style={{ fontSize: 13, lineHeight: 1.3, color: muted, minHeight: labelLines * 13 * 1.3 }}
      >
        {tile.label}
      </Text>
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
    </View>
  )
}

function Tiles({ tiles }: { tiles: NonNullable<CustomerBriefCopy['tiles']> }) {
  const labelLines = Math.max(
    linesOf(tiles.invest.label, 13, TILE_INNER),
    linesOf(tiles.saving.label, 13, TILE_INNER),
  )
  return (
    <View style={{ flexDirection: 'row', gap: TILE_GAP }}>
      <Tile tile={tiles.invest} accent={false} labelLines={labelLines} />
      <Tile tile={tiles.saving} accent labelLines={labelLines} />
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

/** Fall Speicher, Seite 2: Ring und Legende über die volle Breite in einem Kasten. */
function StorageRingBox({
  ring,
  sentence,
  parts,
}: {
  ring: CustomerBriefCopy['ring']
  sentence: string | null
  parts: BriefRingPart[]
}) {
  const legendW = BRIEF_CONTENT_WIDTH - 2 * ASIDE_PAD - 2 - RING_SIZE - 24
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: PDF_COLORS.border,
        borderRadius: 10,
        padding: ASIDE_PAD,
      }}
    >
      <Text
        style={{
          fontSize: 16,
          lineHeight: 1.25,
          fontWeight: 700,
          color: PDF_COLORS.ink,
          marginBottom: 8,
        }}
      >
        {ring?.title ?? 'Woher Ihre Ersparnis kommt'}
      </Text>
      {ring ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ring ring={ring} parts={parts} />
            <View style={{ marginLeft: 24 }}>
              <RingLegend ring={ring} width={legendW} columns />
            </View>
          </View>
          {ring.notes.map((note) => (
            <Text key={note} style={{ fontSize: SMALL_PT, lineHeight: 1.35, color: muted }}>
              {note}
            </Text>
          ))}
        </>
      ) : (
        <Text style={text(TEXT_PT)}>{sentence}</Text>
      )}
    </View>
  )
}

function TariffTile({ tile }: { tile: NonNullable<CustomerBriefCopy['tariffTile']> }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      <Tile tile={{ label: tile.label, amount: tile.amount, sub: [tile.sub] }} accent />
    </View>
  )
}

function IncentivesBlock({
  incentives,
}: {
  incentives: NonNullable<CustomerBriefCopy['incentives']>
}) {
  if (incentives.slim) {
    return (
      <View
        style={{
          borderWidth: 1,
          borderColor: PDF_COLORS.border,
          borderRadius: 10,
          padding: CARD_PAD,
        }}
      >
        <Text
          style={{
            fontSize: 15,
            lineHeight: 1.25,
            fontWeight: 700,
            color: PDF_COLORS.ink,
            marginBottom: 4,
          }}
        >
          {incentives.slim.title}
        </Text>
        <Text style={text(TEXT_PT)}>{incentives.slim.text}</Text>
      </View>
    )
  }
  const cardW = cardWidthOf(incentives.cards.length)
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
      return <StorageRingBox ring={copy.ring} sentence={copy.ringSentence} parts={parts} />
    case 'costs':
      return <CostsBlock costs={copy.costs!} brief={brief.costs!} rowH={spacing.costsRow} />
    case 'tariffLine':
      return <Text style={text(13)}>{copy.tariffLine}</Text>
    case 'tariffTile':
      return <TariffTile tile={copy.tariffTile!} />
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
