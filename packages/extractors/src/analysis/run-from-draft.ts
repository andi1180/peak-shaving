import 'server-only'

import {
  AnalysisRefusedError,
  computeAnalysis,
  detectPvOutageMonths,
  evaluationPeriodOf,
  loadInPeriod,
  mapDraftToExistingBatteryInput,
  mapDraftToTariffParams,
  parseLoadProfile,
  parsePvProfile,
  pvGeneratorEligibility,
  readingsInPeriod,
  utcMsToLocalFields,
  type CalculatorPayload,
  type ComputeAnalysisOptions,
  type DataQuality,
  type DraftTariffMappingOptions,
  type ParsedPv,
  type PvOutageMonth,
} from 'engine'
import {
  analysisWindow,
  annualBasisApplies,
  COUNTRY_DISPLAY,
  annualScenarioCarriesChapter,
  DRAFT_ANALYSIS_HORIZON_YEARS,
  findUnsupportedAnalysisDraftKeys,
  gridProfileContainsPv,
  gridTariffRowsHaveTiers,
  hasMeteringVariant,
  NETZBETREIBER_DRAFT_KEY,
  parseErrorMessage,
  parseNetzebeneDraftValue,
  pinRatesToDate,
  RATES_AS_OF_DRAFT_KEY,
  ratesAsOfGaps,
  readDraftRatesAsOf,
  demandPriceOfGridTariffRow,
  findGridTariffRow,
  PV_GENERATED_DRAFT_KEYS,
  PV_GENERATED_PROFILE_SOURCE,
  PV_UPLOAD_DRAFT_KEYS,
  pvIsInLoadProfile,
  readDraftFinancialParams,
  readDraftEstimatedPvPeakMode,
  readDraftPlannedPvTax,
  readDraftPvInvestmentEurNet,
  readDraftPvSubsidyEurNet,
  readDraftHorizonYears,
  readPvStage,
  tariffWayCosts,
  type AnalysisResult,
  type AnalysisWindow,
  type AnnualScenario,
  type BatteryCandidate,
  type BatteryCatalogCategory,
  type Country,
  type IntervalFileKind,
  type LoadProfile,
  type MeasuredPeriod,
  type MonthlyCostComparison,
  type RatesAsOfGap,
  type RatesAsOfInfo,
  type TariffPricingInputs,
} from 'shared'

import { MAX_LOAD_PROFILE_FILE_BYTES } from '../load-profile/limits'
import {
  coupleGeneratedPvSeries,
  readGeneratedPvSeries,
} from '../pv-reference/generated-series-read'
import { buildAnnualScenario } from './annual-scenario'
import { combineLoadWithExportReports } from './export-reports'
import { buildPlannedPvValue } from './planned-pv-value'
import { buildPvValueScenario } from './pv-value'

/**
 * D3, Baustein 1 — DER ERSTE ENGINE-LAUF AUS DEM WIZARD-ENTWURF.
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ DER HÄRTESTE BEFUND DES DELTAS: ES GAB KEINE STELLE IM REPO, DIE DAS TUT
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Der Wizard erhebt seit B24 Lastgang, Rechnung, Batterie, PV und Tarif — und nichts davon hat je
 * gerechnet. Zwei Hindernisse standen dazwischen, und diese Datei räumt beide aus:
 *
 *   1. DIE VIERTELSTUNDENWERTE STEHEN IN KEINER DATENBANKSPALTE. Gespeichert sind nur Metadaten
 *      (Intervall, Zeitraum, Lücken); die Rohdatei liegt unverarbeitet in
 *      `platform.project_documents`. Ein Lauf muss sie zur LAUFZEIT erneut lesen und parsen.
 *   2. `billingModel` schreibt keine Station — der Vorgabewert dafür steht in `mapDraftToTariffParams`.
 *
 * ── ⚠ ES ENTSTEHT KEINE ZWEITE RECHNUNG ───────────────────────────────────────────────────────
 * Gerechnet wird mit dem UNVERÄNDERTEN `computeAnalysis` (Prinzip 2: ein Dispatch, eine ehrliche
 * Zahl). Diese Datei beschafft die Eingaben und setzt den Payload zusammen — sie rechnet keine
 * einzige Zahl selbst. Was der Rechner in `apps/website` bekommt und was hier herauskommt, ist
 * dieselbe Kette in derselben Reihenfolge.
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ WARUM DIE AUSSENWELT ALS PARAMETER HEREINKOMMT (und die Aufgabenstellung hier abweicht)
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Der Auftrag nannte `runAnalysisFromMeteringPointDraft(meteringPointId)` und „lädt Entwurf, lädt
 * Rohdatei aus Storage". Beides geschieht — aber über PORTS, nicht über einen harten Import. Der
 * Grund ist derselbe, der schon bei `checkPvGeneratorEligibility` gemessen wurde und dort
 * ausführlich steht: die Leser (`list_metering_points`, `readProjectDocument`) liegen in
 * `apps/web` und ziehen `@supabase/ssr` und `next/headers`; `packages/extractors` hängt an
 * `@anthropic-ai/sdk`, `engine`, `server-only` und `shared` — ein Paket importiert keine App, und
 * `apps/website` zöge diese Abhängigkeit sonst mit hinein. Das Delta verlangt die Injektion
 * ausserdem ausdrücklich („Die Storage-Lesefunktion wird injiziert").
 *
 * ⚠ DIE ZUSAGE, AUF DIE ES ANKOMMT, BLEIBT DAVON UNBERÜHRT: die bis zu 35.040 Messwerte entstehen
 * HIER und enden HIER. Heraus kommt ein `AnalysisResult` — dieselbe Grenze wie beim Lastgang-Leser
 * und beim Standardprofil-Erzeuger nebenan.
 */

/** Was dieser Lauf von einem Zählpunkt braucht — der Ausschnitt aus `list_metering_points`. */
export type MeteringPointAnalysisSource = {
  /** Der rohe Entwurf (`platform.metering_points.draft`). */
  draft: Record<string, unknown>
  /**
   * Die Kennung der hochgeladenen LASTGANG-Datei — `null` bei einem erzeugten Standardprofil und
   * ohne Lastgang. Sie steht im Zählpunkt, nicht im Entwurf (Spalte `source_document_id`).
   */
  sourceDocumentId: string | null
}

/** Eine Datei aus der Projekt-Ablage — der Ausschnitt aus `readProjectDocument`. */
export type ProjectDocumentFile = {
  bytes: ArrayBuffer
  /**
   * Der Name, unter dem die Datei abgelegt wurde. Er entscheidet über CSV gegen XLSX und wandert
   * als `load.fileName` in den Payload (Report/Bündel lesen ihn, die Rechnung nie).
   */
  filename: string
}

/**
 * Die Aussenwelt dieses Laufs. Beide Ports antworten mit `null` für „gibt es nicht (mehr)" — ein
 * LESEFEHLER gehört dagegen geworfen: als `null` durchgereicht behauptete ein Ausfall eine
 * Fehlanzeige, und der Lauf bräche mit der falschen Begründung ab.
 */
export type MeteringPointAnalysisPorts = {
  readMeteringPoint: (meteringPointId: string) => Promise<MeteringPointAnalysisSource | null>
  /**
   * K3c — der Speicherkatalog als WERT, vom Aufrufer EINMAL geladen (K3a-Loader). Erstlauf und
   * Jahres-Hochrechnung rechnen damit gegen denselben Stand. Leer ist gültig (K3b-2: Analyse ohne
   * Speichervorschlag); einen Rückfall auf einen festen Katalog gibt es nicht.
   */
  batteryCatalog: BatteryCandidate[]
  readDocument: (documentId: string) => Promise<ProjectDocumentFile | null>
  /**
   * Die zwei Preisseiten des Drei-Wege-Vergleichs (Delta 4/15) — OPTIONAL, und das ist die Aussage.
   *
   * ── ⚠ NICHT GESETZT HEISST „NICHT ANGEFORDERT", NICHT „NICHT LESBAR" ────────────────────────
   * Ohne diesen Port bleibt `payload.tariffPricing` `undefined`, und `computeAnalysis` rechnet
   * unverändert mit dem statischen Fenster-Schema (s. `TariffPricingInputs`: das Vorhandensein des
   * Objekts IST die Anforderung). Ein leeres Objekt statt `undefined` einzusetzen wäre etwas
   * anderes — es hiesse „angefordert, aber beide Seiten nicht lesbar" und kennzeichnete den Hebel
   * im Report als nicht berechenbar, obwohl ihn niemand verlangt hat. Bestehende Aufrufer ohne
   * diesen Port (Prüfstand, Tests) behalten damit Wort für Wort ihr bisheriges Verhalten.
   *
   * ⚠ DER PORT WIRFT NICHT FÜR EINE EINZELNE SEITE. Scheitert eine der beiden Abfragen, gehört an
   * ihre Stelle `null` — der Hebel ist dann nicht berechenbar, Peak Shaving und Eigenverbrauch
   * sind es weiterhin. Ein geworfener Fehler brächte die ganze Analyse zu Fall, weil eine
   * Vergleichsseite fehlt.
   */
  fetchTariffPricing?: (request: TariffPricingRequest) => Promise<TariffPricingInputs>
}

/**
 * Wonach der Lauf die Preisseiten fragt — alles aus dem Entwurf und dem GERECHNETEN Lastgang
 * abgeleitet, damit der Port selbst nichts mehr zu entscheiden hat.
 *
 * `operatorId`/`netzebene` sind `null`, solange der Entwurf sie nicht (brauchbar) trägt: ohne
 * Netzbetreiber gibt es keine Tarifzeile, und eine Abfrage mit erfundenen Parametern lieferte
 * entweder nichts oder — schlimmer — die Zeile eines fremden Betreibers.
 */
export type TariffPricingRequest = {
  operatorId: string | null
  netzebene: number | null
  /** `null` bei Netzebenen ohne Varianten (NE 3–6) — dort wird auf `IS NULL` gefiltert. */
  meteringVariant: string | null
  /** Der Zeitraum des Lastgangs (Delta 15 Regel A), beide Grenzen inklusiv. */
  window: AnalysisWindow
  /** Für den Aufschlag auf das Abfrage-Ende der Marktpreise — s. `readSpotPricesForAnalysis`. */
  intervalMinutes: number
  /**
   * Gewählter Tarifstand (`YYYY-MM-DD`): gesetzt, liefert der Port die Netzentgelt-Zeile und die
   * Abgaben DIESES Tages; Marktpreise weiter für `window`.
   */
  ratesAsOf?: string
}

/**
 * Was ein Lauf hinterlässt.
 *
 * ⚠ DER LASTGANG STEHT NEBEN DEM ERGEBNIS, WEIL ER NICHT DARIN VORKOMMT. `AnalysisResult` führt
 * keine Rohreihe (`DispatchTrace` zeigt nur repräsentative Tage) — wer die Report-Charts zeichnen
 * will, bräuchte die Datei sonst ein zweites Mal aus der Ablage und ein zweites Mal geparst, und
 * genau dann könnte das Gezeichnete von dem abweichen, was gerechnet wurde. Es ist DIESELBE
 * Referenz, die in den Payload ging — keine zweite Auswertung.
 */
export type MeteringPointAnalysisRun = {
  result: AnalysisResult
  loadProfile: LoadProfile
  /**
   * Die Herkunft der GESCHÄTZTEN Erzeugungsreihe — gesetzt genau dann, wenn mit einer gerechnet
   * wurde. Beides sind Angaben ÜBER die Reihe und keine gerechneten Grössen; im `AnalysisResult`
   * gibt es dafür kein Feld (`payload.estimatedPv` liest `computeAnalysis` nirgends), und ohne sie
   * stünde im Report eine Schätzung, der niemand mehr ansieht, auf welchem Jahrzehnt sie beruht
   * und dass sie systematisch leicht optimistisch ist.
   */
  estimatedPvMetadata?: EstimatedPvSeriesMetadata
  /**
   * D5 — Monate des Lastgangs, in denen KEIN Mittagseinbruch messbar war (`detectPvOutageMonths`).
   *
   * ⚠ IMMER GERECHNET, AUCH OHNE PV-ANGABE. Die Engine-Funktion nimmt kein `hasPv` entgegen (s.
   * dort): ob der Befund etwas bedeutet, entscheidet, wer die Anlage kennt — hier fällt diese
   * Entscheidung nicht. Ein Zählpunkt ohne PV liefert deshalb eine gefüllte Liste, und das ist die
   * richtige Antwort auf eine Frage, die für ihn niemand stellen wird.
   *
   * ⚠ ER STEHT NICHT IM `AnalysisResult`: das ist eine Beobachtung AM LASTGANG und keine gerechnete
   * Grösse — dieselbe Lage wie bei `estimatedPvMetadata` darüber.
   */
  pvOutageMonths: PvOutageMonth[]
  /**
   * Bestands-PV steckt im Lastgang, ohne gemessene Einspeisung und ohne Schätzreihe
   * (`gridProfileContainsPv`, shared). Eine Angabe für den Report, keine Rechengrösse.
   */
  gridProfileContainsPv: boolean
  /**
   * Der gemessene Lastgang vor dem PV-Abzug — nur im Modus `measured_peaks`: der Report zeigt die
   * Spitzen dann aus ihm. Gleiche Zeitstempel wie `loadProfile` (`measuredPeakLoad` prüft das).
   */
  measuredLoadProfile?: LoadProfile
}

/** Was die abgelegte Schätzreihe über sich selbst aussagt (s. `GeneratedPvSeriesDocument`). */
export type EstimatedPvSeriesMetadata = {
  smoothingOptimismPercent: number
  weatherYears: { from: number; to: number }
}

export type RunAnalysisFromDraftOptions = DraftTariffMappingOptions & {
  /** Betrachtungszeitraum in Jahren. Vorgabe: der Entwurf, sonst `DRAFT_ANALYSIS_HORIZON_YEARS`. */
  horizonYears?: number
  /** Kundenkategorie aus dem Projektsegment — Steuerangaben des Entwurfs gelten nur bei `gewerbe`. */
  category?: BatteryCatalogCategory
  /** Projektland — wählt die Zeitzone beim Lesen der Dateien; fehlt es, gilt die Parser-Vorgabe. */
  country?: Country
}

/** Parser-Optionen aus dem Projektland; ohne Land keine, damit die Parser-Vorgabe greift. */
function parseOptionsFor(country: Country | undefined): { timezone?: string } {
  return country ? { timezone: COUNTRY_DISPLAY[country].timeZone } : {}
}

/** Jeder Abbruch dieses Laufs — benannt, damit ein Aufrufer verzweigen kann statt Text zu lesen. */
export class MeteringPointAnalysisError extends Error {
  constructor(
    readonly reason:
      | 'metering_point_not_found'
      | 'no_uploaded_load_profile'
      | 'document_not_found'
      | 'file_too_large'
      | 'load_profile_needs_mapping'
      | 'load_profile_unreadable'
      | 'pv_document_not_found'
      | 'pv_file_too_large'
      | 'pv_profile_needs_mapping'
      | 'pv_profile_unreadable'
      | 'generated_pv_document_not_found'
      | 'generated_pv_file_too_large'
      | 'unsupported_draft'
      // „Eigener Tarif unbekannt" (25.09.2026) — `AnalysisRefusal` der Engine, gleichnamig.
      | 'supplier_tariff_unknown_without_price_basis'
      | 'feed_in_tariff_missing'
      // Netzentgelt-Zeilen mit Benutzungsdauer-Stufen nicht rechenbar (Schritt 8b).
      | 'network_tier_invalid'
      | 'network_tier_requires_annual_max'
      // Gewählter Tarifstand (`ratesAsOfDate`): kein Datum, nicht gepflegt oder nicht netto.
      | 'rates_as_of_invalid'
      | 'rates_as_of_unavailable'
      | 'rates_as_of_price_basis',
    message: string,
  ) {
    super(message)
    this.name = 'MeteringPointAnalysisError'
  }
}

/**
 * Rechnet einen Zählpunkt durch: Entwurf holen, Lastgang- und (falls vorhanden) PV-Datei holen und
 * parsen, Tarif- und Bestandsbatterie-Angaben abbilden, `computeAnalysis` aufrufen.
 *
 * ── ⚠ DIE GESCHÄTZTE PV: SEIT D3 (ABSCHLUSS) ZWEI VERSCHIEDENE ZUSTÄNDE ───────────────────────
 * Eine GESCHÄTZTE PV-Erzeugung (PVGIS, `pvProfileSource: 'generated'`) hat seit PR #256 eine
 * ABGELEGTE Reihe, und die wird gerechnet: der Entwurf benennt sie über
 * `PV_GENERATED_DRAFT_KEYS.documentId`, der Lauf liest sie und koppelt sie an den Lastgang.
 *
 * ⚠ OHNE diese Kennung bleibt die Sperre unverändert bestehen — und das ist kein Rest, sondern der
 * Fall „Entwurf von vor PR #256": die Reihe wurde damals nicht abgelegt und existiert nirgends.
 * Sie zur Rechenzeit neu zu holen wäre ein zweiter PVGIS-Abruf mit möglicherweise anderen
 * Wetterjahren; sie wegzulassen ergäbe ein Ergebnis, das vollständig aussieht und die Erzeugung
 * des Kunden nicht kennt, obwohl sie jeden einzelnen Netzbezugswert verschiebt. Es wird deshalb
 * weiterhin nicht geraten, sondern abgebrochen (`findUnsupportedAnalysisDraftKeys`).
 *
 * ⚠ AUCH DAS ERZEUGTE STANDARDPROFIL IST NOCH KEIN EINGANG: es hat ebenfalls keine Datei, und die
 * Kurve entstünde aus dem Jahresverbrauch im Entwurf neu. Das ist ein eigener Weg mit eigener
 * Kennzeichnung im Report, kein Sonderfall dieses hier.
 *
 * ── DER DREI-WEGE-VERGLEICH HÄNGT AM DRITTEN PORT ─────────────────────────────────────────────
 * Ist `fetchTariffPricing` gesetzt, werden Netzentgelte und Marktpreise für GENAU den Zeitraum des
 * gerechneten Lastgangs geholt und als `payload.tariffPricing` übergeben. Es gibt dafür keinen
 * Nutzer-Haken: im Wizard-Pfad wird der Hebel immer versucht, und ob er berechenbar ist, entscheidet
 * der Datenbestand — nicht eine Voreinstellung.
 */
export async function runAnalysisFromMeteringPointDraft(
  meteringPointId: string,
  ports: MeteringPointAnalysisPorts,
  options: RunAnalysisFromDraftOptions = {},
): Promise<MeteringPointAnalysisRun> {
  const point = await ports.readMeteringPoint(meteringPointId)
  if (point === null) {
    throw new MeteringPointAnalysisError(
      'metering_point_not_found',
      'Diesen Zählpunkt gibt es nicht (mehr).',
    )
  }

  /*
   * ⚠ ZUERST DIE SPERRE, VOR JEDEM LESEVORGANG. Ein Entwurf, der hier ohnehin zum Abbruch führt,
   * soll nicht vorher eine Datei holen und bis zu 35.040 Werte parsen.
   *
   * ⚠ SIE WIRD ÜBERSPRUNGEN, SOBALD DIE ABGELEGTE SCHÄTZREIHE BENANNT IST — und nur dann. Die
   * Sperre schlägt an `pvProfileSource: 'generated'` und an den vier Kennzahlen daneben an; mit
   * Kennung ist beides kein Hindernis mehr, sondern die Beschreibung dessen, was gleich gelesen
   * wird. Ohne Kennung bleibt sie Wort für Wort die bisherige.
   */
  const generatedSeriesDocumentId = readGeneratedSeriesDocumentId(point.draft)
  if (generatedSeriesDocumentId === null) {
    const unsupported = findUnsupportedAnalysisDraftKeys(point.draft)
    if (unsupported.length > 0) {
      throw new MeteringPointAnalysisError(
        'unsupported_draft',
        'Geschätzte PV-Erzeugung im Entwurf vorhanden, aber ohne abgelegte Erzeugungsreihe ' +
          `(${PV_GENERATED_DRAFT_KEYS.documentId} fehlt): ${unsupported.join(', ')}. Die Analyse ` +
          'wird deshalb NICHT gerechnet — ohne diese Angaben wäre sie unvollständig und sähe ' +
          'vollständig aus.',
      )
    }
  }

  const ratesAsOf = requireRatesAsOf(point.draft, ports.fetchTariffPricing !== undefined)

  if (point.sourceDocumentId === null) {
    throw new MeteringPointAnalysisError(
      'no_uploaded_load_profile',
      'Für diesen Zählpunkt liegt keine hochgeladene Lastgang-Datei vor. Ein erzeugtes ' +
        'Standardprofil unterstützt dieser Baustein noch nicht.',
    )
  }

  const document = await readParsableDocument(ports, point.sourceDocumentId, {
    label: 'Lastgang-Datei',
    notFound: 'document_not_found',
    tooLarge: 'file_too_large',
  })

  const outcome = parseLoadProfile(document, parseOptionsFor(options.country))

  if (!outcome.ok) {
    /*
     * ⚠ ZWEI VERSCHIEDENE AUSSAGEN, ZWEI VERSCHIEDENE ABBRÜCHE. `needs_mapping` heisst: die Datei
     * ist lesbar, aber nicht eindeutig (mehrere Zählpunkt-Spalten, uneindeutige Einheit) — hier
     * wird NICHT geraten, denn unter den nicht zugeordneten Spalten kann eine Einspeise-Spalte
     * sein. `error` heisst: sie ist strukturell nicht verarbeitbar. Als ein Zustand gemeldet
     * schickte die eine Hälfte der Fälle jemanden die Datei prüfen, die in Ordnung ist.
     */
    if (outcome.kind === 'needs_mapping') {
      const issues = outcome.issues.map((issue) => issue.message).join(' · ')
      throw new MeteringPointAnalysisError(
        'load_profile_needs_mapping',
        `Die Lastgang-Datei ist nicht eindeutig lesbar und braucht eine bestätigte Zuordnung: ${issues}`,
      )
    }
    throw new MeteringPointAnalysisError(
      'load_profile_unreadable',
      unreadableMessage('Die Lastgang-Datei', outcome.error, 'load_profile'),
    )
  }

  // Anlagenberichte ergänzen die Einspeisung; danach zählt nur der gemeinsame Zeitraum.
  const wholeLoad = await combineLoadWithExportReports(point.draft, outcome, ports.readDocument)
  /*
   * Mehr als 365 Tage werden auf die letzten 365 gekürzt — erst NACH den Anlagenberichten, weil deren
   * Überlappung kürzer sein kann als die Datei. Ab hier ist `parsed` der gerechnete Lastgang;
   * `wholeLoad` braucht nur noch die Kopplung der Schätzreihe (Zeitstempel der ganzen Datei).
   */
  const evaluationPeriod = evaluationPeriodOf(wholeLoad.profile)
  const parsed = loadInPeriod(wholeLoad, evaluationPeriod)

  /*
   * ⚠ DIE NICHT GESETZTEN FELDER SIND DIE AUSSAGE DIESES WEGS. `estimatedPv` bleibt `undefined`
   * und damit bei dem Verhalten, das `computeAnalysis` für „nicht angefordert" vorsieht (keine
   * geschätzte Erzeugung); `financial` ebenso, solange die Tarif-Station keine Förderung trägt.
   * Ein Platzhalter an einer dieser Stellen wäre eine Behauptung über etwas, das nie erhoben wurde.
   * `pv: null` heisst dasselbe für die Brutto-PV: keine Datei, keine Reihe.
   *
   * ⚠ `tariffPricing` STEHT SEIT DEM DREI-WEGE-VERGLEICH NICHT MEHR IN DIESER LISTE — es entsteht
   * genau dann, wenn der Aufrufer den `fetchTariffPricing`-Port mitgibt, und fehlt sonst weiterhin.
   *
   * ⚠ `sourceBytes` reist bewusst NICHT mit: es dient allein der Prüfsumme des Analyse-Bündels
   * (B14-2), und dieser Weg exportiert keines. Mitgeführt hielte es die volle Datei zusätzlich zum
   * geparsten Profil im Speicher.
   */
  /*
   * ⚠ „Batterie vorhanden" OHNE Kapazität/Leistung ergibt keinen Bestandsblock (§3.6) — und das
   * darf nicht still geschehen: der Report zeigte sonst eine Empfehlung für einen Betrieb ohne
   * Speicher, obwohl einer dasteht. Der Hinweis reist über denselben Kanal wie der PV-Lese-Fehler
   * in `computeAnalysis`: angehängt an `dataQuality.warnings`, ohne neues Ergebnisfeld.
   */
  const existingBattery = mapDraftToExistingBatteryInput(point.draft)

  /*
   * ══════════════════════════════════════════════════════════════════════════════════════════════
   * ⚠ DARF DIE SCHÄTZREIHE ÜBERHAUPT ABGEZOGEN WERDEN? (Nachbesserung B22, 19.09.2026)
   * ══════════════════════════════════════════════════════════════════════════════════════════════
   * Der Wizard bietet den Generator bei einer angegebenen PV-Anlage an — und die konnte bis zum
   * 22.09.2026 zweierlei sein, weil die Station wörtlich nach einer „bereits errichteten ODER FEST
   * BESTELLTEN" fragte. Für DIESE Entscheidung sind das die beiden Gegensätze:
   *
   *   BESTEHEND (`pvStage: 'existing'`) — die Erzeugung steckt im Netzbetreiber-Lastgang bereits
   *     als gesenkter Bezug. Sie ein zweites Mal abzuziehen war der gemessene Defekt (Begründung
   *     und Zahlen im Kopf von `pvGeneratorEligibility`); der Abzug ersetzte den echten Lastgang
   *     für den Tarifvergleich, den Dispatch und die Hochrechnung gleich mit.
   *   GEPLANT (`pvStage: 'planned'`) — sie steckt dort NICHT, und ohne Abzug entsteht die Wirkung
   *     der Anlage in keiner einzigen Zahl. Der Lauf rechnete dann den Ist-Zustand und nannte ihn
   *     im Report eine „bestehende" Anlage.
   *
   * ⚠ DIE UNTERSCHEIDUNG KOMMT AUS `shared`, NICHT AUS EINEM `=== true` HIER. `pvIsInLoadProfile`
   * ist die eine Ableitung; die Station liest dieselbe, um dem Admin zu sagen, was mit seiner
   * Schätzreihe geschieht. Zwei Fassungen liefen still auseinander.
   *
   * ⚠ DIE REGEL WIRD NICHT HIER GETROFFEN. `pvGeneratorEligibility` ist die eine Stelle, an der
   * steht, wann gekoppelt werden darf — dieselbe, die auch den öffentlichen Rechner und die
   * Anbietbarkeits-Prüfung des Wizards trägt. Eine zweite Bedingung hier wäre die erste, die beim
   * nächsten Umbau ausser Tritt gerät.
   *
   * ⚠ GEPRÜFT WIRD AUF DEM UNGEKOPPELTEN `parsed.profile` — auf dem gekoppelten läge die Antwort
   * immer schon fest (er trägt negative Werte und fiele in `measured_feed_in`).
   */
  const pvCoupling = pvGeneratorEligibility(parsed.profile, {
    hasExistingPv: pvIsInLoadProfile(point.draft),
  })

  /*
   * ⚠ DIE KOPPLUNG STEHT VOR DEM PAYLOAD-BAU, nicht darin — wortgleiche Reihenfolge wie im
   * öffentlichen Rechner (`apps/website/components/flow/calculator.tsx:62-63`): der gekoppelte
   * Lastgang ERSETZT `load.profile`, bevor der Payload entsteht. Als nachträgliche Änderung am
   * fertigen Payload gäbe es einen Moment, in dem beide Fassungen nebeneinander existieren, und
   * die Frage „welche ist gerechnet worden?" hinge an der Zeilenreihenfolge.
   *
   * ⚠ WIRD ABGELEHNT, WIRD DIE DATEI IN DER REGEL GAR NICHT ERST GEHOLT. Sie zu lesen und dann zu
   * verwerfen kostete einen Abruf und einen Zeitstempel-Abgleich, dessen Ergebnis niemand mehr
   * benutzt.
   *
   * ⚠ GENAU EINE AUSNAHME: `pv_already_in_grid_profile`. Dort wird die Reihe nicht abgezogen, aber
   * sie ist die Eingabe der GEGENRICHTUNG — der Rekonstruktion „was hätte es ohne die Anlage
   * gekostet?" (`buildPvValueScenario`, Kapitel „Ihre PV-Anlage"). Bei `measured_feed_in` bleibt
   * es beim Nichtlesen: dort liegt die Einspeisung gemessen vor, und eine Rekonstruktion neben
   * einer Messung wäre ein Rückschritt gegenüber ihr (Prinzip 1).
   */
  const pvIsAlreadyInProfile =
    pvCoupling.offered === false && pvCoupling.reason === 'pv_already_in_grid_profile'

  const generatedSeries =
    generatedSeriesDocumentId === null || !(pvCoupling.offered || pvIsAlreadyInProfile)
      ? null
      : await readCoupledGeneratedPvSeries(ports, generatedSeriesDocumentId, {
          whole: wholeLoad.profile,
          period: evaluationPeriod,
          dataQuality: parsed.dataQuality,
        })

  /*
   * ⚠ DIE GEKOPPELTE FASSUNG GILT NUR BEI ERLAUBTEM ABZUG. Alles, was an dieser Variablen hängt —
   * der gerechnete Lastgang, `payload.pv`, die Herkunftsangaben im Report — verhält sich damit
   * Zeile für Zeile wie vor dem PV-Kapitel. Die Rekonstruktion liest ausschliesslich die
   * BRUTTO-Reihe daneben und ersetzt nichts.
   */
  const estimatedPv = pvCoupling.offered ? generatedSeries : null

  /*
   * ⚠ EINE ABGELEHNTE SCHÄTZREIHE VERPUFFT NICHT STILL. Der Admin hat sie im Wizard erzeugt und
   * sieht sie dort stehen; ohne diesen Satz käme ein Report heraus, der sie nicht kennt und
   * vollständig aussieht. Derselbe Kanal wie beim Bestandsbatterie-Hinweis darunter und beim
   * PV-Lesefehler in `computeAnalysis`: angehängt an `dataQuality.warnings`, kein neues Feld.
   */
  const couplingWarning =
    generatedSeriesDocumentId !== null && pvCoupling.offered === false
      ? 'Für diesen Zählpunkt liegt eine geschätzte PV-Erzeugungsreihe (PVGIS) vor, sie wurde aber ' +
        `NICHT vom Lastgang abgezogen (${pvCoupling.reason}). Gerechnet ist der echte, gemessene ` +
        'Netzbezug. ' +
        /*
         * ⚠ DER GRUND WIRD BENANNT, NICHT EINER ANGENOMMEN. Bis zum 22.09.2026 stand hier in jedem
         * Fall „bei einer bereits vorhandenen PV-Anlage …" — auch bei `measured_feed_in`, wo die
         * Einspeisung schlicht gemessen vorliegt. Ein Satz, der die falsche Ursache nennt, schickt
         * den Admin an die falsche Station.
         */
        (pvCoupling.reason === 'pv_already_in_grid_profile'
          ? 'Die Anlage ist als BESTEHEND erfasst: ihre Eigenversorgung steckt im Lastgang bereits, ' +
            'ein Abzug zählte dieselbe Energie ein zweites Mal. Ist sie erst geplant, ist das in ' +
            'der PV-Station zu korrigieren — dann wird die Schätzung gerechnet.'
          : 'Der Lastgang trägt bereits gemessene Einspeisung; die Eigenverbrauchs-Ersparnis steht ' +
            'damit gemessen darin und braucht keine Schätzung.') +
        ' Die Eigenverbrauchs-Ersparnis ist aus der Schätzreihe damit nicht beziffert (§3.1).'
      : null

  /*
   * ⚠ EINE EINZIGE ABLEITUNG DES GERECHNETEN LASTGANGS, und alles Weitere hängt an dieser Variablen
   * — der Payload, das Preis-Zeitfenster und der Rückgabewert. Ein zweites `estimatedPv?.profile ??
   * parsed.profile` an der Stelle, an der das Fenster entsteht, wäre heute dieselbe Reihe und beim
   * nächsten Umbau vielleicht nicht mehr: die Preise lägen dann auf einem anderen Zeitraum als die
   * Messwerte, und das Ergebnis sähe vollständig aus.
   */
  const loadProfile = estimatedPv?.profile ?? parsed.profile

  const financial = readDraftFinancialParams(point.draft, options.category)
  const pricing = await readTariffPricing(ports.fetchTariffPricing, point.draft, loadProfile, ratesAsOf)
  // Dieselben Zeilen und Tage, an denen die Engine Stufen erkennt — ohne Zeilen heisst das „keine Stufen".
  const hasDemandTiers = gridTariffRowsHaveTiers(
    pricing.tariffPricing?.gridTariffRows,
    localDatesOf(loadProfile),
  )
  // Mit gewähltem Tarifstand kommt der Leistungspreis aus dessen Netzentgelt-Zeile (ohne Stufen wie heute).
  const ratesAsOfDemand =
    ratesAsOf === null || hasDemandTiers
      ? null
      : // Nach `pinRatesToDate` trägt die Preisseite genau die Zeile des Stichtags.
        demandPriceOfGridTariffRow(pricing.tariffPricing!.gridTariffRows![0]!)
  const tariffDraft =
    ratesAsOfDemand === null
      ? point.draft
      : { ...point.draft, leistungspreisEurPerKwYear: ratesAsOfDemand }
  const payload: CalculatorPayload = {
    tariff: mapDraftToTariffParams(tariffDraft, { ...options, hasDemandTiers }),
    load: {
      fileName: document.fileName,
      // ⚠ Die `dataQuality` bleibt die des ungekoppelten Lastgangs: die Kopplung legt Werte auf
      // dieselben Zeitstempel, sie verändert weder Abdeckung noch Lücken.
      profile: loadProfile,
      dataQuality: appendWarnings(parsed.dataQuality, [existingBattery.warning, couplingWarning]),
    },
    pv: estimatedPv?.pv ?? (await readPvProfileFromDraft(point.draft, ports, options.country)),
    existingBattery: existingBattery.input,
    ...(financial ? { financial } : {}),
    ...pricing,
  }

  // „PV erfasst" kennt nur der Entwurf; eine bestehende Anlage ohne Reihe erreicht die Engine nicht.
  // Nach dem Payload: erst dort steht fest, ob eine hochgeladene Erzeugungsreihe gelesen wurde.
  const profileContainsPv = gridProfileContainsPv(point.draft, {
    uploadedLoadProfile: parsed.profile.source !== 'standard_profile',
    pvAlreadyInGridProfile: pvCoupling.offered === false && pvCoupling.reason === 'pv_already_in_grid_profile',
    measuredFeedIn: pvCoupling.offered === false && pvCoupling.reason === 'measured_feed_in',
    hasEstimatedPvSeries: generatedSeries !== null,
    hasUploadedPvSeries: estimatedPv === null && payload.pv !== null,
  })

  const pvRecorded = readPvStage(point.draft) !== null
  if (pvRecorded && payload.tariff.einspeiseverguetungCtPerKwh === undefined) {
    throw refusalToError(new AnalysisRefusedError({ reason: 'feed_in_tariff_missing' }))
  }

  const horizonYears =
    options.horizonYears ?? readDraftHorizonYears(point.draft) ?? DRAFT_ANALYSIS_HORIZON_YEARS
  /*
   * D6 Teil 3 — „Hochrechnung auf ein ganzes Jahr". Ein ZWEITER Lauf derselben Rechnung
   * über einen aus dem gemessenen Wochenblock gefüllten 365-Tage-Lastgang.
   *
   * ⚠ NUR MIT DEM PREIS-PORT, und ohne ihn ohne jede Ersatzlösung: die Jahreszahlen sind
   * Tarifzahlen, und ohne Preisseiten gäbe es keine. Ein Lauf ohne sie ergäbe ein Kapitel, das
   * fünf Wege ankündigt und keinen beziffern kann.
   *
   * ⚠ ER KANN DEN LAUF NICHT ZU FALL BRINGEN. Jeder Abbruchgrund kommt als `blocker` zurück, und
   * der lässt das Kapitel entfallen — die gemessene Analyse daneben hängt an keiner seiner Zahlen.
   */
  const fetchPricing = ports.fetchTariffPricing
  const subject = tariffPricingSubject(point.draft, netzebeneOf(point.draft))
  /*
   * ⚠ EIN FENSTER, EINE ABFRAGE. Seit dem PV-Kapitel fragen ZWEI Bausteine nach den Preisseiten
   * desselben Jahresfensters (Jahres-Szenario und PV-Hochrechnung). Zweimal geholt wären es zwei
   * Abfragen über bis zu 35.040 Marktpreise — und, schlimmer, zwei Antworten: ein Pflegestand, der
   * sich zwischen den beiden Aufrufen ändert, ergäbe zwei Kapitel auf verschiedenen Preisblättern,
   * ohne dass es irgendwo stünde.
   */
  const fetchPricingOnce = fetchPricing === undefined ? undefined : memoizeByWindow(fetchPricing)
  const ratesAsOfRequest = ratesAsOf === null ? {} : { ratesAsOf }
  const annualScenario =
    fetchPricingOnce === undefined
      ? undefined
      : await buildAnnualScenario({
          payload,
          horizonYears,
          catalog: ports.batteryCatalog,
          fetchTariffPricing: ({ window, intervalMinutes }) =>
            fetchPricingOnce({ ...subject, window, intervalMinutes, ...ratesAsOfRequest }),
          ...ratesAsOfRequest,
        })

  /*
   * E2 — EINE Rechenbasis: steht das Jahreskapitel (`annualBasisApplies`, dieselbe Bedingung wie im
   * Report), reiht der Jahreslauf, und sein Rang 1 ist die Empfehlung. Der gemessene Lauf rechnet
   * dieselben Geräte und folgt nur dieser Reihung — alles, was am empfohlenen Gerät hängt, gehört
   * damit zum selben Gerät. Ohne Jahreskapitel bleibt alles linear wie bisher.
   */
  const pvInput = {
    hasPv: point.draft[PV_UPLOAD_DRAFT_KEYS.present] === true,
    loadProfile: payload.load.profile,
  }
  const annualValue = annualScenario?.ok === true ? annualScenario.value : undefined
  const ranking =
    annualValue?.devices && annualScenarioCarriesChapter(annualValue, pvInput)
      ? annualValue.devices.map((d) => d.batteryId)
      : undefined
  // Spitzenkappung mit geplanter PV: nur bei abgezogener Schätzreihe, Spitzen aus dem gemessenen Lastgang.
  const peakOptions: ComputeAnalysisOptions =
    estimatedPv !== null && readDraftEstimatedPvPeakMode(point.draft) === 'measured_peaks'
      ? { estimatedPvPeakMode: 'measured_peaks', measuredLoad: parsed.profile }
      : {}
  let result = computeOrRefuse(payload, horizonYears, ports.batteryCatalog, { ranking, ...peakOptions })
  const annualBasis = annualBasisApplies(annualValue, comparisonOf(result), pvInput)
  // Nur wenn der gemessene Lauf keinen Monatsvergleich trägt (kein Kapitel) — dann linear nachrechnen.
  if (ranking && !annualBasis) {
    result = computeOrRefuse(payload, horizonYears, ports.batteryCatalog, peakOptions)
  }
  const annualScenarioOut = annualValue && !annualBasis ? withoutAnnualBasis(annualValue) : annualValue

  /*
   * ⚠ Auf DEM Lastgang, mit dem gerechnet wurde — also nach der PV-Kopplung, nicht auf `parsed`.
   * EINMAL gebildet: der Rückgabewert und die Rekonstruktion unten müssen dieselben Monate
   * ausblenden, die der Report als auffällig benennt.
   */
  const pvOutageMonths = detectPvOutageMonths(payload.load.profile)

  /*
   * ⚠ DIE KOPFZAHL KOMMT AUS DEM BEREITS GELAUFENEN ERGEBNIS und wird nicht nachgerechnet — sonst
   * stünden im Report zwei Zahlen namens „Ihr Tarif heute", die sich um Rundungen unterscheiden
   * können. Ohne berechenbaren Monatsvergleich gibt es sie nicht, und dann auch kein Kapitel.
   */
  const measuredComparison = comparisonOf(result)
  const measuredWithPvEur = measuredComparison
    ? tariffWayCosts(measuredComparison).currentTariffEur
    : null

  /*
   * „Ihre PV-Anlage" — der rekonstruierte „ohne PV"-Vergleich (22.09.2026).
   *
   * ══════════════════════════════════════════════════════════════════════════════════════════
   * ⚠ VIER BEDINGUNGEN, UND JEDE EINZELNE IST EIN ECHTER ZUSTAND
   * ══════════════════════════════════════════════════════════════════════════════════════════
   * Der Preis-Port muss da sein (die Zahlen sind Tarifzahlen), es muss eine abgelegte
   * Erzeugungsreihe geben (ohne sie gibt es nichts zu addieren), es muss die Bezugsgrösse „Ihr
   * Tarif heute" geben, und die Lage muss GENAU die sein, in der der Lastgang die Frage nicht
   * selbst beantwortet: `pv_already_in_grid_profile` — eine bestehende Anlage in einem reinen
   * Bezugslastgang.
   *
   * ⚠ DIE BEDINGUNG WIRD NICHT NEU FORMULIERT, sondern am bereits gefallenen Urteil abgelesen.
   * `pvGeneratorEligibility` ist die eine Stelle, an der steht, in welcher Lage dieser Zählpunkt
   * ist; ein eigenes `hasPv && source === 'import_only'` hier wäre die zweite Fassung derselben
   * Regel und liefe beim nächsten Umbau von ihr weg. Bei `measured_feed_in` (Einspeisung liegt
   * gemessen vor) und bei einer GEPLANTEN Anlage (`offered: true`) entfällt das Kapitel damit von
   * selbst — der zweite Fall, weil dort gar nichts zu rekonstruieren ist: die geschätzte Erzeugung
   * wurde abgezogen, der Ist-Zustand IST „ohne PV".
   *
   * ⚠ ER KANN DEN LAUF NICHT ZU FALL BRINGEN — dieselbe Zusage wie beim Jahres-Szenario darüber:
   * jeder Abbruchgrund kommt als `null` zurück und lässt das Kapitel entfallen.
   */
  const pvValue =
    fetchPricingOnce === undefined ||
    generatedSeries === null ||
    measuredWithPvEur === null ||
    !pvIsAlreadyInProfile
      ? null
      : await buildPvValueScenario({
          payload,
          measuredWithPvEur,
          pvGross: generatedSeries.pv.profile,
          outageMonths: pvOutageMonths,
          /*
           * ⚠ DAS FENSTER KOMMT AUS DEM KAPITEL DAVOR und wird nicht zweitausgerechnet: die
           * Jahres-Hochrechnung dieses Kapitels muss dasselbe Jahr meinen wie die daneben (s.
           * `buildPvValueScenario`).
           */
          annualWindow:
            annualScenario?.ok === true
              ? {
                  fromDate: annualScenario.value.windowFromDate,
                  toDate: annualScenario.value.windowToDate,
                }
              : null,
          fetchTariffPricing: ({ window, intervalMinutes }) =>
            fetchPricingOnce({ ...subject, window, intervalMinutes, ...ratesAsOfRequest }),
          ...ratesAsOfRequest,
        })

  // Wert der geplanten PV: gemessener Lastgang gegen denselben nach dem PV-Abzug, ohne Speicher.
  const plannedPvValue =
    estimatedPv === null
      ? null
      : buildPlannedPvValue({
          measuredLoad: parsed.profile,
          netLoad: estimatedPv.profile,
          tariff: payload.tariff,
          pricing: payload.tariffPricing,
          investmentEur: readDraftPvInvestmentEurNet(point.draft),
          subsidyEur: readDraftPvSubsidyEurNet(point.draft),
          tax: readDraftPlannedPvTax(point.draft, options.category),
        })

  return {
    result: {
      ...result,
      ...(annualScenarioOut ? { annualScenario: annualScenarioOut } : {}),
      ...(pvValue ? { pvValue } : {}),
      ...(plannedPvValue ? { plannedPvValue } : {}),
      ...(ratesAsOf === null
        ? {}
        : {
            ratesAsOf: ratesAsOfInfo(
              ratesAsOf,
              payload.tariff.leistungspreisEurPerKwYear,
              point.draft,
            ),
          }),
    },
    loadProfile: payload.load.profile,
    pvOutageMonths,
    gridProfileContainsPv: profileContainsPv,
    ...(estimatedPv === null ? {} : { estimatedPvMetadata: estimatedPv.metadata }),
    ...(peakOptions.measuredLoad ? { measuredLoadProfile: peakOptions.measuredLoad } : {}),
  }
}

/**
 * Den Preis-Port je FENSTER genau einmal fragen.
 *
 * ⚠ Der Schlüssel ist das Fenster samt Intervalldauer und ausdrücklich nicht der ganze Request:
 * Netzbetreiber, Netzebene und Messvariante sind über einen Lauf konstant (`tariffPricingSubject`
 * bildet sie einmal), und sie in den Schlüssel zu nehmen behauptete eine Veränderlichkeit, die es
 * nicht gibt.
 *
 * ⚠ Gemerkt wird das PROMISE und nicht sein Ergebnis — zwei Aufrufe vor der ersten Antwort ergäben
 * sonst doch zwei Abfragen. Ein Fehlschlag wird mitgemerkt: er ist die Antwort dieses Laufs auf
 * dieses Fenster, und ein zweiter Versuch daneben könnte eine andere bekommen.
 */
function memoizeByWindow(
  fetch: (request: TariffPricingRequest) => Promise<TariffPricingInputs>,
): (request: TariffPricingRequest) => Promise<TariffPricingInputs> {
  const cache = new Map<string, Promise<TariffPricingInputs>>()
  return (request) => {
    const key = `${request.window.startIso}|${request.window.endIso}|${request.intervalMinutes}|${request.ratesAsOf ?? ''}`
    const hit = cache.get(key)
    if (hit) return hit
    const pending = fetch(request)
    cache.set(key, pending)
    return pending
  }
}

/**
 * Hängt die Hinweise an, die dieser Lauf selbst erzeugt — `null`-Einträge fallen weg, und liegt
 * keiner an, kommt die unveränderte `DataQuality` zurück (kein neues Objekt, keine leere Kopie).
 */
function appendWarnings(
  dataQuality: DataQuality,
  warnings: readonly (string | null)[],
): DataQuality {
  const added = warnings.filter((w): w is string => w !== null)
  if (added.length === 0) return dataQuality
  return { ...dataQuality, warnings: [...dataQuality.warnings, ...added] }
}

/**
 * Die Kennung der ABGELEGTEN Schätzreihe — `null` heisst „dieser Entwurf geht den Weg nicht".
 *
 * Zwei Bedingungen, und beide sind nötig: die Herkunft muss `'generated'` lauten (bei `'upload'`
 * gehört eine liegengebliebene Kennung nicht in die Rechnung), und die Kennung muss dastehen. Ein
 * Entwurf von vor PR #256 erfüllt die zweite nicht — für ihn bleibt die Sperre.
 */
function readGeneratedSeriesDocumentId(draft: Record<string, unknown>): string | null {
  if (draft[PV_UPLOAD_DRAFT_KEYS.profileSource] !== PV_GENERATED_PROFILE_SOURCE) return null
  const documentId = draft[PV_GENERATED_DRAFT_KEYS.documentId]
  if (typeof documentId !== 'string' || documentId.trim() === '') return null
  return documentId
}

/**
 * Die zwei Preisseiten holen — oder gar nicht erst fragen.
 *
 * Das Ergebnis ist ein PAYLOAD-AUSSCHNITT (`{}` oder `{ tariffPricing }`) und kein Wert, der
 * `undefined` sein kann: `tariffPricing: undefined` ausdrücklich in den Payload zu schreiben ist für
 * `computeAnalysis` dasselbe wie es wegzulassen, aber beim Lesen sieht es aus wie eine gescheiterte
 * Abfrage. Weggelassen ist es eine nicht gestellte Frage.
 *
 * ── ⚠ DIE MESSVARIANTE WIRD HIER ENTSCHIEDEN, NICHT DURCHGEREICHT ─────────────────────────────
 * Bei NE 3–6 steht in `grid_tariffs.metering_variant` `null`, und die Abfrage filtert dort auf
 * `IS NULL` (B21-1, `nulls not distinct`). Ein aus dem Entwurf mitgeschickter Wert fände dort
 * KEINE Zeile — der Hebel fiele mit „keine Netzentgelt-Daten" aus, obwohl sie gepflegt ist. Die
 * Regel ist `hasMeteringVariant` (`shared`) und ausdrücklich dieselbe, die die Oberfläche des
 * öffentlichen Rechners benutzt; ein eigenes Kriterium hier liefe beim nächsten Preisblatt
 * auseinander.
 */
async function readTariffPricing(
  fetchTariffPricing: MeteringPointAnalysisPorts['fetchTariffPricing'],
  draft: Record<string, unknown>,
  loadProfile: LoadProfile,
  ratesAsOf: string | null,
): Promise<{ tariffPricing?: TariffPricingInputs }> {
  if (fetchTariffPricing === undefined) return {}

  const window = analysisWindow(loadProfile)
  if (window === null) {
    if (ratesAsOf !== null) throw ratesAsOfUnavailable(ratesAsOf, ['grid_tariff_row', 'levies'])
    return {}
  }

  const pricing = await fetchTariffPricing({
    ...tariffPricingSubject(draft, netzebeneOf(draft)),
    window,
    intervalMinutes: loadProfile.intervalMinutes,
    ...(ratesAsOf === null ? {} : { ratesAsOf }),
  })
  if (ratesAsOf === null) return { tariffPricing: pricing }

  const gaps = ratesAsOfGaps(pricing, ratesAsOf)
  if (gaps.length > 0) throw ratesAsOfUnavailable(ratesAsOf, gaps)
  const row = findGridTariffRow(pricing.gridTariffRows!, ratesAsOf)!
  if (row.priceBasis !== 'net') {
    throw new MeteringPointAnalysisError(
      'rates_as_of_price_basis',
      `Tarifstand ${germanDate(ratesAsOf)}: Die Netzentgelt-Zeile ist nicht netto gepflegt ` +
        `(${String(row.priceBasis)}).`,
    )
  }
  // Der Stand des Stichtags gilt über alle lokalen Kalendertage des Lastgangs.
  const dates = localDatesOf(loadProfile).sort()
  return {
    tariffPricing: pinRatesToDate(pricing, ratesAsOf, {
      fromDate: dates[0]!,
      toDate: dates[dates.length - 1]!,
    }),
  }
}

/** Der gewählte Tarifstand — `null` ohne Wahl; ungültig oder ohne Preis-Port ein benannter Abbruch. */
function requireRatesAsOf(draft: Record<string, unknown>, hasPricingPort: boolean): string | null {
  const choice = readDraftRatesAsOf(draft)
  if (choice.kind === 'absent') return null
  if (choice.kind === 'invalid') {
    throw new MeteringPointAnalysisError(
      'rates_as_of_invalid',
      `Der gewählte Tarifstand (${RATES_AS_OF_DRAFT_KEY}: ${JSON.stringify(choice.raw)}) ist kein ` +
        'gültiges Datum. Bitte in der Tarif-Station neu wählen.',
    )
  }
  if (!hasPricingPort) {
    throw new MeteringPointAnalysisError(
      'rates_as_of_unavailable',
      `Tarifstand ${germanDate(choice.date)}: Netzentgelte und Abgaben werden in diesem Lauf nicht ` +
        'gelesen, mit einem gewählten Tarifstand lässt sich so nicht rechnen.',
    )
  }
  return choice.date
}

function ratesAsOfUnavailable(
  date: string,
  gaps: readonly RatesAsOfGap[],
): MeteringPointAnalysisError {
  const missing =
    gaps.length === 2
      ? 'Netzentgelt-Zeile und Abgabensätze sind noch nicht gepflegt.'
      : gaps[0] === 'grid_tariff_row'
        ? 'Die Netzentgelt-Zeile ist noch nicht gepflegt.'
        : 'Abgabensätze sind noch nicht gepflegt.'
  return new MeteringPointAnalysisError(
    'rates_as_of_unavailable',
    `Tarifstand ${germanDate(date)}: ${missing}`,
  )
}

function ratesAsOfInfo(
  date: string,
  demandPriceEurPerKwYear: number,
  draft: Record<string, unknown>,
): RatesAsOfInfo {
  const fromDraft = draft.leistungspreisEurPerKwYear
  return {
    date,
    demandPriceEurPerKwYear,
    draftDemandPriceEurPerKwYear: typeof fromDraft === 'number' ? fromDraft : null,
  }
}

/** `2027-01-01` → `01.01.2027`. */
function germanDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

/** Die lokalen Kalendertage des Lastgangs, wie die Engine sie den Netzentgelt-Zeilen zuordnet. */
function localDatesOf(loadProfile: LoadProfile): string[] {
  const dates = new Set<string>()
  for (const reading of loadProfile.readings) {
    const { year, month, day } = utcMsToLocalFields(
      Date.parse(reading.ts),
      loadProfile.timezoneMeta,
    )
    dates.add(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
  }
  return [...dates]
}

function netzebeneOf(draft: Record<string, unknown>): number | null {
  return parseNetzebeneDraftValue(draft.netzebene)
}

/**
 * WEN die Preisabfrage betrifft — Netzbetreiber, Netzebene, Messvariante. Ohne Zeitfenster.
 *
 * ⚠ Getrennt vom Fenster, weil es seit D6 Teil 3 ZWEI Fenster für denselben Zählpunkt gibt: den
 * gemessenen Zeitraum und das Jahresfenster des Szenarios. Zweimal abgeleitet könnten sie
 * verschiedene Netzebenen treffen — und die Jahreszahl stünde dann auf einer anderen Tarifzeile
 * als die gemessene, ohne dass es irgendwo stünde.
 */
export function tariffPricingSubject(
  draft: Record<string, unknown>,
  netzebene: number | null,
): Omit<TariffPricingRequest, 'window' | 'intervalMinutes'> {
  const operator = draft[NETZBETREIBER_DRAFT_KEY]
  const meteringVariant = draft.meteringVariant
  return {
    operatorId: typeof operator === 'string' && operator.trim() !== '' ? operator : null,
    netzebene,
    meteringVariant:
      netzebene !== null && hasMeteringVariant(netzebene) && typeof meteringVariant === 'string'
        ? meteringVariant
        : null,
  }
}

/**
 * Holt die abgelegte Schätzreihe und koppelt sie an den geparsten Lastgang.
 *
 * ⚠ EIN ZEITSTEMPEL-KONFLIKT GEHT UNVERÄNDERT NACH OBEN DURCH (`GeneratedPvSeriesError`, Grund
 * `timestamp_mismatch`) und wird hier weder abgefangen noch in eine Warnung umgeformt: er heisst,
 * dass die Reihe zu einem ANDEREN Lastgang gehört — typisch nach einer ersetzten Lastgang-Datei.
 * Als Warnung neben einem Ergebnis stünde eine um Stunden verschobene Erzeugung in jeder Zahl.
 *
 * ⚠ Gekoppelt wird mit dem GANZEN Lastgang (die Reihe trägt dessen Zeitstempel), erst danach werden
 * beide Reihen auf den ausgewerteten Zeitraum gekürzt.
 */
async function readCoupledGeneratedPvSeries(
  ports: MeteringPointAnalysisPorts,
  documentId: string,
  load: { whole: LoadProfile; period: MeasuredPeriod | null; dataQuality: DataQuality },
): Promise<{ profile: LoadProfile; pv: ParsedPv; metadata: EstimatedPvSeriesMetadata }> {
  const file = await readParsableDocument(ports, documentId, {
    label: 'geschätzte PV-Erzeugungsreihe',
    notFound: 'generated_pv_document_not_found',
    tooLarge: 'generated_pv_file_too_large',
  })

  // Unsere eigene JSON-Datei — der Umweg über `readParsableDocument` bringt Grenze und Abbrüche mit.
  const text =
    typeof file.content === 'string' ? file.content : new TextDecoder().decode(file.content)
  const coupled = coupleGeneratedPvSeries(load.whole, readGeneratedPvSeries(text))
  const evaluated = <S extends { readings: { ts: string }[] }>(series: S): S =>
    load.period === null
      ? series
      : { ...series, readings: readingsInPeriod(series.readings, load.period) }

  return {
    profile: evaluated(coupled.profile),
    pv: {
      fileName: `Geschätzt · PVGIS ${coupled.weatherYears.from}–${coupled.weatherYears.to}`,
      profile: evaluated(coupled.pv),
      /*
       * Die erzeugte Reihe trägt DIESELBEN Zeitstempel wie der Lastgang — sie deckt genau dessen
       * Zeitraum ab, hat keine Lücke und braucht keine eigene Warnung. Wortgleich zum Rechner
       * (`pv-design-panel.tsx`).
       */
      dataQuality: {
        coveredDays: load.dataQuality.coveredDays,
        coveredMonths: load.dataQuality.coveredMonths,
        gapsInterpolated: 0,
        largestGapSlots: 0,
        warnings: [],
      },
    },
    metadata: {
      smoothingOptimismPercent: coupled.smoothingOptimismPercent,
      weatherYears: coupled.weatherYears,
    },
  }
}

/**
 * Eine Datei aus der Ablage, fertig für einen Parser der Engine.
 *
 * ⚠ CSV MUSS ALS TEXT HEREINKOMMEN, XLSX ALS BYTES — dieselbe Regel wie im Lastgang-Leser und in
 * der Anbietbarkeits-Prüfung nebenan, dort ausführlich begründet: `extractTable` entscheidet daran,
 * welchen Weg es nimmt, und die Unterscheidung fällt am DATEINAMEN, weil der `content_type` eines
 * Dokuments eine Angabe des Browsers ist.
 *
 * ⚠ EINE FUNKTION FÜR BEIDE DATEIEN, und die Abbrüche kommen als Parameter herein: Lastgang und
 * PV-Reihe werden identisch geholt und identisch vorbereitet, aber ein Aufrufer muss auseinander
 * halten können, WELCHE der beiden fehlt. Zweimal ausgeschrieben liefe die Format-Entscheidung
 * auseinander — und eine PV-XLSX-Datei käme als Text an, wo sie als Bytes gehört.
 */
async function readParsableDocument(
  ports: MeteringPointAnalysisPorts,
  documentId: string,
  labels: {
    label: string
    notFound: MeteringPointAnalysisError['reason']
    tooLarge: MeteringPointAnalysisError['reason']
  },
): Promise<{ content: string | ArrayBuffer; fileName: string; format: 'csv' | 'xlsx' }> {
  const document = await ports.readDocument(documentId)
  if (document === null) {
    throw new MeteringPointAnalysisError(
      labels.notFound,
      `Die ${labels.label} (${documentId}) ist nicht (mehr) lesbar.`,
    )
  }

  if (document.bytes.byteLength > MAX_LOAD_PROFILE_FILE_BYTES) {
    throw new MeteringPointAnalysisError(
      labels.tooLarge,
      `Die ${labels.label} ist grösser als ${MAX_LOAD_PROFILE_FILE_BYTES} Bytes.`,
    )
  }

  const isXlsx = /\.xlsx?$/i.test(document.filename.trim())
  return {
    content: isXlsx ? document.bytes : new TextDecoder().decode(document.bytes),
    fileName: document.filename,
    format: isXlsx ? 'xlsx' : 'csv',
  }
}

/**
 * Die HOCHGELADENE Brutto-PV-Erzeugung eines Zählpunkts — `null` heisst „keine Reihe in dieser
 * Rechnung".
 *
 * ── ⚠ DREI BEDINGUNGEN, UND JEDE EINZELNE IST EIN ECHTER ZUSTAND DER STATION ──────────────────
 * `hasPv` muss beantwortet und bejaht sein; die Herkunft darf nicht `'generated'` lauten (die
 * sperrt den Lauf schon weiter oben, hier steht sie als zweites Netz); und es muss eine
 * Dokument-Kennung geben. Fehlt allein die Kennung, ist die Frage mit „ja" beantwortet und die
 * Datei noch nicht eingelesen — dann wird OHNE Brutto-PV gerechnet, wie im öffentlichen Rechner
 * ohne PV-Upload. Die Modulflächen (`_pvArrays`) allein ergeben keine Erzeugungsreihe.
 *
 * ⚠ EIN LESE- ODER PARSE-FEHLER BRICHT AB, statt wie im Rechner als `pvError` weitergereicht zu
 * werden. Dort steht ein Mensch davor, der die Meldung sieht und weiterklicken darf; hier läuft die
 * Rechnung ohne Aufsicht, und eine still übergangene Erzeugungsreihe ergäbe genau das Ergebnis, das
 * vollständig aussieht und die halbe Anlage nicht kennt.
 */
async function readPvProfileFromDraft(
  draft: Record<string, unknown>,
  ports: MeteringPointAnalysisPorts,
  country: Country | undefined,
): Promise<ParsedPv | null> {
  if (draft[PV_UPLOAD_DRAFT_KEYS.present] !== true) return null
  if (draft[PV_UPLOAD_DRAFT_KEYS.profileSource] === PV_GENERATED_PROFILE_SOURCE) return null

  const documentId = draft[PV_UPLOAD_DRAFT_KEYS.sourceDocumentId]
  if (typeof documentId !== 'string' || documentId.trim() === '') return null

  const document = await readParsableDocument(ports, documentId, {
    label: 'PV-Erzeugungsdatei',
    notFound: 'pv_document_not_found',
    tooLarge: 'pv_file_too_large',
  })

  const parsed = parsePvProfile(document, parseOptionsFor(country))
  if (!parsed.ok) {
    // Dieselbe Zweiteilung wie beim Lastgang: „nicht eindeutig" ist etwas anderes als „nicht lesbar".
    if (parsed.kind === 'needs_mapping') {
      const issues = parsed.issues.map((issue) => issue.message).join(' · ')
      throw new MeteringPointAnalysisError(
        'pv_profile_needs_mapping',
        `Die PV-Erzeugungsdatei ist nicht eindeutig lesbar und braucht eine bestätigte Zuordnung: ${issues}`,
      )
    }
    throw new MeteringPointAnalysisError(
      'pv_profile_unreadable',
      unreadableMessage('Die PV-Erzeugungsdatei', parsed.error, 'pv_profile'),
    )
  }

  return { fileName: document.fileName, profile: parsed.profile, dataQuality: parsed.dataQuality }
}

// Ein falsches Messraster bekommt den Satz für den Anwender, nicht den Fehlercode (Altbestände mit 60 min).
function unreadableMessage(
  label: string,
  error: { code: string; message: string },
  kind: IntervalFileKind,
): string {
  return error.code === 'wrong_interval'
    ? `${label} lässt sich nicht verwenden: ${parseErrorMessage(error, kind)}`
    : `${label} konnte nicht gelesen werden (${error.code}): ${error.message}`
}

/** Der Monatsvergleich des gemessenen Laufs — auch ohne Börsenseite (fehlende dynamische Konditionen). */
function comparisonOf(result: AnalysisResult): MonthlyCostComparison | undefined {
  return result.tariffOptimization?.monthlyComparison
}

/** Ohne Jahreskapitel trägt das Szenario keine Jahresreihung — sie gälte für nichts im Report. */
function withoutAnnualBasis(scenario: AnnualScenario): AnnualScenario {
  const { devices: _devices, switchPlan: _switchPlan, ...rest } = scenario
  return rest
}

/** Eine Verweigerung der Engine wird zum benannten Abbruch dieses Laufs, mit ihrer Meldung. */
function refusalToError(error: AnalysisRefusedError): MeteringPointAnalysisError {
  return new MeteringPointAnalysisError(error.refusal.reason, error.message)
}

function computeOrRefuse(
  ...args: Parameters<typeof computeAnalysis>
): ReturnType<typeof computeAnalysis> {
  try {
    return computeAnalysis(...args)
  } catch (error) {
    if (error instanceof AnalysisRefusedError) throw refusalToError(error)
    throw error
  }
}
