import { PDF_COLORS } from './theme'

/** Beschriftung nativ gezeichneter Diagramme: Schriftgrad, Zeilenhöhe und geschätzte Textbreite. */
const FONT_PT = 8
export const LINE_PT = 10
/** Zeichenbreiten in em für Inter, mit fontkit gemessen und aufgerundet — nur für die Platzierung. */
const DIGIT_EM = 0.6
const CHAR_EM = 0.55
const BOLD_FACTOR = 1.05

export const textWidthAt = (text: string, size: number, bold = false): number =>
  [...text].reduce((sum, ch) => sum + (/[0-9]/.test(ch) ? DIGIT_EM : CHAR_EM), 0) *
  size *
  (bold ? BOLD_FACTOR : 1)

export const label = (bold: boolean) => ({
  fontSize: FONT_PT,
  lineHeight: LINE_PT / FONT_PT,
  fontWeight: bold ? 700 : 400,
  color: PDF_COLORS.text,
})
