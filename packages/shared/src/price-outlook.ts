/**
 * Outlook-Annahmen: Preissteigerung (Energie, Netz) in drei Szenarien und Alterung (PV, Speicher),
 * je Land versioniert. Keine Zahl ohne Begründung: jeder Wert trägt einen Kundentext (`reason`)
 * und eine interne Fundstelle (`sourceNote`, reist nie in den Report).
 *
 * Gepflegt mit der Jahrespflege. Ändert sich ein Wert, endet der bestehende Eintrag (`validUntil`)
 * und ein neuer beginnt — der alte wird nicht editiert (Muster `supplier-tariffs.ts`, `levies.ts`).
 */

import type { Country } from './country'
import { OUTLOOK_DRAFT_KEYS, OUTLOOK_REASON_DRAFT_KEY } from './metering-point-draft'

export const OUTLOOK_VALUE_KEYS = [
  'energyLow',
  'energyMid',
  'energyHigh',
  'gridLow',
  'gridMid',
  'gridHigh',
  'agingPv',
  'agingStorage',
] as const
export type OutlookValueKey = (typeof OUTLOOK_VALUE_KEYS)[number]

export type OutlookBasis = 'sourced' | 'assumed'

export type OutlookTableValue = {
  percentPerYear: number
  basis: OutlookBasis
  /** Kundentext. */
  reason: string
  /** Intern, mit Fundstelle — nie im Report. */
  sourceNote: string
}

export type PriceOutlookEntry = {
  country: Country
  /** ISO-Datum, inklusiv. */
  validFrom: string
  /** ISO-Datum, inklusiv; `null` = offen. */
  validUntil: string | null
  /** Stand der Recherche (für den Hinweis „älter als 12 Monate"). */
  statedOn: string
  values: Record<OutlookValueKey, OutlookTableValue>
}

/** Erlaubte Bereiche je Wert in % pro Jahr — Formular, Auflösung und Report-Eingang prüfen gleich. */
export const OUTLOOK_PRICE_PERCENT_MIN = -10
export const OUTLOOK_PRICE_PERCENT_MAX = 15
export const OUTLOOK_AGING_PERCENT_MIN = 0
export const OUTLOOK_AGING_PERCENT_MAX = 10
export const OUTLOOK_REASON_MIN_LENGTH = 10
export const OUTLOOK_REASON_MAX_LENGTH = 300

export function outlookValueLimits(key: OutlookValueKey): { min: number; max: number } {
  return key === 'agingPv' || key === 'agingStorage'
    ? { min: OUTLOOK_AGING_PERCENT_MIN, max: OUTLOOK_AGING_PERCENT_MAX }
    : { min: OUTLOOK_PRICE_PERCENT_MIN, max: OUTLOOK_PRICE_PERCENT_MAX }
}

export function isOutlookValueInRange(key: OutlookValueKey, value: unknown): value is number {
  const { min, max } = outlookValueLimits(key)
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

const FORWARD_MARKET_NOTE =
  'EEX Austrian Power Base, Cal-27 159,51 / Cal-28 111,12 / Cal-29 98,09 EUR/MWh, Stand 22.11.2026, ' +
  'abgelesen auf power2market.com.'
const GRID_STUDY_NOTE =
  '„Die Entwicklung der Netzkosten und Netztarife in Österreich", Oesterreichs Energie, 25.07.2025; ' +
  'nominal bis 2040 +5,3 / +2,7 / +0,2 % p. a. (Absatz stagniert / Basis / stark steigend). Autoren ' +
  'sind Netzbetreiber. Vermerk „Informationsklasse: intern" — namentliche Nennung im Report noch nicht geklärt.'
const GRID_VIENNA_NOTE =
  'Leistungspreis Wiener Netze NE 6: 48,48 EUR/kW (SNE-V 2018, BGBl. II 398/2017), 59,52 (2026), ' +
  '57,12 (Begutachtungsentwurf SNE-T-V 2027 vom 29.10.2026) → +1,8 % p. a. 2018–2027.'

/**
 * Für DE gibt es bewusst KEINEN Eintrag: eine belegte Herleitung der Netzentgelt-Entwicklung fehlt.
 * Ein DE-Outlook entsteht nur aus vollständigen Projektwerten mit Begründung.
 */
export const PRICE_OUTLOOK_TABLE: readonly PriceOutlookEntry[] = [
  {
    country: 'AT',
    validFrom: '2026-12-22',
    validUntil: null,
    statedOn: '2026-12-22',
    values: {
      energyLow: {
        percentPerYear: -2,
        basis: 'assumed',
        reason:
          'Am Terminmarkt kostet Strom für 2028 und 2029 derzeit weniger als für 2027 (Stand November 2026). Die Höhe des Rückgangs ist unsere Annahme.',
        sourceNote: FORWARD_MARKET_NOTE,
      },
      energyMid: {
        percentPerYear: 2,
        basis: 'assumed',
        reason:
          'Der Energiepreis steigt mit dem Inflationsziel der Europäischen Zentralbank von 2 % und bleibt damit real gleich.',
        sourceNote:
          'EZB-Inflationsziel 2 % (mittelfristig, symmetrisch). Real konstanter Energiepreis als Annahme.',
      },
      energyHigh: {
        percentPerYear: 4,
        basis: 'assumed',
        reason: 'Doppelte Inflation als obere Bandbreite. Das ist unsere Annahme.',
        sourceNote:
          'Zweifaches EZB-Inflationsziel; keine Marktquelle, bewusst als Annahme gekennzeichnet.',
      },
      gridLow: {
        percentPerYear: 0,
        basis: 'sourced',
        reason:
          'Eine Branchenstudie (Juli 2025) erwartet bei stark steigendem Stromabsatz bis 2040 nahezu gleichbleibende Netzentgelte (+0,2 % pro Jahr), gerundet.',
        sourceNote: GRID_STUDY_NOTE,
      },
      gridMid: {
        percentPerYear: 2.5,
        basis: 'sourced',
        reason:
          'Mitte aus der Entwicklung des Leistungspreises in Wien, Netzebene 6, von 2018 bis zum Entwurf für 2027 (+1,8 % pro Jahr) und einer Branchenstudie bis 2040 (+2,7 % pro Jahr), auf halbe Prozent aufgerundet.',
        sourceNote: `${GRID_VIENNA_NOTE} ${GRID_STUDY_NOTE}`,
      },
      gridHigh: {
        percentPerYear: 5,
        basis: 'sourced',
        reason:
          'Dieselbe Branchenstudie für den Fall, dass der Stromabsatz nicht wächst (+5,3 % pro Jahr), gerundet.',
        sourceNote: GRID_STUDY_NOTE,
      },
      agingPv: {
        percentPerYear: 0.5,
        basis: 'sourced',
        reason:
          'Fraunhofer ISE nennt im Mittel rund 0,15 % Leistungsverlust pro Jahr und bezeichnet 0,5 % als eher vorsichtige Annahme.',
        sourceNote:
          'Fraunhofer ISE, Aktuelle Fakten zur Photovoltaik in Deutschland, Fassung 05.05.2026, Abschnitt 16.2.',
      },
      agingStorage: {
        percentPerYear: 2,
        basis: 'assumed',
        reason:
          'Hersteller sichern nach zehn Jahren meist 70 bis 80 % der Kapazität zu. Die Ersparnis sinkt schwächer als die Kapazität; 2 % pro Jahr sind unsere vorsichtige Annahme.',
        sourceNote:
          'Garantiebedingungen Dyness (70 % nach 10 Jahren) und Memodo Gewerbespeicher-Vergleich 2026.',
      },
    },
  },
]

/** Der am Stichtag (ISO-Datum) gültige Eintrag eines Landes, oder `null`. */
export function priceOutlookEntryFor(
  country: Country,
  date: string,
  table: readonly PriceOutlookEntry[] = PRICE_OUTLOOK_TABLE,
): PriceOutlookEntry | null {
  return (
    table.find(
      (entry) =>
        entry.country === country &&
        entry.validFrom <= date &&
        (entry.validUntil === null || date <= entry.validUntil),
    ) ?? null
  )
}

export type OutlookOrigin = 'default' | 'project'

export type ResolvedOutlookValue = {
  percentPerYear: number
  basis: OutlookBasis
  reason: string
  origin: OutlookOrigin
}

/** Die wirksamen Outlook-Werte, als reine Werte (keine Fundstellen) — so reisen sie in den Report. */
export type ResolvedOutlookAssumptions = {
  /** Stand der Tabelle; `null`, wenn kein Tabelleneintrag beteiligt ist (alle Werte aus dem Projekt). */
  statedOn: string | null
  values: Record<OutlookValueKey, ResolvedOutlookValue>
}

/** Ein gesetzter, gültiger Projektwert — `0` zählt als gesetzt. */
export function readDraftOutlookValue(
  draft: Record<string, unknown>,
  key: OutlookValueKey,
): number | null {
  const value = draft[OUTLOOK_DRAFT_KEYS[key]]
  return isOutlookValueInRange(key, value) ? value : null
}

export function readDraftOutlookReason(draft: Record<string, unknown>): string | null {
  const raw = draft[OUTLOOK_REASON_DRAFT_KEY]
  if (typeof raw !== 'string') return null
  const reason = raw.trim()
  return reason.length >= OUTLOOK_REASON_MIN_LENGTH && reason.length <= OUTLOOK_REASON_MAX_LENGTH
    ? reason
    : null
}

/** Niedrig ≤ Mittel ≤ Hoch, je für Energie und Netz. */
export function outlookScenariosOrdered(percent: (key: OutlookValueKey) => number): boolean {
  return (
    percent('energyLow') <= percent('energyMid') &&
    percent('energyMid') <= percent('energyHigh') &&
    percent('gridLow') <= percent('gridMid') &&
    percent('gridMid') <= percent('gridHigh')
  )
}

/**
 * Standardwert je Feld, überschrieben durch den Projektwert. `null`, wenn für einen der acht Werte
 * weder Standard noch Projektwert existiert, wenn Projektwerte ohne gültige Begründung dastehen oder
 * wenn die Reihenfolge der Szenarien verletzt ist.
 */
export function resolveOutlookAssumptions(
  country: Country,
  date: string,
  draft: Record<string, unknown>,
  table: readonly PriceOutlookEntry[] = PRICE_OUTLOOK_TABLE,
): ResolvedOutlookAssumptions | null {
  const entry = priceOutlookEntryFor(country, date, table)
  const projectReason = readDraftOutlookReason(draft)
  const values = {} as Record<OutlookValueKey, ResolvedOutlookValue>
  let usesTable = false
  for (const key of OUTLOOK_VALUE_KEYS) {
    const projectValue = readDraftOutlookValue(draft, key)
    if (projectValue !== null) {
      if (projectReason === null) return null
      values[key] = {
        percentPerYear: projectValue,
        basis: 'assumed',
        reason: projectReason,
        origin: 'project',
      }
      continue
    }
    if (entry === null) return null
    const { percentPerYear, basis, reason } = entry.values[key]
    values[key] = { percentPerYear, basis, reason, origin: 'default' }
    usesTable = true
  }
  if (!outlookScenariosOrdered((key) => values[key].percentPerYear)) return null
  return { statedOn: usesTable && entry !== null ? entry.statedOn : null, values }
}

/**
 * Liest eine übergebene Fassung streng zurück (Report-Eingang): alle acht Werte endlich und im
 * Bereich, Begründungen nicht leer, Reihenfolge eingehalten. Sonst `null` — kein Rückfall auf die
 * Tabelle, denn die Übergabe ist der eingefrorene Stand.
 */
export function parseResolvedOutlookAssumptions(value: unknown): ResolvedOutlookAssumptions | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const statedOn = raw.statedOn
  if (
    statedOn !== null &&
    !(typeof statedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(statedOn))
  ) {
    return null
  }
  const rawValues = raw.values
  if (typeof rawValues !== 'object' || rawValues === null || Array.isArray(rawValues)) return null
  const values = {} as Record<OutlookValueKey, ResolvedOutlookValue>
  for (const key of OUTLOOK_VALUE_KEYS) {
    const item = (rawValues as Record<string, unknown>)[key]
    if (typeof item !== 'object' || item === null) return null
    const { percentPerYear, basis, reason, origin } = item as Record<string, unknown>
    if (!isOutlookValueInRange(key, percentPerYear)) return null
    if (basis !== 'sourced' && basis !== 'assumed') return null
    if (origin !== 'default' && origin !== 'project') return null
    if (typeof reason !== 'string' || reason.trim() === '') return null
    values[key] = { percentPerYear, basis, reason, origin }
  }
  if (!outlookScenariosOrdered((key) => values[key].percentPerYear)) return null
  return { statedOn, values }
}
