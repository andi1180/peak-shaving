import { customerBriefCopy, exactEur, textsIn } from '@/lib/pdf-report/customer-brief-copy'
import type { CustomerBrief } from '@/lib/pdf-report/customer-brief'
import { totalGridImportKwh } from '@/lib/pdf-report/load'
import type { PdfReportInput } from '@/lib/pdf-report/types'
import type { CustomerReport, CustomerReportChapterId } from '@/lib/pdf-report/customer-report'
import type { CustomerReportCopy, ReportTableCopy } from '@/lib/pdf-report/customer-report-copy'

/** Prüfungen des Berichts; jede liefert die gefundenen Fehler, leer = in Ordnung. */

const EUR = /(−?)([\d.]+)\u00a0€/
/** Der Betrag in einer Zelle, wie er gezeigt wird. */
export function eurIn(text: string): number | null {
  const match = EUR.exec(text)
  return match ? Number(match[2]!.replaceAll('.', '')) * (match[1] ? -1 : 1) : null
}
const percentIn = (text: string) =>
  text.includes('%') ? Math.round(parseFloat(text.replace(',', '.')) * 10) : null
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

const rowsOf = (table: ReportTableCopy) => table.rows.map((row) => row.cells.map((c) => c.text))

/** Seite 2 des Berichts gegen die Texte der Kurzfassung desselben Falls. */
export function briefMismatches(copy: CustomerReportCopy, brief: CustomerBrief): string[] {
  const out: string[] = []
  const same = (label: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      out.push(`${label}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`)
    }
  }
  const expected = customerBriefCopy(brief)
  same('Kosten', copy.brief.costs, expected.costs)
  same('Schritte', copy.brief.steps, expected.steps)
  same('Endergebnis', copy.brief.result, expected.result)
  same('Vorschlag', copy.brief.proposal, expected.proposal)
  const { waterfall } = brief.costs
  if (waterfall) {
    const headline = copy.headline.map((run) => run.text)
    for (const eur of [waterfall.startShownEur, waterfall.endShownEur]) {
      if (!headline.includes(exactEur(eur))) out.push(`Satz ohne ${exactEur(eur)}`)
    }
  }
  if (copy.keyFigures && expected.steps) {
    const [investment, saving, payback] = rowsOf(copy.keyFigures.table)
    const step1 = expected.steps.sections[0]!.rows
    same('Investition', investment!.slice(1), step1[0]!.values)
    same('Ersparnis', saving!.slice(1), step1[1]!.values)
    same(
      'Rückzahlzeit',
      payback!.slice(1).map((text) => text.replace('frühestens ', '')),
      step1[2]!.values,
    )
  }
  return out
}

/** In jeder Tabelle ergibt die Summe der gezeigten Teile den gezeigten Gesamtwert. */
export function tableSumErrors(copy: CustomerReportCopy): string[] {
  const out: string[] = []
  const check = (label: string, parts: (number | null)[], total: number | null) => {
    if (parts.includes(null) || total === null || sum(parts as number[]) !== total) {
      out.push(`${label}: ${parts.join(' + ')} ≠ ${total}`)
    }
  }
  if (copy.keyFigures && copy.keyFigures.table.columns.length > 2) {
    for (const [label, ...cells] of rowsOf(copy.keyFigures.table)) {
      if (label === 'Bezahlt nach') continue
      check(label!, cells.slice(0, -1).map(eurIn), eurIn(cells.at(-1)!))
    }
  }
  if (copy.today) {
    const rows = rowsOf(copy.today.table)
    const total = rows.at(-1)!
    const parts = rows.slice(0, -1)
    check(
      'Kosten heute',
      parts.map((row) => eurIn(row[2]!)),
      eurIn(total[2]!),
    )
    const shares = parts.filter((row) => row[0] !== 'Einspeisung').map((row) => percentIn(row[3]!))
    check('Anteile', shares, percentIn(total[3]!))
    if (percentIn(total[3]!) !== 1000) out.push(`Anteile zusammen ${total[3]}`)
  }
  return out
}

/** Netzbezug mit PV + Eigenverbrauch = Netzbezug der gemessenen Reihe (Verbrauch ohne die geplante PV). */
export function consumptionErrors(input: PdfReportInput, { today }: CustomerReport): string[] {
  if (!input.measuredLoadProfile || !today?.perKwh) return []
  const measured = totalGridImportKwh(input.measuredLoadProfile)
  return Math.abs(measured - today.perKwh.kwh) < 0.5
    ? []
    : [`Verbrauch ${today.perKwh.kwh} ≠ gemessen ${measured}`]
}

/** Der letzte Punkt des Rückfluss-Diagramms ist das Endergebnis, solange es im Zeitraum endet. */
export function resultChartErrors({ brief, resultPayback }: CustomerReport): string[] {
  if (!brief.steps || !resultPayback || resultPayback.years !== brief.horizonYears) return []
  const end = Math.round(resultPayback.points.at(-1)!.eur)
  const netEur = Math.round(brief.steps.result.netEur)
  return end === netEur ? [] : [`Diagramm endet auf ${end}, Endergebnis ${netEur}`]
}

/** Was auf jeder Kapitelseite gedruckt sein muss. */
function chapterTexts(
  report: CustomerReport,
  copy: CustomerReportCopy,
): Record<CustomerReportChapterId, string[]> {
  const { brief } = copy
  const { today, tiles } = copy
  /** Läufe eines Satzes ohne Abstand dazwischen, Tabellen ohne die Schlüssel der Farbpunkte. */
  const sentence = (runs: { text: string }[] | null) => (runs ?? []).map((r) => r.text).join('')
  const table = (t: ReportTableCopy | undefined) => (t ? [...t.columns, ...rowsOf(t).flat()] : [])
  const todayTexts = today
    ? [...textsIn([today.note, today.total]), sentence(today.sentence), ...table(today.table)]
    : []
  const peakTexts = brief.peaks
    ? [
        ...textsIn([brief.peaks.sentence, brief.peaks.months.map((m) => m.label)]),
        ...textsIn(tiles),
      ]
    : []
  const own = report.pages.includes('costs')
  return {
    summary: [
      ...textsIn([copy.titles.summary, copy.keyFigures?.title, copy.keyFigures?.note]),
      sentence(copy.headline),
      ...table(copy.keyFigures?.table),
      ...textsIn(brief.proposal),
      ...(own ? [] : todayTexts),
      ...copy.footnotes.summary,
    ],
    costs: [copy.titles.costs, ...todayTexts, ...peakTexts, ...copy.footnotes.costs],
    calculation: [
      copy.titles.calculation,
      ...textsIn([
        copy.calculation?.subtitle,
        copy.calculation?.payback,
        copy.calculation?.noChart,
      ]),
      ...textsIn([brief.steps, brief.result]),
      ...copy.footnotes.calculation,
    ],
  }
}

const wordsOf = (text: string) => text.split(/[\s,.;:]+/).filter((word) => word !== '')

/**
 * Das gedruckte PDF (Text von `pdftotext`) gegen Seitenliste und Texte: das Inhaltsverzeichnis zeigt
 * auf die Seite mit dem Titel, und kein Wort fehlt (react-pdf lässt Text ohne Platz stumm weg).
 */
export function printedErrors(
  report: CustomerReport,
  copy: CustomerReportCopy,
  pdfText: string,
): string[] {
  const out: string[] = []
  const pages = pdfText.split('\f').map(wordsOf)
  const flat = pages.map((words) => words.join(' '))
  for (const { title, page } of copy.cover.contents) {
    if (!flat[0]!.includes(`${title} ${page}`)) out.push(`Inhalt ohne „${title} ${page}"`)
    if (!flat[Number(page) - 1]?.includes(title))
      out.push(`„${title}" steht nicht auf Seite ${page}`)
  }
  const texts = chapterTexts(report, copy)
  report.pages.forEach((id, i) => {
    if (id === 'cover' || id === 'closing') return
    const left = [...pages[i]!]
    for (const word of texts[id].flatMap(wordsOf)) {
      const at = left.indexOf(word)
      if (at < 0) out.push(`Seite ${i + 1}: „${word}" fehlt`)
      else left.splice(at, 1)
    }
  })
  return out
}
