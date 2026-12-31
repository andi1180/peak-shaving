import {
  PV_TEN_YEAR_SMOOTHING_OPTIMISM_PERCENT,
  buildRealSavingBreakdown,
  primaryBatteryEntry,
  savingsBaselineOf,
  sumCovered,
  tariffWayCosts,
  type BatteryCandidate,
  type BatteryResultEntry,
  type BatteryRoiEntry,
  type ControlVariant as SharedControlVariant,
  type FixedTariffSide,
  type RecommendedFixedPath,
  type LoadProfile,
  type PvStage,
  displayedPriceLabel,
} from 'shared'

import { LARGE_GAP_SLOTS_THRESHOLD } from '@/lib/constants'
import { formatEur, formatKwh, formatKwh1, formatKwp, formatPercent } from '@/lib/format'
import { ratesAsOfDateText, ratesAsOfLabel } from '@/lib/rates-as-of-copy'
import {
  demandSavingShown,
  hasDemandChargeComponent,
  catalogStorageEntry,
  catalogStorageNote,
  dynamicTariffHintKind,
  hasEnteredSubsidy,
  investmentAfterSubsidy,
  isAnnualized,
  perYearText,
  recommendationRationaleText,
  storageJudgementText,
  storagePaysOff,
  dynamicTariffOf,
  NO_DYNAMIC_TARIFF_TERMS_NOTE,
  ownTariffOnlyComparisonOf,
  uncontrolledWayLabel,
} from '@/lib/report-copy'
import {
  contractChangeWithoutPvOf,
  contractPriceNote,
  isOwnContract,
  OWN_CONTRACT_NEW_PRICE,
  OWN_CONTRACT_NEW_PRICE_DATIVE,
} from '@/lib/own-contract'
import {
  againstBestText,
  isPlainDynamic,
  recommendedFixedPathOf,
  storageEconomicsOf,
  tariffSideName,
} from '@/lib/storage-economics'
import { CANDIDATE_TABLE_ID, catalogVerdictIsNo } from './comparison'
import type { ReportBuildContext } from './context'
import type { ExecutiveSummary } from './executive-summary'
import { feedInCreditEur } from './feed-in-credit'
import { peaksAreMeasured } from './peak-load'
import type { CostStageId, ReportCosts } from './report-costs'
import { hasPvValueChapter } from './pv-value'
import { seasonalSwitchReviewOf, switchPlanStageOf } from './seasonal-switch'
import { block, ref, t, REF_PLACE, type ReportText } from './report-text'
import type { ReportNotice, ReportRow, ReportStatement, ReportTone } from './statement'
import type { AnnualScenarioPvInput } from './annual-scenario'
import { headlineEntryOf, headlineStorageOf } from './headline-storage'
import type { PdfReportAnalysis, PdfReportEstimatedPv } from './types'

/**
 * Das erste inhaltliche Kapitel des react-pdf-Reports — die „Zusammenfassung".
 *
 * ── ⚠ DIESE DATEI DARF `@react-pdf/renderer` NICHT ANFASSEN — und Recharts genauso wenig ────────
 * Sie ist die Ableitung, nicht die Darstellung: sie entscheidet, WELCHE Aussage im Dokument steht,
 * und liefert fertige Zeichenketten. Gerendert wird in `document.tsx`.
 *
 * ── ⚠ EINE SPANNE, NICHT VIER BETRÄGE (Delta Report-Baukasten D8) ─────────────────────────────
 * Die Seite führt GENAU EINE Kern-Ersparnis-Aussage, und zwar als Spanne über benannte Wege. Bis
 * zum Umbau standen hier vier Aussagen mit je eigener Kopfzahl (`savings`, `peak_shaving`,
 * `load_shift`, `addon`) — vier Euro-Grössen nebeneinander, von denen drei nicht addiert werden
 * durften und die deshalb je einen eigenen Abgrenzungssatz brauchten. Genau davor warnt die
 * Ein-Spanne-Regel; sie ist mit dieser Fassung erfüllt.
 *
 * ── ⚠ DER GANZE ABSCHNITT HÄNGT AN EINER REGEL: KEINE ZAHL OHNE RECHNUNG ───────────────────────
 * Jede Aussage entsteht NUR, wenn die Grösse, um die es geht, tatsächlich gerechnet wurde. Fehlt
 * die Grundlage, fehlt die ZEILE — nicht ein Strich, nicht eine 0, nicht ein „nicht verfügbar".
 * Auf einer Seite, die „Zusammenfassung" überschrieben ist, wiegt das schwerer als sonst irgendwo:
 * sie ist die eine Seite, die ein weitergereichter Report garantiert gelesen bekommt.
 *
 * ── ⚠ ES WIRD NICHTS NACHGERECHNET ────────────────────────────────────────────────────────────
 * Die einzige Arithmetik sind `sumCovered` + `buildRealSavingBreakdown` — dieselben Funktionen, die
 * die Bildschirm-Karten benutzen. Ein zweiter Rechenweg ergäbe im selben Report zwei Beträge, die
 * dasselbe behaupten und sich um Cents unterscheiden.
 */

export type SummaryTone = ReportTone
export type SummaryRow = ReportRow

/**
 * Die Kennungen, die diese Seite noch trägt.
 *
 * ⚠ Ein Literal-Union und kein `string`: ein Tippfehler ist damit ein Compile-Fehler statt einer
 * Aussage, die niemand wiederfindet (dieselbe Überlegung wie bei `ReportBaukastenId`).
 */
export type SummaryStatement = ReportStatement & { id: 'addon' }

/**
 * Eine der zwei grossen Zahlen am Kopf der Seite.
 *
 * ⚠ `caption` ist ZWEIZEILIG, und die Trennung trägt Bedeutung: die erste Zeile sagt, WAS die Zahl
 * ist, die zweite, WORAUF sie sich bezieht. In eine Zeile gezogen liest sich die Bezugsgrösse wie
 * ein Nachsatz — und ausgerechnet sie entscheidet, ob ein Leser die Zahl für eine Jahreszahl hält.
 *
 * ⚠ `tone` ist eine AUSSAGE und keine Farbe: `ink` für das, was heute gezahlt wird, `accent` für
 * das, was sich sparen liesse. Welche Farbe daraus wird, entscheidet `document.tsx`.
 */
export type SummaryKpi = {
  id: 'cost_today' | 'possible_saving' | 'cost_awattar' | 'cost_controlled'
  value: string
  caption: readonly [string, string]
  /** Aufschlüsselung der Jahreszahl der Vorderseite, nur bei mehr als einem Anteil ≠ 0. */
  breakdown?: { label: string; value: string }[]
  /** Eine Zeile unter der Bezugszeile: Investition und Urteil zu einem Betrag „mit Speicher". */
  note?: string
  tone: 'ink' | 'accent'
}

export type ReportSummary = {
  /** Nur in Stufe 1 — getrennt von den Wegen, keine Empfehlung (`seasonalSwitchReviewOf`). */
  switchReview?: string
  /** Leer, wenn der Tarifvergleich nicht gerechnet werden konnte — dann gibt es keine der beiden. */
  kpis: SummaryKpi[]
  /** Die Hinweise, die die Datengrundlage der Zahlen darüber einschränken. */
  notices: ReportNotice[]
  /** Der Fliesstext-Absatz: was der Kunde hat, und welche Wege es gibt. */
  overview: ReportText
  /** Der Satz zur PV-Anlage — `null`, wenn keine angegeben ist. */
  pvPointer: ReportText | null
  /** Nur noch `addon` („Ausserdem schon geklärt") — leer, wenn nichts vorab geklärt ist. */
  statements: SummaryStatement[]
}

/**
 * Was diese Seite ausser dem Ergebnis liest.
 *
 * ⚠ `PdfReportInput` ist strukturell zuweisbar — der eigene Typ steht hier, damit die Signatur
 * sagt, welche FÜNF Felder gelesen werden, statt „alles, was ein Report hat".
 */
export type SummaryInput = {
  analysis: PdfReportAnalysis
  /** Die HERKUNFT (`buildStandardProfileNotice`); Messwerte nur für die Einspeisevergütung der Kopfzahl. */
  loadProfile: Pick<LoadProfile, 'source'> & Partial<Pick<LoadProfile, 'readings' | 'intervalMinutes'>>
  estimatedPv?: PdfReportEstimatedPv
  /** `undefined` = die Frage wurde nie beantwortet, und das ist NICHT `false` (s. `types.ts`). */
  hasPv?: boolean
  /** Bestehend oder geplant — s. `PdfReportInput.pvStage`. Fehlt sie, gilt `'existing'`. */
  pvStage?: PvStage
  /** Die erfasste Nennleistung der PV-Anlage. `undefined` = nicht erfasst; dann ohne Klammerwert. */
  pvPeakPowerKwp?: number
  /** Bestands-PV nur im Netzbezug — s. `PdfReportInput.gridProfileContainsPv`. */
  gridProfileContainsPv?: boolean
}

/**
 * Der Block, der oben steht: die bestehende Anlage des Kunden, sonst das bestgereihte Katalog-Gerät.
 *
 * Wortgleich zur Auswahl in `report.tsx` — zwei verschieden gewählte „primäre" Geräte in
 * Bildschirm-Report und PDF wären derselbe Report mit zwei verschiedenen Antworten.
 */
export function primaryEntryOf(analysis: PdfReportAnalysis): BatteryResultEntry | undefined {
  /*
   * ⚠ Die REGEL liegt seit D6 Teil 3 in `shared` (`primaryBatteryEntry`): die Jahres-Hochrechnung
   * liest denselben Eintrag aus einem ZWEITEN Ergebnis, und zwei Fassungen derselben Wahl ergäben
   * ein Dokument, dessen Kapitel von verschiedenen Speichern sprechen. Hier bleibt der bisherige
   * Name stehen — die Aufrufer dieser Datei heissen unverändert.
   */
  return primaryBatteryEntry(analysis)
}

/**
 * Das empfohlene KATALOG-Gerät — ausdrücklich nicht `primaryEntryOf`.
 *
 * ⚠ Der Unterschied ist fachlich: `primaryEntryOf` liefert im Bestandsfall die Anlage des Kunden,
 * und für die gibt es keine Kaufentscheidung mehr (sie ist bezahlt). Empfohlen wird immer ein
 * Gerät aus dem Katalog.
 */
export function recommendedEntryOf(analysis: PdfReportAnalysis): BatteryRoiEntry | undefined {
  /* K3b-2: ohne Empfehlung (leerer Katalog) ist auch `perBattery` leer — beides ergibt `undefined`. */
  const id = analysis.recommendation?.batteryId
  return (
    (id === undefined ? undefined : analysis.perBattery.find((p) => p.battery.id === id)) ??
    analysis.perBattery[0]
  )
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Die zwei Wege und die zwei Kopfzahlen
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Die Kennung eines TARIFwegs. Weg 1 („Ihr Tarif heute") ist die BEZUGSGRÖSSE und steht deshalb
 * nicht in dieser Liste; Weg 5 (Spitzenkappung) hat einen anderen Bezugszeitraum, s. unten.
 */
export type SummaryWayId = 'comparison_tariff' | 'tariff_switch' | 'controlled' | 'fixed_storage'

/** Ein Weg, die Stromkosten zu senken — `eur` ist die Ersparnis über den GEMESSENEN Zeitraum. */
export type SummaryWay = {
  id: SummaryWayId
  eur: number
  /** Was dieser Weg im selben Zeitraum GEKOSTET hätte — die Höhe seines Balkens. */
  costEur: number
}

/**
 * Welche Ladesteuerung Weg 4 zeigt (D7-Revision).
 *
 * ⚠ Seit D6 Teil 3 die Definition aus `shared` — sie steht an der Auswahl, die sie bestimmt
 * (`tariffWayCosts`), und nicht hier. Der Name bleibt unverändert erreichbar.
 */
export type ControlVariant = SharedControlVariant

export type SummaryWays = {
  /** Was der Kunde im gemessenen Zeitraum tatsächlich gezahlt hat — Weg 1, die Bezugsgrösse. */
  costTodayEur: number
  /** Die Bezugsgrösse aller Zahlen. */
  coveredDays: number
  /**
   * Die Tarifwege in Dokumentreihenfolge (Weg 2, 3, 4). Weg 2 fehlt, wenn der Kunde keinen
   * Vergleichstarif angegeben hat — dann gibt es ihn schlicht nicht, keinen Platzhalter.
   * `eur` kann negativ sein; dann senkt der Weg nichts.
   */
  ways: readonly SummaryWay[]
  /**
   * ⚠ `predictive` heisst: Weg 4 trägt die VORAUSSCHAUENDE Ladesteuerung (unvalidiert,
   * `PREDICTIVE_CONTROL_VALUE_BASIS`), `simple` die bisherige Tagesmittel-Regel. Der Kundentext
   * verzweigt daran — eine Prognose unbenannt zu zeigen wäre der stille Rückfall, den D15 Regel C
   * verbietet.
   */
  controlVariant: ControlVariant | null
  /** Der Lieferant zu Weg 2 — `null`, wenn es den Weg nicht gibt. */
  comparisonSupplier: string | null
  /**
   * Kosten zum neuen Preis des eigenen Vertrags — nur, wenn der Vergleichstarif genau das ist.
   * Dann misst sich jede Ersparnis daran (`measureWaysOf`), nicht an `costTodayEur`.
   */
  ownContractEur?: number
  /** Der eingetragene Tarifname im Original, nur mit `ownContractEur`. */
  ownContractName?: string | null
  /** Welcher Festpreis hinter dem Weg `fixed_storage` steht; fehlt ohne ihn. */
  fixedStorageSide?: FixedTariffSide
}

/** Der empfohlene Speicher im Festpreis, wie ihn Wege-Kapitel und Zusammenfassung zeigen. */
export type FixedStorageWay = {
  /** Name des Festpreises („Ihr Tarif heute" oder der Vergleichstarif). */
  tariffName: string
  side: FixedTariffSide
  /** Kosten über den gemessenen Zeitraum, ohne die Kappung (Jahresgrösse) — vergleichbar mit den übrigen Wegen. */
  costEur: number
  /** Jahreswerte bis zu den Kosten mit Speicher; im Jahresfall aus dem Jahreslauf. */
  yearly: RecommendedFixedPath
  /** Der Festpreis ist der neue Preis des eigenen Vertrags. */
  ownContract: boolean
}

/** `null`, wenn der empfohlene Speicher nicht im Festpreis läuft. */
export function fixedStorageWayOf(analysis: PdfReportAnalysis): FixedStorageWay | null {
  const entry = recommendedEntryOf(analysis)
  const comparison =
    analysis.tariffOptimization?.computable === true
      ? analysis.tariffOptimization.monthlyComparison
      : undefined
  if (!entry || !comparison || analysis.existingBatteryAnalysis) return null
  if (storageEconomicsOf(analysis, entry).path?.kind !== 'fixed') return null
  const yearly = recommendedFixedPathOf(analysis)
  const measured = analysis.recommendedFixedPath
  if (!yearly || !measured || yearly.tariffSide !== measured.tariffSide) return null
  const side = yearly.tariffSide
  const series = side === 'own' ? comparison.currentTariffEur : comparison.comparisonTariffEur
  if (!series) return null
  return {
    tariffName: tariffSideName(analysis, side),
    side,
    costEur: sumCovered(series) - measured.energySavingPerYear / entry.annualizationFactor,
    yearly,
    ownContract: side === 'comparison' && isOwnContract(analysis),
  }
}

/**
 * Die Wege aus dem Monatsvergleich — `null`, wenn er nicht gerechnet wurde.
 *
 * ── ⚠ DIE SPITZENKAPPUNG (WEG 5) STEHT AUCH NACH DER D7-REVISION NICHT IN DIESER SPANNE ───────
 * Sie ist eine JAHRESgrösse aus dem Leistungspreis (€/kW·a), die Wege hier sind Summen über den
 * gemessenen Zeitraum aus dem Monatsvergleich. In eine Spanne gezogen stünden zwei verschiedene
 * Bezugszeiträume unter einer Zahl — genau die Addition, vor der der Report an jeder anderen Stelle
 * warnt. Sie ist deshalb ein eigener Weg IM KAPITEL (`ways.ts`) mit eigener Bezugsangabe, und der
 * Fliesstext dieser Seite nennt sie weiterhin gesondert (s. `buildOverview`).
 *
 * ⚠ OHNE MONATSVERGLEICH GIBT ES AUCH KEINE IST-KOSTEN. Der Contract führt die Gesamtkosten des
 * Kunden an keiner anderen Stelle — `current.leistungspreisCostPerYear` ist allein der
 * Leistungspreis-Anteil. Beide Kopfzahlen entfallen deshalb gemeinsam oder gar nicht.
 */
export function summaryWaysOf(analysis: PdfReportAnalysis): SummaryWays | null {
  const comparison =
    analysis.tariffOptimization?.computable === true
      ? analysis.tariffOptimization.monthlyComparison
      : undefined
  if (!comparison) return null
  /* Liefertarif unbekannt: ohne „Ihr Tarif heute" gibt es die Kopfzahl „Stromkosten heute" nicht —
     die Zusammenfassung dafür wird eigens gestaltet (25.09.2026), bis dahin entfällt sie. */
  const currentSeries = comparison.currentTariffEur
  if (!currentSeries) return null

  /* K3b-2: ohne Speicherreihe gibt es keine Aufschlüsselung „Tarifwechsel + Steuerung" — der
     Tarifwechsel steht dann für sich, und Weg 4 entfällt (unten). */
  const withBatterySeries = comparison.spotWithBatteryEur
  const real = withBatterySeries
    ? buildRealSavingBreakdown({
        currentTariffEur: sumCovered(currentSeries),
        spotWithoutControlEur: sumCovered(comparison.spotWithoutControlEur),
        spotWithBatteryEur: sumCovered(withBatterySeries),
      })
    : null

  /*
   * ⚠ WELCHE REIHE WELCHER WEG IST, ENTSCHEIDET `tariffWayCosts` (`shared`) — hier steht nur noch,
   * welche ERSPARNIS daraus folgt. Die Auswahl hat seit D6 Teil 3 einen zweiten Konsumenten (den
   * synthetischen Jahreslauf); zweimal geschrieben liefen die beiden auseinander, und der
   * Unterschied sähe aus wie ein Jahresgang.
   */
  const costs = tariffWayCosts(comparison)
  const costTodayEur = sumCovered(currentSeries)
  const ways: SummaryWay[] = []

  /*
   * Weg 2 — nur, wenn die Engine die Reihe gebildet hat. Fehlt sie, entfällt der Weg ganz, statt
   * mit einem geratenen Wert dazustehen (`comparisonSupplierTariffSchema`).
   */
  if (costs.comparisonTariffEur !== null) {
    const costEur = costs.comparisonTariffEur
    ways.push({ id: 'comparison_tariff', eur: costTodayEur - costEur, costEur })
  }

  ways.push({
    id: 'tariff_switch',
    /* Derselbe Ausdruck wie in `buildRealSavingBreakdown`, auf denselben Summen — der Rückfall ist
       wertgleich und steht nur da, weil es ohne Speicherreihe keine Aufschlüsselung gibt. */
    eur: real ? real.tariffSwitchEur : costTodayEur - costs.spotWithoutControlEur,
    costEur: costs.spotWithoutControlEur,
  })

  /*
   * Weg 4 — die VORAUSSCHAUENDE Ladesteuerung, sobald die Engine sie rechnen konnte; sonst die
   * bisherige Tagesmittel-Regel. Gezeigt wird immer genau eine der beiden, und der Report sagt
   * welche (`controlVariant`).
   */
  if (costs.controlledEur !== null && real) {
    ways.push({
      id: 'controlled',
      eur:
        costs.controlVariant === 'predictive' ? costTodayEur - costs.controlledEur : real.totalEur,
      costEur: costs.controlledEur,
    })
  }

  const fixedStorage = fixedStorageWayOf(analysis)
  if (fixedStorage) {
    ways.push({
      id: 'fixed_storage',
      eur: costTodayEur - fixedStorage.costEur,
      costEur: fixedStorage.costEur,
    })
  }

  return {
    costTodayEur,
    coveredDays: analysis.dataQuality.coveredDays,
    ways,
    controlVariant: costs.controlVariant,
    comparisonSupplier: costs.comparisonSupplier,
    ...(isOwnContract(analysis) && costs.comparisonTariffEur !== null
      ? {
          ownContractEur: costs.comparisonTariffEur,
          ownContractName: analysis.ownContractEnteredName ?? costs.comparisonSupplier,
        }
      : {}),
    ...(fixedStorage ? { fixedStorageSide: fixedStorage.side } : {}),
  }
}

/**
 * Ohne Börsenseite (Konditionen des dynamischen Tarifs fehlen): „Ihr Tarif heute" über den
 * gemessenen Zeitraum, ohne jeden Tarifweg — `null` in jedem anderen Fall. Bewusst KEINE
 * `SummaryWays`: deren Leser rechnen mit einem Tarifwechsel, und genau der entfällt hier.
 */
export function ownTariffCostTodayOf(
  analysis: PdfReportAnalysis,
): Pick<SummaryWays, 'costTodayEur' | 'coveredDays'> | null {
  const current = ownTariffOnlyComparisonOf(analysis)?.currentTariffEur
  return current
    ? { costTodayEur: sumCovered(current), coveredDays: analysis.dataQuality.coveredDays }
    : null
}

/**
 * Die Tarifwege bei unbekanntem Liefertarif (Pflichtenheft §3.1a) — `null` in jedem anderen Fall.
 *
 * ⚠ EIGENE FORM NEBEN `SummaryWays` UND NICHT DEREN ERWEITERUNG: ohne „Ihr Tarif heute" gibt es
 * absolute Kosten, aber keine Ersparnis-Grösse, und jeder Leser von `SummaryWays` rechnet mit
 * einer. Bezugsgrösse kann allein der Vergleichstarif sein (`savingsBaselineOf`).
 */
export type UnknownTariffWays = {
  coveredDays: number
  /** aWATTar ohne Steuerung, über den gemessenen Zeitraum. */
  uncontrolledEur: number
  /** aWATTar mit Ladesteuerung — `null` ohne Speicher-Dispatch. */
  controlledEur: number | null
  controlVariant: ControlVariant | null
  /** Der Vergleichstarif als Bezugsgrösse; `null` = keine Ersparnis-Aussage, nur absolute Kosten. */
  baseline: { supplier: string | null; eur: number } | null
  /** Der empfohlene Speicher im Festpreis (hier: Vergleichstarif) — `null`, wenn er dort nicht läuft. */
  fixedStorage: FixedStorageWay | null
}

export function unknownTariffWaysOf(analysis: PdfReportAnalysis): UnknownTariffWays | null {
  const comparison =
    analysis.tariffOptimization?.computable === true
      ? analysis.tariffOptimization.monthlyComparison
      : undefined
  if (!comparison || comparison.currentTariffEur) return null

  const costs = tariffWayCosts(comparison)
  const baseline = savingsBaselineOf(costs)
  return {
    coveredDays: analysis.dataQuality.coveredDays,
    uncontrolledEur: costs.spotWithoutControlEur,
    controlledEur: costs.controlledEur,
    controlVariant: costs.controlVariant,
    baseline: baseline ? { supplier: costs.comparisonSupplier, eur: baseline.eur } : null,
    fixedStorage: fixedStorageWayOf(analysis),
  }
}

/**
 * Das Urteil über das empfohlene Gerät, wortgleich mit der Bildschirm-Empfehlung
 * (`recommendationRationaleText`) — `null`, wo das Gerätekapitel keine Kaufaussage trägt.
 */
export function recommendationVerdictOf(
  analysis: PdfReportAnalysis,
  pv?: AnnualScenarioPvInput,
): string | null {
  const recommendation = analysis.recommendation
  if (!recommendation || analysis.existingBatteryAnalysis) return null
  if (dynamicTariffHintKind(analysis)) return null
  const entry = recommendedEntryOf(analysis)
  if (!entry) return null
  const headline = headlineStorageOf(analysis, entry, pv)
  return recommendationRationaleText(
    entry.battery.name,
    {
      ...recommendation.rationale,
      totalSavingPerYear: headline.savingPerYearEur,
      amortizationYears: headline.amortizationYears,
      netSavingOverHorizon: headline.netSavingOverHorizonEur,
    },
    isAnnualized(entry),
    hasEnteredSubsidy(entry),
    againstBestText(analysis, headline.path),
  )
}

/** Bezugszeile der Kopfzahlen: was in den Ist-Kosten NICHT steckt. */
export function withoutDemandCharge(current: PdfReportAnalysis['current']): string {
  return current.networkTier ? 'ohne Netzentgelt aus Leistung und Stufe' : 'ohne Leistungspreis'
}

/** Die Kopfzahlen bei unbekanntem Liefertarif: absolute Kosten, keine Ersparnis. */
export function buildUnknownTariffKpis(
  analysis: PdfReportAnalysis,
  ways: UnknownTariffWays,
): SummaryKpi[] {
  const days = `über ${ways.coveredDays} gemessene Tage, ${displayedPriceLabel(analysis)}`
  const basis = hasDemandChargeComponent(analysis.current)
    ? `${days}, ${withoutDemandCharge(analysis.current)}`
    : days
  const kpis: SummaryKpi[] = [
    {
      id: 'cost_awattar',
      value: formatEur(ways.uncontrolledEur),
      caption: [`Stromkosten mit ${uncontrolledWayLabel(dynamicTariffOf(analysis).name)}`, basis],
      tone: 'ink',
    },
  ]
  if (ways.controlledEur !== null) {
    const note = catalogStorageNote(analysis)
    kpis.push({
      id: 'cost_controlled',
      value: formatEur(ways.controlledEur),
      caption: [
        analysis.existingBatteryAnalysis
          ? 'Mit Ladesteuerung Ihres Speichers'
          : 'Mit Speicher und Ladesteuerung',
        basis,
      ],
      ...(note ? { note } : {}),
      tone: 'accent',
    })
  }
  return kpis
}

/**
 * Die Gesamtzahl der Vorderseite für „Mögliche Ersparnis" (D8/D6 e revidiert, 16.10.2026):
 * übernommen aus Kopfzahl und Stufen, nicht neu gerechnet. `null` ohne Vorderseite, ohne Ersparnis
 * dort oder ohne Tarifvergleich — dann bleibt die Spanne über den gemessenen Zeitraum.
 */
export type SummaryAnnualTotal = {
  totalEur: number
  upperBound: boolean
  basis: ExecutiveSummary['header']['basis']
  /** Anteile ≠ 0 € in der Reihenfolge der Vorderseite; negative mit Vorzeichen. */
  shares: { key: 'switch' | 'control' | 'peak'; label: string; eur: number }[]
  switchToComparison: boolean
  /** Der Speicher läuft im Festpreis statt am Börsentarif. */
  fixed: boolean
  /** Die Zahl misst sich am neuen Preis des eigenen Vertrags. */
  ownContract?: true
  /** Jahreswert der geplanten PV als Hauptmaßnahme (`plannedPvFirstOf`) — nie Teil von `totalEur`. */
  plannedPvEur?: number
}

export function summaryAnnualTotalOf(
  analysis: PdfReportAnalysis,
  executiveSummary: ExecutiveSummary | null | undefined,
): SummaryAnnualTotal | null {
  const s = executiveSummary
  // Die einfachere Fassung trägt keine Jahressumme — der Körper bleibt dort beim gemessenen Zeitraum.
  if (!s || s.simple || s.header.savingPerYearEur <= 0) return null
  if (!summaryWaysOf(analysis) && !ownTariffCostTodayOf(analysis)) return null
  const shares: SummaryAnnualTotal['shares'] = [
    {
      key: 'switch' as const,
      label: s.ownContract ? 'Tarifwahl gegenüber Ihrem Vertrag' : 'Tarifwechsel',
      eur: s.stages.find((st) => st.id === 'ohne-anschaffung')?.savingPerYearEur ?? 0,
    },
    {
      key: 'control' as const,
      label: s.storage?.fixedSide ? 'Speicher im Festpreis' : 'Ladesteuerung',
      eur: s.storage?.loadShiftEur ?? 0,
    },
    { key: 'peak' as const, label: 'Netzentgelt (Leistung/Stufe)', eur: s.storage?.peakEur ?? 0 },
  ].filter((share) => Math.round(share.eur) !== 0)
  return {
    totalEur: s.header.savingPerYearEur,
    upperBound: s.confidence.hasUpperBound,
    basis: s.header.basis,
    shares,
    switchToComparison: s.ways.find((way) => way.isRecommended)?.id === 'comparison',
    fixed: s.storage?.fixedSide != null,
    ...(s.ownContract ? { ownContract: true as const } : {}),
    ...(s.plannedPvFirst ? { plannedPvEur: s.plannedPvFirst.valueEur } : {}),
  }
}

/** Ob Fliesstext und Methodik die Trennung Jahr/Messzeitraum erklären — eine Bedingung für beide. */
export function summaryExplainsAnnualTotal(
  analysis: PdfReportAnalysis,
  total: SummaryAnnualTotal | null,
): boolean {
  if (!total) return false
  const primary = primaryEntryOf(analysis)
  return total.shares.length > 1 || (primary !== undefined && demandSavingShown(primary))
}

const OWN_CONTRACT_BASIS = `, gegenüber ${OWN_CONTRACT_NEW_PRICE_DATIVE}`

function annualTotalKpi(total: SummaryAnnualTotal, note: string | undefined): SummaryKpi {
  const projected = total.basis !== 'annual'
  const only = total.shares.length === 1 ? total.shares[0] : undefined
  const how =
    only === undefined
      ? total.plannedPvEur === undefined
        ? 'alle Maßnahmen zusammen'
        : `${total.shares.some((share) => share.key === 'switch') ? 'Tarif und Speicher' : 'Speicher'}, zusätzlich zur geplanten PV`
      : only.key === 'control'
        ? total.fixed
          ? 'mit einem Speicher im Festpreis'
          : 'mit gezielter Ladesteuerung'
        : only.key === 'peak'
          ? 'durch weniger Netzentgelt aus Leistung/Stufe'
          : total.switchToComparison
            ? 'mit dem von Ihnen gefundenen Tarif'
            : 'durch einen Tarifwechsel'
  return {
    id: 'possible_saving',
    value: `${total.upperBound ? 'bis zu ' : ''}${formatEur(total.totalEur)}`,
    caption: [
      'Mögliche Ersparnis',
      `${how}${total.ownContract ? OWN_CONTRACT_BASIS : ''}, ${projected ? 'pro Jahr hochgerechnet' : only ? 'im selben Zeitraum' : 'pro Jahr'}`,
    ],
    ...(only
      ? {}
      : {
          breakdown: total.shares.map((share) => ({
            label: share.label,
            value: formatEur(share.eur),
          })),
        }),
    ...(withPlannedPvNote(total, note) ?? {}),
    tone: 'accent',
  }
}

/** Die geplante PV als Hinweiszeile neben der Ersparnis — nie in deren Summe. */
function withPlannedPvNote(
  total: SummaryAnnualTotal,
  note: string | undefined,
): { note: string } | null {
  const pv =
    total.plannedPvEur === undefined
      ? null
      : `Dazu die geplante PV-Anlage: rund ${formatEur(total.plannedPvEur)} pro Jahr.`
  const text = [pv, note].filter(Boolean).join(' ')
  return text ? { note: text } : null
}

/**
 * „Ihre Stromkosten heute" mit Vorderseite: deren Jahreswert „Ihr Tarif heute", übernommen. Die
 * Einspeisevergütung steckt darin als Abzug (Engine) und wird mit demselben Faktor aufs Jahr gebracht.
 */
export type SummaryCostTodayYear = {
  eur: number
  basis: ExecutiveSummary['header']['basis']
  measuredDays: number
  /** Gegengerechnete Einspeisevergütung pro Jahr; 0 ohne Einspeisung und bei Basis `projected`. */
  feedInCreditPerYearEur: number
}

export function summaryCostTodayYearOf(
  input: SummaryInput,
  executiveSummary: ExecutiveSummary | null | undefined,
): SummaryCostTodayYear | null {
  const front = executiveSummary
  if (!front || front.simple || front.todayCostPerYearEur === null) return null
  if (!summaryWaysOf(input.analysis) && !ownTariffCostTodayOf(input.analysis)) return null
  const { basis, measuredDays } = front.header
  const { readings, intervalMinutes } = input.loadProfile
  const credit =
    readings && intervalMinutes !== undefined
      ? feedInCreditEur(
          { readings, intervalMinutes },
          input.analysis.assumptions.einspeiseverguetungCtPerKwh,
        )
      : 0
  // Faktor wie `measuredYearlyWays` (executive-summary.ts); `projected` stammt aus dem Jahreslauf ohne PV.
  const factor = basis === 'annual' ? 1 : basis === 'linear' ? 365 / measuredDays : 0
  return {
    eur: front.todayCostPerYearEur,
    basis,
    measuredDays,
    feedInCreditPerYearEur: credit * factor,
  }
}

/**
 * Die Wege als Maßnahmen: gegenüber heute, beim eigenen Vertrag gegenüber dessen neuem Preis — und
 * der Vertrag selbst ist dann kein Weg, weil seine Änderung von selbst kommt.
 */
export function measureWaysOf(ways: SummaryWays): readonly SummaryWay[] {
  const reference = ways.ownContractEur
  if (reference === undefined) return ways.ways
  return ways.ways
    .filter((way) => way.id !== 'comparison_tariff')
    .map((way) => ({ ...way, eur: reference - way.costEur }))
}

/** Die Wege, auf denen im gemessenen Zeitraum tatsächlich etwas zu sparen war. */
function positiveWays(ways: SummaryWays): SummaryWay[] {
  return measureWaysOf(ways).filter((way) => way.eur > 0)
}

/** Beide Kopfzahlen stehen nebeneinander; die Informationszeile gehört unter die letzte. */
function withContractNote(kpis: SummaryKpi[], note: string | null): SummaryKpi[] {
  if (note === null) return kpis
  return kpis.map((kpi, i) =>
    i === kpis.length - 1 ? { ...kpi, note: kpi.note ? `${note} ${kpi.note}` : note } : kpi,
  )
}

function contractNoteOf(
  analysis: PdfReportAnalysis,
  ways: SummaryWays | null,
  front: ExecutiveSummary | null | undefined,
): string | null {
  if (ways?.ownContractEur === undefined) return null
  const withoutPv = contractChangeWithoutPvOf(analysis)
  if (withoutPv !== null) return contractPriceNote(withoutPv, 'pro Jahr')
  const withPlannedPv = analysis.costsIncludePlannedPv === true
  const yearly = front && !front.simple ? front.ownContract?.changeEur : undefined
  return yearly == null
    ? contractPriceNote(
        ways.costTodayEur - ways.ownContractEur,
        `über die ${ways.coveredDays} gemessenen Tage`,
        withPlannedPv,
      )
    : contractPriceNote(yearly, 'pro Jahr', withPlannedPv)
}

/** „Ihre Stromkosten heute" aus dem Jahreslauf. */
const PROJECTED_BASIS_WORDS = 'geschätzt, hochgerechnet'

const COST_STAGE_ROW: Record<CostStageId, { first: string; next: string }> = {
  contract: { first: 'neuem Vertragspreis', next: 'neuer Vertragspreis' },
  pv: { first: 'PV-Anlage', next: 'PV-Anlage' },
  tariff: { first: 'Tarifwechsel', next: 'Tarifwechsel' },
  storage: { first: 'Speicher', next: 'Speicher' },
}

const withPeakFee = (costs: Pick<ReportCosts, 'peakFeeEur'>): string =>
  `mit Spitzengebühr (${formatEur(costs.peakFeeEur)})`

/** Die Kopfzahl mit geplanter PV: heute ohne sie, darunter der Kostenstand nach jeder Stufe des Modells. */
function costStagesKpi(
  analysis: PdfReportAnalysis,
  costs: ReportCosts,
  waterfall: NonNullable<ReportCosts['waterfall']>,
  /** Zeitraum und Preisbasis der Zahl. */
  period: string,
): SummaryKpi {
  const date = ratesAsOfDateText(analysis)
  let level = waterfall.startShownEur
  return {
    id: 'cost_today',
    value: formatEur(waterfall.startShownEur),
    caption: [
      date ? `Ihre Stromkosten ohne PV ${ratesAsOfLabel(date)}` : 'Ihre Stromkosten heute, ohne PV',
      costs.peakFeeIncluded
        ? `${period}, ${withPeakFee(costs)}`
        : hasDemandChargeComponent(analysis.current)
          ? `${period}, ${withoutDemandCharge(analysis.current)}`
          : period,
    ],
    breakdown: waterfall.stages.map((stage, i) => {
      level -= stage.shownEur
      const name = COST_STAGE_ROW[stage.id]
      return {
        label: `${i === 0 ? `Mit ${name.first}` : `Dazu ${name.next}`}${stage.upperBound ? ' (bestenfalls)' : ''}`,
        value: formatEur(level),
      }
    }),
    tone: 'ink',
  }
}

/**
 * Die zwei Kopfzahlen.
 *
 * ⚠ DIE IST-KOSTEN NENNEN IHRE GRENZE SELBST. Der Monatsvergleich führt Arbeits- und
 * Netz-Arbeitspreis samt Grundgebühren, ausdrücklich NICHT den Leistungspreis. Wo es den Posten
 * gibt, sagt die Bezugszeile das — sonst stünde unter „Ihre Stromkosten heute" eine Zahl, die bei
 * einem Gewerbekunden einen erheblichen Teil seiner Rechnung auslässt.
 *
 * ⚠ „netto" steht in DERSELBEN Bezugszeile und nicht mehr als Fussnote am Seitenende: eine
 * Preisangabe ohne Umsatzsteuer gehört an die Zahl, auf die sie sich bezieht.
 */
export function buildSummaryKpis(
  analysis: PdfReportAnalysis,
  ways: SummaryWays,
  gridProfileContainsPv = false,
  annualTotal: SummaryAnnualTotal | null = null,
  costYear: SummaryCostTodayYear | null = null,
  costs: (ReportCosts & Pick<ExecutiveSummary['header'], 'basis' | 'measuredDays'>) | null = null,
): SummaryKpi[] {
  const price = displayedPriceLabel(analysis)
  const periodOf = (year: Pick<SummaryCostTodayYear, 'basis' | 'measuredDays'> | null) =>
    year && year.basis !== 'annual'
      ? `pro Jahr, ${year.basis === 'projected' ? PROJECTED_BASIS_WORDS : 'hochgerechnet'} ` +
        `aus ${year.measuredDays} gemessenen Tagen, ${price}`
      : `über ${ways.coveredDays} gemessene Tage, ${price}`
  const days = periodOf(costYear)
  // Nur mit Vorderseite (netto wie brutto). Die Vergütung ist ohne USt angesetzt (`einspeiseverguetungCtPerKwh`: 'other').
  const feedIn =
    costYear && costYear.feedInCreditPerYearEur > 0
      ? `, nach Abzug Ihrer Einspeisevergütung (ca. ${formatEur(costYear.feedInCreditPerYearEur)} pro Jahr)`
      : ''
  const plannedPv = analysis.costsIncludePlannedPv === true
  // Dieselbe Basis wie die Kopfzahl darüber: gemessener Zeitraum, oder mit deren Faktor aufs Jahr.
  const withoutPv = analysis.plannedPvValue?.measured.withoutPvEur
  const withoutPvFactor = costYear?.basis === 'linear' ? 365 / costYear.measuredDays : 1
  const ratesAsOfDate = ratesAsOfDateText(analysis)
  const stages = plannedPv && costs?.waterfall ? costStagesKpi(analysis, costs, costs.waterfall, periodOf(costs)) : null
  /*
   * Wie „Heute" auf der Vorderseite. Ohne Jahreswert daneben (Bestandsspeicher mit Teiljahr) bleibt die
   * Zahl der gemessenen Tage: rechts steht dort die Ersparnis über denselben Zeitraum.
   */
  const front =
    !plannedPv && costs?.waterfall && costs.peakFeeIncluded && (costYear || costs.basis === 'annual')
      ? { eur: costs.waterfall.startShownEur, fee: withPeakFee(costs) }
      : null
  const kpis: SummaryKpi[] = [
    stages ?? {
      id: 'cost_today',
      value: formatEur(front?.eur ?? costYear?.eur ?? ways.costTodayEur),
      caption: [
        // Passt in eine Zeile (145,7 pt bei 8,5 pt Inter, Zelle 228,8 pt).
        plannedPv
          ? 'Ihre Stromkosten mit der geplanten PV'
          : gridProfileContainsPv
            ? 'Ihre Stromkosten heute (Netzbezug)'
            : 'Ihre Stromkosten heute',
        (front
          ? `${days}, ${front.fee}`
          : hasDemandChargeComponent(analysis.current)
            ? `${days}, ${withoutDemandCharge(analysis.current)}`
            : days) +
          feedIn +
          // „heute" ist mit gewähltem Stand gerechnet; mit geplanter PV trägt die Zeile darunter das Datum.
          (ratesAsOfDate && !plannedPv ? `, Tarifstand ${ratesAsOfDate}` : ''),
      ],
      ...(plannedPv && withoutPv !== undefined
        ? {
            breakdown: [
              {
                // Mit „Heute, " bräche die Zeile um (Breite 180 pt samt Betrag).
                label: ratesAsOfDate ? `Ohne PV ${ratesAsOfLabel(ratesAsOfDate)}` : 'Heute, ohne PV (gemessen)',
                value: formatEur(withoutPv * withoutPvFactor),
              },
            ],
          }
        : {}),
      tone: 'ink',
    },
  ]

  /*
   * Ein Speicher, der sich im Betrachtungszeitraum nicht rechnet, steht nicht in der Spanne — sein
   * Betrag steht als Satz darunter, mit Investition und Urteil.
   */
  const listed = catalogStorageEntry(analysis)
  const path = listed ? headlineStorageOf(analysis, listed).path : null
  const storage = listed && path ? headlineEntryOf(analysis, listed) : listed
  const controlled = ways.ways.find((way) => way.id === 'controlled')
  // Ohne Tarifwege (keine Börsenseite) steht der Speicher für sich.
  const unprofitable =
    storage && (controlled || ways.ways.length === 0) && !storagePaysOff(storage) ? storage : undefined
  const note = unprofitable
    ? `Mit Speicher${path?.kind === 'fixed' ? '' : ' und Ladesteuerung'} zusätzlich ${formatEur(unprofitable.totalSavingPerYear)} ${perYearText(unprofitable)}` +
      `${isPlainDynamic(path) ? '' : ` ${againstBestText(analysis, path)}`}, ` +
      `bei ${formatEur(unprofitable.totalInvestment)} Investition` +
      (hasEnteredSubsidy(unprofitable)
        ? `, ${formatEur(investmentAfterSubsidy(unprofitable))} nach Förderung`
        : '') +
      ` (${unprofitable.battery.name}). ` +
      storageJudgementText(unprofitable, analysis.assumptions.horizonYears)
    : undefined

  if (annualTotal) {
    kpis.push(annualTotalKpi(annualTotal, note))
    return kpis
  }

  const positive = positiveWays(ways).filter(
    (way) => !(unprofitable && (way.id === 'controlled' || way.id === 'fixed_storage')),
  )
  if (positive.length === 0) {
    if (note) kpis[0] = { ...kpis[0]!, note }
    return kpis
  }

  const min = Math.min(...positive.map((way) => way.eur))
  const max = Math.max(...positive.map((way) => way.eur))
  const only = positive.length === 1 ? positive[0] : undefined

  kpis.push({
    id: 'possible_saving',
    value: min === max ? formatEur(max) : `${formatEur(min)} – ${formatEur(max)}`,
    caption: [
      'Mögliche Ersparnis',
      ways.ownContractEur !== undefined
        ? `${only === undefined ? 'je nach gewähltem Weg' : only.id === 'fixed_storage' ? 'mit einem Speicher' : only.id === 'controlled' ? 'mit gezielter Ladesteuerung' : 'durch einen Tarifwechsel'}${OWN_CONTRACT_BASIS}, im selben Zeitraum`
        : only === undefined
        ? 'je nach gewähltem Weg, im selben Zeitraum'
        : only.id === 'controlled'
          ? 'mit gezielter Ladesteuerung, im selben Zeitraum'
          : only.id === 'fixed_storage'
            ? 'mit einem Speicher im Festpreis, im selben Zeitraum'
          : only.id === 'comparison_tariff'
            ? 'mit dem von Ihnen gefundenen Tarif, im selben Zeitraum'
            : 'durch einen Tarifwechsel, im selben Zeitraum',
    ],
    ...(note ? { note } : {}),
    tone: 'accent',
  })
  return kpis
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Der Fliesstext-Absatz
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Was der Kunde hat — aus den tatsächlich erfassten Angaben gebildet, Baustein für Baustein.
 *
 * ⚠ `hasPv === undefined` IST NICHT `false`: der Wizard-Entwurf kennt „nein" und „dazu wurde nichts
 * gefragt" getrennt (`readPvDraft`). Auf `false` gerundet stünde im Report eine Aussage über den
 * Kunden, die niemand gemacht hat — der Satz schweigt dann über die PV-Seite, statt sie zu
 * verneinen. Für den Speicher gibt es diese Unterscheidung nicht: ohne `existingBatteryAnalysis`
 * hat die Engine ohne Bestandsanlage gerechnet, und das IST die Aussage.
 */
function equipmentSentence(
  battery: BatteryCandidate | undefined,
  hasPv: boolean | undefined,
  pvStage: PvStage | undefined,
  pvPeakPowerKwp: number | undefined,
): string {
  const have: string[] = []
  const lack: string[] = []

  if (battery) have.push(`eine Batterie (${formatKwh1(battery.usableCapacityKwh)})`)
  else lack.push('keinen Batteriespeicher')

  const pvLabel =
    pvPeakPowerKwp === undefined ? 'eine PV-Anlage' : `eine PV-Anlage (${formatKwp(pvPeakPowerKwp)})`

  /*
   * ⚠ EINE GEPLANTE ANLAGE GEHÖRT IN KEINE DER BEIDEN LISTEN. „Sie haben bereits" wäre falsch (sie
   * steht noch nicht), „Sie haben noch keine" ebenso (sie ist bestellt, und die Rechnung darunter
   * setzt sie bereits voraus). Sie bekommt deshalb einen eigenen Satz, der beides sagt — dass es
   * sie noch nicht gibt UND dass sie in den Zahlen schon steckt.
   */
  const planned = hasPv === true && pvStage === 'planned'
  if (hasPv === true && !planned) have.push(pvLabel)
  else if (hasPv === false) lack.push('keine PV-Anlage')

  const base =
    have.length > 0 && lack.length > 0
      ? `Sie haben bereits ${have.join(' und ')}, aber noch ${lack.join(' und ')}.`
      : have.length > 0
        ? `Sie haben bereits ${have.join(' und ')}.`
        : lack.length === 2
          ? 'Sie haben bislang weder einen Batteriespeicher noch eine PV-Anlage.'
          : `Sie haben bislang ${lack[0]}.`

  return planned ? `${base} ${pvLabel[0]!.toUpperCase()}${pvLabel.slice(1)} ist geplant.` : base
}

/** Wie der Weg „aWATTar mit Steuerung" heisst — mit Bestandsanlage steuert er IHREN Speicher. */
function controlledWay(hasBattery: boolean): string {
  return (
    'ein Tarif mit stündlich wechselndem Preis, kombiniert mit gezielter Ladesteuerung ' +
    (hasBattery ? 'Ihres Speichers' : 'eines Speichers')
  )
}

const SWITCH_WAY = 'ein einfacher Tarifwechsel ohne jede Umstellung'

/** Wie ein einzelner Weg im Fliesstext heisst. */
function wayPhrase(way: SummaryWay, ways: SummaryWays, hasBattery: boolean): string {
  if (way.id === 'controlled') return controlledWay(hasBattery)
  if (way.id === 'fixed_storage') {
    if (ways.ownContractEur !== undefined) return 'ein Speicher zum neuen Preis Ihres eigenen Vertrags'
    return ways.fixedStorageSide === 'own'
      ? 'ein Speicher in Ihrem heutigen Tarif'
      : `der von Ihnen gefundene Tarif${ways.comparisonSupplier ? ` (${ways.comparisonSupplier})` : ''} zusammen mit einem Speicher`
  }
  if (way.id === 'comparison_tariff') {
    return ways.comparisonSupplier
      ? `ein Wechsel zu dem von Ihnen gefundenen Tarif (${ways.comparisonSupplier})`
      : 'ein Wechsel zu dem von Ihnen gefundenen Tarif'
  }
  return SWITCH_WAY
}

const COUNT_WORD = ['keinen', 'einen', 'zwei', 'drei', 'vier', 'fünf'] as const

const SEASONAL_SWITCH_WAY = 'ein zweimal jährlicher Wechsel zwischen den Tarifen'

/**
 * Zählt den Wechsel-Weg mit, wenn er gegenüber heute senkt. Er bleibt ausserhalb von `ways.ways`,
 * damit Ersparnis-Spanne und Vorschlag ihn nie als Kandidaten sehen.
 */
function seasonalSwitchSaves(analysis: PdfReportAnalysis, ways: SummaryWays): boolean {
  const plan = analysis.tariffSwitchPlan
  return (
    plan?.status === 'ok' &&
    switchPlanStageOf(plan) === 'weg' &&
    plan.bestSwitch.annualEur < ways.costTodayEur
  )
}

/**
 * Welche Wege es gibt — und, wo einer nicht trägt, warum nicht.
 *
 * ⚠ GEZÄHLT WIRD, WAS TATSÄCHLICH SENKT. Ein Weg mit negativer Ersparnis ist kein Weg zur
 * Kostensenkung, sondern ein teurerer Tarif; ihn mitzuzählen machte aus „zwei Wege" eine Angabe,
 * die die Spanne daneben nicht deckt.
 *
 * ⚠ Die ZAHL im Satz kommt aus `positive.length` und ist nirgends ausgeschrieben — seit der
 * D7-Revision können es bis zu drei sein (Weg 2 kommt dazu, wenn der Kunde einen Vergleichstarif
 * angegeben hat), und ein Literal liefe beim nächsten Weg still daneben.
 */
function waysSentence(ways: SummaryWays, hasBattery: boolean, seasonalSaves = false): string {
  if (ways.ownContractEur === undefined) return measuresSentence(ways, hasBattery, seasonalSaves)
  return (
    `Ihr laufender Vertrag bekommt einen neuen Preis: ${ways.ownContractName}. Das kommt ohne ` +
    'Ihr Zutun; alle Ersparnisse sind deshalb gegenüber diesem neuen Preis gerechnet. ' +
    measuresSentence(ways, hasBattery, seasonalSaves)
  )
}

function measuresSentence(ways: SummaryWays, hasBattery: boolean, seasonalSaves: boolean): string {
  // Bezugsgrösse im Satz: der heutige Tarif, beim eigenen Vertrag dessen neuer Preis.
  const own = ways.ownContractEur !== undefined
  const positive = positiveWays(ways)
  const phrases = positive.map((way) => wayPhrase(way, ways, hasBattery))
  if (seasonalSaves) {
    // Dieselbe Reihenfolge wie im Kapitel: vor der Ladesteuerung.
    const controlled = positive.findIndex((way) => way.id === 'controlled')
    phrases.splice(controlled === -1 ? phrases.length : controlled, 0, SEASONAL_SWITCH_WAY)
  }

  if (phrases.length >= 2) {
    return (
      `Es gibt ${COUNT_WORD[phrases.length] ?? String(phrases.length)} unterschiedlich ` +
      `aufwändige Wege, Ihre Stromkosten zu senken: ${phrases.slice(0, -1).join(', ')} oder ` +
      `${phrases[phrases.length - 1]} — alle weiter hinten im Detail erklärt.`
    )
  }
  /* K3b-2: Ohne Speicher wurde Weg 4 gar nicht gerechnet (`controlVariant === null`). Die beiden
     Sätze unten sprechen sonst über eine Ladesteuerung, zu der in diesem Report keine Zahl steht. */
  const hasControlled = ways.controlVariant !== null
  const only = positive[0]
  if (phrases.length === 1) {
    const rest = !only
      ? ''
      : only.id === 'controlled'
        ? ` Ein reiner Tarifwechsel ohne Steuerung käme Sie in Ihrem Fall teurer als ${own ? OWN_CONTRACT_NEW_PRICE : 'Ihr heutiger Tarif'}.`
        : hasControlled
          ? ' Die zusätzliche Ladesteuerung bringt in Ihrem Fall nichts darüber hinaus.'
          : ''
    return (
      `Es gibt genau einen Weg, Ihre Stromkosten zu senken: ${phrases[0]} — weiter hinten im ` +
      `Detail erklärt.${rest}`
    )
  }
  return hasControlled
    ? 'Keiner der geprüften Tarifwege hätte Ihre Stromkosten im gemessenen Zeitraum gesenkt: weder ' +
      'ein reiner Wechsel zu einem Börsenpreis-Tarif noch derselbe Tarif mit gezielter ' +
      `Ladesteuerung wäre günstiger gewesen als ${own ? OWN_CONTRACT_NEW_PRICE : 'Ihr heutiger'}. Die Zahlen dazu stehen weiter hinten.`
    : 'Keiner der geprüften Tarifwege hätte Ihre Stromkosten im gemessenen Zeitraum gesenkt: auch ' +
      `ein Wechsel zu einem Börsenpreis-Tarif wäre nicht günstiger gewesen als ${own ? OWN_CONTRACT_NEW_PRICE : 'Ihr heutiger'}. ` +
      'Die Zahlen dazu stehen weiter hinten.'
}

/**
 * Der Absatz bei unbekanntem Liefertarif: was gerechnet ist (absolute Kosten), was fehlt (der
 * heutige Tarif) und wie es nachzuholen ist. Das Speicher-Urteil wird zitiert, nicht neu gefasst.
 */
function unknownTariffOverview(analysis: PdfReportAnalysis, ways: UnknownTariffWays): ReportText {
  const existing = analysis.existingBatteryAnalysis != null
  const controlled =
    ways.controlledEur === null
      ? '.'
      : existing
        ? ' — einmal ohne Steuerung und einmal mit gezielter Ladesteuerung Ihres Speichers.'
        : ` — einmal ${analysis.costsIncludePlannedPv ? 'mit der geplanten PV ohne Speicher' : 'so, wie Sie heute Strom beziehen'}, und einmal mit einem Speicher, der gezielt in den günstigen Stunden lädt.`
  const baseline = ways.baseline
    ? isOwnContract(analysis)
      ? ` Zum neuen Preis Ihres eigenen Vertrags hätte Ihr Strom im selben Zeitraum ${formatEur(ways.baseline.eur)} gekostet; was die Wege gegenüber ihm sparen, steht weiter hinten.`
      : ` Der von Ihnen gefundene Tarif${ways.baseline.supplier ? ` (${ways.baseline.supplier})` : ''} hätte im selben Zeitraum ${formatEur(ways.baseline.eur)} gekostet; was die Wege gegenüber ihm sparen, steht weiter hinten.`
    : ''
  const verdict = recommendationVerdictOf(analysis)
  const primary = primaryEntryOf(analysis)
  const peakPart: ReportText =
    primary && demandSavingShown(primary)
      ? t` ${peakSubject(primary)} ist in diesen Zahlen nicht enthalten: sie hängt am ${peakDriver(primary)} Ihres Netzbetreibers und nicht am Stromvertrag${ref(
          block('recommendation'),
          `, und was ein Speicher dabei leistet, steht ${REF_PLACE}`,
          '',
        )}.`
      : ''

  /* Dieselbe Bedingung wie Gerätekapitel und Vorschlag: bei „Derzeit nicht" keine Kaufaussage. */
  const storage: ReportText = catalogVerdictIsNo(analysis)
    ? t` ${ref(
        block('catalog_alternatives'),
        `Ein Speicher ist derzeit nicht wirtschaftlich — die Antwort samt Begründung steht ${REF_PLACE}.`,
        'Ein Speicher ist derzeit nicht wirtschaftlich.',
      )}`
    : verdict
      ? t` ${verdict}${ref(block('recommendation'), ` Die Einzelheiten zum Gerät stehen ${REF_PLACE}.`, '')}`
      : ''

  return t`Ihren heutigen Stromtarif kennen wir nicht, weil uns Ihre Stromrechnung nicht vorliegt. Die Zahlen oben sind deshalb keine Ersparnis, sondern Ihre Stromkosten mit einem Börsenpreis-Tarif (${dynamicTariffOf(analysis).name})${controlled}${baseline} Den Vergleich mit Ihrem heutigen Tarif rechnen wir nach, sobald Sie uns Ihre Stromrechnung nachreichen.${storage}${peakPart}`
}

/** Subjekt des Weg-5-Satzes — mit Netzentgelt-Stufen umfasst die Zahl Leistung UND Stufe. */
const peakSubject = (entry: BatteryResultEntry): string =>
  entry.networkTier
    ? 'Die Netzentgelt-Ersparnis aus Leistung und Stufe'
    : 'Die Kappung Ihrer Lastspitzen'
const peakDriver = (entry: BatteryResultEntry): string =>
  entry.networkTier ? 'Netzentgelt' : 'Leistungspreis'

/**
 * Der eine Absatz der Zusammenfassung.
 *
 * ⚠ ER IST DER ORT, AN DEM DIE SPITZENKAPPUNG GENANNT WIRD. Sie steht bewusst nicht in der Spanne
 * darüber (s. `summaryWaysOf`) — verschwiege der Absatz sie ganz, führte der Report bei einem
 * Gewerbekunden eine Zahl mit der Überschrift „Mögliche Ersparnis", die seinen grössten Hebel
 * auslässt. Der Satz entsteht nur, wo der Speicher den abgerechneten Leistungswert wirklich senkt.
 */
export function buildOverview(
  analysis: PdfReportAnalysis,
  input: SummaryInput,
  annualTotal: SummaryAnnualTotal | null = null,
): ReportText {
  const existing = analysis.existingBatteryAnalysis
  const equipment = equipmentSentence(
    existing?.entry.battery,
    input.hasPv,
    input.pvStage,
    input.pvPeakPowerKwp,
  )
  const ways = summaryWaysOf(analysis)

  /*
   * ── K3b-2: DER HINWEIS STEHT IM ERSTEN KAPITEL, WEIL DAS IMMER GERENDERT WIRD ───────────────
   * Er erklärt, warum weiter hinten ganze Kapitel fehlen. Ein eigener Baustein wäre dafür der
   * falsche Ort: ein Baustein kann abgewählt werden (Baukasten C), und dann stünde die Lücke
   * unerklärt da.
   */
  const noRecommendation: ReportText = analysis.noRecommendationReason
    ? ' Einen Speichervorschlag enthält dieser Report nicht: für Ihre Kundenkategorie ist derzeit ' +
      'kein Speicher freigegeben, und ein Beispielgerät wäre eine Empfehlung ohne Grundlage.'
    : ''

  const unknown = unknownTariffWaysOf(analysis)
  if (unknown) return t`${equipment} ${unknownTariffOverview(analysis, unknown)}${noRecommendation}`

  if (!ways && ownTariffCostTodayOf(analysis)) {
    const annualPart: ReportText = summaryExplainsAnnualTotal(analysis, annualTotal)
      ? ' Die Gesamtzahl oben ist ein Jahreswert.'
      : ''
    return t`${equipment} ${NO_DYNAMIC_TARIFF_TERMS_NOTE}${ref(
      block('recommendation'),
      ` Was ein Speicher dabei bringt, steht ${REF_PLACE}.`,
      '',
    )}${annualPart}${noRecommendation}`
  }

  if (!ways) {
    /* Der Grund steht als strukturierter Befund im Schlusskapitel — hier nur der Zeiger darauf. */
    return t`${equipment} Ob und wie sich Ihre Stromkosten über den Stromtarif senken lassen, liess sich für diesen Zeitraum nicht berechnen${ref(
      block('tariff_blocker'),
      ` — woran das liegt, steht ${REF_PLACE}`,
      '',
    )}.${noRecommendation}`
  }

  const primary = primaryEntryOf(analysis)
  const peakPart: ReportText = summaryExplainsAnnualTotal(analysis, annualTotal)
    ? ' Die Gesamtzahl oben ist ein Jahreswert. Wie sich die Werte ' +
      'im gemessenen Zeitraum zusammensetzen, steht in der Methodik.'
    : !annualTotal && primary && demandSavingShown(primary)
      ? t` ${peakSubject(primary)} ist in dieser Spanne nicht enthalten: sie hängt am ${peakDriver(primary)} Ihres Netzbetreibers und nicht am Stromvertrag${ref(
          block('recommendation'),
          `, und was Ihr Speicher dabei leistet, steht ${REF_PLACE}`,
          '',
        )}.`
      : ''

  // Im eigenen Festpreis senkt der Speicher oft nur die Spitzen — die zählt keiner der Wege oben mit.
  const fixedWay = measureWaysOf(ways).find((way) => way.id === 'fixed_storage')
  const fixedPeakPart =
    fixedWay && fixedWay.eur <= 0 && (recommendedEntryOf(analysis)?.netSavingOverHorizon ?? 0) > 0
      ? ` Der empfohlene Speicher senkt in ${ways.ownContractEur !== undefined ? 'Ihrem eigenen Vertrag' : 'Ihrem Festpreis'} stattdessen Ihre Lastspitzen.`
      : ''

  return t`${equipment} ${waysSentence(ways, existing != null, seasonalSwitchSaves(analysis, ways))}${fixedPeakPart}${peakPart}${noRecommendation}`
}

/**
 * Der Satz zur PV-Anlage.
 *
 * ⚠ ER HÄNGT AN DER ANGABE DES KUNDEN, NICHT AM BEFUND. Dass eine PV-Anlage da ist, ändert die
 * Lesart aller drei Kostenreihen — sie sind auf dem Netzbezug NACH Eigenverbrauch gerechnet. Der
 * zweite Halbsatz kommt nur dazu, wenn es den Befund wirklich gibt; ohne ihn versprächen wir ein
 * Kapitel, in dem nichts steht.
 */
export function buildPvPointer(
  hasPv: boolean | undefined,
  pvStage: PvStage | undefined,
  /**
   * Gibt es das Kapitel „Ihre PV-Anlage"? Entscheidet AUSSCHLIESSLICH, WOHIN der Befund-Halbsatz
   * zeigt — ob es ihn gibt, hängt weiterhin am Befund selbst (s. unten).
   */
  pvChapterPresent = false,
  gridProfileContainsPv = false,
  /** Modus `measured_peaks`: bei den Lastspitzen ist die geplante PV nicht angerechnet. */
  peaksMeasured = false,
): ReportText | null {
  if (hasPv !== true) return null

  /*
   * ⚠ ZWEI SÄTZE, WEIL DIE ZAHLEN VERSCHIEDEN ZUSTANDE KOMMEN. Bei einer BESTEHENDEN Anlage steckt
   * die Erzeugung im gemessenen Netzbezug; bei einer GEPLANTEN ist sie aus Standort und
   * Anlagendaten geschätzt und vom Lastgang abgezogen worden. Denselben Satz über beide zu
   * schreiben hiesse, eine Schätzung als Messung auszugeben — und zwar an der Stelle, die die
   * Lesart ALLER Kostenreihen setzt.
   */
  if (pvStage === 'planned' && peaksMeasured) {
    return t`Ihre geplante PV-Anlage ist bei den Energiekosten bereits berücksichtigt: ihre Erzeugung ist aus Standort und Anlagendaten geschätzt und vom gemessenen Netzbezug abgezogen — sie senkt Ihre Energiekosten in allen Wegen, aber nicht gleich stark: Eine selbst erzeugte Kilowattstunde spart im Fixtarif den vollen Arbeitspreis, bei einem Börsenpreis-Tarif nur den Börsenpreis der jeweiligen Stunde. Der Abstand zwischen den Tarifen verändert sich dadurch. Bei den Lastspitzen ist sie vorsichtshalber nicht angerechnet: dort gilt der gemessene Lastgang.`
  }
  if (pvStage === 'planned') {
    return t`Ihre geplante PV-Anlage ist in diesen Zahlen bereits berücksichtigt: ihre Erzeugung ist aus Standort und Anlagendaten geschätzt und vom gemessenen Netzbezug abgezogen — sie senkt Ihre Kosten in allen Wegen, aber nicht gleich stark: Eine selbst erzeugte Kilowattstunde spart im Fixtarif den vollen Arbeitspreis, bei einem Börsenpreis-Tarif nur den Börsenpreis der jeweiligen Stunde. Der Abstand zwischen den Tarifen verändert sich dadurch.`
  }

  /*
   * ⚠ ZWEI MÖGLICHE ZIELE, UND DAS IST KEINE DOPPELUNG DES SATZES. Gibt es das Kapitel „Ihre
   * PV-Anlage", steht der Befund dort — samt dem, was er kostet und was er NICHT sagt; sonst ist
   * der Hinweis im Schlusskapitel die einzige Stelle. Ein fest auf `pv_outage` verdrahteter
   * Verweis schickte den Leser an der ausführlichen Fassung vorbei.
   *
   * ⚠ OB ES DEN HALBSATZ GIBT, entscheidet weiterhin das ZIEL und nicht diese Bedingung: beide
   * Bausteine entstehen nur mit auffälligem Monat, und ohne einen fällt der Verweis samt Satzteil
   * auf seine leere Fassung. Das Kapitel gibt es auch ohne Befund — ein an ihm hängender Satz
   * kündigte dann einen an, den niemand findet.
   */
  const finding = pvChapterPresent ? block('pv_value_finding') : block('pv_outage')
  const findingRef = ref(
    finding,
    ` Zu ihrer Erzeugung gibt es ausserdem einen Befund, der unabhängig von der Tarifwahl gilt — er steht ${REF_PLACE}.`,
    '',
  )

  // Nur gesenkter Bezug gemessen: keine Aussage, wie die Anlage auf den Tarifwechsel wirkt.
  if (gridProfileContainsPv) {
    return t`Ihre bestehende PV-Anlage ist nur über den geringeren Netzbezug in den Zahlen enthalten; was sie einspeist und selbst verbraucht, ist nicht bekannt. Die Berechnung gilt für den Netzbezug.${findingRef}`
  }

  return t`Ihre PV-Anlage ist in diesen Zahlen bereits berücksichtigt: sie senkt Ihren Netzbezug und damit die Kosten aller Wege gleichermassen — an der Tarifwahl ändert sie nichts.${findingRef}`
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * „Ausserdem schon geklärt"
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/** Die stabile Kennung des Zusatzspeicher-Zeigers (s. `CANDIDATE_TABLE_ID`). */
export const ADDON_ID = 'addon'

/**
 * Lohnt sich ein ZUSÄTZLICHER Speicher?
 *
 * ⚠ NUR IM BESTANDSFALL. Ohne bestehende Anlage gibt es diese Frage nicht — dort ist der Kauf
 * EINES Speichers offen, und dazu sagt diese Seite bewusst nichts.
 *
 * ── ⚠ EIN ZEIGER UND KEINE ZWEITE FASSUNG ─────────────────────────────────────────────────────
 * Die Seite sagt, dass die Frage geklärt ist; die Antwort steht dort, wo ihre Begründung liegt
 * (Kurve, Tabelle bzw. Verdikt). Ein Satz, ein teal Kasten, ein Verweis.
 *
 * ⚠ DIE ZAHL DES POSITIVEN ZWEIGS HÄNGT AN DER KANDIDATENTABELLE, und zwar an ihrem tatsächlichen
 * Dastehen. Sie ist eine Jahresersparnis, deren Beleg — welches Gerät, was es kostet, was netto
 * bleibt — AUSSCHLIESSLICH in `table_candidates` steht. Ist die Tabelle abgewählt, stünde hier
 * sonst ein Betrag, den das Dokument nirgends aufschlüsselt.
 *
 * ⚠ Die Schwelle ist `netSavingOverHorizon > 0` und ausdrücklich NICHT `totalSavingPerYear > 0` —
 * dieselbe Bedingung wie im Bildschirm-Report und wie in `comparisonSelection`. Die schwächere
 * Fassung liess an einem realen Fall alle fünf Geräte als „positiv" durchgehen (€ 22–32 im Jahr bei
 * € 6.750 Investition).
 */
export function buildAddon(analysis: PdfReportAnalysis): SummaryStatement | null {
  const existing = analysis.existingBatteryAnalysis
  if (!existing) return null

  const best = existing.addonScenarios.filter((s) => s.netSavingOverHorizon > 0)[0]

  return {
    id: ADDON_ID,
    title: 'Ausserdem schon geklärt',
    /* Kein Betrag, keine Aufschlüsselung: beide stünden in einem Kasten, der auf sie verweist. */
    amount: null,
    rows: [],
    aside: true,
    body: best
      ? t`Ein zusätzlicher Batteriespeicher rechnet sich für Sie${ref(
          block(CANDIDATE_TABLE_ID),
          `: das bestgereihte Gerät bringt ${formatEur(best.totalSavingPerYear)} ${perYearText(
            best,
          )} zusätzlich, und ${REF_PLACE} steht, welches Gerät das ist und was es kostet`,
          '',
        )}.`
      : t`Ein zusätzlicher Batteriespeicher lohnt sich für Sie derzeit nicht${ref(
          block('addon_none'),
          ` — woran das liegt, steht ${REF_PLACE}`,
          '',
        )}.`,
  }
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Die vier Hinweise, die die Datengrundlage einschränken
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * ⚠ VIER BEDINGUNGEN, DIE VONEINANDER UNABHÄNGIG SIND — und genau so sind sie am Bildschirm
 * begründet. Sie sagen VERSCHIEDENES, und die Handlung, die daraus folgt, ist je eine andere:
 *
 *   • Teiljahr — es FEHLT ein Zeitraum. Abhilfe: ein anderes Abrechnungsmodell (oder mehr Monate).
 *   • Datenlücke — der Zeitraum sieht vollständig aus und hat trotzdem keine Substanz: die Slots
 *     existieren, ihre Werte sind linear aufgefüllt. Abhilfe: den vollständigen Lastgang anfordern.
 *   • Standardprofil — es gibt gar keine Messung des VERBRAUCHS. Abhilfe: echten Lastgang laden.
 *   • Geschätzte PV — es gibt keine Messung der ERZEUGUNG. Abhilfe: Lastgang MIT Einspeisung.
 *
 * ⚠ SIE STEHEN BEI DEN KOPFZAHLEN UND NICHT IM SCHLUSSKAPITEL. Sie schränken genau die Grundlage
 * ein, auf der die zwei Zahlen darüber beruhen — drei Seiten weiter hinten stünde die Einordnung
 * dort, wo sie niemand mehr mit der Zahl zusammenbringt (so schon der Bildschirm-Kommentar: „nicht
 * nur in der Datenqualitäts-Box, die beim Live-Test überscrollt wurde").
 *
 * ⚠ KEINE der Schwellen ist hier erfunden: `< 12` Monate und `startsWith('monthly')` stehen so in
 * `report.tsx`, die Lückengrenze ist die EINE Konstante `LARGE_GAP_SLOTS_THRESHOLD` (importiert,
 * nicht abgeschrieben), und `source === 'standard_profile'` ist dieselbe Eigenschaft, an der die
 * Engine die Spitzenkappung abschaltet (`peakShavingBlockers`).
 */

/**
 * Teiljahres-Datensatz unter einem monatsbasierten Abrechnungsmodell (§3.5).
 *
 * Der Hinweis erklärt die Hochrechnung und empfiehlt kein anderes Abrechnungsmodell — das legt der
 * Netzbetreiber fest, nicht der Kunde.
 */
export function buildPartialYearNotice(analysis: PdfReportAnalysis): ReportNotice | null {
  const { billingModel } = analysis.assumptions
  const { coveredMonths, coveredDays } = analysis.dataQuality
  if (billingModel === null || !billingModel.startsWith('monthly') || coveredMonths >= 12) {
    return null
  }
  /* Ohne Leistungspreis hat der Hinweis keinen Gegenstand: es gibt den Posten gar nicht. */
  if (!hasDemandChargeComponent(analysis.current)) return null

  return {
    id: 'partial_year',
    tone: 'warning',
    title: `Nur ${coveredMonths} von 12 Monaten mit Daten`,
    body:
      `Ihr Lastgang deckt ${coveredMonths} von 12 Monaten ab. Die Jahreszahlen sind daraus ` +
      `hochgerechnet: der Energie-Anteil nach Tagen (${coveredDays} von 365), der ` +
      `Leistungs-Anteil nach Monaten (${coveredMonths} von 12). Andere Jahreszeiten können ` +
      'andere Börsenpreise und andere Lastspitzen bringen — die Hochrechnung schreibt Ihre ' +
      'gemessenen Monate fort, sie ist keine Prognose.',
    list: null,
    hints: [],
  }
}

/**
 * Eine grosse zusammenhängende Datenlücke (§3.3).
 *
 * ⚠ Gemessen wird die LÄNGSTE zusammenhängende Lücke und nicht ihre Summe: 2.000 über das Jahr
 * verstreute Einzelslots sind eine Kleinigkeit, 2.000 am Stück sind drei Wochen ohne jede Messung.
 *
 * ⚠ Ein älteres archiviertes Ergebnis trägt das Feld nicht; `undefined > Schwelle` ist `false`, und
 * dann steht hier kein Hinweis statt eines Fehlers.
 *
 * ⚠ ER HÄNGT AN KEINEM TARIF — und deshalb braucht seine Folgerung zwei Fassungen: ein Anschluss
 * ohne Leistungsmessung kann die Lücke genauso reissen wie jeder andere, hat aber weder einen
 * abgerechneten Leistungswert noch eine Ersparnis daraus.
 */
export function buildLargeGapNotice(analysis: PdfReportAnalysis): ReportNotice | null {
  const slots = analysis.dataQuality.largestGapSlots
  if (!(slots > LARGE_GAP_SLOTS_THRESHOLD)) return null

  const days = Math.round(slots / 96)
  const consequence = hasDemandChargeComponent(analysis.current)
    ? `Eine Lastspitze, die in diesen ${days} Tagen aufgetreten ist, kann in keiner Zahl dieses ` +
      'Reports vorkommen: der abgerechnete Leistungswert und die daraus abgeleitete Ersparnis ' +
      'sind für diesen Datensatz eher zu niedrig als zu hoch.'
    : `Was in diesen ${days} Tagen tatsächlich verbraucht wurde, steckt deshalb in keiner Zahl ` +
      'dieses Reports — jede Ersparnis, die auf diesen Abschnitt entfällt, beruht auf einer ' +
      'Annahme und nicht auf einer Messung.'

  return {
    id: 'large_gap',
    tone: 'warning',
    title: `Grosse Datenlücke: ${days} Tage am Stück ohne Messwerte`,
    body:
      'Der Zeitraum ist zwar durchgehend abgedeckt, in diesem Abschnitt stammen die Werte aber ' +
      'nicht aus einer Messung — sie wurden linear zwischen dem letzten und dem nächsten bekannten ' +
      `Wert aufgefüllt. ${consequence}`,
    list: null,
    hints: [
      'Bitte den vollständigen Lastgang beim Netzbetreiber anfordern (Viertelstundenwerte ohne ' +
        'Lücke).',
    ],
  }
}

/**
 * Der Lastgang ist SYNTHETISCH (Delta 8 / 9b-1).
 *
 * ⚠ NEUTRALER Ton, nicht Warnung — wortgleich zum Bildschirm. Ein Standardprofil ist kein Mangel an
 * den Daten, sondern eine andere Art von Grundlage: für den Tarifvergleich reicht sie, für die
 * Leistungspreis-Dimension nicht.
 *
 * ⚠ ER LIEST ZWEIERLEI — die Herkunft des Lastgangs UND ob es einen Leistungspreis gibt. Beides ist
 * nötig, weil die Kombination die WAHRSCHEINLICHSTE ist: die Lastgang-Station bietet das
 * Standardprofil an, bevor die Rechnungs-Station `meteringVariant` überhaupt erhebt — ein privater
 * NE7-Anschluss läuft also regelmässig in genau diesen Fall.
 */
export function buildStandardProfileNotice(
  loadProfile: Pick<LoadProfile, 'source'>,
  current: PdfReportAnalysis['current'],
): ReportNotice | null {
  if (loadProfile.source !== 'standard_profile') return null

  const withLeistungspreis = hasDemandChargeComponent(current)

  return {
    id: 'standard_profile',
    tone: 'neutral',
    title: 'Auf Basis eines Standardlastprofils — keine gemessenen Werte',
    body:
      'Diese Analyse rechnet mit einem synthetischen Durchschnittsprofil, das aus Ihrer ' +
      'Jahresverbrauchs-Angabe gebildet wurde. Für den Tarifvergleich reicht das: dafür zählt, ' +
      'wann im Tagesverlauf Strom verbraucht wird. ' +
      (withLeistungspreis
        ? 'Die ausgewiesenen Leistungswerte sind dagegen die Spitzen dieser Durchschnittskurve ' +
          'und keine gemessene Lastspitze — eine Ersparnis beim Leistungspreis wird deshalb gar ' +
          'nicht erst ausgewiesen, statt sie zu schätzen.'
        : 'Über Ihre tatsächlichen Lastspitzen sagt diese Analyse dagegen nichts: eine ' +
          'Durchschnittskurve glättet sie, und gemessen wurde keine einzige.'),
    list: null,
    hints: [
      withLeistungspreis
        ? 'Für die Leistungspreis-Dimension: echten Lastgang hochladen (Viertelstundenwerte Ihres ' +
          'Netzbetreibers).'
        : /* Der Upload lohnt auch ohne Leistungspreis — er ändert Dispatch und Eigenverbrauch. */
          'Für eine gemessene Grundlage: echten Lastgang hochladen (Viertelstundenwerte Ihres ' +
          'Netzbetreibers).',
    ],
  }
}

/**
 * Die PV-Erzeugung ist GESCHÄTZT und nicht gemessen (B22b, Pflichtenheft §2.2 Punkt 1).
 *
 * ── ⚠ SEINE DATEN STEHEN NIRGENDS IM CONTRACT, UND DAS IST DER GRUND FÜR DAS EIGENE FELD ───────
 * Die Engine bekommt einen fertigen Lastgang, dem die geschätzte Erzeugung bereits abgezogen ist
 * (`applyEstimatedPv`, B22a) — WOMIT geschätzt wurde, erfährt sie nie. Standort, Nennleistung,
 * Wetterjahre und die für DIESE Anlage gemessene Streuung stehen ausschliesslich in
 * `PdfReportEstimatedPv`; der Wizard-Weg kennt davon nur einen Teil.
 *
 * ── ⚠ ER NENNT ZWEI UNSICHERHEITEN, NICHT EINE ────────────────────────────────────────────────
 * Die Jahresstreuung (± x %) aus der ECHTEN PVGIS-Antwort dieser Anlage — `spread === null` heisst
 * „keine Angabe" und nicht „Streuung 0" —, und den systematischen Aufschlag der Glättung über die
 * IMPORTIERTE Konstante. Ohne ihn läse sich das „±" wie eine symmetrische Unsicherheit.
 */
export function buildEstimatedPvNotice(
  summary: PdfReportEstimatedPv | undefined,
  /** Modus `measured_peaks`: die Lastspitzen sind gemessen, die Kappung ist gerechnet. */
  peaksMeasured = false,
): ReportNotice | null {
  if (!summary) return null

  const spread = summary.spread
  const arrays = summary.arrayCount > 1 ? `, aufgeteilt auf ${summary.arrayCount} Modulflächen` : ''
  const place = [summary.postalCode, summary.locationName].filter((v) => v !== null).join(' ')
  const plant =
    (summary.totalPeakPowerKwp === null
      ? 'Ihre Anlage'
      : formatKwp(summary.totalPeakPowerKwp)) + (place ? ` am Standort ${place}` : '')

  return {
    id: 'estimated_pv',
    tone: 'neutral',
    title: 'PV-Erzeugung geschätzt — nicht gemessen',
    body:
      'Was der Speicher aus Ihrem PV-Überschuss einspart, beruht in diesem Report auf einer ' +
      'geschätzten Erzeugungskurve. Sie stammt nicht aus Ihrer Anlage, sondern aus dem Mittel der Wetterjahre ' +
      `${summary.weatherYears.from}–${summary.weatherYears.to} des EU-Dienstes PVGIS für ` +
      `${plant}${arrays} — und wurde von Ihrem Verbrauch abgezogen.`,
    list: null,
    hints: [
      'Wie genau das ist: ' +
        (spread && spread.minKwh === undefined
          ? `Zwischen den Wetterjahren schwankt der Ertrag um ± ${formatPercent(spread.spreadPercent)} ` +
            `allein durch das Wetter, im Mittel sind es ${formatKwh(spread.meanKwh)} im Jahr.`
          : spread && spread.minKwh !== undefined && spread.maxKwh !== undefined
          ? `Die zehn Wetterjahre liegen zwischen ${formatKwh(spread.minKwh)} und ` +
            `${formatKwh(spread.maxKwh)} im Jahr, im Mittel ${formatKwh(spread.meanKwh)} — also ` +
            `± ${formatPercent(spread.spreadPercent)} allein durch das Wetter.`
          : 'Die Streuung zwischen den Wetterjahren liegt in der Grössenordnung einiger Prozent.') +
        ' Dazu kommt ein systematischer Aufschlag: ein Mehrjahres-Mittel ist glatter als jedes ' +
        'einzelne Jahr, und eine glattere Erzeugung wird seltener eingespeist. Gemessen fällt die ' +
        'Ersparnis aus dem PV-Überschuss dadurch rund ' +
        `${formatPercent(PV_TEN_YEAR_SMOOTHING_OPTIMISM_PERCENT)} höher aus als beim Mittel der ` +
        'einzeln gerechneten Jahre — die Schätzung ist also eher etwas zu optimistisch als zu ' +
        'vorsichtig.',
      (peaksMeasured
        ? 'Die Lastspitzen stammen aus dem gemessenen Lastgang; die geplante PV ist dort ' +
          'vorsichtshalber nicht angerechnet.'
        : 'Weil damit auch jede Lastspitze zur Hälfte geschätzt ist, weist der Report keine ' +
          'Leistungspreis-Ersparnis aus.') +
        ' Für eine gemessene Aussage: Lastgang mit Einspeisung beim ' +
        'Netzbetreiber anfordern (Viertelstundenwerte, Bezug und Einspeisung).',
    ],
  }
}

/**
 * Die vier Hinweise in der Reihenfolge des Bildschirms.
 *
 * ⚠ Die Reihenfolge ist übernommen und nicht neu gewählt: zuerst die Herkunft der Daten (woraus der
 * Verbrauch stammt, dann woraus die Erzeugung stammt), danach die zwei Mängel am Umfang.
 */
function buildNotices(input: SummaryInput): ReportNotice[] {
  return [
    buildStandardProfileNotice(input.loadProfile, input.analysis.current),
    buildEstimatedPvNotice(input.estimatedPv, peaksAreMeasured(input.analysis)),
    buildPartialYearNotice(input.analysis),
    buildLargeGapNotice(input.analysis),
  ].filter((n): n is ReportNotice => n !== null)
}

/**
 * Die ganze Seite.
 *
 * ⚠ `context` ist optional: fehlt er (Tests, der Prüfstand), bildet diese Funktion die
 * Zwischenwerte wie bisher selbst. Das Ergebnis ist dasselbe, es entsteht nur an einem anderen Ort.
 */
export function buildReportSummary(
  input: SummaryInput,
  context?: ReportBuildContext,
): ReportSummary {
  const analysis = input.analysis
  const ways = summaryWaysOf(analysis)
  const unknownWays = unknownTariffWaysOf(analysis)
  const ownTariff = ownTariffCostTodayOf(analysis)
  /* ⚠ `context ? … : …` statt `??` — `primaryEntry` ist selbst gültig `undefined`. */
  const entry = context ? context.primaryEntry : primaryEntryOf(analysis)
  const annualTotal = summaryAnnualTotalOf(analysis, context?.executiveSummary)
  const costYear = summaryCostTodayYearOf(input, context?.executiveSummary)
  const costs =
    context?.costs && context.executiveSummary
      ? {
          ...context.costs,
          basis: context.executiveSummary.header.basis,
          measuredDays: context.executiveSummary.header.measuredDays,
        }
      : null

  const switchReview = seasonalSwitchReviewOf(analysis, input)

  return {
    ...(switchReview ? { switchReview } : {}),
    kpis: ways
      ? withContractNote(
          buildSummaryKpis(
            analysis,
            ways,
            input.gridProfileContainsPv === true,
            annualTotal,
            costYear,
            costs,
          ),
          contractNoteOf(analysis, ways, context?.executiveSummary),
        )
      : unknownWays
        ? buildUnknownTariffKpis(analysis, unknownWays)
        : ownTariff
          ? buildSummaryKpis(
              analysis,
              { ...ownTariff, ways: [], controlVariant: null, comparisonSupplier: null },
              input.gridProfileContainsPv === true,
              annualTotal,
              costYear,
              costs,
            )
          : [],
    notices: buildNotices(input),
    overview: buildOverview(analysis, input, annualTotal),
    /* ⚠ `context ? … : …` wie bei `entry` darüber — der Prüfstand fährt ohne Kontext. */
    pvPointer: buildPvPointer(
      input.hasPv,
      input.pvStage,
      context ? context.hasPvValue : hasPvValueChapter(analysis),
      input.gridProfileContainsPv === true,
      peaksAreMeasured(analysis),
    ),
    /*
     * Ohne einen einzigen durchgerechneten Kandidaten gibt es auch die Zusatzspeicher-Frage nicht.
     * Der Fall entsteht mit dem heutigen Katalog nicht (er ist nie leer); die Seite behandelt ihn
     * trotzdem, weil eine Zusammenfassung, die bei leerem Katalog wirft, den ganzen Report kostet.
     */
    statements: entry ? [buildAddon(analysis)].filter((s): s is SummaryStatement => s !== null) : [],
  }
}
