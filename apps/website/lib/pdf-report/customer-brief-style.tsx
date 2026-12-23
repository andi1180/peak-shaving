import { Text } from '@react-pdf/renderer'

import type { BriefRun } from './customer-brief-copy'
import { textWidthAt } from './executive-summary-charts'
import { PDF_COLORS } from './theme'

/** Gemeinsame Masse, Textmasse und Stile der Kurzfassung (Dokument und Diagramme). */

export const PAGE_W = 595
export const PAGE_H = 842
export const MARGIN = 42
export const BRIEF_CONTENT_WIDTH = PAGE_W - 2 * MARGIN

export const HEADER_H = 14
export const HEADER_GAP = 18
export const FOOT_GAP = 8
export const FOOT_PT = 9
export const FOOT_LINE = FOOT_PT * 1.3
export const PAGE_NUMBER_W = 64

export const TITLE_PT = 17
export const TEXT_PT = 12
export const SMALL_PT = 10

export const GRAY = '#94a3b8'
export const RED = '#e5484d'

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

/** Breite einer Zahl in Inter Bold in em, mit fontkit gemessen (Ziffern, Trenner, €) plus 2 %. */
export function numberWidthEm(text: string): number {
  const em: Record<string, number> = { '.': 0.334, ',': 0.334, ' ': 0.237, '€': 0.685, '−': 0.6 }
  return [...text].reduce((sum, ch) => sum + (/[0-9]/.test(ch) ? 0.62 : (em[ch] ?? 0.6)), 0) * 1.02
}

export const runsText = (runs: BriefRun[]) => runs.map((r) => r.text).join('')

// ── Stile ───────────────────────────────────────────────────────────────────────────────────────

export const text = (size: number, extra: Record<string, unknown> = {}) => ({
  fontSize: size,
  lineHeight: 1.35,
  color: PDF_COLORS.text,
  ...extra,
})
export const title = {
  fontSize: TITLE_PT,
  lineHeight: 1.25,
  fontWeight: 700,
  color: PDF_COLORS.ink,
  marginBottom: 7,
}
export const muted = PDF_COLORS.textMuted

export function Runs({ runs, size = TEXT_PT }: { runs: BriefRun[]; size?: number }) {
  return (
    <Text style={text(size)}>
      {runs.map((run, i) => (
        <Text key={i} style={run.bold ? { fontWeight: 700, color: PDF_COLORS.ink } : {}}>
          {run.text}
        </Text>
      ))}
    </Text>
  )
}
