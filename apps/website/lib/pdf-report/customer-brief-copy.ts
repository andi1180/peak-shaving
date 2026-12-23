import { roundBriefEur, type BriefRingPart, type CustomerBrief } from './customer-brief'

/**
 * Alle Texte der Kurzfassung. Leser ist ein Kunde ohne Fachwissen: kurze Sätze, „Solaranlage",
 * „bezahlt nach", „Stromspitzen". Beträge ab 1.000 € auf Hunderter, darunter auf Zehner, mit „rund"
 * oder „bis zu"; Investition und Förderung auf den Euro; Jahre mit einer Nachkommastelle.
 */
export type BriefRun = { text: string; bold: boolean }

export type CustomerBriefCopy = {
  headerRight: string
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
  }
  tiles: {
    invest: { label: string; amount: string; sub: string[] }
    saving: { label: string; amount: string; sub: string[] }
  } | null
  payback: {
    title: string
    startAmount: string
    endAmount: string
    paid: string
    yearLabels: string[]
  } | null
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
  incentives: {
    title: string
    cards: { label: string; amount: string; text: string }[]
    sentence: BriefRun[] | null
    /** Nichts eingetragen: ein schmaler Kasten statt der Karten. */
    slim: { title: string; text: string } | null
  } | null
  footnotes: { page1: string[]; page2: string[] }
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
  }
}

function savingReason(b: CustomerBrief): string {
  if (b.case === 'pv') return 'weil Sie weniger Strom kaufen'
  const parts = b.measure!.parts
  if (parts.loadShift && parts.peaks) return 'weil der Speicher günstig lädt und Spitzen senkt'
  return parts.peaks ? 'weil der Speicher teure Spitzen senkt' : 'weil der Speicher günstig lädt'
}

function tilesOf(b: CustomerBrief): CustomerBriefCopy['tiles'] {
  const t = b.tiles
  if (!t) return null
  const m = b.measure!
  // Der Gerätename steht vollständig in einer eigenen Zeile, bei Bedarf umbrochen.
  const detail =
    m.kind === 'pv'
      ? [m.pvKwp !== null ? `Solaranlage mit ${number(m.pvKwp, 1)} kWp` : 'Solaranlage']
      : [`Speicher mit ${number(m.device!.usableKwh, 1)} kWh`, m.device!.name]
  const split = b.hero.kind === 'split'
  return {
    invest: {
      label: split ? 'Der Speicher kostet einmalig' : 'Sie investieren einmalig',
      amount: exactEur(t.investEur),
      sub: [...(m.hasSubsidy ? ['nach Förderung'] : []), ...detail],
    },
    saving: {
      label: split
        ? `Der Speicher spart davon jedes Jahr ${qualifierOf(t.upperBound)}`
        : `Sie sparen jedes Jahr ${qualifierOf(t.upperBound)}`,
      amount: briefEur(t.savingEur),
      sub: [savingReason(b)],
    },
  }
}

function paybackOf(b: CustomerBrief): CustomerBriefCopy['payback'] {
  const p = b.payback
  if (!p) return null
  const end = p.points.at(-1)!.eur
  return {
    title:
      b.hero.kind === 'split'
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

function peaksOf(b: CustomerBrief): CustomerBriefCopy['peaks'] {
  const p = b.peaks
  if (!p) return null
  const sentences = [
    'Jeder Balken ist ein Tag.',
    ...(p.fee
      ? [
          `Je höher die höchste Spitze im ${p.fee === 'year' ? 'Jahr' : 'Monat'}, desto mehr Netzgebühr zahlen Sie.`,
        ]
      : []),
    ...(p.capSegments ? ['Ein Speicher kann die roten Spitzen abfangen.'] : []),
  ]
  return {
    title: p.fullYear ? 'Ihre Stromspitzen im letzten Jahr' : 'Ihre Stromspitzen',
    sentence: sentences.join(' '),
    legendBase: 'Höchste Leistung pro Tag',
    legendAbove: p.capSegments ? 'Das kann ein Speicher abfangen' : null,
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
  if (!a) return null
  const title = 'Und ein Batteriespeicher?'
  if (a.kind === 'verdict') {
    return {
      title,
      body: [
        { text: 'Ein Speicher rechnet sich mit den heutigen Daten für Sie nicht.', bold: false },
      ],
    }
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

function incentivesOf(b: CustomerBrief): CustomerBriefCopy['incentives'] {
  const i = b.incentives
  if (!i) return null
  const note = i.note === null ? null : noteSentence(i.note)
  if (i.nothingEntered) {
    // Privat ohne das Wort „Steuer" (dort gibt es keine Steuerwirkung).
    const slim = b.privat
      ? {
          title: 'Förderung',
          text: 'Eine Förderung ist hier nicht eingerechnet. Ob es eine gibt, klären wir vor dem Kauf.',
        }
      : {
          title: 'Förderung und Steuer',
          text: 'Beides ist hier noch nicht eingerechnet. Was für Sie möglich ist, klären wir vor dem Kauf.',
        }
    return {
      title: '',
      cards: [],
      sentence: null,
      slim: note ? { ...slim, text: `${note} ${slim.text}` } : slim,
    }
  }
  const subject = i.subject === 'pv' ? 'die Anlage' : 'der Speicher'
  const cards = [
    i.subsidyEur !== null
      ? {
          label: 'Förderung',
          amount: exactEur(i.subsidyEur),
          text: note ? `Ist schon eingerechnet. ${note}` : 'Ist schon eingerechnet.',
        }
      : {
          label: 'Förderung',
          amount: 'noch offen',
          text: note
            ? `${note} Noch nicht eingerechnet.`
            : 'Nicht eingerechnet. Ob es eine Förderung gibt, klären wir mit Ihnen vor dem Kauf.',
        },
    ...(i.ifb
      ? [
          {
            label: 'Steuerbonus im 1. Jahr',
            amount: `rund ${briefEur(i.ifb.eur)}`,
            text: `Der Staat belohnt die Investition mit einem Freibetrag von ${number(i.ifb.percent, 1)} % (Investitionsfreibetrag).`,
          },
        ]
      : []),
    ...(i.depreciation
      ? [
          {
            label: 'Abschreibung pro Jahr',
            amount: `rund ${briefEur(i.depreciation.eur)}`,
            text: `So viel weniger Steuer zahlen Sie ${i.depreciation.years} Jahre lang, weil ${subject} an Wert verliert.`,
          },
        ]
      : []),
  ]
  const sentence: BriefRun[] | null =
    i.afterTaxYears !== null
      ? [
          {
            text: `Weniger Stromkosten bedeuten auch mehr Gewinn, und den versteuern Sie. Alles zusammengerechnet ist ${subject} `,
            bold: false,
          },
          { text: `nach Steuern in rund ${yearsDative(i.afterTaxYears)} bezahlt`, bold: true },
          { text: '.', bold: false },
        ]
      : i.taxMissing
        ? [{ text: 'Steuerliche Vorteile sind hier nicht eingerechnet.', bold: false }]
        : null
  return {
    title: b.privat ? 'Was die Förderung ausmacht' : 'Was Förderung und Steuer ausmachen',
    cards,
    sentence,
    slim: null,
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

function footnotesOf(b: CustomerBrief): CustomerBriefCopy['footnotes'] {
  const page1 = [
    `Alle Beträge ${b.priceLabel} und gerundet${b.privat ? '' : ', vor Steuern'}, bei gleichbleibenden Preisen.`,
    ...(b.hasLeistungspreis ? ['Stromkosten ohne Leistungspreis.'] : []),
    ...(b.case === 'pv' ? ['Erzeugung der Solaranlage geschätzt.'] : []),
    basisSentence(b),
    ...(b.ratesAsOfDate ? [`Netz und Abgaben zum Stand ${b.ratesAsOfDate}.`] : []),
    'Schätzung, keine Zusage.',
  ]
  const i = b.incentives
  const page2 = [
    ...(b.peaks?.capSegments ? ['Rote Spitzen: der bestmögliche Fall im Rückblick.'] : []),
    ...(b.outlook ? ['Preisszenarien mit Alterung der Anlage gerechnet.'] : []),
    ...(i && i.taxRatePercent !== null
      ? [
          `Steuer: Richtwert mit ${number(i.taxRatePercent, 1)} % Steuersatz` +
            `${i.depreciation ? ` und ${i.depreciation.years} Jahren Abschreibung` : ''}, keine Steuerberatung.`,
        ]
      : []),
    'Rechenweg und Annahmen stehen im ausführlichen Bericht.',
  ]
  return { page1, page2 }
}

export function customerBriefCopy(b: CustomerBrief): CustomerBriefCopy {
  return {
    headerRight: b.customerName ? `Kurzfassung für ${b.customerName}` : 'Kurzfassung',
    hero: heroOf(b),
    tiles: tilesOf(b),
    payback: paybackOf(b),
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
    incentives: incentivesOf(b),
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
