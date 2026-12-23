import {
  roundBriefEur,
  type BriefMeasure,
  type BriefRingPart,
  type CustomerBrief,
} from './customer-brief'

/**
 * Alle Texte der Kurzfassung. Leser ist ein Kunde ohne Fachwissen: kurze Sätze, „Solaranlage",
 * „bezahlt nach", „Stromspitzen". Beträge ab 1.000 € auf Hunderter, darunter auf Zehner, mit „rund"
 * oder „bis zu"; Investition und Förderung auf den Euro; Jahre mit einer Nachkommastelle.
 */
export type BriefRun = { text: string; bold: boolean }

/** Ein Kapitelkopf: Nummer im Kreis, Titel, Untertitel. */
export type BriefChapter = { number: number; title: string; subtitle: string }

export type BriefDualHalf = { title: string; label: string; number: string; unit: string }

/** Eine Zeile der Schritt-Tabelle; `perYear` hängt „, pro Jahr" an (bei Platzmangel darunter). */
export type BriefStepRow = {
  label: string
  perYear: boolean
  values: string[]
  emphasis: boolean
}

export type BriefStepsCopy = {
  columns: string[]
  sections: { title: string; rows: BriefStepRow[]; note: string | null }[]
  /** Satz unter der Tabelle (Steuer erklärt bzw. nicht eingerechnet); `null` ohne. */
  after: string | null
}

export type BriefResultCopy = {
  title: string
  left: { label: string; number: string | null; unit: string | null; text: string | null }
  right: { label: string; amount: string }
  sub: string
}

export type CustomerBriefCopy = {
  headerRight: string
  /** Fall beide: Titel über dem Kasten. */
  pageTitle: string | null
  chapters: { pv: BriefChapter | null; storage: BriefChapter | null; total: BriefChapter | null }
  hero: {
    label: string
    atLeast: string | null
    /** Die grosse Zahl („6,4" bzw. „27.100 €"); `null` im Fall „keine Ersparnis". */
    number: string | null
    unit: string | null
    /** Zeilen unter der grossen Zahl. */
    sub: string[]
    /** Geteilter Kasten (Fall Speicher mit starkem Tarifwechsel); dann gelten die Felder oben nicht. */
    split: {
      left: { label: string; amount: string; sub: string }
      right: { label: string; number: string; unit: string; sub: string | null }
    } | null
    /** Fall beide: zwei gleich grosse Hälften und eine Zeile für beide zusammen. */
    dual: { left: BriefDualHalf; right: BriefDualHalf; together: BriefRun[] } | null
  }
  tiles: BriefTilesCopy | null
  secondTiles: BriefTilesCopy | null
  payback: BriefPaybackCopy | null
  secondPayback: BriefPaybackCopy | null
  costs: { title: string; rows: { label: string; amount: string; emphasis: boolean }[] } | null
  tariffLine: string | null
  /** Der Tarifwechsel als Kachel, wenn er mindestens so viel bringt wie die Hauptmaßnahme. */
  tariffTile: { label: string; amount: string; sub: string } | null
  peaks: { title: string; sentence: string; legendBase: string; legendAbove: string | null } | null
  ring: {
    title: string
    qualifier: string
    total: string
    perYear: string
    legend: { key: BriefRingPart['key']; label: string; amount: string }[]
    notes: string[]
  } | null
  ringSentence: string | null
  storageAside: { title: string; body: BriefRun[] } | null
  outlook: {
    title: string
    sentence: string
    rows: { label: string; value: string; years: number | null }[]
  } | null
  advice: { title: string; text: string } | null
  priceTable: {
    title: string
    columns: string[]
    rows: { label: string; values: string[] }[]
  } | null
  steps: BriefStepsCopy | null
  result: BriefResultCopy | null
  /** Seite 1, Seite 2 und die Seite der Gesamtrechnung (Fall beide: Seite 3). */
  footnotes: { page1: string[]; page2: string[]; page3: string[] }
}

export type BriefTilesCopy = {
  invest: { label: string; amount: string; sub: string[] }
  saving: { label: string; amount: string; sub: string[] }
}

export type BriefPaybackCopy = {
  title: string
  startAmount: string
  endAmount: string
  paid: string
  yearLabels: string[]
}

const number = (value: number, digits = 0) =>
  new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits }).format(value)

/** „27.100 €" — gerundet nach der Regel der Kurzfassung, Minus als „−". */
export function briefEur(eur: number): string {
  const rounded = roundBriefEur(eur)
  return `${rounded < 0 ? '−' : ''}${number(Math.abs(rounded))} €`
}

/** Auf den Euro genau (Investition, Förderung). */
export function exactEur(eur: number): string {
  const rounded = Math.round(eur)
  return `${rounded < 0 ? '−' : ''}${number(Math.abs(rounded))} €`
}

/** Jahre mit einer Nachkommastelle, nie unter 0,1. */
export function yearsNumber(years: number): string {
  return number(Math.max(0.1, Math.round(years * 10) / 10), 1)
}

const isOne = (years: number) => yearsNumber(years) === '1'
/** Dativ: „nach 6,4 Jahren", „nach 1 Jahr". */
export const yearsDative = (years: number) =>
  `${yearsNumber(years)} ${isOne(years) ? 'Jahr' : 'Jahren'}`
/** Nominativ: „6,8 Jahre", „1 Jahr". */
export const yearsNominative = (years: number) =>
  `${yearsNumber(years)} ${isOne(years) ? 'Jahr' : 'Jahre'}`

const qualifierOf = (upperBound: boolean) => (upperBound ? 'bis zu' : 'rund')

const periodOf = (measuredDays: number | null) =>
  measuredDays === null ? 'jedes Jahr' : `in ${measuredDays} Tagen`

const PAYBACK_LABEL = {
  pv: 'Ihre Solaranlage hat sich bezahlt nach',
  storage: 'Ihr Speicher hat sich bezahlt nach',
} as const

const AFTER_LINE = 'Danach bleibt die Ersparnis Ihnen, Jahr für Jahr.'
const unitOf = (years: number) => (isOne(years) ? 'Jahr' : 'Jahren')

function heroOf(b: CustomerBrief): CustomerBriefCopy['hero'] {
  const h = b.hero
  if (h.kind === 'dual') {
    const half = (title: string, years: number, atLeast: boolean): BriefDualHalf => ({
      title,
      label: `ist bezahlt nach${atLeast ? ' frühestens' : ''}`,
      number: yearsNumber(years),
      unit: unitOf(years),
    })
    const t = h.together
    return {
      label: '',
      atLeast: null,
      number: null,
      unit: null,
      sub: [],
      split: null,
      dual: {
        left: half('Ihre Solaranlage', h.pvYears, false),
        right: half('Ihr Batteriespeicher', h.storageYears, h.storageAtLeast),
        together: [
          { text: 'Zusammen: ', bold: false },
          { text: `${qualifierOf(t.upperBound)} ${briefEur(t.eur)} pro Jahr`, bold: true },
          { text: `, bezahlt nach${t.upperBound ? ' frühestens' : ''} `, bold: false },
          { text: yearsDative(t.years), bold: true },
          { text: '.', bold: false },
        ],
      },
    }
  }
  if (h.kind === 'split') {
    return {
      label: '',
      atLeast: null,
      number: null,
      unit: null,
      sub: [],
      split: {
        left: {
          label: `Sie sparen jedes Jahr ${qualifierOf(h.upperBound)}`,
          amount: briefEur(h.totalEur),
          sub: `davon rund ${briefEur(h.tariffEur)} ohne Investition, nur durch den Tarif`,
        },
        right: {
          label: `${PAYBACK_LABEL.storage}${h.atLeast ? ' frühestens' : ''}`,
          number: yearsNumber(h.years),
          unit: unitOf(h.years),
          sub: h.afterLine ? AFTER_LINE : null,
        },
      },
      dual: null,
    }
  }
  if (h.kind === 'payback') {
    return {
      label: PAYBACK_LABEL[h.subject],
      atLeast: h.atLeast ? 'frühestens' : null,
      number: yearsNumber(h.years),
      unit: unitOf(h.years),
      sub: h.afterLine ? [AFTER_LINE] : [],
      split: null,
      dual: null,
    }
  }
  if (h.kind === 'saving') {
    const period = periodOf(h.measuredDays)
    const label =
      h.subject === 'pv'
        ? `Ihre Solaranlage spart Ihnen ${period} rund`
        : h.existingStorage
          ? `Mit dem passenden Tarif und Ihrem Speicher sparen Sie ${period} rund`
          : `Sie sparen ${period} rund`
    return {
      label,
      atLeast: null,
      number: briefEur(h.eur),
      unit: null,
      sub:
        h.subject === 'tariff'
          ? [
              'ohne Investition',
              h.existingStorage
                ? 'Sie wechseln den Tarif und nutzen Ihren Speicher besser.'
                : 'Sie wechseln nur den Tarif.',
            ]
          : [],
      split: null,
      dual: null,
    }
  }
  return {
    label: h.unknownTariff
      ? 'Ihren heutigen Stromtarif kennen wir nicht. Deshalb können wir hier keine Ersparnis ausweisen.'
      : 'Mit den heutigen Daten finden wir für Sie keine Ersparnis.',
    atLeast: null,
    number: null,
    unit: null,
    sub: [],
    split: null,
    dual: null,
  }
}

/** Mit Kapitelköpfen (Fall beide, Fall Solaranlage mit Investition). */
const hasChapters = (b: CustomerBrief) =>
  b.case === 'both' || (b.case === 'pv' && b.measure !== null)

const STORAGE_SOURCE = {
  peaks: 'weniger Netzgebühr für Stromspitzen',
  loadShift: 'weil er günstig lädt',
  both: 'weil er günstig lädt und Spitzen abfängt',
} as const

function savingReason(b: CustomerBrief, m: BriefMeasure): string {
  if (m.kind === 'pv')
    return hasChapters(b) ? 'weniger Strom vom Netz' : 'weil Sie weniger Strom kaufen'
  if (b.case === 'both') return STORAGE_SOURCE[m.mainly]
  const parts = m.parts
  if (parts.loadShift && parts.peaks) return 'weil der Speicher günstig lädt und Spitzen senkt'
  return parts.peaks ? 'weil der Speicher teure Spitzen senkt' : 'weil der Speicher günstig lädt'
}

function tilesOf(
  b: CustomerBrief,
  t: CustomerBrief['tiles'],
  m: BriefMeasure | null,
): BriefTilesCopy | null {
  if (!t || !m) return null
  // Der Gerätename steht vollständig in einer eigenen Zeile, bei Bedarf umbrochen.
  const detail =
    m.kind === 'pv'
      ? [m.pvKwp !== null ? `Solaranlage mit ${number(m.pvKwp, 1)} kWp` : 'Solaranlage']
      : [`Speicher mit ${number(m.device!.usableKwh, 1)} kWh`, m.device!.name]
  const split = b.hero.kind === 'split'
  // Investition vor Förderung (Schritt 1) — „nach Förderung" gibt es auf diesen Seiten nicht.
  return {
    invest: {
      label: split ? 'Der Speicher kostet einmalig' : 'Sie investieren einmalig',
      amount: exactEur(t.investEur),
      sub: detail,
    },
    saving: {
      label: split
        ? `Der Speicher spart davon jedes Jahr ${qualifierOf(t.upperBound)}`
        : `Sie sparen jedes Jahr ${qualifierOf(t.upperBound)}`,
      amount: briefEur(t.savingEur),
      sub: [savingReason(b, m)],
    },
  }
}

function paybackOf(
  b: CustomerBrief,
  p: CustomerBrief['payback'],
  kind: 'pv' | 'storage',
): BriefPaybackCopy | null {
  if (!p) return null
  const end = p.points.at(-1)!.eur
  return {
    title:
      b.case === 'both'
        ? kind === 'pv'
          ? 'So kommt das Geld für die Solaranlage zurück'
          : 'So kommt das Geld für den Speicher zurück'
        : b.hero.kind === 'split'
          ? 'So kommt das Geld für den Speicher zurück'
          : 'So kommt Ihr Geld zurück',
    startAmount: exactEur(p.points[0]!.eur),
    endAmount: `${end > 0 ? '+' : ''}${briefEur(end)}`,
    paid: 'bezahlt',
    yearLabels: p.points.map((pt) =>
      pt.year === 0 ? 'Start' : pt.year === p.years ? `${pt.year} Jahre` : String(pt.year),
    ),
  }
}

const COST_LABEL = {
  today: 'Heute',
  'new-price': 'Neuer Strompreis',
  contract: 'Neuer Vertragspreis',
  'with-pv': 'Mit Solaranlage',
} as const

function costsOf(b: CustomerBrief): CustomerBriefCopy['costs'] {
  const c = b.costs
  if (!c) return null
  const existing = b.hero.kind === 'saving' && b.hero.existingStorage
  return {
    title:
      c.measuredDays === null
        ? 'Ihre Stromkosten pro Jahr'
        : `Ihre Stromkosten in ${c.measuredDays} Tagen`,
    rows: c.bars.map((bar) => ({
      label:
        bar.id === 'recommended'
          ? existing
            ? 'Mit Tarif und Speicher'
            : 'Mit passendem Tarif'
          : COST_LABEL[bar.id],
      amount: briefEur(bar.eur),
      emphasis: bar.emphasis,
    })),
  }
}

const VERDICT_SENTENCE = 'Ein Speicher rechnet sich mit den heutigen Daten für Sie nicht.'
const verdictInPeaks = (b: CustomerBrief) =>
  b.case === 'pv' && b.measure !== null && b.storageAside?.kind === 'verdict' && b.peaks !== null

function peaksOf(b: CustomerBrief): CustomerBriefCopy['peaks'] {
  const p = b.peaks
  if (!p) return null
  // Im Speicherkapitel (Fall beide) ist es der empfohlene Speicher.
  const article = b.case === 'both' ? 'der' : 'ein'
  const sentences = [
    'Jeder Balken ist ein Tag.',
    ...(p.fee
      ? [
          `Je höher die höchste Spitze im ${p.fee === 'year' ? 'Jahr' : 'Monat'}, desto mehr Netzgebühr zahlen Sie.`,
        ]
      : []),
    ...(p.capSegments
      ? [`${article === 'der' ? 'Der' : 'Ein'} Speicher kann die roten Spitzen abfangen.`]
      : []),
    // Fall Solaranlage mit Rechnung: der Satz zum Speicher steht hier statt in einem eigenen Kasten.
    ...(verdictInPeaks(b) ? [VERDICT_SENTENCE] : []),
  ]
  return {
    title: p.fullYear ? 'Ihre Stromspitzen im letzten Jahr' : 'Ihre Stromspitzen',
    sentence: sentences.join(' '),
    legendBase: 'Höchste Leistung pro Tag',
    legendAbove: p.capSegments
      ? `Das kann ${article === 'der' ? 'der' : 'ein'} Speicher abfangen`
      : null,
  }
}

const RING_LABEL: Record<BriefRingPart['key'], string> = {
  pv: 'Solaranlage',
  storage: 'Speicher',
  switch: 'Besserer Tarif',
  control: 'Günstig laden',
  peak: 'Weniger teure Spitzen',
}

/** Teile mit Spitzen sind ein Höchstwert. */
const partUpperBound = (part: BriefRingPart, upperBound: boolean) =>
  upperBound && (part.key === 'storage' || part.key === 'peak')

function ringOf(b: CustomerBrief): CustomerBriefCopy['ring'] {
  const r = b.ring
  if (!r) return null
  return {
    title: r.title === 'who' ? 'Wer spart wie viel?' : 'Woher Ihre Ersparnis kommt',
    qualifier: qualifierOf(r.upperBound),
    total: briefEur(r.totalEur),
    perYear: 'pro Jahr',
    legend: r.parts.map((part) => ({
      key: part.key,
      label: RING_LABEL[part.key],
      amount: `${partUpperBound(part, r.upperBound) ? 'bis zu ' : ''}${briefEur(part.eur)}`,
    })),
    notes: r.negatives.map(
      (n) =>
        `${RING_LABEL[n.key]} allein: ${briefEur(n.eur)} pro Jahr, in der Mitte schon abgezogen.`,
    ),
  }
}

const SENTENCE_SOURCE: Record<BriefRingPart['key'], string> = {
  pv: 'der Solaranlage',
  storage: 'dem Speicher',
  switch: 'dem besseren Tarif',
  control: 'günstigem Laden',
  peak: 'weniger teuren Spitzen',
}

function ringSentenceOf(b: CustomerBrief): string | null {
  const r = b.ringSentence
  if (!r) return null
  return (
    `Ihre Ersparnis von ${qualifierOf(partUpperBound(r.part, r.upperBound))} ${briefEur(r.part.eur)} ` +
    `pro Jahr kommt ganz aus ${SENTENCE_SOURCE[r.part.key]}.`
  )
}

function storageAsideOf(b: CustomerBrief): CustomerBriefCopy['storageAside'] {
  const a = b.storageAside
  if (!a || verdictInPeaks(b)) return null
  const title = 'Und ein Batteriespeicher?'
  if (a.kind === 'verdict') {
    return { title, body: [{ text: VERDICT_SENTENCE, bold: false }] }
  }
  return {
    title,
    body: [
      {
        text: `Er kostet ${exactEur(a.shownInvestmentEur)} und ist ${a.atLeast ? 'frühestens ' : ''}nach `,
        bold: false,
      },
      { text: yearsDative(a.paybackYears), bold: true },
      { text: ' bezahlt.', bold: false },
      ...(a.adviseLater
        ? [
            {
              text: ' Unser Rat: zuerst die Solaranlage, danach den Speicher mit echten Messwerten neu prüfen.',
              bold: false,
            },
          ]
        : []),
    ],
  }
}

const OUTLOOK_LABEL = {
  descriptive: {
    low: 'Strom wird billiger',
    mid: 'Strom wird etwas teurer',
    high: 'Strom wird viel teurer',
  },
  neutral: { low: 'Niedrige Preise', mid: 'Mittlere Preise', high: 'Hohe Preise' },
} as const

function outlookOf(b: CustomerBrief): CustomerBriefCopy['outlook'] {
  const o = b.outlook
  if (!o) return null
  const labels = o.descriptive ? OUTLOOK_LABEL.descriptive : OUTLOOK_LABEL.neutral
  const subject = o.subject === 'pv' ? 'Die Solaranlage' : 'Der Speicher'
  const pronoun = o.subject === 'pv' ? 'sie' : 'er'
  const valid = o.rows.flatMap((row) => (row.years === null ? [] : [row.years]))
  const range = () => {
    const low = yearsNumber(Math.min(...valid))
    const high = yearsNumber(Math.max(...valid))
    return low === high
      ? `nach rund ${yearsDative(Math.min(...valid))}`
      : `nach ${low} bis ${high} Jahren`
  }
  const sentence =
    valid.length === 3
      ? `${subject} ist in allen drei Fällen ${range()} bezahlt.`
      : valid.length === 0
        ? `${subject} rechnet sich in keinem der drei Fälle.`
        : `In ${valid.length === 1 ? 'einem' : 'zwei'} von drei Fällen ist ${subject.toLowerCase()} ` +
          `${range()} bezahlt, sonst rechnet ${pronoun} sich nicht.`
  return {
    title: 'Und wenn sich der Strompreis ändert?',
    sentence,
    rows: o.rows.map((row) => ({
      label: labels[row.key],
      value: row.years === null ? 'rechnet sich nicht' : yearsNominative(row.years),
      years: row.years,
    })),
  }
}

/** Der Förderhinweis als Satz: unverändert, nur ein fehlender Schlusspunkt wird ergänzt. */
function noteSentence(note: string): string {
  return /[.!?…]$/.test(note) ? note : `${note}.`
}

const PLANT_NAME = { pv: 'Solaranlage', storage: 'Speicher' } as const

const ZAHLWORT = [
  '',
  '',
  'zweimal',
  'dreimal',
  'viermal',
  'fünfmal',
  'sechsmal',
  'siebenmal',
  'achtmal',
  'neunmal',
  'zehnmal',
  'elfmal',
  'zwölfmal',
]

/** „rund neunmal so viel" von zwei bis zwölf, darüber „ein Vielfaches". */
export function factorPhrase(factor: number): string {
  const n = Math.max(2, Math.round(factor))
  return n > 12 ? 'ein Vielfaches' : `rund ${ZAHLWORT[n]} so viel`
}

function adviceOf(b: CustomerBrief): CustomerBriefCopy['advice'] {
  const a = b.advice
  if (!a) return null
  const sentences = [
    ...(a.buildPvFirst
      ? [
          a.buildPvFirst.factor === null
            ? 'Zuerst die Solaranlage bauen.'
            : `Zuerst die Solaranlage bauen, sie bringt ${factorPhrase(a.buildPvFirst.factor)}.`,
          'Den Speicher danach mit echten Messwerten neu prüfen.',
        ]
      : []),
    ...(a.needsPeaks
      ? ['Er rechnet sich nur, wenn er die Spitzen wirklich rechtzeitig abfängt.']
      : []),
  ]
  return { title: 'Unser Rat', text: sentences.join(' ') }
}

const PRICE_COLUMNS = {
  descriptive: ['billiger', 'etwas teurer', 'viel teurer'],
  neutral: ['niedrig', 'mittel', 'hoch'],
} as const

function priceTableOf(b: CustomerBrief): CustomerBriefCopy['priceTable'] {
  const t = b.priceTable
  if (!t) return null
  return {
    title: 'Bezahlt nach, je nach Strompreis',
    columns: [...(t.descriptive ? PRICE_COLUMNS.descriptive : PRICE_COLUMNS.neutral)],
    rows: t.rows.map((row) => ({
      label: PLANT_NAME[row.kind],
      values: row.years.map((y) => (y === null ? 'rechnet sich nicht' : yearsNominative(y))),
    })),
  }
}

/** „+5.986 €" bzw. „−6.242 €" — auf den Euro, mit Vorzeichen. */
const signedEur = (eur: number) => (eur > 0 ? `+${exactEur(eur)}` : exactEur(eur))
const paybackText = (years: number) =>
  Number.isFinite(years) ? yearsDative(years) : 'rechnet sich nicht'
const sum = (values: number[]) => values.reduce((a, v) => a + v, 0)

function stepsOf(b: CustomerBrief): BriefStepsCopy | null {
  const st = b.steps
  if (!st) return null
  const withTotal = st.plants.length > 1
  /** Die Werte je Anlage, bei zwei Anlagen dazu die Gesamtspalte. */
  const cells = (plants: string[], total: string) => (withTotal ? [...plants, total] : plants)
  const amounts = (values: number[], format: (eur: number) => string) =>
    cells(values.map(format), format(sum(values)))
  const years = (p: { plants: number[]; total: number }) =>
    cells(p.plants.map(paybackText), paybackText(p.total))
  const anyUpper = st.upperBound.some(Boolean)
  const row = (
    label: string,
    values: string[],
    emphasis = false,
    perYear = false,
  ): BriefStepRow => ({
    label,
    perYear,
    values,
    emphasis,
  })
  const subsidyEntered = st.subsidy.values.filter((v): v is number => v !== null)
  const note = st.note === null ? null : noteSentence(st.note)
  const sections: BriefStepsCopy['sections'] = [
    {
      title: 'Schritt 1: Was die Anlage selbst verdient',
      rows: [
        row('Investition', amounts(st.investment, exactEur)),
        row(
          'Ersparnis pro Jahr',
          cells(
            st.saving.map((eur, i) => `${st.upperBound[i] ? 'bis zu ' : ''}${exactEur(eur)}`),
            `${anyUpper ? 'bis zu ' : ''}${exactEur(sum(st.saving))}`,
          ),
        ),
        row('Bezahlt nach', years(st.grossPayback), true),
      ],
      note: null,
    },
    {
      title: 'Schritt 2: Danach kommt die Förderung',
      rows: st.subsidy.payback
        ? [
            row(
              'Förderung',
              cells(
                st.subsidy.values.map((v) => (v === null ? 'noch offen' : exactEur(-v))),
                exactEur(-sum(subsidyEntered)),
              ),
            ),
            row('Bezahlt nach, mit Förderung', years(st.subsidy.payback), true),
          ]
        : [
            row(
              'Förderung, noch nicht eingerechnet',
              cells(
                st.plants.map(() => 'noch offen'),
                'noch offen',
              ),
            ),
          ],
      note,
    },
    ...(st.tax
      ? [
          {
            title: 'Schritt 3: Danach kommt die Steuer',
            rows: [
              ...(st.tax.ifb.some((v) => v !== 0)
                ? [row('Steuerbonus im 1. Jahr', amounts(st.tax.ifb, signedEur))]
                : []),
              ...(st.tax.depreciation.some((v) => v !== 0)
                ? [
                    row(
                      'Weniger Steuer durch Abschreibung',
                      amounts(st.tax.depreciation, signedEur),
                      false,
                      true,
                    ),
                  ]
                : []),
              row(
                'Mehr Steuer durch höheren Gewinn',
                amounts(st.tax.profitTax, signedEur),
                false,
                true,
              ),
              row('Bezahlt nach, mit Steuer', years(st.tax.payback), true),
            ],
            note: null,
          },
        ]
      : []),
  ]
  return {
    columns: cells(
      st.plants.map((k) => PLANT_NAME[k]),
      'Gesamtanlage',
    ),
    sections,
    after: st.tax
      ? 'Stromkosten sind eine Betriebsausgabe. Sinken sie, steigt Ihr Gewinn, und auf den Gewinn zahlen Sie Steuer.' +
        (st.tax.longer ? ' Deshalb dauert es nach Steuer etwas länger.' : '')
      : st.taxMissing
        ? 'Die Steuer ist hier nicht eingerechnet.'
        : null,
  }
}

const RESULT_SUBJECT = {
  both: 'für die Gesamtanlage',
  pv: 'für Ihre Solaranlage',
  storage: 'für Ihren Speicher',
} as const

function includesText(b: CustomerBrief): string {
  const i = b.steps!.result.includes
  if (b.privat) return i === 'subsidy' ? 'nach Förderung' : 'vor Förderung'
  return {
    'subsidy-tax': 'nach Förderung und Steuer',
    tax: 'nach Steuer, noch ohne Förderung',
    subsidy: 'nach Förderung, Steuer nicht eingerechnet',
    none: 'vor Förderung und Steuer',
  }[i]
}

const horizonText = (years: number) => `nach ${years} ${years === 1 ? 'Jahr' : 'Jahren'}`

function resultOf(b: CustomerBrief): BriefResultCopy | null {
  const st = b.steps
  if (!st) return null
  const r = st.result
  const subject = b.case === 'both' ? 'both' : b.measure!.kind
  const finite = Number.isFinite(r.years)
  const positive = roundBriefEur(r.netEur) >= 0
  const paid = finite && r.years <= r.horizonYears
  return {
    title: `Ihr Endergebnis ${RESULT_SUBJECT[subject]}`,
    left: finite
      ? {
          label: `bezahlt nach${r.upperBound ? ' frühestens' : ''}`,
          number: yearsNumber(r.years),
          unit: unitOf(r.years),
          text: null,
        }
      : { label: 'bezahlt', number: null, unit: null, text: 'rechnet sich nicht' },
    right: positive
      ? {
          label: `das bleibt Ihnen ${horizonText(r.horizonYears)}${r.upperBound ? ', bis zu' : ''}`,
          amount: briefEur(r.netEur),
        }
      : { label: `${horizonText(r.horizonYears)} fehlen noch`, amount: briefEur(-r.netEur) },
    sub: `${includesText(b)}.${paid ? ' Danach sparen Sie Jahr für Jahr weiter.' : ''}`,
  }
}

function chaptersOf(b: CustomerBrief): CustomerBriefCopy['chapters'] {
  if (!hasChapters(b)) return { pv: null, storage: null, total: null }
  const pv = {
    number: 1,
    title: 'Ihre Solaranlage',
    subtitle: 'Sie kaufen weniger Strom, weil Sie ihn selbst erzeugen.',
  }
  if (b.case === 'pv') {
    return {
      pv,
      storage: null,
      total: { number: 2, title: 'Die Rechnung für Ihre Solaranlage', subtitle: '' },
    }
  }
  const STORAGE_SUBTITLE = {
    peaks: 'Er senkt nicht Ihren Verbrauch, sondern Ihre teuren Stromspitzen.',
    loadShift: 'Er lädt, wenn Strom günstig ist.',
    both: 'Er lädt günstig und fängt teure Stromspitzen ab.',
  } as const
  return {
    pv,
    storage: {
      number: 2,
      title: 'Ihr Batteriespeicher',
      subtitle: STORAGE_SUBTITLE[b.second!.mainly],
    },
    total: {
      number: 3,
      title: 'Die Gesamtrechnung',
      subtitle: 'Solaranlage und Speicher zusammen, Schritt für Schritt.',
    },
  }
}

function basisSentence(b: CustomerBrief): string {
  const n = b.measuredDays
  switch (b.basis) {
    case 'annual':
      return `Gerechnet mit Ihren Messwerten von ${n} Tagen.`
    case 'projected':
      return `Hochgerechnet aus ${n} gemessenen Tagen.`
    case 'linear':
      return `Auf ein Jahr hochgerechnet aus ${n} gemessenen Tagen.`
    case 'measured':
      return b.measure || b.case === 'pv'
        ? `Grundlage sind ${n} gemessene Tage, Jahreswerte daraus hochgerechnet.`
        : `Grundlage sind ${n} gemessene Tage, nicht hochgerechnet.`
  }
}

const number1 = (value: number) => number(value, 1)
const STORAGE_MAX = 'Speicher: Höchstwert.'

/** Die Fussnote der Rechnung: Höchstwert, Preisfälle, Steuerangaben. */
function calculationFootnotes(b: CustomerBrief): string[] {
  const st = b.steps
  const storageUpper =
    b.measure?.kind === 'storage' ? b.measure.upperBound : (b.second?.upperBound ?? false)
  const outlookWithSubsidy =
    b.priceTable?.withSubsidy ?? (b.outlook ? (b.measure?.hasSubsidy ?? false) : false)
  const tax = st?.tax ?? null
  const depreciation = tax
    ? tax.depreciationYears.flatMap((years, i) =>
        years === null
          ? []
          : [
              `${number1(years)} Jahre${st!.plants.length > 1 ? ` (${PLANT_NAME[st!.plants[i]!]})` : ''}`,
            ],
      )
    : []
  return [
    ...(storageUpper ? [STORAGE_MAX] : []),
    ...(b.priceTable || b.outlook
      ? [
          `Preisänderung mit Alterung der Anlage, ${
            outlookWithSubsidy
              ? b.privat
                ? 'mit eingetragener Förderung'
                : 'mit eingetragener Förderung, vor Steuer'
              : b.privat
                ? 'vor Förderung'
                : 'vor Förderung und Steuer'
          }.`,
        ]
      : []),
    ...(tax
      ? [
          `Steuer: Richtwert mit ${number1(tax.ratePercent)} % Steuersatz` +
            `${tax.ifbPercent ? `, ${number1(tax.ifbPercent)} % Freibetrag` : ''}` +
            `${depreciation.length > 0 ? `, Abschreibung ${depreciation.join(' und ')}` : ''}` +
            ', keine Steuerberatung. Gilt, wenn der Betrieb Gewinn macht.',
        ]
      : []),
  ]
}

function footnotesOf(b: CustomerBrief): CustomerBriefCopy['footnotes'] {
  const before = b.privat ? 'vor Förderung' : 'vor Förderung und Steuer'
  const page1 = [
    b.measure
      ? `Alle Beträge ${b.priceLabel} und gerundet, ${before}, bei gleichbleibenden Preisen.`
      : `Alle Beträge ${b.priceLabel} und gerundet${b.privat ? '' : ', vor Steuern'}, bei gleichbleibenden Preisen.`,
    ...(b.hasLeistungspreis ? ['Stromkosten ohne Leistungspreis.'] : []),
    ...(b.case === 'pv' || b.case === 'both' ? ['Erzeugung der Solaranlage geschätzt.'] : []),
    basisSentence(b),
    ...(b.ratesAsOfDate ? [`Netz und Abgaben zum Stand ${b.ratesAsOfDate}.`] : []),
    'Schätzung, keine Zusage.',
  ]
  const closing = 'Rechenweg und Annahmen stehen im ausführlichen Bericht.'
  if (b.case === 'both') {
    return {
      page1,
      page2: [
        ...(b.peaks?.capSegments
          ? [
              `Rote Spitzen: der bestmögliche Fall im Rückblick${b.second!.upperBound ? ', deshalb „bis zu“ und „frühestens“' : ''}.`,
            ]
          : []),
        `Alle Beträge ${b.priceLabel} und gerundet, ${before}.`,
        'Schätzung, keine Zusage.',
      ],
      page3: [...calculationFootnotes(b), closing],
    }
  }
  // Steht die rote Spitze auf derselben Seite, sagt ihr Satz schon, dass der Speicher ein Höchstwert ist.
  const redPeaks = b.peaks?.capSegments ? ['Rote Spitzen: der bestmögliche Fall im Rückblick.'] : []
  const page2 = [
    ...redPeaks,
    ...calculationFootnotes(b).filter((line) => redPeaks.length === 0 || line !== STORAGE_MAX),
    closing,
  ]
  return { page1, page2, page3: [] }
}

export function customerBriefCopy(b: CustomerBrief): CustomerBriefCopy {
  return {
    headerRight: b.customerName ? `Kurzfassung für ${b.customerName}` : 'Kurzfassung',
    pageTitle: b.case === 'both' ? 'Zwei Wege, wie Sie Stromkosten sparen' : null,
    chapters: chaptersOf(b),
    hero: heroOf(b),
    tiles: tilesOf(b, b.tiles, b.measure),
    secondTiles: tilesOf(b, b.secondTiles, b.second),
    payback: paybackOf(b, b.payback, b.measure?.kind ?? 'storage'),
    secondPayback: paybackOf(b, b.secondPayback, 'storage'),
    costs: costsOf(b),
    tariffLine:
      b.tariffLine && !b.tariffLine.prominent
        ? `Dazu der Tarifwechsel: rund ${briefEur(b.tariffLine.eur)} ${b.tariffLine.measuredDays === null ? 'pro Jahr' : `in ${b.tariffLine.measuredDays} Tagen`}, ohne Investition.`
        : null,
    tariffTile:
      b.tariffLine && b.tariffLine.prominent
        ? {
            label: `Dazu spart der Tarifwechsel ${periodOf(b.tariffLine.measuredDays)} rund`,
            amount: briefEur(b.tariffLine.eur),
            sub: 'ohne Investition, nur durch den Tarif',
          }
        : null,
    peaks: peaksOf(b),
    ring: ringOf(b),
    ringSentence: ringSentenceOf(b),
    storageAside: storageAsideOf(b),
    outlook: outlookOf(b),
    advice: adviceOf(b),
    priceTable: priceTableOf(b),
    steps: stepsOf(b),
    result: resultOf(b),
    footnotes: footnotesOf(b),
  }
}

/** Jeder Text der Kurzfassung als eine Zeichenkette — für den Wortschatz-Test. */
export function customerBriefTexts(copy: CustomerBriefCopy): { body: string; footnotes: string } {
  const { footnotes, ...body } = copy
  const collect = (value: unknown): string[] =>
    typeof value === 'string'
      ? [value]
      : Array.isArray(value)
        ? value.flatMap(collect)
        : value !== null && typeof value === 'object'
          ? Object.values(value).flatMap(collect)
          : []
  return { body: collect(body).join(' '), footnotes: collect(footnotes).join(' ') }
}
