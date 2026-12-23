import { Text, View } from '@react-pdf/renderer'

import type { BriefRingPart } from './customer-brief'
import type {
  BriefChapter,
  BriefDualHalf,
  BriefResultCopy,
  BriefStepRow,
  BriefStepsCopy,
  CustomerBriefCopy,
} from './customer-brief-copy'
import { Ring, RING_SIZE, RingLegend } from './customer-brief-charts'
import {
  BRIEF_CONTENT_WIDTH,
  linesOf,
  muted,
  numberWidthEm,
  runsText,
  text,
} from './customer-brief-style'
import { textWidthAt } from './executive-summary-charts'
import { PDF_COLORS } from './theme'

/**
 * Die Bausteine der Gesamtrechnung und der Kapitel (Kurzfassung): Seitentitel, Kapitelkopf, geteilter
 * Kasten für Solaranlage und Speicher, „Unser Rat", Ring mit Strompreis-Tabelle, Schritt-Tabelle und
 * Endergebnis. Jede Komponente hat eine Höhenschätzung für die Seitenaufteilung daneben.
 */

const W = BRIEF_CONTENT_WIDTH
/** Abstand von der Unterkante zur Grundlinie bei Zeilenhöhe 1 (Inter: Unterlänge ≈ 0,24 em). */
const descent = (size: number) => size * 0.24
const COMMA = 0.14

// ── Seitentitel und Kapitelkopf ─────────────────────────────────────────────────────────────────

const PAGE_TITLE_PT = 21
export const pageTitleH = PAGE_TITLE_PT * 1.25

export function PageTitle({ title }: { title: string }) {
  return (
    <Text
      style={{ fontSize: PAGE_TITLE_PT, lineHeight: 1.25, fontWeight: 700, color: PDF_COLORS.ink }}
    >
      {title}
    </Text>
  )
}

const CIRCLE = 24
const CHAPTER_PT = 19
const CHAPTER_SUB_PT = 11.5
const CHAPTER_TEXT_W = W - CIRCLE - 12

export const chapterH = (c: BriefChapter) =>
  Math.max(
    CIRCLE,
    CHAPTER_PT * 1.2 +
      (c.subtitle ? linesOf(c.subtitle, CHAPTER_SUB_PT, CHAPTER_TEXT_W) * CHAPTER_SUB_PT * 1.3 : 0),
  )

export function ChapterHead({ chapter }: { chapter: BriefChapter }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View
        style={{
          width: CIRCLE,
          height: CIRCLE,
          borderRadius: CIRCLE / 2,
          backgroundColor: PDF_COLORS.accent,
          alignItems: 'center',
          justifyContent: 'center',
          marginRight: 12,
        }}
      >
        <Text style={{ fontSize: 13, lineHeight: 1, fontWeight: 700, color: PDF_COLORS.onNavy }}>
          {String(chapter.number)}
        </Text>
      </View>
      <View style={{ width: CHAPTER_TEXT_W }}>
        <Text
          style={{ fontSize: CHAPTER_PT, lineHeight: 1.2, fontWeight: 700, color: PDF_COLORS.ink }}
        >
          {chapter.title}
        </Text>
        {chapter.subtitle && (
          <Text style={{ fontSize: CHAPTER_SUB_PT, lineHeight: 1.3, color: muted }}>
            {chapter.subtitle}
          </Text>
        )}
      </View>
    </View>
  )
}

// ── Geteilter Kasten: Solaranlage und Speicher ──────────────────────────────────────────────────

const DUAL_PAD_V = 18
const DUAL_PAD_H = 22
const DUAL_GAP = 16
const DUAL_HALF = (W - 2 * DUAL_PAD_H - 2 * DUAL_GAP - 1) / 2
const DUAL_TITLE_PT = 15
const DUAL_LABEL_PT = 11.5
const DUAL_NUMBER_MAX = 60
const DUAL_UNIT_PT = 22
const DUAL_TOGETHER_PT = 11.5

type Dual = NonNullable<CustomerBriefCopy['hero']['dual']>

/** Beide Zahlen in derselben Grösse: höchstens 60 pt, jede samt Einheit einzeilig in ihrer Hälfte. */
export function dualNumberSize(dual: Dual): number {
  const fit = (half: BriefDualHalf) =>
    (DUAL_HALF - textWidthAt(half.unit, DUAL_UNIT_PT, true) - 10) / numberWidthEm(half.number)
  return Math.min(DUAL_NUMBER_MAX, Math.floor(Math.min(fit(dual.left), fit(dual.right)) * 10) / 10)
}

const TOGETHER_W = W - 2 * DUAL_PAD_H

export function dualHeroH(dual: Dual): number {
  return (
    2 * DUAL_PAD_V +
    DUAL_TITLE_PT * 1.25 +
    DUAL_LABEL_PT * 1.3 +
    4 +
    dualNumberSize(dual) * (1 + COMMA) +
    10 +
    1 +
    10 +
    linesOf(runsText(dual.together), DUAL_TOGETHER_PT, TOGETHER_W) * DUAL_TOGETHER_PT * 1.35
  )
}

function DualHalf({ half, size }: { half: BriefDualHalf; size: number }) {
  return (
    <View style={{ width: DUAL_HALF }}>
      <Text
        style={{
          fontSize: DUAL_TITLE_PT,
          lineHeight: 1.25,
          fontWeight: 700,
          color: PDF_COLORS.onNavy,
        }}
      >
        {half.title}
      </Text>
      <Text style={{ fontSize: DUAL_LABEL_PT, lineHeight: 1.3, color: PDF_COLORS.onNavy }}>
        {half.label}
      </Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          marginTop: 4,
          marginBottom: size * COMMA,
        }}
      >
        <Text
          style={{
            fontSize: size,
            lineHeight: 1,
            fontWeight: 700,
            color: PDF_COLORS.onNavy,
            width: numberWidthEm(half.number) * size + 2,
            flexShrink: 0,
          }}
        >
          {half.number}
        </Text>
        <Text
          style={{
            fontSize: DUAL_UNIT_PT,
            lineHeight: 1,
            fontWeight: 700,
            color: PDF_COLORS.onNavy,
            marginLeft: 8,
            marginBottom: descent(size) - descent(DUAL_UNIT_PT),
          }}
        >
          {half.unit}
        </Text>
      </View>
    </View>
  )
}

export function DualHero({ dual }: { dual: Dual }) {
  const size = dualNumberSize(dual)
  return (
    <View
      style={{
        backgroundColor: PDF_COLORS.navy,
        borderRadius: 14,
        paddingVertical: DUAL_PAD_V,
        paddingHorizontal: DUAL_PAD_H,
      }}
    >
      <View style={{ flexDirection: 'row' }}>
        <DualHalf half={dual.left} size={size} />
        <View
          style={{ width: 1, marginHorizontal: DUAL_GAP, backgroundColor: PDF_COLORS.navyRule }}
        />
        <DualHalf half={dual.right} size={size} />
      </View>
      <View
        style={{ height: 1, backgroundColor: PDF_COLORS.navyRule, marginTop: 10, marginBottom: 10 }}
      />
      <Text style={{ fontSize: DUAL_TOGETHER_PT, lineHeight: 1.35, color: PDF_COLORS.onNavy }}>
        {dual.together.map((run, i) => (
          <Text key={i} style={run.bold ? { fontWeight: 700 } : {}}>
            {run.text}
          </Text>
        ))}
      </Text>
    </View>
  )
}

// ── „Unser Rat" ─────────────────────────────────────────────────────────────────────────────────

const ADVICE_BG = '#f1f5f9'
const ADVICE_PAD = 16
const ADVICE_PT = 12

export const adviceH = (advice: NonNullable<CustomerBriefCopy['advice']>) =>
  2 * ADVICE_PAD +
  15 * 1.25 +
  4 +
  linesOf(advice.text, ADVICE_PT, W - 2 * ADVICE_PAD) * ADVICE_PT * 1.4

export function AdviceBox({ advice }: { advice: NonNullable<CustomerBriefCopy['advice']> }) {
  return (
    <View style={{ backgroundColor: ADVICE_BG, borderRadius: 10, padding: ADVICE_PAD }}>
      <Text
        style={{
          fontSize: 15,
          lineHeight: 1.25,
          fontWeight: 700,
          color: PDF_COLORS.ink,
          marginBottom: 4,
        }}
      >
        {advice.title}
      </Text>
      <Text style={text(ADVICE_PT, { lineHeight: 1.4 })}>{advice.text}</Text>
    </View>
  )
}

// ── Ring und „Bezahlt nach, je nach Strompreis" ─────────────────────────────────────────────────

const LEGEND_W = 100
const PRICE_TITLE_PT = 13
const PRICE_HEAD_PT = 9.5
const PRICE_PT = 11
const PRICE_ROW = 20
const PRICE_LABEL_W = 74

const priceWidth = (withRing: boolean) => (withRing ? W - RING_SIZE - 12 - LEGEND_W - 14 : W)
const priceValueW = (width: number, columns: number) =>
  titleInHead(width) ? PRICE_FULL_VALUE_W : (width - PRICE_LABEL_W) / columns
/** Über die volle Breite: feste Spalten rechts, wie die Schritt-Tabelle. */
const PRICE_FULL_VALUE_W = 100

/** Zeilenhöhe der Strompreis-Tabelle: zweizeilig, sobald ein Wert nicht in seine Spalte passt. */
function priceRowH(table: NonNullable<CustomerBriefCopy['priceTable']>, width: number): number {
  const valueW = priceValueW(width, table.columns.length) - 4
  const lines = Math.max(
    1,
    ...table.rows.flatMap((row) => row.values.map((v) => linesOf(v, PRICE_PT, valueW))),
  )
  return Math.max(PRICE_ROW, lines * PRICE_PT * 1.25 + 8)
}

/** Über die volle Breite steht der Titel in der Kopfzeile, links neben den Preisfällen. */
const titleInHead = (width: number) => width === W

function priceTableH(table: NonNullable<CustomerBriefCopy['priceTable']>, width: number): number {
  const head = titleInHead(width)
    ? PRICE_TITLE_PT * 1.3 + 2
    : PRICE_TITLE_PT * 1.3 + 6 + PRICE_HEAD_PT * 1.3 + 4
  return head + table.rows.length * priceRowH(table, width)
}

export function overviewH(copy: CustomerBriefCopy, withRing: boolean): number {
  const table = copy.priceTable
  const ring = withRing ? RING_SIZE : 0
  return Math.max(ring, table ? priceTableH(table, priceWidth(withRing)) : 0)
}

function PriceTable({
  table,
  width,
}: {
  table: NonNullable<CustomerBriefCopy['priceTable']>
  width: number
}) {
  const inHead = titleInHead(width)
  const labelW = inHead ? width - 3 * PRICE_FULL_VALUE_W : PRICE_LABEL_W
  const valueW = inHead ? PRICE_FULL_VALUE_W : priceValueW(width, table.columns.length)
  const rowH = priceRowH(table, width)
  const title = (
    <Text
      style={{
        fontSize: PRICE_TITLE_PT,
        lineHeight: 1.3,
        fontWeight: 700,
        color: PDF_COLORS.ink,
        ...(inHead ? { width: labelW } : { marginBottom: 6 }),
      }}
    >
      {table.title}
    </Text>
  )
  return (
    <View style={{ width }}>
      {!inHead && title}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginBottom: inHead ? 2 : 4 }}>
        {inHead ? title : <View style={{ width: labelW }} />}
        {table.columns.map((column) => (
          <Text
            key={column}
            style={{
              width: valueW,
              fontSize: PRICE_HEAD_PT,
              lineHeight: 1.3,
              fontWeight: 600,
              color: muted,
              textAlign: 'right',
            }}
          >
            {column}
          </Text>
        ))}
      </View>
      {table.rows.map((row) => (
        <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', height: rowH }}>
          <Text
            style={{
              width: labelW,
              fontSize: PRICE_PT,
              lineHeight: 1.25,
              fontWeight: 600,
              color: PDF_COLORS.ink,
            }}
          >
            {row.label}
          </Text>
          {row.values.map((value, i) => (
            <Text
              key={i}
              style={{
                width: valueW,
                paddingLeft: 4,
                fontSize: PRICE_PT,
                lineHeight: 1.25,
                color: PDF_COLORS.text,
                textAlign: 'right',
              }}
            >
              {value}
            </Text>
          ))}
        </View>
      ))}
    </View>
  )
}

/** Ring mit Legende links, die Strompreis-Tabelle rechts — ohne Tabelle der Ring über die volle Breite. */
export function Overview({
  copy,
  parts,
  withRing,
}: {
  copy: CustomerBriefCopy
  parts: BriefRingPart[]
  withRing: boolean
}) {
  const ring = withRing ? copy.ring : null
  const table = copy.priceTable
  if (!ring) return table ? <PriceTable table={table} width={W} /> : null
  if (!table) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ring ring={ring} parts={parts} />
        <View style={{ marginLeft: 24 }}>
          <RingLegend
            ring={ring}
            width={Math.min(W - RING_SIZE - 24, ring.legend.length * 150)}
            columns
          />
        </View>
      </View>
    )
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
      <Ring ring={ring} parts={parts} />
      <View style={{ marginLeft: 12, width: LEGEND_W, marginTop: 14 }}>
        <RingLegend ring={ring} width={LEGEND_W} />
      </View>
      <View style={{ marginLeft: 14 }}>
        <PriceTable table={table} width={priceWidth(true)} />
      </View>
    </View>
  )
}

// ── Schritt-Tabelle ─────────────────────────────────────────────────────────────────────────────

const ROW_PT = 11
const STRONG_PT = 12
const HEAD_PT = 10
const SECTION_PT = 11.5
const PER_YEAR_PT = 9
const PAD_X = 8
const HEAD_H = 18
const SECTION_H = 21
const AFTER_PT = 10.5

const valueColW = (columns: number) => (columns === 1 ? 140 : 100)
const labelColW = (columns: number) => W - columns * valueColW(columns)
const PER_YEAR = ', pro Jahr'

/** Passt „…, pro Jahr" in die Spalte? Sonst steht „pro Jahr" klein in der Zeile darunter. */
function perYearBelow(row: BriefStepRow, columns: number): boolean {
  if (!row.perYear) return false
  const size = row.emphasis ? STRONG_PT : ROW_PT
  return textWidthAt(`${row.label}${PER_YEAR}`, size, row.emphasis) > labelColW(columns) - 2 * PAD_X
}

const rowHeight = (row: BriefStepRow, columns: number, rowH: number) =>
  rowH + (perYearBelow(row, columns) ? PER_YEAR_PT * 1.2 : 0)

const noteH = (note: string) => linesOf(note, 10, W - 2 * PAD_X) * 10 * 1.35 + 8

export function stepsH(steps: BriefStepsCopy, rowH: number): number {
  const columns = steps.columns.length
  const body = steps.sections.reduce(
    (sum, section) =>
      sum +
      SECTION_H +
      section.rows.reduce((h, row) => h + rowHeight(row, columns, rowH), 0) +
      (section.note ? noteH(section.note) : 0),
    0,
  )
  const after = steps.after ? 6 + linesOf(steps.after, AFTER_PT, W) * AFTER_PT * 1.35 : 0
  return (columns > 1 ? HEAD_H : 0) + body + after
}

function StepRow({ row, columns, rowH }: { row: BriefStepRow; columns: number; rowH: number }) {
  const size = row.emphasis ? STRONG_PT : ROW_PT
  const below = perYearBelow(row, columns)
  const valueStyle = {
    width: valueColW(columns),
    paddingRight: PAD_X,
    fontSize: size,
    lineHeight: 1.2,
    fontWeight: row.emphasis ? 700 : 400,
    color: row.emphasis ? PDF_COLORS.ink : PDF_COLORS.text,
    textAlign: 'right' as const,
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: rowHeight(row, columns, rowH),
        borderBottomWidth: 1,
        borderBottomColor: PDF_COLORS.border,
        backgroundColor: row.emphasis ? PDF_COLORS.accentSubtle : undefined,
      }}
    >
      <View style={{ width: labelColW(columns), paddingLeft: PAD_X }}>
        <Text
          style={{
            fontSize: size,
            lineHeight: 1.2,
            fontWeight: row.emphasis ? 700 : 400,
            color: PDF_COLORS.ink,
          }}
        >
          {row.perYear && !below ? `${row.label}${PER_YEAR}` : row.label}
        </Text>
        {below && (
          <Text style={{ fontSize: PER_YEAR_PT, lineHeight: 1.2, color: muted }}>pro Jahr</Text>
        )}
      </View>
      {row.values.map((value, i) => (
        <Text key={i} style={valueStyle}>
          {value}
        </Text>
      ))}
    </View>
  )
}

export function StepsTable({ steps, rowH }: { steps: BriefStepsCopy; rowH: number }) {
  const columns = steps.columns.length
  return (
    <View>
      {/* Eine Spalte braucht keinen Kopf: Kapitel und Endergebnis nennen die Anlage. */}
      {columns > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: HEAD_H }}>
          <View style={{ width: labelColW(columns) }} />
          {steps.columns.map((column, i) => {
            const total = columns > 1 && i === columns - 1
            return (
              <Text
                key={column}
                style={{
                  width: valueColW(columns),
                  paddingRight: PAD_X,
                  paddingBottom: 4,
                  fontSize: HEAD_PT,
                  lineHeight: 1.2,
                  fontWeight: total ? 700 : 600,
                  color: total ? PDF_COLORS.ink : muted,
                  textAlign: 'right',
                }}
              >
                {column}
              </Text>
            )
          })}
        </View>
      )}
      {steps.sections.map((section) => (
        <View key={section.title}>
          <View
            style={{
              height: SECTION_H,
              justifyContent: 'flex-end',
              paddingLeft: PAD_X,
              paddingBottom: 4,
              borderBottomWidth: 1,
              borderBottomColor: PDF_COLORS.border,
            }}
          >
            <Text
              style={{
                fontSize: SECTION_PT,
                lineHeight: 1.2,
                fontWeight: 700,
                color: PDF_COLORS.accent,
              }}
            >
              {section.title}
            </Text>
          </View>
          {section.rows.map((row) => (
            <StepRow key={row.label} row={row} columns={columns} rowH={rowH} />
          ))}
          {section.note && (
            <Text
              style={{
                fontSize: 10,
                lineHeight: 1.35,
                color: muted,
                paddingHorizontal: PAD_X,
                paddingTop: 4,
                paddingBottom: 4,
              }}
            >
              {section.note}
            </Text>
          )}
        </View>
      ))}
      {steps.after && (
        <Text style={text(AFTER_PT, { marginTop: 6, color: muted })}>{steps.after}</Text>
      )}
    </View>
  )
}

// ── Endergebnis ─────────────────────────────────────────────────────────────────────────────────

const RESULT_PAD_V = 14
const RESULT_PAD_H = 16
const RESULT_GAP = 12
const RESULT_HALF = (W - 2 * RESULT_PAD_H - 2 * RESULT_GAP - 1) / 2
const RESULT_TITLE_PT = 15
const RESULT_LABEL_PT = 10
const RESULT_NUMBER_MAX = 36
const RESULT_UNIT_PT = 17
const RESULT_TEXT_PT = 24
const RESULT_SUB_PT = 10.5

/** Beide Zahlen in derselben Grösse, je einzeilig in ihrer Hälfte. */
export function resultNumberSize(result: BriefResultCopy): number {
  const left = result.left.number
    ? (RESULT_HALF -
        (result.left.unit ? textWidthAt(result.left.unit, RESULT_UNIT_PT, true) + 8 : 0)) /
      numberWidthEm(result.left.number)
    : Infinity
  const right = RESULT_HALF / numberWidthEm(result.right.amount)
  return Math.min(RESULT_NUMBER_MAX, Math.floor(Math.min(left, right) * 10) / 10)
}

const resultLabelLines = (result: BriefResultCopy) =>
  Math.max(
    linesOf(result.left.label, RESULT_LABEL_PT, RESULT_HALF),
    linesOf(result.right.label, RESULT_LABEL_PT, RESULT_HALF),
  )

export function resultH(result: BriefResultCopy): number {
  return (
    2 * RESULT_PAD_V +
    RESULT_TITLE_PT * 1.25 +
    6 +
    resultLabelLines(result) * RESULT_LABEL_PT * 1.3 +
    2 +
    resultNumberSize(result) * (1 + COMMA) +
    8 +
    linesOf(result.sub, RESULT_SUB_PT, W - 2 * RESULT_PAD_H) * RESULT_SUB_PT * 1.35
  )
}

export function ResultBox({ result }: { result: BriefResultCopy }) {
  const size = resultNumberSize(result)
  const labelStyle = {
    fontSize: RESULT_LABEL_PT,
    lineHeight: 1.3,
    color: PDF_COLORS.onNavy,
    minHeight: resultLabelLines(result) * RESULT_LABEL_PT * 1.3,
  }
  const big = { fontSize: size, lineHeight: 1, fontWeight: 700, color: PDF_COLORS.onNavy }
  const l = result.left
  return (
    <View
      style={{
        backgroundColor: PDF_COLORS.navy,
        borderRadius: 14,
        paddingVertical: RESULT_PAD_V,
        paddingHorizontal: RESULT_PAD_H,
      }}
    >
      <Text
        style={{
          fontSize: RESULT_TITLE_PT,
          lineHeight: 1.25,
          fontWeight: 700,
          color: PDF_COLORS.onNavy,
          marginBottom: 6,
        }}
      >
        {result.title}
      </Text>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: RESULT_HALF }}>
          <Text style={labelStyle}>{l.label}</Text>
          {l.number ? (
            // Eine Zeile mit verschachteltem Text: Zahl und Einheit teilen sich die Grundlinie.
            <Text style={{ ...big, marginTop: 2, marginBottom: size * COMMA }}>
              {l.number}
              {l.unit && <Text style={{ fontSize: RESULT_UNIT_PT }}>{`\u00a0${l.unit}`}</Text>}
            </Text>
          ) : (
            <Text
              style={{
                ...big,
                fontSize: Math.min(RESULT_TEXT_PT, size),
                marginTop: 2 + size - Math.min(RESULT_TEXT_PT, size),
                marginBottom: size * COMMA,
              }}
            >
              {l.text}
            </Text>
          )}
        </View>
        <View
          style={{ width: 1, marginHorizontal: RESULT_GAP, backgroundColor: PDF_COLORS.navyRule }}
        />
        <View style={{ width: RESULT_HALF }}>
          <Text style={labelStyle}>{result.right.label}</Text>
          <Text style={{ ...big, marginTop: 2, marginBottom: size * COMMA }}>
            {result.right.amount}
          </Text>
        </View>
      </View>
      <Text
        style={{
          fontSize: RESULT_SUB_PT,
          lineHeight: 1.35,
          color: PDF_COLORS.onNavy,
          marginTop: 8,
        }}
      >
        {result.sub}
      </Text>
    </View>
  )
}
