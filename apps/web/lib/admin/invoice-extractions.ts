import {
  BILLING_MODELS,
  BILLING_MODEL_LABELS,
  DEFAULT_DRAFT_BILLING_MODEL,
  INVOICE_MERGE_FIELD_KEYS,
  INVOICE_MERGE_FIELD_LABELS,
  METERING_VARIANTS,
  METERING_VARIANT_LABELS,
  NETZBETREIBER_DRAFT_KEY,
  NETZBETREIBER_IDS,
  NETZBETREIBER_LABELS,
  NETZEBENEN,
  SUPPLIER_PRICE_BASIS_DRAFT_KEY,
  SUPPLIER_PRICE_KEYS,
  enteredFromNet,
  hasSupplierPrices,
  mergeInvoiceExtractions,
  parseInvoiceExtraction,
  supplierPricesOnNetBasis,
  tariffParamsSchema,
  type BillingModel,
  type InvoiceExtraction,
  type InvoiceMergeFieldKey,
  type PriceBasis,
} from 'shared'

import type { DraftValue } from '@/lib/project-chat/draft'
import { formatKwh } from './format'
import { ANNUAL_CONSUMPTION_KWH_KEY } from './standard-profile'

/**
 * B24, Teil 1 — DIE GELESENEN RECHNUNGEN EINES ZÄHLPUNKTS, reine Hälfte.
 *
 * REIN: kein `server-only`, kein `next/*`, kein Supabase-Client. Wie bei `standard-profile.ts` ist
 * das keine Stilfrage — die Server Action SCHREIBT die Einträge, die Station ZEIGT sie, und beide
 * müssen dieselbe Auslegung benutzen. Zwei Fassungen liefen beim nächsten Umbau auseinander, und
 * der Fehlschlag wäre still: die Station zeigte „noch keine Rechnung gelesen", während die
 * zusammengeführten Werte längst im Entwurf stehen. Dazu prüft `apps/web` `lib/**` — was hier
 * steht, ist der Teil dieser Station, der sich ohne Browser messen lässt.
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ EIN ZWEITER SEITENEINTRAG IM ENTWURF, NACH DEM VORBILD VON `_provenance`
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Der Entwurf (`platform.metering_points.draft`) wird gegen `tariffParamsSchema` geprüft, sobald er
 * die Engine erreicht. Ein Array gelesener Rechnungen ist dort KEIN Feld — es steht deshalb unter
 * einem eigenen Schlüssel daneben, genau wie die Herkunftsvermerke (`DRAFT_PROVENANCE_KEY` in
 * `lib/project-chat/draft.ts`). Das trägt aus demselben Grund: `tariffParamsSchema` ist ein
 * gewöhnliches `z.object` OHNE `.strict()` — zod entfernt unbekannte Schlüssel beim Auswerten und
 * meldet keinen Fehler (in `draft.test.ts` gemessen, nicht angenommen).
 *
 * ⚠ AUFLAGE, wortgleich zur dortigen: der Schlüssel darf nie zu einem Contract-Feldnamen werden.
 * `invoiceExtractionsKeyCollidesWithContract()` macht daraus eine Prüfung statt einer Hoffnung.
 *
 * ── ⚠ WARUM DIE EINZELNEN EXTRAKTIONEN ÜBERHAUPT AUFBEWAHRT WERDEN ────────────────────────────
 * Der Aufruf ist WIEDERHOLBAR: eine zweite Rechnung kommt zu den bestehenden dazu. Die Regel aus
 * `mergeInvoiceExtractions` („Einigkeit übernimmt, Widerspruch bleibt leer") braucht dafür ALLE
 * bisher gelesenen Rechnungen — aus dem zusammengeführten Stand allein liesse sie sich nicht
 * fortschreiben. Nur den Merge zu speichern hiesse: die zweite Rechnung bestätigt oder widerlegt
 * einen Wert, und niemand könnte mehr sagen, auf welchen Dokumenten er beruhte.
 *
 * ── WAS HIER NICHT STEHT ──────────────────────────────────────────────────────────────────────
 * Der ABRECHNUNGSZEITRAUM der einzelnen Rechnungen reist in den Einträgen mit (er ist Teil von
 * `InvoiceExtraction`), wird aber von dieser Station weder verglichen noch angezeigt. Der Abgleich
 * gegen den Lastgang-Zeitraum ist `check_data_consistency` bzw. der KI-Check — eine zweite,
 * daneben laufende Prüfung wäre eine zweite Wahrheit über dieselbe Frage.
 */
export const DRAFT_INVOICE_EXTRACTIONS_KEY = '_invoiceExtractions'

/**
 * Wie viele Rechnungen eine Auswahl der Rechnung-Station entgegennimmt.
 *
 * Eine fachliche Obergrenze und Kostenbremse (jede Datei ist ein abrechenbarer Modellaufruf), keine
 * technische: jede Rechnung geht direkt in den Storage und wird in einem eigenen Request gelesen.
 * Steht hier statt in einer `'use server'`-Datei, weil Station, Abschluss und Tests sie lesen.
 */
export const MAX_INVOICES_PER_SELECTION = 50

/**
 * „Für diesen Zählpunkt gibt es bewusst keine Tarifangabe."
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ EIN DRITTES SIGNAL NEBEN UPLOAD UND HANDEINGABE — und es beantwortet eine andere Frage
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Bis hierher kannte diese Station genau zwei Zustände, und beide sind AUSSAGEN über Werte: es
 * wurden Rechnungen gelesen (`DRAFT_INVOICE_EXTRACTIONS_KEY` + die übernommenen Felder), oder es
 * wurden welche von Hand eingetippt. Was fehlte, ist die dritte, ebenso legitime Antwort: „wir
 * haben keine und bekommen keine" — der Anschluss ist neu, die Rechnung liegt beim Steuerberater,
 * oder der Kunde will sie schlicht nicht herausgeben.
 *
 * Ohne dieses Feld ist dieser Fall von „die Station wurde noch nicht besucht" NICHT zu
 * unterscheiden: beide sehen im Entwurf identisch aus (kein Eintrag, keine Tarifwerte). Genau
 * diese Unterscheidung ist aber die, auf die es später ankommt — ein fehlender Tarif ist eine
 * LÜCKE, die der KI-Check benennen muss; ein ausdrücklich übersprungener ist eine ENTSCHEIDUNG,
 * die er nicht erneut aufwerfen soll. Dieselbe Trennlinie, die `hasPv`/`hasBattery` für ihre
 * Stationen ziehen (`pv-draft.ts`, `battery-draft.ts`).
 *
 * ⚠ BOOLEAN, und das ist hier ausnahmsweise die unproblematische Wahl: bei den Beträgen ist
 * `Number('')` gleich `0` und damit ein still erfundener Wert (s. `readManualNumber`); `false` ist
 * dagegen eindeutig und entsteht nie versehentlich — es steht im Entwurf ausschliesslich dort, wo
 * es ein Schreibweg ausdrücklich hingeschrieben hat.
 *
 * ── ⚠ ES IST KEIN `tariffParamsSchema`-FELD, UND DAS IST IN ORDNUNG ───────────────────────────
 * Wortgleich zu `hasPv`: der Entwurf ist eine Sammlung von Angaben, nicht das Contract-Objekt
 * selbst; `tariffParamsSchema` ist ein `z.object` OHNE `.strict()`, zod entfernt unbekannte
 * Schlüssel beim Auswerten und meldet keinen Fehler. Folge: `check_draft_completeness` führt das
 * Feld als `unknown_field` — es zählt nicht zur Vollständigkeit des Tarif-Contracts, und das ist
 * richtig: es IST keine Tarifangabe, es ist die Aussage, dass keine kommt.
 *
 * ── ⚠ ES WIRD VON BEIDEN RICHTUNGEN GESCHRIEBEN ──────────────────────────────────────────────
 * `true` vom Überspringen-Weg, `false` von jedem erfolgreichen Upload UND von der Handeingabe (s.
 * dort). Ein späterer echter Beleg WIDERLEGT die frühere Entscheidung; ohne das Zurücksetzen
 * stünden beide Angaben gleichzeitig im Entwurf, und ein späterer Leser müsste raten, welche gilt.
 */
export const INVOICE_SKIPPED_KEY = 'invoiceSkipped'

/** Eine gelesene Rechnung: das abgelegte Dokument, sein Name und das, was daraus gelesen wurde. */
export type StoredInvoiceExtraction = {
  /** Die Kennung in `platform.project_documents` — der Bezug zur abgelegten Datei. */
  documentId: string
  /**
   * Der Dateiname, wie der Admin ihn hochgeladen hat.
   *
   * Denormalisiert und ausdrücklich nicht über `documentId` nachgeschlagen: die Station zeigt die
   * Liste bei JEDEM Rendern, und ein zweiter Wrapper-Aufruf dafür wäre ein Roundtrip für eine
   * Zeichenkette, die sich nie ändert. Dieselbe Überlegung wie bei `analyses.customer_label`.
   */
  filename: string
  extraction: InvoiceExtraction
  /** H3: die vom Admin gewählte Preisbasis, wenn die Rechnung selbst sie nicht eindeutig nennt. */
  supplierPriceBasisChosen?: PriceBasis
  /** Vom Admin korrigierter Abrechnungszeitraum; `extraction` behält den gelesenen. */
  billingPeriodOverride?: BillingPeriodOverride
}

/** Ein korrigierter Abrechnungszeitraum (ISO-Daten, beide inklusive) mit Zeitpunkt der Korrektur. */
export type BillingPeriodOverride = { from: string; to: string; at: string }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

function readBillingPeriodOverride(value: unknown): BillingPeriodOverride | null {
  const raw = asObject(value)
  const { from, to, at } = raw ?? {}
  if (typeof from !== 'string' || typeof to !== 'string' || typeof at !== 'string') return null
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to) || from > to) return null
  return { from, to, at }
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

/**
 * Liest die gelesenen Rechnungen aus einem Entwurf. Ein fehlender oder kaputter Seiteneintrag
 * ergibt `[]`.
 *
 * ⚠ DEFENSIV WIE JEDER `jsonb`-LESER DIESES REPOS. Der Typ ist eine Behauptung über das, was die
 * Action einmal geschrieben hat; die Spalte nimmt alles an. Ein Eintrag ohne Kennung oder Namen
 * wird ÜBERSPRUNGEN statt mit einem Platzhalter gefüllt — „Rechnung —" in der Liste sähe aus wie
 * ein gelesenes Dokument und wäre keines.
 *
 * Die Extraktion selbst läuft durch `parseInvoiceExtraction`: dieselbe fail-closed-Auswertung, die
 * auch die Modellantwort nimmt. Sie wirft nie und rettet nie — was nicht als sauberer Wert
 * ankommt, ist `null`. Damit kann ein von Hand verändertes `jsonb` hier keinen Wert erfinden.
 */
export function readStoredInvoiceExtractions(
  draft: Record<string, unknown>,
): StoredInvoiceExtraction[] {
  const raw = draft[DRAFT_INVOICE_EXTRACTIONS_KEY]
  if (!Array.isArray(raw)) return []

  const rows: StoredInvoiceExtraction[] = []
  for (const entry of raw) {
    const row = asObject(entry)
    const documentId = row?.documentId
    const filename = row?.filename
    if (typeof documentId !== 'string' || documentId === '') continue
    if (typeof filename !== 'string' || filename.trim() === '') continue
    const chosen = row?.supplierPriceBasisChosen
    const override = readBillingPeriodOverride(row?.billingPeriodOverride)
    rows.push({
      documentId,
      filename: filename.trim(),
      extraction: parseInvoiceExtraction(row?.extraction),
      ...(chosen === 'net' || chosen === 'gross' ? { supplierPriceBasisChosen: chosen } : {}),
      ...(override ? { billingPeriodOverride: override } : {}),
    })
  }
  return rows
}

/**
 * Setzt den Seiteneintrag. Reine Funktion — sie gibt einen neuen Entwurf zurück.
 *
 * ⚠ Der Wrapper `update_metering_point_draft` ERSETZT den Entwurf, er verschmilzt ihn nicht. Der
 * Aufrufer muss also den vollständigen, FRISCH gelesenen Entwurf hineingeben; dieselbe Auflage wie
 * bei `setDraftField`, und aus demselben Grund (eine flache Verschmelzung könnte einen Schlüssel
 * nie wieder entfernen).
 */
export function withStoredInvoiceExtractions(
  draft: Record<string, unknown>,
  entries: readonly StoredInvoiceExtraction[],
): Record<string, unknown> {
  return { ...draft, [DRAFT_INVOICE_EXTRACTIONS_KEY]: entries }
}

/**
 * Die Merge-Felder, die in den Entwurf geschrieben werden — seit dem 16.09.2026 ALLE.
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ `netzbetreiber` STAND HIER BIS DAHIN AUSDRÜCKLICH NICHT DRIN, UND DIE BEGRÜNDUNG WAR DER FEHLER
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Sie lautete: er sei kein `tariffParamsSchema`-Feld und stünde im Entwurf nur als ungeprüfter
 * Schlüssel. Das galt, solange der Entwurf ausschliesslich als GANZES gegen den Contract geprüft
 * wurde. Seit D3 liest ihn eine benannte Abbildung unter einem benannten Schlüssel
 * (`NETZBETREIBER_DRAFT_KEY`, `shared`), die Handeingabe schreibt ihn seither, und
 * `report-render-actions.ts` liest genau diesen Schlüssel.
 *
 * Die Folge der alten Regel war still und genau die teure Sorte: die Station ZEIGTE „Wiener Netze"
 * (die Anzeige führt den Wert seit jeher, s. `invoiceMergeDisplayRows`), der Entwurf trug ihn
 * nicht, und ein Report nach einem reinen Rechnungs-Scan ging mit `netzbetreiber: null` heraus —
 * ohne dass irgendwo etwas fehlschlug.
 */
/** H3: die Basis, in der die Lieferantenpreise dieser Rechnung stehen — `null` = unklar. */
export function supplierPriceBasisOf(entry: StoredInvoiceExtraction): PriceBasis | null {
  return entry.supplierPriceBasisChosen ?? entry.extraction.supplierPriceBasis
}

/** Rechnungen mit Lieferantenpreisen, deren Basis noch ein Mensch wählen muss. */
export function invoicesAwaitingPriceBasis(
  entries: readonly StoredInvoiceExtraction[],
): StoredInvoiceExtraction[] {
  return entries.filter(
    (entry) => hasSupplierPrices(entry.extraction) && supplierPriceBasisOf(entry) === null,
  )
}

/**
 * H3 — die gelesenen Rechnungen, gefaltet auf NETTO: brutto abgelesene Lieferantenpreise werden
 * umgerechnet, solche mit unklarer Basis zurückgehalten. `supplierPriceBasis` ist die Basis, die
 * der Entwurf neben den Nettowerten festhält (die der ersten Rechnung, deren Preise eingehen).
 */
export function foldStoredInvoices(
  entries: readonly StoredInvoiceExtraction[],
  knownOperatorIds: KnownOperatorIds = NETZBETREIBER_IDS,
) {
  const { merged, conflicts } = mergeInvoiceExtractions(nettedInvoiceExtractions(entries))
  const counted = entries.find(
    (entry) => hasSupplierPrices(entry.extraction) && supplierPriceBasisOf(entry) !== null,
  )
  return {
    merged,
    conflicts,
    values: invoiceDraftValues(merged, knownOperatorIds),
    supplierPriceBasis: counted ? supplierPriceBasisOf(counted) : null,
  }
}

/**
 * Die EINE Stelle, an der eine Zeitraum-Korrektur wirkt. Aus dem gelesenen Zeitraum abgeleitete
 * Parserwerte (z. B. der tagesanteilig nachgerechnete Leistungspreis) bleiben bewusst unverändert.
 */
export function effectiveInvoiceExtraction(entry: StoredInvoiceExtraction): InvoiceExtraction {
  const override = entry.billingPeriodOverride
  if (!override) return entry.extraction
  return {
    ...entry.extraction,
    billingPeriodFrom: override.from,
    billingPeriodTo: override.to,
    billingPeriodAssumed: false,
  }
}

/** Die Extraktionen, wie `foldStoredInvoices` sie zusammenführt: Lieferantenpreise netto, unklare Basis → null. */
export function nettedInvoiceExtractions(entries: readonly StoredInvoiceExtraction[]) {
  return entries.map((entry) =>
    supplierPricesOnNetBasis(effectiveInvoiceExtraction(entry), supplierPriceBasisOf(entry)),
  )
}

/** H3: die Basis der eingegangenen Lieferantenpreise in den Entwurf — nur wenn es eine gibt. */
export function withInvoicePriceBasis(
  draft: Record<string, unknown>,
  fold: { supplierPriceBasis: PriceBasis | null },
): Record<string, unknown> {
  return fold.supplierPriceBasis === null
    ? draft
    : { ...draft, [SUPPLIER_PRICE_BASIS_DRAFT_KEY]: fold.supplierPriceBasis }
}

/** Formularfeld der Preisbasis in der Handeingabe — dieselbe Konstante in Formular und Action. */
export const MANUAL_PRICE_BASIS_FIELD = 'priceBasis'

/** `'net'`/`'gross'` oder `null` (nicht gewählt) — ein fremder Wert zählt als nicht gewählt. */
export function readPriceBasisField(raw: FormDataEntryValue | null): PriceBasis | null {
  return raw === 'net' || raw === 'gross' ? raw : null
}

/** Ein Lieferantenpreis-Feld der Handeingabe? Nur diese werden zwischen netto/brutto umgerechnet. */
export function isSupplierPriceField(key: string): boolean {
  return (SUPPLIER_PRICE_KEYS as readonly string[]).includes(key)
}

export const INVOICE_DRAFT_FIELD_KEYS: readonly InvoiceMergeFieldKey[] = INVOICE_MERGE_FIELD_KEYS

/**
 * Die Betreiber-Kennungen, die die Handeingabe zur Auswahl stellt — Vorgabe ist der AT-Katalog.
 * Für ein Projekt eines anderen Landes reicht der Aufrufer dessen Liste herein
 * (`gridOperatorOptionsFor`), sonst gälte ein österreichischer Betreiber dort als bekannt.
 */
export type KnownOperatorIds = readonly string[]

/** Ist der gelesene Betreiber eine der Kennungen, die auch die Handeingabe zur Auswahl stellt? */
function isKnownNetzbetreiber(
  value: string | number,
  knownOperatorIds: KnownOperatorIds = NETZBETREIBER_IDS,
): boolean {
  return knownOperatorIds.includes(String(value))
}

/** Ein Wert, fertig für `setDraftField` — Feldname im Entwurf und der Wert in Contract-Form. */
export type InvoiceDraftValue = { field: string; value: DraftValue }

/**
 * Der Feldname im Entwurf.
 *
 * ⚠ NEUN DER ZEHN HEISSEN IM CONTRACT GENAUSO; der Jahresverbrauch hat im Repo bereits eine
 * benannte Konstante, weil ihn der Standardprofil-Zweig unter demselben Schlüssel schreibt
 * (`ANNUAL_CONSUMPTION_KWH_KEY`). Sie wird hier BENUTZT statt ein zweites Mal ausgeschrieben: die
 * beiden Wege füllen dasselbe Feld, und ein Auseinanderlaufen wäre still — die Station zeigte
 * dauerhaft „kein Jahresverbrauch hinterlegt", während der Wert daneben im Entwurf steht.
 */
export function draftFieldFor(key: InvoiceMergeFieldKey): string {
  if (key === 'annualConsumptionKwh') return ANNUAL_CONSUMPTION_KWH_KEY
  // Heute dieselbe Zeichenkette — über die Konstante, damit es das auch nach einer Umbenennung in
  // `shared` bleibt. Denselben Schlüssel schreibt die Handeingabe und liest der Report.
  if (key === 'netzbetreiber') return NETZBETREIBER_DRAFT_KEY
  return key
}

/**
 * Die Netzebene, wie sie im Contract steht.
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ DAS EINZIGE FELD, DAS UMGEFORMT WIRD — und ohne die Umformung wäre der Entwurf UNGÜLTIG
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Der Rechnungs-Scan liefert die Netzebene als ZAHL (`InvoiceScanNetzebene = 3|4|5|6|7`);
 * `tariffParamsSchema.netzebene` ist dagegen `z.string().optional()` (dort als „Metadatum"
 * kommentiert). Eine Zahl dort eingetragen ist kein Tippfehler, sondern ein SCHEMA-VERSTOSS: die
 * Vollständigkeitsprüfung (`checkDraftCompleteness`) meldete sie dauerhaft unter `invalid`, und
 * `complete` wäre für jeden Zählpunkt, dessen Rechnung gelesen wurde, unerreichbar — bei einem
 * Feld, das an keiner Rechnung beteiligt ist. Der Fehlschlag wäre still: gespeichert würde die
 * Zahl trotzdem.
 *
 * Geschrieben wird deshalb `NE 5` und nicht `5`. Das ist das Format, in dem der EINZIGE bisherige
 * Erzeuger dieses Feldes es schreibt (`apps/website/components/flow/step-tariff.tsx`,
 * `tariffInput.netzebene = ` + „NE ${netzebene}"). Eine zweite Schreibweise daneben wäre genau
 * die Doppelung, die dieses Repo sonst vermeidet — und das Feld wird nirgends zurückgelesen
 * (gemessen: `packages/engine` kennt es gar nicht, der Rechner zeigt es nur an).
 */
export function netzebeneDraftValue(value: string | number): string {
  return `NE ${value}`
}

/**
 * Die Werte des zusammengeführten Standes, fertig zum Eintragen.
 *
 * Ein Feld ohne Wert erscheint gar nicht — weder als `null` noch als Platzhalter. Der Entwurf ist
 * eine Sammlung von Angaben, und „dazu sagt keine der Rechnungen etwas" ist keine.
 *
 * ⚠ EIN WIDERSPRUCH ERSCHEINT DAMIT EBENFALLS NICHT: `mergeInvoiceExtractions` setzt das Feld in
 * diesem Fall auf `null`. Ein zuvor übernommener Wert bleibt dadurch im Entwurf STEHEN — er wird
 * nicht entfernt. Das ist Absicht und die schonendere Richtung (der Wert kann inzwischen von Hand
 * korrigiert worden sein); damit es niemandem entgeht, nennt die Station den Widerspruch
 * ausdrücklich und weist auf den stehengebliebenen Wert hin.
 */
export function invoiceDraftValues(
  merged: InvoiceExtraction,
  knownOperatorIds: KnownOperatorIds = NETZBETREIBER_IDS,
): InvoiceDraftValue[] {
  const values: InvoiceDraftValue[] = []
  for (const key of INVOICE_DRAFT_FIELD_KEYS) {
    const value = invoiceDraftValueFor(key, mergeFieldValue(merged, key), knownOperatorIds)
    if (value !== null) values.push(value)
  }
  return values
}

/** Ein einzelner Merge-Wert in Entwurfsform — `null`, wenn er nicht eingetragen wird. */
export function invoiceDraftValueFor(
  key: InvoiceMergeFieldKey,
  raw: string | number | null,
  knownOperatorIds: KnownOperatorIds = NETZBETREIBER_IDS,
): InvoiceDraftValue | null {
  if (raw === null) return null
  /*
   * ⚠ NUR EINE BEKANNTE KENNUNG WIRD ÜBERNOMMEN, und es wird NICHTS zugeordnet. Der Scan liefert
   * den Betreiber bereits als Aufzählungswert (`parseInvoiceExtraction` → `oneOf`), diese Prüfung
   * ist die zweite, örtliche Absicherung derselben Zusage: was der Handeingabe-Auswahl nicht
   * entspricht, bleibt weg. Einen Freitextnamen auf eine der drei Kennungen zu raten wäre eine
   * eigene Entscheidung — und eine falsch geratene Zuständigkeit sähe im Report aus wie eine
   * abgelesene.
   */
  if (key === 'netzbetreiber' && !isKnownNetzbetreiber(raw, knownOperatorIds)) return null
  return {
    field: draftFieldFor(key),
    value: key === 'netzebene' ? netzebeneDraftValue(raw) : raw,
  }
}

/** Liest ein Merge-Feld aus einer Extraktion, egal ob es im Kopf oder unter `rates` steht. */
function mergeFieldValue(
  extraction: InvoiceExtraction,
  key: InvoiceMergeFieldKey,
): string | number | null {
  if (key === 'netzbetreiber') return extraction.netzbetreiber
  if (key === 'netzebene') return extraction.netzebene
  if (key === 'meteringVariant') return extraction.meteringVariant
  if (key === 'billingModel') return extraction.billingModel
  if (key === 'annualConsumptionKwh') return extraction.annualConsumptionKwh
  return extraction.rates[key]
}

/**
 * Die Einheit hinter einem Betrag.
 *
 * Sie steht hier und nicht in der Komponente, weil ein Betrag ohne Einheit keine Angabe ist:
 * „Leistungspreis 82,92" und „Arbeitspreis 82,92" wären dieselbe Zeile, meinten aber €/kW·Jahr
 * gegen ct/kWh. Die vier Kopffelder tragen keine — sie sind keine Beträge.
 */
const FIELD_UNITS: Partial<Record<InvoiceMergeFieldKey, string>> = {
  leistungspreisEurPerKwYear: '€ / kW und Jahr',
  minBillableKw: 'kW',
  arbeitspreisNetzCtPerKwh: 'ct/kWh',
  energyPriceCtPerKwh: 'ct/kWh',
  energyPriceNightCtPerKwh: 'ct/kWh',
  einspeiseverguetungCtPerKwh: 'ct/kWh',
  supplierBaseFeeEurPerMonth: '€ / Monat',
}

const AMOUNT = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 3 })

/** Ein Feld des zusammengeführten Standes, fertig für die Anzeige. */
export type InvoiceMergeDisplayRow = { key: InvoiceMergeFieldKey; label: string; text: string }

/**
 * Was aus allen gelesenen Rechnungen übereinstimmend hervorgeht — fertig formatiert.
 *
 * Felder ohne Wert erscheinen NICHT. Eine Liste mit zehn „—" sähe aus, als wäre der Scan
 * gescheitert; tatsächlich sagt eine Rechnung typischerweise zu drei oder vier Feldern etwas.
 *
 * ⚠ `netzbetreiber` IST dabei — seit dem 16.09.2026 genau wie beim Schreiben. Bis dahin zeigte
 * diese Liste ihn als einziges Feld, das der Entwurf nicht bekam; das war der Fehler, nicht die
 * Anzeige (s. `INVOICE_DRAFT_FIELD_KEYS`).
 */
export function invoiceMergeDisplayRows(merged: InvoiceExtraction): InvoiceMergeDisplayRow[] {
  const rows: InvoiceMergeDisplayRow[] = []
  for (const key of INVOICE_MERGE_FIELD_KEYS) {
    const raw = mergeFieldValue(merged, key)
    if (raw === null) continue
    const note = key === 'energyPriceCtPerKwh' ? energyPriceNote(merged.energyPriceBasis) : ''
    rows.push({
      key,
      label: INVOICE_MERGE_FIELD_LABELS[key],
      text: `${invoiceFieldDisplayValue(key, raw)}${note}`,
    })
  }
  return rows
}

/**
 * Der Zusatz hinter dem Arbeitspreis eines VARIABLEN Tarifs.
 *
 * ⚠ Er steht da, weil die Zahl bei einem solchen Tarif nicht mehr auf der Rechnung zu finden ist:
 * sie ist der verbrauchsgewichtete Schnitt über deren Monatszeilen (`invoice-scan.ts`). Wer den
 * Wert gegenprüfen will, sucht ihn sonst vergeblich und hält ihn für falsch abgelesen. Beim
 * gewöhnlichen Tarif mit einem Satz (`stated`) bleibt die Zeile unverändert ohne Zusatz.
 */
function energyPriceNote(basis: InvoiceExtraction['energyPriceBasis']): string {
  if (basis === 'weighted') return ' (verbrauchsgewichteter Schnitt der Monatszeilen)'
  if (basis === 'weighted_unverified') {
    return ' (verbrauchsgewichteter Schnitt der Monatszeilen — Gesamtverbrauch nicht gegengeprüft)'
  }
  return ''
}

/** Ein Rechnungsfeld mit Einheit, wie die Station es zeigt — auch für die Auswahl bei Widersprüchen. */
export function invoiceFieldDisplayValue(key: InvoiceMergeFieldKey, raw: string | number): string {
  if (key === 'netzbetreiber') {
    return NETZBETREIBER_LABELS[raw as keyof typeof NETZBETREIBER_LABELS] ?? String(raw)
  }
  if (key === 'netzebene') return `Netzebene ${raw}`
  if (key === 'meteringVariant') {
    return METERING_VARIANT_LABELS[raw as keyof typeof METERING_VARIANT_LABELS] ?? String(raw)
  }
  if (key === 'billingModel') {
    return BILLING_MODEL_LABELS[raw as keyof typeof BILLING_MODEL_LABELS] ?? String(raw)
  }
  if (key === 'annualConsumptionKwh') return formatKwh(typeof raw === 'number' ? raw : null)

  const unit = FIELD_UNITS[key]
  const amount = typeof raw === 'number' ? AMOUNT.format(raw) : String(raw)
  return unit ? `${amount} ${unit}` : amount
}

/** Die Anzeigenamen widersprüchlicher Felder — dieselbe Liste, dieselben Bezeichnungen. */
export function invoiceConflictLabels(conflicts: readonly InvoiceMergeFieldKey[]): string[] {
  return conflicts.map((key) => INVOICE_MERGE_FIELD_LABELS[key])
}

/**
 * ⚠ Der Seiteneintrag darf keinen Contract-Feldnamen verdecken. Als Funktion statt als Kommentar,
 * damit der Test sie gegen die echten Schlüssel laufen lassen kann — wortgleich zur Vorkehrung bei
 * `_provenance`.
 */
export function invoiceExtractionsKeyCollidesWithContract(): boolean {
  return DRAFT_INVOICE_EXTRACTIONS_KEY in tariffParamsSchema.shape
}

/**
 * Die Tarifwerte, die die Handeingabe schreibt — in genau dieser Reihenfolge.
 *
 * ⚠ SIE STEHT HIER UND NICHT IN DER SERVER ACTION, obwohl die sie schreibt: `readManualTariffDraft`
 * darunter liest DIESELBEN Felder wieder heraus, und die Station befüllt ihr Formular daraus. Zwei
 * Listen liefen beim nächsten zusätzlichen Feld auseinander, und zwar still — gespeichert würde es,
 * angezeigt nicht, und die Station sähe für dieses eine Feld weiterhin leer aus. Ausserdem ist
 * `data-entry-actions-rechnung.ts` eine `'use server'`-Datei: dort sind nur asynchrone Funktionen
 * exportierbar, eine geteilte Konstante kann darin gar nicht wohnen.
 */
export const MANUAL_TARIFF_NUMBER_FIELDS = [
  'energyPriceCtPerKwh',
  'energyPriceNightCtPerKwh',
  'einspeiseverguetungCtPerKwh',
  'supplierBaseFeeEurPerMonth',
  'leistungspreisEurPerKwYear',
  'minBillableKw',
  'annualConsumptionKwh',
] as const satisfies readonly InvoiceMergeFieldKey[]

/**
 * Der Lieferanten-Aufschlag in Formular und Entwurf. Nicht Teil von `MANUAL_TARIFF_NUMBER_FIELDS`:
 * der Rechnungs-Scan kennt ihn nicht, und er wird immer netto eingetragen (keine Basis-Umrechnung).
 */
export const SUPPLIER_SURCHARGE_FIELD = 'supplierSurchargeCtPerKwh'
export const SUPPLIER_SURCHARGE_LABEL_FIELD = 'supplierSurchargeLabel'

/** Der erfasste Stand eines Zählpunkts, fertig als Formularwerte der Handeingabe. */
export type ManualTariffDraft = {
  /**
   * H3: in welcher Basis die Lieferantenpreise in `numbers` stehen. `''` = im Entwurf nicht
   * erfasst (vor H3 gespeichert) — die Zahlen stehen dann unverändert, wie gerechnet (netto).
   */
  priceBasis: PriceBasis | ''
  /** Die Kennung des Netzbetreibers, oder `''` — der leere Wert der Auswahl. */
  operatorId: string
  /** Die Netzebene als blosse Ziffer (`'7'`), wie das Auswahlfeld sie führt. */
  netzebene: string
  meteringVariant: string
  /**
   * Das Abrechnungsmodell — IMMER einer der drei Werte, nie `''`.
   *
   * ⚠ DAS EINZIGE FELD DIESER STRUKTUR OHNE LEEREN ZUSTAND, und das ist der ganze Punkt. Es ist im
   * Contract PFLICHT; solange es keine Station erhob, entschied es ein unsichtbarer Vorgabewert in
   * `mapDraftToTariffParams`. Eine Auswahl mit „— bitte wählen —" hätte daraus einen Pflichtfehler
   * gemacht, den niemand auflösen kann, der die Frage nicht versteht. Stattdessen steht ein Wert
   * da, und `billingModelConfirmed` sagt, ob ihn schon jemand bestätigt hat.
   */
  billingModel: BillingModel
  /**
   * Steht das Modell bereits im Entwurf — hat es also ein Mensch übernommen?
   *
   * `false` heisst „das ist unser Vorschlag, noch von niemandem bestätigt". Die Station sagt das
   * sichtbar dazu; ohne die Unterscheidung sähe ein Vorgabewert genauso aus wie eine getroffene
   * Wahl, und genau das war der Zustand vorher.
   */
  billingModelConfirmed: boolean
  /** Die sieben Zahlenfelder als Eingabetext, Schlüssel wie im Formular. */
  numbers: Record<(typeof MANUAL_TARIFF_NUMBER_FIELDS)[number], string>
  /** Der Lieferanten-Aufschlag (immer netto) und seine Bezeichnung als Eingabetext. */
  supplierSurcharge: string
  supplierSurchargeLabel: string
}

/**
 * Zahl → Formularwert. Deutsches Dezimalkomma, KEIN Tausendertrennzeichen.
 *
 * ⚠ Bewusst nicht über `Intl.NumberFormat('de-AT')` — dieselbe Regel und derselbe Grund wie bei
 * `formatBatteryNumber`: das setzt ab 1000 ein schmales geschütztes Leerzeichen, und
 * `readManualNumber` in der Server Action weist so etwas als unbrauchbar ab. Der wieder angezeigte
 * Wert wäre dann genau der, den das eigene Formular nicht mehr annimmt (der Jahresverbrauch liegt
 * immer über 1000).
 */
function manualNumberText(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  return String(value).replace('.', ',')
}

/**
 * Was zu diesem Zählpunkt bereits an Tarifwerten im Entwurf steht — damit die Handeingabe es
 * WIEDER ANZEIGT statt leer aufzumachen.
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ DIE GEGENRICHTUNG ZU `saveMeteringPointManualTariffAction`, UND SIE HAT GEFEHLT
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Die Handeingabe schrieb ihre Werte in den Entwurf, las sie aber nie zurück: alle Felder starteten
 * auf `''`. Wer Werte eintrug, die Station verliess und zurückkam, stand vor einem leeren Formular
 * — und es gab in der ganzen Station keine zweite Stelle, die sie gezeigt hätte (`InvoiceSummary`
 * hängt an den gelesenen RECHNUNGEN, nicht am Entwurf). Gespeichert war alles; sichtbar nichts.
 *
 * ⚠ ES WIRD OHNE RÜCKSICHT AUF DIE HERKUNFT GELESEN. Ein Wert aus einem Rechnungs-Scan steht unter
 * denselben Schlüsseln und erscheint deshalb ebenfalls im Formular. Das ist richtig: das Formular
 * behauptet nicht „das haben Sie getippt", sondern zeigt den erfassten Stand dieses Zählpunkts —
 * und genau den soll korrigieren können, wer ihn korrigieren will (Prinzip 1: die Rechnung des
 * Kunden schlägt jede Tabelle, und dafür muss man den Wert sehen).
 *
 * ⚠ DIE NETZEBENE WIRD ZURÜCKGEFORMT. Im Entwurf steht `NE 7` (`netzebeneDraftValue`), das
 * Auswahlfeld führt `7`. Ohne die Rückformung fände `<select>` seine Option nicht und stünde auf
 * „— bitte wählen —", obwohl die Angabe da ist — und mit ihr verschwände auch die Messvariante,
 * deren Feld an der Netzebene hängt.
 */
export function readManualTariffDraft(
  draft: Record<string, unknown>,
  /** Die Vorgabe für einen Entwurf ohne Lieferantenpreise — nach Segment (heim → brutto). */
  defaultPriceBasis: PriceBasis = 'net',
  knownOperatorIds: KnownOperatorIds = NETZBETREIBER_IDS,
): ManualTariffDraft {
  const operatorRaw = draft[NETZBETREIBER_DRAFT_KEY]
  const storedBasis = draft[SUPPLIER_PRICE_BASIS_DRAFT_KEY]
  const hasPrices = SUPPLIER_PRICE_KEYS.some((key) => typeof draft[draftFieldFor(key)] === 'number')
  const priceBasis: PriceBasis | '' =
    storedBasis === 'net' || storedBasis === 'gross'
      ? storedBasis
      : hasPrices
        ? ''
        : defaultPriceBasis
  const surchargeLabelRaw = draft[SUPPLIER_SURCHARGE_LABEL_FIELD]
  const netzebeneRaw = draft.netzebene
  const variantRaw = draft.meteringVariant

  const numbers = {} as ManualTariffDraft['numbers']
  for (const key of MANUAL_TARIFF_NUMBER_FIELDS) {
    const value = draft[draftFieldFor(key)]
    // Im Entwurf steht netto; gezeigt wird in der Basis, in der eingegeben wurde.
    numbers[key] = manualNumberText(
      priceBasis !== '' && typeof value === 'number' && isSupplierPriceField(key)
        ? enteredFromNet(value, priceBasis)
        : value,
    )
  }

  /*
   * ⚠ Der Vorschlag kommt aus dem Rechnungs-Scan, wenn er einen geliefert hat, sonst aus dem
   * Vorgabewert der Engine. Beide Wege enden im selben Auswahlfeld — was sie unterscheidet, ist
   * nicht der Wert, sondern der Satz daneben (s. `billingModelConfirmed`).
   */
  const billingModelRaw = draft.billingModel
  const confirmed =
    typeof billingModelRaw === 'string' &&
    (BILLING_MODELS as readonly string[]).includes(billingModelRaw)

  return {
    priceBasis,
    operatorId:
      typeof operatorRaw === 'string' && isKnownNetzbetreiber(operatorRaw, knownOperatorIds)
        ? operatorRaw
        : '',
    netzebene: readNetzebeneDigit(netzebeneRaw),
    billingModel: confirmed ? (billingModelRaw as BillingModel) : DEFAULT_DRAFT_BILLING_MODEL,
    billingModelConfirmed: confirmed,
    /*
     * Nur eine der geführten Varianten — ein fremder Wert im `jsonb` liesse das Auswahlfeld sonst
     * auf „— bitte wählen —" stehen und wäre beim nächsten Speichern trotzdem mitgeschickt.
     */
    meteringVariant:
      typeof variantRaw === 'string' && (METERING_VARIANTS as readonly string[]).includes(variantRaw)
        ? variantRaw
        : '',
    numbers,
    supplierSurcharge: manualNumberText(draft[SUPPLIER_SURCHARGE_FIELD]),
    supplierSurchargeLabel: typeof surchargeLabelRaw === 'string' ? surchargeLabelRaw : '',
  }
}

/**
 * `NE 7` → `'7'`. Alles, was keine geführte Netzebene ergibt, wird zu `''` — geraten wird nicht,
 * und eine erfundene Ziffer fände im Auswahlfeld ohnehin keine Option.
 */
function readNetzebeneDigit(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const digits = raw.trim().replace(/^NE\s*/i, '')
  const value = Number(digits)
  return (NETZEBENEN as readonly number[]).includes(value) ? String(value) : ''
}

/** Steht überhaupt ein Tarifwert im Entwurf? Für die Station: die Handeingabe offen zeigen oder nicht. */
export function manualTariffDraftIsEmpty(values: ManualTariffDraft): boolean {
  return (
    values.operatorId === '' &&
    values.netzebene === '' &&
    values.meteringVariant === '' &&
    // ⚠ Nur das BESTÄTIGTE Modell zählt: der blosse Vorschlag steht immer da und machte diese
    // Prüfung sonst für jeden Zählpunkt `false` — die Station klappte die Handeingabe dann auch
    // dort auf, wo nachweislich nichts erfasst ist.
    !values.billingModelConfirmed &&
    Object.values(values.numbers).every((text) => text === '') &&
    values.supplierSurcharge === ''
  )
}
