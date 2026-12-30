import { Text, View } from '@react-pdf/renderer'

import type { BriefRun } from './customer-brief-copy'
import { Ring, Swatch } from './customer-brief-charts'
import {
  BRIEF_CONTENT_WIDTH,
  fitSize,
  GRID,
  linesOf,
  MIN_PT,
  muted,
  PART_COLOR,
  ROW_TINT,
  runsText,
  SMALL_PT,
  text,
} from './customer-brief-style'
import type { CustomerReportCopy, ReportTableCopy, ReportTile } from './customer-report-copy'
import type { ReportToday } from './customer-report'
import { PDF_COLORS } from './theme'

/** Die Bausteine, die nur der Bericht hat; neben jeder Komponente steht ihre Höhenschätzung. */

const W = BRIEF_CONTENT_WIDTH
/** `textWidthAt` schätzt gut 5 % zu breit. */
export const WIDTH_FACTOR = 0.95

// ── Tabelle ─────────────────────────────────────────────────────────────────────────────────────

const CELL_PT = 10.4
const HEAD_PT = 9.4
const CELL_LINE = 1.25
const CELL_PAD = 5
const SWATCH_W = 14.2

/** `wrap`: der Text der Spalte darf umbrechen; sonst passt sich die Schrift der Breite an. */
export type TableColumn = { width: number; align: 'left' | 'right'; wrap?: boolean }

type TableProps = { table: ReportTableCopy; columns: TableColumn[]; rowH: number }

const inner = (column: TableColumn) => column.width - 2 * CELL_PAD

function cellSizeOf({ table, columns }: Omit<TableProps, 'rowH'>): number {
  return Math.min(
    ...columns.flatMap((column, i) =>
      column.wrap
        ? []
        : table.rows.map((row) =>
            fitSize(
              [row.cells[i]!.text || ' '],
              (inner(column) - (row.cells[i]!.part ? SWATCH_W : 0)) / WIDTH_FACTOR,
              CELL_PT,
              row.emphasis || row.cells[i]!.bold === true,
            ),
          ),
    ),
  )
}

const tableRowH = (row: ReportTableCopy['rows'][number], columns: TableColumn[], rowH: number) => {
  const lines = Math.max(
    ...columns.map((column, i) =>
      column.wrap
        ? linesOf(row.cells[i]!.text, CELL_PT * WIDTH_FACTOR, inner(column), row.emphasis)
        : 1,
    ),
  )
  return rowH + (lines - 1) * CELL_PT * CELL_LINE
}

/** Ohne Spaltentitel entfällt die Kopfzeile; lange Titel stehen in mehreren Zeilen. */
function headH({ table, columns, rowH }: TableProps): number {
  if (table.columns.length === 0) return 0
  const lines = Math.max(
    ...columns.map((column, i) =>
      linesOf(table.columns[i]!, HEAD_PT * WIDTH_FACTOR, inner(column), true),
    ),
  )
  // Text, Abstand, Linie und 1 pt Luft; knapper liesse react-pdf die Kopfzeile weg.
  return Math.max(rowH, HEAD_PT * 1.2 + 7.8) + (lines - 1) * HEAD_PT * 1.2
}

export const tableH = ({ table, columns, rowH }: TableProps): number =>
  headH({ table, columns, rowH }) +
  table.rows.reduce((sum, row) => sum + tableRowH(row, columns, rowH), 0)

/** Alle Tabellen des Berichts: Kopfzeile, Zeilen mit Umbruch, hervorgehobene Zeilen, Farbpunkte. */
export function ReportTable({ table, columns, rowH }: TableProps) {
  const size = cellSizeOf({ table, columns })
  const padTop = (rowH - CELL_PT * CELL_LINE) / 2
  return (
    <View>
      {table.columns.length > 0 && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            height: headH({ table, columns, rowH }),
            paddingBottom: 6,
            borderBottomWidth: 0.8,
            borderBottomColor: GRID,
          }}
        >
          {columns.map((column, i) => (
            <Text
              key={i}
              style={{
                width: column.width,
                paddingHorizontal: CELL_PAD,
                fontSize: HEAD_PT,
                lineHeight: 1.2,
                fontWeight: 600,
                textAlign: column.align,
                color: muted,
              }}
            >
              {table.columns[i]}
            </Text>
          ))}
        </View>
      )}
      {table.rows.map((row, r) => (
        <View
          key={r}
          style={{
            flexDirection: 'row',
            height: tableRowH(row, columns, rowH),
            paddingTop: padTop,
            borderBottomWidth: row.emphasis ? 0 : 0.8,
            borderBottomColor: PDF_COLORS.border,
            backgroundColor: row.emphasis ? ROW_TINT : undefined,
          }}
        >
          {columns.map((column, i) => {
            const cell = row.cells[i]!
            const bold = row.emphasis || cell.bold === true
            return (
              <View
                key={i}
                style={{
                  width: column.width,
                  paddingHorizontal: CELL_PAD,
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  justifyContent: column.align === 'right' ? 'flex-end' : 'flex-start',
                }}
              >
                {cell.part && (
                  <View style={{ marginTop: 2.2 }}>
                    <Swatch color={PART_COLOR[cell.part]} />
                  </View>
                )}
                <Text
                  style={{
                    flexShrink: 1,
                    fontSize: column.wrap ? CELL_PT : size,
                    lineHeight: CELL_LINE,
                    fontWeight: bold ? 700 : 400,
                    textAlign: column.align,
                    color: bold ? PDF_COLORS.ink : PDF_COLORS.text,
                  }}
                >
                  {cell.text}
                </Text>
              </View>
            )
          })}
        </View>
      ))}
    </View>
  )
}

// ── Satz mit fetten Beträgen ────────────────────────────────────────────────────────────────────

const LEAD_PT = 12

export const leadH = (runs: BriefRun[], width = W): number =>
  linesOf(runsText(runs), LEAD_PT, width) * LEAD_PT * 1.5

export function Lead({ runs, width = W }: { runs: BriefRun[]; width?: number }) {
  return (
    <Text style={{ width, fontSize: LEAD_PT, lineHeight: 1.5, color: PDF_COLORS.text }}>
      {runs.map((run, i) => (
        <Text key={i} style={{ fontWeight: run.bold ? 700 : 400 }}>
          {run.text}
        </Text>
      ))}
    </Text>
  )
}

export const smallNoteH = (note: string): number =>
  linesOf(note, SMALL_PT * WIDTH_FACTOR, W) * SMALL_PT * 1.4

export function SmallNote({ note }: { note: string }) {
  return <Text style={text(SMALL_PT, { color: muted })}>{note}</Text>
}

// ── Ring mit Satz ───────────────────────────────────────────────────────────────────────────────

const RING_GAP = 20
type TodayCopy = NonNullable<CustomerReportCopy['today']>

export const ringRowH = (copy: TodayCopy, size: number): number =>
  Math.max(size, copy.sentence ? leadH(copy.sentence, W - size - RING_GAP) : 0)

/** Ohne Satz (hochgerechnete Monate) steht der Ring allein in der Mitte. */
export function RingRow({
  copy,
  parts,
  size,
}: {
  copy: TodayCopy
  parts: ReportToday['parts']
  size: number
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: copy.sentence ? 'flex-start' : 'center',
      }}
    >
      <Ring
        size={size}
        parts={parts.map((p) => ({ key: p.key, value: p.eur, color: PART_COLOR[p.key] }))}
        center={[
          { text: copy.total, bold: true },
          { text: copy.period, bold: false },
        ]}
      />
      {copy.sentence && (
        <View style={{ marginLeft: RING_GAP }}>
          <Lead runs={copy.sentence} width={W - size - RING_GAP} />
        </View>
      )}
    </View>
  )
}

/** Teil, Erklärung, Betrag, Anteil, „Das senkt". */
const TODAY_COLUMNS: TableColumn[] = [
  { width: 104, align: 'left' },
  { width: 178, align: 'left', wrap: true },
  { width: 82, align: 'right' },
  { width: 56, align: 'right' },
  { width: 91, align: 'left', wrap: true },
]
/** Ohne die letzte Spalte gehört ihr Platz der Erklärung. */
export const todayColumns = (count: number): TableColumn[] =>
  count === TODAY_COLUMNS.length
    ? TODAY_COLUMNS
    : TODAY_COLUMNS.slice(0, count).map((column, i) =>
        i === 1 ? { ...column, width: column.width + TODAY_COLUMNS.at(-1)!.width } : column,
      )

/** Halbe Seitenbreite: Tabelle links, Diagramm rechts. */
export const HALF_W = 246
export const PAIR_COLUMNS: TableColumn[] = [
  { width: 156, align: 'left', wrap: true },
  { width: HALF_W - 156, align: 'right' },
]
/** „Bezahlt nach", Höchstpreis und, bei bekannter Größe, je kWp; rechte Seitenhälfte. */
export const limitColumns = (count: number): TableColumn[] => {
  const width = W - HALF_W - 24
  return count === 3
    ? [
        { width: 82, align: 'left' },
        { width: 94, align: 'right' },
        { width: width - 176, align: 'right' },
      ]
    : [
        { width: width / 2, align: 'left' },
        { width: width / 2, align: 'right' },
      ]
}
/** Gerät, Größe, Kosten, Ersparnis, Rückzahlzeit, was bleibt. */
export const DEVICE_COLUMNS: TableColumn[] = [
  { width: 186, align: 'left', wrap: true },
  { width: 62, align: 'right' },
  { width: 66, align: 'right' },
  { width: 76, align: 'right' },
  { width: 56, align: 'right' },
  { width: 65, align: 'right' },
]

/** Bezeichnung und je Anlage eine Spalte, bei zwei Anlagen dazu „Zusammen". */
export const keyFigureColumns = (columns: number): TableColumn[] => {
  const width = columns === 2 ? 180 : 123
  return [
    { width: W - (columns - 1) * width, align: 'left' },
    ...Array.from({ length: columns - 1 }, (): TableColumn => ({ width, align: 'right' })),
  ]
}

// ── Kacheln ─────────────────────────────────────────────────────────────────────────────────────

const TILE_GAP = 10
const TILE_PAD = 11
const TILE_LABEL_PT = 9.75
const TILE_VALUE_PT = 19.5
const TILE_SUB_PT = 9.4

/** Zeilenabstand einer umbrechenden Unterzeile. */
const SUB_LINE = 1.2
const tileRoom = (tiles: ReportTile[]) =>
  (W - (tiles.length - 1) * TILE_GAP) / tiles.length - 2 * TILE_PAD
/** Lange Gerätenamen umbrechen, statt unter 9 pt zu schrumpfen. */
const subLines = (tile: ReportTile, room: number) => linesOf(tile.sub, MIN_PT * WIDTH_FACTOR, room)

/** Innenabstand, Rahmen und 1 pt Luft; ohne sie liesse react-pdf beim Runden eine Zeile weg. */
export const tilesH = (tiles: ReportTile[]): number =>
  2 * 8 +
  2.6 +
  (TILE_LABEL_PT + TILE_VALUE_PT + TILE_SUB_PT) * 1.3 +
  (Math.max(...tiles.map((tile) => subLines(tile, tileRoom(tiles)))) - 1) * MIN_PT * SUB_LINE

export function Tiles({ tiles }: { tiles: ReportTile[] }) {
  const room = tileRoom(tiles)
  const width = room + 2 * TILE_PAD
  const height = tilesH(tiles)
  return (
    <View style={{ flexDirection: 'row', height }}>
      {tiles.map((tile, i) => (
        <View
          key={tile.label}
          style={{
            width,
            height,
            marginLeft: i === 0 ? 0 : TILE_GAP,
            paddingVertical: 8,
            paddingHorizontal: TILE_PAD,
            borderWidth: 0.8,
            borderColor: tile.accent ? '#9fd6cf' : GRID,
            borderRadius: 8,
            backgroundColor: tile.accent ? ROW_TINT : undefined,
          }}
        >
          <Text
            style={{
              fontSize: fitSize([tile.label], room / WIDTH_FACTOR, TILE_LABEL_PT),
              lineHeight: 1.3,
              color: muted,
            }}
          >
            {tile.label}
          </Text>
          <Text
            style={{
              fontSize: TILE_VALUE_PT,
              lineHeight: 1.3,
              fontWeight: 700,
              color: tile.accent ? PDF_COLORS.accent : PDF_COLORS.ink,
            }}
          >
            {tile.value}
          </Text>
          <Text
            style={{
              fontSize: fitSize([tile.sub], room / WIDTH_FACTOR, TILE_SUB_PT),
              lineHeight: subLines(tile, room) > 1 ? SUB_LINE : 1.3,
              color: muted,
            }}
          >
            {tile.sub}
          </Text>
        </View>
      ))}
    </View>
  )
}
