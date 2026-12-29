import { countryDisplay, priceBasisLabel, type BillingModel } from 'shared'

import { formatEur } from '@/lib/format'
import {
  comparisonStorageWayLabel,
  contractPriceNote,
  OWN_CONTRACT_NEW_PRICE_DATIVE,
} from '@/lib/own-contract'
import {
  currentTariffLabel,
  FALLBACK_DYNAMIC_TARIFF,
  NO_DYNAMIC_TARIFF_COMPARISON,
} from '@/lib/report-copy'
import { ratesAsOfLabel, ratesAsOfWithoutPvSentence } from '@/lib/rates-as-of-copy'
import { aboutYears, aboutYearsDative } from './break-even-band'
import { shownPvInvestmentOf } from './planned-pv'
import type { ExecutiveSummary, ExecutiveSummaryWay } from './executive-summary'

/**
 * Die Kundentexte der Vorderseite „Auf einen Blick". Kundensprache: keine Fachbegriffe wie
 * „Kappung", „Amortisation", „Ladesteuerung" oder „Leistungspreis" (ein Test hält sie fern), und
 * jede geschätzte oder obere Zahl ist als solche gekennzeichnet.
 */

/** Ein Textstück; `bold` für Zahlen im Fliesstext. */
export type CopyRun = { text: string; bold: boolean }

export type ExecutiveSummaryCopy = {
  /** Linke Box: Ersparnis pro Jahr; ohne Ersparnis steht statt der Zahl der Satz. */
  savingBox: { label: string; qualifier: string | null; amount: string | null; sub: string }
  /** Rechte Box, nur mit Speicherblock. */
  paybackBox: { label: string; prefix: string | null; value: string; sub: string } | null
  /** Nur mit geplanter PV als Hauptmaßnahme: der Tarifwechsel neben PV- und Speicher-Box. */
  switchLine?: string
  /** Zeile unter den Boxen: Rechenbasis, bei unbekanntem Tarif mit dem Hinweis darauf. */
  basisLine: string
  /** Informationszeile zum neuen Preis des eigenen Vertrags, direkt unter der Rechenbasis. */
  contractNote?: string
  wayLabels: string[]
  /** Überschrift der Wege, nur wo sie nicht „pro Jahr" lautet (einfachere Fassung, gemessener Zeitraum). */
  waysTitle?: string
  loadSentence: string
  waysSentence: string
  /** Zeile unter „Ihr Speicher" — entfällt, wo die Speicher-Ersparnis schon die grosse Zahl ist. */
  storageSaving: string | null
  /** Sätze unter dem Break-even-Band, nur mit Speicherempfehlung. */
  storage: CopyRun[] | null
  storageVerdict: string | null
  /** Titel des Rings „Woher die Ersparnis kommt". */
  donutTitle: string
}

/** Fusszeile der Vorderseite — eine Konstante, damit sie sich leicht entfernen lässt. */
export const EXECUTIVE_SUMMARY_FOOTER =
  'Schätzung, keine Zusage. Annahmen und Risiken, u. a. beim Börsenpreis, im weiteren Bericht.'

/** Name des dynamischen Tarifs der Vorderseite; ohne Angabe der bisherige feste Name. */
const spotName = (s: ExecutiveSummary): string => s.tariffName ?? FALLBACK_DYNAMIC_TARIFF.name

/** „Text **fett** Text" → Textstücke. */
function runs(template: string): CopyRun[] {
  return template
    .split('**')
    .map((text, i) => ({ text, bold: i % 2 === 1 }))
    .filter((run) => run.text !== '')
}

function wayLabel(
  way: ExecutiveSummaryWay,
  spot: string,
  plannedPv: boolean,
  ownContract: boolean,
): string {
  switch (way.id) {
    case 'today':
      return currentTariffLabel(plannedPv, ownContract)
    case 'comparison':
      // Der Name ist schon „Ihr Vertrag, neuer Preis …" (`analysisWithOwnContract`).
      if (ownContract && way.supplier) return way.supplier
      return way.supplier ? `${way.supplier} (Ihr gefundener Tarif)` : 'Ihr gefundener Tarif'
    case 'spot':
      return `${spot} (Börsenpreis)`
    case 'spot-storage':
      return `${spot} mit Speicher, der günstig lädt`
    case 'fixed-storage':
      return way.fixedSide === 'own'
        ? 'Ihr heutiger Tarif mit Speicher'
        : comparisonStorageWayLabel(way.supplier ?? 'Ihr gefundener Tarif', ownContract)
  }
}

/** Bezug der Speicher-Ersparnis, wo er nicht der Börsentarif des Speichers selbst ist; kurz, weil die Box zwei Zeilen fasst. */
const againstBest = (s: ExecutiveSummary): string =>
  s.storage?.bestWithoutStorage ? ' gegenüber dem besten Tarif allein' : ''

/** Der Tarif, auf dem der empfohlene Speicher läuft — „Speicher mit …" / „Speicher im …". */
function storageTariff(s: ExecutiveSummary): string {
  const way = s.ways.find((w) => w.id === 'fixed-storage')
  if (!way) return `mit ${spotName(s) || 'dynamischem Tarif'}`
  if (s.ownContract) return 'in Ihrem eigenen Vertrag'
  return way.fixedSide === 'own' ? 'in Ihrem heutigen Tarif' : `mit ${comparisonTarget(way)}`
}

const comparisonTarget = (way: ExecutiveSummaryWay) => way.supplier ?? 'Ihrem gefundenen Tarif'

/** „(März bis August)" aus dem ersten und letzten Tag des Lastgang-Diagramms; ohne Tage leer. */
function measuredMonthsText(s: ExecutiveSummary): string {
  const peaks = s.load.dailyPeaks
  if (peaks.length === 0) return ''
  const names = countryDisplay(s.load.country).monthsLong
  const month = (day: string) => names[new Date(Date.parse(day)).getUTCMonth()]!
  const first = month(peaks[0]!.day)
  const last = month(peaks.at(-1)!.day)
  return first === last ? ` (${first})` : ` (${first} bis ${last})`
}

/** Wortlaut der Basis `projected`; die Zusammenfassung übernimmt ihn für „Ihre Stromkosten heute". */
export const PROJECTED_BASIS_WORDS = 'geschätzt, hochgerechnet'

function basisText(s: ExecutiveSummary): string {
  switch (s.header.basis) {
    case 'projected':
      return `${PROJECTED_BASIS_WORDS} aus ${s.header.measuredDays} gemessenen Tagen${measuredMonthsText(s)}`
    case 'linear':
      return `Jahreswerte linear hochgerechnet aus ${s.header.measuredDays} Tagen Messdaten.`
    case 'annual':
      return `gerechnet mit Ihren Messwerten von ${s.header.measuredDays} Tagen`
    case 'measured':
      return `Beträge über ${s.header.measuredDays} gemessene Tage${measuredMonthsText(s)}, nicht hochgerechnet`
  }
}

function tariffTarget(s: ExecutiveSummary): string {
  const recommended = s.ways.find((way) => way.isRecommended)!
  return recommended.id === 'comparison' || recommended.id === 'fixed-storage'
    ? comparisonTarget(recommended)
    : spotName(s)
}

const UNKNOWN_TARIFF_NOTE =
  'Ihren aktuellen Tarif kennen wir nicht; ein Tarifwechsel ist deshalb nicht bewertet.'

/**
 * Tarifwechsel-Anteil der Hero-Zahl, wenn daneben eine Rückzahlzeit steht: dann nennen beide Boxen
 * ihren Bezug, sonst teilt man die Investition durch die Gesamtersparnis.
 */
function switchShareBesidePayback(s: ExecutiveSummary): number | null {
  if (!s.storage || s.variant === 'tarif-unbekannt') return null
  const stage = s.stages.find((st) => st.id === 'ohne-anschaffung')
  return stage && stage.savingPerYearEur > 0 ? stage.savingPerYearEur : null
}

/** Mit Speicher, aber der Tarifwechsel allein spart nichts: die Ersparnis kommt vom Speicher. */
const switchAloneSavesNothing = (s: ExecutiveSummary): boolean =>
  (s.stages.find((st) => st.id === 'ohne-anschaffung')?.savingPerYearEur ?? Infinity) <= 0

function savingBox(s: ExecutiveSummary): ExecutiveSummaryCopy['savingBox'] {
  const label = 'Ersparnis pro Jahr'
  const total = s.header.savingPerYearEur
  if (total <= 0) {
    return {
      label,
      qualifier: null,
      amount: null,
      sub: 'Mit den heutigen Daten ergibt sich für Sie keine Ersparnis.',
    }
  }
  const switchShare = switchShareBesidePayback(s)
  const sub =
    switchShare !== null
      ? `davon ${formatEur(switchShare)} ohne Investition (Tarifwechsel)`
      : s.variant === 'tarif-unbekannt'
      ? `durch einen Speicher gegenüber ${s.storage?.bestWithoutStorage?.name ?? spotName(s)} ohne Speicher`
      : s.variant === 'nur-speicher'
        ? 'durch einen Speicher in Ihrem heutigen Tarif'
      : s.storage && switchAloneSavesNothing(s)
        ? `Speicher ${storageTariff(s)}`
      : s.storage
        ? 'Tarifwechsel plus Speicher'
        : `durch den Wechsel zu ${tariffTarget(s)}, ohne Anschaffung`
  return {
    label,
    qualifier: s.confidence.hasUpperBound ? 'bis zu' : 'rund',
    amount: formatEur(total),
    sub,
  }
}

function paybackBox(s: ExecutiveSummary): ExecutiveSummaryCopy['paybackBox'] {
  const st = s.storage
  if (!st) return null
  const investment = formatEur(st.investment.netEur)
  // Mit Tarifwechsel-Anteil links: Betrag hier ist die Investition, auf der die Rückzahlzeit beruht
  // (nach Förderung), daneben die Speicher-Ersparnis; „nach Förderung" passt bei 9 pt nicht mehr.
  const sub =
    switchShareBesidePayback(s) !== null
      ? `${investment} Investition, spart ${st.upperBound ? 'bis zu' : 'rund'} ${formatEur(st.savingPerYearEur)}/Jahr`
      : st.hasSubsidy
        ? `bei ${investment} Investition nach Förderung`
        : `bei ${investment} Investition`
  return {
    label: 'Rückzahlzeit des Speichers',
    prefix: st.upperBound ? 'frühestens' : null,
    value: aboutYears(st.amortizationYears),
    sub,
  }
}

/** Zusatz an „Ihre Kosten" bzw. „Ihr Tarif", wenn die Seite mit der geplanten PV rechnet. */
const withPlannedPv = (s: ExecutiveSummary): string => (s.plannedPv ? ' mit der geplanten PV' : '')

/** Die echten Kosten von heute als eigener Satz vor den Wegen; leer ohne geplante PV. */
function todayWithoutPvSentence(s: ExecutiveSummary): string {
  const eur = s.plannedPv?.todayWithoutPvEur
  if (eur == null) return ''
  return s.ratesAsOfDate
    ? `${ratesAsOfWithoutPvSentence(s.ratesAsOfDate, formatEur(eur))} `
    : `Heute, ohne PV, zahlen Sie rund ${formatEur(eur)} (gemessen). `
}

/**
 * Mit gewähltem Stand und ohne geplante PV steht der Tarifstand einmal in der Überschrift der Wege
 * (mit geplanter PV trägt ihn der Satz ohne PV); im Wege-Satz bräche er die zwei Zeilen. Beim eigenen
 * Vertrag nennen die Balken die geplante PV nicht, deshalb nennt sie die Überschrift.
 */
function waysTitleOf(s: ExecutiveSummary, title: string): Pick<ExecutiveSummaryCopy, 'waysTitle'> {
  if (s.ownContract && s.plannedPv) return { waysTitle: `${title}, mit der geplanten PV` }
  const dated = s.ratesAsOfDate && !s.plannedPv ? `${title} ${ratesAsOfLabel(s.ratesAsOfDate)}` : null
  return dated ? { waysTitle: dated } : title === DEFAULT_WAYS_TITLE ? {} : { waysTitle: title }
}

/** Überschrift der Wege, wo `waysTitle` fehlt (`document.tsx`). */
const DEFAULT_WAYS_TITLE = 'Ihre Stromkosten pro Jahr'

/** Welche Spitze die Gebühr bestimmt — je Abrechnungsmodell. */
const PEAK_FEE_SENTENCE: Record<BillingModel, string> = {
  annual_max: 'Die höchste Viertelstunde im Abrechnungsjahr bestimmt die Spitzengebühr',
  monthly_max_average: 'Der höchste Balken im Monat bestimmt die Spitzengebühr',
  monthly_max_sum: 'Der höchste Balken im Monat bestimmt die Spitzengebühr',
}

function loadSentence(s: ExecutiveSummary): string {
  const base = 'Die Balken zeigen Ihre höchste Leistung pro Tag.'
  if (!s.hasLeistungspreis) return base
  const fee = `${base} ${PEAK_FEE_SENTENCE[s.billingModel ?? 'monthly_max_sum']}`
  return s.storage?.upperBound
    ? `${fee}; ein Speicher kann Spitzen über der Linie abfangen (Höchstwert).`
    : `${fee}.`
}

const fixedStorageSubject = (way: ExecutiveSummaryWay): string =>
  way.fixedSide === 'own'
    ? 'Mit einem Speicher in Ihrem heutigen Tarif'
    : `Mit dem Wechsel zu ${comparisonTarget(way)} und einem Speicher`

/**
 * Wege-Satz beim eigenen Vertrag: ausgegangen wird von dessen neuem Preis, nicht von heute — sonst
 * stünde die Preisänderung als Wirkung der Maßnahme da. `null`, wo das nicht zutrifft.
 */
function ownContractSentence(s: ExecutiveSummary, fee: string, peak: string): string | null {
  const own = s.ways.find((way) => way.id === 'comparison')
  if (!s.ownContract || !own) return null
  const base =
    `${todayWithoutPvSentence(s)}Zum neuen Preis Ihres eigenen Vertrags kostet Ihr Strom` +
    `${withPlannedPv(s)} rund ${formatEur(own.costPerYearEur)}`
  const spot = s.ways.find((way) => way.id === 'spot')
  const way =
    s.ways.find((w) => w.isRecommended) ??
    (spot && spot.costPerYearEur < own.costPerYearEur ? spot : undefined)
  if (!way) return `${base}${fee}; keiner der geprüften Tarifwege ist günstiger.`
  const whose = s.variant === 'bestandsspeicher' ? 'Ihrem Speicher' : 'einem Speicher'
  const what =
    way.id === 'fixed-storage'
      ? 'mit einem Speicher dazu'
      : way.id === 'spot-storage'
        ? `mit ${spotName(s)} und ${whose}, der günstig lädt,`
        : `mit dem Wechsel zu ${spotName(s)}`
  return `${base}; ${what} sind es rund ${formatEur(way.costPerYearEur)}${fee}${peak}.`
}

const contractNoteOf = (s: ExecutiveSummary): Pick<ExecutiveSummaryCopy, 'contractNote'> =>
  s.ownContract?.changeEur == null
    ? {}
    : { contractNote: contractPriceNote(
          s.ownContract.changeEur,
          amountBasis(s),
          s.ownContract.withPlannedPv === true,
        ) }

function waysSentence(s: ExecutiveSummary): string {
  const recommended = s.ways.find((way) => way.isRecommended)
  const tierChange = s.storage?.tierChange === true
  const fee = s.hasLeistungspreis
    ? tierChange
      ? ' — ohne Netzentgelt aus Leistung und Stufe'
      : ' — ohne Spitzengebühr'
    : ''
  const peak = s.storage?.upperBound
    ? `; ${tierChange ? 'dessen' : 'deren'} Einsparung (bis zu ${formatEur(s.storage.peakEur)}) kommt hinzu`
    : ''
  const own = ownContractSentence(s, fee, peak)
  if (own) return own
  // Ohne Börsenseite gibt es nur „Ihr Tarif heute" — und den Grund, warum kein Vergleich daneben steht.
  if (!recommended) {
    const today = s.todayCostPerYearEur ?? 0
    const fee = s.hasLeistungspreis ? ' — ohne Spitzengebühr' : ''
    return `${todayWithoutPvSentence(s)}Mit Ihrem heutigen Tarif${s.plannedPv ? ' und der geplanten PV' : ''} kostet Ihr Strom rund ${formatEur(today)}${fee}. ${NO_DYNAMIC_TARIFF_COMPARISON}`
  }
  const subject =
    recommended.id === 'spot-storage'
      ? `Mit ${spotName(s)} und einem Speicher, der günstig lädt,`
      : recommended.id === 'fixed-storage'
        ? fixedStorageSubject(recommended)
      : `Mit dem Wechsel zu ${recommended.id === 'comparison' ? comparisonTarget(recommended) : spotName(s)}`
  if (s.todayCostPerYearEur === null && recommended.id === 'fixed-storage') {
    return `${subject} liegen Ihre Kosten bei rund ${formatEur(recommended.costPerYearEur)}${fee}${peak}.`
  }
  if (s.todayCostPerYearEur === null) {
    const spot = s.ways.find((way) => way.id === 'spot')!
    return (
      `Mit einem Speicher, der günstig lädt, sinken Ihre Kosten bei ${spotName(s)} von rund ` +
      `${formatEur(spot.costPerYearEur)} auf rund ${formatEur(recommended.costPerYearEur)}${fee}${peak}.`
    )
  }
  // Im Festpreis bringt der Speicher oft nur weniger Spitzen — dann sinkt an diesen Kosten nichts.
  if (Math.round(recommended.costPerYearEur) >= Math.round(s.todayCostPerYearEur)) {
    return (
      `${todayWithoutPvSentence(s)}${subject} liegen Ihre Kosten${withPlannedPv(s)} bei rund ` +
      `${formatEur(recommended.costPerYearEur)} statt ${formatEur(s.todayCostPerYearEur)}${fee}${peak}.`
    )
  }
  return (
    `${todayWithoutPvSentence(s)}${subject} sinken Ihre Kosten${withPlannedPv(s)} von rund ${formatEur(s.todayCostPerYearEur)} ` +
    `auf rund ${formatEur(recommended.costPerYearEur)}${fee}${peak}.`
  )
}

/**
 * Sätze unter dem Speicherblock: Gerät mit Investition und der Betrag nach dem Horizont. Die
 * Rückzahlzeit tragen Box und Band; nur „rechnet sich allein durch Laden nicht" hat dort keinen Marker.
 */
function storageRuns(s: ExecutiveSummary): CopyRun[] | null {
  const st = s.storage
  if (!st) return null
  const kwh = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 }).format(st.usableKwh)
  const subsidy = st.hasSubsidy
    ? `, nach Förderung rund **${formatEur(st.investment.netEur)}**`
    : ''
  const beyond = st.paybackWithoutPeaksBeyondHorizon
    ? ` ${st.fixedSide ? 'Ohne die Stromspitzen' : 'Allein durch günstiges Laden'} rechnet sich der Speicher innerhalb von ${st.horizonYears} Jahren nicht.`
    : ''
  return runs(
    `${st.name}, ${kwh} kWh nutzbar, Investition rund **${formatEur(st.investment.investmentEur)}** ${priceBasisLabel(s.priceBasis)}${subsidy}. ` +
      `Nach ${st.horizonYears} Jahren bleiben unterm Strich ${st.upperBound ? 'bis zu' : 'rund'} ` +
      `**${formatEur(st.netSavingOverHorizonEur)}**.${beyond}`,
  )
}

/** Zusatz an der Basiszeile, wenn die geplante PV eine eigene Box hat. */
const PV_ESTIMATED_NOTE = '; PV-Erzeugung geschätzt'

/** Unterzeile mit Investition und Rückzahlzeit, zweizeilig (`\n`): einzeilig passte sie nur in 5 pt. */
const paybackSub = (investmentEur: number, years: number, earliest: boolean, afterSubsidy = false): string =>
  `pro Jahr · ${formatEur(investmentEur)} Investition${afterSubsidy ? ' nach Förderung' : ''},\nbezahlt nach ${earliest ? 'frühestens ' : ''}${aboutYearsDative(years)}`

/**
 * Die zwei Boxen mit geplanter PV als Hauptmaßnahme: links die PV, rechts der Speicher — ohne Speicher
 * die Ersparnis-Box `fallback`, wenn sie eine Zahl zeigt, sonst die PV über die volle Breite.
 */
function plannedPvHero(
  s: ExecutiveSummary,
  fallback: ExecutiveSummaryCopy['savingBox'],
): Pick<ExecutiveSummaryCopy, 'savingBox' | 'paybackBox'> | null {
  const pv = s.plannedPvFirst
  if (!pv) return null
  const st = s.storage
  return {
    savingBox: {
      label: 'Geplante PV-Anlage',
      qualifier: 'rund',
      amount: formatEur(pv.valueEur),
      sub:
        pv.investmentEur !== null && pv.amortizationYears !== null
          ? paybackSub(
              shownPvInvestmentOf(pv.investmentEur, pv.subsidyEur).netEur,
              pv.amortizationYears,
              false,
              pv.subsidyEur !== null,
            )
          : 'pro Jahr',
    },
    paybackBox: st
      ? {
          label: 'Speicher',
          prefix: st.upperBound ? 'bis zu' : 'rund',
          value: formatEur(st.savingPerYearEur),
          sub: paybackSub(st.investment.netEur, st.amortizationYears, st.upperBound),
        }
      : fallback.amount !== null
        ? { label: fallback.label, prefix: fallback.qualifier, value: fallback.amount, sub: fallback.sub }
        : null,
  }
}

/** Mit PV-Box und Speicher: der Tarifwechsel als eigene Zeile, nie in einer Summe. */
function switchLineOf(s: ExecutiveSummary): Pick<ExecutiveSummaryCopy, 'switchLine'> {
  const eur = s.stages.find((st) => st.id === 'ohne-anschaffung')?.savingPerYearEur ?? 0
  return s.plannedPvFirst && s.storage && Math.round(eur) > 0
    ? { switchLine: `Dazu der Tarifwechsel: rund ${formatEur(eur)} pro Jahr, ohne Investition.` }
    : {}
}

const donutTitleOf = (s: ExecutiveSummary): string =>
  s.plannedPvFirst ? 'Woher die Ersparnis kommt (ohne PV)' : 'Woher die Ersparnis kommt'

const withPvNote = (s: ExecutiveSummary, line: string): string =>
  s.plannedPvFirst ? `${line}${PV_ESTIMATED_NOTE}` : line

export function executiveSummaryCopy(s: ExecutiveSummary): ExecutiveSummaryCopy {
  if (s.simple) return simpleCopy(s, s.simple)
  const st = s.storage
  const saving = savingBox(s)
  return {
    ...(plannedPvHero(s, saving) ?? { savingBox: saving, paybackBox: paybackBox(s) }),
    ...switchLineOf(s),
    basisLine: withPvNote(
      s,
      s.variant === 'tarif-unbekannt'
        ? `${withVat(s, basisText(s))} · ${UNKNOWN_TARIFF_NOTE}`
        : withVat(s, basisText(s)),
    ),
    ...contractNoteOf(s),
    wayLabels: s.ways.map((way) =>
      wayLabel(way, spotName(s), s.plannedPv !== undefined, s.ownContract !== undefined),
    ),
    ...waysTitleOf(s, DEFAULT_WAYS_TITLE),
    loadSentence: loadSentence(s),
    waysSentence: waysSentence(s),
    storageSaving:
      st && s.variant !== 'tarif-unbekannt' && s.variant !== 'nur-speicher'
        ? `Ersparnis durch den Speicher: ${st.upperBound ? 'bis zu' : 'rund'} ${formatEur(st.savingPerYearEur)} pro Jahr${againstBest(s)}.`
        : null,
    storage: storageRuns(s),
    storageVerdict: s.storageVerdict
      ? `Ein neuer Speicher (${s.storageVerdict.name}) würde rund ${formatEur(s.storageVerdict.savingPerYearEur)} pro Jahr sparen. ${s.storageVerdict.judgement}`
      : null,
    donutTitle: donutTitleOf(s),
  }
}

/** Bezug der Beträge der einfacheren Fassung: „pro Jahr" oder „über N gemessene Tage". */
function amountBasis(s: ExecutiveSummary): string {
  return s.header.basis === 'measured' ? `über ${s.header.measuredDays} gemessene Tage` : 'pro Jahr'
}

const isUnknownTariff = (s: ExecutiveSummary) =>
  s.variant === 'tarif-unbekannt-messzeitraum' || s.variant === 'tarif-unbekannt-ohne-speicher'

function simpleSavingBox(
  s: ExecutiveSummary,
  simple: NonNullable<ExecutiveSummary['simple']>,
): ExecutiveSummaryCopy['savingBox'] {
  const st = s.storage
  if (st) {
    const against = st.bestWithoutStorage
      ? `, gegenüber ${s.ownContract && st.bestWithoutStorage.side === 'comparison' ? OWN_CONTRACT_NEW_PRICE_DATIVE : st.bestWithoutStorage.name} ohne Speicher`
      : isUnknownTariff(s)
        ? `, gegenüber ${spotName(s)} ohne Speicher`
        : ''
    return {
      label: 'Ersparnis durch den Speicher',
      qualifier: st.upperBound ? 'bis zu' : 'rund',
      amount: formatEur(st.savingPerYearEur),
      sub: `${simple.storagePerYear ?? 'pro Jahr'}${against}`,
    }
  }
  const sentence = (sub: string) => ({ label: 'Ersparnis', qualifier: null, amount: null, sub })
  if (s.variant === 'tarif-unbekannt-ohne-speicher') return sentence(UNKNOWN_TARIFF_NOTE)
  if (s.variant === 'nur-kosten' || s.ways.length === 0) {
    return sentence('Mit den vorliegenden Daten weisen wir keine Ersparnis aus.')
  }
  const saving = simple.switchSavingEur
  const recommended = s.ways.find((way) => way.isRecommended)
  if (saving === null || Math.round(saving) <= 0 || !recommended) {
    return sentence('Mit den heutigen Daten ergibt sich für Sie keine Ersparnis.')
  }
  return {
    label: s.header.basis === 'measured' ? `Ersparnis ${amountBasis(s)}` : 'Ersparnis pro Jahr',
    qualifier: 'rund',
    amount: formatEur(saving),
    sub:
      recommended.id === 'spot-storage'
        ? `mit ${spotName(s)} und Ihrem Speicher, der günstig lädt`
        : `durch den Wechsel zu ${tariffTarget(s)}, ohne Anschaffung`,
  }
}

/** Bei Brutto-Anzeige die USt-Kennzeichnung an der Basiszeile (vor einem Schlusspunkt); netto unverändert. */
function withVat(s: ExecutiveSummary, text: string): string {
  if (s.priceBasis !== 'gross') return text
  const label = priceBasisLabel(s.priceBasis)
  return text.endsWith('.') ? `${text.slice(0, -1)}, ${label}.` : `${text}, ${label}`
}

function simpleBasisLine(s: ExecutiveSummary, simple: NonNullable<ExecutiveSummary['simple']>): string {
  const storage = s.storage ? `; Speicher-Ersparnis ${simple.storagePerYear ?? 'pro Jahr'}` : ''
  const base =
    s.header.basis === 'measured'
      ? `${withVat(s, `Beträge ${amountBasis(s)}${measuredMonthsText(s)}, nicht hochgerechnet`)}${storage}`
      : withVat(s, basisText(s))
  return s.variant === 'tarif-unbekannt-messzeitraum' ? `${base} · ${UNKNOWN_TARIFF_NOTE}` : base
}

/**
 * Wege-Satz der einfacheren Fassung. Der Bezug der Balken steht in der Überschrift darüber (wie auf
 * der vollen Seite); eigens genannt wird nur die Spitzenersparnis, wenn sie ein Jahreswert neben
 * Zeitraum-Balken ist.
 */
function simpleWaysSentence(s: ExecutiveSummary): string {
  const fee = s.hasLeistungspreis ? ' — ohne Spitzengebühr' : ''
  const costs = s.header.basis === 'measured' ? 'diese Kosten' : 'Ihre Kosten'
  const peak = s.storage?.upperBound
    ? `; deren Einsparung (bis zu ${formatEur(s.storage.peakEur)}${s.header.basis === 'measured' ? ' pro Jahr' : ''}) kommt hinzu`
    : ''
  const own = ownContractSentence(s, fee, peak)
  if (own) return own
  const byId = (id: ExecutiveSummaryWay['id']) => s.ways.find((way) => way.id === id)
  const today = byId('today')
  const spot = byId('spot')
  const withStorage = byId('fixed-storage') ?? byId('spot-storage')
  const recommended = s.ways.find((way) => way.isRecommended)
  if (!today) {
    if (!spot) return ''
    if (recommended?.id === 'fixed-storage') {
      return (
        `${fixedStorageSubject(recommended)} liegen ${costs} bei rund ` +
        `${formatEur(recommended.costPerYearEur)}${fee}${peak}.`
      )
    }
    if (recommended && withStorage && s.storage) {
      return (
        `Mit einem Speicher, der günstig lädt, sinken ${costs} bei ${spotName(s)} von rund ` +
        `${formatEur(spot.costPerYearEur)} auf rund ${formatEur(withStorage.costPerYearEur)}${fee}${peak}.`
      )
    }
    const storagePart = withStorage
      ? `, mit einem Speicher, der günstig lädt, rund ${formatEur(withStorage.costPerYearEur)}`
      : ''
    return `Bei ${spotName(s)} kostet Ihr Strom rund ${formatEur(spot.costPerYearEur)}${storagePart}${fee}.`
  }
  const todayText = `${todayWithoutPvSentence(s)}Mit Ihrem heutigen Tarif${s.plannedPv ? ' und der geplanten PV' : ''} kostet Ihr Strom rund ${formatEur(today.costPerYearEur)}${fee}`
  if (!spot) return `${todayText}. ${NO_DYNAMIC_TARIFF_COMPARISON}`
  if (!recommended) return `${todayText}; keiner der geprüften Tarifwege ist günstiger.`
  const subject =
    recommended.id === 'spot-storage'
      ? s.variant === 'bestandsspeicher'
        ? `Mit ${spotName(s)} und Ihrem Speicher, der günstig lädt,`
        : `Mit ${spotName(s)} und einem Speicher, der günstig lädt,`
      : recommended.id === 'fixed-storage'
        ? fixedStorageSubject(recommended)
        : `Mit dem Wechsel zu ${tariffTarget(s)}`
  if (Math.round(recommended.costPerYearEur) >= Math.round(today.costPerYearEur)) {
    return (
      `${todayWithoutPvSentence(s)}${subject} liegen ${costs}${withPlannedPv(s)} bei rund ` +
      `${formatEur(recommended.costPerYearEur)} statt ${formatEur(today.costPerYearEur)}${fee}${peak}.`
    )
  }
  return (
    `${todayWithoutPvSentence(s)}${subject} sinken ${costs}${withPlannedPv(s)} von rund ${formatEur(today.costPerYearEur)} ` +
    `auf rund ${formatEur(recommended.costPerYearEur)}${fee}${peak}.`
  )
}

function simpleStorageVerdict(
  s: ExecutiveSummary,
  simple: NonNullable<ExecutiveSummary['simple']>,
): string | null {
  if (s.variant === 'bestandsspeicher') return 'Ihr bestehender Speicher ist in allen Zahlen berücksichtigt.'
  if (s.storageVerdict) {
    return (
      `Ein neuer Speicher (${s.storageVerdict.name}) würde rund ${formatEur(s.storageVerdict.savingPerYearEur)} ` +
      `${simple.storagePerYear ?? 'pro Jahr'} sparen. ${s.storageVerdict.judgement}`
    )
  }
  return simple.noStorageNote
}

/**
 * Die Texte der einfacheren Fassung (`simpleSummaryOf`): jede Zahl mit ihrem Bezug, Perioden- und
 * Jahreswerte nie zusammengezählt; was es nicht ehrlich gibt, entfällt.
 */
function simpleCopy(
  s: ExecutiveSummary,
  simple: NonNullable<ExecutiveSummary['simple']>,
): ExecutiveSummaryCopy {
  const spot = spotName(s)
  const saving = simpleSavingBox(s, simple)
  return {
    ...(plannedPvHero(s, saving) ?? { savingBox: saving, paybackBox: paybackBox(s) }),
    basisLine: withPvNote(s, simpleBasisLine(s, simple)),
    ...contractNoteOf(s),
    wayLabels: s.ways.map((way) =>
      way.id === 'spot-storage' && s.variant === 'bestandsspeicher'
        ? `${spot} mit Ihrem Speicher, der günstig lädt`
        : wayLabel(way, spot, s.plannedPv !== undefined, s.ownContract !== undefined),
    ),
    ...waysTitleOf(s, s.header.basis === 'measured' ? `Ihre Stromkosten ${amountBasis(s)}` : DEFAULT_WAYS_TITLE),
    loadSentence: loadSentence(s),
    waysSentence: simpleWaysSentence(s),
    storageSaving: null,
    storage: storageRuns(s),
    storageVerdict: simpleStorageVerdict(s, simple),
    donutTitle: donutTitleOf(s),
  }
}
