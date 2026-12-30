import { countryDisplay } from 'shared'

import {
  PAYBACK_CHART_LIMIT_YEARS,
  type BriefMeasure,
  type BriefPeaks,
  type BriefProposal,
  type BriefProposalPayback,
  type BriefRingPart,
  type BriefTariff,
  type CustomerBrief,
} from './customer-brief'
import type { CostBarId, CostPartKey, CostStageId } from './report-costs'

/**
 * Alle Texte der Kurzfassung. Leser ist ein Kunde ohne Fachwissen: kurze Sätze, „bezahlt nach",
 * „Stromspitzen". Beträge in ganzen Euro, Jahre mit einer Nachkommastelle.
 */
export type BriefRun = { text: string; bold: boolean }

/** Ein Kapitelkopf: Nummer im Kreis, Titel, Untertitel. */
export type BriefChapter = { number: number; title: string; subtitle: string }

/** Eine Hälfte des blauen Kastens; ohne Einheit ist `number` der ganze Betrag oder ein Wort. */
export type BriefHeroHalf = {
  title: string
  label: string
  number: string
  unit: string | null
  /** „noch offen" — ein Wort statt einer Zahl, kleiner gesetzt. */
  word?: boolean
}

export type BriefHeroCopy =
  | { kind: 'halves'; left: BriefHeroHalf; right: BriefHeroHalf; line: BriefRun[] }
  | { kind: 'sentence'; sentence: string }

export type BriefWaterfallColumn = {
  id: 'today' | CostStageId | 'future'
  /** Kosten vor und nach der Stufe (gezeigte Euro); Start und Ende stehen ab null. */
  fromEur: number
  toEur: number
  qualifier: string | null
  amount: string
  name: string
  sub: string
}

export type BriefCostsCopy = {
  title: string
  /** „ohne Gebühr für Stromspitzen"; `null`, wenn sie enthalten ist oder keine anfällt. */
  note: string | null
  waterfall: BriefWaterfallColumn[] | null
  bars: { label: string; eur: number; amount: string; emphasis: boolean }[] | null
}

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

export type BriefPaybackCopy = {
  title: string
  subtitle: string | null
  startAmount: string
  endAmount: string
  paid: string
  yearLabels: string[]
}

/** Kapitel einer Anlage: drei Kennzahlen links, der Rückfluss (oder ein Satz) rechts. */
export type BriefPlantCopy = {
  chapter: BriefChapter
  figures: { label: string; value: string; sub: string; accent: boolean }[]
  payback: BriefPaybackCopy | null
  paybackTitle: string
  noChart: string | null
}

export type CustomerBriefCopy = {
  headerRight: string
  pageTitle: string
  hero: BriefHeroCopy
  costs: BriefCostsCopy | null
  composition: {
    title: string
    note: string | null
    total: string
    period: string
    legend: { key: CostPartKey; label: string; amount: string }[]
    feedIn: string | null
  } | null
  proposal: { title: string; items: { lead: string; text: string }[] }
  plants: BriefPlantCopy[]
  peaks: {
    title: string
    sentence: string
    legendBase: string | null
    legendAbove: string | null
    legendNumber: string
    months: { label: string; value: string }[]
  } | null
  aside: { title: string; text: string } | null
  missing: { title: string; text: string } | null
  calculation: BriefChapter | null
  ring: {
    qualifier: string
    total: string
    perYear: string
    legend: { key: BriefRingPart['key']; label: string; amount: string }[]
  } | null
  priceTable: {
    title: string
    columns: string[]
    rows: { label: string; values: string[] }[]
  } | null
  steps: BriefStepsCopy | null
  result: BriefResultCopy | null
  /** Ohne eigenes Kapitel „Die Rechnung": was noch nicht eingerechnet ist. */
  openNote: string | null
  totalPayback: BriefPaybackCopy | null
  contactLabel: string
  /** Die Zeilen der Fussnoten; welche auf welche Seite gehört, entscheidet die Seitenaufteilung. */
  footnotes: {
    red: string | null
    amounts: string
    pvEstimated: string | null
    storageMax: string | null
    estimate: string
    withPeakFee: string | null
    basis: string
    ratesAsOf: string | null
    priceCases: string | null
    tax: string | null
    closing: string | null
  }
}

export const number = (value: number, digits = 0) =>
  new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits }).format(value)

/** „27.137 €" — auf den Euro, Minus als „−". */
export function exactEur(eur: number): string {
  const rounded = Math.round(eur)
  return `${rounded < 0 ? '−' : ''}${number(Math.abs(rounded))}\u00a0€`
}

/** Jahre mit einer Nachkommastelle, nie unter 0,1. */
export function yearsNumber(years: number): string {
  return number(Math.max(0.1, Math.round(years * 10) / 10), 1)
}

const isOne = (years: number) => yearsNumber(years) === '1'
/** Dativ: „nach 6,4 Jahren", „nach 1 Jahr". */
export const yearsDative = (years: number) =>
  `${yearsNumber(years)} ${isOne(years) ? 'Jahr' : 'Jahren'}`
/** „+5.986 €" bzw. „−6.242 €" — auf den Euro, mit Vorzeichen. */
export const signedEur = (eur: number) => (Math.round(eur) > 0 ? `+${exactEur(eur)}` : exactEur(eur))

const qualifierOf = (upperBound: boolean) => (upperBound ? 'bis zu' : 'rund')
const atLeastSuffix = (atLeast: boolean) => (atLeast ? ' frühestens' : '')
const unitOf = (years: number) => (isOne(years) ? 'Jahr' : 'Jahren')
/** „innerhalb von 10 Jahren", „nach 1 Jahr". */
export const horizonDative = (years: number) => `${years} ${years === 1 ? 'Jahr' : 'Jahren'}`
const joinAnd = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} und ${items.at(-1)}`

const storageUpperBound = (b: CustomerBrief) =>
  [b.measure, b.second].some((m) => m?.kind === 'storage' && m.upperBound) ||
  (b.storageAside?.kind === 'offer' && b.storageAside.payback.atLeast)

// ── Titel und Kasten ────────────────────────────────────────────────────────────────────────────

function pageTitleOf(b: CustomerBrief): string {
  switch (b.hero.kind) {
    case 'dual':
      return 'Zwei Wege, wie Sie Stromkosten sparen'
    case 'split':
      return 'So sparen Sie mit Tarif und Speicher'
    case 'pv-open':
      return 'So sparen Sie mit einer PV-Anlage'
    case 'payback':
      return b.hero.subject === 'pv'
        ? 'So sparen Sie mit einer PV-Anlage'
        : 'So sparen Sie mit einem Speicher'
    case 'tariff':
      return 'So sparen Sie ohne Investition'
    case 'none':
      return b.hero.reason === 'cheap' ? 'Ihr Stromtarif im Vergleich' : 'Ihr Stromverbrauch im Überblick'
  }
}

const AFTER_LINE = 'Danach bleibt die Ersparnis Ihnen, Jahr für Jahr.'
export const plain = (text: string): BriefRun => ({ text, bold: false })
export const strong = (text: string): BriefRun => ({ text, bold: true })

export const NONE_SENTENCE = {
  cheap: 'Ihr Tarif ist schon günstig. Wir haben keine Maßnahme gefunden, die sich lohnt.',
  'not-compared':
    'Mit den heutigen Daten finden wir für Sie keine Ersparnis. Einen Tarifvergleich konnten wir nicht rechnen.',
  'unknown-tariff':
    'Ihren heutigen Stromtarif kennen wir nicht. Deshalb können wir hier keine Ersparnis ausweisen.',
} as const

function heroOf(b: CustomerBrief): BriefHeroCopy {
  const h = b.hero
  const paidHalf = (title: string, years: number, atLeast: boolean): BriefHeroHalf => ({
    title,
    label: `ist bezahlt nach${atLeastSuffix(atLeast)}`,
    number: yearsNumber(years),
    unit: unitOf(years),
  })
  const amountHalf = (title: string, label: string, eur: number): BriefHeroHalf => ({
    title,
    label,
    number: exactEur(eur),
    unit: null,
  })
  switch (h.kind) {
    case 'dual': {
      const t = h.together
      return {
        kind: 'halves',
        left: paidHalf('Ihre PV-Anlage', h.pvYears, false),
        right: paidHalf('Ihr Batteriespeicher', h.storageYears, h.storageAtLeast),
        line: [
          plain('Zusammen: '),
          strong(`${qualifierOf(t.upperBound)} ${exactEur(t.eur)} pro Jahr`),
          plain(`, bezahlt nach${atLeastSuffix(t.upperBound)} `),
          strong(yearsDative(t.years)),
          plain('.'),
        ],
      }
    }
    case 'split':
      return {
        kind: 'halves',
        left: amountHalf('Sie sparen', `jedes Jahr ${qualifierOf(h.upperBound)}`, h.totalEur),
        right: paidHalf('Ihr Batteriespeicher', h.years, h.upperBound),
        line: [
          plain('Davon '),
          strong(`${exactEur(h.tariffEur)} ohne Investition`),
          plain(', nur durch den Tarif.'),
        ],
      }
    case 'payback': {
      const pv = h.subject === 'pv'
      return {
        kind: 'halves',
        left: paidHalf(pv ? 'Ihre PV-Anlage' : 'Ihr Batteriespeicher', h.years, h.upperBound),
        right: amountHalf(
          `${pv ? 'Sie' : 'Er'} spart jedes Jahr`,
          qualifierOf(h.upperBound),
          h.savingEur,
        ),
        line: [plain(AFTER_LINE)],
      }
    }
    case 'pv-open':
      return {
        kind: 'halves',
        left: amountHalf('Ihre PV-Anlage', 'spart jedes Jahr rund', h.savingEur),
        right: {
          title: 'Ist bezahlt nach',
          label: 'sobald der Preis feststeht',
          number: 'noch offen',
          unit: null,
          word: true,
        },
        line: [plain('Mit dem Preis der Anlage rechnen wir aus, wann sie bezahlt ist.')],
      }
    case 'tariff':
      return {
        kind: 'halves',
        left: amountHalf(
          'Sie sparen',
          h.measuredDays === null ? 'jedes Jahr rund' : `in ${h.measuredDays} Tagen rund`,
          h.eur,
        ),
        right: amountHalf('Investition', 'keine nötig', 0),
        line: [
          plain(
            h.existingStorage
              ? 'Sie wechseln den Tarif und nutzen Ihren Speicher besser.'
              : 'Sie wechseln nur den Tarif.',
          ),
        ],
      }
    case 'none':
      return { kind: 'sentence', sentence: NONE_SENTENCE[h.reason] }
  }
}

// ── Stromkosten ─────────────────────────────────────────────────────────────────────────────────

export const WITHOUT_FEE = 'ohne Gebühr für Stromspitzen'

const STAGE_NAME: Record<CostStageId, string> = {
  contract: 'Neuer Vertragspreis',
  pv: 'PV-Anlage',
  tariff: 'Tarifwechsel',
  storage: 'Speicher',
}

function waterfallOf(b: CustomerBrief): BriefWaterfallColumn[] | null {
  const w = b.costs.waterfall
  if (!w) return null
  const storage = [b.measure, b.second].find((m) => m?.kind === 'storage')
  const sub: Record<CostStageId, string> = {
    contract: b.contractStartDate ? `ab ${b.contractStartDate}` : 'kommt von selbst',
    pv:
      b.measure?.kind === 'pv'
        ? `Investition ${exactEur(b.measure.shownInvestmentEur)}`
        : 'Preis noch offen',
    tariff: 'ohne Investition',
    storage: storage ? `Investition ${exactEur(storage.shownInvestmentEur)}` : '',
  }
  let level = w.startShownEur
  const stages = w.stages.map((stage): BriefWaterfallColumn => {
    const fromEur = level
    level -= stage.shownEur
    return {
      id: stage.id,
      fromEur,
      toEur: level,
      qualifier: stage.upperBound ? 'bis zu' : null,
      amount: signedEur(-stage.shownEur),
      name:
        stage.id === 'tariff' && b.tariff?.existingStorage
          ? 'Tarif und Speicher'
          : stage.id === 'tariff' && b.fixedStorage?.purchase
            ? 'Tarifwechsel allein'
            : STAGE_NAME[stage.id],
      sub: sub[stage.id],
    }
  })
  const with_ = w.stages.flatMap((stage) =>
    stage.id === 'pv'
      ? ['PV-Anlage']
      : stage.id === 'tariff'
        ? b.fixedStorage?.purchase
          ? []
          : ['neuem Tarif']
        : stage.id === 'storage'
          ? [...(b.needsSpotTariff ? ['neuem Tarif'] : []), 'Speicher']
          : [],
  )
  const keepsTariff =
    b.fixedStorage?.purchase && b.fixedStorage.runsOn === 'today' ? ', Tarif wie heute' : ''
  return [
    {
      id: 'today',
      fromEur: 0,
      toEur: w.startShownEur,
      qualifier: null,
      amount: exactEur(w.startShownEur),
      name: 'Heute',
      sub: b.basis === 'annual' ? 'gemessenes Jahr' : 'auf ein Jahr hochgerechnet',
    },
    ...stages,
    {
      id: 'future',
      fromEur: 0,
      toEur: w.endShownEur,
      qualifier: w.upperBound ? 'bestenfalls' : null,
      amount: exactEur(w.endShownEur),
      name: 'Künftig',
      sub: with_.length > 0 ? `mit ${joinAnd(with_)}${keepsTariff}` : 'zum neuen Vertragspreis',
    },
  ]
}

function barLabel(b: CustomerBrief, id: CostBarId, supplier: string | null): string {
  switch (id) {
    case 'today':
      return 'Heute'
    case 'with-pv':
      return 'Mit PV-Anlage'
    case 'comparison':
      return b.ownContract ? 'Neuer Vertragspreis' : `Mit Tarif von ${supplier ?? 'einem Anbieter'}`
    case 'spot':
      return 'Mit Börsenpreis'
    case 'storage':
      return !b.fixedStorage &&
        b.costs.bars!.bars.some((bar) => bar.id === 'spot') &&
        supplier === null
        ? 'Mit Börsenpreis und Speicher'
        : 'Mit Speicher'
    case 'existing-storage':
      return 'Mit Tarif und Speicher'
  }
}

function costsOf(b: CustomerBrief): BriefCostsCopy | null {
  // Ohne Ersparnis gibt es keinen Weg, den der Block zeigen könnte.
  if (b.case === 'none') return null
  const note = b.costs.peakFeeOmitted ? WITHOUT_FEE : null
  const waterfall = waterfallOf(b)
  if (waterfall) {
    return { title: 'Ihre Stromkosten pro Jahr, Schritt für Schritt', note, waterfall, bars: null }
  }
  const bars = b.costs.bars
  if (!bars) return null
  const cheapest = Math.min(...bars.bars.map((bar) => bar.shownEur))
  return {
    title: `Ihre Stromkosten in ${bars.measuredDays} gemessenen Tagen`,
    note,
    waterfall: null,
    bars: bars.bars.map((bar) => ({
      label: barLabel(b, bar.id, bar.supplier),
      eur: bar.shownEur,
      amount: exactEur(bar.shownEur),
      emphasis: bar.id !== 'today' && bar.shownEur === cheapest,
    })),
  }
}

export const PART_LABEL: Record<CostPartKey, string> = {
  energy: 'Energie',
  grid: 'Netz',
  peaks: 'Stromspitzen',
  levies: 'Abgaben',
}

function compositionOf(b: CustomerBrief): CustomerBriefCopy['composition'] {
  const c = b.costs.composition
  if (!c) return null
  return {
    title: 'Ihre Stromkosten heute',
    note: b.costs.peakFeeOmitted ? WITHOUT_FEE : null,
    total: exactEur(c.totalShownEur),
    period: c.measuredDays === null ? 'pro Jahr' : `in ${c.measuredDays} Tagen`,
    legend: c.parts.map((part) => ({
      key: part.key,
      label: PART_LABEL[part.key],
      amount: exactEur(part.shownEur),
    })),
    feedIn: c.feedInShownEur !== 0 ? `Einspeisung ${exactEur(c.feedInShownEur)}` : null,
  }
}

// ── „Unser Vorschlag" ───────────────────────────────────────────────────────────────────────────

/** „im gemessenen Jahr" — oder worauf sich der Vergleich sonst bezieht. */
function periodPhrase(b: CustomerBrief): string {
  if (b.basis === 'annual') return 'im gemessenen Jahr'
  if (b.basis === 'measured') return `in den ${b.measuredDays} gemessenen Tagen`
  return 'auf ein Jahr hochgerechnet'
}

/** Mitten im Satz steht „auf ein Jahr hochgerechnet" zwischen Kommas. */
const inserted = (b: CustomerBrief) =>
  b.basis === 'annual' || b.basis === 'measured' 
    ? ` ${periodPhrase(b)}`
    : `, ${periodPhrase(b)},`

function tariffItem(b: CustomerBrief, t: BriefTariff): { lead: string; text: string } {
  const name = t.supplier === null ? 'Börsenpreis-Tarif' : `Tarif von ${t.supplier}`
  const period = periodPhrase(b)
  if (t.existingStorage) {
    const charging =
      t.supplier === null
        ? 'Mit dem Börsenpreis-Tarif lädt Ihr Speicher, wenn der Strom billig ist. '
        : ''
    return {
      lead: 'Tarif wechseln und Speicher günstig laden.',
      text: `${charging}${period[0]!.toUpperCase()}${period.slice(1)} hätten Sie damit rund ${exactEur(t.eur)} gespart.`,
    }
  }
  if (t.measuredDays !== null) {
    return {
      lead: 'Tarif wechseln.',
      text: `Mit dem ${name} wären es ${period} rund ${exactEur(t.eur)} weniger gewesen.`,
    }
  }
  return {
    lead: 'Tarif wechseln.',
    text:
      `Der ${name} wäre${inserted(b)} günstiger gewesen.` +
      (t.supplier === null ? ' Sein Preis ändert sich jede Stunde.' : ''),
  }
}

const paidSentence = (pronoun: 'Sie' | 'Er', p: BriefProposalPayback) =>
  p.withSubsidy
    ? `Mit Förderung ist ${pronoun === 'Sie' ? 'sie' : 'er'} nach${atLeastSuffix(p.atLeast)} ${yearsDative(p.years)} bezahlt.`
    : `${pronoun} ist nach${atLeastSuffix(p.atLeast)} ${yearsDative(p.years)} bezahlt.`

const NEEDS_PEAKS = 'Er rechnet sich nur, wenn er die Spitzen rechtzeitig abfängt.'
const NEEDS_SPOT_TARIFF = 'Diese Rechnung gilt nur mit einem Börsenpreis-Tarif.'

/** In welchem Tarif der Speicher gerechnet ist, wenn es ohne ihn ein anderer wäre. */
export function storageTariffSentence(b: CustomerBrief): string | null {
  if (b.needsSpotTariff) return NEEDS_SPOT_TARIFF
  const f = b.fixedStorage
  if (!f) return null
  if (f.runsOn === 'supplier') return `Diese Rechnung gilt nur mit dem Tarif von ${f.tariffName}.`
  const cheaper = f.cheaper.side === 'dynamic' ? 'ein Börsenpreis-Tarif' : f.cheaper.name
  return (
    `Mit dem Speicher bleiben Sie bei Ihrem ${f.runsOn === 'contract' ? 'Vertrag' : 'Tarif'}. ` +
    `Nur ohne ihn wäre ${cheaper} günstiger.`
  )
}

function proposalItem(b: CustomerBrief, p: BriefProposal): { lead: string; text: string } {
  switch (p.kind) {
    case 'invoice':
      return {
        lead: 'Stromrechnung nachreichen.',
        text: 'Damit sehen wir, ob sich ein anderer Tarif für Sie lohnt.',
      }
    case 'pv':
      if (p.action === 'quote') {
        return {
          lead: 'PV-Anlage anbieten lassen.',
          text: `Sie spart rund ${exactEur(p.savingEur)} pro Jahr. Mit dem Preis der Anlage rechnen wir die Rückzahlzeit.`,
        }
      }
      return {
        lead: p.action === 'build' ? 'PV-Anlage bauen.' : 'PV-Anlage prüfen.',
        text:
          p.factor !== null
            ? `Sie bringt ${factorPhrase(p.factor)} wie der Speicher.`
            : paidSentence('Sie', p.payback!),
      }
    case 'tariff':
      return tariffItem(b, p.tariff)
    case 'storage': {
      if (p.action === 'skip') {
        return {
          lead: 'Speicher vorerst nicht kaufen.',
          text: `Er rechnet sich innerhalb von ${horizonDative(b.horizonYears)} nicht.`,
        }
      }
      const lead = {
        later: 'Speicher danach prüfen.',
        'with-pv': 'Speicher mitplanen.',
        plan: 'Speicher einplanen.',
        check: 'Speicher prüfen.',
      }[p.action]
      const tariffSentence = storageTariffSentence(b)
      const first =
        p.action === 'later'
          ? 'Mit echten Messwerten, sobald die PV-Anlage läuft.'
          : p.investEur === null
            ? paidSentence('Er', p.payback!)
            : offerSentence(p.investEur, p.payback!)
      return {
        lead,
        text: [
          first,
          ...(p.needsPeaks ? [NEEDS_PEAKS] : []),
          ...(tariffSentence ? [tariffSentence] : []),
        ].join(' '),
      }
    }
    case 'stay-contract':
      return {
        lead: 'Beim Stromvertrag bleiben.',
        text:
          'Ihr neuer Preis kommt von selbst.' +
          (p.spotDearer ? ` Ein Börsenpreis-Tarif wäre${inserted(b)} teurer gewesen.` : ''),
      }
    case 'stay-tariff':
      return { lead: 'Beim Tarif bleiben.', text: 'Sie müssen nichts tun.' }
    case 'compare-tariff':
      return {
        lead: 'Tarif noch nicht wechseln.',
        text: 'Erst ein Vergleich zeigt, ob sich ein anderer für Sie lohnt.',
      }
  }
}

/** „Er kostet 32.000 € und ist nach frühestens 7,9 Jahren bezahlt." */
function offerSentence(investEur: number, p: BriefProposalPayback): string {
  return p.withSubsidy
    ? `Er kostet ${exactEur(investEur)}. ${paidSentence('Er', p)}`
    : `Er kostet ${exactEur(investEur)} und ist nach${atLeastSuffix(p.atLeast)} ${yearsDative(p.years)} bezahlt.`
}

// ── Kapitel der Anlagen ─────────────────────────────────────────────────────────────────────────

const STORAGE_SUBTITLE = {
  peaks: 'Er senkt nicht Ihren Verbrauch, sondern Ihre teuren Stromspitzen.',
  loadShift: 'Er lädt, wenn Strom günstig ist.',
  both: 'Er lädt günstig und fängt teure Stromspitzen ab.',
} as const

const savingSource = (m: BriefMeasure) =>
  m.kind === 'pv'
    ? 'weniger Strom vom Netz'
    : m.parts.peaks && m.parts.loadShift
      ? 'günstiger laden, weniger Spitzen'
      : m.parts.peaks
        ? 'weniger Gebühr für Stromspitzen'
        : 'günstiger laden'

/** Die Kapazität steht in vielen Gerätenamen schon drin. */
const deviceText = (d: { name: string; usableKwh: number }) =>
  /kWh/i.test(d.name) ? d.name : `${d.name}, ${number(d.usableKwh)}\u00a0kWh`

export const PV_SUBTITLE = 'Sie kaufen weniger Strom, weil Sie ihn selbst erzeugen.'

export function plantOf(
  m: BriefMeasure,
  chart: CustomerBrief['payback'],
  index: number,
): BriefPlantCopy {
  const pv = m.kind === 'pv'
  return {
    chapter: {
      number: index + 1,
      title: pv ? 'Ihre PV-Anlage' : 'Ihr Batteriespeicher',
      subtitle: pv
        ? PV_SUBTITLE
        : STORAGE_SUBTITLE[m.mainly],
    },
    figures: [
      {
        label: 'Sie investieren einmalig',
        value: exactEur(m.shownInvestmentEur),
        sub: pv
          ? m.pvKwp !== null
            ? `PV-Anlage mit ${number(m.pvKwp, 1)} kWp`
            : 'PV-Anlage'
          : deviceText(m.device!),
        accent: false,
      },
      {
        label: `Sie sparen jedes Jahr ${qualifierOf(m.upperBound)}`,
        value: exactEur(m.shownSavingEur),
        sub: savingSource(m),
        accent: true,
      },
      {
        label: `Bezahlt nach${atLeastSuffix(m.upperBound)}`,
        value: yearsDative(m.grossPaybackYears),
        sub: m.needsPeaks ? 'wenn er die Spitzen abfängt' : 'danach bleibt die Ersparnis Ihnen',
        accent: false,
      },
    ],
    paybackTitle: PAYBACK_TITLE,
    payback: chart ? paybackCopyOf(chart, m.shownInvestmentEur, null) : null,
    noChart: chart
      ? null
      : noPaybackChart(m.horizonYears),
  }
}

export const noPaybackChart = (horizonYears: number) =>
  `Die Rückzahlung dauert länger als ${Math.max(PAYBACK_CHART_LIMIT_YEARS, horizonYears)} Jahre. Deshalb zeigen wir hier kein Diagramm.`

export const PAYBACK_TITLE = 'So kommt das Geld zurück'

export function paybackCopyOf(
  p: NonNullable<CustomerBrief['payback']>,
  shownInvestmentEur: number,
  subtitle: string | null,
): BriefPaybackCopy {
  return {
    title: PAYBACK_TITLE,
    subtitle,
    startAmount: exactEur(-shownInvestmentEur),
    endAmount: signedEur(p.points.at(-1)!.eur),
    paid: 'bezahlt',
    yearLabels: p.points.map((pt) =>
      pt.year === 0 ? 'Start' : pt.year === p.years ? `${pt.year} J.` : String(pt.year),
    ),
  }
}

function peaksOf(p: BriefPeaks | null): CustomerBriefCopy['peaks'] {
  if (!p) return null
  const names = countryDisplay(p.country).monthsShort
  // Kleine Anschlüsse: ohne Nachkommastelle sähen verschiedene Monate gleich aus.
  const digits = Math.max(...p.months.map((m) => m.kw)) < 20 ? 1 : 0
  const rule =
    p.fee === 'year'
      ? 'Die höchste Viertelstunde des Jahres bestimmt die Gebühr für das ganze Jahr.'
      : 'Die höchste Viertelstunde eines Monats bestimmt die Gebühr für den ganzen Monat.'
  return {
    title: 'Ihre Stromspitzen',
    sentence: p.hasAbove
      ? `${rule} Den roten Teil kann der Speicher bestenfalls abfangen.`
      : rule,
    legendBase: p.hasAbove ? 'bleibt' : null,
    legendAbove: p.hasAbove ? 'fängt der Speicher ab' : null,
    legendNumber: p.hasAbove
      ? 'Zahl: höchste Leistung in kW'
      : 'Zahl: höchste Leistung im Monat in kW',
    months: p.months.map((m) => ({ label: names[m.month - 1]!, value: number(m.kw, digits) })),
  }
}

function asideOf(b: CustomerBrief): CustomerBriefCopy['aside'] {
  const a = b.storageAside
  if (!a) return null
  const title = 'Und ein Speicher?'
  if (a.kind === 'offer') return { title, text: offerSentence(a.investEur, a.payback) }
  const horizon = `innerhalb von ${horizonDative(b.horizonYears)}`
  return {
    title,
    text: b.peaks
      ? `Ein Speicher könnte diese Spitzen senken. Er rechnet sich bei Ihnen ${horizon} aber nicht.`
      : `Er rechnet sich bei Ihnen ${horizon} nicht.`,
  }
}

export const PLANT_NAME = { pv: 'PV-Anlage', storage: 'Speicher' } as const

function ringOf(b: CustomerBrief): CustomerBriefCopy['ring'] {
  const r = b.ring
  if (!r) return null
  return {
    qualifier: qualifierOf(r.upperBound),
    total: exactEur(r.totalEur),
    perYear: 'pro Jahr',
    legend: r.parts.map((part) => ({
      key: part.key,
      label: PLANT_NAME[part.key],
      amount: `${part.key === 'storage' && r.upperBound ? 'bis zu ' : ''}${exactEur(part.eur)}`,
    })),
  }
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
      values: row.years.map((y) => (y === null ? 'rechnet sich nicht' : yearsDative(y))),
    })),
  }
}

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

/** Der Förderhinweis als Satz: unverändert, nur ein fehlender Schlusspunkt wird ergänzt. */
function noteSentence(note: string): string {
  return /[.!?…]$/.test(note) ? note : `${note}.`
}

export const paybackText = (years: number) =>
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

// ── Endergebnis und Fussnoten ───────────────────────────────────────────────────────────────────

/** Was im Endergebnis steckt; ist nur EINE von zwei Anlagen gefördert, wird die andere benannt. */
function includesText(b: CustomerBrief): string {
  const st = b.steps!
  const taxed = st.tax !== null
  const values = st.subsidy.values
  const open = values.findIndex((v) => v === null)
  if (st.subsidy.payback && open >= 0) {
    const name = (i: number) => (st.plants[i] === 'pv' ? 'die PV-Anlage' : 'den Speicher')
    const mixed = `mit Förderung für ${name(1 - open)}, für ${name(open)} noch offen`
    return b.privat ? mixed : `${mixed}, ${taxed ? 'nach Steuer' : 'vor Steuer'}`
  }
  if (b.privat) return st.subsidy.payback ? 'nach Förderung' : 'vor Förderung'
  if (st.subsidy.payback) return taxed ? 'nach Förderung und Steuer' : 'nach Förderung, vor Steuer'
  return taxed ? 'nach Steuer, noch ohne Förderung' : 'vor Förderung und Steuer'
}

const RESULT_SUBJECT = {
  both: 'die Gesamtanlage',
  pv: 'Ihre PV-Anlage',
  storage: 'Ihren Speicher',
} as const

function resultOf(b: CustomerBrief): BriefResultCopy | null {
  const st = b.steps
  if (!st) return null
  const r = st.result
  const subject = b.case === 'both' ? 'both' : b.measure!.kind
  const finite = Number.isFinite(r.years)
  const horizon = `nach ${horizonDative(r.horizonYears)}`
  const paid = finite && r.years <= r.horizonYears
  return {
    title: `Das Endergebnis für ${RESULT_SUBJECT[subject]}`,
    left: finite
      ? {
          label: `bezahlt nach${atLeastSuffix(r.upperBound)}`,
          number: yearsNumber(r.years),
          unit: unitOf(r.years),
          text: null,
        }
      : { label: 'bezahlt', number: null, unit: null, text: 'rechnet sich nicht' },
    right:
      Math.round(r.netEur) >= 0
        ? {
            label: `das bleibt Ihnen ${horizon}${r.upperBound ? ', bis zu' : ''}`,
            amount: exactEur(r.netEur),
          }
        : { label: `${horizon} fehlen noch`, amount: exactEur(-r.netEur) },
    sub: `${includesText(b)}.${paid ? ' Danach sparen Sie Jahr für Jahr weiter.' : ''}`,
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
        ? `Gerechnet mit Ihren Messwerten von ${n} Tagen, Jahreswerte daraus hochgerechnet.`
        : `Gerechnet mit Ihren Messwerten von ${n} Tagen.`
  }
}

function footnotesOf(b: CustomerBrief): CustomerBriefCopy['footnotes'] {
  const before = b.privat ? 'vor Förderung' : 'vor Förderung und Steuer'
  const purchase = b.measure !== null || b.case === 'pv'
  const tax = b.steps?.tax ?? null
  const depreciation = (tax?.depreciationYears ?? []).flatMap((years, i) =>
    years === null
      ? []
      : [`${number(years, 1)} ${years === 1 ? 'Jahr' : 'Jahre'} (${PLANT_NAME[b.steps!.plants[i]!]})`],
  )
  return {
    red: b.peaks?.hasAbove
      ? `Rot ist der bestmögliche Fall im Rückblick${storageUpperBound(b) ? ', deshalb „bis zu“ und „frühestens“' : ''}.`
      : null,
    amounts: `Alle Beträge ${b.priceLabel}${purchase ? `, ${before}` : ''}, bei gleichbleibenden Preisen.`,
    pvEstimated:
      b.case === 'pv' || b.case === 'both' ? 'Erzeugung der PV-Anlage geschätzt.' : null,
    storageMax: storageUpperBound(b) ? 'Speicher: Höchstwert.' : null,
    estimate: 'Schätzung, keine Zusage.',
    withPeakFee: b.costs.peakFeeIncluded ? 'Stromkosten mit Gebühr für Stromspitzen.' : null,
    basis: basisSentence(b),
    ratesAsOf: b.ratesAsOfDate ? `Netz und Abgaben zum Stand ${b.ratesAsOfDate}.` : null,
    priceCases: b.priceTable ? `Preisänderung mit Alterung der Anlage, ${before}.` : null,
    tax: tax
      ? `Steuer: Richtwert mit ${number(tax.ratePercent, 1)} % Steuersatz` +
        `${tax.ifbPercent ? `, ${number(tax.ifbPercent, 1)} % Freibetrag` : ''}` +
        `${depreciation.length > 0 ? `, Abschreibung ${depreciation.join(' und ')}` : ''}` +
        '. Gilt, wenn der Betrieb Gewinn macht. Keine Steuerberatung.'
      : null,
    closing: b.measure
      ? 'Ohne Wartung und Versicherung. Alle Annahmen stehen im ausführlichen Bericht.'
      : null,
  }
}

export function customerBriefCopy(b: CustomerBrief): CustomerBriefCopy {
  const plants = [
    ...(b.measure ? [plantOf(b.measure, b.payback, 0)] : []),
    ...(b.second ? [plantOf(b.second, b.secondPayback, 1)] : []),
  ]
  return {
    headerRight: b.customerName ? `Kurzfassung für ${b.customerName}` : 'Kurzfassung',
    pageTitle: pageTitleOf(b),
    hero: heroOf(b),
    costs: costsOf(b),
    composition: compositionOf(b),
    proposal: { title: 'Unser Vorschlag', items: b.proposals.map((p) => proposalItem(b, p)) },
    plants,
    peaks: peaksOf(b.peaks),
    aside: asideOf(b),
    missing:
      b.case === 'pv' && b.measure === null
        ? {
            title: 'Was noch fehlt',
            text: 'Der Preis der PV-Anlage. Sobald er feststeht, rechnen wir aus, wann sie bezahlt ist.',
          }
        : null,
    calculation: !b.detailed
      ? null
      : b.case === 'both'
        ? {
            number: 3,
            title: 'Die Gesamtrechnung',
            subtitle: 'PV-Anlage und Speicher zusammen, Schritt für Schritt.',
          }
        : {
            number: 2,
            title: 'Die Rechnung',
            subtitle: b.privat
              ? 'Erst die Anlage, dann die Förderung.'
              : 'Erst die Anlage, dann die Förderung, dann die Steuer.',
          },
    ring: ringOf(b),
    priceTable: priceTableOf(b),
    steps: b.detailed ? stepsOf(b) : null,
    result: resultOf(b),
    openNote:
      b.steps && !b.detailed
        ? `${b.privat ? 'Förderung' : 'Förderung und Steuer'} noch nicht eingerechnet.`
        : null,
    totalPayback:
      b.totalPayback && b.steps
        ? paybackCopyOf(
            b.totalPayback,
            sum(b.steps.investment) - sum(b.steps.subsidy.values.map((v) => v ?? 0)),
            'PV-Anlage und Speicher zusammen',
          )
        : null,
    contactLabel: 'Ihr Ansprechpartner',
    footnotes: footnotesOf(b),
  }
}

/** Alle Zeichenketten eines Textmodells. */
export const textsIn = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(textsIn)
      : value !== null && typeof value === 'object'
        ? Object.values(value).flatMap(textsIn)
        : []

/** Jeder Text der Kurzfassung als eine Zeichenkette — für den Wortschatz-Test. */
export function customerBriefTexts(copy: CustomerBriefCopy): { body: string; footnotes: string } {
  const { footnotes, ...body } = copy
  return { body: textsIn(body).join(' '), footnotes: textsIn(footnotes).join(' ') }
}
