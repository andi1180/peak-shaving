import { DEFAULT_COUNTRY, displayedPriceLabel, netzebeneLabel } from 'shared'
import type { Country, PvSource, PvStage } from 'shared'

import { formatEur, formatKw, formatKwh1, formatKwp, formatPercent } from '@/lib/format'
import { ratesAsOfDateText, ratesAsOfLabel, ratesAsOfNoticeText } from '@/lib/rates-as-of-copy'
import { dynamicTariffOf, hasDemandChargeComponent, withoutPeakFeeSuffix } from '@/lib/report-copy'
import { peaksAreMeasured } from './peak-load'
import type { ReportNotice, ReportRow, ReportStatement } from './statement'
import { ownTariffCostTodayOf, summaryWaysOf, unknownTariffWaysOf } from './summary'
import type { PdfReportAnalysis, PdfReportInput, PdfReportTariffSource } from './types'

/**
 * Das Kapitel „Voraussetzungen" — zwischen Zusammenfassung und Empfehlung: welche Anlage der
 * Kunde hat, welcher Rahmen für seinen Anschluss gilt, und worauf die heutigen Kosten beruhen.
 *
 * ── ⚠ DIESE DATEI DARF `@react-pdf/renderer` NICHT ANFASSEN — dieselbe Regel wie überall sonst in
 * diesem Verzeichnis (s. `summary.ts`). Gerendert wird in `document.tsx`.
 *
 * ── ⚠ ZWEI TABELLEN, NICHT DREI BZW. VIER EINZELKÄSTEN ────────────────────────────────────────
 * Vorbild ist S. 3 des Urbanz-Referenz-PDFs (nur Struktur/Optik, keine Zahlen übernommen): je eine
 * Zeile pro Anlagenteil in EINER Aussage (`StatementRow`, wortgleich zur Tarifkomponenten-Tabelle
 * in `basis.ts`), nicht ein eigener Kasten je Anlagenteil — dieselben Bausteine, die es im Baukasten
 * schon gibt.
 *
 * ── ⚠ KEINE ZAHL WIRD HIER NEU GERECHNET ───────────────────────────────────────────────────────
 * Kosten, Zeitraum und die Werte der Zeilen kommen ausschliesslich aus bereits vorhandenen
 * Contract-Feldern bzw. aus `summaryWaysOf` — derselben Funktion, aus der auch die Kopfzahl der
 * Zusammenfassung entsteht. Ein zweiter Rechenweg für dieselbe Zahl liefe irgendwann von ihr weg.
 */

function neutralRow(label: string, value: string): ReportRow {
  return { label, value, tone: 'neutral' }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Block 1 — „Voraussetzungen für diese Auswertung": eine Zeile je Anlagenteil
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/** Nur mit Bestandsanlage — dieselbe Bedingung wie `equipmentSentence` in `summary.ts`. */
function batteryRow(analysis: PdfReportAnalysis): ReportRow | null {
  const battery = analysis.existingBatteryAnalysis?.entry.battery
  if (!battery) return null

  return neutralRow(
    'Ihre Batterie',
    `${formatKwh1(battery.usableCapacityKwh)} · ${formatKw(battery.maxPowerKw)} · ` +
      `${formatPercent(battery.roundTripEfficiency * 100)} Wirkungsgrad`,
  )
}

/**
 * Nur mit angegebener PV-Anlage. `pvPeakPowerKwp === undefined` bleibt ohne Nennleistungs-Angabe —
 * dieselbe Zurückhaltung wie beim PV-Satz der Zusammenfassung (`buildPvPointer`).
 *
 * ⚠ Modulanzahl und Montageart (Fassade/Dach/Freifläche) stehen NICHT hier, anders als im
 * Referenz-PDF: der Contract trägt sie nicht (nur `pvPeakPowerKwp`, die Summe über alle
 * Modulflächen) — s. `types.ts`.
 */
function pvRow(
  hasPv: boolean | undefined,
  pvStage: PvStage | undefined,
  pvPeakPowerKwp: number | undefined,
  gridProfileContainsPv = false,
): ReportRow | null {
  if (hasPv !== true) return null

  /*
   * ⚠ „bestehend" IST EINE TATSACHENBEHAUPTUNG. Bis zum 22.09.2026 stand sie hier unbedingt — auch
   * über einer Anlage, die erst geplant ist: die Station fragte nach einer „errichteten ODER FEST
   * BESTELLTEN" und konnte die beiden gar nicht trennen. Eine fehlende Stufe gilt als `existing`,
   * weil jeder vor dieser Änderung erfasste Zählpunkt genau das meinte (`DEFAULT_PV_STAGE`).
   */
  const stage = pvStage === 'planned' ? 'geplant' : 'bestehend'

  // Bestands-PV nur im Netzbezug: die kWp-Angabe ersetzt „Leistung … nicht erfasst", sonst wäre sie falsch.
  if (gridProfileContainsPv) {
    // Kurz gehalten, damit Beschriftung und Wert je einzeilig bleiben; die Erklärung steht in Zusammenfassung und Datenqualität.
    return neutralRow(
      'Ihre PV-Anlage',
      pvPeakPowerKwp === undefined
        ? 'bestehend; Leistung und Einspeisung nicht erfasst'
        : `${formatKwp(pvPeakPowerKwp)}, bestehend; Einspeisung nicht erfasst`,
    )
  }

  return neutralRow(
    'Ihre PV-Anlage',
    pvPeakPowerKwp === undefined ? stage : `${formatKwp(pvPeakPowerKwp)}, ${stage}`,
  )
}

/** Immer — anders als die beiden Anlagenteile gibt es einen Netzanschluss in jedem Report. */
function gridConnectionRow(
  analysis: PdfReportAnalysis,
  tariffSource: PdfReportTariffSource,
  netzebeneFromDraft: number | undefined,
  country: Country | undefined,
): ReportRow {
  /* Der Wizard-Weg trägt `tariffSource` immer als „nicht nachverfolgt" — die Netzebene selbst steht
     trotzdem im Entwurf und reist als eigene Angabe mit. */
  const level =
    typeof tariffSource === 'object' && tariffSource !== null
      ? tariffSource.netzebene
      : netzebeneFromDraft
  const netzebene =
    level === undefined
      ? 'Netzebene nicht erfasst'
      : netzebeneLabel(country ?? DEFAULT_COUNTRY, level)
  const measurement = hasDemandChargeComponent(analysis.current)
    ? 'mit Leistungsmessung'
    : 'ohne Leistungsmessung'

  return neutralRow('Ihr Netzanschluss', `${netzebene}, ${measurement}`)
}

/** Bis zu drei Zeilen — nur die vorhandenen (Batterie/PV fallen weg, der Netzanschluss nie). */
export function buildOverviewStatement(input: PdfReportInput): ReportStatement {
  const analysis = input.analysis
  const rows = [
    batteryRow(analysis),
    pvRow(input.hasPv, input.pvStage, input.pvPeakPowerKwp, input.gridProfileContainsPv === true),
    gridConnectionRow(analysis, input.tariffSource, input.netzebene, input.country),
  ].filter((r): r is ReportRow => r !== null)

  return {
    id: 'prerequisites_overview',
    title: 'Voraussetzungen für diese Auswertung',
    amount: null,
    rows,
    body: '',
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Block 2 — der Rahmen: hat der Anschluss einen Leistungspreis?
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

const NO_LEISTUNGSPREIS_HEAD =
  'Ihr Anschluss hat keinen Leistungspreis-Bestandteil (eine Zusatzgebühr für hohe ' +
  'Verbrauchsspitzen, vor allem bei Gewerbekunden üblich).'

/**
 * Zwei Textvarianten, je danach, ob der Anschluss einen Leistungspreis trägt — und je danach, ob
 * es eine Batterie gibt, deren Kappung dabei überhaupt zur Sprache kommen kann.
 *
 * ⚠ DIE FALSE-VARIANTE MIT BATTERIE IST DER GETESTETE FALL (Urbanz) — ihr Wortlaut ist wörtlich aus
 * dem Auftrag übernommen. Die übrigen drei Kombinationen sind ungetestet (kein Live-Fall mit
 * Leistungspreis > 0 bislang).
 */
export function buildFramingNotice(
  analysis: PdfReportAnalysis,
  hasBattery: boolean,
  /** Geplante PV ist abgezogen und der Modus `measured_peaks` nicht aktiv: keine Spitzenkappung. */
  peakShavingBlockedByPlannedPv = false,
): ReportNotice {
  const tariffName = dynamicTariffOf(analysis).name
  // Ohne Börsenseite gibt es keinen Tarifwechsel: die Ersparnis kommt allein aus der Steuerung.
  const sources =
    ownTariffCostTodayOf(analysis) !== null
      ? (who: string) =>
          `Die gesamte Ersparnis in dieser Auswertung kommt deshalb allein aus der gezielten ` +
          `Steuerung ${who} in Ihrem heutigen Tarif.`
      : null
  const body = hasDemandChargeComponent(analysis.current)
    ? peakShavingBlockedByPlannedPv
      ? 'Ihr Anschluss hat einen Leistungspreis-Bestandteil. Bei geplanter PV ist die Kappung der ' +
        'Lastspitzen in diesem Report nicht gerechnet.'
      : hasBattery
      ? 'Ihr Anschluss hat einen Leistungspreis-Bestandteil. Ihre Batterie kann hier zusätzlich ' +
        'Kosten senken, indem sie Verbrauchsspitzen kappt — ein Hebel unabhängig vom gewählten Tarif.'
      : 'Ihr Anschluss hat einen Leistungspreis-Bestandteil. Ein Batteriespeicher kann hier ' +
        'zusätzlich Kosten senken, indem er Verbrauchsspitzen kappt — ein Hebel unabhängig vom ' +
        'gewählten Tarif.'
    : sources
      ? `${NO_LEISTUNGSPREIS_HEAD} ${sources(hasBattery ? 'der Batterie' : 'eines Speichers')}`
      : hasBattery
        ? `${NO_LEISTUNGSPREIS_HEAD} Ihre Batterie kann bei Ihnen deshalb keine Ersparnis durchs ` +
          '„Kappen von Spitzen" bringen. Die gesamte Ersparnis in dieser Auswertung kommt aus zwei ' +
          `anderen Quellen: dem gewählten Tarif und, falls ${tariffName}, der gezielten Steuerung der Batterie.`
        : `${NO_LEISTUNGSPREIS_HEAD} Die gesamte Ersparnis in dieser Auswertung kommt aus zwei ` +
          `anderen Quellen: dem gewählten Tarif und, falls ${tariffName}, der gezielten Steuerung eines Speichers.`

  return {
    id: 'prerequisites_framing',
    tone: 'warning',
    title: 'Ein wichtiger Rahmen vorweg',
    body,
    list: null,
    hints: [],
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Block 3 — „Ihr Verbrauch heute"
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * ⚠ WIEDERVERWENDET, NICHT NEU GERECHNET: `summaryWaysOf` ist dieselbe Funktion, aus der die
 * Kopfzahl der Zusammenfassung (`buildSummaryKpis`) entsteht. Hier steht immer der gemessene
 * Zeitraum; die Kopfzahl zeigt mit Vorderseite deren Jahreswert (`summaryCostTodayYearOf`).
 */
/** „(gemessen)" bzw. mit gewähltem Stand „(Tarifstand …)" — die Kosten sind dann gerechnet. */
const ratesAsOfLabelOf = (analysis: PdfReportAnalysis): string => {
  const date = ratesAsOfDateText(analysis)
  return date ? ratesAsOfLabel(date) : '(gemessen)'
}

export function buildConsumptionTodayStatement(
  analysis: PdfReportAnalysis,
  pvSource: PvSource | undefined,
  gridProfileContainsPv = false,
): ReportStatement {
  const peaksMeasured = peaksAreMeasured(analysis)
  const ways = summaryWaysOf(analysis) ?? ownTariffCostTodayOf(analysis)
  const plannedPv = analysis.costsIncludePlannedPv === true
  const todayWithoutPv = analysis.plannedPvValue?.measured.withoutPvEur
  const costText = (eur: number) =>
    `${formatEur(eur)} (${displayedPriceLabel(analysis)}${withoutPeakFeeSuffix(analysis.current)})`

  /*
   * ══════════════════════════════════════════════════════════════════════════════════════════════
   * ⚠ „GEMESSEN" IST HIER EINE ZUSAGE, UND SIE GILT NICHT IMMER
   * ══════════════════════════════════════════════════════════════════════════════════════════════
   * Wurde eine PVGIS-Schätzung vom Verbrauch abgezogen (PV-Stufe „geplant", `run-from-draft.ts`),
   * steht die Spitze dieses Lastgangs dort, wo die GESCHÄTZTE Erzeugung gerade klein war — nicht
   * dort, wo ein Zähler eine gemessen hat. Der Report sagt das auf Seite 7 bereits im Klartext
   * („damit ist jede Lastspitze dieses Lastgangs zur Hälfte eine Schätzung"); dieselbe Zahl hier
   * als „gemessen" zu beschriften widerspräche dem eigenen Hinweis zwei Seiten weiter.
   *
   * ⚠ DIE BEDINGUNG IST `pvSource`, NICHT DIE PV-STUFE. Beide sagen heute dasselbe, aber `pvSource`
   * ist die Eigenschaft des LASTGANGS, der tatsächlich gerechnet wurde — dieselbe Tatsache, an der
   * auch der Seite-7-Hinweis hängt (Blocker `estimated_pv`). Über die Stufe abgeleitet könnten die
   * beiden Aussagen auseinanderlaufen, und sie widersprächen einander im selben Dokument. Der
   * öffentliche Rechner (`apps/website`) kennt die Stufe zudem gar nicht, koppelt aber ebenso.
   *
   * Im Modus `measured_peaks` stammt die Zahl aus dem gemessenen Lastgang — dann stimmt „gemessen".
   *
   * ⚠ NUR DAS LABEL. Die ZAHL bleibt unverändert — sie ist die Spitze des gerechneten Lastgangs,
   * und genau die trägt den Leistungspreis.
   */
  const peakLabel =
    pvSource === 'estimated' && !peaksMeasured
      ? 'Höchste Verbrauchsspitze (nach Abzug der geschätzten PV-Erzeugung)'
      : gridProfileContainsPv
        ? 'Höchste gemessene Bezugsspitze'
        : 'Höchste gemessene Verbrauchsspitze'

  return {
    id: 'prerequisites_consumption',
    // Bestands-PV nur im Netzbezug: der Lastgang zeigt den Bezug, nicht den Verbrauch.
    title: plannedPv
      ? 'Ihr Verbrauch mit der geplanten PV'
      : gridProfileContainsPv
        ? 'Ihr Netzbezug heute'
        : 'Ihr Verbrauch heute',
    amount: null,
    rows: [
      ...(plannedPv && todayWithoutPv !== undefined
        ? [
            neutralRow(
              `Kosten heute, ohne PV ${ratesAsOfLabelOf(analysis)}`,
              costText(todayWithoutPv),
            ),
          ]
        : []),
      neutralRow(
        plannedPv ? 'Kosten mit der geplanten PV (geschätzt)' : 'Kosten',
        ways
          ? costText(ways.costTodayEur)
          : unknownTariffWaysOf(analysis)
            ? 'unbekannt — Ihre Stromrechnung liegt uns nicht vor'
            : 'nicht berechenbar',
      ),
      neutralRow('Zeitraum', `${analysis.dataQuality.coveredDays} gemessene Tage`),
      neutralRow(peakLabel, formatKw(analysis.current.annualPeakKw)),
    ],
    body: peaksMeasured
      ? 'Lastspitzen aus dem gemessenen Lastgang; die geplante PV ist bei den Spitzen ' +
        'vorsichtshalber nicht angerechnet.'
      : '',
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Block 4 — Preisgrundlage, nur wenn die Werte aus einer älteren Rechnung stammen
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * ⚠ ES GIBT KEIN FELD, DAS LIEFERANTENNAME ODER RECHNUNGSZEITRAUM UNABHÄNGIG TRÄGT — geprüft:
 * der Contract kennt keinen Lieferantennamen, und `tariffProvenance.invoicePeriods` ist an eine
 * ANDERE Bedingung geknüpft (ob eine Rechnung gelesen wurde) als der Preisstand-Satz hier (ob der
 * ausgewertete Zeitraum in ein laufendes Kalenderjahr reicht). Verwendet wird deshalb `tariffVintage`
 * — derselbe Satz, den `derive.ts`/`tariffVintageNote` für das Schlusskapitel bildet und der dort
 * bereits als Fussnote unter der Tarifkomponenten-Tabelle steht (`document.tsx`). Zwei verschiedene
 * Sätze für dieselbe Bedingung liefen auseinander.
 */
export function buildPriceBasisNotice(
  tariffVintage: string | null,
  /** Gewählter Tarifstand (`TT.MM.JJJJ`); dann nennt der Satz dieses Datum statt „aktuell". */
  ratesAsOfDate: string | null = null,
): ReportNotice | null {
  if (tariffVintage === null) return null

  return {
    id: 'prerequisites_price_basis',
    tone: 'warning',
    title: 'Wichtig zur Preisgrundlage',
    body:
      `${tariffVintage} Ihre Netzkosten und die gesetzlichen Abgaben sind davon nicht betroffen: ` +
      (ratesAsOfDate === null
        ? 'sie sind in dieser Auswertung bereits auf dem aktuellen Jahresstand gerechnet.'
        : `sie sind in dieser Auswertung auf dem Stand vom ${ratesAsOfDate} gerechnet.`),
    list: null,
    hints: [],
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Die ganze Seite
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

export type PrerequisitesChapterData = {
  overview: ReportStatement
  framing: ReportNotice
  consumption: ReportStatement
  /** `null`, solange die Tarifwerte nicht aus einer älteren Rechnung stammen. */
  priceBasis: ReportNotice | null
  /** Gewählter Tarifstand für Netz und Abgaben; `null` ohne Wahl. */
  ratesAsOf: ReportNotice | null
}

/** Der Hinweis zum gewählten Tarifstand — `null` ohne Wahl. */
export function buildRatesAsOfNotice(input: PdfReportInput): ReportNotice | null {
  const body = ratesAsOfNoticeText(input.analysis, input.loadProfile)
  if (body === null) return null
  return {
    id: 'prerequisites_rates_as_of',
    tone: 'neutral',
    title: 'Tarifstand dieser Auswertung',
    body,
    list: null,
    hints: [],
  }
}

export function buildPrerequisitesChapter(input: PdfReportInput): PrerequisitesChapterData {
  const analysis = input.analysis
  const hasBattery = analysis.existingBatteryAnalysis != null

  return {
    overview: buildOverviewStatement(input),
    framing: buildFramingNotice(
      analysis,
      hasBattery,
      // An der Stufe, nicht nur am Abzug: der öffentliche Rechner kennt „geplant" nicht.
      input.pvStage === 'planned' &&
        input.loadProfile.pvSource === 'estimated' &&
        !peaksAreMeasured(analysis),
    ),
    consumption: buildConsumptionTodayStatement(
      analysis,
      input.loadProfile.pvSource,
      input.gridProfileContainsPv === true,
    ),
    priceBasis: buildPriceBasisNotice(input.tariffVintage, ratesAsOfDateText(input.analysis)),
    ratesAsOf: buildRatesAsOfNotice(input),
  }
}
