/**
 * Das Zeitfenster einer Analyse — und seine Untergrenze (Delta 15, Regeln A und B).
 *
 * ── WARUM EIN EIGENES MODUL, UND WARUM IN `shared` ──────────────────────────────────────────────
 * Zwei Regeln aus Delta 15 hängen an derselben einen Zahlenreihe (frühester/spätester Zeitstempel
 * des hochgeladenen Lastgangs):
 *
 *   Regel A — der aWATTar-Vergleich benutzt EXAKT diesen Zeitraum, kein Kalenderjahr und keine
 *             „letzten 12 Monate". Beide Seiten der Analyse liegen damit auf derselben echten
 *             Zeitscheibe (Prinzip 1, auf die Vergleichsseite erweitert).
 *   Regel B — beginnt der Lastgang VOR dem Anker, wird er beim Upload abgelehnt.
 *
 * Zweimal abgeleitet liefen sie auseinander: der Upload wiese anhand des einen Beginns ab, die
 * Preisabfrage fragte anhand eines anderen. Deshalb EINE Ableitung, die beide bedienen.
 *
 * Ablage in `shared` und nicht in `engine`: Der Rechenkern rechnet mit dem Profil, das er bekommt —
 * WELCHES Profil er bekommen darf, ist eine Frage der Ränder (dieselbe Aufteilung wie beim
 * Batteriekatalog und bei der B11-Tarifschicht). Und der Upload-Schritt in `apps/website` braucht
 * die Regel, bevor irgendetwas gerechnet wird.
 */
import type { LoadProfile } from './load-profile'

/**
 * Der früheste Zeitpunkt, für den `public.spot_prices` geführt wird — die untere Kante des
 * Preisbestands.
 *
 * ── ⚠ WARUM 23:00 UTC AM VORTAG UND NICHT MITTERNACHT UTC ──────────────────────────────────────
 * Dies ist die MITTERNACHT DER ORTSZEIT des Ankertags (`SPOT_PRICE_ANCHOR_DATE`, Europe/Vienna,
 * im Winter UTC+1). Ein österreichischer Kalenderjahr-2025-Lastgang beginnt mit `01.01.2025 00:00`
 * Ortszeit, also `2024-12-31T23:00:00Z` — Regel B lässt ihn zu Recht durch (sie prüft den
 * KALENDERTAG, s. `SPOT_PRICE_ANCHOR_DATE`). Stünde der Preisbestand erst ab Mitternacht UTC, hätte
 * ausgerechnet dessen ERSTE STUNDE keinen Preis, und der aWATTar-Vergleich fiele für JEDEN solchen
 * Lastgang unter Regel C („nicht berechenbar"). Das wäre keine betriebliche Lücke, sondern eine
 * systematische Kante des Ankers, die sich nicht von selbst schliesst. Sie ist deshalb geschlossen,
 * indem der Bestand eine Stunde früher beginnt — nicht, indem die Abfrage sie wegkappt.
 *
 * ⚠ DIESE ZAHL EXISTIERT EIN ZWEITES MAL: als `BACKFILL_ANCHOR_ISO` in
 * `apps/web/scripts/backfill-spot-prices.mjs`. Die beiden sind DIESELBE Zahl und dürfen nicht
 * auseinanderlaufen — liefe der Anker des Backfills nach vorn, ohne dass diese Konstante folgt,
 * nähme der Rechner Lastgänge an, für die es keine Preise gibt (und Regel C machte aus einer
 * dauerhaften Ablehnung eine vorübergehende Lücke). Ein Import ist nicht möglich: das Backfill ist
 * ein `.mjs`-Skript ausserhalb jedes Bundlers, in einer ANDEREN App. Gegen das Auseinanderlaufen
 * steht deshalb ein Wächter, der die Skriptdatei liest — `analysis-window.test.ts`.
 */
export const SPOT_PRICE_ANCHOR_ISO = '2024-12-31T23:00:00Z'

/**
 * Derselbe Anker als KALENDERTAG — und der ist es, gegen den Regel B prüft.
 *
 * ── ⚠ WARUM NICHT GEGEN DEN ZEITPUNKT, GEMESSEN STATT ABGELEITET ───────────────────────────────
 * Ein österreichischer Netzbetreiber-Export für das Kalenderjahr 2025 beginnt mit der Zeile
 * `01.01.2025 00:00` — ORTSZEIT. In UTC ist das `2024-12-31T23:00:00Z`, also **eine Stunde VOR**
 * dem Anker. Gegen den Zeitpunkt geprüft würde ausgerechnet der Regelfall abgelehnt, für den die
 * Regel gemacht ist, und die Meldung lautete „bitte einen Lastgang ab 01.01.2025 hochladen" für
 * eine Datei, die genau das ist. Am eigenen Demo-Lastgang nachgemessen (Fenster
 * `2024-12-31T23:00:00.000Z … 2025-12-31T22:45:00.000Z`).
 *
 * Delta 15 nennt die Grenze als DATUM („Beginn vor dem 1.1.2025"), nicht als Zeitpunkt. Geprüft
 * wird deshalb der Kalendertag des ersten Messwerts in der Zeitzone des Lastgangs.
 *
 * ── DIE EIN-STUNDEN-KANTE IST GESCHLOSSEN ──────────────────────────────────────────────────────
 * Die erste Stunde eines solchen Lastgangs (Ortszeit 00:00–01:00 am 1.1.) liegt vor Mitternacht
 * UTC. Sie hatte anfangs keinen Spotpreis, was den ganzen aWATTar-Vergleich für jeden
 * Kalenderjahr-2025-Lastgang unter Regel C fallen liess. Geschlossen wurde das auf der Seite des
 * BESTANDS, nicht der Abfrage: `SPOT_PRICE_ANCHOR_ISO` (und mit ihm der Backfill-Anker) liegt auf
 * der ORTSZEIT-Mitternacht dieses Tages, also eine Stunde früher. Das Anker-DATUM ist dabei
 * unverändert geblieben — Regel B lehnt weiterhin genau das ab, was sie vorher ablehnte.
 */
export const SPOT_PRICE_ANCHOR_DATE = '2025-01-01'

/** Der Zeitraum, den ein Lastgang tatsächlich abdeckt (Delta 15, Regel A). Beide Grenzen inklusiv. */
export type AnalysisWindow = {
  /** Frühester Zeitstempel des Lastgangs (ISO, UTC). */
  startIso: string
  /** Spätester Zeitstempel des Lastgangs (ISO, UTC). */
  endIso: string
}

/**
 * Frühester und spätester Zeitstempel des Lastgangs.
 *
 * Bewusst ein echter Durchlauf über alle Messwerte statt `readings[0]`/`readings.at(-1)`: der Parser
 * sortiert zwar, aber ein `LoadProfile` kann auch aus einer anderen Quelle stammen (Delta 8,
 * `standard_profile`), und eine stillschweigende Sortierungs-Annahme ist genau die Art Voraussetzung,
 * die später niemand mehr prüft. Der Durchlauf kostet bei 35.040 Werten nichts.
 *
 * `null` bei leerem Profil — es gibt dann kein Fenster, und ein erfundenes wäre schlimmer als keins.
 */
export function analysisWindow(profile: LoadProfile): AnalysisWindow | null {
  let startIso: string | null = null
  let endIso: string | null = null
  for (const r of profile.readings) {
    if (startIso === null || r.ts < startIso) startIso = r.ts
    if (endIso === null || r.ts > endIso) endIso = r.ts
  }
  // ISO-8601-Zeitstempel in UTC (der Parser normalisiert darauf) sind lexikografisch vergleichbar.
  return startIso === null || endIso === null ? null : { startIso, endIso }
}

/**
 * Regel B: Beginnt das Fenster vor dem Anker, für den Marktpreise geführt werden?
 *
 * Getrennt von `analysisWindow`, damit die Ableitung des Fensters (Regel A) auch dort benutzt werden
 * kann, wo die Untergrenze keine Rolle spielt — und damit die Regel selbst genau eine Zeile ist, die
 * man lesen kann.
 *
 * `timezone` ist die des Lastgangs (`LoadProfile.timezoneMeta` bzw. `Detection.timezone`) — die
 * Begründung steht bei `SPOT_PRICE_ANCHOR_DATE`. Sie ist ein Pflichtparameter und hat bewusst keinen
 * Vorgabewert: eine stillschweigend angenommene Zeitzone wäre genau der Fehler, den diese Prüfung
 * vermeidet.
 */
export function startsBeforeSpotPriceAnchor(window: AnalysisWindow, timezone: string): boolean {
  return localDate(window.startIso, timezone) < SPOT_PRICE_ANCHOR_DATE
}

/**
 * Kalendertag eines UTC-Zeitpunkts in einer Zeitzone, als 'YYYY-MM-DD' (dadurch lexikografisch
 * vergleichbar). `en-CA` liefert genau dieses Format — dieselbe Technik wie im Parser
 * (`utcMsToLocalFields`), nur ohne dessen Feldzerlegung.
 */
function localDate(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso))
}

/**
 * Welches Kalenderjahr ein SYNTHETISCHES Standardlastprofil abdecken soll (Delta 8 / 9b-1).
 *
 * ── WARUM ES ÜBERHAUPT EIN JAHR BRAUCHT ─────────────────────────────────────────────────────────
 * Regel A verlangt, dass der aWATTar-Vergleich exakt auf dem Zeitraum des Lastgangs liegt. Ein
 * hochgeladener Lastgang bringt seinen Zeitraum mit; ein erzeugter hat keinen, bis ihm einer gegeben
 * wird. Er muss zwei Bedingungen erfüllen: er darf nicht vor dem Anker beginnen (Regel B), und er
 * muss VOLLSTÄNDIG in der Vergangenheit liegen — sonst rechnete der Vergleich gegen Marktpreise, die
 * es noch nicht gibt (Regel C, „nicht berechenbar"), und das ausgerechnet für den Kunden, der
 * ohnehin schon die schwächere Datengrundlage hat.
 *
 * Deshalb das ZULETZT ABGESCHLOSSENE Kalenderjahr: zwölf volle Monate (also keine Teiljahres-
 * Verzerrung der `monthly_*`-Abrechnung, §3.5) und durchgehend gedeckte Preise.
 *
 * ── WARUM NICHT „DIE LETZTEN 12 MONATE" ────────────────────────────────────────────────────────
 * Ein rollierendes Fenster machte das erzeugte Profil vom AUSFÜHRUNGSTAG abhängig: zwei Kunden mit
 * derselben Eingabe bekämen an zwei Tagen zwei verschiedene Profile und zwei verschiedene Zahlen,
 * ohne dass irgendetwas an ihrer Anlage anders wäre. Ein Kalenderjahr ist benennbar („2025") und in
 * einem Report nachvollziehbar; ein gleitendes Fenster ist es nicht.
 *
 * `now` ist ein Pflichtparameter — die Funktion bleibt damit rein und testbar; eine Funktion, die
 * selbst auf die Uhr sieht, lässt sich nicht gegen einen Stichtag prüfen.
 */
export function standardProfileYear(now: Date): number {
  const anchorYear = Number(SPOT_PRICE_ANCHOR_DATE.slice(0, 4))
  /*
   * Untergrenze ist das Anker-Jahr: davor gibt es keine Marktpreise, und ein Profil, das Regel B
   * verletzt, dürfte gar nicht erst entstehen. Die Grenze greift nur in einem Jahr, in dem das
   * Vorjahr noch vor dem Anker läge — heute (2026) ist sie nicht wirksam, sie steht als Sperre.
   */
  return Math.max(anchorYear, now.getUTCFullYear() - 1)
}

/** Bezugslänge „ein Jahr" in Tagen; Schaltjahre werden bewusst nicht unterschieden. */
export const DAYS_PER_YEAR = 365

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

/** Zeitraum eines Lastgangs, HALBOFFEN: `toIso` ist das Ende des letzten Intervalls. */
export type MeasuredPeriod = { fromIso: string; toIso: string }

/** Abgedeckte Tage, gerundet — bei lückenlosem Raster dieselbe Zahl wie `coveredDaysOf` (engine). */
export function measuredPeriodDays({ fromIso, toIso }: MeasuredPeriod): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS)
}

/**
 * Die letzten 365 Tage eines Zeitraums, oder `null`, wenn er gerundet höchstens 365 Tage abdeckt.
 * Neuer Beginn ist die späteste lokale Mitternacht, ab der bis zum Ende gerundet noch 365 Tage
 * bleiben. EINE Regel für den Analyse-Lauf, den öffentlichen Rechner und die Admin-Anzeige.
 */
export function lastYearPeriod(period: MeasuredPeriod, timeZone: string): MeasuredPeriod | null {
  if (!(measuredPeriodDays(period) > DAYS_PER_YEAR)) return null
  const latestStartMs = Date.parse(period.toIso) - (DAYS_PER_YEAR - 0.5) * DAY_MS
  const from = (ms: number) => ({ fromIso: new Date(ms).toISOString(), toIso: period.toIso })
  const fromMs = localMidnightMs(latestStartMs, timeZone)
  /*
   * Beginnt das Jahr am 25-Stunden-Tag der Herbstumstellung und endet es zwischen 11 und 12 Uhr,
   * ergibt keine Mitternacht 365 Tage (diese 366, die nächste 364). Dann zählt das volle Jahr mehr
   * als der ganze Tag: Beginn eine Stunde später.
   */
  return measuredPeriodDays(from(fromMs)) > DAYS_PER_YEAR ? from(fromMs + HOUR_MS) : from(fromMs)
}

/** Erster und letzter lokaler Kalendertag eines Zeitraums als `TT.MM.JJJJ`. */
export function measuredPeriodDates(
  { fromIso, toIso }: MeasuredPeriod,
  timeZone: string,
): { from: string; to: string } {
  const german = (iso: string) => localDate(iso, timeZone).split('-').reverse().join('.')
  return { from: german(fromIso), to: german(new Date(Date.parse(toIso) - 1).toISOString()) }
}

/** Beginn des lokalen Kalendertags, in dem `ms` liegt. */
function localMidnightMs(ms: number, timeZone: string): number {
  const wall = Date.parse(`${localDate(new Date(ms).toISOString(), timeZone)}T00:00:00Z`)
  // Zwei Schritte, damit der Versatz auch nahe einer Zeitumstellung der der Mitternacht ist.
  const guess = wall - utcOffsetMs(wall, timeZone)
  return wall - utcOffsetMs(guess, timeZone)
}

function utcOffsetMs(ms: number, timeZone: string): number {
  const fields: Record<string, number> = {}
  for (const { type, value } of new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ms))) {
    if (type !== 'literal') fields[type] = Number(value)
  }
  const { year, month, day, hour, minute, second } = fields
  return Date.UTC(year!, month! - 1, day!, hour!, minute!, second!) - ms
}
