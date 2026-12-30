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
  const shownPlants = expected.plants.map((plant) =>
    plant.chapter.title === copy.pv?.plant.chapter.title ? copy.pv : copy.storage,
  )
  expected.plants.forEach((plant, i) => {
    const page = shownPlants[i]
    // Eine PV-Anlage ohne Preis und ohne Jahreswert hat keine eigene Seite.
    if (!page) return out.push(`Anlage ${i + 1} ohne Kapitel`)
    const { title } = plant.chapter
    const numbers = (tiles: { label: string; value: string }[]) =>
      tiles.map(({ label, value }) => ({ label, value }))
    same(`${title}: Kacheln`, numbers(page.tiles), numbers(plant.figures))
    same(`${title}: Investition`, page.tiles[0]!.sub, plant.figures[0]!.sub)
    same(`${title}: Kapitel`, page.plant.chapter, plant.chapter)
    same(`${title}: Rückfluss`, page.plant.payback, plant.payback)
    same(`${title}: ohne Diagramm`, page.plant.noChart, plant.noChart)
  })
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
  for (const [label, t] of [
    ['PV-Ersparnis', copy.pv?.parts],
    ['Speicher-Kosten', copy.storage?.costs],
    ['Speicher-Ersparnis', copy.storage?.benefits],
  ] as const) {
    const values = t ? rowsOf(t).map((row) => eurIn(row[1]!)) : []
    if (values.length > 1) check(label, values.slice(0, -1), values.at(-1)!)
  }
  const spot = copy.tariff?.spot
  if (spot) {
    const signed = (text: string) => Number(text.replaceAll('.', '').replace('−', '-'))
    const shown = spot.sentence.find((run) => run.bold)?.text ?? '0\u00a0€'
    check(
      'Börsenpreis je Monat',
      spot.months.map((m) => signed(m.value)),
      eurIn(shown)! * (shown.endsWith('billiger') ? -1 : 1),
    )
  }
  return out
}

/** Zeile 1 des Gerätevergleichs = die Zahlen des Speichers auf Seite 2. */
export function deviceErrors(copy: CustomerReportCopy): string[] {
  const first = copy.storage?.comparison?.table.rows[0]?.cells.map((cell) => cell.text)
  if (!first || !copy.keyFigures) return []
  const column = copy.keyFigures.table.columns.indexOf('Speicher')
  const shown = rowsOf(copy.keyFigures.table).map((row) => row[column]!)
  const years = (text: string) => /\d+(,\d)?/.exec(text)?.[0] ?? null
  const pairs = [
    ['Investition', eurIn(first[2]!), eurIn(shown[0]!)],
    ['Ersparnis', eurIn(first[3]!), eurIn(shown[1]!)],
    ['Rückzahlzeit', years(first[4]!), years(shown[2]!)],
    ['bleibt', eurIn(first[5]!), eurIn(shown[3]!)],
  ]
  return pairs.flatMap(([label, a, b]) => (a === b ? [] : [`${label}: ${a} ≠ ${b}`]))
}

/** Ein Balken neben einem Stand des Wasserfalls (höchstens 2 €) zeigt genau dessen Betrag. */
export function tariffBarErrors({ brief, tariff }: CustomerReport): string[] {
  const w = brief.costs.waterfall
  if (!w || !tariff) return []
  const levels = w.stages.reduce(
    (all, stage) => [...all, all.at(-1)! - stage.shownEur],
    [w.startShownEur],
  )
  return tariff.bars.flatMap(({ id, shownEur }) => {
    const near = levels.find((level) => Math.abs(level - shownEur) <= 2)
    return near === undefined || levels.includes(shownEur) ? [] : [`${id}: ${shownEur} ≠ ${near}`]
  })
}

/** Eigener PV-Strom und Netzbezug aller Säulen = Verbrauch auf „Ihre Stromkosten heute". */
export function yieldErrors({ pv, today }: CustomerReport): string[] {
  if (!pv) return []
  const out: string[] = []
  if (pv.months.length > 12) out.push(`${pv.months.length} Säulen`)
  const kwh = sum(pv.months.map((m) => m.ownKwh + m.gridKwh))
  if (today?.perKwh && Math.abs(kwh - today.perKwh.kwh) > 0.5) {
    out.push(`Säulen ${kwh} ≠ Verbrauch ${today.perKwh.kwh}`)
  }
  return out
}

/** „Unser Rat" darf „Unser Vorschlag" nicht widersprechen. */
export function adviceErrors({ brief, tariff }: CustomerReport): string[] {
  const advice = tariff?.advice
  if (!advice) return []
  const change = brief.proposals.find((p) => p.kind === 'tariff')?.tariff
  const has = (kind: string) => brief.proposals.some((p) => p.kind === kind)
  const fits = {
    'existing-storage': change?.existingStorage === true && change.supplier === null,
    'spot-with-storage': brief.needsSpotTariff && !has('stay-contract') && !has('stay-tariff'),
    spot: change?.supplier === null && !change.existingStorage && !brief.needsSpotTariff,
    supplier: change !== undefined && change.supplier !== null,
    'own-contract': change === undefined && !brief.needsSpotTariff && brief.ownContract,
    stay: change === undefined && !brief.needsSpotTariff && !has('stay-contract'),
  }[advice.kind]
  return fits ? [] : [`Rat „${advice.kind}" gegen Vorschlag`]
}

/** Der Verweis „… steht auf Seite n" zeigt auf die Gesamtrechnung. */
export function pageReferenceErrors(copy: CustomerReportCopy): string[] {
  const shown = /Seite (\d+)\.$/.exec(copy.keyFigures?.note ?? '')?.[1]
  const page = copy.cover.contents.find((row) => row.title === copy.titles.calculation)?.page
  return shown === page ? [] : [`Verweis auf Seite ${shown}, Gesamtrechnung auf ${page}`]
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

/** Alle Prüfungen, die ein Bericht für sich allein bestehen muss. */
export const reportErrors = (report: CustomerReport, copy: CustomerReportCopy): string[] => [
  ...tableSumErrors(copy),
  ...resultChartErrors(report),
  ...deviceErrors(copy),
  ...tariffBarErrors(report),
  ...yieldErrors(report),
  ...adviceErrors(report),
  ...pageReferenceErrors(copy),
]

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
  const { pv, storage, tariff } = copy
  const plantTexts = (page: typeof pv | typeof storage) =>
    page
      ? textsIn([
          page.plant.chapter.title,
          page.plant.chapter.subtitle,
          page.tiles,
          // Bei Enge lässt die Achse einzelne Jahreszahlen weg.
          page.plant.payback && { ...page.plant.payback, yearLabels: [] },
          page.plant.noChart,
          page.notice,
        ])
      : []
  return {
    pv: pv
      ? [
          ...plantTexts(pv),
          ...textsIn([pv.yieldTitle, pv.legend, pv.months, pv.partsTitle]),
          sentence(pv.yield),
          ...table(pv.parts),
          sentence(pv.perKwh),
          ...copy.footnotes.pv,
        ]
      : [],
    storage: storage
      ? [
          ...plantTexts(storage),
          ...textsIn([storage.costsTitle, storage.benefitsTitle]),
          ...table(storage.costs),
          ...table(storage.benefits),
          ...textsIn([storage.comparison?.title, storage.comparison?.sentence]),
          ...table(storage.comparison?.table),
          ...copy.footnotes.storage,
        ]
      : [],
    tariff: tariff
      ? [
          copy.titles.tariff,
          ...textsIn([tariff.subtitle, tariff.note, tariff.whyTwice, tariff.spotAndPv]),
          ...tariff.bars.flatMap((bar) => textsIn([bar.name, bar.sub, bar.amount])),
          ...textsIn([tariff.spot?.title, tariff.spot?.legend, tariff.spot?.months]),
          sentence(tariff.spot?.sentence ?? null),
          ...textsIn([tariff.advice]),
          ...copy.footnotes.tariff,
        ]
      : [],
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
