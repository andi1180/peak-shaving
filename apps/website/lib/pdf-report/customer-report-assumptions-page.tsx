import { Text, View } from '@react-pdf/renderer'

import {
  BRIEF_CONTENT_WIDTH,
  linesOf,
  SECTION_H,
  sectionTitle,
  text,
  TEXT_PT,
} from './customer-brief-style'
import { ReportTable, tableH, WIDTH_FACTOR, type TableColumn } from './customer-report-blocks'
import { titleBlock, type Block, type Context } from './customer-report-layout'

/** Die Blöcke des Kapitels „Annahmen und Grenzen": die Tabelle und zwei Listen nebeneinander. */

const W = BRIEF_CONTENT_WIDTH
const COLUMNS: TableColumn[] = [
  { width: 157, align: 'left', wrap: true },
  { width: 192, align: 'left', wrap: true },
  { width: W - 157 - 192, align: 'left', wrap: true },
]

/** Rechts stehen Sätze, links Stichworte. */
const RIGHT_W = 270
const LEFT_W = W - RIGHT_W - 18
const BULLET_W = 13
const LINE = 1.4
const ITEM_GAP = 1.5

type List = { title: string; items: string[] }

const listH = ({ items }: List, width: number) =>
  SECTION_H +
  4 +
  items.reduce(
    (sum, item) =>
      sum + linesOf(item, TEXT_PT * WIDTH_FACTOR, width - BULLET_W) * TEXT_PT * LINE + ITEM_GAP,
    0,
  )

function BulletList({ title, items, width }: List & { width: number }) {
  return (
    <View style={{ width }}>
      <Text style={{ ...sectionTitle, marginBottom: 4 }}>{title}</Text>
      {items.map((item) => (
        <View key={item} style={{ flexDirection: 'row', marginBottom: ITEM_GAP }}>
          <Text style={text(TEXT_PT, { width: BULLET_W })}>•</Text>
          <Text style={text(TEXT_PT, { width: width - BULLET_W })}>{item}</Text>
        </View>
      ))}
    </View>
  )
}

export function assumptionsBlocks({ report, copy }: Context): Block[] {
  const c = copy.assumptions
  const table = {
    columns: c.columns,
    rows: report.assumptions.rows.map((row) => ({
      cells: [{ text: row.label }, { text: row.value }, { text: row.source }],
      emphasis: false,
    })),
  }
  return [
    titleBlock(copy.titles.assumptions, c.subtitle),
    {
      id: 'assumptions',
      tight: 10,
      uses: ['row'],
      h: (sp) => tableH({ table, columns: COLUMNS, rowH: sp.row }),
      view: (sp) => <ReportTable table={table} columns={COLUMNS} rowH={sp.row} />,
    },
    {
      id: 'limits',
      h: () => Math.max(listH(c.notIncluded, LEFT_W), listH(c.goodToKnow, RIGHT_W)),
      view: () => (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <BulletList {...c.notIncluded} width={LEFT_W} />
          <BulletList {...c.goodToKnow} width={RIGHT_W} />
        </View>
      ),
    },
  ]
}
