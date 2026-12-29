import { contractChangeWithoutPvOf, OWN_CONTRACT_NEW_PRICE_DATIVE } from '@/lib/own-contract'
import { againstBestText, isPlainDynamic, tariffSideName } from '@/lib/storage-economics'
import { NETZBETREIBER_LABELS, displayedPriceLabel, effectiveBillingModel } from 'shared'

import { formatEur, formatPercent, formatYears } from '@/lib/format'
import { ratesAsOfDateText } from '@/lib/rates-as-of-copy'
import {
  ANNUALIZED_LABEL,
  catalogStorageEntry,
  catalogStorageNote,
  controlledWayLabel,
  dynamicTariffOf,
  hasEnteredSubsidy,
  investmentAfterSubsidy,
  isAnnualized,
  storagePaysOff,
  levyNamesOf,
  ownTariffOnlyComparisonOf,
} from '@/lib/report-copy'
import { formatIsoDate, operatorLabelOf } from './basis'
import { distinctInvoicePeriods, formatInvoiceRanges, mergeInvoiceRanges } from './invoice-periods'
import { catalogVerdictIsNo, comparisonSelection, hasComparisonChapter } from './comparison'
import { BASIS_SECTION, PLANNED_PV_SECTION, PV_VALUE_SECTION } from './content'
import {
  plannedPvFirstOf,
  plannedPvYearOf,
  selfConsumptionSite,
  shownPvInvestmentOf,
  shownValueEur,
} from './planned-pv'
import { hasPvValueChapter } from './pv-value'
import { block, ref, t, REF_PLACE } from './report-text'
import type { ReportPoint, ReportStatement } from './statement'
import { storageSummarySource } from './storage-summary'
import {
  measureWaysOf,
  recommendationVerdictOf,
  recommendedEntryOf,
  summaryWaysOf,
  unknownTariffWaysOf,
  type SummaryWay,
  type SummaryWays,
} from './summary'
import type { PdfReportInput } from './types'
import { headlineStorageOf } from './headline-storage'
import { tierChangesWithStorage } from './tier-change'

/**
 * Das Kapitel „Unser Vorschlag", zwischen „Methodik & Vorbehalte" und „Annahmen und
 * Datengrundlage" — nach dem Vorbild von Seite 11 des Urbanz-Zielbildes.
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ HIER WIRD NICHTS GERECHNET UND NICHTS NEU ENTSCHIEDEN
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Jeder Betrag dieses Kapitels ist ein VERWEIS auf eine Zahl, die weiter vorne bereits ausgewiesen
 * ist: die Wege kommen aus `summaryWaysOf` (derselben Ableitung, aus der die Spanne der
 * Zusammenfassung und die Balken des Wege-Kapitels entstehen), die Speicher-Antwort aus
 * `comparisonSelection` (derselben Auswahl, aus der die Gerätewahl ihr „Nein" bildet). Eine
 * zweite Ableitung hier liefe beim nächsten Umbau von ihr weg und ergäbe ein Dokument, dessen
 * Schlussseite etwas anderes empfiehlt als seine Kapitel (#295).
 *
 * ── ⚠ ES ENTSTEHT KEINE NEUE, KONKURRIERENDE SUMME (D8) ───────────────────────────────────────
 * Die Punkte nennen je EINEN Weg mit je EINEM Betrag und seiner Bezugsgrösse; sie werden nicht
 * addiert und nicht zu einer eigenen Spanne zusammengefasst. Die Ein-Spanne-Regel bleibt damit
 * unberührt: die eine Kern-Ersparnis-Aussage steht weiterhin in der Zusammenfassung.
 *
 * ── ⚠ JEDER PUNKT STEHT FÜR SICH, UND KEINER HAT EINEN PLATZHALTER ────────────────────────────
 * Trifft ein Punkt nicht zu, entfällt er ersatzlos — kein „kein günstigerer Tarif bekannt", keine
 * 0, kein Strich. Die Nummern stehen deshalb NICHT in dieser Datei, sondern entstehen beim
 * Rendern aus der Reihenfolge der übriggebliebenen Punkte (`statementPoints`, `statement.ts`);
 * eine hier vergebene Nummer risse beim nächsten entfallenden Punkt eine Lücke in die Zählung.
 *
 * ── ⚠ DER ZWEITE ABSCHNITT IST EIN VERWEIS, KEINE ZWEITE DATENQUELLEN-TABELLE ──────────────────
 * Er nennt keine Herkunftsangaben mehr selbst, sondern zeigt auf das Kapitel, das sie ausführlich
 * trägt (`basis.ts`, „Annahmen und Datengrundlage") — Abrechnungszeitraum, Preisblatt-Stand,
 * Abgabensätze, aWATTar-Stundenpreise und die PV-Rekonstruktion stehen dort bereits, eine zweite
 * Aufzählung hier liefe beim nächsten Ausbau von ihr weg. Er steht trotzdem nur, wenn ÜBERHAUPT
 * etwas Nachverfolgbares vorliegt (`provenanceSentences`) — sonst zeigte er auf ein Kapitel, das
 * für diesen Report nichts zu belegen hat.
 *
 * ── ⚠ DIESE DATEI DARF `@react-pdf/renderer` NICHT ANFASSEN — dieselbe Regel wie überall sonst in
 * diesem Verzeichnis. Gerendert wird in `document.tsx`.
 */

export type AdviceChapter = {
  /** „Was wir vorschlagen" — `null`, wenn kein einziger Punkt zutrifft. */
  proposal: ReportStatement | null
  /** Die Kurzfassung der Datengrundlage — `null`, wenn nichts davon belegt ist. */
  provenance: ReportStatement | null
}

/**
 * Gibt es dieses Kapitel in diesem Dokument?
 *
 * ⚠ ES IST BEDINGT, UND DIE BEDINGUNG IST „ES GIBT ETWAS ZU SAGEN". Ohne zutreffenden Punkt und
 * ohne belegte Herkunftsangabe bliebe eine Seite mit Überschrift, Vorspann und nichts darunter —
 * samt Agenda-Eintrag, der genau dorthin verweist (D14). Gemessen wird am ERGEBNIS und nicht an
 * seinen Vorbedingungen: eine zweite Fassung der neun Bedingungen darin liefe von ihr weg.
 */
export function hasAdviceChapter(input: PdfReportInput): boolean {
  const chapter = buildAdviceChapter(input)
  return chapter.proposal !== null || chapter.provenance !== null
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Abschnitt 1 — „Was wir vorschlagen"
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Der bessere der beiden EINFACHEN Wege — Vergleichstarif (Weg 2) oder aWATTar ohne Steuerung
 * (Weg 3). `null` heisst: keiner der beiden spart etwas, und dann entfällt der Punkt.
 *
 * ⚠ „Einfach" heisst hier „ohne Umstellung an Speicher oder Verbrauch", und das ist genau die
 * Trennlinie, die das Wege-Kapitel zwischen Weg 3 und Weg 4 zieht. Die Ladesteuerung ist deshalb
 * ausgeschlossen, auch wenn sie mehr brächte — sie ist der eigene Punkt darunter.
 */
function simpleWay(ways: SummaryWays): SummaryWay | null {
  const candidates = measureWaysOf(ways).filter((way) => way.id !== 'controlled' && way.id !== 'fixed_storage' && way.eur > 0)
  if (candidates.length === 0) return null
  return candidates.reduce((best, way) => (way.eur > best.eur ? way : best))
}

/** Beim eigenen Vertrag sind die Beträge gegenüber dessen neuem Preis gemeint, nicht gegenüber heute. */
const ownContractBasis = (ways: SummaryWays): string =>
  ways.ownContractEur === undefined ? '' : ` als mit ${OWN_CONTRACT_NEW_PRICE_DATIVE}`

/** Der neue Vertragspreis als Information — kein Rat, zu tun ist nichts. */
function contractPoint(analysis: PdfReportInput['analysis'], ways: SummaryWays, days: string): ReportPoint | null {
  if (ways.ownContractEur === undefined) return null
  const withoutPv = contractChangeWithoutPvOf(analysis)
  const change = Math.round(withoutPv ?? ways.costTodayEur - ways.ownContractEur)
  const amount = `rund ${formatEur(Math.abs(change))}`
  const direction = change >= 0 ? 'weniger' : 'mehr'
  return {
    title: 'Ihr neuer Vertragspreis',
    text:
      `${ways.ownContractName}: Zum neuen Preis zahlen Sie ` +
      (withoutPv !== null
        ? `${amount} pro Jahr ${direction} als heute. `
        : `${amount} ${direction} als heute, gerechnet ` +
          `${analysis.costsIncludePlannedPv ? 'mit der geplanten PV ' : ''}über die ${days} gemessenen Tage. `) +
      'Das kommt ohne Ihr Zutun.',
  }
}

function simplePoint(ways: SummaryWays, way: SummaryWay, days: string, tariffName: string): ReportPoint {
  /* ⚠ Der Weg wird BENANNT und nicht bloss beziffert: stehen beide zur Wahl, sagt der Punkt, von
     welchem der genannte Betrag stammt — sonst suchte der Leser ihn beim falschen Balken. */
  const what =
    way.id === 'comparison_tariff'
      ? ways.comparisonSupplier
        ? `Wechseln Sie zu dem Tarif, den Sie selbst gefunden haben (${ways.comparisonSupplier})`
        : 'Wechseln Sie zu dem Vergleichstarif, den Sie uns genannt haben'
      : `Wechseln Sie zu ${tariffName}, ohne sonst etwas zu ändern`

  return {
    title: 'Wollen Sie es einfach halten',
    text:
      `${what} — ${formatEur(way.eur)} weniger über die ${days} gemessenen Tage${ownContractBasis(ways)}, ohne Umstellung ` +
      'an Speicher oder Verbrauch.',
  }
}

/**
 * Der Punkt zur Ladesteuerung.
 *
 * ── ⚠ WEICH FORMULIERT, UND DAS IST KEINE STILFRAGE ───────────────────────────────────────────
 * Das Zielbild sagt an dieser Stelle „Wir bieten diese Steuerung als eigenes Service an und
 * richten sie für Ihre Batterie ein" — eine Zusage über ein Produkt, das es so noch nicht gibt.
 * Ein Report, der sie druckt, verspricht eine Leistung, die niemand bestätigt hat. Der Punkt lädt
 * deshalb zum Gespräch ein, statt eine Einrichtung anzukündigen.
 *
 * ⚠ Kein „bis zu": der Betrag ist die Zahl des Fahrplans selbst, nicht eine Obergrenze. Beim
 * Katalog-Gerät stehen Investition und Urteil daneben (#378, `catalogStorageNote`); der
 * Bestandsspeicher ist bezahlt.
 */
function maximumPoint(
  way: SummaryWay,
  days: string,
  input: PdfReportInput,
  basis: string,
): ReportPoint {
  const controlledLabel = controlledWayLabel(dynamicTariffOf(input.analysis).name)
  const storage = catalogStorageNote(input.analysis)
  /* Rechnet sich das Katalog-Gerät nicht, ist der Punkt eine Feststellung und kein Rat. */
  const entry = catalogStorageEntry(input.analysis)
  const neutral = entry !== undefined && !storagePaysOff(entry)
  /* Mit Kappung nennt der Punkt die Beträge des Speicher-Blocks der Zusammenfassung, gleich gerundet. */
  const summary = neutral ? null : storageSummarySource(input.analysis)
  if (summary) {
    const { entry: recommended } = summary
    const headline = headlineStorageOf(input.analysis, recommended, input)
    return {
      title: 'Wollen Sie das Maximum',
      text:
        `${controlledLabel} — ${formatEur(way.eur)} weniger über dieselben ${days} Tage${basis}. ` +
        `${tierChangesWithStorage(input.analysis.current, recommended) ? 'Dazu kommen Kappung und Stufenwechsel' : 'Dazu kommt die Kappung Ihrer Lastspitzen'} mit dem Speicher (${recommended.battery.name}, ` +
        `Investition ${formatEur(recommended.totalInvestment)}): ` +
        `${formatEur(headline.spitzenEur)} pro Jahr, unabhängig vom Stromvertrag ` +
        'und als Obergrenze gerechnet. Zusammen mit der Ladesteuerung ergibt das ' +
        `${formatEur(headline.savingPerYearEur)} pro Jahr und eine Amortisation von ` +
        `${formatYears(headline.amortizationYears)}n — eine Vorausberechnung, keine Zusage. ` +
        'Sprechen Sie uns an, wenn Sie dabei Unterstützung möchten.',
    }
  }
  return {
    title: neutral ? 'Mit Speicher und Ladesteuerung' : 'Wollen Sie das Maximum',
    text:
      `${controlledLabel} — ${formatEur(way.eur)} weniger über dieselben ${days} Tage${basis}.` +
      (storage ? ` ${storage}` : '') +
      (neutral ? '' : ' Sprechen Sie uns an, wenn Sie dabei Unterstützung möchten.'),
  }
}

/**
 * Der Punkt zum zusätzlichen Speicher — und er hängt an der Bedingung, unter der das Kapitel
 * „Speichergrösse und Gerätewahl" die Frage überhaupt stellt.
 *
 * ⚠ DIE ANTWORT WIRD NICHT NEU ABGELEITET. `comparisonSelection` ist die eine Stelle, an der die
 * Schwelle `netSavingOverHorizon > 0` steht; `variant === 'addon'` ist dort bereits der
 * Bestandsfall (`candidatesOf` verzweigt allein an `existingBatteryAnalysis`). Im Katalog-Fall
 * steht hier nur das „Derzeit nicht" des Gerätekapitels, als Verweis ohne Beträge; ein
 * wirtschaftliches Gerät nennt der Maximum-Punkt bzw. ohne Tarifvergleich `ownTariffPoints`.
 *
 * ⚠ `hasComparisonChapter` gehört dazu: ohne das Kapitel steht die Antwort nirgends, und ein
 * Verweis darauf zeigte ins Leere.
 */
function storagePoint(input: PdfReportInput): ReportPoint | null {
  const analysis = input.analysis
  const { variant, shown, horizonYears } = comparisonSelection(analysis)
  if (!hasComparisonChapter(analysis)) return null
  /* Katalog: nur der Verweis bei „Derzeit nicht". Bei unbekanntem Tarif steht er bereits in
     `unknownTariffPoints`, an erster Stelle. */
  if (variant === 'catalog') {
    return unknownTariffWaysOf(analysis) ? null : catalogNoPoint(input)
  }

  const best = shown[0]
  if (!best) {
    return {
      title: 'Zusätzlicher Speicher',
      text: t`Nicht nötig — das ist bereits geklärt: ${ref(
        block('addon_none'),
        `die Antwort samt Begründung steht ${REF_PLACE}`,
        'kein geprüftes Zusatzgerät rechnet sich über den Betrachtungszeitraum',
      )}.`,
    }
  }

  return {
    title: 'Zusätzlicher Speicher',
    /* ⚠ Gerät und Betrag werden ZITIERT, nicht neu gerechnet: beide stehen als Zeile in der
       Kandidatentabelle des Kapitels, auf das der Halbsatz daneben zeigt. */
    text: t`Ja — ${best.battery.name} bringt über ${String(horizonYears)} Jahre ${formatEur(
      best.netSavingOverHorizon,
    )} ${displayedPriceLabel(input.analysis)}${hasEnteredSubsidy(best) ? ' nach der von Ihnen eingetragenen Förderung' : ''}${isAnnualized(best) ? `, aus der ${ANNUALIZED_LABEL}en Ersparnis` : ''}${ref(block('addon_table'), `; die Geräte im Vergleich stehen ${REF_PLACE}`, '')}.`,
  }
}

function recommendedPath(input: PdfReportInput) {
  const entry = recommendedEntryOf(input.analysis)
  return entry ? headlineStorageOf(input.analysis, entry, input).path : null
}

/**
 * Der empfohlene Speicher als eigener Punkt: Gerät, Tarif, Ersparnis und Rückzahlzeit gegen den
 * günstigsten Weg ohne Speicher. `null`, wo ihn der Maximum-Punkt schon mit diesen Angaben nennt, ohne
 * Pfadwahl im Ergebnis und beim Bestandsspeicher; rechnet er sich nicht, sagt der Punkt das.
 */
function recommendedPathPoint(input: PdfReportInput, namedByMaximum: boolean): ReportPoint | null {
  const { analysis } = input
  const entry = analysis.existingBatteryAnalysis ? undefined : recommendedEntryOf(analysis)
  if (!entry || catalogVerdictIsNo(analysis)) return null
  const headline = headlineStorageOf(analysis, entry, input)
  const path = headline.path
  if (!path) return null
  const against =
    againstBestText(analysis, path) ||
    `gegenüber ${tariffSideName(analysis, path.best.side)} ohne Speicher`
  if (headline.netSavingOverHorizonEur <= 0) {
    return {
      title: 'Speicher',
      text:
        `Derzeit nicht wirtschaftlich — ${entry.battery.name} brächte ${formatEur(headline.savingPerYearEur)} pro Jahr ` +
        `${against} und bezahlt sich im Betrachtungszeitraum von ${analysis.assumptions.horizonYears} Jahren nicht.`,
    }
  }
  if (namedByMaximum) return null
  const where = path.kind === 'fixed' ? 'im Festpreis' : 'am Börsenpreis mit Ladesteuerung'
  const peak =
    Math.round(headline.spitzenEur) > 0
      ? ` ${tierChangesWithStorage(analysis.current, entry) ? 'Kappung und Stufenwechsel tragen' : 'Die Kappung Ihrer Lastspitzen trägt'} dazu ${formatEur(headline.spitzenEur)} bei; das ist eine Obergrenze.`
      : ''
  return {
    title: 'Speicher',
    text: t`${entry.battery.name}, ${where} (${tariffSideName(analysis, path.side)}): ${formatEur(
      headline.savingPerYearEur,
    )} pro Jahr ${against}, Amortisation nach ${formatYears(headline.amortizationYears)}n bei ${formatEur(
      investmentAfterSubsidy(entry),
    )} Investition${hasEnteredSubsidy(entry) ? ' nach Förderung' : ''}.${peak}${ref(block('recommendation'), ` Die Einzelheiten stehen ${REF_PLACE}.`, '')}`,
  }
}

/** Der Verweis statt einer Kaufaussage — genau dann, wenn das Gerätekapitel „Derzeit nicht" sagt. */
function catalogNoPoint(input: PdfReportInput): ReportPoint | null {
  if (!catalogVerdictIsNo(input.analysis)) return null
  return {
    title: 'Speicher',
    text: t`Derzeit nicht wirtschaftlich — ${ref(
      block('catalog_alternatives'),
      `die Antwort samt Begründung steht ${REF_PLACE}`,
      'kein geprüftes Gerät rechnet sich über den Betrachtungszeitraum',
    )}.`,
  }
}

/**
 * Der Punkt zur Datenlücke.
 *
 * ── ⚠ DIE LÜCKE WIRD AM BEREITS GEFALLENEN URTEIL ABGELESEN ───────────────────────────────────
 * `hasPvValueChapter` ist wahr für GENAU die Lage, die dieser Punkt beschreibt: eine bestehende
 * Anlage in einem reinen Bezugslastgang (`pv_already_in_grid_profile`), deren Beitrag deshalb
 * rekonstruiert statt gemessen wurde. Ein eigenes `hasPv && source === 'import_only'` hier wäre
 * die dritte Fassung derselben Regel (`run-from-draft.ts` benennt die ersten beiden) und liefe
 * beim nächsten Umbau von ihr weg. Bei gemessener Einspeisung und bei einer geplanten Anlage gibt
 * es die Lücke nicht — dann entfällt der Punkt.
 *
 * ⚠ DAS KAPITEL WIRD ÜBER `REPORT_SECTIONS` BENANNT und nicht ausgeschrieben — dasselbe Muster
 * wie `RESULTS_FOOTNOTE` (`content.ts`). Ein Querverweis über `ref(...)` ginge hier nicht: die
 * Rekonstruktions-Aussage des PV-Kapitels steht nicht im Katalog, und der einzige Baustein, der
 * dort steht, hängt am BEFUND und nicht am Kapitel (`pv_value_finding`, `registry.ts`).
 */
function accuracyPoint(input: PdfReportInput): ReportPoint | null {
  if (!hasPvValueChapter(input.analysis)) return null

  return {
    title: 'Für eine noch genauere Zahl',
    text:
      'Reichen Sie uns einen Lastgang mit Einspeisedaten nach, sobald Ihr Netzbetreiber ihn ' +
      `bereitstellt. Was Ihre PV-Anlage beiträgt, ist heute rekonstruiert (Kapitel ` +
      `„${PV_VALUE_SECTION.title}"); mit viertelstundengenauen Einspeisedaten liesse sich ` +
      'derselbe Beitrag direkt aus Messwerten rechnen.',
  }
}

/**
 * Die zwei Punkte bei unbekanntem Liefertarif (§3.1a): das Speicher-Urteil, zitiert aus dem
 * Gerätekapitel, und die fehlende Rechnung. Ohne heutigen Tarif gibt es keinen Tarifweg, der
 * gegen ihn „spart" — die Punkte „einfach"/„Maximum" entfallen deshalb.
 */
function unknownTariffPoints(input: PdfReportInput): ReportPoint[] {
  const points: ReportPoint[] = []
  const verdict = recommendationVerdictOf(input.analysis, input)
  const no = catalogNoPoint(input)
  if (no) {
    points.push(no)
  } else if (verdict && !isPlainDynamic(recommendedPath(input))) {
    const point = recommendedPathPoint(input, false)
    if (point) points.push(point)
  } else if (verdict) {
    points.push({
      title: 'Speicher',
      text: t`${verdict}${ref(block('recommendation'), ` Die Einzelheiten stehen ${REF_PLACE}.`, '')}`,
    })
  }
  points.push({
    title: 'Für den Vergleich mit Ihrem heutigen Tarif',
    text:
      'Reichen Sie uns Ihre Stromrechnung nach. Ohne sie kennen wir Ihren heutigen Arbeitspreis ' +
      'und Ihre Grundgebühr nicht; mit ihr rechnen wir jeden Weg dieses Reports gegen das, was ' +
      'Sie heute tatsächlich zahlen.',
  })
  return points
}

/** Der empfohlene Speicher im heutigen Tarif — derselbe Satz und dieselben Zahlen wie das Empfehlungskapitel. */
function recommendedStoragePoint(input: PdfReportInput): { eur: number; point: ReportPoint } | null {
  const { analysis } = input
  const verdict = recommendationVerdictOf(analysis, input)
  const entry = recommendedEntryOf(analysis)
  if (!verdict || !entry) return null
  const headline = headlineStorageOf(analysis, entry, input)
  if (headline.netSavingOverHorizonEur <= 0) return null

  const peak =
    effectiveBillingModel(analysis.assumptions.billingModel) === 'annual_max'
      ? 'Ihrer Jahresspitze'
      : 'Ihrer Monatsspitzen'
  const source =
    headline.spitzenEur > headline.savingPerYearEur / 2
      ? `dem Kappen ${peak}${tierChangesWithStorage(analysis.current, entry) ? ' und dem Wechsel der Netzentgelt-Stufe' : ''}: ` +
        `${formatEur(headline.spitzenEur)} pro Jahr, als Obergrenze gerechnet.`
      : 'niedrigeren Energiekosten.'
  return {
    eur: headline.savingPerYearEur,
    point: {
      title: 'Speicher',
      text: t`${verdict} Der grösste Teil der Ersparnis kommt aus ${source}${ref(block('recommendation'), ` Die Einzelheiten stehen ${REF_PLACE}.`, '')}`,
    },
  }
}

/** Die geplante PV mit den Zahlen ihres Kapitels; ohne Ersparnis kein Punkt. */
function plannedPvPoint(input: PdfReportInput): { eur: number; point: ReportPoint } | null {
  const { analysis } = input
  const pv = analysis.plannedPvValue
  if (!pv) return null
  const year = plannedPvYearOf(analysis)
  const eur = year ? year.valueEur : shownValueEur(pv.measured)
  if (eur <= 0) return null

  const period = year ? 'pro Jahr' : `über die ${pv.coveredDays} gemessenen Tage`
  const contract = year?.atContractPrice ? ', gerechnet zum neuen Vertragspreis' : ''
  const share =
    pv.selfConsumptionShare === null
      ? ''
      : ` ${formatPercent(pv.selfConsumptionShare * 100)} der Erzeugung verbrauchen Sie direkt ${selfConsumptionSite(analysis)}.`
  const shown = year?.investmentEur != null ? shownPvInvestmentOf(year.investmentEur, year.subsidyEur) : null
  const payback =
    shown && year?.amortizationYears != null
      ? shown.subsidyEur === null
        ? ` Bei einer Investition von ${formatEur(shown.investmentEur)} amortisiert sie sich nach ${formatYears(year.amortizationYears)}n.`
        : ` Bei einer Investition von ${formatEur(shown.investmentEur)} und ${formatEur(shown.subsidyEur)} Förderung amortisiert sie sich, nach Förderung gerechnet, nach ${formatYears(year.amortizationYears)}n.`
      : ''
  return {
    eur,
    point: {
      title: 'Geplante PV-Anlage',
      text:
        `Ihre geplante Anlage senkt Ihre Stromkosten um geschätzt ${formatEur(eur)} ${period} ` +
        `(${displayedPriceLabel(analysis)})${contract}, ohne Speicher.${share}${payback} ` +
        `Die Einzelheiten stehen im Kapitel „${PLANNED_PV_SECTION.title}".`,
    },
  }
}

/** Ohne Tarifvergleich: geplante PV und Speicher im heutigen Tarif, der grössere Wert zuerst. */
function ownTariffPoints(input: PdfReportInput): ReportPoint[] {
  return [plannedPvPoint(input), recommendedStoragePoint(input)]
    .filter((entry) => entry !== null)
    .sort((a, b) => b.eur - a.eur)
    .map((entry) => entry.point)
}

export function buildProposal(input: PdfReportInput): ReportStatement | null {
  const ways = summaryWaysOf(input.analysis)
  const points: ReportPoint[] = unknownTariffWaysOf(input.analysis)
    ? unknownTariffPoints(input)
    : []

  if (ways) {
    const days = String(ways.coveredDays)
    const contract = contractPoint(input.analysis, ways, days)
    if (contract) points.push(contract)
    // Die geplante PV als Hauptmaßnahme steht auch neben dem Tarifvergleich, direkt nach dem Vertragspreis.
    const pv = plannedPvFirstOf(input.analysis) ? plannedPvPoint(input) : null
    if (pv) points.push(pv.point)
    const simple = simpleWay(ways)
    if (simple) points.push(simplePoint(ways, simple, days, dynamicTariffOf(input.analysis).name))

    /*
     * ⚠ DER PUNKT STEHT NUR, WENN ER DEN EINFACHEN WEG ÜBERTRIFFT. Ohne Punkt 1 ist die Schwelle
     * die Bezugsgrösse selbst (eine Ersparnis über null). Gleichstand zählt nicht: „X"
     * neben demselben X eine Zeile darüber wäre zweimal dieselbe Zahl unter zwei Vorschlägen.
     */
    const controlled = measureWaysOf(ways).find((way) => way.id === 'controlled')
    const threshold = simple ? simple.eur : 0
    const path = recommendedPath(input)
    // Mit Pfadwahl nur, wo der Punkt Ersparnis und Rückzahlzeit nennt und beide am Börsentarif gemessen sind.
    const maximumFits =
      input.analysis.existingBatteryAnalysis != null ||
      path === null ||
      (isPlainDynamic(path) && storageSummarySource(input.analysis) !== null)
    const maximum =
      controlled &&
      controlled.eur > threshold &&
      maximumFits &&
      !catalogVerdictIsNo(input.analysis)
        ? maximumPoint(controlled, days, input, ownContractBasis(ways))
        : null
    if (maximum) points.push(maximum)
    const recommended = recommendedPathPoint(input, maximum !== null)
    if (recommended) points.push(recommended)
  } else if (points.length === 0) {
    points.push(...ownTariffPoints(input))
  }

  const storage = storagePoint(input)
  if (storage) points.push(storage)

  const accuracy = accuracyPoint(input)
  if (accuracy) points.push(accuracy)

  if (points.length === 0) return null

  return {
    id: 'advice_proposal',
    title: 'Was wir vorschlagen',
    /* ⚠ KEINE KOPFZAHL: jeder Betrag hier gehört zu genau einem Punkt, und eine Zahl darüber
       läse sich als deren Summe — genau die Addition, die das Dokument sonst überall ausschliesst. */
    amount: null,
    rows: [],
    /* Der Fliesstext bleibt leer, wo die Listenform steht — s. `ReportStatement.points`. */
    body: '',
    points,
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Abschnitt 2 — woher die Zahlen stammen
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/** Woher der Arbeitspreis der Energieseite kommt — `null`, wenn es dazu keine belegte Angabe gibt. */
export function energyPriceSentence(input: PdfReportInput): string | null {
  const periods = distinctInvoicePeriods(input.tariffProvenance?.invoicePeriods ?? [])
  if (periods.length > 1) {
    const ranges = formatInvoiceRanges(mergeInvoiceRanges(periods))
    const origin = periods.some((entry) => entry.assumed)
      ? ', teils aus einer Jahresrechnung abgeleitet'
      : ''
    return (
      `Ihr heutiger Energiepreis stammt aus Ihren Kundenrechnungen (${periods.length} Rechnungen, ` +
      `${ranges}${origin}).`
    )
  }

  const period = periods[0]
  if (period) {
    const from = period.from ? (formatIsoDate(period.from) ?? period.from) : null
    const to = period.to ? (formatIsoDate(period.to) ?? period.to) : null
    const span = from && to ? `${from} – ${to}` : (from ?? to)
    /* ⚠ Ein ABGELEITETER Zeitraum ist eine Annahme und darf nicht wie eine abgelesene Angabe
       dastehen — dieselbe Unterscheidung wie in der Datenquellen-Tabelle. */
    const origin = period.assumed ? ', aus der Jahresrechnung abgeleitet' : ''
    return `Ihr heutiger Energiepreis stammt aus Ihrer Kundenrechnung (Abrechnungszeitraum ${span}${origin}).`
  }

  /* Unbekannter Liefertarif: es gibt keinen heutigen Energiepreis, über dessen Herkunft zu reden wäre. */
  if (input.analysis.assumptions.energyPriceCtPerKwh === null) return null

  /* ⚠ `null` ist eine AUSSAGE und keine Leerstelle: der Kunde hat die Werte selbst eingetragen,
     und das ist die bessere Grundlage (Prinzip 1). Der dritte Zustand („nicht nachverfolgt")
     schweigt hier dagegen — er hat nichts zu belegen. */
  if (input.tariffSource === null) {
    return 'Ihr heutiger Energiepreis stammt unverändert aus Ihren eigenen Angaben.'
  }
  return null
}

/** Auf welchem Preisblatt-Stand die Netzseite beruht — `null`, wenn keiner nachverfolgt ist. */
function gridCostSentence(input: PdfReportInput): string | null {
  const source = input.tariffSource

  if (typeof source === 'object' && source !== null) {
    const validFrom = formatIsoDate(source.tariffSetValidFrom) ?? source.tariffSetValidFrom
    return (
      `Die Netzkosten beruhen auf den Sätzen von ${NETZBETREIBER_LABELS[source.netzbetreiber]}, ` +
      `Netzebene ${source.netzebene} — Stand „${source.tariffSetLabel}", gültig ab ${validFrom}.`
    )
  }

  const dates = (input.tariffProvenance?.gridTariffValidFrom ?? [])
    .map((iso) => formatIsoDate(iso))
    .filter((value): value is string => value !== null)
  if (dates.length === 0) return null

  const operator = operatorLabelOf(input) ?? 'Ihres Netzbetreibers'
  /* ⚠ MEHRERE STÄNDE WERDEN ALLE GENANNT: ein langer Lastgang kann einen Tarifwechsel überqueren,
     und nur den ersten zu nennen wäre eine Angabe, die für den halben Zeitraum nicht stimmt. */
  const head =
    dates.length === 1
      ? `der hinterlegten Preisblatt-Zeile ${operator}, gültig ab ${dates[0]}`
      : `zwei hinterlegten Preisblatt-Ständen ${operator}, gültig ab ${dates.join(' bzw. ')}`
  return `Die Netzkosten beruhen auf ${head}.`
}

/**
 * Die Kurzfassung der Datengrundlage, Satz für Satz.
 *
 * ⚠ ZWEI SÄTZE HÄNGEN AM BERECHENBAREN TARIFVERGLEICH, und das ist keine Vorsichtsmassnahme: ohne
 * ihn gibt es weder eine Börsenpreis-Reihe noch einen aufgelösten Abgabenzeitraum im Dokument
 * (fehlt für eine Kombination ein Verordnungssatz, fällt der ganze Vergleich mit benannter Lücke
 * aus — `side: 'levy'`). Beides zu erwähnen, wo es nicht gerechnet wurde, wäre eine Aussage über
 * Zahlen, die dieser Report nicht enthält.
 */
function provenanceSentences(input: PdfReportInput): string[] {
  const analysis = input.analysis
  const computable = analysis.tariffOptimization?.computable === true
  // Ohne Börsenseite sind die Abgaben gerechnet, Börsenpreise gibt es keine.
  const leviesComputed = computable || ownTariffOnlyComparisonOf(analysis) !== undefined
  const sentences: string[] = []

  const energy = energyPriceSentence(input)
  if (energy) sentences.push(energy)

  const grid = gridCostSentence(input)
  if (grid) sentences.push(grid)

  if (leviesComputed) {
    const levyNames = levyNamesOf(analysis.assumptions)
    // Mit gewähltem Tarifstand gelten die Sätze dieses Datums, nicht die des Zeitraums.
    const asOf = ratesAsOfDateText(analysis)
    const when = asOf ? `ab ${asOf} gelten` : 'im ausgewerteten Zeitraum galten'
    sentences.push(
      levyNames
        ? `${levyNames.text} ${levyNames.plural ? 'sind' : 'ist'} mit den Sätzen gerechnet, die ` +
            `${when}.`
        : 'Elektrizitätsabgabe, EAG-Förderbeitrag, EAG-Pauschale und Gebrauchsabgabe sind mit den ' +
            `Verordnungssätzen gerechnet, die für Ihren Netzbetreiber und Ihre Netzebene ${when}.`,
    )
  }
  if (computable) {
    sentences.push(
      'Die aWATTar-Preise sind die echten, historischen Stundenpreise genau dieses Zeitraums — ' +
        'keine Prognose und kein Durchschnittswert.',
    )
  }

  const pvValue = analysis.pvValue
  if (hasPvValueChapter(analysis) && pvValue) {
    const outage = pvValue.months.some((month) => month.outage)
    sentences.push(
      'Der Vergleich „mit und ohne PV-Anlage" ist eine Rekonstruktion und keine zweite Messung: ' +
        'Ihr echter Netzbezug zuzüglich einer aus Wetterdaten (PVGIS) und Ihren Anlagendaten ' +
        'geschätzten Erzeugung.' +
        /* ⚠ Welche Monate das sind, steht im PV-Kapitel — hier stünde die Liste ein zweites Mal
           und könnte beim nächsten Umbau eine andere sein. */
        (outage
          ? ' Für die Monate, in denen Ihr Lastgang keine Erzeugung zeigt, ist dabei bewusst gar ' +
            'keine angesetzt.'
          : ''),
    )
  }

  return sentences
}

export function buildProvenance(input: PdfReportInput): ReportStatement | null {
  if (provenanceSentences(input).length === 0) return null

  return {
    id: 'advice_provenance',
    /*
     * ⚠ DER TITEL WEICHT VOM ZIELBILD AB („Wie diese Zahlen entstanden sind"), UND ZWAR BEWUSST:
     * genau dieser Satz steht als Vorspann des Kapitels davor („Methodik & Vorbehalte",
     * `METHODOLOGY_INTRO`). Zwei aufeinanderfolgende Seiten mit derselben Überschriftszeile lesen
     * sich wie ein Doppeldruck.
     */
    title: 'Woher diese Zahlen stammen',
    amount: null,
    rows: [],
    body: `Abrechnungszeitraum, Preisblatt-Stand, Abgabensätze${ownTariffOnlyComparisonOf(input.analysis) ? '' : ', aWATTar-Stundenpreise'} und — sofern ` +
      `zutreffend — die PV-Rekonstruktion sind ausführlich im Kapitel „${BASIS_SECTION.title}" ` +
      'nachvollziehbar.',
  }
}

export function buildAdviceChapter(input: PdfReportInput): AdviceChapter {
  return {
    proposal: buildProposal(input),
    provenance: buildProvenance(input),
  }
}
