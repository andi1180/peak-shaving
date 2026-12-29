import { Document, Image, Page, Text, View } from '@react-pdf/renderer'

import { PRINT_COMPANY } from '@/lib/company'

import type { CustomerBrief } from './customer-brief'
import type { CustomerBriefCopy } from './customer-brief-copy'
import { CostsBlock, costsH, PaybackBlock, paybackH, PeaksBlock, peaksH } from './customer-brief-charts'
import {
  BRIEF_CONTENT_WIDTH,
  fitText,
  FOOT_PT,
  GRID,
  linesOf,
  MARGIN,
  muted,
  PAGE_H,
  SMALL_PT,
} from './customer-brief-style'
import {
  ChapterHead,
  chapterH,
  CONTACT_H,
  ContactBox,
  Hero,
  heroH,
  NoticeBox,
  noticeH,
  OpenNote,
  openNoteH,
  Overview,
  overviewH,
  PageTitle,
  pageTitleH,
  PlantBlock,
  plantH,
  ResultBox,
  resultH,
  StepsTable,
  stepsH,
  TodayBlock,
  todayH,
} from './customer-brief-total'
import { PDF_COLORS, PDF_TYPE } from './theme'

/**
 * Die Kurzfassung als react-pdf-Dokument: A4, eine bis drei Seiten. Alle Diagramme sind native
 * Zeichnung (Svg) mit Beschriftung als Text in der Report-Schrift; nichts unter 9 pt. Welche Blöcke
 * auf welcher Seite stehen, entscheidet `customerBriefLayout` vor dem Rendern.
 */

export const BRIEF_EMBLEM_SRC = '/brand/coolin-emblem.png'

// ── Seite: Kopf, Inhalt, Fuss ───────────────────────────────────────────────────────────────────

const HEADER_TOP = 24
const HEADER_H = 29
const CONTENT_TOP = 71
/** Trennlinie über der Firmenzeile. */
const FOOT_RULE_Y = 803
const FOOT_LINE = FOOT_PT * 1.35
const FOOT_GAP = 7
/** Abstand zwischen dem letzten Block und den Fussnoten. */
const FOOT_CLEARANCE = 10

const footLines = (lines: string[]) =>
  linesOf(lines.join(' '), FOOT_PT, BRIEF_CONTENT_WIDTH) * FOOT_LINE
const contentBottom = (lines: string[]) =>
  FOOT_RULE_Y - FOOT_GAP - footLines(lines) - FOOT_CLEARANCE
const available = (lines: string[]) => contentBottom(lines) - CONTENT_TOP

// ── Blöcke ──────────────────────────────────────────────────────────────────────────────────────

export type BlockId =
  | 'title'
  | 'hero'
  | 'costs'
  | 'today'
  | 'plant'
  | 'secondPlant'
  | 'peaks'
  | 'aside'
  | 'missing'
  | 'calculation'
  | 'overview'
  | 'steps'
  | 'result'
  | 'openNote'
  | 'totalPayback'
  | 'contact'

/** Was sich dem Platz anpasst. */
export type Spacing = {
  gap: number
  waterfall: number
  barRow: number
  paybackChart: number
  peaksChart: number
  stepsRow: number
  totalChart: number
}

export type BriefPage = { blocks: BlockId[]; spacing: Spacing; footnotes: string[] }
export type CustomerBriefLayout = { pages: BriefPage[] }

/** Das Mindeste; die Stromspitzen nie unter 105 pt. */
const MIN: Spacing = {
  gap: 12,
  waterfall: 104,
  barRow: 24,
  paybackChart: 118,
  peaksChart: 105,
  stepsRow: 18.5,
  totalChart: 120,
}
/** So sieht eine normal gefüllte Seite aus; die Diagramme dürfen darüber hinaus wachsen (`WIDE`). */
const NORMAL: Spacing = {
  gap: 20,
  waterfall: 168,
  barRow: 27,
  paybackChart: 135,
  peaksChart: 150,
  stepsRow: 23.5,
  totalChart: 165,
}
/** Bis hierhin füllen die Diagramme den Rest der Seite. */
const WIDE: Spacing = {
  ...NORMAL,
  waterfall: 272,
  paybackChart: 205,
  peaksChart: 320,
}
/** Zuletzt, nur wenn die Seite sonst unter zwei Dritteln bliebe. */
const LOOSE: Spacing = { ...WIDE, gap: 36, barRow: 36, stepsRow: 29, totalChart: 210 }

/** Mit einer Anschaffung endet keine Seite darunter. */
export const MIN_PAGE_FILL = 2 / 3

type Context = { brief: CustomerBrief; copy: CustomerBriefCopy }

function blockH(id: BlockId, { copy }: Context, sp: Spacing): number {
  switch (id) {
    case 'title':
      return pageTitleH
    case 'hero':
      return heroH(copy.hero)
    case 'costs':
      return costsH(copy.costs!, sp.waterfall, sp.barRow)
    case 'today':
      return todayH(copy)
    case 'plant':
      return plantH(copy.plants[0]!, sp.paybackChart)
    case 'secondPlant':
      return plantH(copy.plants[1]!, sp.paybackChart)
    case 'peaks':
      return peaksH(copy.peaks!, sp.peaksChart)
    case 'aside':
      return noticeH(copy.aside!)
    case 'missing':
      return noticeH(copy.missing!)
    case 'calculation':
      return chapterH(copy.calculation!)
    case 'overview':
      return overviewH(copy)
    case 'steps':
      return stepsH(copy.steps!, sp.stepsRow)
    case 'result':
      return resultH(copy.result!)
    case 'openNote':
      return openNoteH
    case 'totalPayback':
      return paybackH(copy.totalPayback!, sp.totalChart)
    case 'contact':
      return CONTACT_H
  }
}

/** Kapitelkopf, Übersicht und Tabelle gehören zusammen, ebenso der Satz unter dem Endergebnis. */
const TIGHT: Partial<Record<BlockId, number>> = { overview: 10, steps: 10, openNote: 8 }
const gapBefore = (id: BlockId, sp: Spacing) => TIGHT[id] ?? sp.gap

const pageH = (blocks: BlockId[], ctx: Context, sp: Spacing) =>
  blocks.reduce(
    (sum, id, i) => sum + (i > 0 ? gapBefore(id, sp) : 0) + blockH(id, ctx, sp),
    0,
  )

/** Welche Fussnoten auf eine Seite gehören, folgt aus ihren Blöcken. */
function footnotesOf(blocks: BlockId[], copy: CustomerBriefCopy, first: boolean, last: boolean) {
  const f = copy.footnotes
  const has = (id: BlockId) => blocks.includes(id)
  const amounts = !has('steps') || first
  return [
    ...(has('peaks') ? [f.red] : []),
    ...(amounts ? [f.amounts, f.pvEstimated, f.storageMax, f.estimate] : []),
    ...(first ? [f.withPeakFee, f.basis, f.ratesAsOf] : []),
    ...(has('overview') ? [f.priceCases] : []),
    ...(has('steps') ? [f.tax] : []),
    ...(last ? [f.closing] : []),
  ].filter((line): line is string => line !== null)
}

/** Die Blöcke in fester Reihenfolge, je Seite der gewünschten Aufteilung. */
function preferredPages({ brief, copy }: Context): BlockId[][] {
  const front: BlockId[] = ['title', 'hero', ...(copy.costs ? (['costs'] as const) : []), 'today']
  const peaks: BlockId[] = copy.peaks ? ['peaks'] : []
  const aside: BlockId[] = copy.aside ? ['aside'] : []
  if (!brief.measure) {
    if (brief.case === 'pv') return [front, [...peaks, ...aside, 'missing', 'contact']]
    // Eine Seite: die Stromspitzen nur, wenn der Platz reicht.
    const full: BlockId[] = [...front, ...peaks, 'contact']
    return [fits(full, { brief, copy }, true, true) ? full : [...front, 'contact']]
  }
  const plants: BlockId[] = brief.second ? ['plant', 'secondPlant'] : ['plant']
  if (!copy.steps) {
    return [front, [...plants, ...peaks, ...aside, 'result', 'openNote', 'contact']]
  }
  const overview: BlockId[] = copy.priceTable ? ['overview'] : []
  return [
    front,
    [...plants, ...peaks, ...aside],
    ['calculation', ...overview, 'steps', 'result', 'contact'],
  ]
}

const fits = (blocks: BlockId[], ctx: Context, first: boolean, last: boolean) =>
  pageH(blocks, ctx, MIN) <= available(footnotesOf(blocks, ctx.copy, first, last))

/** Vor diesen Blöcken darf eine Seite enden. */
const BREAK_BEFORE: BlockId[] = ['plant', 'secondPlant', 'peaks', 'aside', 'calculation', 'result']

/**
 * Eine Seite einpassen: vom Mindestmass der Reihe nach auf das normale Mass, dann füllen die
 * Diagramme den Rest; bleibt sie trotzdem unter zwei Dritteln, wachsen auch Abstände und Zeilen.
 */
function spacingFor(blocks: BlockId[], ctx: Context, footnotes: string[]): Spacing {
  const room = available(footnotes)
  const sp = { ...MIN }
  const users: [keyof Spacing, boolean][] = [
    ['gap', blocks.length > 1],
    ['waterfall', blocks.includes('costs') && ctx.copy.costs!.waterfall !== null],
    ['barRow', blocks.includes('costs') && ctx.copy.costs!.bars !== null],
    ['stepsRow', blocks.includes('steps')],
    ['paybackChart', blocks.includes('plant') || blocks.includes('secondPlant')],
    ['peaksChart', blocks.includes('peaks')],
    ['totalChart', blocks.includes('totalPayback')],
  ]
  const grow = (goal: Spacing, limit: number) => {
    for (const [key, used] of users) {
      if (!used || sp[key] >= goal[key]) continue
      const before = pageH(blocks, ctx, sp)
      const full = pageH(blocks, ctx, { ...sp, [key]: goal[key] })
      if (before >= limit) return
      // Die Höhe wächst linear mit jedem Mass, solange es überhaupt wirkt.
      const share = full > before ? Math.min(1, (limit - before) / (full - before)) : 1
      sp[key] += (goal[key] - sp[key]) * share
      // Ein Rückfluss kleiner als die Kennzahlen daneben wirkt erst ab deren Höhe.
      if (pageH(blocks, ctx, sp) > limit) sp[key] = MIN[key]
    }
  }
  grow(NORMAL, room)
  // Ohne Ersparnis bleibt das eine Diagramm klein — es trägt dort keine Aussage zur Empfehlung.
  if (ctx.brief.case !== 'none') grow(WIDE, room)
  const purchase = ctx.brief.measure !== null || ctx.brief.case === 'pv'
  if (purchase && pageH(blocks, ctx, sp) < MIN_PAGE_FILL * room) grow(LOOSE, room)
  return sp
}

function pagesOf(split: BlockId[][], ctx: Context): BriefPage[] {
  return split.map((blocks, i) => {
    const footnotes = footnotesOf(blocks, ctx.copy, i === 0, i === split.length - 1)
    return { blocks, footnotes, spacing: spacingFor(blocks, ctx, footnotes) }
  })
}

const fillOf = (page: BriefPage, ctx: Context) =>
  pageH(page.blocks, ctx, page.spacing) / available(page.footnotes)

/**
 * Die Seitenaufteilung: zuerst die gewünschte; endet dabei eine Seite unter zwei Dritteln oder läuft
 * über, rücken Blöcke in fester Reihenfolge — gewählt wird die Aufteilung, die am wenigsten verschiebt.
 */
export function customerBriefLayout(
  brief: CustomerBrief,
  copy: CustomerBriefCopy,
): CustomerBriefLayout {
  const ctx = { brief, copy }
  const preferred = preferredPages(ctx)
  const good = (split: BlockId[][]) =>
    split.every((b, i) => fits(b, ctx, i === 0, i === split.length - 1)) &&
    pagesOf(split, ctx).every((page) => fillOf(page, ctx) >= MIN_PAGE_FILL)

  // Fall beide: bliebe die letzte Seite zu leer, steht vor dem Kontakt der Rückfluss beider Anlagen.
  if (brief.second && copy.totalPayback) {
    const last = preferred.at(-1)!
    const footnotes = footnotesOf(last, copy, false, true)
    if (pageH(last, ctx, NORMAL) < MIN_PAGE_FILL * available(footnotes)) {
      const withChart: BlockId[] = [...last.slice(0, -1), 'totalPayback', 'contact']
      if (fits(withChart, ctx, false, true)) preferred[preferred.length - 1] = withChart
    }
  }
  if (!brief.measure || good(preferred)) return { pages: pagesOf(preferred, ctx) }

  const all = preferred.flat()
  const breaks = all.flatMap((id, i) => (i > 0 && BREAK_BEFORE.includes(id) ? [i] : []))
  const wished = preferred.slice(0, -1).map((_, i) => preferred.slice(0, i + 1).flat().length)
  const cut = (at: number[]) => [0, ...at].map((from, i) => all.slice(from, at[i] ?? all.length))
  const candidates = [
    ...breaks.map((a) => [a]),
    ...breaks.flatMap((a) => breaks.filter((b) => b > a).map((b) => [a, b])),
    ...breaks.flatMap((a) =>
      breaks
        .filter((b) => b > a)
        .flatMap((b) => breaks.filter((c) => c > b).map((c) => [a, b, c])),
    ),
  ]
    .map((at) => {
      const split = cut(at)
      const pages = pagesOf(split, ctx)
      const fill = Math.min(...pages.map((page) => fillOf(page, ctx)))
      const moved = at.reduce(
        (sum, i) => sum + Math.min(...wished.map((w) => Math.abs(w - i))),
        Math.abs(at.length - wished.length),
      )
      const ok = split.every((b, i) => fits(b, ctx, i === 0, i === split.length - 1))
      return { pages, ok, enough: fill >= MIN_PAGE_FILL, fill, moved }
    })
    .filter((c) => c.ok)
    .sort(
      (a, b) =>
        Number(b.enough) - Number(a.enough) ||
        (a.enough ? a.moved - b.moved : b.fill - a.fill) ||
        b.fill - a.fill,
    )
  return { pages: candidates[0]?.pages ?? pagesOf(preferred, ctx) }
}

/** Wie voll eine Seite nach der Aufteilung ist (geschätzt, 0–1) — für die Prüfung „nie fast leer". */
export function customerBriefPageFill(
  brief: CustomerBrief,
  copy: CustomerBriefCopy,
  layout: CustomerBriefLayout,
): number[] {
  return layout.pages.map((page) => fillOf(page, { brief, copy }))
}

// ── Kopf und Fuss ───────────────────────────────────────────────────────────────────────────────

const HEADER_PT = SMALL_PT

function Header({ right, emblem }: { right: string; emblem: string }) {
  return (
    <View
      style={{
        position: 'absolute',
        top: HEADER_TOP,
        left: MARGIN,
        right: MARGIN,
        height: HEADER_H,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 6,
        borderBottomWidth: 1.5,
        borderBottomColor: PDF_COLORS.accent,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Image src={emblem} style={{ width: 21, height: 21, marginRight: 7 }} />
        <Text style={{ fontSize: 12, lineHeight: 1.2, fontWeight: 700, color: PDF_COLORS.text }}>
          COOLiN <Text style={{ color: PDF_COLORS.accent }}>ENERGY</Text>
        </Text>
      </View>
      <Text style={{ fontSize: HEADER_PT, lineHeight: 1.2, color: muted }}>
        {fitText(right, BRIEF_CONTENT_WIDTH - 150, HEADER_PT)}
      </Text>
    </View>
  )
}

function Footer({ lines, page, total }: { lines: string[]; page: number; total: number }) {
  const small = { fontSize: FOOT_PT, lineHeight: 1.35, color: muted }
  return (
    <View
      fixed
      style={{
        position: 'absolute',
        left: MARGIN,
        right: MARGIN,
        bottom: PAGE_H - FOOT_RULE_Y - 6 - FOOT_LINE,
      }}
    >
      <Text style={{ ...small, marginBottom: FOOT_GAP }}>{lines.join(' ')}</Text>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          borderTopWidth: 0.8,
          borderTopColor: GRID,
          paddingTop: 5,
        }}
      >
        <Text style={small}>
          {`${PRINT_COMPANY.name} · ${PRINT_COMPANY.street} · ${PRINT_COMPANY.city}`}
        </Text>
        <Text style={small}>{`${PRINT_COMPANY.web} · Seite ${page} von ${total}`}</Text>
      </View>
    </View>
  )
}

// ── Dokument ────────────────────────────────────────────────────────────────────────────────────

function Block({
  id,
  brief,
  copy,
  spacing,
  emblem,
}: Context & { id: BlockId; spacing: Spacing; emblem: string }) {
  switch (id) {
    case 'title':
      return <PageTitle title={copy.pageTitle} />
    case 'hero':
      return <Hero hero={copy.hero} />
    case 'costs':
      return (
        <CostsBlock costs={copy.costs!} waterfallH={spacing.waterfall} rowH={spacing.barRow} />
      )
    case 'today':
      return <TodayBlock copy={copy} brief={brief} />
    case 'plant':
      return (
        <PlantBlock
          plant={copy.plants[0]!}
          chart={brief.payback}
          chartH={spacing.paybackChart}
          kind={brief.measure!.kind}
        />
      )
    case 'secondPlant':
      return (
        <PlantBlock
          plant={copy.plants[1]!}
          chart={brief.secondPayback}
          chartH={spacing.paybackChart}
          kind={brief.second!.kind}
        />
      )
    case 'peaks':
      return <PeaksBlock peaks={brief.peaks!} copy={copy.peaks!} chartH={spacing.peaksChart} />
    case 'aside':
      return <NoticeBox notice={copy.aside!} />
    case 'missing':
      return <NoticeBox notice={copy.missing!} />
    case 'calculation':
      return <ChapterHead chapter={copy.calculation!} />
    case 'overview':
      return <Overview copy={copy} ring={brief.ring} />
    case 'steps':
      return <StepsTable steps={copy.steps!} rowH={spacing.stepsRow} />
    case 'result':
      return <ResultBox result={copy.result!} />
    case 'openNote':
      return <OpenNote note={copy.openNote!} />
    case 'totalPayback':
      return (
        <PaybackBlock
          chart={brief.totalPayback!}
          copy={copy.totalPayback!}
          width={BRIEF_CONTENT_WIDTH}
          height={spacing.totalChart}
          color={PDF_COLORS.navy}
        />
      )
    case 'contact':
      return <ContactBox label={copy.contactLabel} emblem={emblem} />
  }
}

export function CustomerBriefDocument({
  brief,
  copy,
  layout,
  emblem = BRIEF_EMBLEM_SRC,
}: Context & {
  layout: CustomerBriefLayout
  /** Bildquelle des Emblems; ausserhalb des Browsers ein Dateipfad. */
  emblem?: string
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
            paddingTop: CONTENT_TOP,
            paddingHorizontal: MARGIN,
            paddingBottom: PAGE_H - contentBottom(page.footnotes) - FOOT_CLEARANCE,
          }}
        >
          <Header right={copy.headerRight} emblem={emblem} />
          {page.blocks.map((id, j) => (
            <View
              key={id}
              style={{ marginTop: j === 0 ? 0 : gapBefore(id, page.spacing) }}
              wrap={false}
            >
              <Block id={id} brief={brief} copy={copy} spacing={page.spacing} emblem={emblem} />
            </View>
          ))}
          <Footer lines={page.footnotes} page={i + 1} total={total} />
        </Page>
      ))}
    </Document>
  )
}
