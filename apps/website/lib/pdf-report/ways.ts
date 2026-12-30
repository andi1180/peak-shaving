import {
  comparisonStorageWayLabel,
  contractChangeWithoutPvOf,
  isOwnContract,
  OWN_CONTRACT_NEW_PRICE_DATIVE,
} from '@/lib/own-contract'
import { fixedStorageNote } from '@/lib/storage-economics'
import { displayedPriceLabel, peakShavingSavingPerYearOf } from 'shared'
import type { MonthlyTariffComparison } from 'shared'

import { formatEur, formatHours } from '@/lib/format'
import { ratesAsOfDateText, ratesAsOfPhrase } from '@/lib/rates-as-of-copy'
import {
  controlledWayLabel,
  dynamicTariffOf,
  hasDemandChargeComponent,
  monthlyBatteryRef,
  storageJudgementText,
  uncontrolledWayLabel,
  currentTariffLabel,
  withoutPeakFeeSuffix,
} from '@/lib/report-copy'
import { WAYS_INTRO_PLANNED_PV } from './content'
import { netOverHorizonRow, subsidyRows, totalInvestmentRow } from './investment-rows'
import type { ReportFigure, ReportRow, ReportStatement } from './statement'
import {
  primaryEntryOf,
  recommendationVerdictOf,
  recommendedEntryOf,
  fixedStorageWayOf,
  summaryWaysOf,
  type FixedStorageWay,
  unknownTariffWaysOf,
  type SummaryWay,
  type SummaryWays,
  type UnknownTariffWays,
} from './summary'
import type { AnnualScenarioPvInput } from './annual-scenario'
import { headlineStorageOf } from './headline-storage'
import type { ReportCosts } from './report-costs'
import {
  seasonalSwitchNoticeOf,
  seasonalSwitchWayOf,
  switchPlanNamesOf,
  switchPlanStageOf,
} from './seasonal-switch'
import type { PdfReportAnalysis } from './types'

/**
 * D7 — das Kapitel „… Wege zu weniger Stromkosten", zwischen „Ihr Lastgang" und „Empfehlung und
 * Wirtschaftlichkeit".
 *
 * ── ⚠ FÜNF MÖGLICHE WEGE, UND JEDER STEHT NUR DA, WENN ER FÜR DIESEN KUNDEN ZUTRIFFT ──────────
 * (D7-Revision, Andreas, 21.09.2026 — sie ersetzt den MVP-Scope „zwei Wege" vom 16.09.2026.)
 *   1. Ihr Tarif heute — die BEZUGSGRÖSSE. Immer da, wenn es das Kapitel gibt.
 *   2. Der selbst gefundene Vergleichstarif — nur, wenn der Kunde in der Tarif-Station einen
 *      angegeben hat UND er netto hinterlegt ist (`comparisonTariffEur`).
 *   3. aWATTar ohne Ladesteuerung — immer.
 *   4. aWATTar mit Ladesteuerung — immer; VORAUSSCHAUEND, sobald die Engine das rechnen konnte,
 *      sonst die einfache Tagesmittel-Regel. Welche der beiden, sagt der Absatz selbst.
 *   5. Lastspitzenkappung — nur, wenn der Speicher den abgerechneten Leistungswert wirklich senkt
 *      (`leistungspreisSavingPerYear > 0`; darin stecken alle `peakShavingBlockers`, u. a.
 *      `controlType: 'static'` und „Tarif ohne Leistungspreis").
 *
 * ── ⚠ WEG 5 IST KEIN BALKEN, UND DAS IST KEINE DARSTELLUNGSFRAGE ──────────────────────────────
 * Die Balken sind KOSTEN über den gemessenen Zeitraum; Weg 5 ist eine ERSPARNIS pro Jahr aus dem
 * Leistungspreis, den der Monatsvergleich ausdrücklich nicht führt (`monthly-tariff-comparison.ts`).
 * Als fünfter Balken stünde er in einer anderen Einheit und über einem anderen Zeitraum in
 * derselben Achse. Er ist deshalb ein Absatz mit eigener Bezugsangabe — und er bleibt aus
 * demselben Grund ausserhalb der Kern-Spanne der Zusammenfassung (D8; s. `summaryWaysOf`).
 *
 * ── ⚠ DIESE DATEI DARF `@react-pdf/renderer` NICHT ANFASSEN — dieselbe Regel wie überall sonst in
 * diesem Verzeichnis (s. `summary.ts`). Gerendert wird in `document.tsx`.
 *
 * ── ⚠ KEINE ZAHL WIRD HIER NEU GERECHNET ───────────────────────────────────────────────────────
 * Jeder Balken und jeder Betrag kommt aus `summaryWaysOf(...)` — derselben Ableitung, aus der auch
 * die Spanne der Zusammenfassung entsteht. Ein zweiter Rechenweg für eine dieser Zahlen liefe
 * irgendwann von ihr weg (#295). Weg 5 kommt aus `primaryEntryOf(...).leistungspreisSavingPerYear`,
 * der bereits validierten §3.7-Zuschreibung — auch das ist keine neue Rechnung.
 */

/** Ein Balken: ein Weg und seine Kosten über den gemessenen Zeitraum. */
export type WaysBar = {
  /** Stabiler Schlüssel für die Zeichnung (React-`key`, Farbwahl). */
  key: 'today' | 'comparison' | 'uncontrolled' | 'seasonal' | 'controlled' | 'fixed_storage'
  label: string
  eur: number
  /** Unterstellt dieser Balken eine Steuerung, die so noch nicht läuft? (Schraffur, D15 Block 2.) */
  model: boolean
}

/**
 * Was an EINEM Weg anders gerechnet ist — die Kurzfassung für das Schlusskapitel
 * („Berechnungsmethodik je Kennzahl", `basis.ts`).
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ SIE STEHT HIER UND NICHT IM SCHLUSSKAPITEL, UND DAS IST DER GANZE PUNKT
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Die Methodik-Liste führte bis hierher fest verdrahtete Absätze zu drei Wegen — der
 * Vergleichstarif und die Spitzenkappung kamen darin gar nicht vor, obwohl das Kapitel sie zeigt,
 * und die vorausschauende Fassung von Weg 4 war nirgends erwähnt. Ein Weg mehr im Kapitel hiess:
 * daran denken, an einer ganz anderen Stelle einen Absatz nachzutragen. Genau diese Fehlerklasse
 * schliesst sich, indem die Erklärung dort entsteht, wo der Weg selbst entsteht: `addWay` legt
 * Absatz UND Erklärung gemeinsam an, und das Schlusskapitel liest nur noch die Liste.
 *
 * ⚠ `id` und `title` werden NICHT eigens gesetzt — sie kommen aus dem Absatz des Wegs. Zwei
 * getrennt gepflegte Titel ergäben ein Dokument, in dem die Methodik einen Weg anders benennt als
 * das Kapitel, in dem er steht; der Leser fände ihn dann nicht wieder.
 */
export type WayMethodNote = {
  /** Die Kennung des Absatzes, zu dem diese Erklärung gehört (`ReportStatement.id`). */
  id: string
  /** Wortgleich der Titel jenes Absatzes. */
  title: string
  /** NUR, was an diesem Weg anders ist — die gemeinsame Rechnung steht einmal darüber. */
  body: string
  /**
   * `true` = dieser Weg ist KEINE Viertelstunden-Grösse und gehört nicht in dieselbe Aufzählung
   * wie die übrigen (heute allein die Spitzenkappung: eine Jahresgrösse aus dem Leistungspreis).
   * Der Renderer setzt ihn deshalb als eigenen Absatz statt als Listenzeile.
   */
  aside: boolean
}

export type WaysChapter = {
  bars: WaysBar[]
  /**
   * Die Bezugsgrösse der Balken, für den Achsentitel des Diagramms.
   *
   * ⚠ Sie steht hier und wird NICHT in der Chart-Komponente neu gebildet: der Achsentitel und die
   * Bildunterschrift darunter müssen dieselbe Zahl nennen, und die kommt aus dem Contract
   * (`dataQuality.coveredDays` über `summaryWaysOf`).
   */
  coveredDays: number
  /** Wie viele Wege das Kapitel FÜHRT — inklusive Weg 1 und, wenn er dasteht, Weg 5. */
  wayCount: number
  /** Ersetzt den Vorspann des Kapitels; `null` = der übliche (`WAYS_INTRO`). */
  intro: string | null
  figure: ReportFigure
  /** Die Absätze in Dokumentreihenfolge. Ein Weg, der nicht zutrifft, hat hier keinen Eintrag. */
  statements: ReportStatement[]
  /**
   * Je Absatz darüber genau eine Kurzerklärung, in derselben Reihenfolge — s. `WayMethodNote`.
   *
   * ⚠ DIE LÄNGEN SIND IMMER GLEICH, und zwar bauartbedingt: beide Listen entstehen ausschliesslich
   * über `addWay`.
   */
  methodNotes: WayMethodNote[]
}

function monthlyComparisonOf(analysis: PdfReportAnalysis): MonthlyTariffComparison | undefined {
  return analysis.tariffOptimization?.computable === true
    ? analysis.tariffOptimization.monthlyComparison
    : undefined
}

/**
 * Gibt es dieses Kapitel in diesem Dokument?
 *
 * ⚠ Dieselbe Bedingung wie die Spanne der Zusammenfassung (`summaryWaysOf`): ohne Monatsvergleich
 * gibt es weder die eine noch die Zahlen, aus denen dieses Kapitel besteht.
 */
export function hasWaysChapter(analysis: PdfReportAnalysis): boolean {
  return summaryWaysOf(analysis) !== null || unknownTariffWaysOf(analysis) !== null
}

/**
 * Wie viele Wege dieses Dokument führt — gebildet, OHNE das Kapitel zu bauen.
 *
 * ⚠ Agenda und Kapitelüberschrift müssen dieselbe Zahl nennen; sie entsteht deshalb an genau einer
 * Stelle und wird von beiden gelesen (dasselbe Muster wie `context.hasWays`).
 */
export function waysCountOf(analysis: PdfReportAnalysis): number {
  const peak =
    (peakWayShown(analysis) ? 1 : 0) +
    (switchPlanStageOf(analysis.tariffSwitchPlan) === 'weg' ? 1 : 0)
  const ways = summaryWaysOf(analysis)
  if (!ways) {
    const unknown = unknownTariffWaysOf(analysis)
    if (!unknown) return 0
    return (
      (unknown.baseline ? 1 : 0) +
      1 +
      (unknown.controlledEur !== null ? 1 : 0) +
      (unknown.fixedStorage ? 1 : 0) +
      peak
    )
  }
  return 1 + ways.ways.length + peak
}

/**
 * Weg 5 — was die Spitzenkappung im Jahr bringt. `0` heisst „dieser Weg trifft nicht zu".
 *
 * ⚠ Die Zahl beantwortet BEIDE Bedingungen aus dem Auftrag auf einmal: sie ist genau dann > 0,
 * wenn es einen Leistungspreis gibt UND der Speicher den abgerechneten Wert senkt. Alle Gründe,
 * aus denen sie 0 wird, stehen in `peakShavingBlockers` (`static_control`, `standard_profile`,
 * `estimated_pv`, `no_demand_charge`) — eine eigene Prüfung hier wäre eine zweite Auslegung
 * derselben Frage.
 */
export function peakShavingSavingOf(analysis: PdfReportAnalysis): number {
  return peakShavingSavingPerYearOf(primaryEntryOf(analysis))
}

/** Steht Weg 5 im Dokument? Ohne Netzentgelt-Stufen nur positiv, mit Stufen jeder Wert ≠ 0. */
export function peakWayShown(analysis: PdfReportAnalysis): boolean {
  const value = peakShavingSavingOf(analysis)
  return primaryEntryOf(analysis)?.networkTier ? value !== 0 : value > 0
}

/** Die Beschriftung von Weg 5 in diesem Dokument — mit Netzentgelt-Stufen eine eigene. */
export function peakShavingWayLabel(analysis: PdfReportAnalysis): string {
  return primaryEntryOf(analysis)?.networkTier ? NETWORK_TIER_WAY_LABEL : PEAK_SHAVING_WAY_LABEL
}

/** Stunden pro Jahr, ganzzahlig gerundet; `null` (keine abgerechnete Leistung) als „keine Angabe". */
function hoursText(value: number | null): string {
  return value === null ? 'keine Angabe' : formatHours(value)
}

/**
 * Weg 5 bei Netzentgelt-Stufen: EINE Zeile aus Leistung und Stufe — die Engine liefert keine
 * Aufteilung in Leistungspreis und Abgaben, und eine erfundene wäre falsch. Darunter Stufe und
 * Benutzungsdauer heute und mit Speicher, als Angabe.
 */
function networkTierRows(analysis: PdfReportAnalysis): ReportRow[] | null {
  const entry = primaryEntryOf(analysis)
  const today = analysis.current.networkTier
  const withStorage = entry?.networkTier
  if (!today || !withStorage) return null
  const neutral = (label: string, value: string): ReportRow => ({ label, value, tone: 'neutral' })
  // Stufe und Benutzungsdauer folgen aus der Jahresmenge — mit abgezogener geplanter PV nicht „heute".
  const now = analysis.costsIncludePlannedPv ? 'mit der geplanten PV ohne Speicher' : 'heute'
  return [
    {
      ...neutral(
        'Netzentgelt aus Leistung und Stufe',
        formatEur(Math.round(peakShavingSavingOf(analysis))),
      ),
      total: true,
    },
    // Ohne Pfeilzeichen: die Report-Schrift trägt „→" nicht (am PDF gemessen).
    neutral('Netzentgelt-Stufe', `${now} ${today.tier}, mit Speicher ${withStorage.tier}`),
    neutral(
      'Benutzungsdauer',
      `${now} ${hoursText(today.usageHours)} h/a, mit Speicher ${hoursText(withStorage.usageHours)} h/a ` +
        `(Schwelle ${hoursText(withStorage.thresholdHours)} h)`,
    ),
  ]
}

/**
 * Die Aufschlüsselung von Weg 5: Leistungspreis netto, Gebrauchsabgabe darauf, EAG-Förderbeitrag
 * Leistung, Summe. Gerundet wird je Zeile, die Gebrauchsabgabe ist der Rest bis zur gerundeten
 * Summe — so ergeben die gezeigten Zahlen genau die gezeigte Summe.
 */
function peakShavingRows(analysis: PdfReportAnalysis): ReportRow[] {
  const tierRows = networkTierRows(analysis)
  if (tierRows) return tierRows
  const entry = primaryEntryOf(analysis)
  const { billedKw, leistungspreisCostPerYear } = analysis.current
  if (!entry || !(billedKw > 0)) return []

  // Der Leistungspreis ist linear im kW-Wert: die Netto-Senkung ist der Anteil der Ist-Kosten.
  const net = Math.round((leistungspreisCostPerYear * (billedKw - entry.newBilledKw)) / billedKw)
  const eag = Math.round(entry.eagDemandSavingPerYear ?? 0)
  const total = Math.round(peakShavingSavingOf(analysis))
  const levy = total - net - eag

  const row = (label: string, eur: number): ReportRow => ({
    label,
    value: formatEur(eur),
    tone: 'neutral',
  })
  return [
    row('Leistungspreis (netto)', net),
    ...(levy !== 0 ? [row('Gebrauchsabgabe darauf', levy)] : []),
    ...(eag !== 0 ? [row('EAG-Förderbeitrag Leistung', eag)] : []),
    { ...row(`${PEAK_SHAVING_WAY_LABEL} pro Jahr`, total), total: true },
  ]
}

const wayById = (ways: SummaryWays, id: SummaryWay['id']): SummaryWay | undefined =>
  ways.ways.find((way) => way.id === id)

/**
 * Die Beschriftung von Weg 5.
 *
 * ⚠ Exportiert, weil das Jahres-Kapitel (D6 Teil 3) denselben Weg in seinem Ersparnis-Kasten
 * führt. Derselbe Gegenstand mit zwei Beschriftungen in einem Dokument ist genau der Fehler, den
 * `CONTROLLED_WAY_LABEL` für Weg 4 bereits behoben hat.
 */
export const PEAK_SHAVING_WAY_LABEL = 'Kappung Ihrer Lastspitzen'

/** Weg 5 bei Netzentgelt-Stufen: die Zahl umfasst Leistung UND Stufe, nicht nur die Kappung. */
export const NETWORK_TIER_WAY_LABEL = 'Netzentgelt-Ersparnis (Leistung und Stufe)'

/**
 * Der Hinweis zur vorausschauenden Ladesteuerung.
 *
 * ⚠ [ENTWURF — ANDREAS prüft den Wortlaut beim Testgate.] Die Zahl darüber beruht auf einer
 * PROGNOSE aus der eigenen Historie des Kunden und ist nicht live validiert
 * (`PREDICTIVE_CONTROL_VALUE_BASIS = 'foresight_unvalidated'`). Der Marker bleibt intern; hier
 * steht, was ein Kunde davon wissen muss.
 *
 * ⚠ `realizationRatio` steht bewusst NICHT im Kundenreport — nur der Euro-Wert und dieser Satz.
 */
const PREDICTIVE_NOTE =
  'Diese Zahl ist eine Vorausberechnung, keine Zusage: der Speicher plant seinen Tag am Vorabend ' +
  'mit den dann bekannten Börsenpreisen und einer Verbrauchserwartung aus Ihren eigenen ' +
  'Messwerten — nicht mit dem Wissen, was der Tag tatsächlich bringen wird. Weicht Ihr Verbrauch ' +
  'von dieser Erwartung ab, fällt das Ergebnis entsprechend anders aus.'

/**
 * Weg 4 in Kurzfassung — Fundstellen `cheapAgainstDailyMean` (`tou.ts`), `dailyPriceOrder`
 * (`daily-price-order.ts`) und `runCombinedDispatch` (`dispatch.ts`).
 *
 * ⚠ „MITTEL" UND NICHT „MEDIAN", und das ist der Satz, auf den es ankommt: die Schwelle ist das
 * arithmetische Mittel der Intervallpreise des jeweiligen LOKALEN Kalendertags. Ein Median stünde
 * bei einer schiefen Preiskurve woanders und markierte andere Stunden als günstig — eine hier
 * hingeschriebene Verwechslung beschriebe eine Steuerung, die so nie gefahren wurde.
 *
 * ⚠ Gekürzt ist gegenüber der früheren Fassung ausschliesslich das, was jetzt EINMAL im
 * gemeinsamen Absatz steht. Keine der drei Regeln (Tagesschwelle, die zwei Rückhalte-Schranken,
 * Vorrang des Spitzenschutzes) ist weggefallen.
 */
const LOAD_CONTROL_METHOD =
  'wie der Weg davor, aber auf dem simulierten Lastgang. Eine Viertelstunde gilt als günstig, wenn ' +
  'ihr Preis unter dem arithmetischen Mittel aller Viertelstundenpreise ihres eigenen ' +
  'Kalendertags liegt (Ortszeit, je Tag neu gebildet) — dann lädt der Speicher aus dem Netz. Bis ' +
  'zum Tagesende bleibt Kapazität für eine später noch günstigere Stunde frei und Energie für ' +
  'eine später noch teurere liegen. Daraus entsteht ein einziger, chronologischer Fahrplan mit ' +
  'mitgeführtem Ladezustand und Wirkungsgradverlust; der Spitzenschutz hat darin immer Vorrang ' +
  'vor dem Preis. Eine Faustregel je Viertelstunde, keine Zusicherung für den einzelnen Tag.'

/** Steht der Wechsel-Weg zwischen den beiden, wäre „der Weg davor" der falsche. */
function loadControlMethodOf(tariffName: string, seasonalShown: boolean): string {
  return seasonalShown
    ? LOAD_CONTROL_METHOD.replace('wie der Weg davor', `wie „${uncontrolledWayLabel(tariffName)}"`)
    : LOAD_CONTROL_METHOD
}

/**
 * Der Zusatz, wenn Weg 4 die VORAUSSCHAUENDE Fassung trägt.
 *
 * ⚠ ER FEHLTE IN DER FRÜHEREN METHODIK-LISTE VOLLSTÄNDIG, obwohl der Absatz im Kapitel davor den
 * Kunden ausdrücklich darauf hinweist (`PREDICTIVE_NOTE`). Eine Methodik, die den Rückblick
 * beschreibt, während die Zahl aus einer Prognose stammt, ist genau die Sorte Erklärung, die wie
 * eine Erklärung aussieht und eine andere Rechnung beschreibt.
 *
 * ⚠ Getauscht ist allein die VERBRAUCHSERWARTUNG der Tages-Rangfolge; ausgeführt wird auf dem
 * echten Lastgang, und die Spitzenschutz-Schranken kommen weiterhin aus einem Rückblick-Lauf.
 */
const PREDICTIVE_METHOD =
  'Die Tages-Rangfolge sieht dabei nicht Ihren gemessenen Verbrauch, sondern eine Erwartung aus ' +
  'Ihren eigenen früheren Messwerten; ausgeführt wird der Fahrplan trotzdem auf dem echten ' +
  'Lastgang, und die Schranken des Spitzenschutzes kommen weiterhin aus einem Rückblick.'

/**
 * Weg 5 in Kurzfassung — und er ist der einzige Eintrag mit `aside: true`.
 *
 * ⚠ ER DARF NICHT IN DIE AUFZÄHLUNG DER ÜBRIGEN: die stehen alle für dieselbe
 * Viertelstunden-Rechnung mit je einem getauschten Stück. Diese Zahl entsteht aus einer ganz
 * anderen Grösse (dem abgerechneten kW-Wert) und über einen anderen Bezugszeitraum (ein Jahr).
 * Als weitere Zeile derselben Liste läse sie sich wie ein vierter Tarif.
 */
/**
 * Weg 5 bei Netzentgelt-Stufen. Ohne Abgabennamen: die Zahl ist allein das Netzentgelt aus
 * Leistungs- und Arbeitspreisanteil der gewählten Stufe.
 */
const NETWORK_TIER_METHOD =
  'Diese Zahl entsteht nicht aus der Viertelstunden-Rechnung oben. Das Netzentgelt Ihres ' +
  'Anschlusses hat zwei Preisstufen, je nach Benutzungsdauer — der Jahresmenge geteilt durch die ' +
  'abgerechnete Jahreshöchstleistung. Gerechnet wird ohne und mit Speicher jeweils die günstigere ' +
  'der beiden Stufen. Ein Speicher senkt die Spitze; dadurch steigt die Benutzungsdauer, und die ' +
  'Stufe kann wechseln. Die Zahl enthält deshalb den Leistungs- und den Arbeitspreisanteil des ' +
  'Netzentgelts und wird pro JAHR verrechnet; als Jahresgrösse gehört sie zu keinem der Beträge ' +
  'darüber dazu.'

const PEAK_SHAVING_METHOD =
  'Diese Zahl entsteht nicht aus der Viertelstunden-Rechnung oben. Der Leistungspreis hängt am ' +
  'abgerechneten Leistungswert in kW und wird pro JAHR verrechnet; gerechnet wird, um wie viel ' +
  'der simulierte Fahrplan diesen Wert senkt, mal dem Satz Ihres Netzbetreibers — samt der ' +
  'Gebrauchsabgabe darauf, wo sie anfällt, denn mit dem Leistungspreis sinkt auch sie. Der abgerechnete ' +
  'Wert folgt dem Abrechnungsmodell Ihres Netzbetreibers und wird von der Mindestleistung nach ' +
  'unten begrenzt. Als Jahresgrösse gehört er zu keinem der Beträge darüber dazu. Die Ersparnis ' +
  'enthält den Leistungspreis, die Gebrauchsabgabe darauf und den EAG-Förderbeitrag Leistung, ' +
  'der am selben abgerechneten Wert hängt.'

/**
 * Gerät, Investition und Speicher-Urteil zu Weg 4: ein Kostenbalken „mit Speicher" steht nie ohne
 * die Investition daneben. Zeilen und Urteil wortgleich wie im Gerätekapitel. `null` beim
 * Bestandsspeicher — der ist bezahlt.
 */
function controlledDeviceOf(
  analysis: PdfReportAnalysis,
  pv?: AnnualScenarioPvInput,
): { rows: ReportRow[]; text: string } | null {
  if (analysis.existingBatteryAnalysis) return null
  const entry = recommendedEntryOf(analysis)
  const verdict = recommendationVerdictOf(analysis, pv)
  if (!entry || !verdict) return null
  const horizonYears = analysis.assumptions.horizonYears
  const headline = headlineStorageOf(analysis, entry, pv)
  return {
    rows: [
      totalInvestmentRow(entry),
      ...subsidyRows(entry, analysis.assumptions.subsidyPrograms),
      netOverHorizonRow({ netSavingOverHorizon: headline.netSavingOverHorizonEur }, horizonYears),
    ],
    text: ` Gerechnet mit diesem Speicher: ${verdict} ${storageJudgementText(
      { netSavingOverHorizon: headline.netSavingOverHorizonEur },
      horizonYears,
    )}`,
  }
}

/** Name des Wegs „Speicher im Festpreis" — Balken, Überschrift und Verweis aus Weg 4. */
const fixedStorageLabel = (way: FixedStorageWay): string =>
  way.side === 'own' ? 'Ihr heutiger Tarif mit Speicher' : comparisonStorageWayLabel(way.tariffName, way.ownContract)

/** Der Satz bei „Börsentarif mit Ladesteuerung", wenn derselbe Speicher im Festpreis günstiger ist. */
const costlierThanFixedText = (way: FixedStorageWay): string =>
  ` Mit demselben Speicher ist dieser Weg teurer als der empfohlene „${fixedStorageLabel(way)}".`

const FIXED_STORAGE_METHOD =
  'derselbe Speicher auf demselben Lastgang, aber zum Arbeitspreis und zur Grundgebühr des ' +
  'Festpreises. Verglichen wird er mit dem Börsentarif samt Kappung; empfohlen ist der günstigere ' +
  'der beiden Wege.'

/**
 * Kostenzeilen des Speichers im Festpreis. Mit Spitzengebühr im Kostenmodell endet die Tabelle auf dessen
 * Endstand; sonst steht die Kappung NACH der Summe, weil sie von Kosten ohne die Gebühr nicht abgeht.
 */
function fixedStorageCostRows(
  analysis: PdfReportAnalysis,
  way: FixedStorageWay,
  costs: ReportCosts | null,
): { rows: ReportRow[]; withPeakFee: boolean } {
  const { yearly } = way
  const peakEur = Math.round(yearly.peakShavingSavingPerYear)
  const energyEur = Math.round(yearly.energySavingPerYear)
  const row = (label: string, value: number, total = false): ReportRow => ({
    label,
    value: formatEur(value),
    tone: 'neutral',
    ...(total ? { total: true } : {}),
  })
  const energyRow = row(
    energyEur >= 0
      ? 'Weniger Energiekosten durch den Speicher'
      : 'Mehr Energiekosten durch den Speicher (Ladeverluste)',
    -energyEur,
  )
  const peakRows =
    peakEur !== 0 ? [row(`${peakShavingWayLabel(analysis)} (Obergrenze)`, -peakEur)] : []

  const waterfall = costs?.peakFeeIncluded ? costs.waterfall : null
  if (waterfall?.stages.at(-1)?.id === 'storage') {
    const endEur = waterfall.endShownEur
    return {
      withPeakFee: true,
      rows: [
        row('Kosten ohne Speicher pro Jahr, mit Spitzengebühr', endEur + energyEur + peakEur),
        energyRow,
        ...peakRows,
        row('Kosten mit Speicher pro Jahr, mit Spitzengebühr', endEur, true),
      ],
    }
  }
  const withoutEur = Math.round(yearly.costWithoutStoragePerYearEur)
  const suffix = hasDemandChargeComponent(analysis.current) ? ', ohne Spitzengebühr' : ''
  return {
    withPeakFee: false,
    rows: [
      row(`Kosten ohne Speicher pro Jahr${suffix}`, withoutEur),
      energyRow,
      row(`Kosten mit Speicher pro Jahr${suffix}`, withoutEur - energyEur, true),
      ...peakRows,
    ],
  }
}

/** Balken und Absatz des empfohlenen Speichers im Festpreis; `outcome` ist der Vergleich im Fliesstext. */
function fixedStorageWayParts(
  analysis: PdfReportAnalysis,
  way: FixedStorageWay,
  days: string,
  outcome: string,
  pv: AnnualScenarioPvInput | undefined,
  costs: ReportCosts | null,
): { bar: WaysBar; statement: ReportStatement } {
  const device = controlledDeviceOf(analysis, pv)
  const { rows, withPeakFee } = fixedStorageCostRows(analysis, way, costs)
  const peakShown = Math.round(way.yearly.peakShavingSavingPerYear) !== 0
  // Der Name im Titel sagt es nicht, die Beträge enthalten sie.
  const withPv = way.ownContract && analysis.costsIncludePlannedPv ? ', gerechnet mit der geplanten PV' : ''
  return {
    bar: { key: 'fixed_storage', label: fixedStorageLabel(way), eur: way.costEur, model: true },
    statement: {
      id: 'ways_fixed_storage',
      title: fixedStorageLabel(way),
      amount: null,
      rows: [...rows, ...(device?.rows ?? [])],
      body:
        `Der empfohlene Weg mit Speicher${withPv}. ${fixedStorageNote(pv?.hasPv)} ` +
        `Über die ${days} gemessenen Tage ${outcome}` +
        (withPeakFee
          ? ' In dieser Zahl und in den Balken fehlt die Spitzengebühr; die Tabelle enthält sie.'
          : peakShown
            ? ' In dieser Zahl und im Balken fehlt die Kappung, weil sie eine Jahresgrösse ist.'
            : '') +
        (device?.text ?? ''),
    },
  }
}

/** `pv` braucht, wer den Text rendert — ohne gilt für die Speicher-Zahlen `linear` (`headline-storage.ts`). */
export function buildWaysChapter(
  analysis: PdfReportAnalysis,
  pv?: AnnualScenarioPvInput,
  /** Die Zusammenfassung zeigt die Jahreszahl der Vorderseite statt der Spanne (`summaryAnnualTotalOf`). */
  summaryShowsAnnualTotal = false,
  /** Das Kostenmodell des Dokuments; ohne es stehen die Kosten mit Speicher ohne Spitzengebühr da. */
  costs: ReportCosts | null = null,
): WaysChapter | null {
  const comparison = monthlyComparisonOf(analysis)
  if (!comparison) return null
  const ways = summaryWaysOf(analysis)
  if (!ways) {
    const unknown = unknownTariffWaysOf(analysis)
    return unknown ? buildUnknownTariffWaysChapter(analysis, unknown, costs) : null
  }

  const isExisting = analysis.existingBatteryAnalysis != null
  const whose = monthlyBatteryRef(isExisting)
  const days = String(ways.coveredDays)
  const tariffName = dynamicTariffOf(analysis).name

  const comparisonWay = wayById(ways, 'comparison_tariff')
  const ownContract = ways.ownContractEur !== undefined
  const switchWay = wayById(ways, 'tariff_switch')!
  /* K3b-2: `undefined`, wenn ohne Speicher gerechnet wurde — dann gibt es Weg 4 nicht, weder als
     Balken noch als Absatz. `waysCountOf` zählt ihn aus derselben Liste und ist damit schon mit. */
  const controlWay = wayById(ways, 'controlled')
  const peakSavingPerYear = peakShavingSavingOf(analysis)
  const tiered = primaryEntryOf(analysis)?.networkTier !== undefined
  const switchNames = switchPlanNamesOf(analysis)
  const fixedStorage = fixedStorageWayOf(analysis)
  const fixedWay = wayById(ways, 'fixed_storage')
  const seasonal = seasonalSwitchWayOf(analysis.tariffSwitchPlan, switchNames)
  const seasonalNotice = seasonalSwitchNoticeOf(analysis.tariffSwitchPlan, switchNames)

  // Alle Wege rechnen mit der geplanten PV; was der Kunde heute wirklich zahlt, steht daneben.
  const plannedPv = analysis.costsIncludePlannedPv === true
  const todayLabel = currentTariffLabel(plannedPv, ownContract)
  const contractWithoutPv = contractChangeWithoutPvOf(analysis)
  const todayWithoutPv = analysis.plannedPvValue?.measured.withoutPvEur
  // Mit gewähltem Stand ist Weg 1 gerechnet, nicht gezahlt.
  const ratesAsOfDate = ratesAsOfDateText(analysis)
  const ratesPart = ratesAsOfDate ? ` ${ratesAsOfPhrase(ratesAsOfDate)}` : ''
  const withoutPeakFee = withoutPeakFeeSuffix(analysis.current)

  /* Weg 1 ist der erste Balken und der erste Absatz — nicht mehr nur die Kopfzahl in Kapitel 1. */
  const bars: WaysBar[] = [
    { key: 'today', label: todayLabel, eur: ways.costTodayEur, model: false },
  ]
  if (comparisonWay) {
    bars.push({
      key: 'comparison',
      label: ways.comparisonSupplier ?? 'Ihr Vergleichstarif',
      eur: comparisonWay.costEur,
      model: false,
    })
  }
  bars.push({
    key: 'uncontrolled',
    label: uncontrolledWayLabel(tariffName),
    eur: switchWay.costEur,
    model: false,
  })
  if (seasonal) bars.push(seasonal.bar)
  if (controlWay) {
    bars.push({
      key: 'controlled',
      label: controlledWayLabel(tariffName),
      eur: controlWay.costEur,
      model: true,
    })
  }

  /** „X gespart" bzw. „X MEHR gekostet" — ein Weg mit negativer Ersparnis senkt nichts. */
  const outcome = (way: SummaryWay, more: string, less: string): string =>
    way.eur > 0 ? `${formatEur(way.eur)} ${less}` : `${formatEur(Math.abs(way.eur))} ${more}`

  const fixedParts =
    fixedStorage && fixedWay
      ? fixedStorageWayParts(
          analysis,
          fixedStorage,
          days,
          `hätte das ${outcome(fixedWay, 'mehr gekostet als Ihr heutiger Tarif.', 'weniger gekostet als Ihr heutiger Tarif.')}`,
          pv,
          costs,
        )
      : null
  if (fixedParts) bars.push(fixedParts.bar)

  const statements: ReportStatement[] = []
  const methodNotes: WayMethodNote[] = []

  /*
   * ⚠ DER EINZIGE WEG, EINEN WEG ANZULEGEN — und das ist die Zusage, von der das Schlusskapitel
   * lebt (s. `WayMethodNote`): Absatz und Kurzerklärung entstehen in EINEM Aufruf, Kennung und
   * Titel der Erklärung kommen aus dem Absatz selbst. Ein Weg, der künftig dazukommt, bringt seine
   * Methodik damit mit, ohne dass irgendwo sonst eine Liste nachgezogen werden muss.
   */
  const addWay = (statement: ReportStatement, method: string, aside = false): void => {
    statements.push(statement)
    methodNotes.push({ id: statement.id, title: statement.title, body: method, aside })
  }

  addWay(
    {
      id: 'ways_current',
      title: todayLabel,
      amount: null,
      rows: [],
      body:
        (plannedPv
          ? 'Die Bezugsgrösse für alles Weitere: mit Ihrem heutigen Vertrag und der geplanten PV ' +
            `hätten Sie über die ${days} gemessenen Tage${ratesPart} geschätzt ${formatEur(ways.costTodayEur)} ` +
            `für Energie, Netz und Abgaben gezahlt${withoutPeakFee}. `
          : ratesAsOfDate
            ? `Die Bezugsgrösse für alles Weitere: mit Ihrem heutigen Vertrag hätten Sie über die ${days} ` +
              `gemessenen Tage${ratesPart} ${formatEur(ways.costTodayEur)} für Energie, Netz und Abgaben gezahlt${withoutPeakFee}. `
            : `Die Bezugsgrösse für alles Weitere: mit Ihrem heutigen Vertrag haben Sie über die ${days} ` +
              `gemessenen Tage ${formatEur(ways.costTodayEur)} für Energie, Netz und Abgaben gezahlt${withoutPeakFee}. `) +
        'Jeder der folgenden Wege wird gegen genau diesen Betrag gerechnet — mit demselben ' +
        'Lastgang, denselben Netzentgelten und denselben gesetzlichen Abgaben.' +
        (plannedPv && todayWithoutPv !== undefined
          ? costWithoutPvText(todayWithoutPv, withoutPeakFee !== '', ratesAsOfDate !== null, costs)
          : ''),
    },
    /* ⚠ Kein Gedankenstrich am Satzanfang: der Renderer setzt bereits einen zwischen Titel und
       Text, und zwei hintereinander lasen sich im erzeugten PDF wie ein Einschub. */
    'die Bezugsgrösse. Gerechnet mit Ihrem festen Arbeitspreis und der Grundgebühr Ihres ' +
      (plannedPv
        ? 'Lieferanten, auf dem gemessenen Lastgang nach Abzug der geschätzten PV-Erzeugung.'
        : 'Lieferanten, auf dem gemessenen Lastgang.'),
  )

  if (comparisonWay) {
    addWay({
      id: 'ways_comparison_tariff',
      title: comparisonWayTitle(ways.comparisonSupplier, ownContract),
      amount: null,
      rows: [],
      body:
        (ownContract
          ? `Kein Wechsel, sondern Ihr laufender Vertrag zum künftigen Preis: ${ways.ownContractName}. ` +
            'Die Änderung kommt ohne Ihr Zutun und zählt deshalb nicht als Maßnahme. '
          : 'Der Tarif, den Sie selbst gefunden und uns genannt haben. ') +
        'Gerechnet wird er mit demselben ' +
        'Lastgang wie Ihr heutiger Vertrag; getauscht sind ausschliesslich der Arbeitspreis und ' +
        'die Grundgebühr des Lieferanten — Netzentgelt, Messpreis und Abgaben bleiben, was sie ' +
        `sind. Über die ${days} gemessenen Tage hätte das ` +
        (ownContract && plannedPv
          ? contractOutcomeWithPv(comparisonWay.eur, contractWithoutPv)
          : outcome(comparisonWay, 'mehr gekostet als Ihr heutiger Tarif.', 'weniger gekostet.')) +
        (fixedStorage?.side === 'comparison'
          ? ` Was ein Speicher in diesem Tarif zusätzlich bringt, steht unten bei „${fixedStorageLabel(fixedStorage)}".`
          : ' Ein Festpreistarif bewegt sich über den Tag nicht, Ihr Speicher kann gegen ihn also ' +
            'nicht steuern: dieser Weg ist unabhängig davon, ob Sie einen Speicher haben.'),
    },
    'getauscht sind allein Arbeitspreis und Grundgebühr des Lieferanten; Netzseite, Abgaben und ' +
      'Lastgang bleiben bit-genau dieselben.',
    )
  }

  addWay({
    id: 'ways_tariff_switch',
    title: uncontrolledWayLabel(tariffName),
    amount: null,
    rows: [],
    body:
      'Der einfachste Weg mit Börsenpreis: derselbe Lastgang ' +
      (plannedPv ? 'mit der geplanten PV' : 'wie heute') +
      ', aber zum Börsenpreis von ' +
      `${tariffName} statt zu Ihrem festen Arbeitspreis — ohne jede Umstellung an Speicher oder ` +
      `Verbrauch. Über die ${days} gemessenen Tage hätte das ` +
      outcome(switchWay, 'mehr gekostet als Ihr heutiger Tarif, nicht weniger.', 'weniger gekostet.'),
      ...(seasonalNotice ? { notice: seasonalNotice } : {}),
    },
    'statt Ihres festen Arbeitspreises der Börsenpreis der jeweiligen Stunde, statt Ihrer ' +
      `Grundgebühr die von ${tariffName}. Die Netzseite hängt am Anschluss und nicht am Lieferanten und ` +
      'bleibt unverändert. Gerechnet auf dem rohen Lastgang: nichts wird verschoben, nichts ' +
      'gespeichert. Die verwendeten aWATTar-Preise sind die echten, historischen Stundenpreise ' +
      'genau dieses Zeitraums — keine Prognose und kein Durchschnittswert.',
  )

  if (seasonal) addWay(seasonal.statement, seasonal.method)

  if (controlWay) {
    // Läuft der Speicher im Festpreis, stehen Gerät und Urteil dort.
    const device = fixedStorage ? null : controlledDeviceOf(analysis, pv)
    addWay({
      id: 'ways_load_control',
      title: controlledWayLabel(tariffName),
      amount: null,
      rows: device?.rows ?? [],
      body:
        `Zusätzlich zum Tarifwechsel wird mit ${whose} gezielt geladen: in den günstigen ` +
        'Viertelstunden lädt der Speicher aus dem Netz, während er Kapazität für die teureren ' +
        'Stunden desselben Tages zurückhält — der Schutz Ihrer Lastspitzen hat dabei weiterhin ' +
        `Vorrang. Über denselben Zeitraum hätte das, ${seasonal ? tariffName : 'Tarifwechsel'} ` +
        'und Ladesteuerung zusammen, ' +
        outcome(controlWay, 'mehr gekostet als Ihr heutiger Tarif.', 'gespart.') +
        ` Der Wert der Ladesteuerung allein, der Abstand zu „${uncontrolledWayLabel(tariffName)}", beträgt ` +
        `${formatEur(switchWay.costEur - controlWay.costEur)}.` +
        (fixedStorage ? costlierThanFixedText(fixedStorage) : '') +
        (device?.text ?? '') +
        (ways.controlVariant === 'predictive' ? ` ${PREDICTIVE_NOTE}` : ''),
      },
      loadControlMethodOf(tariffName, seasonal !== null) +
        (ways.controlVariant === 'predictive' ? ` ${PREDICTIVE_METHOD}` : ''),
    )
  }

  if (fixedParts) addWay(fixedParts.statement, FIXED_STORAGE_METHOD)

  if (peakWayShown(analysis)) {
    addWay({
      id: 'ways_peak_shaving',
      title: peakShavingWayLabel(analysis),
      amount: null,
      rows: peakShavingRows(analysis),
      /*
       * ⚠ `whose` ist eine DATIV-Fügung („Ihrem Speicher" / „der empfohlenen Batterie",
       * `monthlyBatteryRef`) und trägt deshalb nur nach „mit" — als Satzsubjekt ergäbe sie
       * „der empfohlenen Batterie senkt…". Am erzeugten PDF gemessen, nicht vermutet.
       */
      body: peakShavingBody(whose, peakSavingPerYear, days, !summaryShowsAnnualTotal, tiered),
    },
      tiered ? NETWORK_TIER_METHOD : PEAK_SHAVING_METHOD,
      true,
    )
  }

  const wayCount = 1 + ways.ways.length + (seasonal ? 1 : 0) + (peakWayShown(analysis) ? 1 : 0)

  return {
    bars,
    coveredDays: ways.coveredDays,
    wayCount,
    intro: plannedPv ? WAYS_INTRO_PLANNED_PV : null,
    methodNotes,
    figure: {
      caption:
        (plannedPv
          ? `Was Sie über die ${days} gemessenen Tage mit der geplanten PV gezahlt hätten${withoutPeakFee} — je Weg ein Balken. `
          : `Was Sie über die ${days} gemessenen Tage ${ratesAsOfDate ? '' : 'tatsächlich '}gezahlt hätten${withoutPeakFee} — je Weg ein Balken. `) +
        (peakWayShown(analysis)
          ? `Die ${peakShavingWayLabel(analysis)} ist hier nicht enthalten (Jahresgrösse, s. unten). `
          : '') +
        /* Kein `⚠` in Kundentext: die Report-Schrift trägt das Zeichen nicht, es verschwindet
           beim Rendern spurlos (am erzeugten PDF gemessen). */
        `Alle Beträge ${displayedPriceLabel(analysis)}.`,
      note: null,
    },
    statements,
  }
}

/** Beim eigenen Vertrag ist der Name schon die ganze Überschrift („Ihr Vertrag, neuer Preis …"). */
function comparisonWayTitle(supplier: string | null, ownContract: boolean): string {
  if (supplier === null) return 'Ihr Vergleichstarif'
  return ownContract ? supplier : `Ihr Vergleichstarif (${supplier})`
}

/** Was der neue Vertragspreis ändert: mit der geplanten PV wie jeder Weg des Kapitels, daneben ohne sie. */
function contractOutcomeWithPv(withPvEur: number, withoutPvEur: number | null): string {
  const direction = (eur: number) => (eur > 0 ? 'weniger' : 'mehr')
  const measured = `mit der geplanten PV ${formatEur(Math.abs(withPvEur))} ${direction(withPvEur)} gekostet`
  if (withoutPvEur === null) return `${measured}.`
  const turned = direction(withoutPvEur) === direction(withPvEur) ? '' : ` ${direction(withoutPvEur)}`
  return `${measured}; ohne PV, so wie heute, sind es ${formatEur(Math.abs(withoutPvEur))}${turned} pro Jahr.`
}

/** Was der Kunde ohne die geplante PV zahlt; mit Wasserfall samt Spitzengebühr auch dessen Startwert. */
function costWithoutPvText(
  eur: number,
  hasPeakFee: boolean,
  dated: boolean,
  costs: ReportCosts | null,
): string {
  const text = dated
    ? ` Ohne PV wären es ${formatEur(eur)}.`
    : hasPeakFee
      ? ` Ohne PV, so wie heute, sind es ${formatEur(eur)} (gemessen).`
      : ` Tatsächlich gezahlt, ohne PV, haben Sie in diesem Zeitraum ${formatEur(eur)} (gemessen).`
  const startEur = costs?.peakFeeIncluded ? costs.waterfall?.startShownEur : undefined
  if (!hasPeakFee || startEur === undefined) return text
  return `${text} Mit Spitzengebühr ${dated ? 'wären es' : 'kostet Ihr Strom heute'} ${formatEur(startEur)} pro Jahr.`
}

/** Der Absatz zu Weg 5 — `inSummarySpan`: gibt es eine Ersparnis-Spanne, von der er sich abgrenzt? */
function peakShavingBody(
  whose: string,
  peakSavingPerYear: number,
  days: string,
  inSummarySpan: boolean,
  tiered: boolean,
): string {
  const effect = tiered
    ? `${whose} die abgerechnete Jahreshöchstleistung; daran und an der Benutzungsdauer hängt das ` +
      'Netzentgelt Ihres Netzbetreibers. ' +
      (peakSavingPerYear >= 0
        ? `Das senkt es um ${formatEur(peakSavingPerYear)} pro Jahr. `
        : `Das erhöht es um ${formatEur(-peakSavingPerYear)} pro Jahr. `)
    : `${whose} den abgerechneten Leistungswert, mit dem Ihr Netzbetreiber den Leistungspreis ` +
      `verrechnet. Das bringt ${formatEur(peakSavingPerYear)} pro Jahr. `
  return (
    'Ein Weg, der unabhängig von Ihrem Stromvertrag wirkt: Sie senken mit ' +
    effect +
    'Diese Zahl ist eine JAHRESgrösse und bezieht sich damit auf einen anderen Zeitraum als ' +
    `die ${days} Tage der Balken darüber — sie wird deshalb nicht zu ihnen addiert` +
    (inSummarySpan ? ' und steht auch nicht in der Ersparnis-Spanne der Zusammenfassung' : '') +
    '. Sie kommt zu dem Weg, für den Sie sich beim Stromvertrag entscheiden, hinzu.'
  )
}

/** Vorspann bei unbekanntem Liefertarif — `WAYS_INTRO` verspricht, was der Strom HEUTE kostet. */
const UNKNOWN_TARIFF_WAYS_INTRO =
  'Was Ihr Strom mit einem Börsenpreis-Tarif gekostet hätte — Ihren heutigen Tarif kennen wir ' +
  'noch nicht.'

const unknownTariffSwitchMethod = (tariffName: string): string =>
  `der Börsenpreis der jeweiligen Stunde und die Grundgebühr von ${tariffName}. Die Netzseite hängt am ` +
  'Anschluss und nicht am Lieferanten. Gerechnet auf dem rohen Lastgang: nichts wird verschoben, ' +
  'nichts gespeichert. Die verwendeten aWATTar-Preise sind die echten, historischen Stundenpreise ' +
  'genau dieses Zeitraums — keine Prognose und kein Durchschnittswert.'

/**
 * Das Wege-Kapitel bei unbekanntem Liefertarif (§3.1a).
 *
 * ⚠ OHNE WEG 1: „Ihr Tarif heute" gibt es nicht, weder als Balken noch als Absatz. Ersparnis wird
 * nur gegen einen erfassten Vergleichstarif ausgewiesen (`baseline`); ohne ihn stehen die Wege mit
 * absoluten Kosten da, und der Wert der Ladesteuerung ist die Differenz der beiden aWATTar-Wege.
 */
function buildUnknownTariffWaysChapter(
  analysis: PdfReportAnalysis,
  ways: UnknownTariffWays,
  costs: ReportCosts | null,
): WaysChapter {
  const whose = monthlyBatteryRef(analysis.existingBatteryAnalysis != null)
  const days = String(ways.coveredDays)
  const tariffName = dynamicTariffOf(analysis).name
  const baseline = ways.baseline
  const peakSavingPerYear = peakShavingSavingOf(analysis)
  const tiered = primaryEntryOf(analysis)?.networkTier !== undefined

  const ownContract = isOwnContract(analysis)
  const withoutPeakFee = withoutPeakFeeSuffix(analysis.current)

  /** Gegenüber dem Vergleichstarif — leer ohne ihn. */
  const againstBaseline = (costEur: number): string => {
    if (!baseline) return ''
    const diff = baseline.eur - costEur
    const reference = ownContract ? OWN_CONTRACT_NEW_PRICE_DATIVE : 'Ihrem Vergleichstarif'
    return diff > 0
      ? ` Gegenüber ${reference} sind das ${formatEur(diff)} weniger.`
      : ` Gegenüber ${reference} sind das ${formatEur(Math.abs(diff))} mehr.`
  }

  const switchNames = switchPlanNamesOf(analysis)
  const seasonal = seasonalSwitchWayOf(analysis.tariffSwitchPlan, switchNames)
  const seasonalNotice = seasonalSwitchNoticeOf(analysis.tariffSwitchPlan, switchNames)

  const bars: WaysBar[] = []
  const statements: ReportStatement[] = []
  const methodNotes: WayMethodNote[] = []
  const addWay = (statement: ReportStatement, method: string, aside = false): void => {
    statements.push(statement)
    methodNotes.push({ id: statement.id, title: statement.title, body: method, aside })
  }

  if (baseline) {
    bars.push({
      key: 'comparison',
      label: baseline.supplier ?? 'Ihr Vergleichstarif',
      eur: baseline.eur,
      model: false,
    })
    addWay(
      {
        id: 'ways_comparison_tariff',
        title: comparisonWayTitle(baseline.supplier, ownContract),
        amount: null,
        rows: [],
        body:
          (ownContract
            ? `Ihr laufender Vertrag zum künftigen Preis: ${analysis.ownContractEnteredName ?? baseline.supplier}. Die Änderung kommt ohne Ihr Zutun. `
            : 'Der Tarif, den Sie selbst gefunden und uns genannt haben. ') +
          'Ihren heutigen Tarif kennen wir ' +
          'nicht; dieser Tarif ist deshalb die Bezugsgrösse der folgenden Wege. Über die ' +
          `${days} gemessenen Tage hätte er ${formatEur(baseline.eur)} für Energie, Netz und ` +
          `Abgaben gekostet${withoutPeakFee} — mit demselben Lastgang, denselben Netzentgelten und denselben ` +
          'gesetzlichen Abgaben wie die übrigen Wege.',
      },
      'die Bezugsgrösse, solange Ihr heutiger Tarif nicht bekannt ist. Gerechnet mit Arbeitspreis ' +
        'und Grundgebühr des Vergleichstarifs, auf dem gemessenen Lastgang.',
    )
  }

  bars.push({ key: 'uncontrolled', label: uncontrolledWayLabel(tariffName), eur: ways.uncontrolledEur, model: false })
  addWay(
    {
      id: 'ways_tariff_switch',
      title: uncontrolledWayLabel(tariffName),
      amount: null,
      rows: [],
      body:
        'Der einfachste Weg mit Börsenpreis: Ihr gemessener Lastgang ' +
        (analysis.costsIncludePlannedPv ? 'nach Abzug der geschätzten PV-Erzeugung ' : '') +
        `zum Börsenpreis von ${tariffName}, ` +
        `ohne jede Umstellung an Speicher oder Verbrauch. Über die ${days} gemessenen Tage hätte ` +
        `das ${formatEur(ways.uncontrolledEur)} für Energie, Netz und Abgaben gekostet${withoutPeakFee}.` +
        againstBaseline(ways.uncontrolledEur) +
        (baseline
          ? ''
          : ' Ob das weniger ist als heute, zeigt erst der Vergleich mit Ihrer Stromrechnung.'),
      ...(seasonalNotice ? { notice: seasonalNotice } : {}),
    },
    unknownTariffSwitchMethod(tariffName),
  )

  if (seasonal) {
    bars.push(seasonal.bar)
    addWay(seasonal.statement, seasonal.method)
  }

  if (ways.controlledEur !== null) {
    const controlValue = ways.uncontrolledEur - ways.controlledEur
    const device = ways.fixedStorage ? null : controlledDeviceOf(analysis)
    bars.push({ key: 'controlled', label: controlledWayLabel(tariffName), eur: ways.controlledEur, model: true })
    addWay(
      {
        id: 'ways_load_control',
        title: controlledWayLabel(tariffName),
        amount: null,
        rows: device?.rows ?? [],
        body:
          `Zusätzlich zum Börsenpreis wird mit ${whose} gezielt geladen: in den günstigen ` +
          'Viertelstunden lädt der Speicher aus dem Netz, während er Kapazität für die teureren ' +
          'Stunden desselben Tages zurückhält — der Schutz Ihrer Lastspitzen hat dabei weiterhin ' +
          `Vorrang. Über denselben Zeitraum hätte das ${formatEur(ways.controlledEur)} gekostet` +
          (controlValue > 0
            ? ` — ${formatEur(controlValue)} weniger als ohne Steuerung; das ist der Wert der Ladesteuerung.`
            : ' — nicht weniger als ohne Steuerung.') +
          againstBaseline(ways.controlledEur) +
          (ways.fixedStorage ? costlierThanFixedText(ways.fixedStorage) : '') +
          (device?.text ?? '') +
          (ways.controlVariant === 'predictive' ? ` ${PREDICTIVE_NOTE}` : ''),
      },
      loadControlMethodOf(tariffName, seasonal !== null) +
        (ways.controlVariant === 'predictive' ? ` ${PREDICTIVE_METHOD}` : ''),
    )
  }

  if (ways.fixedStorage) {
    const parts = fixedStorageWayParts(
      analysis,
      ways.fixedStorage,
      days,
      `hätte das ${formatEur(ways.fixedStorage.costEur)} gekostet.${againstBaseline(ways.fixedStorage.costEur)}`,
      undefined,
      costs,
    )
    bars.push(parts.bar)
    addWay(parts.statement, FIXED_STORAGE_METHOD)
  }

  if (peakWayShown(analysis)) {
    addWay(
      {
        id: 'ways_peak_shaving',
        title: peakShavingWayLabel(analysis),
        amount: null,
        rows: peakShavingRows(analysis),
        body: peakShavingBody(whose, peakSavingPerYear, days, false, tiered),
      },
      tiered ? NETWORK_TIER_METHOD : PEAK_SHAVING_METHOD,
      true,
    )
  }

  return {
    bars,
    coveredDays: ways.coveredDays,
    wayCount: statements.length,
    intro: UNKNOWN_TARIFF_WAYS_INTRO,
    methodNotes,
    figure: {
      caption:
        `Was Ihr Strom über die ${days} gemessenen Tage gekostet hätte${withoutPeakFee} — je Weg ein Balken. ` +
        (peakWayShown(analysis)
          ? `Die ${peakShavingWayLabel(analysis)} ist hier nicht enthalten (Jahresgrösse, s. unten). `
          : '') +
        `Alle Beträge ${displayedPriceLabel(analysis)}.`,
      note: null,
    },
    statements,
  }
}
