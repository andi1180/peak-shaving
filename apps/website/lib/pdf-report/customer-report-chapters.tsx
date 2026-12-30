import type { ReactElement } from 'react'
import { Text, View } from '@react-pdf/renderer'

import type { BriefPaybackChart } from './customer-brief'
import { PaybackBlock, paybackH, PaybackTitle, PB_TITLE_H } from './customer-brief-charts'
import type { BriefPlantCopy, BriefRun } from './customer-brief-copy'
import {
  BRIEF_CONTENT_WIDTH,
  GRAY,
  linesOf,
  muted,
  PLANT_COLOR,
  text,
  TEXT_PT,
} from './customer-brief-style'
import type { ReportPvCopy } from './customer-report-chapters-copy'
import {
  DEVICE_COLUMNS,
  HALF_W,
  limitColumns,
  PAIR_COLUMNS,
  ReportTable,
  SmallNote,
  smallNoteH,
  tableH,
  Tiles,
  tilesH,
} from './customer-report-blocks'
import {
  Legend,
  LEGEND_H,
  SpotChart,
  spotChartH,
  TariffBars,
  tariffBarsH,
  YieldChart,
  yieldH,
} from './customer-report-charts'
import {
  noteBlock,
  noticeBlock,
  paragraphBlock,
  Runs,
  runsH,
  sectionBlock,
  titleBlock,
  type Block,
  type Context,
  type Spacing,
} from './customer-report-layout'
import type { ReportTableCopy, ReportTile } from './customer-report-text'
import { PDF_COLORS } from './theme'

/** Die Blöcke der Kapitel „Ihre PV-Anlage", „Ihr Batteriespeicher" und „Ihr Stromtarif". */

const W = BRIEF_CONTENT_WIDTH
const HALF_GAP = 24
const CHART_W = W - HALF_W - HALF_GAP

const tilesBlock = (tiles: ReportTile[]): Block => ({
  id: 'tiles',
  tight: 12,
  h: () => tilesH(tiles),
  view: () => <Tiles tiles={tiles} />,
})

// ── Tabellen links, Rückfluss rechts ────────────────────────────────────────────────────────────

const HEAD_GAP = 3
const STACK_GAP = 10

type Titled = { title: string; table: ReportTableCopy }

const titledH = ({ table }: Titled, rowH: number) =>
  PB_TITLE_H + HEAD_GAP + tableH({ table, columns: PAIR_COLUMNS, rowH })

/** Unter den Tabellen kann noch ein Satz stehen (`after`). */
function paybackRow({
  kind,
  plant,
  chart,
  tables,
  after,
}: {
  kind: 'pv' | 'storage'
  plant: BriefPlantCopy
  chart: BriefPaybackChart | null
  tables: Titled[]
  after: { h: number; view: ReactElement } | null
}): Block {
  const { payback } = plant
  const leftH = (sp: Spacing) =>
    tables.reduce((sum, t, i) => sum + (i > 0 ? STACK_GAP : 0) + titledH(t, sp.row), 0) +
    (after ? after.h + 6 : 0)
  // Das Diagramm ist mindestens so hoch wie die Tabellen daneben.
  const chartH = (sp: Spacing) => Math.max(sp.payback, leftH(sp) - PB_TITLE_H - 2)
  return {
    id: 'payback',
    uses: chart && payback ? ['row', 'payback'] : ['row'],
    h: (sp) =>
      Math.max(
        leftH(sp),
        payback
          ? paybackH(payback, chartH(sp))
          : PB_TITLE_H + 4 + linesOf(plant.noChart!, TEXT_PT, CHART_W) * TEXT_PT * 1.4,
      ),
    view: (sp) => (
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: HALF_W, marginRight: HALF_GAP }}>
          {tables.map((t, i) => (
            <View key={t.title} style={{ marginTop: i > 0 ? STACK_GAP : 0 }}>
              <PaybackTitle title={t.title} />
              <View style={{ marginTop: HEAD_GAP }}>
                <ReportTable table={t.table} columns={PAIR_COLUMNS} rowH={sp.row} />
              </View>
            </View>
          ))}
          {after && <View style={{ marginTop: 6 }}>{after.view}</View>}
        </View>
        <View style={{ width: CHART_W }}>
          {chart && payback ? (
            <PaybackBlock
              chart={chart}
              copy={payback}
              width={CHART_W}
              height={chartH(sp)}
              color={PLANT_COLOR[kind]}
            />
          ) : (
            <>
              <PaybackTitle title={plant.paybackTitle} />
              <Text style={text(TEXT_PT, { marginTop: 4, color: muted })}>{plant.noChart}</Text>
            </>
          )}
        </View>
      </View>
    ),
  }
}

const paybackChartOf = ({ report: { brief } }: Context, kind: 'pv' | 'storage') =>
  kind === 'storage' && brief.offered
    ? brief.offeredPayback
    : brief.measure!.kind === kind
      ? brief.payback
      : brief.secondPayback

/** Ohne Preis: links die Ersparnis, rechts die Höchstpreise statt des Rückflusses. */
function limitsRow(c: ReportPvCopy, limits: NonNullable<ReportPvCopy['limits']>): Block {
  const parts = { title: c.partsTitle, table: c.parts }
  const columns = limitColumns(limits.table.columns.length)
  const after = (runs: BriefRun[] | null, width: number) => (runs ? runsH(runs, width) + 6 : 0)
  const hint: BriefRun[] = [{ text: limits.text, bold: false }]
  return {
    id: 'limits',
    uses: ['row'],
    h: (sp) =>
      Math.max(
        titledH(parts, sp.row) + after(c.perKwh, HALF_W),
        PB_TITLE_H +
          HEAD_GAP +
          tableH({ table: limits.table, columns, rowH: sp.row }) +
          after(hint, CHART_W),
      ),
    view: (sp) => (
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: HALF_W, marginRight: HALF_GAP }}>
          <PaybackTitle title={parts.title} />
          <View style={{ marginTop: HEAD_GAP }}>
            <ReportTable table={parts.table} columns={PAIR_COLUMNS} rowH={sp.row} />
          </View>
          {c.perKwh && (
            <View style={{ marginTop: 6 }}>
              <Runs runs={c.perKwh} />
            </View>
          )}
        </View>
        <View style={{ width: CHART_W }}>
          <PaybackTitle title={limits.title} />
          <View style={{ marginTop: HEAD_GAP }}>
            <ReportTable table={limits.table} columns={columns} rowH={sp.row} />
          </View>
          <View style={{ marginTop: 6 }}>
            <Runs runs={hint} />
          </View>
        </View>
      </View>
    ),
  }
}

// ── Ihre PV-Anlage ──────────────────────────────────────────────────────────────────────────────

export function pvBlocks(ctx: Context): Block[] {
  const { report, copy } = ctx
  const c = copy.pv!
  const months = report.pv!.months
  return [
    titleBlock(copy.titles.pv, c.plant.chapter.subtitle),
    tilesBlock(c.tiles),
    sectionBlock(c.yieldTitle),
    {
      id: 'yield-text',
      tight: 5,
      h: () => runsH(c.yield, W),
      view: () => <Runs runs={c.yield} />,
    },
    {
      id: 'yield',
      tight: 5,
      uses: ['yield'],
      h: (sp) => LEGEND_H + 5 + yieldH(sp.yield),
      view: (sp) => (
        <View>
          <Legend
            items={[
              { text: c.legend.own, color: PDF_COLORS.accent },
              { text: c.legend.grid, color: GRAY },
              { text: c.legend.unit, color: null },
            ]}
          />
          <View style={{ marginTop: 5 }}>
            <YieldChart months={months} labels={c.months} chartH={sp.yield} />
          </View>
        </View>
      ),
    },
    c.limits
      ? limitsRow(c, c.limits)
      : paybackRow({
          kind: 'pv',
          plant: c.plant,
          chart: paybackChartOf(ctx, 'pv'),
          tables: [{ title: c.partsTitle, table: c.parts }],
          after: c.perKwh && { h: runsH(c.perKwh, HALF_W), view: <Runs runs={c.perKwh} /> },
        }),
    noticeBlock(c.notice),
  ]
}

// ── Ihr Batteriespeicher ────────────────────────────────────────────────────────────────────────

export function storageBlocks(ctx: Context): Block[] {
  const { copy } = ctx
  const c = copy.storage!
  const { comparison } = c
  return [
    titleBlock(copy.titles.storage, c.plant.chapter.subtitle),
    tilesBlock(c.tiles),
    paybackRow({
      kind: 'storage',
      plant: c.plant,
      chart: paybackChartOf(ctx, 'storage'),
      tables: [
        { title: c.costsTitle, table: c.costs },
        { title: c.benefitsTitle, table: c.benefits },
      ],
      after: null,
    }),
    ...(comparison
      ? [
          {
            id: 'devices',
            uses: ['row'] as (keyof Spacing)[],
            h: (sp: Spacing) =>
              PB_TITLE_H +
              2 +
              smallNoteH(comparison.sentence) +
              tableH({ table: comparison.table, columns: DEVICE_COLUMNS, rowH: sp.row }),
            view: (sp: Spacing) => (
              <View>
                <PaybackTitle title={comparison.title} />
                <View style={{ marginTop: 2 }}>
                  <SmallNote note={comparison.sentence} />
                </View>
                <ReportTable table={comparison.table} columns={DEVICE_COLUMNS} rowH={sp.row} />
              </View>
            ),
          },
        ]
      : []),
    noticeBlock(c.notice),
  ]
}

// ── Ihr Stromtarif ──────────────────────────────────────────────────────────────────────────────

export function tariffBlocks({ report, copy }: Context): Block[] {
  const c = copy.tariff!
  const t = report.tariff!
  const { spot } = c
  return [
    titleBlock(copy.titles.tariff, c.subtitle),
    ...(c.note ? [noteBlock(c.note, 4)] : []),
    {
      id: 'bars',
      tight: 14,
      uses: ['tariffRow'],
      h: (sp) => tariffBarsH(c.bars, sp.tariffRow),
      view: (sp) => (
        <TariffBars bars={c.bars} values={t.bars.map((bar) => bar.shownEur)} rowH={sp.tariffRow} />
      ),
    },
    ...(c.whyTwice ? [paragraphBlock(c.whyTwice)] : []),
    ...(spot
      ? [
          sectionBlock(spot.title),
          {
            id: 'spot-text',
            tight: 5,
            h: () => runsH(spot.sentence, W),
            view: () => <Runs runs={spot.sentence} />,
          },
          {
            id: 'spot',
            tight: 5,
            uses: ['spot'] as (keyof Spacing)[],
            h: (sp: Spacing) => LEGEND_H + 5 + spotChartH(sp.spot),
            view: (sp: Spacing) => (
              <View>
                <Legend
                  items={[
                    { text: spot.legend.dearer, color: GRAY },
                    { text: spot.legend.cheaper, color: PDF_COLORS.accent },
                    { text: spot.legend.unit, color: null },
                  ]}
                />
                <View style={{ marginTop: 5 }}>
                  <SpotChart
                    eur={t.spot!.months.map((m) => m.eur)}
                    months={spot.months}
                    chartH={sp.spot}
                  />
                </View>
              </View>
            ),
          },
        ]
      : []),
    ...(c.spotAndPv ? [paragraphBlock(c.spotAndPv)] : []),
    ...(c.advice ? [noticeBlock(c.advice)] : []),
  ]
}
