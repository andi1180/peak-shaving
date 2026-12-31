import type { ReactElement } from 'react'
import { Text, View } from '@react-pdf/renderer'

import { PaybackTitle, PB_TITLE_H } from './customer-brief-charts'
import type { BriefRun } from './customer-brief-copy'
import { growSpacing } from './customer-brief-page'
import {
  BRIEF_CONTENT_WIDTH,
  linesOf,
  muted,
  runsText,
  SECTION_H,
  sectionTitle,
  text,
  TEXT_PT,
} from './customer-brief-style'
import { NoticeBox, noticeH, PageTitle, pageTitleH } from './customer-brief-total'
import type { CustomerReport } from './customer-report'
import { SmallNote, smallNoteH, WIDTH_FACTOR } from './customer-report-blocks'
import type { ReportNotice } from './customer-report-chapters-copy'
import type { CustomerReportCopy } from './customer-report-copy'

/** Womit jede Kapitelseite gesetzt ist: Blöcke mit geschätzter Höhe und Masse, die mitwachsen. */

const W = BRIEF_CONTENT_WIDTH

/** Was sich dem Platz anpasst. */
export type Spacing = {
  gap: number
  waterfall: number
  barRow: number
  row: number
  ring: number
  payback: number
  peaks: number
  yield: number
  tariffRow: number
  spot: number
  outlook: number
}

export const MIN: Spacing = {
  gap: 11,
  waterfall: 104,
  barRow: 24,
  row: 17.2,
  ring: 98,
  payback: 105,
  peaks: 80,
  yield: 95,
  tariffRow: 29,
  spot: 84,
  outlook: 104,
}
const NORMAL: Spacing = {
  gap: 20,
  waterfall: 168,
  barRow: 27,
  row: 23.5,
  ring: 118,
  payback: 150,
  peaks: 125,
  yield: 136,
  tariffRow: 36,
  spot: 130,
  outlook: 160,
}
const WIDE: Spacing = {
  ...NORMAL,
  waterfall: 272,
  payback: 230,
  peaks: 320,
  yield: 200,
  spot: 240,
  outlook: 230,
}
/** Nur, wenn die Seite sonst sichtbar leer bliebe. */
const LOOSE: Spacing = {
  gap: 34,
  waterfall: 300,
  barRow: 38,
  row: 28,
  ring: 140,
  payback: 270,
  peaks: 400,
  yield: 260,
  tariffRow: 46,
  spot: 320,
  outlook: 300,
}
/** Ab hier gilt eine Seite als gut gefüllt. */
const GOOD_FILL = 0.85
const GROW_ORDER = Object.keys(MIN) as (keyof Spacing)[]

export type Block = {
  id: string
  /** Fester Abstand davor statt des wachsenden. */
  tight?: number
  uses?: (keyof Spacing)[]
  h: (sp: Spacing) => number
  view: (sp: Spacing) => ReactElement
}

export type Context = { report: CustomerReport; copy: CustomerReportCopy }

export const gapBefore = (block: Block, sp: Spacing) => block.tight ?? sp.gap
export const pageH = (blocks: Block[], sp: Spacing) =>
  blocks.reduce((sum, block, i) => sum + (i > 0 ? gapBefore(block, sp) : 0) + block.h(sp), 0)

export function spacingFor(blocks: Block[], room: number): Spacing {
  const sp = { ...MIN }
  const used = new Set<keyof Spacing>(['gap', ...blocks.flatMap((block) => block.uses ?? [])])
  const keys = GROW_ORDER.filter((key) => used.has(key))
  const heightOf = (x: Spacing) => pageH(blocks, x)
  growSpacing({ sp, goal: NORMAL, min: MIN, keys, limit: room, heightOf })
  growSpacing({ sp, goal: WIDE, min: MIN, keys, limit: room, heightOf })
  growSpacing({ sp, goal: LOOSE, min: MIN, keys, limit: GOOD_FILL * room, heightOf })
  return sp
}

// ── Gemeinsame Blöcke ───────────────────────────────────────────────────────────────────────────

export const titleBlock = (title: string, subtitle?: string): Block => ({
  id: 'title',
  h: () =>
    pageTitleH + (subtitle ? linesOf(subtitle, TEXT_PT * WIDTH_FACTOR, W) * TEXT_PT * 1.4 + 2 : 0),
  view: () => (
    <View>
      <PageTitle title={title} />
      {subtitle && <Text style={text(TEXT_PT, { marginTop: 2, color: muted })}>{subtitle}</Text>}
    </View>
  ),
})

export const sectionBlock = (title: string): Block => ({
  id: `section-${title}`,
  h: () => SECTION_H,
  view: () => <Text style={sectionTitle}>{title}</Text>,
})

export const noteBlock = (note: string, tight: number): Block => ({
  id: `note-${note}`,
  tight,
  h: () => smallNoteH(note),
  view: () => <SmallNote note={note} />,
})

/** Der hellgraue Kasten am Ende eines Kapitels. */
export const noticeBlock = (notice: ReportNotice): Block => ({
  id: `notice-${notice.title}`,
  h: () => noticeH(notice),
  view: () => <NoticeBox notice={notice} />,
})

/** Kleine Überschrift mit einem Absatz. */
export const paragraphBlock = (notice: ReportNotice): Block => ({
  id: `paragraph-${notice.title}`,
  h: () => PB_TITLE_H + 2 + runsH([{ text: notice.text, bold: false }], W),
  view: () => (
    <View>
      <PaybackTitle title={notice.title} />
      <Text style={text(TEXT_PT, { marginTop: 2 })}>{notice.text}</Text>
    </View>
  ),
})

export const runsH = (runs: BriefRun[], width: number): number =>
  linesOf(runsText(runs), TEXT_PT, width) * TEXT_PT * 1.4

/** Ein Satz in Textgrösse mit fetten Stellen. */
export function Runs({ runs }: { runs: BriefRun[] }) {
  return (
    <Text style={text(TEXT_PT)}>
      {runs.map((run, i) => (
        <Text key={i} style={{ fontWeight: run.bold ? 700 : 400 }}>
          {run.text}
        </Text>
      ))}
    </Text>
  )
}
