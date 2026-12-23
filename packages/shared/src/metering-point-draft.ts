/**
 * D3 — WAS DER ENTWURF EINES ZÄHLPUNKTS (`platform.metering_points.draft`) FÜR EINEN ANALYSE-LAUF
 * MITBRINGEN MUSS, UND WAS IHN DAFÜR SPERRT.
 *
 * Der Entwurf ist ein `jsonb`-Objekt ohne Schlüssel-Bedingung: die Typisierung sitzt woanders
 * (`tariffParamsSchema`, s. Spaltenkommentar der Migration `20260911150000`). Was hier steht, sind
 * die zwei Angaben, die der Wizard schreibt, ohne dass der Contract sie kennt — und die Frage, ob
 * ein Entwurf für den heutigen Analyse-Weg überhaupt vollständig verarbeitbar ist.
 *
 * ── WARUM IN `shared` UND NICHT IN `apps/web` ─────────────────────────────────────────────────
 * Geschrieben wird der Entwurf in `apps/web` (Wizard-Stationen), GELESEN wird er seit D3 in
 * `packages/extractors` auf dem Weg zur Engine. Die beiden kennen einander nicht; `shared` ist das
 * einzige Paket, das beide führen. Zwei Listen derselben Schlüsselnamen liefen beim nächsten
 * Stationsumbau auseinander — und der Fehlschlag wäre still: eine PV-Anlage stünde im Entwurf, die
 * Sperre unten fände ihren Schlüssel nicht mehr, und die Analyse liefe OHNE sie durch und sähe
 * vollständig aus.
 */
import type { AnalysisTaxAssumptions } from './analysis-result'
import type { BatteryCatalogCategory } from './battery-catalog-loader'
import { resolveDynamicTariff, type DynamicSupplierTariff } from './tariff-pricing'
import {
  SUBSIDY_PROGRAM_LABEL_MAX,
  SUBSIDY_PROGRAMS_MAX,
  type FinancialParams,
  type SubsidyProgram,
} from './financial'
import {
  BILLING_MODELS,
  DEFAULT_DRAFT_BILLING_MODEL,
  tariffParamsSchema,
  isIsoCalendarDate,
  type BillingModel,
  type PriceBasis,
} from './tariff'

/**
 * Fehlt die Mindestleistung bei einem Anschluss mit Leistungsmessung und kW-Abrechnung, wird ohne
 * Untergrenze (0) gerechnet statt abgebrochen — eine 0 kann den abgerechneten kW-Wert nie anheben,
 * erfindet also weder Kosten noch Ersparnis. Eine Definition für die Abbildung (`engine`) UND den
 * Report-Vermerk (`apps/web`), damit „gerechnet mit 0" und „ausgewiesen als Annahme" nie auseinanderlaufen.
 */
export function draftMinBillableKwDefaults(
  draft: Record<string, unknown>,
  billingModelOverride?: BillingModel,
): boolean {
  if (draft.minBillableKw !== undefined && draft.minBillableKw !== null) return false
  if (draft.meteringVariant !== 'mit_leistungsmessung') return false
  // Ohne Leistungspreis gibt es keinen Sockel — das ist keine Annahme, sondern die Rechenfolge.
  if (draft.leistungspreisEurPerKwYear === 0) return false
  const model = billingModelOverride ?? draft.billingModel ?? DEFAULT_DRAFT_BILLING_MODEL
  return (BILLING_MODELS as readonly unknown[]).includes(model)
}

/**
 * Ob `mapDraftToTariffParams` für eine FEHLENDE Mindestleistung 0 einsetzt — dieselbe Bedingung für
 * die Abbildung (`engine`) und die Vollständigkeitsprüfung des Assistenten (`apps/web`), damit der
 * Assistent nicht nach einem Wert fragt, den die Rechnung gar nicht braucht.
 */
export function minBillableKwFallsBackToZero(
  draft: Record<string, unknown>,
  billingModelOverride?: BillingModel,
): boolean {
  const leistungspreis = draft.leistungspreisEurPerKwYear
  if (leistungspreis === 0) return true
  // „Ohne Leistungsmessung" ohne genannten Leistungspreis setzt die Abbildung den Leistungspreis auf 0.
  if (
    draft.meteringVariant === 'ohne_leistungsmessung' &&
    (leistungspreis === undefined || leistungspreis === null)
  ) {
    return true
  }
  return draftMinBillableKwDefaults({ ...draft, minBillableKw: undefined }, billingModelOverride)
}

/**
 * Ob `mapDraftToTariffParams` für einen FEHLENDEN Leistungspreis 0 einsetzt, weil die Netzentgelt-Zeile
 * Benutzungsdauer-Stufen trägt: dann rechnet die Engine den Leistungsteil aus den Stufen, der Skalar
 * ist wirkungslos. Dieselbe Bedingung für Abbildung und Vollständigkeitsprüfung; `hasDemandTiers`
 * kennt nur der Aufrufer, der die Netzentgelt-Zeilen lädt. Die Mindestleistungs-Regeln oben lesen
 * den Entwurf und behandeln einen leeren Leistungspreis dabei wie einen gesetzten (nur `0` zählt).
 */
export function demandPriceFallsBackToZero(
  draft: Record<string, unknown>,
  options: { hasDemandTiers?: boolean },
): boolean {
  const leistungspreis = draft.leistungspreisEurPerKwYear
  return (
    options.hasDemandTiers === true && (leistungspreis === undefined || leistungspreis === null)
  )
}

/**
 * Der Netzbetreiber im Entwurf.
 *
 * ── ⚠ ER WAR BIS ZUM 16.09.2026 AUSDRÜCKLICH NICHT IM ENTWURF ─────────────────────────────────
 * `invoice-extractions.ts` und `saveMeteringPointManualTariffAction` begründeten das gleichlautend:
 * er ist kein `tariffParamsSchema`-Feld und „würde beim nächsten Auswerten stillschweigend
 * entfernt". Das stimmte, solange der Entwurf nur als GANZES gegen den Contract geprüft wurde.
 * Seit D3 liest ihn eine benannte Abbildung Feld für Feld (`mapDraftToTariffParams`), und die
 * Alternative wäre die teurere: die Zuständigkeit stünde dann ausschliesslich im Formularzustand
 * eines Bildschirms, der beim Neuladen weg ist — dieselbe Feststellung, aus der `meteringVariant`
 * in den Contract gehoben wurde (B24, Delta §3.4).
 *
 * ⚠ ER GEHT TROTZDEM NICHT IN DIE RECHNUNG EIN, und das ist kein Versehen: `TariffParams` hat für
 * ihn kein Feld, und D3 hält die Herkunftsangaben (`tariffSource`, sieben Felder) ausdrücklich als
 * offene Entscheidung fest. Er steht im Entwurf als ANGABE, nicht als Rechengrösse — der Weg in
 * den Report ist ein eigener Schritt.
 */
export const NETZBETREIBER_DRAFT_KEY = 'netzbetreiber'

/**
 * Die Netzebene aus dem Entwurf zurück als ZAHL — `null` heisst „keine brauchbare Angabe".
 *
 * ── ⚠ WARUM ES DIE RÜCKUMFORMUNG ÜBERHAUPT BRAUCHT ────────────────────────────────────────────
 * Im Entwurf steht die Netzebene als TEXT (`NE 5`, s. `netzebeneDraftValue` in
 * `apps/web/lib/admin/invoice-extractions.ts`) — `tariffParamsSchema.netzebene` ist ein String, und
 * eine Zahl dort wäre ein Schema-Verstoss. Die Netzentgelt-Abfrage braucht sie dagegen als Zahl
 * (`grid_tariffs.netzebene` ist `integer`). Genau eine Stelle formt deshalb zurück.
 *
 * ⚠ SIE STEHT IN `shared` UND NICHT IN EINER DER BEIDEN APPS: `apps/web` liest sie für die Abfrage,
 * `packages/extractors` für die Entscheidung über die Messvariante. Zweimal geschrieben liefen die
 * beiden beim nächsten Schreibformat auseinander — und der Fehlschlag wäre still: die Abfrage fände
 * keine Zeile, und der Hebel fiele mit „keine Netzentgelt-Daten" aus, obwohl sie gepflegt ist.
 *
 * ── WAS SIE ANNIMMT ───────────────────────────────────────────────────────────────────────────
 * `NE 5`, `NE5`, `5` und die blanke Zahl `5`. Die Form ohne Präfix ist kein Zugeständnis an
 * Bequemlichkeit, sondern der reale Bestand: ein Entwurf kann von Hand oder über das Chat-Werkzeug
 * (`set_draft_field`) geschrieben sein, und dort schreibt niemand ein Präfix. Alles andere ergibt
 * `null` — geworfen wird NIE: ein von Hand veränderter `jsonb` darf einen Analyse-Lauf nicht mit
 * einem Ausnahmefehler abbrechen, er darf ihn nur ohne Netzentgelt-Seite rechnen lassen.
 *
 * Die Grenze 3–7 ist der CHECK der Tabelle. Ein Wert ausserhalb ist in der Datenbank nicht
 * auffindbar; ihn durchzureichen ergäbe eine Abfrage, die garantiert leer antwortet.
 */
export function parseNetzebeneDraftValue(raw: unknown): number | null {
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw : null
  if (text === null) return null
  const match = /^(?:NE\s*)?([3-7])$/i.exec(text.trim())
  return match === null ? null : Number(match[1])
}

/**
 * Der Betrachtungshorizont (Jahre) eines Analyse-Laufs aus dem Wizard-Entwurf.
 *
 * ⚠ EIGENER WERT NEBEN `DEFAULT_HORIZON_YEARS` (`apps/website/lib/constants.ts`), NICHT DESSEN
 * ERSATZ. Jener ist der Vorgabewert des öffentlichen Rechners und zugleich das Reset-Ziel seines
 * Annahmen-Panels — er gehört dem Bildschirm, auf dem der Kunde ihn verstellt. Hier gibt es kein
 * Panel; der Wizard-Weg braucht die Zahl, bevor irgendjemand sie verstellen könnte. Beide stehen
 * heute auf 10 und werden bewusst getrennt gepflegt: eine Zusammenlegung machte aus zwei
 * Entscheidungen eine, und ein verstellter Rechner-Default verschöbe still jede Wizard-Analyse.
 */
export const DRAFT_ANALYSIS_HORIZON_YEARS = 10

/**
 * Die Annahmen der Wirtschaftlichkeit aus der Tarif-Station — Feldnamen wie in `SimulationParams`
 * und `FinancialParams`. Fehlt ein Wert, rechnet der Lauf wie ohne Angabe (Horizont 10, keine
 * Förderung, keine Steuerwirkung). `fixedSubsidyEur` steht NETTO im Entwurf, die eingegebene Basis
 * daneben (H3); ebenso die Sätze der Programme „€ pro kWh" (`subsidyProgramDraftKeys`). Die drei
 * Steuerfelder gelten nur im Gewerbepfad.
 */
export const ANALYSIS_ASSUMPTION_DRAFT_KEYS = {
  horizonYears: 'horizonYears',
  subsidyPercent: 'subsidyPercent',
  fixedSubsidyEur: 'fixedSubsidyEur',
  fixedSubsidyPriceBasis: 'fixedSubsidyPriceBasis',
  subsidyProgramsPriceBasis: 'subsidyProgramsPriceBasis',
  investitionsfreibetragPercent: 'investitionsfreibetragPercent',
  taxRatePercent: 'taxRatePercent',
  depreciationYears: 'depreciationYears',
} as const

/**
 * Outlook-Preisszenarien je Zählpunkt (überschreiben die Tabelle in `price-outlook.ts`), Prozent
 * pro Jahr. Eigenes Formular und eigene Speicheraktion; nur der Mensch setzt sie, nie der Assistent.
 */
export const OUTLOOK_DRAFT_KEYS = {
  energyLow: 'outlookEnergyLowPercent',
  energyMid: 'outlookEnergyMidPercent',
  energyHigh: 'outlookEnergyHighPercent',
  gridLow: 'outlookGridLowPercent',
  gridMid: 'outlookGridMidPercent',
  gridHigh: 'outlookGridHighPercent',
  agingPv: 'outlookAgingPvPercent',
  agingStorage: 'outlookAgingStoragePercent',
} as const

/** Begründung der Abweichung von der Tabelle — Pflicht, sobald ein Outlook-Wert gesetzt ist. */
export const OUTLOOK_REASON_DRAFT_KEY = 'outlookReason'

/**
 * Freier Förderhinweis für die Kurzfassung (höchstens `SUBSIDY_NOTE_MAX_LENGTH` Zeichen, einzeilig).
 * Nur der Mensch setzt ihn im Formular, nie der Assistent; er geht in keine Rechnung ein.
 */
export const SUBSIDY_NOTE_DRAFT_KEY = 'subsidyNote'
export const SUBSIDY_NOTE_MAX_LENGTH = 120

/** Der Hinweis, wenn er ein nicht leerer, einzeiliger Text von höchstens 120 Zeichen ist — sonst `null`. */
export function parseSubsidyNote(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const note = value.trim()
  // eslint-disable-next-line no-control-regex
  if (note === '' || note.length > SUBSIDY_NOTE_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(note)) return null
  return note
}

export function readDraftSubsidyNote(draft: Record<string, unknown>): string | null {
  return parseSubsidyNote(draft[SUBSIDY_NOTE_DRAFT_KEY])
}

/** Alle Outlook-Schlüssel samt Begründung — zum Entfernen und als „bekannt" für Prüfungen. */
export const OUTLOOK_ALL_DRAFT_KEYS: readonly string[] = [
  ...Object.values(OUTLOOK_DRAFT_KEYS),
  OUTLOOK_REASON_DRAFT_KEY,
]

/**
 * Tarifstand für Netzentgelte und Abgaben (`YYYY-MM-DD`): fehlt er, gelten die Sätze des
 * Lastgang-Zeitraums. Eigenes Formular der Tarif-Station; nur der Mensch setzt ihn, nie der Assistent.
 */
export const RATES_AS_OF_DRAFT_KEY = 'ratesAsOfDate'

export type DraftRatesAsOf =
  | { kind: 'absent' }
  | { kind: 'date'; date: string }
  | { kind: 'invalid'; raw: unknown }

/** Der gewählte Tarifstand; ein vorhandener, aber ungültiger Wert ist `invalid`, kein Rückfall. */
export function readDraftRatesAsOf(draft: Record<string, unknown>): DraftRatesAsOf {
  const raw = draft[RATES_AS_OF_DRAFT_KEY]
  if (raw === undefined || raw === null) return { kind: 'absent' }
  return isIsoCalendarDate(raw) ? { kind: 'date', date: raw } : { kind: 'invalid', raw }
}

/** Die Schlüssel des Förderprogramms `index` (0 bis `SUBSIDY_PROGRAMS_MAX − 1`) — flach, weil Entwurfswerte Skalare sind. */
export function subsidyProgramDraftKeys(index: number) {
  const prefix = `subsidyProgram${index + 1}`
  return {
    label: `${prefix}Label`,
    eurPerKwh: `${prefix}EurPerKwh`,
    maxKwh: `${prefix}MaxKwh`,
    maxPercent: `${prefix}MaxPercent`,
  } as const
}

/** Alle Programm-Schlüssel samt Basis — zum Entfernen beim Moduswechsel. */
export const SUBSIDY_PROGRAM_DRAFT_KEYS: readonly string[] = [
  ANALYSIS_ASSUMPTION_DRAFT_KEYS.subsidyProgramsPriceBasis,
  ...Array.from({ length: SUBSIDY_PROGRAMS_MAX }, (_, i) =>
    Object.values(subsidyProgramDraftKeys(i)),
  ).flat(),
]

export const ANALYSIS_HORIZON_YEARS_MIN = 1
export const ANALYSIS_HORIZON_YEARS_MAX = 30
export const DEPRECIATION_YEARS_MIN = 1
export const DEPRECIATION_YEARS_MAX = 30

/** Der eingetragene Horizont, oder `null` (dann gilt `DRAFT_ANALYSIS_HORIZON_YEARS`). */
export function readDraftHorizonYears(draft: Record<string, unknown>): number | null {
  const value = draft[ANALYSIS_ASSUMPTION_DRAFT_KEYS.horizonYears]
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= ANALYSIS_HORIZON_YEARS_MIN &&
    value <= ANALYSIS_HORIZON_YEARS_MAX
    ? value
    : null
}

function draftPercent(draft: Record<string, unknown>, key: string): number | undefined {
  const value = draft[key]
  return typeof value === 'number' && value > 0 && value <= 100 ? value : undefined
}

function draftPositive(draft: Record<string, unknown>, key: string): number | undefined {
  const value = draft[key]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

/** Die eingetragenen Programme „€ pro kWh" (Sätze netto), in Eingabereihenfolge; leer ohne Satz. */
export function readDraftSubsidyPrograms(draft: Record<string, unknown>): SubsidyProgram[] {
  const programs: SubsidyProgram[] = []
  for (let i = 0; i < SUBSIDY_PROGRAMS_MAX; i++) {
    const keys = subsidyProgramDraftKeys(i)
    const eurPerKwh = draftPositive(draft, keys.eurPerKwh)
    if (eurPerKwh === undefined) continue
    const rawLabel = draft[keys.label]
    const label = typeof rawLabel === 'string' ? rawLabel.trim() : ''
    const maxKwh = draftPositive(draft, keys.maxKwh)
    const maxPercent = draftPercent(draft, keys.maxPercent)
    programs.push({
      ...(label !== '' && label.length <= SUBSIDY_PROGRAM_LABEL_MAX ? { label } : {}),
      eurPerKwh,
      ...(maxKwh === undefined ? {} : { maxKwh }),
      ...(maxPercent === undefined ? {} : { maxPercent }),
    })
  }
  return programs
}

/** Die eingetragenen Steuerangaben (nur Gewerbe), einzeln — auch ohne Steuersatz, fürs Formular. */
export function readDraftTaxFields(
  draft: Record<string, unknown>,
): Pick<FinancialParams, 'investitionsfreibetragPercent' | 'taxRatePercent' | 'depreciationYears'> {
  const keys = ANALYSIS_ASSUMPTION_DRAFT_KEYS
  const years = draft[keys.depreciationYears]
  return {
    investitionsfreibetragPercent: draftPercent(draft, keys.investitionsfreibetragPercent),
    taxRatePercent: draftPercent(draft, keys.taxRatePercent),
    depreciationYears:
      typeof years === 'number' &&
      Number.isInteger(years) &&
      years >= DEPRECIATION_YEARS_MIN &&
      years <= DEPRECIATION_YEARS_MAX
        ? years
        : undefined,
  }
}

/** Entwurfsschlüssel der Konditionen des dynamischen Tarifs (netto). */
export const DYNAMIC_TARIFF_DRAFT_KEYS = {
  supplier: 'dynamicSupplierName',
  markupCtPerKwh: 'dynamicMarkupCtPerKwh',
  baseFeeEurPerMonth: 'dynamicBaseFeeEurPerMonth',
} as const

export const DEFAULT_DYNAMIC_SUPPLIER_NAME = 'Börsentarif'

/** Die drei Entwurfsfelder zu gegebenen Konditionen — Gegenstück zu `readDraftDynamicTariff`. */
export function dynamicTariffDraftFields(
  tariff: DynamicSupplierTariff,
): { field: string; value: string | number }[] {
  const keys = DYNAMIC_TARIFF_DRAFT_KEYS
  return [
    { field: keys.supplier, value: tariff.supplier },
    { field: keys.markupCtPerKwh, value: tariff.markupCtPerKwh },
    { field: keys.baseFeeEurPerMonth, value: tariff.baseFeeEurPerMonth },
  ]
}

/**
 * Die Konditionen des dynamischen Tarifs aus dem Entwurf. Fehlt eine der beiden Zahlen oder ist sie
 * nicht endlich und >= 0, kommt `null` — es wird nichts ergänzt oder geraten.
 */
export function readDraftDynamicTariff(draft: Record<string, unknown>): DynamicSupplierTariff | null {
  const keys = DYNAMIC_TARIFF_DRAFT_KEYS
  const name = draft[keys.supplier]
  return (
    resolveDynamicTariff({
      dynamicTariff: {
        supplier: typeof name === 'string' && name.trim() !== '' ? name.trim() : DEFAULT_DYNAMIC_SUPPLIER_NAME,
        markupCtPerKwh: draft[keys.markupCtPerKwh] as number,
        baseFeeEurPerMonth: draft[keys.baseFeeEurPerMonth] as number,
      },
    }) ?? null
  )
}

/**
 * Die eingetragene Förderung (Prozent ODER Fixbetrag netto ODER Programme „€ pro kWh") und — nur bei `category: 'gewerbe'` —
 * die Steuerangaben; `undefined` ohne jede Angabe. Im Privatpfad bleiben Steuerwerte im Entwurf
 * unbeachtet.
 */
export function readDraftFinancialParams(
  draft: Record<string, unknown>,
  category?: BatteryCatalogCategory,
): FinancialParams | undefined {
  const params: FinancialParams = {}
  const percent = draftPercent(draft, ANALYSIS_ASSUMPTION_DRAFT_KEYS.subsidyPercent)
  const fixed = draft[ANALYSIS_ASSUMPTION_DRAFT_KEYS.fixedSubsidyEur]
  if (percent !== undefined) {
    params.subsidyPercent = percent
  } else if (typeof fixed === 'number' && Number.isFinite(fixed) && fixed > 0) {
    params.fixedSubsidyEur = fixed
  } else {
    const programs = readDraftSubsidyPrograms(draft)
    if (programs.length > 0) params.subsidyPrograms = programs
  }
  if (category === 'gewerbe') {
    const tax = readDraftTaxFields(draft)
    for (const key of ['investitionsfreibetragPercent', 'taxRatePercent', 'depreciationYears'] as const) {
      if (tax[key] !== undefined) params[key] = tax[key]
    }
  }
  return Object.keys(params).length > 0 ? params : undefined
}

/** Die Basis, in der ein Fixbetrag eingegeben wurde — fürs Zurücklesen (`enteredFromNet`). */
export function readDraftFixedSubsidyPriceBasis(draft: Record<string, unknown>): PriceBasis {
  return draft[ANALYSIS_ASSUMPTION_DRAFT_KEYS.fixedSubsidyPriceBasis] === 'gross' ? 'gross' : 'net'
}

/** Die Basis, in der die Programmsätze eingegeben wurden — fürs Zurücklesen (`enteredFromNet`). */
export function readDraftSubsidyProgramsPriceBasis(draft: Record<string, unknown>): PriceBasis {
  return draft[ANALYSIS_ASSUMPTION_DRAFT_KEYS.subsidyProgramsPriceBasis] === 'gross' ? 'gross' : 'net'
}

/**
 * Die Entwurfs-Schlüssel der BESTEHENDEN Batterie, die der Analyse-Lauf liest
 * (`battery-draft.ts` in `apps/web`).
 *
 * ⚠ SIE STANDEN BIS ZUM 16.09.2026 IN DER SPERRE UNTEN. Seit D3 Baustein 2 werden sie verarbeitet
 * (`mapDraftToExistingBatteryInput`, `packages/engine`) — aus gesperrten Namen sind gelesene
 * geworden, und genau deshalb bleiben sie hier benannt: eine Umbenennung in `apps/web` liefe sonst
 * still an der Abbildung vorbei, und der Speicher des Kunden verschwände aus der Rechnung, ohne
 * dass das Ergebnis unvollständig AUSSÄHE.
 *
 * ⚠ ZWEI SCHLÜSSEL DER STATION FEHLEN HIER ABSICHTLICH: `existingBatteryPricePerKwh` (eine
 * installierte Anlage ist bezahlt — sie bekommt ihre Investitionsfelder ausschliesslich über
 * `NO_INVESTMENT_FIELDS`) und `wantsBatteryRecommendation` (`computeAnalysis` rechnet `perBattery`
 * ohnehin immer über den vollen Katalog).
 */
export const EXISTING_BATTERY_DRAFT_KEYS = {
  present: 'hasBattery',
  capacityKwh: 'existingBatteryCapacityKwh',
  maxPowerKw: 'existingBatteryMaxPowerKw',
  roundTripEfficiencyPercent: 'existingBatteryRoundTripEfficiencyPercent',
} as const

/**
 * Die Entwurfs-Schlüssel der PV-Station, die der Analyse-Lauf für eine HOCHGELADENE Erzeugungsreihe
 * liest (`pv-draft.ts`/`pv-profile-draft.ts` in `apps/web`).
 *
 * ⚠ `profileSource` steht in BEIDEN Rollen da: `'upload'` ist der Weg, den dieser Lauf geht,
 * `'generated'` sperrt ihn (s. `findUnsupportedAnalysisDraftKeys`). Der Schlüssel entscheidet also
 * über den Zweig und ist nicht bloss eine Angabe neben anderen.
 */
export const PV_UPLOAD_DRAFT_KEYS = {
  present: 'hasPv',
  /**
   * ⚠ DIE FRAGE, DIE `hasPv` NICHT BEANTWORTET — und deren Fehlen ein gemessener Defekt war.
   *
   * `hasPv: true` hiess bis zum 22.09.2026 zweierlei zugleich, weil der Wizard wörtlich nach einer
   * „bereits errichteten ODER FEST BESTELLTEN" Anlage fragte. Für den Rechenlauf sind das aber
   * gegensätzliche Fälle: die errichtete Anlage steckt im Netzbetreiber-Lastgang bereits als
   * gesenkter Bezug (`pv_already_in_grid_profile` — ein Abzug wäre Doppelzählung), die bestellte
   * steckt dort NICHT, und ihre Wirkung entsteht nur, wenn die Schätzreihe abgezogen WIRD.
   * Dieselbe Antwort löste also die falsche Behandlung des jeweils anderen Falls aus.
   *
   * ⚠ FEHLT DER SCHLÜSSEL, GILT `existing`. Jeder vor dieser Änderung beantwortete Zählpunkt
   * rechnet damit unverändert weiter (s. `pvIsInLoadProfile`) — eine stille Umdeutung bestehender
   * Angaben wäre die teurere Richtung: sie änderte Zahlen, ohne dass jemand etwas angefasst hat.
   */
  stage: 'pvStage',
  sourceDocumentId: 'pvSourceDocumentId',
  profileSource: 'pvProfileSource',
} as const

/**
 * Steht die Anlage schon, oder ist sie geplant?
 *
 * ⚠ AUSDRÜCKLICH KEIN DATUM UND KEIN ALTER. Gefragt ist nicht, WANN die Anlage gebaut wurde,
 * sondern ob ihre Erzeugung im hochgeladenen Lastgang bereits wirkt — das ist die einzige
 * Unterscheidung, die der Rechenlauf braucht. Ein Inbetriebnahmedatum wäre eine zweite Angabe, aus
 * der sich dieselbe Antwort ableiten liesse, und die erste, die dem Lastgang widerspricht (er kann
 * aus einem Zeitraum davor stammen).
 */
export const PV_STAGES = ['existing', 'planned'] as const
export type PvStage = (typeof PV_STAGES)[number]

/** Was gilt, wenn `hasPv: true` ohne Stufe dasteht — s. `PV_UPLOAD_DRAFT_KEYS.stage`. */
export const DEFAULT_PV_STAGE: PvStage = 'existing'

/** Die Stufe eines Entwurfs, `null` wenn es gar keine Anlage gibt oder nichts beantwortet wurde. */
export function readPvStage(draft: Record<string, unknown>): PvStage | null {
  if (draft[PV_UPLOAD_DRAFT_KEYS.present] !== true) return null
  const raw = draft[PV_UPLOAD_DRAFT_KEYS.stage]
  return (PV_STAGES as readonly unknown[]).includes(raw) ? (raw as PvStage) : DEFAULT_PV_STAGE
}

/**
 * Steckt die Erzeugung dieser Anlage im hochgeladenen Lastgang schon drin?
 *
 * ⚠ DIE EINE ABLEITUNG, AN DER DER ABZUG HÄNGT — bewusst hier in `shared` und nicht an der
 * Aufrufstelle: sie wird vom Rechenlauf (`packages/extractors`) UND von der Station
 * (`apps/web`) gelesen, und `apps/web` darf `engine` nicht kennen. Zwei Fassungen liefen still
 * auseinander: die Station schriebe „wird abgezogen", gerechnet würde ohne Abzug.
 *
 * `false` für eine GEPLANTE Anlage — dann darf und muss die Schätzreihe abgezogen werden.
 */
export function pvIsInLoadProfile(draft: Record<string, unknown>): boolean {
  return readPvStage(draft) === 'existing'
}

/** Spitzenkappung bei geschätzter, abgezogener PV — Bedeutung der Modi: `engine/src/simulation/peak-mode.ts`. */
export const ESTIMATED_PV_PEAK_MODES = ['blocked', 'measured_peaks'] as const
export type EstimatedPvPeakMode = (typeof ESTIMATED_PV_PEAK_MODES)[number]

/** Optionaler Entwurfsschlüssel des Modus; wirkt nur, wenn die Schätzreihe tatsächlich abgezogen wird. */
export const ESTIMATED_PV_PEAK_MODE_DRAFT_KEY = 'estimatedPvPeakMode'

/** Der Modus des Entwurfs — fehlt er oder ist er unbekannt, gilt `'blocked'` (keine Spitzenkappung). */
export function readDraftEstimatedPvPeakMode(draft: Record<string, unknown>): EstimatedPvPeakMode {
  const raw = draft[ESTIMATED_PV_PEAK_MODE_DRAFT_KEY]
  return (ESTIMATED_PV_PEAK_MODES as readonly unknown[]).includes(raw)
    ? (raw as EstimatedPvPeakMode)
    : 'blocked'
}

/** Optionaler Entwurfsschlüssel: Investition der geplanten PV-Anlage, netto in €. */
export const PV_INVESTMENT_DRAFT_KEY = 'pvInvestmentEurNet'

/** Die PV-Investition (netto) — nur bei geplanter Anlage, sonst und bei ungültigem Wert `null`. */
export function readDraftPvInvestmentEurNet(draft: Record<string, unknown>): number | null {
  if (readPvStage(draft) !== 'planned') return null
  const raw = draft[PV_INVESTMENT_DRAFT_KEY]
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null
}

/** Optionale Entwurfsschlüssel der geplanten PV: zugesagte Förderung (netto, €) und Abschreibungsdauer (Jahre). */
export const PV_SUBSIDY_DRAFT_KEY = 'pvSubsidyEurNet'
export const PV_DEPRECIATION_YEARS_DRAFT_KEY = 'pvDepreciationYears'

/** Die PV-Förderung (netto) — nur bei geplanter Anlage und Betrag > 0, sonst `null`. */
export function readDraftPvSubsidyEurNet(draft: Record<string, unknown>): number | null {
  if (readPvStage(draft) !== 'planned') return null
  const raw = draft[PV_SUBSIDY_DRAFT_KEY]
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null
}

/** Die Abschreibungsdauer der PV — nur bei geplanter Anlage und ganzer Zahl im Bereich, sonst `null`. */
export function readDraftPvDepreciationYears(draft: Record<string, unknown>): number | null {
  if (readPvStage(draft) !== 'planned') return null
  const raw = draft[PV_DEPRECIATION_YEARS_DRAFT_KEY]
  return typeof raw === 'number' &&
    Number.isInteger(raw) &&
    raw >= DEPRECIATION_YEARS_MIN &&
    raw <= DEPRECIATION_YEARS_MAX
    ? raw
    : null
}

/**
 * Die Steuerangaben der geplanten PV: nur Gewerbe, mit Steuersatz UND PV-Abschreibungsdauer, sonst
 * `null`. Steuersatz und Freibetrag sind die der Tarif-Station, die Dauer ist die der PV.
 */
export function readDraftPlannedPvTax(
  draft: Record<string, unknown>,
  category?: BatteryCatalogCategory,
): AnalysisTaxAssumptions | null {
  if (category !== 'gewerbe') return null
  const depreciationYears = readDraftPvDepreciationYears(draft)
  const { taxRatePercent, investitionsfreibetragPercent } = readDraftTaxFields(draft)
  if (depreciationYears === null || taxRatePercent === undefined) return null
  return { taxRatePercent, investitionsfreibetragPercent: investitionsfreibetragPercent ?? null, depreciationYears }
}

/** Was der Rechenlauf über Lastgang und PV-Reihen beobachtet hat (`shared` kennt `engine` nicht). */
export type GridProfilePvObservation = {
  /** Lastgang aus einer Datei, kein Standardprofil. */
  uploadedLoadProfile: boolean
  /** `pvGeneratorEligibility(...).reason === 'pv_already_in_grid_profile'`. */
  pvAlreadyInGridProfile: boolean
  measuredFeedIn: boolean
  hasEstimatedPvSeries: boolean
  hasUploadedPvSeries: boolean
}

/**
 * Bestands-PV steckt nur als gesenkter Netzbezug im hochgeladenen Lastgang — ohne Einspeisung
 * und ohne jede Erzeugungsreihe. Die Entwurfsseite ist `pvIsInLoadProfile`.
 */
export function gridProfileContainsPv(
  draft: Record<string, unknown>,
  observed: GridProfilePvObservation,
): boolean {
  return (
    pvIsInLoadProfile(draft) &&
    observed.uploadedLoadProfile &&
    observed.pvAlreadyInGridProfile &&
    !observed.measuredFeedIn &&
    !observed.hasEstimatedPvSeries &&
    !observed.hasUploadedPvSeries
  )
}

/** Der Wert von `pvProfileSource`, der eine GESCHÄTZTE (PVGIS-)Reihe bezeichnet. */
export const PV_GENERATED_PROFILE_SOURCE = 'generated'

/**
 * Die Entwurfs-Schlüssel der GESCHÄTZTEN (PVGIS-)PV-Erzeugung — geschrieben in
 * `pv-profile-draft.ts` (`apps/web`), gelesen in `packages/extractors`.
 */
export const PV_GENERATED_DRAFT_KEYS = {
  /**
   * Die Kennung des Dokuments mit der GESCHÄTZTEN Erzeugungsreihe (`PV_GENERATED_DOCUMENT_ID_KEY`
   * in `apps/web`) — der Weg ZUR Reihe, während die vier Kennzahlen daneben Angaben ÜBER sie sind.
   *
   * ⚠ SIE STEHT BEWUSST NICHT IN DER SPERRE UNTEN, und das ist kein Vergessen: gesperrt wird der
   * geschätzte Weg am `pvProfileSource` und an den Kennzahlen. Die Kennung ist die Voraussetzung
   * des künftigen Zweigs (wie `sourceDocumentId` beim Upload) und benannt, damit Leser und Sperre
   * denselben Namen benutzen — eine Umbenennung in `apps/web` liefe sonst still an beiden vorbei.
   */
  documentId: 'pvGeneratedDocumentId',
  estimatedAnnualKwh: 'pvEstimatedAnnualKwh',
  estimatedSpreadPercent: 'pvEstimatedSpreadPercent',
  weatherYearFrom: 'pvEstimatedWeatherYearFrom',
  weatherYearTo: 'pvEstimatedWeatherYearTo',
} as const

/**
 * Alles, was der Analyse-Lauf aus dem Entwurf noch NICHT verarbeitet — heute allein die GESCHÄTZTE
 * PV-Erzeugung (`pvEstimated*`, `pv-profile-draft.ts`).
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ SIE IST EINE SPERRE, KEINE AUSLASSUNG — UND SIE IST AM 16.09.2026 GESCHRUMPFT
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * Bestandsbatterie und hochgeladene PV-Reihe werden seit D3 Baustein 2 gerechnet und sind deshalb
 * heraus. Die geschätzte Reihe bleibt: ihr Leser (`readGeneratedPvSeries`/`coupleGeneratedPvSeries`,
 * `packages/extractors`) ist gebaut, aber an keinen Lauf verdrahtet — weggelassen käme eine Analyse
 * heraus, die vollständig AUSSIEHT und die Erzeugung des Kunden nicht kennt, obwohl jeder einzelne
 * Netzbezugswert davon abhängt; das ist teurer als ein Abbruch mit Begründung.
 *
 * ⚠ Die Dokument-Kennung daneben sperrt NICHT (s. `PV_GENERATED_DRAFT_KEYS.documentId`).
 */
export const UNSUPPORTED_ANALYSIS_DRAFT_KEYS: readonly string[] = [
  PV_GENERATED_DRAFT_KEYS.estimatedAnnualKwh,
  PV_GENERATED_DRAFT_KEYS.estimatedSpreadPercent,
  PV_GENERATED_DRAFT_KEYS.weatherYearFrom,
  PV_GENERATED_DRAFT_KEYS.weatherYearTo,
]

/**
 * Trägt der Wert eine AUSSAGE? `hasPv: false` ist eine beantwortete Frage ohne PV-Anlage und darf
 * nicht sperren; ein leeres Flächen-Array ist derselbe Zustand nach dem Entfernen der letzten
 * Fläche. `null`/`undefined` kommen aus einem von Hand veränderten `jsonb` und heissen dasselbe.
 */
function statesSomething(value: unknown): boolean {
  if (value === undefined || value === null || value === false) return false
  if (Array.isArray(value) && value.length === 0) return false
  return true
}

/**
 * Welche der gesperrten Angaben dieser Entwurf tatsächlich trägt — leer heisst „verarbeitbar".
 * Die Namen gehen in die Fehlermeldung des Aufrufers: „PV vorhanden" ohne das Feld wäre für den
 * Admin, der es wieder entfernen soll, keine brauchbare Auskunft.
 *
 * ⚠ `pvProfileSource` SPERRT AM WERT, NICHT AN SEINER ANWESENHEIT — als einziger Schlüssel. Auf
 * `'upload'` ist er die Voraussetzung des PV-Wegs, auf `'generated'` sein Ausschlussgrund. Er wird
 * ZUERST genannt, weil er den Fall benennt; die vier Kennzahlen daneben sind seine Folge und ein
 * Entwurf kann sie aus einem überschriebenen Lauf auch ohne ihn tragen.
 */
export function findUnsupportedAnalysisDraftKeys(draft: Record<string, unknown>): string[] {
  const generatedSource = draft[PV_UPLOAD_DRAFT_KEYS.profileSource] === PV_GENERATED_PROFILE_SOURCE
  return [
    ...(generatedSource ? [PV_UPLOAD_DRAFT_KEYS.profileSource] : []),
    ...UNSUPPORTED_ANALYSIS_DRAFT_KEYS.filter((key) => statesSomething(draft[key])),
  ]
}

/**
 * ⚠ Der Netzbetreiber-Schlüssel darf keinen Contract-Feldnamen verdecken — wortgleiche Vorkehrung
 * wie bei `_provenance` und `_invoiceExtractions`, und hier besonders nötig: er ist der einzige der
 * drei OHNE Unterstrich, steht also mitten zwischen den Contract-Feldern. Als Funktion statt als
 * Kommentar, damit ein Test sie gegen die echten Schlüssel laufen lassen kann.
 */
export function netzbetreiberDraftKeyCollidesWithContract(): boolean {
  return NETZBETREIBER_DRAFT_KEY in tariffParamsSchema.shape
}
