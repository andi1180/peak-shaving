import { countryDisplay } from 'shared'

import { PRINT_COMPANY, REPORT_CONTACT } from '@/lib/company'
import { formatTimeLabel, localDateKey } from '@/lib/local-time'

import type { BriefPeaks, CustomerBrief } from './customer-brief'
import {
  customerBriefCopy,
  exactEur,
  NONE_SENTENCE,
  noPaybackChart,
  number,
  PART_LABEL,
  PAYBACK_TITLE,
  paybackCopyOf,
  paybackText,
  plain,
  PLANT_NAME,
  strong,
  WITHOUT_FEE,
  type BriefPaybackCopy,
  type BriefRun,
  type CustomerBriefCopy,
} from './customer-brief-copy'
import {
  customerReportPageNumber,
  type CustomerReport,
  type CustomerReportChapterId,
  type ReportCostLever,
  type ReportHeadline,
  type ReportToday,
} from './customer-report'
import { reportAssumptionsCopy, type ReportAssumptionsCopy } from './customer-report-assumptions'
import {
  chapterFootnotesOf,
  reportPvCopy,
  reportStorageCopy,
  reportTariffCopy,
  type ReportPvCopy,
  type ReportStorageCopy,
  type ReportTariffCopy,
} from './customer-report-chapters-copy'
import { reportOutlookCopy, type ReportOutlookCopy } from './customer-report-outlook'
import { fixed1, upTo, type ReportTableCopy, type ReportTile } from './customer-report-text'
import type { CostPartKey } from './report-costs'

/**
 * Alle Texte des Berichts, für denselben Leser wie die Kurzfassung (Kunde ohne Fachwissen). Was dort
 * schon formuliert ist, wird von dort genommen (`brief`).
 */

export type { ReportTableCopy, ReportTableRowCopy, ReportTile } from './customer-report-text'

export type CustomerReportCopy = {
  headerRight: string
  /** Die Texte der Kurzfassung desselben Falls. */
  brief: CustomerBriefCopy
  cover: {
    title: string
    subtitle: string
    customerLabel: string
    meta: { label: string; value: string }[]
    contentsTitle: string
    contents: { title: string; page: string }[]
  }
  titles: Record<CustomerReportChapterId, string>
  headline: BriefRun[]
  keyFigures: { title: string; table: ReportTableCopy; note: string | null } | null
  today: {
    title: string
    /** „ohne Gebühr für Stromspitzen", wo kein Satz es sagt. */
    note: string | null
    total: string
    period: string
    sentence: BriefRun[] | null
    table: ReportTableCopy
  } | null
  tiles: ReportTile[]
  consumption: {
    tiles: ReportTile[]
    chart: NonNullable<CustomerBriefCopy['peaks']>
    /** Die Säulen für den Baustein der Stromspitzen. */
    bars: BriefPeaks
  } | null
  pv: ReportPvCopy | null
  storage: ReportStorageCopy | null
  tariff: ReportTariffCopy | null
  calculation: {
    subtitle: string
    paybackTitle: string
    payback: BriefPaybackCopy | null
    noChart: string | null
  } | null
  outlook: ReportOutlookCopy | null
  assumptions: ReportAssumptionsCopy
  closing: {
    title: string
    text: string
    contactLabel: string
    contact: { name: string; role: string; phone: string; email: string }
    lines: string[]
  }
  footnotes: Record<CustomerReportChapterId, string[]>
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

const REPORT_TITLE = 'Wirtschaftlichkeitsanalyse'

const SUBTITLE: Record<CustomerReport['subject'], string> = {
  both: 'PV-Anlage und Batteriespeicher',
  pv: 'PV-Anlage',
  storage: 'Batteriespeicher',
  tariff: 'Stromtarif',
}

// ── Das Wichtigste ──────────────────────────────────────────────────────────────────────────────

function headlineOf(h: ReportHeadline): BriefRun[] {
  switch (h.kind) {
    case 'falls': {
      const difference = h.startEur - h.endEur
      return [
        plain('Ihre Stromkosten sinken von '),
        strong(exactEur(h.startEur)),
        plain(` auf ${h.upperBound ? 'bestenfalls ' : ''}`),
        strong(exactEur(h.endEur)),
        plain(' pro Jahr. '),
        ...(h.contractEur !== null
          ? [
              strong(exactEur(h.contractEur)),
              plain(' davon bringt Ihr neuer Vertragspreis von selbst, ohne Investition.'),
            ]
          : [
              plain(`Das sind ${h.upperBound ? 'bis zu ' : ''}`),
              strong(exactEur(difference)),
              plain(' weniger.'),
            ]),
      ]
    }
    case 'rises':
      return h.measuredDays === null
        ? [
            plain('Durch Ihren neuen Vertragspreis steigen Ihre Stromkosten von '),
            strong(exactEur(h.startEur)),
            plain(` auf ${h.upperBound ? 'bestenfalls ' : ''}`),
            strong(exactEur(h.endEur)),
            plain(' pro Jahr. Ohne die Maßnahmen wären es '),
            strong(exactEur(h.withoutMeasuresEur)),
            plain('.'),
          ]
        : [
            plain('Mit Ihrem neuen Vertragspreis wären Ihre Stromkosten in den '),
            plain(`${h.measuredDays} gemessenen Tagen von `),
            strong(exactEur(h.startEur)),
            plain(' auf '),
            strong(exactEur(h.endEur)),
            plain(' gestiegen. Ohne die Maßnahmen wären es '),
            strong(exactEur(h.withoutMeasuresEur)),
            plain(' gewesen.'),
          ]
    case 'measured':
      return [
        plain(`In den ${h.days} gemessenen Tagen hätten Sie `),
        strong(exactEur(h.savedEur)),
        plain(' gespart.'),
      ]
    case 'unknown-tariff':
      return [
        plain(
          'Ihren heutigen Stromtarif kennen wir nicht. Deshalb zeigen wir, was die Anlage spart, aber nicht Ihre Stromkosten.',
        ),
      ]
    case 'none':
      return [plain(NONE_SENTENCE[h.reason])]
    case 'saving':
      return [
        plain(`Sie sparen ${h.upperBound ? 'bis zu ' : 'rund '}`),
        strong(exactEur(h.eur)),
        plain(' pro Jahr.'),
      ]
  }
}

const headerRightOf = (name: string, { customerName }: CustomerBrief) =>
  customerName ? `${name} für ${customerName}` : name

const beforeText = (b: CustomerBrief) => (b.privat ? 'Vor Förderung.' : 'Vor Förderung und Steuer.')

function keyFiguresOf(report: CustomerReport): CustomerReportCopy['keyFigures'] {
  const k = report.keyFigures
  if (!k) return null
  const { brief } = report
  const anyUpper = k.upperBound.some(Boolean)
  const together = k.plants.length > 1
  const row = (label: string, plants: string[], total: string, emphasis = false) => ({
    cells: [label, ...plants, ...(together ? [total] : [])].map((text) => ({ text })),
    emphasis,
  })
  const years = (value: number, upper: boolean) =>
    `${upper && Number.isFinite(value) ? 'frühestens ' : ''}${paybackText(value)}`
  const page = customerReportPageNumber(report, 'calculation')
  return {
    title: 'Was Sie zahlen und was Sie bekommen',
    table: {
      columns: ['', ...k.plants.map((id) => PLANT_NAME[id]), ...(together ? ['Zusammen'] : [])],
      rows: [
        row('Einmalige Investition', k.investment.map(exactEur), exactEur(sum(k.investment))),
        row(
          'Ersparnis pro Jahr',
          k.saving.map((eur, i) => upTo(k.upperBound[i]!, eur)),
          upTo(anyUpper, sum(k.saving)),
        ),
        row(
          'Bezahlt nach',
          k.payback.plants.map((value, i) => years(value, k.upperBound[i]!)),
          years(k.payback.total, anyUpper),
          true,
        ),
        row(
          `Das bleibt nach ${brief.horizonYears} ${brief.horizonYears === 1 ? 'Jahr' : 'Jahren'}`,
          k.remaining.map((eur, i) => upTo(k.upperBound[i]!, eur)),
          upTo(anyUpper, sum(k.remaining)),
        ),
      ],
    },
    note: page === null ? null : `${beforeText(brief)} Die ganze Rechnung steht auf Seite ${page}.`,
  }
}

// ── Stromkosten heute ───────────────────────────────────────────────────────────────────────────

const LEVER: Record<ReportCostLever, string> = {
  pv: 'PV-Anlage',
  tariff: 'Tarifwechsel',
  storage: 'Speicher',
}

function supplierText({ surcharge, baseFee }: ReportToday['supplier']): string {
  const extras = [...(surcharge ? ['Aufschlag'] : []), ...(baseFee ? ['Grundgebühr'] : [])]
  return `Preis Ihres Lieferanten${extras.length > 0 ? `, mit ${extras.join(' und ')}` : ''}`
}

function paidForText(key: CostPartKey, report: CustomerReport): string {
  const german = report.country === 'DE'
  switch (key) {
    case 'energy':
      return supplierText(report.today!.supplier)
    case 'grid':
      return german
        ? 'Transport des Stroms und Zähler'
        : 'Transport des Stroms, Netzverluste, Zähler'
    case 'peaks': {
      if (german) return 'Leistungspreis auf die höchste Viertelstunde im Jahr'
      const period = report.brief.peaks?.fee === 'year' ? 'im Jahr' : 'im Monat'
      return `Leistungspreis und Förderbeitrag auf die höchste Viertelstunde ${period}`
    }
    case 'levies':
      return german
        ? 'Gesetzliche Abgaben, zum Beispiel Stromsteuer, Umlagen und Konzessionsabgabe'
        : 'Gesetzliche Abgaben, zum Beispiel Elektrizitätsabgabe und Beiträge für Ökostrom'
  }
}

function todayOf(report: CustomerReport): CustomerReportCopy['today'] {
  const t = report.today
  if (!t) return null
  const days = t.measuredDays
  const period = days === null ? 'pro Jahr' : `in ${days} Tagen`
  const p = t.perKwh
  const sentence = p && [
    plain('Umgerechnet zahlen Sie heute '),
    strong(`${fixed1(p.cent)} Cent je Kilowattstunde`),
    plain(
      `, ${t.peakFeeOmitted ? WITHOUT_FEE : 'alles eingerechnet'}. ` +
        `${p.gridOnly ? 'Bezug aus dem Netz' : 'Ihr Verbrauch'}: ${number(p.kwh)}\u00a0kWh ` +
        `${days === null ? 'im Jahr' : period}.` +
        (t.feedInEur !== 0
          ? ` Für eingespeisten Strom bekommen Sie ${exactEur(-t.feedInEur)} zurück, das ist hier noch nicht abgezogen.`
          : ''),
    ),
  ]
  // Senkt keine Massnahme einen Teil, entfällt die Spalte „Das senkt".
  const columnCount = t.parts.some((part) => part.levers.length > 0) ? 5 : 4
  const table: ReportTableCopy = {
    columns: ['Teil', 'Was Sie damit bezahlen', period, 'Anteil', 'Das senkt'],
    rows: [
      ...t.parts.map((part) => ({
        cells: [
          { text: PART_LABEL[part.key], bold: true, part: part.key },
          { text: paidForText(part.key, report) },
          { text: exactEur(part.eur) },
          { text: `${fixed1(part.sharePercent)}\u00a0%` },
          { text: part.levers.map((lever) => LEVER[lever]).join(', ') || '–' },
        ],
        emphasis: false,
      })),
      ...(t.feedInEur !== 0
        ? [
            {
              cells: [
                { text: 'Einspeisung', bold: true },
                { text: 'Vergütung für Strom, den Sie ins Netz liefern' },
                { text: exactEur(t.feedInEur) },
                { text: '' },
                { text: '' },
              ],
              emphasis: false,
            },
          ]
        : []),
      {
        cells: [
          { text: 'Zusammen' },
          { text: '' },
          { text: exactEur(t.totalEur) },
          { text: `${fixed1(sum(t.parts.map((part) => part.sharePercent)))}\u00a0%` },
          { text: '' },
        ],
        emphasis: true,
      },
    ],
  }
  return {
    title: 'Ihre Stromkosten heute',
    note: t.peakFeeOmitted && !sentence ? WITHOUT_FEE : null,
    total: exactEur(t.totalEur),
    period,
    sentence,
    table: {
      columns: table.columns.slice(0, columnCount),
      rows: table.rows.map((r) => ({ ...r, cells: r.cells.slice(0, columnCount) })),
    },
  }
}

const kwText = (kw: number) => `${fixed1(kw)}\u00a0kW`

function momentText({ utcMs, timeZone }: { utcMs: number; timeZone: string }): string {
  const [year, month, day] = localDateKey(utcMs, timeZone).split('-')
  return `am ${day}.${month}.${year} um ${formatTimeLabel(utcMs, timeZone)} Uhr`
}

function consumptionOf(report: CustomerReport): CustomerReportCopy['consumption'] {
  const c = report.consumption
  if (!c) return null
  const { monthsLong, monthsShort } = countryDisplay(report.country)
  const kwh = (value: number) => `${number(value)}\u00a0kWh`
  const what = c.gridOnly ? 'Bezug aus dem Netz' : 'Verbrauch'
  return {
    tiles: [
      {
        label: `${what} ${c.fullYear ? 'im Jahr' : `in ${c.measuredDays} Tagen`}`,
        value: kwh(c.totalKwh),
        sub: 'alle 15 Minuten gemessen',
        accent: false,
      },
      {
        label: 'Im Schnitt pro Tag',
        value: kwh(c.perDayKwh),
        sub: `aus ${c.measuredDays} gemessenen Tagen`,
        accent: false,
      },
      {
        label: 'Höchste Leistung',
        value: kwText(c.highest.kw),
        sub: momentText(c.highest),
        accent: false,
      },
    ],
    chart: {
      title: c.gridOnly ? 'Ihr Strom aus dem Netz' : 'Ihr Stromverbrauch',
      sentence: c.extremes
        ? `Am meisten Strom${c.gridOnly ? ' aus dem Netz' : ''} brauchen Sie im ` +
          `${monthsLong[c.extremes.most - 1]}, am wenigsten im ${monthsLong[c.extremes.least - 1]}.`
        : 'Gezeigt sind die gemessenen Monate, am Rand auch angefangene.',
      legendBase: null,
      legendAbove: null,
      legendNumber: `Zahl: ${c.gridOnly ? 'Strom aus dem Netz' : 'Verbrauch'} im Monat in kWh`,
      months: c.months.map((m) => ({ label: monthsShort[m.month - 1]!, value: number(m.kwh) })),
    },
    bars: {
      country: report.country,
      fee: 'month',
      hasAbove: false,
      months: c.months.map((m) => ({
        yearMonth: String(m.month),
        month: m.month,
        kw: m.kwh,
        aboveKw: 0,
      })),
    },
  }
}

function tilesOf(report: CustomerReport): ReportTile[] {
  const t = report.peakTiles
  if (!t) return []
  const withPv = report.peaksWithPv === 'after-pv'
  return [
    {
      label: withPv ? 'Höchste Spitze mit PV-Anlage' : 'Höchste Spitze',
      value: kwText(t.highest.kw),
      sub: momentText(t.highest),
      accent: false,
    },
    ...(t.monthlyMeanKw !== null
      ? [
          {
            label: 'Schnitt der Monatsspitzen',
            value: kwText(t.monthlyMeanKw),
            sub: withPv ? 'mit PV-Anlage, geschätzt' : 'Grundlage der Gebühr heute',
            accent: false,
          },
        ]
      : []),
    ...(t.withStorage
      ? [
          {
            label: 'Mit Speicher bestenfalls',
            value: kwText(t.withStorage.kw),
            sub: `spart bis zu ${exactEur(t.withStorage.savingEur)} pro Jahr`,
            accent: true,
          },
        ]
      : []),
  ]
}

// ── Gesamtrechnung ──────────────────────────────────────────────────────────────────────────────

function calculationOf(report: CustomerReport): CustomerReportCopy['calculation'] {
  const { brief } = report
  const st = brief.steps
  if (!st) return null
  const after = {
    'subsidy-tax': 'nach Förderung und Steuer',
    tax: 'nach Steuer',
    subsidy: 'nach Förderung',
    none: brief.privat ? 'vor Förderung' : 'vor Förderung und Steuer',
  }[st.result.includes]
  return {
    subtitle: st.tax
      ? 'Erst die Anlage, dann die Förderung, dann die Steuer.'
      : 'Erst die Anlage, dann die Förderung.',
    paybackTitle: PAYBACK_TITLE,
    payback: report.resultPayback
      ? paybackCopyOf(
          report.resultPayback,
          sum(st.investment) - sum(st.subsidy.values.map((v) => v ?? 0)),
          `${st.plants.length > 1 ? 'PV-Anlage und Speicher zusammen, ' : ''}${after}`,
        )
      : null,
    noChart: report.resultPayback ? null : noPaybackChart(brief.horizonYears),
  }
}

// ── Fussnoten ───────────────────────────────────────────────────────────────────────────────────

function footnotesOf(
  report: CustomerReport,
  copy: CustomerBriefCopy,
): Omit<CustomerReportCopy['footnotes'], 'outlook' | 'assumptions'> {
  const f = copy.footnotes
  const { brief } = report
  const shown = (lines: (string | null)[]) => lines.filter((line) => line !== null)
  return {
    // Dieselben Zeilen wie auf Seite 1 der Kurzfassung.
    summary: shown([
      f.amounts,
      f.pvEstimated,
      f.storageMax,
      f.estimate,
      f.withPeakFee,
      f.basis,
      f.ratesAsOf,
    ]),
    costs: shown([
      brief.peaks?.hasAbove ? 'Rot ist der bestmögliche Fall im Rückblick.' : null,
      `Alle Beträge ${brief.priceLabel}.`,
      f.ratesAsOf,
      brief.peaks === null || report.peaksWithPv === null
        ? null
        : report.peaksWithPv === 'not-credited'
          ? 'Die PV-Anlage ist bei den Spitzen nicht angerechnet, weil die Sonne nicht verlässlich scheint, wenn die Spitze kommt.'
          : 'Spitzen nach Abzug der geschätzten PV-Erzeugung.',
    ]),
    ...chapterFootnotesOf(report, copy),
    calculation: shown([
      f.tax,
      'Gleichbleibende Preise. Ohne Wartung und Versicherung. Schätzung, keine Zusage.',
    ]),
  }
}

// ── Bericht ─────────────────────────────────────────────────────────────────────────────────────

export function customerReportCopy(report: CustomerReport): CustomerReportCopy {
  const { brief: b, cover } = report
  const brief = customerBriefCopy(b)
  const today = todayOf(report)
  const outlook = report.outlook && reportOutlookCopy(report.outlook)
  const assumptions = reportAssumptionsCopy(report.assumptions, b.priceLabel)
  const subtitle = SUBTITLE[report.subject]
  const titles: Record<CustomerReportChapterId, string> = {
    summary: 'Das Wichtigste auf einer Seite',
    costs: today ? today.title : 'Ihre Stromspitzen',
    pv: 'Ihre PV-Anlage',
    storage: 'Ihr Batteriespeicher',
    tariff: 'Ihr Stromtarif',
    calculation: (b.steps?.plants.length ?? 0) > 1 ? 'Die Gesamtrechnung' : 'Die Rechnung',
    outlook: 'Ausblick: Wenn sich die Preise ändern',
    assumptions: 'Annahmen und Grenzen',
  }
  const created = `Erstellt am ${cover.printedAt}`
  return {
    headerRight: headerRightOf('Bericht', b),
    brief,
    cover: {
      title: REPORT_TITLE,
      subtitle,
      customerLabel: 'Erstellt für',
      meta: [
        ...(cover.period ? [{ label: 'Messzeitraum', value: cover.period }] : []),
        { label: 'Erstellt am', value: cover.printedAt },
      ],
      contentsTitle: 'Inhalt',
      contents: report.pages.flatMap((id, i) =>
        id === 'cover' || id === 'closing' ? [] : [{ title: titles[id], page: String(i + 1) }],
      ),
    },
    titles,
    headline: headlineOf(report.headline),
    keyFigures: keyFiguresOf(report),
    today,
    tiles: tilesOf(report),
    consumption: consumptionOf(report),
    pv: reportPvCopy(report, brief),
    storage: reportStorageCopy(report, brief),
    tariff: reportTariffCopy(report),
    calculation: calculationOf(report),
    outlook,
    assumptions,
    closing: {
      title: 'Sprechen wir über Ihre Zahlen.',
      text: 'Diese Auswertung ist der Ausgangspunkt, nicht das Angebot. Wir gehen sie mit Ihnen durch und prüfen die Annahmen gemeinsam.',
      contactLabel: 'Ihr Ansprechpartner',
      contact: { ...REPORT_CONTACT },
      lines: [
        [PRINT_COMPANY.name, PRINT_COMPANY.street, PRINT_COMPANY.city, PRINT_COMPANY.web].join(
          ' · ',
        ),
        `${REPORT_TITLE} ${subtitle}`,
        cover.period ? `Messzeitraum ${cover.period} · ${created}` : created,
      ],
    },
    footnotes: {
      ...footnotesOf(report, brief),
      outlook: outlook?.footnotes ?? [],
      assumptions: assumptions.footnotes,
    },
  }
}

/**
 * Dieselben Texte für „Das Wichtigste auf einer Seite" im Detailbericht: eigener Name in der Kopfzeile,
 * und kein Verweis auf die Gesamtrechnung, weil es dort keine gibt.
 */
export function detailReportCopy(report: CustomerReport): CustomerReportCopy {
  const copy = customerReportCopy(report)
  const { keyFigures } = copy
  return {
    ...copy,
    headerRight: headerRightOf('Detailbericht', report.brief),
    keyFigures: keyFigures && {
      ...keyFigures,
      note: keyFigures.note === null ? null : beforeText(report.brief),
    },
  }
}
