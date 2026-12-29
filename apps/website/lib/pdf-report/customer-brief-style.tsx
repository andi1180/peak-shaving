import { Text } from '@react-pdf/renderer'

import type { BriefRun } from './customer-brief-copy'
import type { CostPartKey, CostStageId } from './report-costs'
import { textWidthAt } from './executive-summary-charts'
import { CHART_COLORS, PDF_COLORS } from './theme'

/** Gemeinsame Masse, Textmasse, Farben und Stile der Kurzfassung (Dokument und Diagramme). */

export const PAGE_H = 842
export const MARGIN = 42
export const BRIEF_CONTENT_WIDTH = 595 - 2 * MARGIN

export const FOOT_PT = 9
export const SECTION_PT = 13.5
export const TEXT_PT = 11.25
export const SMALL_PT = 9.75
/** Untergrenze jeder Schrift der Kurzfassung. */
export const MIN_PT = 9

export const GRAY = '#94a3b8'
export const RED = '#e5484d'
export const SLATE = '#64748b'
export const STORAGE_BLUE = '#4a6fd0'
export const ROW_TINT = '#e6f6f4'
export const BOX_TINT = '#f1f5f9'
export const GRID = '#cbd5e1'

export const STAGE_COLOR: Record<'today' | CostStageId | 'future', string> = {
  today: SLATE,
  contract: CHART_COLORS.seriesSoft,
  pv: PDF_COLORS.accent,
  tariff: CHART_COLORS.seriesSoft,
  storage: STORAGE_BLUE,
  future: PDF_COLORS.navy,
}
export const PLANT_COLOR = { pv: STAGE_COLOR.pv, storage: STAGE_COLOR.storage } as const
export const PART_COLOR: Record<CostPartKey, string> = {
  energy: PDF_COLORS.textMuted,
  grid: GRAY,
  peaks: RED,
  levies: GRID,
}

export const muted = PDF_COLORS.textMuted

// ── Text-Masse ──────────────────────────────────────────────────────────────────────────────────

/** Zeilen eines Satzes bei Wortumbruch (konservativ geschätzt). */
export function linesOf(text: string, size: number, width: number, bold = false): number {
  let lines = 1
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && textWidthAt(next, size, bold) > width) {
      lines += 1
      line = word
    } else {
      line = next
    }
  }
  return lines
}

/** Kürzt auf die Breite, mit „…" am Ende. */
export function fitText(text: string, width: number, size: number, bold = false): string {
  if (textWidthAt(text, size, bold) <= width) return text
  let cut = text
  while (cut.length > 1 && textWidthAt(`${cut}…`, size, bold) > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

/** Die grösste Schrift bis `max`, mit der jeder Text einzeilig passt — nie unter 9 pt. */
export function fitSize(texts: string[], width: number, max: number, bold = false): number {
  const widest = Math.max(...texts.map((t) => textWidthAt(t, 1, bold)))
  return Math.max(MIN_PT, Math.min(max, Math.floor((width / widest) * 10) / 10))
}

/** Breite einer Zahl in Inter Bold in em, mit fontkit gemessen (Ziffern, Trenner, €) plus 2 %. */
export function numberWidthEm(text: string): number {
  const em: Record<string, number> = {
    '.': 0.334,
    ',': 0.334,
    ' ': 0.237,
    '\u00a0': 0.237,
    '€': 0.685,
    '−': 0.6,
  }
  return [...text].reduce((sum, ch) => sum + (/[0-9]/.test(ch) ? 0.62 : (em[ch] ?? 0.6)), 0) * 1.02
}

export const runsText = (runs: BriefRun[]) => runs.map((r) => r.text).join('')

/** Ein gesetzter Text mit seinem Kasten — für die Prüfung „nichts überdeckt sich". */
export type ChartLabel = {
  text: string
  x: number
  y: number
  w: number
  size: number
  bold: boolean
  color: string
}

export const LABEL_LINE = 1.2

/** Absolut gesetzte Beschriftung, mittig in ihrem Kasten. */
export function Label({ label }: { label: ChartLabel }) {
  // Der Kasten ist grosszügig geschätzt; ein paar Punkte mehr verhindern den Umbruch im Satz.
  return (
    <Text
      style={{
        position: 'absolute',
        left: label.x - 4,
        top: label.y,
        width: label.w + 8,
        textAlign: 'center',
        fontSize: label.size,
        lineHeight: LABEL_LINE,
        fontWeight: label.bold ? 700 : 400,
        color: label.color,
      }}
    >
      {label.text}
    </Text>
  )
}

// ── Stile ───────────────────────────────────────────────────────────────────────────────────────

export const text = (size: number, extra: Record<string, unknown> = {}) => ({
  fontSize: size,
  lineHeight: 1.4,
  color: PDF_COLORS.text,
  ...extra,
})
export const SECTION_H = SECTION_PT * 1.25
export const sectionTitle = {
  fontSize: SECTION_PT,
  lineHeight: 1.25,
  fontWeight: 700,
  color: PDF_COLORS.text,
}
