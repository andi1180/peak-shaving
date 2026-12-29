import { Image, Text, View } from '@react-pdf/renderer'

import { REPORT_CONTACT } from '@/lib/company'

import type {
  BriefChapter,
  BriefHeroCopy,
  BriefHeroHalf,
  BriefPlantCopy,
  BriefResultCopy,
  BriefStepRow,
  BriefStepsCopy,
  CustomerBriefCopy,
} from './customer-brief-copy'
import type { BriefPaybackChart, BriefRing, CustomerBrief } from './customer-brief'
import {
  PaybackBlock,
  paybackH,
  PaybackTitle,
  PB_TITLE_H,
  Ring,
  Swatch,
} from './customer-brief-charts'
import {
  BOX_TINT,
  BRIEF_CONTENT_WIDTH,
  fitSize,
  GRID,
  linesOf,
  MIN_PT,
  muted,
  numberWidthEm,
  PART_COLOR,
  PLANT_COLOR,
  ROW_TINT,
  runsText,
  SECTION_H,
  sectionTitle,
  SMALL_PT,
  text,
  TEXT_PT,
} from './customer-brief-style'
import { textWidthAt } from './executive-summary-charts'
import { PDF_COLORS } from './theme'

/**
 * Die Textblöcke der Kurzfassung: Seitentitel, blauer Kasten, „Ihre Stromkosten heute" mit „Unser
 * Vorschlag", Kapitel je Anlage, Rechnung, Endergebnis, Hinweiskasten und Kontakt. Neben jeder
 * Komponente steht ihre Höhenschätzung für die Seitenaufteilung.
 */

const W = BRIEF_CONTENT_WIDTH
/** Abstand von der Unterkante zur Grundlinie bei Zeilenhöhe 1 (Inter: Unterlänge ≈ 0,24 em). */
const descent = (size: number) => size * 0.24
/** Platz unter einer grossen Zahl für das Komma, das unter die Zeile reicht. */
const COMMA = 0.12

// ── Seitentitel und Kapitelkopf ─────────────────────────────────────────────────────────────────

const PAGE_TITLE_PT = 20.25
export const pageTitleH = PAGE_TITLE_PT * 1.25

export function PageTitle({ title }: { title: string }) {
  return (
    <Text
      style={{ fontSize: PAGE_TITLE_PT, lineHeight: 1.25, fontWeight: 700, color: PDF_COLORS.text }}
    >
      {title}
    </Text>
  )
}

const CIRCLE = 25.5
const CHAPTER_PT = 16.5
const CHAPTER_SUB_PT = 10.5
const CHAPTER_TEXT_W = W - CIRCLE - 10

export const chapterH = (c: BriefChapter) =>
  Math.max(
    CIRCLE,
    CHAPTER_PT * 1.2 +
      linesOf(c.subtitle, CHAPTER_SUB_PT, CHAPTER_TEXT_W) * CHAPTER_SUB_PT * 1.3,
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
          marginRight: 10,
        }}
      >
        <Text style={{ fontSize: 12.5, lineHeight: 1, fontWeight: 700, color: PDF_COLORS.onNavy }}>
          {String(chapter.number)}
        </Text>
      </View>
      <View style={{ width: CHAPTER_TEXT_W }}>
        <Text
          style={{ fontSize: CHAPTER_PT, lineHeight: 1.2, fontWeight: 700, color: PDF_COLORS.text }}
        >
          {chapter.title}
        </Text>
        <Text style={{ fontSize: CHAPTER_SUB_PT, lineHeight: 1.3, color: muted }}>
          {chapter.subtitle}
        </Text>
      </View>
    </View>
  )
}

// ── Blauer Kasten ───────────────────────────────────────────────────────────────────────────────

const HERO_PAD_V = 12
const HERO_PAD_H = 20
const HERO_GAP = 17
const HERO_HALF = (W - 2 * HERO_PAD_H - 2 * HERO_GAP - 1) / 2
const HERO_TITLE_PT = 13.5
const HERO_LABEL_PT = 10.5
const HERO_YEARS_PT = 51
const HERO_AMOUNT_PT = 42
const HERO_WORD_PT = 29
const HERO_UNIT_PT = 18
const HERO_LINE_PT = 12
const HERO_SENTENCE_PT = 16.5
const HERO_RULE = '#4a64a6'
const HERO_LABEL_COLOR = '#dae3f2'

/** Beide Zahlen in derselben Grösse: 51 pt bei zwei gleichen Angaben, sonst 42 pt, immer einzeilig. */
export function heroNumberSize(hero: Extract<BriefHeroCopy, { kind: 'halves' }>): number {
  const halves = [hero.left, hero.right].filter((half) => !half.word)
  const alike = halves.length === 2 && (halves[0]!.unit === null) === (halves[1]!.unit === null)
  const max = alike ? HERO_YEARS_PT : HERO_AMOUNT_PT
  const fit = (half: BriefHeroHalf) =>
    (HERO_HALF - (half.unit ? textWidthAt(half.unit, HERO_UNIT_PT, true) + 8 : 0)) /
    numberWidthEm(half.number)
  return Math.min(max, Math.floor(Math.min(...halves.map(fit)) * 10) / 10)
}

export function heroH(hero: BriefHeroCopy): number {
  if (hero.kind === 'sentence') {
    return (
      2 * 18 +
      linesOf(hero.sentence, HERO_SENTENCE_PT, W - 2 * HERO_PAD_H, true) * HERO_SENTENCE_PT * 1.25
    )
  }
  return (
    2 * HERO_PAD_V +
    HERO_TITLE_PT * 1.25 +
    HERO_LABEL_PT * 1.3 +
    3 +
    heroNumberSize(hero) * (1 + COMMA) +
    7 +
    1 +
    8 +
    linesOf(runsText(hero.line), HERO_LINE_PT, W - 2 * HERO_PAD_H) * HERO_LINE_PT * 1.35
  )
}

function HeroHalf({ half, size }: { half: BriefHeroHalf; size: number }) {
  const own = half.word ? Math.min(HERO_WORD_PT, size) : size
  return (
    <View style={{ width: HERO_HALF }}>
      <Text
        style={{
          fontSize: HERO_TITLE_PT,
          lineHeight: 1.25,
          fontWeight: 700,
          color: PDF_COLORS.onNavy,
        }}
      >
        {half.title}
      </Text>
      <Text style={{ fontSize: HERO_LABEL_PT, lineHeight: 1.3, color: HERO_LABEL_COLOR }}>
        {half.label}
      </Text>
      {/* Zahl und Einheit in einer Zeile: sie teilen sich die Grundlinie, und das Komma bricht nicht um. */}
      <Text
        style={{
          fontSize: own,
          lineHeight: 1,
          fontWeight: 700,
          color: PDF_COLORS.onNavy,
          marginTop: 3 + (size - own) - (descent(size) - descent(own)),
          marginBottom: size * COMMA + descent(size) - descent(own),
        }}
      >
        {half.number}
        {half.unit && <Text style={{ fontSize: HERO_UNIT_PT }}>{`\u00a0${half.unit}`}</Text>}
      </Text>
    </View>
  )
}

export function Hero({ hero }: { hero: BriefHeroCopy }) {
  const box = { backgroundColor: PDF_COLORS.navy, borderRadius: 12, paddingHorizontal: HERO_PAD_H }
  if (hero.kind === 'sentence') {
    return (
      <View style={{ ...box, paddingVertical: 18 }}>
        <Text
          style={{
            fontSize: HERO_SENTENCE_PT,
            lineHeight: 1.25,
            fontWeight: 700,
            color: PDF_COLORS.onNavy,
          }}
        >
          {hero.sentence}
        </Text>
      </View>
    )
  }
  const size = heroNumberSize(hero)
  return (
    <View style={{ ...box, paddingVertical: HERO_PAD_V }}>
      <View style={{ flexDirection: 'row' }}>
        <HeroHalf half={hero.left} size={size} />
        <View style={{ width: 0.8, marginHorizontal: HERO_GAP, backgroundColor: HERO_RULE }} />
        <HeroHalf half={hero.right} size={size} />
      </View>
      <View style={{ height: 0.8, backgroundColor: HERO_RULE, marginTop: 7, marginBottom: 8 }} />
      <Text style={{ fontSize: HERO_LINE_PT, lineHeight: 1.35, color: PDF_COLORS.onNavy }}>
        {hero.line.map((run, i) => (
          <Text key={i} style={run.bold ? { fontWeight: 700 } : {}}>
            {run.text}
          </Text>
        ))}
      </Text>
    </View>
  )
}

// ── „Ihre Stromkosten heute" und „Unser Vorschlag" ──────────────────────────────────────────────

const RING_TODAY = 98
const TODAY_W = 246
const PROPOSAL_X = 268
const NUMBER_W = 26
const NUMBER_CIRCLE = 18
const ITEM_GAP = 8
const LEGEND_PT = 10.5
const LEGEND_ROW = 19.5

const proposalWidth = (withRing: boolean) => (withRing ? W - PROPOSAL_X : W)
const itemH = (item: { lead: string; text: string }, width: number) =>
  Math.max(
    NUMBER_CIRCLE,
    linesOf(`${item.lead} ${item.text}`, TEXT_PT, width - NUMBER_W) * TEXT_PT * 1.4,
  )

function proposalH(copy: CustomerBriefCopy): number {
  const width = proposalWidth(copy.composition !== null)
  const { items } = copy.proposal
  return (
    SECTION_H +
    8 +
    items.reduce((sum, item) => sum + itemH(item, width), 0) +
    (items.length - 1) * ITEM_GAP
  )
}

const compositionH = (c: NonNullable<CustomerBriefCopy['composition']>) =>
  SECTION_H +
  (c.note ? SMALL_PT * 1.3 + 2 : 0) +
  8 +
  Math.max(RING_TODAY, c.legend.length * LEGEND_ROW + (c.feedIn ? LEGEND_ROW : 0))

export const todayH = (copy: CustomerBriefCopy) =>
  Math.max(proposalH(copy), copy.composition ? compositionH(copy.composition) : 0)

function Composition({
  copy,
  parts,
}: {
  copy: NonNullable<CustomerBriefCopy['composition']>
  parts: NonNullable<CustomerBrief['costs']['composition']>['parts']
}) {
  return (
    <View style={{ width: TODAY_W }}>
      <Text style={sectionTitle}>{copy.title}</Text>
      {copy.note && (
        <Text style={{ fontSize: SMALL_PT, lineHeight: 1.3, color: muted, marginTop: 2 }}>
          {copy.note}
        </Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
        <Ring
          size={RING_TODAY}
          parts={parts.map((p) => ({ key: p.key, value: p.shownEur, color: PART_COLOR[p.key] }))}
          center={[
            { text: copy.total, bold: true },
            { text: copy.period, bold: false },
          ]}
        />
        <View style={{ marginLeft: 11, width: TODAY_W - RING_TODAY - 11 }}>
          {copy.legend.map((item) => (
            <View
              key={item.key}
              style={{ flexDirection: 'row', alignItems: 'center', height: LEGEND_ROW }}
            >
              <Swatch color={PART_COLOR[item.key]} />
              <Text
                style={{
                  flexGrow: 1,
                  fontSize: LEGEND_PT,
                  lineHeight: 1.2,
                  fontWeight: item.key === 'peaks' ? 700 : 400,
                  color: PDF_COLORS.text,
                }}
              >
                {item.label}
              </Text>
              <Text
                style={{
                  fontSize: LEGEND_PT,
                  lineHeight: 1.2,
                  fontWeight: 700,
                  color: PDF_COLORS.ink,
                }}
              >
                {item.amount}
              </Text>
            </View>
          ))}
          {copy.feedIn && (
            <Text style={{ fontSize: SMALL_PT, lineHeight: 1.3, color: muted, marginTop: 3 }}>
              {copy.feedIn}
            </Text>
          )}
        </View>
      </View>
    </View>
  )
}

export function TodayBlock({ copy, brief }: { copy: CustomerBriefCopy; brief: CustomerBrief }) {
  const width = proposalWidth(copy.composition !== null)
  return (
    <View style={{ flexDirection: 'row' }}>
      {copy.composition && (
        <View style={{ width: PROPOSAL_X }}>
          <Composition copy={copy.composition} parts={brief.costs.composition!.parts} />
        </View>
      )}
      <View style={{ width }}>
        <Text style={{ ...sectionTitle, marginBottom: 8 }}>{copy.proposal.title}</Text>
        {copy.proposal.items.map((item, i) => (
          <View
            key={item.lead}
            style={{
              flexDirection: 'row',
              marginBottom: i < copy.proposal.items.length - 1 ? ITEM_GAP : 0,
            }}
          >
            <View
              style={{
                width: NUMBER_CIRCLE,
                height: NUMBER_CIRCLE,
                borderRadius: NUMBER_CIRCLE / 2,
                backgroundColor: ROW_TINT,
                alignItems: 'center',
                justifyContent: 'center',
                marginRight: NUMBER_W - NUMBER_CIRCLE,
              }}
            >
              <Text
                style={{ fontSize: 10, lineHeight: 1, fontWeight: 700, color: PDF_COLORS.accent }}
              >
                {String(i + 1)}
              </Text>
            </View>
            <Text style={{ ...text(TEXT_PT), width: width - NUMBER_W }}>
              <Text style={{ fontWeight: 700, color: PDF_COLORS.ink }}>{item.lead}</Text>{' '}
              {item.text}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

// ── Kapitel einer Anlage ────────────────────────────────────────────────────────────────────────

const FIG_W = 150
const FIG_LABEL_PT = 10
const FIG_VALUE_PT = 18
const FIG_SUB_PT = 9.4
const FIG_GAP = 5.5
const PLANT_CHART_X = 172
export const PLANT_CHART_W = W - PLANT_CHART_X

type Figure = BriefPlantCopy['figures'][number]
const figureH = (f: Figure) =>
  linesOf(f.label, FIG_LABEL_PT, FIG_W) * FIG_LABEL_PT * 1.3 +
  FIG_VALUE_PT * 1.12 +
  linesOf(f.sub, FIG_SUB_PT, FIG_W) * FIG_SUB_PT * 1.3

const figuresH = (plant: BriefPlantCopy) =>
  plant.figures.reduce((sum, f) => sum + figureH(f), 0) +
  (plant.figures.length - 1) * (2 * FIG_GAP + 0.8)

/** Der Rückfluss ist mindestens so hoch wie die Kennzahlen daneben. */
const plantChartH = (plant: BriefPlantCopy, chartH: number) =>
  Math.max(chartH, figuresH(plant) - PB_TITLE_H - 2)

export const plantH = (plant: BriefPlantCopy, chartH: number) =>
  chapterH(plant.chapter) +
  9 +
  (plant.payback
    ? Math.max(figuresH(plant), paybackH(plant.payback, plantChartH(plant, chartH)))
    : figuresH(plant))

export function PlantBlock({
  plant,
  chart,
  chartH,
  kind,
}: {
  plant: BriefPlantCopy
  chart: BriefPaybackChart | null
  chartH: number
  kind: 'pv' | 'storage'
}) {
  return (
    <View>
      <ChapterHead chapter={plant.chapter} />
      <View style={{ flexDirection: 'row', marginTop: 9 }}>
        <View
          style={{
            width: FIG_W,
            marginRight: PLANT_CHART_X - FIG_W,
            justifyContent: 'space-between',
            ...(plant.payback
              ? { height: paybackH(plant.payback, plantChartH(plant, chartH)) }
              : {}),
          }}
        >
          {plant.figures.map((f, i) => (
            <View
              key={f.label}
              style={
                i === 0
                  ? {}
                  : {
                      marginTop: FIG_GAP,
                      paddingTop: FIG_GAP,
                      borderTopWidth: 0.8,
                      borderTopColor: PDF_COLORS.border,
                    }
              }
            >
              <Text style={{ fontSize: FIG_LABEL_PT, lineHeight: 1.3, color: muted }}>
                {f.label}
              </Text>
              <Text
                style={{
                  fontSize: FIG_VALUE_PT,
                  lineHeight: 1.12,
                  fontWeight: 700,
                  color: f.accent ? PDF_COLORS.accent : PDF_COLORS.ink,
                }}
              >
                {f.value}
              </Text>
              <Text style={{ fontSize: FIG_SUB_PT, lineHeight: 1.3, color: muted }}>{f.sub}</Text>
            </View>
          ))}
        </View>
        <View style={{ width: PLANT_CHART_W }}>
          {chart && plant.payback ? (
            <PaybackBlock
              chart={chart}
              copy={plant.payback}
              width={PLANT_CHART_W}
              height={plantChartH(plant, chartH)}
              color={PLANT_COLOR[kind]}
            />
          ) : (
            <>
              <PaybackTitle title={plant.paybackTitle} />
              <Text style={text(TEXT_PT, { marginTop: 3 })}>{plant.noChart}</Text>
            </>
          )}
        </View>
      </View>
    </View>
  )
}

// ── Ring und „Bezahlt nach, je nach Strompreis" ─────────────────────────────────────────────────

const RING_TOTAL = 87
const PRICE_TITLE_PT = 11.6
const PRICE_HEAD_PT = 9.4
const PRICE_PT = 10.3
const PRICE_ROW = 23
const PRICE_WIDTH_WITH_RING = 294

type PriceTableCopy = NonNullable<CustomerBriefCopy['priceTable']>
const priceColW = (width: number) => (width === W ? 100 : 74)

/** Zeilenhöhe: zweizeilig, sobald ein Wert nicht in seine Spalte passt („rechnet sich nicht"). */
function priceRowH(table: PriceTableCopy, width: number): number {
  const lines = Math.max(
    ...table.rows.flatMap((row) =>
      row.values.map((v) => linesOf(v, PRICE_PT, priceColW(width) - 9)),
    ),
  )
  return Math.max(PRICE_ROW, lines * PRICE_PT * 1.2 + 8)
}

const priceTableH = (table: PriceTableCopy, width: number) =>
  PRICE_TITLE_PT * 1.3 + 19 + table.rows.length * priceRowH(table, width)

export const overviewH = (copy: CustomerBriefCopy) =>
  Math.max(
    copy.ring ? RING_TOTAL : 0,
    priceTableH(copy.priceTable!, copy.ring ? PRICE_WIDTH_WITH_RING : W),
  )

const cell = (width: number, size: number) => ({
  width,
  paddingRight: 5,
  fontSize: size,
  lineHeight: 1.2,
  textAlign: 'right' as const,
})

function PriceTable({ table, width }: { table: PriceTableCopy; width: number }) {
  const colW = priceColW(width)
  const labelW = width - table.columns.length * colW
  const rowH = priceRowH(table, width)
  const row = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderBottomWidth: 0.8,
    borderBottomColor: PDF_COLORS.border,
  }
  return (
    <View style={{ width }}>
      <Text
        style={{
          fontSize: PRICE_TITLE_PT,
          lineHeight: 1.3,
          fontWeight: 700,
          color: PDF_COLORS.text,
        }}
      >
        {table.title}
      </Text>
      <View style={{ ...row, height: 19, borderBottomColor: GRID }}>
        <View style={{ width: labelW }} />
        {table.columns.map((column) => (
          <Text key={column} style={{ ...cell(colW, PRICE_HEAD_PT), fontWeight: 600, color: muted }}>
            {column}
          </Text>
        ))}
      </View>
      {table.rows.map((r) => (
        <View key={r.label} style={{ ...row, height: rowH }}>
          <Text
            style={{
              width: labelW,
              paddingLeft: 5,
              fontSize: PRICE_PT,
              lineHeight: 1.2,
              color: PDF_COLORS.text,
            }}
          >
            {r.label}
          </Text>
          {r.values.map((value, i) => (
            <Text key={i} style={{ ...cell(colW, PRICE_PT), color: PDF_COLORS.text }}>
              {value}
            </Text>
          ))}
        </View>
      ))}
    </View>
  )
}

/** Ring mit Legende links, die Strompreis-Tabelle rechts; eine einzelne Anlage hat nur die Tabelle. */
export function Overview({ copy, ring }: { copy: CustomerBriefCopy; ring: BriefRing | null }) {
  const table = copy.priceTable!
  if (!copy.ring || !ring) return <PriceTable table={table} width={W} />
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Ring
        size={RING_TOTAL}
        parts={ring.parts.map((p) => ({ key: p.key, value: p.eur, color: PLANT_COLOR[p.key] }))}
        center={[
          { text: copy.ring.qualifier, bold: false },
          { text: copy.ring.total, bold: true },
          { text: copy.ring.perYear, bold: false },
        ]}
      />
      <View style={{ marginLeft: 13, width: W - RING_TOTAL - 13 - PRICE_WIDTH_WITH_RING }}>
        {copy.ring.legend.map((item) => (
          <View key={item.key} style={{ flexDirection: 'row', marginVertical: 4 }}>
            <View style={{ marginTop: 2 }}>
              <Swatch color={PLANT_COLOR[item.key]} />
            </View>
            <View>
              <Text style={{ fontSize: PRICE_PT, lineHeight: 1.3, color: PDF_COLORS.text }}>
                {item.label}
              </Text>
              <Text
                style={{
                  fontSize: PRICE_PT,
                  lineHeight: 1.3,
                  fontWeight: 700,
                  color: PDF_COLORS.ink,
                }}
              >
                {item.amount}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <PriceTable table={table} width={PRICE_WIDTH_WITH_RING} />
    </View>
  )
}

// ── Schritt-Tabelle ─────────────────────────────────────────────────────────────────────────────

const ROW_PT = 10.4
const COLUMN_PT = 9.4
const PER_YEAR_PT = 9
const STEP_PAD = 5
const STEP_HEAD_H = 24
const AFTER_PT = 9.75
const NOTE_PT = 9.75
const VALUE_W = [82, 87, 92]
const SINGLE_VALUE_W = 140
/** `textWidthAt` schätzt Fliesstext gut 5 % zu breit; für die lange Zeile zählt die Reserve nicht doppelt. */
const LABEL_FACTOR = 0.95

const valueWidths = (columns: number) => (columns === 1 ? [SINGLE_VALUE_W] : VALUE_W)
const labelWidth = (columns: number) => W - valueWidths(columns).reduce((sum, w) => sum + w, 0)
const PER_YEAR = ', pro Jahr'

/** Passt „…, pro Jahr" in die Spalte? Sonst steht „pro Jahr" klein in der Zeile darunter. */
const perYearBelow = (row: BriefStepRow, columns: number) =>
  row.perYear &&
  textWidthAt(`${row.label}${PER_YEAR}`, ROW_PT, row.emphasis) * LABEL_FACTOR >
    labelWidth(columns) - STEP_PAD

const stepRowH = (row: BriefStepRow, columns: number, rowH: number) =>
  rowH + (perYearBelow(row, columns) ? PER_YEAR_PT * 1.2 : 0)

const noteH = (note: string) => linesOf(note, NOTE_PT, W - 2 * STEP_PAD) * NOTE_PT * 1.35 + 8

/** Eine Schrift je Tabelle: der breiteste Betrag passt in seine Spalte. */
function valueSizeOf(steps: BriefStepsCopy): number {
  const widths = valueWidths(steps.columns.length)
  return Math.min(
    ...widths.map((w, i) =>
      fitSize(
        steps.sections.flatMap((section) => section.rows.map((row) => row.values[i]!)),
        (w - STEP_PAD) / LABEL_FACTOR,
        ROW_PT,
        true,
      ),
    ),
  )
}

export function stepsH(steps: BriefStepsCopy, rowH: number): number {
  const columns = steps.columns.length
  const body = steps.sections.reduce(
    (sum, section) =>
      sum +
      STEP_HEAD_H +
      section.rows.reduce((h, row) => h + stepRowH(row, columns, rowH), 0) +
      (section.note ? noteH(section.note) : 0),
    0,
  )
  return body + (steps.after ? 8 + linesOf(steps.after, AFTER_PT, W) * AFTER_PT * 1.4 : 0)
}

export function StepsTable({ steps, rowH }: { steps: BriefStepsCopy; rowH: number }) {
  const columns = steps.columns.length
  const widths = valueWidths(columns)
  const labelW = labelWidth(columns)
  const valueSize = valueSizeOf(steps)
  return (
    <View>
      {steps.sections.map((section, s) => (
        <View key={section.title}>
          {/* Die Spaltenköpfe stehen in der Kopfzeile von Schritt 1. */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              height: STEP_HEAD_H,
              paddingBottom: 5,
              ...(s === 0 ? { borderBottomWidth: 0.8, borderBottomColor: GRID } : {}),
            }}
          >
            <Text
              style={{
                width: labelW,
                paddingLeft: STEP_PAD,
                fontSize: ROW_PT,
                lineHeight: 1.2,
                fontWeight: 700,
                color: PDF_COLORS.accent,
              }}
            >
              {section.title}
            </Text>
            {s === 0 &&
              steps.columns.map((column, i) => (
                <Text
                  key={column}
                  style={{ ...cell(widths[i]!, COLUMN_PT), fontWeight: 600, color: muted }}
                >
                  {column}
                </Text>
              ))}
          </View>
          {section.rows.map((row) => {
            const below = perYearBelow(row, columns)
            return (
              <View
                key={row.label}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  height: stepRowH(row, columns, rowH),
                  borderBottomWidth: row.emphasis ? 0 : 0.8,
                  borderBottomColor: PDF_COLORS.border,
                  backgroundColor: row.emphasis ? ROW_TINT : undefined,
                }}
              >
                <View style={{ width: labelW, paddingLeft: STEP_PAD }}>
                  <Text
                    style={{
                      fontSize: ROW_PT,
                      lineHeight: 1.2,
                      fontWeight: row.emphasis ? 700 : 400,
                      color: row.emphasis ? PDF_COLORS.ink : PDF_COLORS.text,
                    }}
                  >
                    {row.perYear && !below ? `${row.label}${PER_YEAR}` : row.label}
                  </Text>
                  {below && (
                    <Text style={{ fontSize: PER_YEAR_PT, lineHeight: 1.2, color: muted }}>
                      pro Jahr
                    </Text>
                  )}
                </View>
                {row.values.map((value, i) => (
                  <Text
                    key={i}
                    style={{
                      ...cell(widths[i]!, valueSize),
                      fontWeight: row.emphasis ? 700 : 400,
                      color: row.emphasis ? PDF_COLORS.ink : PDF_COLORS.text,
                    }}
                  >
                    {value}
                  </Text>
                ))}
              </View>
            )
          })}
          {section.note && (
            <Text
              style={{
                fontSize: NOTE_PT,
                lineHeight: 1.35,
                color: muted,
                paddingHorizontal: STEP_PAD,
                paddingVertical: 4,
              }}
            >
              {section.note}
            </Text>
          )}
        </View>
      ))}
      {steps.after && (
        <Text style={text(AFTER_PT, { marginTop: 8, color: muted })}>{steps.after}</Text>
      )}
    </View>
  )
}

// ── Endergebnis ─────────────────────────────────────────────────────────────────────────────────

const RESULT_PAD_V = 10
const RESULT_PAD_H = 18
const RESULT_GAP = 16
const RESULT_HALF = (W - 2 * RESULT_PAD_H - 2 * RESULT_GAP - 1) / 2
const RESULT_TITLE_PT = 12.75
const RESULT_LABEL_PT = 10
const RESULT_NUMBER_MAX = 27
const RESULT_UNIT_PT = 14
const RESULT_TEXT_PT = 20
const RESULT_SUB_PT = 10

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
    3 +
    resultLabelLines(result) * RESULT_LABEL_PT * 1.3 +
    1 +
    resultNumberSize(result) * (1 + COMMA) +
    5 +
    linesOf(result.sub, RESULT_SUB_PT, W - 2 * RESULT_PAD_H) * RESULT_SUB_PT * 1.35
  )
}

export function ResultBox({ result }: { result: BriefResultCopy }) {
  const size = resultNumberSize(result)
  const labelStyle = {
    fontSize: RESULT_LABEL_PT,
    lineHeight: 1.3,
    color: HERO_LABEL_COLOR,
    minHeight: resultLabelLines(result) * RESULT_LABEL_PT * 1.3,
  }
  const big = { fontSize: size, lineHeight: 1, fontWeight: 700, color: PDF_COLORS.onNavy }
  const l = result.left
  const wordSize = Math.min(RESULT_TEXT_PT, size)
  return (
    <View
      style={{
        backgroundColor: PDF_COLORS.navy,
        borderRadius: 12,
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
          marginBottom: 3,
        }}
      >
        {result.title}
      </Text>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: RESULT_HALF }}>
          <Text style={labelStyle}>{l.label}</Text>
          {l.number ? (
            // Eine Zeile mit verschachteltem Text: Zahl und Einheit teilen sich die Grundlinie.
            <Text style={{ ...big, marginTop: 1, marginBottom: size * COMMA }}>
              {l.number}
              {l.unit && <Text style={{ fontSize: RESULT_UNIT_PT }}>{`\u00a0${l.unit}`}</Text>}
            </Text>
          ) : (
            <Text
              style={{
                ...big,
                fontSize: wordSize,
                marginTop: 1 + size - wordSize,
                marginBottom: size * COMMA,
              }}
            >
              {l.text}
            </Text>
          )}
        </View>
        <View style={{ width: 0.8, marginHorizontal: RESULT_GAP, backgroundColor: HERO_RULE }} />
        <View style={{ width: RESULT_HALF }}>
          <Text style={labelStyle}>{result.right.label}</Text>
          <Text style={{ ...big, marginTop: 1, marginBottom: size * COMMA }}>
            {result.right.amount}
          </Text>
        </View>
      </View>
      <Text
        style={{ fontSize: RESULT_SUB_PT, lineHeight: 1.35, color: HERO_LABEL_COLOR, marginTop: 5 }}
      >
        {result.sub}
      </Text>
    </View>
  )
}

// ── Hinweiskasten, offener Punkt, Kontakt ───────────────────────────────────────────────────────

const NOTICE_PAD = 13
const NOTICE_TITLE_PT = 11.6

export const noticeH = (notice: { text: string }) =>
  2 * 10 +
  NOTICE_TITLE_PT * 1.3 +
  3 +
  linesOf(notice.text, TEXT_PT, W - 2 * NOTICE_PAD) * TEXT_PT * 1.4

export function NoticeBox({ notice }: { notice: { title: string; text: string } }) {
  return (
    <View
      style={{
        backgroundColor: BOX_TINT,
        borderRadius: 8,
        paddingVertical: 10,
        paddingHorizontal: NOTICE_PAD,
      }}
    >
      <Text
        style={{
          fontSize: NOTICE_TITLE_PT,
          lineHeight: 1.3,
          fontWeight: 700,
          color: PDF_COLORS.text,
          marginBottom: 3,
        }}
      >
        {notice.title}
      </Text>
      <Text style={text(TEXT_PT)}>{notice.text}</Text>
    </View>
  )
}

export const openNoteH = AFTER_PT * 1.4

export function OpenNote({ note }: { note: string }) {
  return <Text style={text(AFTER_PT, { color: muted })}>{note}</Text>
}

export const CONTACT_H = 49

export function ContactBox({ label, emblem }: { label: string; emblem: string }) {
  return (
    <View
      style={{
        height: CONTACT_H,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 0.8,
        borderColor: PDF_COLORS.border,
        borderRadius: 9,
        paddingHorizontal: 14,
      }}
    >
      <Image src={emblem} style={{ width: 30, height: 30, marginRight: 11 }} />
      <View style={{ flexGrow: 1 }}>
        <Text style={{ fontSize: Math.max(MIN_PT, SMALL_PT), lineHeight: 1.3, color: muted }}>
          {label}
        </Text>
        <Text style={{ fontSize: 11.6, lineHeight: 1.3, fontWeight: 700, color: PDF_COLORS.ink }}>
          {`${REPORT_CONTACT.name}, ${REPORT_CONTACT.role}`}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {[REPORT_CONTACT.phone, REPORT_CONTACT.email].map((line) => (
          <Text key={line} style={text(10.5)}>
            {line}
          </Text>
        ))}
      </View>
    </View>
  )
}
