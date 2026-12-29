import type { PvOutageMonth } from 'engine'
import {
  NETZBETREIBER_IDS,
  comparisonTariffSourceSchema,
  isCountry,
  isIsoCalendarDate,
  PV_STAGES,
  parseNetzebeneDraftValue,
  parseResolvedOutlookAssumptions,
  parseSubsidyNote,
  readReportSectionSelection,
  type AnalysisResult,
  type BatteryCatalogMeta,
  type Country,
  type DisplayPriceBasis,
  type LoadProfile,
  type NetzbetreiberId,
  type PvStage,
  type ReportSectionSelection,
  type ResolvedOutlookAssumptions,
} from 'shared'

import {
  defaultReportTitle,
  formatAnalysisPeriod,
  formatPrintedAt,
  reportSubtitle,
  tariffVintageNoteForInvoices,
} from './derive'
import { TARIFF_SOURCE_UNTRACKED } from './types'
import type {
  ComparisonTariffOrigin,
  PdfReportAnalysis,
  PdfReportEstimatedPv,
  PdfReportInput,
  PdfReportInvoicePeriod,
  PdfReportTariffProvenance,
} from './types'

/**
 * D12 Abschluss — aus einer Report-Übergabe (`platform.report_render_requests`) die Eingangsgrössen
 * des PDF-Reports bauen.
 *
 * ── ⚠ DIESE DATEI DARF `@react-pdf/renderer` NICHT ANFASSEN ────────────────────────────────────
 * Dieselbe Auflage wie bei `derive.ts` und `basis.ts`: sie wird aus einer Route heraus statisch
 * importiert, und ein Wert-Import aus `./render`/`./document` zöge den Lazy-Chunk (≈ 307 kB gzip)
 * in deren First Load. Der Weg dorthin bleibt der dynamische Import in `download.ts`.
 *
 * ── WAS HIER NICHT ENTSTEHT ───────────────────────────────────────────────────────────────────
 * Keine Rechnung. Ergebnis und Lastgang kommen fertig gerechnet aus der Übergabe (gerechnet hat
 * `apps/web`, D12 Teil 2); was hier passiert, ist ausschliesslich das Zusammensetzen der Felder,
 * die `PdfReportInput` ausser diesen beiden noch verlangt.
 */

/**
 * Die Felder aus `report_input_meta`, die dieser Weg LIEST.
 *
 * ⚠ Der schreibende Schritt legt elf ab (`apps/web/lib/admin/report-render-actions.ts`). Hier
 * stehen neun — und die zwei übrigen fehlen nicht versehentlich: `meteringPointId`/`projectId`
 * sind Rückverfolgung für den Admin-Bereich und haben auf einem Kundendokument nichts zu suchen.
 *
 * ⚠ `netzbetreiber` STAND BIS ZUM D9-VORGRIFF NICHT HIER, mit der Begründung, er würde eine
 * Tarifherkunft BEHAUPTEN, die es nicht gibt. Die Sorge war richtig, der Schluss zu weit: er reist
 * als blosse ANGABE mit und benennt weder einen Tarifstand noch die Frage, die
 * `TARIFF_SOURCE_UNTRACKED` offen lässt (s. `basis.ts`).
 */
export type ReportRenderMeta = {
  /** Die Kundenbezeichnung fürs Deckblatt. `null` = keine hinterlegt. */
  customerLabel: string | null
  /**
   * Der Netzbetreiber des Zählpunkts. `null` = keiner hinterlegt ODER eine Kennung, die dieses Repo
   * nicht kennt — beides führt zu demselben Report ohne Namen (s. `readMeta`).
   */
  netzbetreiber: NetzbetreiberId | null
  /**
   * Anzeigename eines Betreibers ausserhalb des AT-Katalogs (`operator_name` der gerechneten
   * Netzentgelt-Zeile). `null` = keiner übergeben; dann bleibt der Report ohne Namen wie bisher.
   */
  netzbetreiberName: string | null
  /** Das Land des Projekts. `null` = nicht übergeben (ältere Übergaben) oder unbekannt. */
  country: Country | null
  /** Herkunft des Vergleichstarifs; `null` = keine erfasst oder eine ältere Übergabe. */
  comparisonTariffOrigin: ComparisonTariffOrigin | null
  /** Die Netzebene aus dem Entwurf (3–7). `null` = keine brauchbare Angabe. */
  netzebene: number | null
  /**
   * Die Grundgebühr des Lieferanten. `null` heisst „keine Angabe" und ist NICHT 0 — gelesen wird
   * sie für GENAU einen Satz (`tariffVintageNote`), s. unten.
   */
  supplierBaseFeeEurPerMonth: number | null
  /**
   * D5 — ob es an diesem Zählpunkt eine PV-Anlage gibt. `null` = die Frage wurde nie beantwortet,
   * und das ist NICHT `false` (s. `readPvDraft` auf der Schreibseite).
   */
  hasPv: boolean | null
  /**
   * Bestehend oder geplant (`PV_STAGES`, `shared`). `null` = keine Anlage ODER eine Übergabe aus
   * einer Fassung, die die Stufe noch nicht führte — beides wird als `'existing'` gelesen, dem
   * Zustand jedes vor dem 22.09.2026 erfassten Zählpunkts.
   */
  pvStage: PvStage | null
  /**
   * Die erfasste Nennleistung der PV-Anlage in kWp (Summe über alle Modulflächen). `null` = keine
   * erfasst ODER eine Übergabe aus einer Fassung, die sie noch nicht führte — beide führen zu
   * demselben Satz ohne Klammerwert (s. `PdfReportInput.pvPeakPowerKwp`).
   */
  pvPeakPowerKwp: number | null
  /**
   * D5 — Monate ohne erkennbaren Mittagseinbruch, gerechnet im Analyse-Lauf. Leer heisst „nichts
   * gefunden" UND „eine Übergabe aus einer Fassung, die den Befund noch nicht führte" — beide
   * führen zu keinem Hinweis, und keiner der beiden behauptet, die Anlage sei in Ordnung.
   */
  pvOutageMonths: PvOutageMonth[]
  /**
   * D9 — die rohen Herkunftsangaben der Tarifseite (s. `PdfReportTariffProvenance`).
   *
   * ⚠ Leere Listen heissen „es gibt nichts zu belegen" UND „eine Übergabe aus einer Fassung vor D9
   * führt die Angaben nicht" — beide führen in der Tabelle zur ausgeschriebenen Leerstelle, und
   * keine von beiden behauptet einen Preisblatt-Stand.
   */
  tariffProvenance: PdfReportTariffProvenance
  /**
   * Report-Baukasten C — welche der vier abwählbaren Bausteine der Admin stehen lassen wollte.
   *
   * ⚠ `undefined` heisst ALLE VIER und ist hier nicht bloss Vorsicht: eine Übergabe lebt 24
   * Stunden, es liegen zum Zeitpunkt jedes Deployments also Zeilen ohne das Feld in der Tabelle.
   * Fiele die Abwesenheit auf „nichts zeigen", verlöre ein bereits verschickter Report beim Öffnen
   * vier Bausteine — und niemand sähe, warum. Die leere Liste ist davon unterschieden: sie ist die
   * ausgeübte Wahl.
   */
  optionalSections: ReportSectionSelection
  /**
   * K3c — Preisstand und Wirkungsgrad-Herkunft der Katalog-Geräte, als Wertkopie aus dem Lauf.
   * `undefined` bei älteren Übergaben und bei leerem Katalog; der Report nennt dann die Lücke.
   */
  batteryCatalogMeta: Record<string, BatteryCatalogMeta> | undefined
  /** H3 — fehlt bei älteren Übergaben; dann netto, wie jeder Report davor. */
  priceDisplay: DisplayPriceBasis | undefined
  /** Outlook-Annahmen als eingefrorene Werte; `null` bei fehlender oder ungültiger Angabe (kein Rückfall auf die Tabelle). */
  outlookAssumptions: ResolvedOutlookAssumptions | null
  /** Förderhinweis für die Kurzfassung; `null` bei fehlender oder ungültiger Angabe. */
  subsidyNote: string | null
  /** Die Mindestleistung fehlte und wurde mit 0 gerechnet (Annahme). Fehlt bei allen übrigen Übergaben. */
  minBillableKwAssumed: boolean
  /** Der Arbeitspreis des Entwurfs trägt den Rechnungs-Vermerk. Fehlt bei älteren Übergaben. */
  priceFromInvoice: boolean
  /** Die Grundgebühr trägt den Rechnungs-Vermerk. Fehlt bei älteren Übergaben. */
  baseFeeFromInvoice: boolean
  /** Bestands-PV steckt im Lastgang, ohne Einspeise- und Erzeugungsdaten. Fehlt bei älteren Übergaben. */
  gridProfileContainsPv: boolean
  /** Gemessene Leistungen je Messwert des Lastgangs, nur im Modus `measured_peaks`; sonst `null`. */
  measuredGridPowerKw: number[] | null
  /** Angaben zur abgezogenen Ertragsschätzung; `null` ohne Schätzung und bei älteren Übergaben. */
  estimatedPv: PdfReportEstimatedPv | null
}

/** Eine gelesene, nicht abgelaufene Übergabe. */
export type ReportRenderRequest = {
  analysisResult: AnalysisResult
  loadProfile: LoadProfile
  meta: ReportRenderMeta
}

/**
 * Die EINE Meldung für jeden Fall, in dem es nichts zu zeigen gibt.
 *
 * ── ⚠ SIE UNTERSCHEIDET BEWUSST NICHT, WARUM ──────────────────────────────────────────────────
 * Unbekannte Kennung, abgelaufene Kennung und ein Lesefehler führen zu derselben Anzeige. Der
 * Wrapper trennt die ersten beiden schon in der Datenbank nicht (`get_report_render_request`
 * antwortet in beiden Fällen leer, Begründung dort) — eine Oberfläche, die sie doch trennte, nähme
 * genau den Schutz zurück, der den unangemeldeten Leseweg trägt: sie machte das Raten von
 * Kennungen zu einer Suche mit Rückmeldung.
 *
 * Sie steht als Konstante NEBEN `readRenderRequest`, damit „eine Meldung" nachprüfbar ist und nicht
 * bloss behauptet: es gibt genau einen Zustand `unavailable` und genau einen Text dazu.
 */
export const REPORT_UNAVAILABLE =
  'Dieser Report ist nicht verfügbar. Die Übergabe läuft nach 24 Stunden ab — bitte im ' +
  'Admin-Bereich eine neue erzeugen lassen.'

/** Was aus der Antwort des Wrappers herauskommt — mehr als diese zwei Zustände gibt es nicht. */
export type RenderRequestReadout =
  | { status: 'ok'; request: ReportRenderRequest }
  | { status: 'unavailable' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Die Antwort von `public.get_report_render_request` lesen.
 *
 * ⚠ Nimmt `data` UND `error` entgegen und nicht nur die Zeilen: eine fehlgeschlagene Abfrage (auch
 * eine mit unpassend geformter Kennung, 22P02) darf nicht als „leer" durchrutschen und auch nicht
 * als eigener Zustand nach aussen — s. `REPORT_UNAVAILABLE`.
 *
 * Die Prüfung der zwei jsonb-Spalten ist bewusst FLACH (Objekt, und der Lastgang hat Messwerte):
 * geschrieben hat sie ein Admin-Wrapper aus einem echten Engine-Lauf, nicht ein Browser. Was hier
 * abzufangen ist, ist die leere/abgelaufene Antwort — nicht ein von Hand verändertes `jsonb`.
 */
export function readRenderRequest(result: { data: unknown; error: unknown }): RenderRequestReadout {
  if (result.error != null) return { status: 'unavailable' }

  const row = Array.isArray(result.data) ? result.data[0] : result.data
  if (!isRecord(row)) return { status: 'unavailable' }

  const analysisResult = row.analysis_result
  const loadProfile = row.load_profile
  if (!isRecord(analysisResult)) return { status: 'unavailable' }
  if (!isRecord(loadProfile) || !Array.isArray(loadProfile.readings)) {
    return { status: 'unavailable' }
  }

  return {
    status: 'ok',
    request: {
      analysisResult: analysisResult as unknown as AnalysisResult,
      loadProfile: loadProfile as unknown as LoadProfile,
      meta: readMeta(row.report_input_meta),
    },
  }
}

/**
 * ⚠ Ein fehlender oder fremd getypter Wert fällt auf `null` — dieselbe Regel wie auf der
 * Schreibseite. `report_input_meta` ist in der Migration ausdrücklich ohne Struktur; eine Übergabe
 * aus einer älteren Fassung trägt die Felder womöglich gar nicht, und ein Deckblatt mit
 * `[object Object]` statt einer Firma wäre schlimmer als eines ohne Firma.
 */
/** Ein fremder Wert aus einem von Hand veränderten `jsonb` wird verworfen, nicht geraten. */
function readComparisonTariffOrigin(value: unknown): ComparisonTariffOrigin | null {
  if (!isRecord(value)) return null
  const source = comparisonTariffSourceSchema.safeParse(value.source)
  const origin: ComparisonTariffOrigin = {
    ...(source.success ? { source: source.data } : {}),
    ...(isIsoCalendarDate(value.offerDate) ? { offerDate: value.offerDate } : {}),
    ...(value.enteredPriceBasis === 'gross' ? { enteredPriceBasis: 'gross' as const } : {}),
  }
  return Object.keys(origin).length > 0 ? origin : null
}

function readMeta(value: unknown): ReportRenderMeta {
  const meta = isRecord(value) ? value : {}
  const label = meta.customerLabel
  const baseFee = meta.supplierBaseFeeEurPerMonth
  const hasPv = meta.hasPv
  const pvStage = meta.pvStage
  const pvKwp = meta.pvPeakPowerKwp
  return {
    customerLabel: typeof label === 'string' && label !== '' ? label : null,
    netzbetreiber: readNetzbetreiber(meta.netzbetreiber),
    netzbetreiberName:
      typeof meta.netzbetreiberName === 'string' && meta.netzbetreiberName.trim() !== ''
        ? meta.netzbetreiberName.trim()
        : null,
    country: isCountry(meta.country) ? meta.country : null,
    comparisonTariffOrigin: readComparisonTariffOrigin(meta.comparisonTariffOrigin),
    netzebene: parseNetzebeneDraftValue(meta.netzebene),
    supplierBaseFeeEurPerMonth: typeof baseFee === 'number' ? baseFee : null,
    /* Strikt `true`/`false` — `'true'` oder `1` sähen wie eine Antwort aus und sind keine. */
    hasPv: hasPv === true ? true : hasPv === false ? false : null,
    /* Ein fremder Wert aus einem von Hand veränderten `jsonb` wird verworfen, nicht geraten. */
    pvStage: (PV_STAGES as readonly unknown[]).includes(pvStage) ? (pvStage as PvStage) : null,
    /* ⚠ `> 0` und nicht bloss „ist eine Zahl": eine 0-kWp-Anlage wäre keine, und `NaN` aus einem
       von Hand veränderten `jsonb` stünde sonst als „(NaN kWp)" auf einem Kundendokument. */
    pvPeakPowerKwp: typeof pvKwp === 'number' && Number.isFinite(pvKwp) && pvKwp > 0 ? pvKwp : null,
    pvOutageMonths: readPvOutageMonths(meta.pvOutageMonths),
    tariffProvenance: {
      gridTariffValidFrom: readIsoDates(meta.gridTariffValidFrom),
      invoicePeriods: readInvoicePeriods(meta.invoicePeriods),
    },
    optionalSections: readReportSectionSelection(meta.optionalSections),
    batteryCatalogMeta: readBatteryCatalogMeta(meta.batteryCatalogMeta),
    priceDisplay:
      meta.priceDisplay === 'gross' || meta.priceDisplay === 'net' ? meta.priceDisplay : undefined,
    outlookAssumptions: parseResolvedOutlookAssumptions(meta.outlookAssumptions),
    subsidyNote: parseSubsidyNote(meta.subsidyNote),
    minBillableKwAssumed: meta.minBillableKwAssumed === true,
    priceFromInvoice: meta.priceFromInvoice === true,
    baseFeeFromInvoice: meta.baseFeeFromInvoice === true,
    gridProfileContainsPv: meta.gridProfileContainsPv === true,
    measuredGridPowerKw: readPowerSeries(meta.measuredGridPowerKw),
    estimatedPv: readEstimatedPv(meta.estimatedPv),
  }
}

/** Ohne lesbare Wetterjahre keine Angabe — sie tragen den Hinweis; alles übrige darf fehlen. */
function readEstimatedPv(value: unknown): PdfReportEstimatedPv | null {
  if (!isRecord(value) || !isRecord(value.weatherYears)) return null
  const finite = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null
  const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
  const from = finite(value.weatherYears.from)
  const to = finite(value.weatherYears.to)
  if (from === null || to === null) return null
  const spread = isRecord(value.spread) ? value.spread : {}
  const meanKwh = finite(spread.meanKwh)
  const spreadPercent = finite(spread.spreadPercent)
  return {
    weatherYears: { from, to },
    arrayCount: finite(value.arrayCount) ?? 0,
    totalPeakPowerKwp: finite(value.totalPeakPowerKwp),
    postalCode: text(value.postalCode),
    locationName: text(value.locationName),
    spread: meanKwh === null || spreadPercent === null ? null : { meanKwh, spreadPercent },
  }
}

function readPowerSeries(value: unknown): number[] | null {
  return Array.isArray(value) && value.every((kw) => Number.isFinite(kw)) ? (value as number[]) : null
}

/**
 * Der gemessene Lastgang aus der Übergabe. Zugeordnet wird je Index, deshalb nur bei gleicher Länge;
 * ohne aktiven Modus im Ergebnis bleibt eine mitgeschickte Reihe unbeachtet.
 */
function measuredLoadProfileOf({
  analysisResult,
  loadProfile,
  meta,
}: ReportRenderRequest): LoadProfile | null {
  const kw = meta.measuredGridPowerKw
  if (analysisResult.assumptions.estimatedPvPeakMode !== 'measured_peaks') return null
  if (kw === null || kw.length !== loadProfile.readings.length) return null
  const { pvSource: _estimated, ...measured } = loadProfile
  return {
    ...measured,
    readings: loadProfile.readings.map((r, i) => ({ ...r, gridPowerKw: kw[i]! })),
  }
}

/** Ein unbrauchbarer Eintrag fällt einzeln weg — das Gerät zeigt dann die Lücke statt einer falschen Angabe. */
function readBatteryCatalogMeta(value: unknown): Record<string, BatteryCatalogMeta> | undefined {
  if (!isRecord(value)) return undefined
  const out: Record<string, BatteryCatalogMeta> = {}
  for (const [id, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue
    const { memodoId, priceAsOf, rteSource, listPriceNet, installationPriceAsOf } = entry
    if (typeof listPriceNet !== 'number' || !Number.isFinite(listPriceNet)) continue
    if (memodoId !== null && typeof memodoId !== 'number') continue
    if (priceAsOf !== null && !isIsoDate(priceAsOf)) continue
    if (rteSource !== null && typeof rteSource !== 'string') continue
    out[id] = {
      memodoId,
      priceAsOf,
      rteSource,
      listPriceNet,
      // K4: ein unlesbarer Preisstand der Pauschale kostet nur ihn, nicht die übrigen Beiwerte.
      ...(installationPriceAsOf === null || isIsoDate(installationPriceAsOf)
        ? { installationPriceAsOf }
        : {}),
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

/**
 * ⚠ JEDER EINTRAG EINZELN GEPRÜFT, und ein unbrauchbarer lässt die ganze Liste fallen — dieselbe
 * Strenge und derselbe Grund wie bei `readPvOutageMonths`: was hier durchrutscht, steht als
 * Gültigkeitsdatum auf einem Kundendokument, und ein `Invalid Date` in der Datenquellen-Tabelle
 * wäre schlimmer als die ausgeschriebene Leerstelle.
 */
function readIsoDates(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const dates: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry)) return []
    dates.push(entry)
  }
  return dates
}

/**
 * ⚠ EIN EINTRAG OHNE JEDE ZEITANGABE WIRD ÜBERSPRUNGEN, nicht mit Platzhaltern gefüllt — er
 * belegte nichts und stünde trotzdem als Quelle da. `assumed` wird strikt auf `true`/`false`
 * geprüft; alles andere fällt auf `null` („es gibt keinen Zeitraum-Vermerk") statt auf `true`.
 */
function readInvoicePeriods(value: unknown): PdfReportInvoicePeriod[] {
  if (!Array.isArray(value)) return []
  const periods: PdfReportInvoicePeriod[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return []
    const from = typeof entry.from === 'string' && entry.from !== '' ? entry.from : null
    const to = typeof entry.to === 'string' && entry.to !== '' ? entry.to : null
    if (from === null && to === null) continue
    const assumed = entry.assumed
    periods.push({ from, to, assumed: assumed === true ? true : assumed === false ? false : null })
  }
  return periods
}

/**
 * ⚠ JEDER EINTRAG WIRD EINZELN GEPRÜFT, und ein unbrauchbarer lässt die ganze Liste fallen.
 *
 * Anders als bei den zwei jsonb-Spalten der Übergabe (s. `readRenderRequest`) ist das hier keine
 * Übervorsicht: `report_input_meta` ist in der Migration ohne Struktur, und eine Übergabe aus einer
 * Fassung vor D5 trägt das Feld gar nicht. Was daraus wird, sind Monatsnamen auf einem
 * Kundendokument — ein `undefined 2025` in der Aufzählung wäre schlimmer als ein fehlender Hinweis.
 */
function readPvOutageMonths(value: unknown): PvOutageMonth[] {
  if (!Array.isArray(value)) return []

  const months: PvOutageMonth[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return []
    const { year, month, daysWithDayWindowData, minDayWindowKw } = entry
    if (typeof year !== 'number' || !Number.isFinite(year)) return []
    if (typeof month !== 'number' || month < 1 || month > 12) return []
    if (typeof daysWithDayWindowData !== 'number') return []
    if (typeof minDayWindowKw !== 'number') return []
    months.push({ year, month, daysWithDayWindowData, minDayWindowKw })
  }
  return months
}

/**
 * ⚠ GEGEN DIE BEKANNTEN KENNUNGEN GEPRÜFT, und eine unbekannte fällt auf `null`. Die Schreibseite
 * prüft bewusst NICHT gegen eine feste Liste (`grid_tariffs.operator_id` wächst mit dem Bestand) —
 * für die Anzeige ist das die falsche Freiheit: ohne Eintrag in `NETZBETREIBER_LABELS` gäbe es
 * keinen Namen, sondern nur die rohe Kennung, und `wiener_netze` auf einem Kundendokument sähe wie
 * ein Fehler aus. Ein fehlender Name ist die bessere Auskunft als ein technischer.
 */
function readNetzbetreiber(value: unknown): NetzbetreiberId | null {
  return (NETZBETREIBER_IDS as readonly string[]).includes(value as string)
    ? (value as NetzbetreiberId)
    : null
}

/**
 * Die Eingangsgrössen des Dokuments aus einer Übergabe.
 *
 * ⚠ `now` ist ein PARAMETER — dieselbe Regel wie bei `formatPrintedAt`/`tariffVintageNote`: eine
 * Funktion, die selbst auf die Uhr sieht, lässt sich gegen keinen Stichtag prüfen.
 */
export function buildReportInputFromRenderRequest(
  request: ReportRenderRequest,
  now: Date,
): PdfReportInput {
  const { analysisResult, loadProfile, meta } = request
  const measuredLoadProfile = measuredLoadProfileOf(request)

  return {
    /* Server-seitig gerechnet und über eine Übergabe gelesen — s. `PdfReportOrigin`. */
    origin: 'transfer',
    title: defaultReportTitle(analysisResult),
    subtitle: reportSubtitle(loadProfile),
    /*
     * ⚠ NUR die Firma. Weder Name noch Adresse werden auf diesem Weg erhoben — die Übergabe führt
     * sie nicht, und `platform.leads` hat für die Adresse ohnehin keine Spalte. Ein aus einer
     * anderen Angabe gebildeter Name stünde auf dem Deckblatt wie eine erfasste Angabe da.
     */
    customer: meta.customerLabel ? { company: meta.customerLabel } : undefined,
    period: formatAnalysisPeriod(loadProfile),
    printedAt: formatPrintedAt(now),
    analysis: reduceAnalysis(analysisResult, meta.pvStage),
    loadProfile,
    ...(measuredLoadProfile ? { measuredLoadProfile } : {}),
    /*
     * ⚠ IMMER der dritte Zustand. Dieser Weg entsteht aus einem Zählpunkt-Entwurf, und der hält
     * nicht fest, ob die Tarifwerte aus einer eingelesenen Netzrechnung, aus einer Handeingabe oder
     * aus dem Preisblatt-Vorschlag stammen. `null` behauptete die erste Herkunft, ein gebauter
     * `TariffSourceRef` eine geprüfte Katalog-Herkunft — beides wäre unbelegt (s. `types.ts`).
     */
    tariffSource: TARIFF_SOURCE_UNTRACKED,
    /* Ohne bekannten Netzbetreiber gar keine Angabe — der Satz steht dann wortgleich wie zuvor. */
    netzbetreiber: meta.netzbetreiber ?? undefined,
    // Nur ohne Katalog-Kennung: ein AT-Betreiber behält sein Code-Label und der Text bleibt gleich.
    ...(meta.netzbetreiber === null && meta.netzbetreiberName !== null
      ? { netzbetreiberName: meta.netzbetreiberName }
      : {}),
    netzebene: meta.netzebene ?? undefined,
    country: meta.country ?? undefined,
    ...(meta.comparisonTariffOrigin ? { comparisonTariffOrigin: meta.comparisonTariffOrigin } : {}),
    ...(meta.minBillableKwAssumed ? { minBillableKwAssumed: true } : {}),
    ...(meta.priceFromInvoice ? { priceFromInvoice: true } : {}),
    ...(meta.baseFeeFromInvoice ? { baseFeeFromInvoice: true } : {}),
    ...(meta.gridProfileContainsPv ? { gridProfileContainsPv: true } : {}),
    tariffVintage: tariffVintageNoteForInvoices(
      loadProfile,
      /* Ohne Angabe nennt der Satz die Grundgebühr nicht — die konservative Fassung. */
      { supplierBaseFeeEurPerMonth: meta.supplierBaseFeeEurPerMonth ?? undefined },
      meta.tariffProvenance.invoicePeriods,
      meta.priceFromInvoice,
      now,
    ),
    // Nur bei tatsächlich abgezogener Schätzung — dieselbe Bedingung wie im Schlusskapitel.
    estimatedPv:
      loadProfile.pvSource === 'estimated' ? (meta.estimatedPv ?? undefined) : undefined,
    /* D5 — beide Hälften bleiben getrennt; verknüpft werden sie im Kapitel (`basis.ts`). */
    hasPv: meta.hasPv ?? undefined,
    pvStage: meta.pvStage ?? undefined,
    /* Ohne erfasste Nennleistung steht der Satz der Zusammenfassung ohne Klammerwert. */
    pvPeakPowerKwp: meta.pvPeakPowerKwp ?? undefined,
    pvOutageMonths: meta.pvOutageMonths,
    /* D9 — die rohen Herkunftsangaben der Tarifseite; ausgewertet wird im Kapitel (`basis.ts`). */
    tariffProvenance: meta.tariffProvenance,
    /* Report-Baukasten C — die Admin-Auswahl; `undefined` heisst alle vier (s. `ReportRenderMeta`). */
    optionalSections: meta.optionalSections,
    batteryCatalogMeta: meta.batteryCatalogMeta,
    priceDisplay: meta.priceDisplay,
    outlookAssumptions: meta.outlookAssumptions,
    subsidyNote: meta.subsidyNote,
  }
}

/**
 * Jeder Schlüssel von `T` wird PFLICHT — der Werttyp bleibt unverändert und darf weiterhin
 * `undefined` sein. Das ist der Unterschied zu `Required<T>`, das auch das `undefined` entfernte.
 */
type Complete<T> = { [K in keyof Required<T>]: T[K] }

/**
 * Das Ergebnis auf die zehn Felder verengen, die das Dokument LIEST.
 *
 * ⚠ Ein `AnalysisResult` wäre strukturell zuweisbar — dann reiste `peaks` (samt Spitzenliste und
 * Verteilung) als elftes Feld mit, ohne dass es je gelesen wird. `PdfReportAnalysis` ist genau
 * dafür ein `Pick<…>`: der Typ sagt, was das Dokument braucht, und das Verengen hier hält den
 * übergebenen Wert daran (s. Kopf von `types.ts`).
 *
 * ⚠ DER RÜCKGABETYP IST `Complete<…>` UND NICHT `PdfReportAnalysis` — das ist der Wächter gegen
 * den Fehler, der hier bereits einmal passiert ist. `annualScenario` und `annualProjection` sind
 * auf `AnalysisResult` OPTIONAL; ein `Pick<…>` ist deshalb auch ohne sie erfüllt, und beide fielen
 * still weg. Am Ergebnis gemessen (Übergabe `362797a4`, 22.09.2026): die Analyse trug
 * `annualScenario`, das Dokument sah es nie, und das Kapitel „Was wäre, wenn wir ein ganzes Jahr
 * hätten?" erschien in keinem Report — ohne dass Build oder Typecheck etwas meldeten. Mit
 * `Complete<…>` bricht das Weglassen eines Feldes den Typecheck.
 *
 * `plannedPvValue` entsteht nur, wo es vorhanden ist (sonst kein Feld), und nie bei einer bestehenden
 * Anlage: Standardprofil minus Schätzung trägt es auch dort, ein Kapitel „geplante PV" wäre falsch.
 */
function reduceAnalysis(
  result: AnalysisResult,
  pvStage: PvStage | null,
): Complete<Omit<PdfReportAnalysis, 'plannedPvValue' | 'costsIncludePlannedPv' | 'ownContractEnteredName'>> &
  Pick<PdfReportAnalysis, 'plannedPvValue'> {
  return {
    ...(result.plannedPvValue && pvStage !== 'existing'
      ? { plannedPvValue: result.plannedPvValue }
      : {}),
    current: result.current,
    perBattery: result.perBattery,
    recommendation: result.recommendation,
    recommendedFixedPath: result.recommendedFixedPath,
    noRecommendationReason: result.noRecommendationReason,
    installationCoverage: result.installationCoverage,
    assumptions: result.assumptions,
    tariffOptimization: result.tariffOptimization,
    existingBatteryAnalysis: result.existingBatteryAnalysis,
    annualProjection: result.annualProjection,
    annualScenario: result.annualScenario,
    pvValue: result.pvValue,
    ratesAsOf: result.ratesAsOf,
    tariffSwitchPlan: result.tariffSwitchPlan,
    annualCosts: result.annualCosts,
    dataQuality: result.dataQuality,
  }
}
