import type { ReactElement } from 'react'
import { Document, Page, Text, View } from '@react-pdf/renderer'

import {
  CostsBlock,
  costsH,
  PaybackBlock,
  paybackH,
  PaybackTitle,
  PB_TITLE_H,
  PeaksBody,
  peaksBodyH,
} from './customer-brief-charts'
import {
  available,
  BRIEF_EMBLEM_SRC,
  CONTENT_TOP,
  contentBottom,
  FOOT_CLEARANCE,
  Footer,
  growSpacing,
  Header,
} from './customer-brief-page'
import { ProposalList, proposalListH } from './customer-brief-proposal'
import {
  BRIEF_CONTENT_WIDTH,
  linesOf,
  MARGIN,
  muted,
  PAGE_H,
  SECTION_H,
  sectionTitle,
  text,
  TEXT_PT,
} from './customer-brief-style'
import {
  PageTitle,
  pageTitleH,
  ResultBox,
  resultH,
  StepsTable,
  stepsH,
} from './customer-brief-total'
import type { CustomerReport, CustomerReportChapterId } from './customer-report'
import {
  keyFigureColumns,
  Lead,
  leadH,
  ReportTable,
  RingRow,
  ringRowH,
  SmallNote,
  smallNoteH,
  tableH,
  Tiles,
  TILES_H,
  TODAY_COLUMNS,
} from './customer-report-blocks'
import type { CustomerReportCopy } from './customer-report-copy'
import { NavyLockup } from './navy-lockup'
import { PDF_COLORS, PDF_TYPE } from './theme'

/**
 * Der Bericht als react-pdf-Dokument: Deckblatt, je Kapitel genau eine Seite, Schlussseite. Kopf,
 * Fuss, Farben und Diagramme sind die der Kurzfassung. Ein neues Kapitel braucht seinen Platz in
 * `CHAPTER_ORDER` (`customer-report.ts`), einen Titel und einen Eintrag in `CHAPTERS`.
 */

const W = BRIEF_CONTENT_WIDTH

/** Was sich dem Platz anpasst. */
type Spacing = {
  gap: number
  waterfall: number
  barRow: number
  row: number
  ring: number
  payback: number
  peaks: number
}

const MIN: Spacing = {
  gap: 11,
  waterfall: 104,
  barRow: 24,
  row: 18.5,
  ring: 98,
  payback: 105,
  peaks: 80,
}
const NORMAL: Spacing = {
  gap: 20,
  waterfall: 168,
  barRow: 27,
  row: 23.5,
  ring: 118,
  payback: 150,
  peaks: 125,
}
const WIDE: Spacing = { ...NORMAL, waterfall: 272, payback: 230, peaks: 320 }
/** Nur, wenn die Seite sonst sichtbar leer bliebe. */
const LOOSE: Spacing = {
  gap: 34,
  waterfall: 300,
  barRow: 38,
  row: 28,
  ring: 140,
  payback: 270,
  peaks: 400,
}
/** Ab hier gilt eine Seite als gut gefüllt. */
const GOOD_FILL = 0.85
const GROW_ORDER = Object.keys(MIN) as (keyof Spacing)[]

type Block = {
  id: string
  /** Fester Abstand davor statt des wachsenden. */
  tight?: number
  uses?: (keyof Spacing)[]
  h: (sp: Spacing) => number
  view: (sp: Spacing) => ReactElement
}

type Context = { report: CustomerReport; copy: CustomerReportCopy }

const gapBefore = (block: Block, sp: Spacing) => block.tight ?? sp.gap
const pageH = (blocks: Block[], sp: Spacing) =>
  blocks.reduce((sum, block, i) => sum + (i > 0 ? gapBefore(block, sp) : 0) + block.h(sp), 0)

// ── Blöcke ──────────────────────────────────────────────────────────────────────────────────────

const titleBlock = (title: string, subtitle?: string): Block => ({
  id: 'title',
  h: () => pageTitleH + (subtitle ? TEXT_PT * 1.4 + 2 : 0),
  view: () => (
    <View>
      <PageTitle title={title} />
      {subtitle && <Text style={text(TEXT_PT, { marginTop: 2, color: muted })}>{subtitle}</Text>}
    </View>
  ),
})

const sectionBlock = (title: string): Block => ({
  id: `section-${title}`,
  h: () => SECTION_H,
  view: () => <Text style={sectionTitle}>{title}</Text>,
})

const noteBlock = (note: string, tight: number): Block => ({
  id: `note-${note}`,
  tight,
  h: () => smallNoteH(note),
  view: () => <SmallNote note={note} />,
})

/** Ring mit Satz und die Tabelle der Kostenteile. */
function todayBlocks({ report, copy }: Context, small: boolean): Block[] {
  const today = copy.today
  if (!today) return []
  const { table } = today
  const ring = (sp: Spacing) => (small ? MIN.ring : sp.ring)
  return [
    ...(small ? [sectionBlock(today.title)] : []),
    ...(today.note ? [noteBlock(today.note, 2)] : []),
    {
      id: 'ring',
      tight: 10,
      uses: small ? [] : ['ring'],
      h: (sp) => ringRowH(today, ring(sp)),
      view: (sp) => <RingRow copy={today} parts={report.today!.parts} size={ring(sp)} />,
    },
    {
      id: 'parts',
      tight: 8,
      uses: ['row'],
      h: (sp) => tableH({ table, columns: TODAY_COLUMNS, rowH: sp.row }),
      view: (sp) => <ReportTable table={table} columns={TODAY_COLUMNS} rowH={sp.row} />,
    },
  ]
}

/** Kacheln und Diagramm der Stromspitzen. */
function peaksBlocks({ report, copy }: Context, withTitle: boolean, withTiles = true): Block[] {
  const { peaks } = report.brief
  const peaksCopy = copy.brief.peaks
  if (!peaks || !peaksCopy) return []
  return [
    ...(withTitle ? [sectionBlock(peaksCopy.title)] : []),
    ...(withTiles && copy.tiles.length > 0
      ? [
          {
            id: 'tiles',
            tight: withTitle ? 8 : 14,
            h: () => TILES_H,
            view: () => <Tiles tiles={copy.tiles} />,
          },
        ]
      : []),
    {
      id: 'peaks',
      tight: 9,
      uses: ['peaks'],
      h: (sp) => peaksBodyH(peaksCopy, sp.peaks),
      view: (sp) => <PeaksBody peaks={peaks} copy={peaksCopy} chartH={sp.peaks} />,
    },
  ]
}

function summaryBlocks(ctx: Context): Block[] {
  const { report, copy } = ctx
  const { costs } = copy.brief
  const key = copy.keyFigures
  const ownCostsPage = report.pages.includes('costs')
  const front: Block[] = [
    titleBlock(copy.titles.summary),
    {
      id: 'headline',
      tight: 9,
      h: () => leadH(copy.headline),
      view: () => <Lead runs={copy.headline} />,
    },
    ...(costs
      ? [
          {
            id: 'costs',
            uses: [costs.waterfall ? 'waterfall' : 'barRow'] as (keyof Spacing)[],
            h: (sp: Spacing) => costsH(costs, sp.waterfall, sp.barRow, false),
            view: (sp: Spacing) => (
              <CostsBlock
                costs={costs}
                waterfallH={sp.waterfall}
                rowH={sp.barRow}
                showTitle={false}
              />
            ),
          },
        ]
      : []),
    ...(key
      ? [
          sectionBlock(key.title),
          {
            id: 'key-figures',
            tight: 0,
            uses: ['row'] as (keyof Spacing)[],
            h: (sp: Spacing) =>
              tableH({
                table: key.table,
                columns: keyFigureColumns(key.table.columns.length),
                rowH: sp.row,
              }),
            view: (sp: Spacing) => (
              <ReportTable
                table={key.table}
                columns={keyFigureColumns(key.table.columns.length)}
                rowH={sp.row}
              />
            ),
          },
          ...(key.note ? [noteBlock(key.note, 6)] : []),
        ]
      : []),
    ...(ownCostsPage ? [] : todayBlocks(ctx, true)),
  ]
  const proposal: Block = {
    id: 'proposal',
    h: () => proposalListH(copy.brief.proposal, W),
    view: () => <ProposalList proposal={copy.brief.proposal} width={W} />,
  }
  if (ownCostsPage) return [...front, proposal]
  // Die Stromspitzen nur, wenn der Platz reicht: mit Kacheln, sonst ohne, sonst gar nicht.
  const candidates = [true, false].map((tiles) => [
    ...front,
    ...peaksBlocks(ctx, true, tiles),
    proposal,
  ])
  return (
    candidates.find((blocks) => pageH(blocks, MIN) <= available(copy.footnotes.summary)) ?? [
      ...front,
      proposal,
    ]
  )
}

function costsBlocks(ctx: Context): Block[] {
  const { copy } = ctx
  return [
    titleBlock(copy.titles.costs),
    ...todayBlocks(ctx, false),
    ...peaksBlocks(ctx, copy.today !== null),
  ]
}

function calculationBlocks({ report, copy }: Context): Block[] {
  const { steps, result } = copy.brief
  const c = copy.calculation!
  const { payback } = c
  return [
    titleBlock(copy.titles.calculation, c.subtitle),
    {
      id: 'steps',
      tight: 8,
      uses: ['row'],
      h: (sp) => stepsH(steps!, sp.row),
      view: (sp) => <StepsTable steps={steps!} rowH={sp.row} />,
    },
    {
      id: 'result',
      h: () => resultH(result!),
      view: () => <ResultBox result={result!} />,
    },
    payback
      ? {
          id: 'payback',
          uses: ['payback'],
          h: (sp) => paybackH(payback, sp.payback),
          view: (sp) => (
            <PaybackBlock
              chart={report.resultPayback!}
              copy={payback}
              width={W}
              height={sp.payback}
              color={PDF_COLORS.navy}
            />
          ),
        }
      : {
          id: 'no-payback',
          h: () => PB_TITLE_H + 4 + linesOf(c.noChart!, TEXT_PT, W) * TEXT_PT * 1.4,
          view: () => (
            <View>
              <PaybackTitle title={c.paybackTitle} />
              <Text style={text(TEXT_PT, { marginTop: 4, color: muted })}>{c.noChart}</Text>
            </View>
          ),
        },
  ]
}

/** Je Kapitel seine Blöcke. */
const CHAPTERS: Record<CustomerReportChapterId, (ctx: Context) => Block[]> = {
  summary: summaryBlocks,
  costs: costsBlocks,
  calculation: calculationBlocks,
}

// ── Seitenaufteilung ────────────────────────────────────────────────────────────────────────────

type ChapterPage = { id: CustomerReportChapterId; blocks: Block[]; spacing: Spacing; fill: number }

function spacingFor(blocks: Block[], room: number): Spacing {
  const sp = { ...MIN }
  const used = new Set<keyof Spacing>(['gap', ...blocks.flatMap((block) => block.uses ?? [])])
  const keys = GROW_ORDER.filter((key) => used.has(key))
  const heightOf = (x: Spacing) => pageH(blocks, x)
  growSpacing({ sp, goal: NORMAL, min: MIN, keys, limit: room, heightOf })
  growSpacing({ sp, goal: WIDE, min: MIN, keys, limit: room, heightOf })
  growSpacing({ sp, goal: LOOSE, min: MIN, keys, limit: GOOD_FILL * room, heightOf })
  return sp
}

const chapterPagesOf = (ctx: Context): ChapterPage[] =>
  ctx.report.pages.flatMap((id) => {
    if (id === 'cover' || id === 'closing') return []
    const blocks = CHAPTERS[id](ctx)
    const room = available(ctx.copy.footnotes[id])
    const spacing = spacingFor(blocks, room)
    return [{ id, blocks, spacing, fill: pageH(blocks, spacing) / room }]
  })

/** Wie voll jede Kapitelseite ist (0–1); über 1 passt sie auch im Mindestmass nicht. */
export function customerReportPageFill(
  report: CustomerReport,
  copy: CustomerReportCopy,
): { id: CustomerReportChapterId; fill: number }[] {
  return chapterPagesOf({ report, copy }).map(({ id, fill }) => ({ id, fill }))
}

// ── Deckblatt und Schlussseite ──────────────────────────────────────────────────────────────────

const NAVY_MARGIN = 52
const NAVY_W = 595 - 2 * NAVY_MARGIN
const NAVY_SOFT = '#dae3f2'
const navyPage = {
  fontFamily: PDF_TYPE.family,
  backgroundColor: PDF_COLORS.navy,
  paddingTop: 48,
  paddingHorizontal: NAVY_MARGIN,
}
const navyText = (size: number, extra: Record<string, unknown> = {}) => ({
  fontSize: size,
  lineHeight: 1.35,
  color: PDF_COLORS.onNavy,
  ...extra,
})
const navyLabel = navyText(9.75, { fontWeight: 600, color: PDF_COLORS.accentOnNavy })
const navyBar = {
  paddingLeft: 13,
  borderLeftWidth: 2.6,
  borderLeftColor: PDF_COLORS.accentOnNavy,
}

function AccentRule() {
  return <View style={{ width: 40, height: 2.6, backgroundColor: PDF_COLORS.accentOnNavy }} />
}

function Cover({ report, copy }: Context) {
  const { cover } = copy
  const { company, name, addressLines } = report.cover
  const hasCustomer = company !== null || name !== null || addressLines.length > 0
  return (
    <>
      <View style={{ marginTop: 112 }}>
        <AccentRule />
        <Text style={navyText(31, { marginTop: 16, lineHeight: 1.2, fontWeight: 700 })}>
          {cover.title}
        </Text>
        <Text style={navyText(18, { marginTop: 5, color: NAVY_SOFT })}>{cover.subtitle}</Text>
      </View>
      {hasCustomer && (
        <View style={{ ...navyBar, marginTop: 30 }}>
          <Text style={navyLabel}>{cover.customerLabel}</Text>
          {company && (
            <Text style={navyText(15.5, { marginTop: 2, fontWeight: 700 })}>{company}</Text>
          )}
          {name && (
            <Text
              style={navyText(company ? 11.25 : 15.5, {
                marginTop: 2,
                fontWeight: company ? 400 : 700,
              })}
            >
              {name}
            </Text>
          )}
          {addressLines.map((line, i) => (
            <Text key={i} style={navyText(11.25, { color: NAVY_SOFT, marginTop: i === 0 ? 3 : 0 })}>
              {line}
            </Text>
          ))}
        </View>
      )}
      <View style={{ marginTop: 20 }}>
        {cover.meta.map((row) => (
          <View key={row.label} style={{ flexDirection: 'row', marginBottom: 2 }}>
            <Text style={navyText(11.25, { width: 112, color: PDF_COLORS.onNavyMuted })}>
              {row.label}
            </Text>
            <Text style={navyText(11.25, { fontWeight: 600 })}>{row.value}</Text>
          </View>
        ))}
      </View>
      <View style={{ position: 'absolute', left: NAVY_MARGIN, bottom: 48, width: NAVY_W }}>
        <Text style={navyText(11.25, { fontWeight: 700, marginBottom: 4 })}>
          {cover.contentsTitle}
        </Text>
        {cover.contents.map((row) => (
          <View
            key={row.title}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              height: 24,
              borderBottomWidth: 0.6,
              borderBottomColor: PDF_COLORS.navyRule,
            }}
          >
            <Text style={navyText(11.25)}>{row.title}</Text>
            <Text style={navyText(11.25, { color: PDF_COLORS.onNavyMuted })}>{row.page}</Text>
          </View>
        ))}
      </View>
    </>
  )
}

function Closing({ copy }: { copy: CustomerReportCopy }) {
  const { title, text: body, contactLabel, contact, lines } = copy.closing
  return (
    <>
      <View style={{ marginTop: 208 }}>
        <AccentRule />
        <Text style={navyText(24, { marginTop: 16, lineHeight: 1.25, fontWeight: 700 })}>
          {title}
        </Text>
        <Text
          style={navyText(12.75, { marginTop: 8, lineHeight: 1.5, width: 410, color: NAVY_SOFT })}
        >
          {body}
        </Text>
      </View>
      <View style={{ ...navyBar, marginTop: 32 }}>
        <Text style={navyLabel}>{contactLabel}</Text>
        <Text style={navyText(15.5, { marginTop: 1, fontWeight: 700 })}>{contact.name}</Text>
        <Text style={navyText(11.25, { color: NAVY_SOFT })}>{contact.role}</Text>
        <Text style={navyText(12.75, { marginTop: 9 })}>{contact.phone}</Text>
        <Text style={navyText(12.75, { marginTop: 3 })}>{contact.email}</Text>
      </View>
      <View
        style={{
          position: 'absolute',
          left: NAVY_MARGIN,
          bottom: 48,
          width: NAVY_W,
          paddingTop: 12,
          borderTopWidth: 0.6,
          borderTopColor: PDF_COLORS.navyRule,
        }}
      >
        {lines.map((line) => (
          <Text key={line} style={navyText(9.75, { lineHeight: 1.5, color: NAVY_SOFT })}>
            {line}
          </Text>
        ))}
      </View>
    </>
  )
}

// ── Dokument ────────────────────────────────────────────────────────────────────────────────────

export function CustomerReportDocument({
  report,
  copy,
  emblem = BRIEF_EMBLEM_SRC,
}: Context & {
  /** Bildquelle des Emblems; ausserhalb des Browsers ein Dateipfad. */
  emblem?: string
}) {
  const total = report.pages.length
  return (
    <Document title={copy.cover.title} author="COOLiN ENERGY">
      <Page size="A4" style={navyPage}>
        <NavyLockup size="small" emblem={emblem} />
        <Cover report={report} copy={copy} />
      </Page>
      {chapterPagesOf({ report, copy }).map(({ id, blocks, spacing }) => {
        const footnotes = copy.footnotes[id]
        return (
          <Page
            key={id}
            size="A4"
            style={{
              fontFamily: PDF_TYPE.family,
              paddingTop: CONTENT_TOP,
              paddingHorizontal: MARGIN,
              paddingBottom: PAGE_H - contentBottom(footnotes) - FOOT_CLEARANCE,
            }}
          >
            <Header right={copy.headerRight} emblem={emblem} />
            {blocks.map((block, i) => (
              <View
                key={block.id}
                style={{ marginTop: i === 0 ? 0 : gapBefore(block, spacing) }}
                wrap={false}
              >
                {block.view(spacing)}
              </View>
            ))}
            <Footer lines={footnotes} page={report.pages.indexOf(id) + 1} total={total} />
          </Page>
        )
      })}
      <Page size="A4" style={navyPage}>
        <NavyLockup size="small" emblem={emblem} />
        <Closing copy={copy} />
      </Page>
    </Document>
  )
}
