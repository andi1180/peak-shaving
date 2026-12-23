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
  AdviceBox,
  adviceH,
  ChapterHead,
  chapterH,
  DualHero,
  dualHeroH,
  Overview,
  overviewH,
  PageTitle,
  pageTitleH,
  ResultBox,
  resultH,
  StepsTable,
  stepsH,
} from './customer-brief-total'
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
  numberWidthEm,
  PAGE_H,
  PAGE_NUMBER_W,
  Runs,
  runsText,
  SMALL_PT,
  text,
  TEXT_PT,
  TITLE_PT,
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
/** Kachelmasse: gross (Fall Speicher, wie bisher) und schlank (mit Kapitelköpfen, wie die Vorlage). */
type TileSize = { pad: number; label: number; amount: number; sub: number }
const TILE_LARGE: TileSize = { pad: 15, label: 13, amount: 32, sub: 12 }
const TILE_SMALL: TileSize = { pad: 12, label: 11.5, amount: 27, sub: 11 }
const TILE_PAD = TILE_LARGE.pad
const tileInner = (size: TileSize) => (BRIEF_CONTENT_WIDTH - TILE_GAP) / 2 - 2 * size.pad - 2
const tileSizeOf = (copy: CustomerBriefCopy) => (copy.chapters.pv ? TILE_SMALL : TILE_LARGE)

export const PEAKS_CHART_MIN = 105

type Spacing = {
  gap: number
  paybackChart: number
  peaksChart: number
  outlookRow: number
  costsRow: number
  stepsRow: number
}
const NORMAL: Spacing = {
  gap: 18,
  paybackChart: 150,
  peaksChart: 125,
  outlookRow: 22,
  costsRow: 27,
  stepsRow: 22,
}
export const TIGHT: Spacing = {
  gap: 13,
  paybackChart: 135,
  peaksChart: 115,
  outlookRow: 19,
  costsRow: 25,
  stepsRow: 21,
}
const COMPACT: Spacing = {
  gap: 11,
  paybackChart: 120,
  peaksChart: PEAKS_CHART_MIN,
  outlookRow: 17,
  costsRow: 27,
  stepsRow: 19,
}
/** Nur mit Rechnung (Speicher, Solaranlage mit Investition): noch enger, wie die Vorlage. */
const DENSE: Spacing = { ...COMPACT, gap: 8, costsRow: 24, stepsRow: 18 }
/** Bis hierhin wachsen Diagramme und Abstände, wenn eine Seite sonst leer bliebe. */
const GROWN = { paybackChart: 190, peaksChart: 180, costsRow: 36, stepsRow: 25, gap: 34 }
const GROW_RESERVE = 30
const GROWN_PEAKS_WITH_STEPS = 230
const FIT_SAFETY = 2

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
  if (h.dual) return dualHeroH(h.dual)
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

function tilesH(t: NonNullable<CustomerBriefCopy['tiles']>, size: TileSize): number {
  const inner = tileInner(size)
  const subLines = (lines: string[]) =>
    lines.reduce((sum, l) => sum + linesOf(l, size.sub, inner), 0)
  const sub = Math.max(subLines(t.invest.sub), subLines(t.saving.sub))
  const label = Math.max(
    linesOf(t.invest.label, size.label, inner),
    linesOf(t.saving.label, size.label, inner),
  )
  return (
    2 * size.pad + label * size.label * 1.3 + 4 + size.amount * 1.15 + 4 + sub * size.sub * 1.35 + 2
  )
}

type BlockId =
  | 'pageTitle'
  | 'chapterPv'
  | 'chapterStorage'
  | 'chapterTotal'
  | 'hero'
  | 'tiles'
  | 'secondTiles'
  | 'payback'
  | 'secondPayback'
  | 'ring'
  | 'costs'
  | 'tariffLine'
  | 'tariffTile'
  | 'peaks'
  | 'aside'
  | 'advice'
  | 'outlook'
  | 'overview'
  | 'steps'
  | 'result'

const ASIDE_RING_W = 250
const ASIDE_PAD = 14

/** Der Ring steht in der Gesamtrechnung nur im Fall beide. */
const overviewRing = (b: CustomerBrief, copy: CustomerBriefCopy) =>
  b.case === 'both' && copy.ring !== null

function asideTextWidth(withRing: boolean): number {
  return BRIEF_CONTENT_WIDTH - 2 * ASIDE_PAD - 2 - (withRing ? ASIDE_RING_W + 12 : 0)
}

function blockH(id: BlockId, b: CustomerBrief, copy: CustomerBriefCopy, sp: Spacing): number {
  switch (id) {
    case 'pageTitle':
      return pageTitleH
    case 'chapterPv':
      return chapterH(copy.chapters.pv!)
    case 'chapterStorage':
      return chapterH(copy.chapters.storage!)
    case 'chapterTotal':
      return chapterH(copy.chapters.total!)
    case 'hero':
      return heroH(copy)
    case 'tiles':
      return tilesH(copy.tiles!, tileSizeOf(copy))
    case 'secondTiles':
      return tilesH(copy.secondTiles!, tileSizeOf(copy))
    case 'payback':
    case 'secondPayback':
      return titleH + sp.paybackChart
    case 'ring': {
      const box = 2 * ASIDE_PAD + 2
      return copy.ring
        ? box + RING_SIZE + copy.ring.notes.reduce((sum, n) => sum + textH(n, SMALL_PT), 0)
        : box +
            16 * 1.25 +
            8 +
            textH(copy.ringSentence!, TEXT_PT, BRIEF_CONTENT_WIDTH - 2 * ASIDE_PAD)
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
    case 'advice':
      return adviceH(copy.advice!)
    case 'overview':
      return overviewH(copy, overviewRing(b, copy))
    case 'steps':
      return stepsH(copy.steps!, sp.stepsRow)
    case 'result':
      return resultH(copy.result!)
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

type PlannedPage = { blocks: BlockId[]; footnotes: string[] }

/**
 * Seite 1: Hauptaussage und was dazu gehört; danach Stromspitzen, Speicher, Preisszenarien und die
 * Rechnung bis zum Endergebnis. Fall beide hat genau drei Seiten (Solaranlage, Speicher,
 * Gesamtrechnung). Ohne Anschaffung passt alles auf eine Seite, wenn für Seite 2 nur die Stromspitzen
 * blieben. Mit Rechnung verteilt sich der Rest auf eine oder zwei Seiten, so dass keine fast leer
 * bleibt. Reicht der Platz nicht, werden Abstände und Diagramme kleiner, nie die Stromspitzen unter 105 pt.
 */
export function customerBriefLayout(
  b: CustomerBrief,
  copy: CustomerBriefCopy,
): CustomerBriefLayout {
  const when = (condition: unknown, ...ids: BlockId[]): BlockId[] => (condition ? ids : [])
  const { page1: foot1, page2: foot2, page3: foot3 } = copy.footnotes
  const tariff = [...when(copy.tariffLine, 'tariffLine'), ...when(copy.tariffTile, 'tariffTile')]
  // Mit Rechnung sind die Seiten auf den Punkt gefüllt: ein kleiner Abstand fängt Rundungen beim Satz ab.
  const safety = copy.steps ? FIT_SAFETY : 0
  const fits = (ids: BlockId[], foot: string[], sp: Spacing) =>
    pageH(ids, b, copy, sp) + safety <= available(foot)
  // Ohne Anschaffung bleibt Fall PV fest wie bisher.
  const grow = (ids: BlockId[], foot: string[], sp: Spacing) =>
    b.case === 'pv' && !b.measure ? sp : grownSpacing(ids, foot, sp, b, copy)
  const spacing = (ids: BlockId[], foot: string[]) =>
    fits(ids, foot, NORMAL)
      ? grow(ids, foot, NORMAL)
      : !copy.steps
        ? COMPACT
        : fits(ids, foot, TIGHT)
          ? TIGHT
          : DENSE
  const done = (pages: PlannedPage[]): CustomerBriefLayout => ({
    pages: pages.map((page) => ({ ...page, spacing: spacing(page.blocks, page.footnotes) })),
  })

  if (b.case === 'both') {
    return done([
      {
        blocks: [
          'pageTitle',
          'hero',
          'chapterPv',
          ...when(copy.tiles, 'tiles'),
          ...when(copy.payback, 'payback'),
          ...when(copy.costs, 'costs'),
          ...tariff,
        ],
        footnotes: foot1,
      },
      {
        blocks: [
          'chapterStorage',
          ...when(copy.secondTiles, 'secondTiles'),
          ...when(copy.peaks, 'peaks'),
          ...when(copy.secondPayback, 'secondPayback'),
          ...when(copy.advice, 'advice'),
        ],
        footnotes: foot2,
      },
      {
        blocks: [
          'chapterTotal',
          ...when(copy.ring || copy.priceTable, 'overview'),
          'steps',
          'result',
        ],
        footnotes: foot3,
      },
    ])
  }

  const storageRing = b.case === 'storage' && (copy.ring !== null || copy.ringSentence !== null)
  const page1: BlockId[] = [
    'hero',
    ...when(copy.chapters.pv, 'chapterPv'),
    ...when(copy.tiles, 'tiles'),
    ...when(copy.payback, 'payback'),
    ...when(copy.costs, 'costs'),
    ...tariff,
  ]
  const page2: BlockId[] = [
    ...when(copy.peaks, 'peaks'),
    ...when(storageRing, 'ring'),
    ...when(copy.storageAside, 'aside'),
    ...when(copy.outlook, 'outlook'),
    ...when(copy.steps && copy.chapters.total, 'chapterTotal'),
    ...when(copy.steps && copy.priceTable, 'overview'),
    ...when(copy.steps, 'steps', 'result'),
  ]

  if (!copy.steps) {
    const single = [...page1, ...page2]
    const singleFoot = [...foot1, ...foot2]
    const onlyPeaks = page2.length === 0 || (page2.length === 1 && page2[0] === 'peaks')
    if (fits(single, singleFoot, NORMAL))
      return {
        pages: [
          { blocks: single, footnotes: singleFoot, spacing: grow(single, singleFoot, NORMAL) },
        ],
      }
    if (onlyPeaks) return { pages: [{ blocks: single, footnotes: singleFoot, spacing: COMPACT }] }
    return done([
      { blocks: page1, footnotes: foot1 },
      { blocks: page2, footnotes: foot2 },
    ])
  }

  const first: PlannedPage = { blocks: page1, footnotes: foot1 }
  const fitsSomehow = (ids: BlockId[], foot: string[]) =>
    fits(ids, foot, NORMAL) || fits(ids, foot, DENSE)
  if (fitsSomehow(page2, foot2)) return done([first, { blocks: page2, footnotes: foot2 }])

  // Zwei Folgeseiten: die Teilung, bei der die leerere Seite am vollsten ist. Kapitelkopf, Strompreis,
  // Tabelle und Endergebnis bleiben zusammen; die Fussnote der Rechnung steht auf der letzten Seite.
  const keepTogether = new Set<BlockId>(['overview', 'steps', 'result'])
  const candidates = page2
    .map((_, k) => k)
    .slice(1)
    .filter(
      (k) =>
        !(keepTogether.has(page2[k]!) && keepTogether.has(page2[k - 1]!)) &&
        page2[k - 1] !== 'chapterTotal',
    )
    .map((k) => {
      const a = page2.slice(0, k)
      const c = page2.slice(k)
      const footA = b.peaks?.capSegments ? [foot2[0]!] : []
      const pages = [
        { blocks: a, footnotes: footA },
        { blocks: c, footnotes: foot2.filter((line) => !footA.includes(line)) },
      ]
      const ok = pages.every((p) => fitsSomehow(p.blocks, p.footnotes))
      const fill = Math.min(
        ...pages.map((p) => {
          const sp = spacing(p.blocks, p.footnotes)
          return pageH(p.blocks, b, copy, sp) / available(p.footnotes)
        }),
      )
      return { pages, ok, fill }
    })
  const best = candidates.filter((c) => c.ok).sort((x, y) => y.fill - x.fill)[0]
  if (best) return done([first, ...best.pages])
  return done([first, { blocks: page2, footnotes: foot2 }])
}

/**
 * Bleibt eine Seite sonst halb leer, wachsen der Reihe nach: der Rückfluss (bis 190 pt), die
 * Stromspitzen (bis 180 pt), die Zeilen der Stromkosten und der Rechnung, zuletzt die Abstände.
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
  if (ids.includes('payback') || ids.includes('secondPayback')) {
    next.paybackChart = take(sp.paybackChart, GROWN.paybackChart)
  }
  // Mit Rechnung darf das Spitzendiagramm weiter wachsen, bevor die Abstände es tun.
  if (ids.includes('peaks')) {
    next.peaksChart = take(sp.peaksChart, copy.steps ? GROWN_PEAKS_WITH_STEPS : GROWN.peaksChart)
  }
  if (ids.includes('costs')) {
    next.costsRow = take(sp.costsRow, GROWN.costsRow, copy.costs!.rows.length)
  }
  if (ids.includes('steps')) {
    const rows = copy.steps!.sections.reduce((sum, section) => sum + section.rows.length, 0)
    next.stepsRow = take(sp.stepsRow, GROWN.stepsRow, rows)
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
  size = TILE_LARGE,
}: {
  tile: { label: string; amount: string; sub: string[] }
  accent: boolean
  /** Beide Kacheln reservieren gleich viele Zeilen, damit die Beträge auf einer Höhe stehen. */
  labelLines?: number
  size?: TileSize
}) {
  return (
    <View
      style={{
        flex: 1,
        borderWidth: 1,
        borderColor: accent ? CHART_COLORS.modelTint : PDF_COLORS.border,
        backgroundColor: accent ? PDF_COLORS.accentSubtle : '#ffffff',
        borderRadius: 10,
        padding: size.pad,
      }}
    >
      <Text
        style={{
          fontSize: size.label,
          lineHeight: 1.3,
          color: muted,
          minHeight: labelLines * size.label * 1.3,
        }}
      >
        {tile.label}
      </Text>
      <Text
        style={{
          fontSize: size.amount,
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
        <Text key={line} style={{ fontSize: size.sub, lineHeight: 1.35, color: muted }}>
          {line}
        </Text>
      ))}
    </View>
  )
}

function Tiles({
  tiles,
  size,
}: {
  tiles: NonNullable<CustomerBriefCopy['tiles']>
  size: TileSize
}) {
  const labelLines = Math.max(
    linesOf(tiles.invest.label, size.label, tileInner(size)),
    linesOf(tiles.saving.label, size.label, tileInner(size)),
  )
  return (
    <View style={{ flexDirection: 'row', gap: TILE_GAP }}>
      <Tile tile={tiles.invest} accent={false} labelLines={labelLines} size={size} />
      <Tile tile={tiles.saving} accent labelLines={labelLines} size={size} />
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

const ringBoxTitle = {
  fontSize: 16,
  lineHeight: 1.25,
  fontWeight: 700,
  color: PDF_COLORS.ink,
  marginBottom: 8,
}

/** Fall Speicher, Seite 2: Ring, daneben Titel und Legende, über die volle Breite in einem Kasten. */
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
      {!ring && <Text style={ringBoxTitle}>Woher Ihre Ersparnis kommt</Text>}
      {ring ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ring ring={ring} parts={parts} />
            <View style={{ marginLeft: 24 }}>
              <Text style={ringBoxTitle}>{ring.title}</Text>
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
    case 'pageTitle':
      return <PageTitle title={copy.pageTitle!} />
    case 'chapterPv':
      return <ChapterHead chapter={copy.chapters.pv!} />
    case 'chapterStorage':
      return <ChapterHead chapter={copy.chapters.storage!} />
    case 'chapterTotal':
      return <ChapterHead chapter={copy.chapters.total!} />
    case 'hero':
      return copy.hero.dual ? <DualHero dual={copy.hero.dual} /> : <Hero hero={copy.hero} />
    case 'tiles':
      return <Tiles tiles={copy.tiles!} size={tileSizeOf(copy)} />
    case 'secondTiles':
      return <Tiles tiles={copy.secondTiles!} size={tileSizeOf(copy)} />
    case 'payback':
      return (
        <PaybackBlock
          points={brief.payback!.points}
          paybackYears={brief.measure!.grossPaybackYears}
          copy={copy.payback!}
          height={spacing.paybackChart}
        />
      )
    case 'secondPayback':
      return (
        <PaybackBlock
          points={brief.secondPayback!.points}
          paybackYears={brief.second!.grossPaybackYears}
          copy={copy.secondPayback!}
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
    case 'advice':
      return <AdviceBox advice={copy.advice!} />
    case 'overview':
      return <Overview copy={copy} parts={parts} withRing={overviewRing(brief, copy)} />
    case 'steps':
      return <StepsTable steps={copy.steps!} rowH={spacing.stepsRow} />
    case 'result':
      return <ResultBox result={copy.result!} />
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
