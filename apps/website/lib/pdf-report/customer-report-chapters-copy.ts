import { countryDisplay } from 'shared'

import type { BriefMeasure, CustomerBrief } from './customer-brief'
import {
  exactEur,
  horizonDative,
  number,
  paybackText,
  plain,
  plantOf,
  PV_SUBTITLE,
  storageTariffSentence,
  strong,
  WITHOUT_FEE,
  yearsDative,
  yearsNumber,
  type BriefPlantCopy,
  type BriefRun,
  type CustomerBriefCopy,
} from './customer-brief-copy'
import type { CustomerReport } from './customer-report'
import type {
  ReportLastStep,
  ReportPvPart,
  ReportStorage,
  ReportStorageBenefit,
  ReportStorageCost,
} from './customer-report-plants'
import {
  hasStorage,
  type ReportTariff,
  type ReportTariffAdvice,
  type ReportTariffBar,
} from './customer-report-tariff'
import { fixed1, upTo, type ReportTableCopy, type ReportTile } from './customer-report-text'

/** Die Texte der Kapitel „Ihre PV-Anlage", „Ihr Batteriespeicher" und „Ihr Stromtarif". */

export type ReportNotice = { title: string; text: string }

/** Was PV-Anlage und Speicher gemeinsam haben; Titel und Rückfluss sind die der Kurzfassung. */
type PlantPageCopy = { plant: BriefPlantCopy; tiles: ReportTile[] }

export type ReportPvCopy = PlantPageCopy & {
  yieldTitle: string
  yield: BriefRun[]
  legend: { own: string; grid: string; unit: string }
  months: string[]
  partsTitle: string
  parts: ReportTableCopy
  perKwh: BriefRun[] | null
  /** Ohne Preis statt des Rückflusses. */
  limits: { title: string; table: ReportTableCopy; text: string } | null
  notice: ReportNotice
}

export type ReportStorageCopy = PlantPageCopy & {
  costsTitle: string
  costs: ReportTableCopy
  benefitsTitle: string
  benefits: ReportTableCopy
  comparison: { title: string; sentence: string; table: ReportTableCopy } | null
  notice: ReportNotice
}

export type ReportTariffTone = 'best' | 'contract' | 'spot' | 'today' | 'contract-today'

export type ReportTariffCopy = {
  subtitle: string
  note: string | null
  bars: { name: string; sub: string | null; amount: string; tone: ReportTariffTone }[]
  whyTwice: ReportNotice | null
  spot: {
    title: string
    sentence: BriefRun[]
    legend: { dearer: string; cheaper: string; unit: string }
    months: { label: string; value: string }[]
  } | null
  spotAndPv: ReportNotice | null
  advice: ReportNotice | null
}

const NO_MAINTENANCE = 'Ohne Wartung und Versicherung.'
const shownLines = (lines: (string | null)[]) => lines.filter((line) => line !== null)

const row = (label: string, value: string, emphasis = false) => ({
  cells: [{ text: label }, { text: value }],
  emphasis,
})

// ── Anlagen ─────────────────────────────────────────────────────────────────────────────────────

function lastStepText(step: ReportLastStep | null, privat: boolean): string {
  if (!step) return privat ? 'vor Förderung' : 'vor Förderung und Steuer'
  const included = [...(step.subsidy ? ['Förderung'] : []), ...(step.tax ? ['Steuer'] : [])]
  const years = Number.isFinite(step.years)
    ? `nach ${yearsDative(step.years)}`
    : paybackText(step.years)
  return `mit ${included.join(' und ')} ${years}`
}

/** Die Kennzahlen der Kurzfassung als Kacheln, mit den Unterzeilen des Berichts. */
function plantPageOf(
  report: CustomerReport,
  brief: CustomerBriefCopy,
  kind: 'pv' | 'storage',
  savingSub: string | null,
  lastStep: ReportLastStep | null,
): PlantPageCopy {
  const { offered, offeredPayback, measure } = report.brief
  const plant =
    kind === 'storage' && offered
      ? plantOf(offered, offeredPayback, 1)
      : brief.plants[measure!.kind === kind ? 0 : 1]!
  const subs = [null, savingSub, lastStepText(lastStep, report.brief.privat)]
  return { plant, tiles: plant.figures.map((f, i) => ({ ...f, sub: subs[i] ?? f.sub })) }
}

/** Der Speicher des Kapitels: Anschaffung oder Vorschlag neben einer PV-Anlage ohne Preis. */
const storageMeasureOf = (b: CustomerBrief): BriefMeasure =>
  [b.measure, b.second].find((m) => m?.kind === 'storage') ?? b.offered!

// ── Ihre PV-Anlage ──────────────────────────────────────────────────────────────────────────────

const PV_PART: Record<ReportPvPart, string> = {
  energy: 'Weniger Energie vom Lieferanten',
  grid: 'Weniger Netzkosten',
  levies: 'Weniger Abgaben',
  'feed-in': 'Einspeisevergütung',
}

/** Ab diesem Anteil heisst es „den Rest speisen Sie ein". */
const FEED_IN_SHARE = 0.01

const before = (b: CustomerBrief) => (b.privat ? 'vor Förderung' : 'vor Förderung und Steuer')

/** Kacheln und Höchstpreise einer PV-Anlage ohne Preis. */
function openPvOf(
  { brief: b, pv }: CustomerReport,
  savingSub: string,
): PlantPageCopy & { limits: NonNullable<ReportPvCopy['limits']> } {
  const { kwp, limits } = pv!.open!
  const last = limits.at(-1)!
  return {
    plant: {
      chapter: { number: 1, title: 'Ihre PV-Anlage', subtitle: PV_SUBTITLE },
      figures: [],
      paybackTitle: '',
      payback: null,
      noChart: null,
    },
    tiles: [
      {
        ...(kwp === null
          ? { label: 'Strom pro Jahr', value: `${number(pv!.generationKwh)}\u00a0kWh` }
          : { label: 'Größe der Anlage', value: `${number(kwp, 1)}\u00a0kWp` }),
        sub: 'Preis noch offen',
        accent: false,
      },
      {
        label: 'Sie sparen jedes Jahr rund',
        value: exactEur(pv!.savingEur),
        sub: savingSub,
        accent: true,
      },
      {
        label: 'Sie darf höchstens kosten',
        value: exactEur(last.priceEur),
        sub: `damit in ${yearsDative(last.years)} bezahlt`,
        accent: false,
      },
    ],
    limits: {
      title: 'Was darf die Anlage kosten?',
      table: {
        columns: ['Bezahlt nach', 'Preis höchstens', ...(kwp === null ? [] : ['je kWp'])],
        rows: limits.map((limit) => ({
          cells: [
            yearsDative(limit.years),
            exactEur(limit.priceEur),
            ...(limit.perKwpEur === null ? [] : [exactEur(limit.perKwpEur)]),
          ].map((text) => ({ text })),
          emphasis: limit === last,
        })),
      },
      text: `Ersparnis mal Jahre, ${before(b)}. Damit können Sie Angebote direkt vergleichen.`,
    },
  }
}

/** Ein Tarifwechsel aus demselben Bericht ändert den Preis, zu dem die Ersparnis der Anlage gerechnet ist. */
function pvTariffNote(b: CustomerBrief, atContractPrice: boolean): string[] {
  if (!b.needsSpotTariff && !b.proposals.some((p) => p.kind === 'tariff')) return []
  return [
    `Gerechnet ist mit Ihrem ${atContractPrice ? 'neuen Vertragspreis' : 'heutigen Tarif'}.`,
    'Wechseln Sie in einen billigeren Tarif, spart die Anlage meist weniger.',
  ]
}

export function reportPvCopy(
  report: CustomerReport,
  brief: CustomerBriefCopy,
): ReportPvCopy | null {
  const { pv } = report
  if (!pv) return null
  const { monthsShort } = countryDisplay(report.country)
  const weather = pv.weather
    ? `aus Wetterdaten der Jahre ${pv.weather.from} bis ${pv.weather.to}`
    : 'aus Wetterdaten mehrerer Jahre'
  const savingSub = pv.atContractPrice ? 'zum neuen Vertragspreis' : 'zu Ihrem heutigen Tarif'
  return {
    ...(pv.open
      ? openPvOf(report, savingSub)
      : { ...plantPageOf(report, brief, 'pv', savingSub, pv.lastStep), limits: null }),
    yieldTitle: 'So viel Strom kommt von Ihrer PV-Anlage',
    yield: [
      plain(`Die Anlage erzeugt rund ${number(pv.generationKwh)}\u00a0kWh im Jahr`),
      ...(pv.coverage !== null
        ? [
            plain(' und deckt damit '),
            strong(`${number(pv.coverage * 100)}\u00a0% Ihres Verbrauchs`),
          ]
        : []),
      plain(
        1 - pv.selfShare < FEED_IN_SHARE
          ? `. Ihr ${report.brief.privat ? 'Haushalt' : 'Betrieb'} braucht tagsüber so viel Strom, dass Sie praktisch alles selbst verbrauchen.`
          : `. ${number(pv.selfShare * 100)}\u00a0% davon verbrauchen Sie selbst, den Rest speisen Sie ein.`,
      ),
    ],
    legend: { own: 'eigener PV-Strom', grid: 'weiter aus dem Netz', unit: 'in kWh je Monat' },
    months: pv.months.map((m) => monthsShort[m.month - 1]!),
    partsTitle: 'Woher die Ersparnis kommt',
    parts: {
      columns: [],
      rows: [
        ...pv.parts.map((part) => row(PV_PART[part.key], exactEur(part.eur))),
        row('Zusammen pro Jahr', exactEur(pv.savingEur), true),
      ],
    },
    perKwh:
      pv.centPerKwh === null
        ? null
        : [
            plain('Jede selbst verbrauchte Kilowattstunde spart '),
            strong(`${fixed1(pv.centPerKwh)} Cent`),
            plain('.'),
          ],
    notice: {
      title: 'Wie sicher ist die Schätzung?',
      text: [
        `Die Erzeugung ist ${weather}${pv.locationName ? ` für ${pv.locationName}` : ''} berechnet, nicht gemessen.`,
        ...(pv.spreadPercent !== null
          ? [`Zwischen den Jahren schwankt sie um rund ${number(pv.spreadPercent, 1)}\u00a0%.`]
          : []),
        'Die Schätzung ist eher etwas günstig als vorsichtig.',
        ...pvTariffNote(report.brief, pv.atContractPrice),
        ...(pv.open ? ['Lassen Sie beim Preis deshalb etwas Luft.'] : []),
      ].join(' '),
    },
  }
}

// ── Ihr Batteriespeicher ────────────────────────────────────────────────────────────────────────

const kwhText = (kwh: number) => `${number(kwh)}\u00a0kWh`

function costLabel(key: ReportStorageCost, { device }: ReportStorage): string {
  return {
    device: `Speicher (${kwhText(device.kwh)}, ${number(device.kw, 1)}\u00a0kW)`,
    inverter: 'Eigener Wechselrichter',
    foundation: 'Betonsockel',
    installation: 'Installation (Richtwert)',
  }[key]
}

/** „gegenüber …" zu einem Tarif, der ohne den Speicher günstiger wäre. */
function againstText({ cheaper }: NonNullable<CustomerBrief['fixedStorage']>): string {
  if (cheaper.side === 'dynamic') return 'dem Börsenpreis-Tarif'
  return cheaper.side === 'own' ? 'Ihrem heutigen Tarif' : cheaper.name
}

function benefitLabel(
  key: ReportStorageBenefit,
  eur: number,
  st: ReportStorage,
  fixed: CustomerBrief['fixedStorage'],
): string {
  switch (key) {
    case 'peaks':
      return 'Weniger Spitzengebühr'
    case 'charging':
      if (eur < 0) return 'Verlust beim Laden'
      if (st.atSpotPrice) {
        return st.withPv ? 'Günstiger laden, mehr eigener PV-Strom' : 'Günstiger laden'
      }
      return st.withPv ? 'Mehr eigener PV-Strom' : 'Günstiger laden'
    case 'tariff-gap':
      if (fixed) return `Mehrkosten gegenüber ${againstText(fixed)}`
      return st.gapTariff!.side === 'dynamic'
        ? 'Mehrkosten durch den Börsenpreis-Tarif'
        : `Mehrkosten durch ${st.gapTariff!.name}`
  }
}

/** Ab diesem Anteil des Zeitraums ist die Rückzahlzeit knapp. */
const TIGHT_SHARE = 0.75

function storageNotice(report: CustomerReport, st: ReportStorage): ReportNotice {
  const { brief: b } = report
  const measure = storageMeasureOf(b)
  const h = b.horizonYears
  return {
    title: 'Was Sie wissen sollten',
    text: shownLines([
      measure.grossPaybackYears > h
        ? `Ohne Förderung ist der Speicher in ${horizonDative(h)} nicht bezahlt.`
        : measure.grossPaybackYears > TIGHT_SHARE * h
          ? 'Das Ergebnis ist knapp.'
          : null,
      measure.needsPeaks
        ? 'Der Speicher rechnet sich nur, wenn er die Spitzen rechtzeitig abfängt.'
        : null,
      storageTariffSentence(b),
      'Die Alterung der Batterie ist nicht eingerechnet.',
      st.smaller
        ? `Der kleinere Speicher mit ${kwhText(st.smaller.kwh)} ist nach ${yearsDative(st.smaller.years)} bezahlt, bringt über ${h} ${h === 1 ? 'Jahr' : 'Jahre'} aber weniger.`
        : null,
    ]).join(' '),
  }
}

function deviceComparison(
  c: NonNullable<ReportStorage['comparison']>,
  horizonYears: number,
): NonNullable<ReportStorageCopy['comparison']> {
  const h = horizonDative(horizonYears)
  return {
    title: 'Verglichen mit anderen Geräten',
    sentence:
      c.paid === 0
        ? `${c.checked} Geräte geprüft, vor Förderung ist keines in ${h} bezahlt.`
        : `${c.checked} Geräte geprüft, ${c.paid} ${c.paid === 1 ? 'ist' : 'sind'} in ${h} bezahlt. ` +
          'Oben das empfohlene, dann gereiht nach dem Betrag, der bleibt.',
    table: {
      columns: [
        'Gerät',
        'Größe',
        'Kosten',
        `spart pro Jahr${c.upperBound ? ' bis zu' : ''}`,
        'bezahlt nach',
        `bleibt nach ${horizonYears}\u00a0J.`,
      ],
      rows: c.devices.map((device, i) => ({
        cells: [
          device.name,
          kwhText(device.kwh),
          exactEur(device.investmentEur),
          exactEur(device.savingEur),
          Number.isFinite(device.paybackYears)
            ? `${yearsNumber(device.paybackYears)}\u00a0J.`
            : 'gar nicht',
          exactEur(device.remainingEur),
        ].map((text) => ({ text })),
        emphasis: i === 0,
      })),
    },
  }
}

export function reportStorageCopy(
  report: CustomerReport,
  brief: CustomerBriefCopy,
): ReportStorageCopy | null {
  const st = report.storage
  if (!st) return null
  const { brief: b } = report
  const measure = storageMeasureOf(b)
  return {
    ...plantPageOf(
      report,
      brief,
      'storage',
      measure.needsPeaks ? 'wenn er alle Spitzen abfängt' : null,
      st.lastStep,
    ),
    costsTitle: 'Was er kostet',
    costs: {
      columns: [],
      rows:
        st.costs.length === 1
          ? [row(costLabel(st.costs[0]!.key, st), exactEur(st.costs[0]!.eur), true)]
          : [
              ...st.costs.map((cost) => row(costLabel(cost.key, st), exactEur(cost.eur))),
              row('Zusammen', exactEur(st.investmentEur), true),
            ],
    },
    benefitsTitle: 'Was er bringt',
    benefits: {
      columns: [],
      rows: [
        ...st.benefits.map((part) =>
          row(benefitLabel(part.key, part.eur, st, b.fixedStorage), upTo(part.key === 'peaks', part.eur)),
        ),
        row('Ersparnis pro Jahr', upTo(measure.upperBound, st.savingEur), true),
      ],
    },
    comparison: st.comparison && deviceComparison(st.comparison, b.horizonYears),
    notice: storageNotice(report, st),
  }
}

// ── Ihr Stromtarif ──────────────────────────────────────────────────────────────────────────────

const isScaled = (basis: ReportTariff['basis']) => basis === 'projected' || basis === 'linear'

function tariffSubtitle(b: CustomerBrief, t: ReportTariff): string {
  const costs = isScaled(t.basis)
    ? 'Was Ihr Strom pro Jahr kostet, je nach Tarif, auf ein Jahr hochgerechnet.'
    : t.basis === 'measured'
      ? `Was Ihr Strom in den ${b.measuredDays} gemessenen Tagen gekostet hätte, je nach Tarif.`
      : 'Was Ihr Strom pro Jahr kostet, je nach Tarif.'
  return t.withPlannedPv ? `${costs} Alle Wege sind mit der PV-Anlage gerechnet.` : costs
}

/** Der letzte Tag des heutigen Preises zu einem Beginn „TT.MM.JJJJ". */
function dayBefore(date: string): string {
  const [day, month, year] = date.split('.').map(Number) as [number, number, number]
  const before = new Date(Date.UTC(year, month - 1, day - 1))
  return [before.getUTCDate(), before.getUTCMonth() + 1]
    .map((part) => String(part).padStart(2, '0'))
    .concat(String(before.getUTCFullYear()))
    .join('.')
}

function barNameOf(
  bar: ReportTariffBar,
  b: CustomerBrief,
  t: ReportTariff,
): { name: string; sub: string | null } {
  const from = b.contractStartDate ? `ab ${b.contractStartDate}` : null
  const withStorage = t.bars.some((other) => hasStorage(other.id))
  switch (bar.id) {
    case 'today':
      return b.ownContract
        ? {
            name: 'Ihr Vertrag, heutiger Preis',
            sub: b.contractStartDate && `gilt nur noch bis ${dayBefore(b.contractStartDate)}`,
          }
        : { name: 'Ihr Tarif heute', sub: null }
    case 'comparison':
      if (b.ownContract) return { name: 'Ihr Vertrag, neuer Preis', sub: from }
      return bar.supplier
        ? { name: bar.supplier, sub: 'Vergleichstarif' }
        : { name: 'Vergleichstarif', sub: null }
    case 'fixed-storage':
      if (bar.fixedSide === 'own') return { name: 'Ihr Tarif mit Speicher', sub: null }
      return b.ownContract
        ? { name: 'Ihr Vertrag, neuer Preis, mit Speicher', sub: from }
        : { name: `${bar.supplier ?? 'Vergleichstarif'} mit Speicher`, sub: null }
    case 'spot':
      return {
        name: withStorage ? 'Börsenpreis ohne Speicher' : 'Börsenpreis-Tarif',
        sub: t.spotName,
      }
    case 'spot-storage':
      return {
        name: t.existingStorage ? 'Börsenpreis mit Ihrem Speicher' : 'Börsenpreis mit Speicher',
        sub: t.spotName,
      }
  }
}

function toneOf(bar: ReportTariffBar, index: number, ownContract: boolean): ReportTariffTone {
  if (index === 0) return 'best'
  if (bar.id === 'today') return ownContract ? 'contract-today' : 'today'
  return bar.id === 'spot' || bar.id === 'spot-storage' ? 'spot' : 'contract'
}

function spotSentence(b: CustomerBrief, spot: NonNullable<ReportTariff['spot']>): BriefRun[] {
  const period =
    b.basis === 'annual' ? 'Im gemessenen Jahr' : `In den ${b.measuredDays} gemessenen Tagen`
  const reference = b.ownContract ? 'Ihr eigener Vertrag mit dem neuen Preis' : 'Ihr heutiger Tarif'
  const { differenceEur, months } = spot
  const dearer = months.filter((m) => m.eur > 0).length
  const monthly = months.every((m) => m.eur < 0)
    ? 'Er war in jedem Monat billiger.'
    : dearer === months.length
      ? 'Er war in jedem Monat teurer.'
      : `Teurer war er in ${dearer} von ${months.length} Monaten.`
  if (differenceEur === 0) {
    return [
      plain(
        `Der Preis ändert sich jede Stunde. ${period} hätte er ohne Speicher zusammen gleich viel gekostet wie ${reference}. ${monthly}`,
      ),
    ]
  }
  return [
    plain(`Der Preis ändert sich jede Stunde. ${period} wäre er ohne Speicher zusammen `),
    strong(`${exactEur(Math.abs(differenceEur))} ${differenceEur > 0 ? 'teurer' : 'billiger'}`),
    plain(` gewesen als ${reference}. ${monthly}`),
  ]
}

function adviceText(b: CustomerBrief, advice: ReportTariffAdvice): string {
  switch (advice.kind) {
    case 'existing-storage': {
      const period =
        b.basis === 'annual'
          ? 'Im gemessenen Jahr'
          : b.basis === 'measured'
            ? `In den ${b.measuredDays} gemessenen Tagen`
            : 'Auf ein Jahr hochgerechnet'
      return `Der Börsenpreis-Tarif lohnt sich bei Ihnen durch Ihren Speicher: Er lädt, wenn der Strom billig ist. ${period} wären es zusammen rund ${exactEur(advice.eur)} weniger gewesen.`
    }
    case 'spot-with-storage':
      return 'Der Börsenpreis-Tarif lohnt sich bei Ihnen nur zusammen mit dem Speicher: Er lädt, wenn der Strom billig ist.'
    case 'fixed-with-storage':
      return storageTariffSentence(b)!
    case 'spot':
      return 'Der Börsenpreis-Tarif war im gemessenen Zeitraum günstiger. Er lohnt sich, wenn Sie mit wechselnden Preisen leben können: In teuren Monaten zahlen Sie mehr, in günstigen weniger.'
    case 'supplier':
      return `Im gemessenen Zeitraum war ${advice.supplier} am günstigsten. Prüfen Sie vor dem Wechsel, wie lange der Preis gilt.`
    case 'own-contract':
      return 'Bleiben Sie bei Ihrem Vertrag. Der neue Preis kommt von selbst, Sie müssen nichts tun.'
    case 'stay':
      return 'Bleiben Sie bei Ihrem Tarif. Er war im gemessenen Zeitraum der günstigste.'
  }
}

const signedNumber = (eur: number) =>
  `${eur > 0 ? '+' : eur < 0 ? '−' : ''}${number(Math.abs(eur))}`

export function reportTariffCopy(report: CustomerReport): ReportTariffCopy | null {
  const t = report.tariff
  if (!t) return null
  const { brief: b } = report
  const { monthsShort } = countryDisplay(report.country)
  const contractBars = t.bars.filter((bar) => ['today', 'comparison'].includes(bar.id))
  return {
    subtitle: tariffSubtitle(b, t),
    note: t.peakFeeOmitted ? WITHOUT_FEE : null,
    bars: t.bars.map((bar, i) => ({
      ...barNameOf(bar, b, t),
      amount: `${bar.upperBound ? 'bestenfalls ' : ''}${exactEur(bar.shownEur)}`,
      tone: toneOf(bar, i, b.ownContract),
    })),
    whyTwice:
      b.ownContract && contractBars.length > 1
        ? {
            title: 'Warum steht „Ihr Vertrag“ mehrmals da?',
            text: t.bars.some((bar) => bar.id === 'fixed-storage')
              ? 'Es ist immer derselbe Vertrag: einmal mit dem heutigen Preis, einmal mit dem neuen Preis und einmal mit dem neuen Preis und Speicher.'
              : 'Es ist immer derselbe Vertrag: einmal mit dem heutigen und einmal mit dem neuen Preis.',
          }
        : null,
    spot: t.spot && {
      title: 'Was wäre mit einem Börsenpreis-Tarif?',
      sentence: spotSentence(b, t.spot),
      legend: {
        dearer: 'Börsenpreis teurer',
        cheaper: 'Börsenpreis billiger',
        unit: 'in € je Monat',
      },
      months: t.spot.months.map((m) => ({
        label: monthsShort[m.month - 1]!,
        value: signedNumber(m.eur),
      })),
    },
    spotAndPv:
      t.spot && t.withPlannedPv && t.spot.differenceEur > 0
        ? {
            title: 'Warum passt ein Börsenpreis oft schlecht zu einer PV-Anlage?',
            text: 'Ihre Anlage liefert vor allem mittags. Dann ist Strom an der Börse meist billig. Ihr eigener Strom erspart Ihnen dort also weniger.',
          }
        : null,
    advice: t.advice && { title: 'Unser Rat', text: adviceText(b, t.advice) },
  }
}

// ── Fussnoten ───────────────────────────────────────────────────────────────────────────────────

const ASSUMED_EFFICIENCY = {
  all: 'Wirkungsgrad der Geräte angenommen.',
  others: 'Wirkungsgrad der Vergleichsgeräte angenommen.',
  recommended: 'Wirkungsgrad des empfohlenen Geräts angenommen.',
  some: 'Wirkungsgrad einiger Geräte angenommen.',
} as const

/** „September 2026" zu einem ISO-Datum. */
function monthYear(isoDate: string, report: CustomerReport): string {
  const [year, month] = isoDate.split('-')
  return `${countryDisplay(report.country).monthsLong[Number(month) - 1]} ${year}`
}

export function chapterFootnotesOf(
  report: CustomerReport,
  { footnotes: f }: CustomerBriefCopy,
): Record<'pv' | 'storage' | 'tariff', string[]> {
  const catalog = report.storage?.catalog
  return {
    pv: shownLines([f.amounts, f.pvEstimated, f.estimate, NO_MAINTENANCE, f.ratesAsOf]),
    storage: shownLines([
      f.amounts,
      f.storageMax,
      f.estimate,
      NO_MAINTENANCE,
      f.ratesAsOf,
      catalog?.priceAsOf ? `Gerätepreise: Stand ${monthYear(catalog.priceAsOf, report)}.` : null,
      catalog?.assumedEfficiency ? ASSUMED_EFFICIENCY[catalog.assumedEfficiency] : null,
    ]),
    tariff: shownLines([
      `Alle Beträge ${report.brief.priceLabel}.`,
      f.withPeakFee,
      report.tariff?.bars.some((bar) => bar.upperBound) ? f.storageMax : null,
      'Börsenpreise aus der Vergangenheit, keine Vorhersage.',
      f.ratesAsOf,
    ]),
  }
}
