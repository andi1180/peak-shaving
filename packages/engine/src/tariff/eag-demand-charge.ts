import {
  demandChargePerYear,
  type BillingModel,
  type EagDemandRatePart,
  type LevyPeriodInput,
  type LoadProfile,
  type TariffPricingInputs,
} from 'shared'

import { utcMsToLocalFields } from '../parser/datetime'
import { coveredMonthCount } from '../peaks/metrics'

/**
 * Der GRUNDPREIS-Teil des EAG-Förderbeitrags als JAHRESBETRAG — die zweite kW-gebundene
 * Jahresgrösse neben dem Leistungspreis (21.09.2026).
 *
 * ── ⚠ WARUM ER EINE JAHRESZAHL IST UND KEIN MONATSBALKEN ───────────────────────────────────────
 * `buildMonthlyTariffComparison` überspringt ihn in der Einheit `eur_per_kw_year` bewusst, wörtlich
 * aus demselben Grund, aus dem `annualFlatNetworkFeeEur` den Netz-Grundpreis derselben Einheit
 * überspringt: er hängt an einem kW-Wert, dessen Verteilung auf Kalendermonate genau die
 * Aufteilungsregel bräuchte, die weder Preisblatt noch Pflichtenheft hergeben. Er gehört damit
 * dorthin, wo der Leistungspreis steht — neben die Monatsreihen, nicht hinein. Ihn hier zu rechnen
 * UND dort einzuhängen wäre eine Doppelzählung derselben Kosten in derselben Auswertung.
 *
 * ── ⚠ ER IST NICHT DER LEISTUNGSPREIS ──────────────────────────────────────────────────────────
 * Beide sind €/kW·Jahr, und beide hängen am abgerechneten Leistungswert — aber der eine ist die
 * Netznutzung des Netzbetreibers und der andere eine gesetzliche Abgabe (EAG 2021, Preisblatt
 * EX104). Sie werden getrennt geführt und getrennt ausgewiesen; verschmolzen stünde im Report eine
 * Zahl, die auf keiner Netzrechnung so dasteht.
 *
 * Rein & deterministisch: die Abgabensätze kommen als PARAMETER herein (`TariffPricingInputs`),
 * kein I/O, keine Uhr — dieselbe Zusage wie im übrigen Rechenkern.
 */

/** Lokaler Kalendertag als `YYYY-MM-DD` — dieselbe Ableitung wie in `buildMonthlyTariffComparison`. */
function localDate(ts: string, timeZone: string): string {
  const { year, month, day } = utcMsToLocalFields(Date.parse(ts), timeZone)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Deckt der Abgabenzeitraum irgendeinen Tag zwischen `from` und `to` ab? (`validUntil` inklusiv.) */
function overlaps(period: LevyPeriodInput, from: string, to: string): boolean {
  if (period.validFrom > to) return false
  return period.validUntil === null || period.validUntil >= from
}

const DAY_MS = 24 * 60 * 60_000

/** Kalendertage des Zeitraums innerhalb von `[from, to]`, beide Grenzen inklusiv. */
function daysWithin(period: LevyPeriodInput, from: string, to: string): number {
  const start = period.validFrom > from ? period.validFrom : from
  const end = period.validUntil !== null && period.validUntil < to ? period.validUntil : to
  return Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1
}

type EagDemandRate = {
  eurPerKwYear: number
  /** Nur bei verschiedenen Sätzen im Fenster: die Teilsätze, aus denen gewichtet wurde. */
  parts?: EagDemandRatePart[]
}

/**
 * Der im Fenster geltende EAG-Satz je kW. Ein einziger Satz geht unverändert durch; mehrere (der
 * Förderbeitrag wird je Tarifjahr neu festgesetzt) werden nach Kalendertagen gewichtet. Tage ohne
 * belegten Satz zählen nicht mit — wie beim Einzelsatz, der ebenfalls für das ganze Fenster steht.
 */
function eagDemandRateOf(
  loadProfile: LoadProfile,
  periods: LevyPeriodInput[],
): EagDemandRate | undefined {
  const readings = loadProfile.readings
  if (periods.length === 0 || readings.length === 0) return undefined

  const tz = loadProfile.timezoneMeta
  const from = localDate(readings[0]!.ts, tz)
  const to = localDate(readings[readings.length - 1]!.ts, tz)

  const parts: EagDemandRatePart[] = []
  for (const period of periods) {
    if (!overlaps(period, from, to)) continue
    if (period.eagFoerderbeitragGrundpreisUnit !== 'eur_per_kw_year') return undefined
    const year = Number((period.validFrom > from ? period.validFrom : from).slice(0, 4))
    const eurPerKwYear = period.eagFoerderbeitragGrundpreisAmount
    const days = daysWithin(period, from, to)
    // Ein Wechsel der Gebrauchsabgabe teilt das Jahr in zwei Zeiträume mit demselben EAG-Satz.
    const same = parts.find((p) => p.year === year && p.eurPerKwYear === eurPerKwYear)
    if (same) same.days += days
    else parts.push({ year, eurPerKwYear, days })
  }

  const first = parts[0]
  if (!first) return undefined
  if (parts.every((p) => p.eurPerKwYear === first.eurPerKwYear)) {
    return { eurPerKwYear: first.eurPerKwYear }
  }
  const days = parts.reduce((sum, p) => sum + p.days, 0)
  const weighted = parts.reduce((sum, p) => sum + p.eurPerKwYear * p.days, 0)
  return { eurPerKwYear: weighted / days, parts }
}

/** Die Teilsätze, wenn der EAG-Satz je kW über einen Satzwechsel gewichtet wurde — sonst `undefined`. */
export function eagDemandRatePartsOf(
  loadProfile: LoadProfile,
  levies: TariffPricingInputs['levies'] | undefined,
): EagDemandRatePart[] | undefined {
  return eagDemandRateOf(loadProfile, levies?.periods ?? [])?.parts
}

/**
 * Der Jahresbetrag, oder `undefined` — und `undefined` ist jedes Mal eine AUSSAGE, kein Rundungsrest:
 *
 *   • kein abgerechneter Leistungswert (`billedKw <= 0`) → es gibt nichts, woran der Satz hängt;
 *   • keine Abgabensätze übergeben oder keiner deckt den Zeitraum ab → Lücke, kein Nullsatz
 *     (dieselbe Haltung wie `buildLevySchedule`: was nicht belegt ist, wird nicht gerechnet);
 *   • der Satz ist ein fixer Jahresbetrag (`eur_per_year`, NE 7 OHNE Leistungsmessung) → er ist
 *     kein Leistungspreis und steckt bereits tagesanteilig in `MonthlyFixedCosts.eagFlatFeeEur`;
 *     ihn hier ein zweites Mal auszuweisen wäre genau die Doppelzählung, die dieses Modul vermeidet.
 *
 * Überquert der Zeitraum einen SATZWECHSEL, gilt der tagesgewichtete Satz (`eagDemandRateOf`).
 *
 * ⚠ [ANNAHME] Bemessungsgrundlage ist `billedKw`, also derselbe abgerechnete Leistungswert wie
 * beim Leistungspreis (§3.5). Das Preisblatt führt den Posten als „Netznutzung Grundpreis"; eine
 * davon abweichende, vereinbarte Anschlussleistung erfasst der Contract heute nicht.
 */
export function eagDemandChargePerYear(
  loadProfile: LoadProfile,
  // Nur die Abgabensätze werden gelesen — so reicht auch ein Abgabenplan ohne Preisdaten.
  pricing: Pick<TariffPricingInputs, 'levies'> | undefined,
  billedKw: number,
  billingModel: BillingModel | null,
): number | undefined {
  if (!(billedKw > 0)) return undefined

  const rate = eagDemandRateOf(loadProfile, pricing?.levies?.periods ?? [])?.eurPerKwYear
  if (rate === undefined) return undefined
  return rate > 0
    ? demandChargePerYear(billedKw, rate, billingModel, coveredMonthCount(loadProfile))
    : undefined
}
