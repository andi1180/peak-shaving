import { exactEur } from './customer-brief-copy'
import type { CostPartKey } from './report-costs'

/** Textformen, die alle Kapitel des Berichts teilen. */

/** Eine Tabelle: Kopfzeile (leer = keine) und Zeilen; Breiten und Ausrichtung legt das Dokument fest. */
export type ReportTableCopy = {
  columns: string[]
  rows: ReportTableRowCopy[]
}
export type ReportTableRowCopy = {
  cells: { text: string; bold?: boolean; part?: CostPartKey }[]
  emphasis: boolean
}

export type ReportTile = { label: string; value: string; sub: string; accent: boolean }

export const fixed1 = (value: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    value,
  )
export const upTo = (upperBound: boolean, eur: number) =>
  `${upperBound && eur >= 0 ? 'bis zu ' : ''}${exactEur(eur)}`
