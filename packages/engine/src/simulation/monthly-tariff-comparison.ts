import {
  AWATTAR_BASE_FEE,
  findLevyPeriod,
  resolveDynamicTariff,
  withSupplierSurcharge,
} from 'shared'
import type {
  GridTariffRowInput,
  LevyPeriodInput,
  LoadProfile,
  MonthlyCostComparison,
  MonthlyTariffComparison,
  TariffParams,
  TariffPricingInputs,
} from 'shared'

import { utcMsToLocalFields } from '../parser/datetime'
import { findGridTariffRow } from './grid-tariff-window'
import { intervalHours } from './helpers'
import { combinedIntervalPrices, type CombinedIntervalPrices, type IntervalPriceParts } from './tou'
import { energyCostEur } from './energy-cost'
import { feedInTariffCtPerKwh } from '../refusal'

/*
 * Monatsvergleich „Ist-Tarif vs. aWATTar ohne Steuerung vs. aWATTar mit dem Speicher des Kunden"
 * (01.09.2026). Rein & deterministisch, kein I/O — beide Preisseiten kommen als PARAMETER herein
 * (`TariffPricingInputs`), genau wie beim kombinierten Intervallpreis selbst.
 *
 * ── ⚠ ES ENTSTEHT KEINE ZWEITE SIMULATION UND KEIN ZWEITER PREISWEG ────────────────────────────
 * Der Dispatch der bestehenden Anlage ist bereits gelaufen (`simulateBattery` im Worker); hier
 * kommt allein seine `gridAfterKw`-Reihe herein. Und BEIDE Preisreihen entstehen aus DERSELBEN
 * Funktion (`combinedIntervalPrices`) mit unterschiedlicher Energiepreis-Eingabe — die
 * Netzentgelt-Seite (Fensterzuordnung + Netzverlust-Sockel) ist damit bit-genau dieselbe. Eine
 * zweite Implementierung derselben Fensterlogik liefe beim nächsten Preisblatt-Ausbau auseinander,
 * und die ausgewiesene Differenz enthielte dann einen Anteil, der gar nicht am Strompreis liegt.
 *
 * ── ⚠ DER LEISTUNGSPREIS IST HIER NICHT DRIN ──────────────────────────────────────────────────
 * Die Balken zeigen Arbeits- und Netz-Arbeitspreis (ct/kWh) plus die verbrauchsunabhängigen
 * GRUNDGEBÜHREN (s. unten). Der Leistungspreis (€/kW·Jahr) bleibt aussen vor und ist die bestehende
 * Jahreszahl im Report; ihn auf Monate zu verteilen verlangte eine Aufteilungsregel, die weder das
 * Preisblatt noch das Pflichtenheft hergibt — und sie würde je nach Abrechnungsmodell (§3.5) anders
 * ausfallen.
 *
 * ── ⚠ DIE FIXKOSTEN SIND SEIT DELTA 19 DRIN — und sie sind der eigentliche Grund dafür ─────────
 * Ein Tarifwechsel tauscht nicht nur den Arbeitspreis: der Kunde zahlt statt der Grundgebühr seines
 * heutigen Lieferanten die von aWATTar. Ohne sie verglichen die Balken zwei UNVOLLSTÄNDIGE
 * Rechnungen — und zwar asymmetrisch, weil die beiden Gebühren verschieden hoch sind. Bei einem
 * Kleinverbraucher kann die Differenz der Grundgebühren die Differenz der Arbeitskosten sogar
 * übersteigen; dann zeigte der Chart einen Vorteil, den es in der Jahresrechnung nicht gibt.
 *
 * Sechs Posten, drei Zuordnungen:
 *   • Netz-Grundpreis (nur als JAHRESPAUSCHALE, s. `grundpreisUnit`) → in ALLE DREI Reihen, gleich
 *     hoch. Derselbe Netzanschluss bleibt derselbe, egal von wem der Kunde seine Energie kauft; er
 *     kürzt sich aus jeder Differenz heraus und macht nur die absoluten Zahlen richtig.
 *   • Messpreis des Netzbetreibers → ebenfalls in alle drei: der Zähler hängt am Anschluss.
 *   • EAG-Pauschale → ebenfalls in alle drei: eine gesetzliche Abgabe, kein Vertragsbestandteil.
 *   • Gebrauchsabgabe auf Netz-Grundpreis + Messpreis → ebenfalls in alle drei.
 *   • Grundgebühr des heutigen Lieferanten → nur „Ihr Tarif heute", samt Gebrauchsabgabe darauf
 *     (WGAG Tarif C Post 1a erfasst die Einnahmen des Lieferanten).
 *   • Grundgebühr von aWATTar (`AWATTAR_BASE_FEE`) → nur in die beiden aWATTar-Reihen, ebenso.
 *
 * ── ⚠ ANTEILIG NACH ABGEDECKTEN KALENDERTAGEN, NIE ALS VOLLER MONATSBETRAG ────────────────────
 * Ein Lastgang, der am 20. beginnt, trägt für diesen Monat elf Dreissigstel. Der volle Betrag stünde
 * sonst neben Arbeitskosten aus elf Tagen — ein Balken, der zwei Zeiträume mischt. Gerechnet wird
 * TAGWEISE über die tatsächlich belegten Kalendertage (lokale Wanduhr): so trifft die Rechnung
 * Schaltjahre und Monatslängen von selbst, und ein Tarifwechsel mitten im Zeitraum wird je Tag mit
 * der Zeile bewertet, die an diesem Tag galt (`findGridTariffRow` — dieselbe Auswahl wie beim
 * Arbeitspreis, keine zweite Lesart).
 *
 * ── ⚠ NICHT AUF EIN JAHR HOCHGERECHNET ─────────────────────────────────────────────────────────
 * `annualizationFactor` (§3.7.1) wird hier bewusst NICHT angewandt: ein Monatsbalken ist eine
 * Aussage über EINEN gemessenen Monat. Monate ohne jeden Messwert bleiben `null` und werden von
 * der Anzeige ausgespart — eine 0 sähe aus wie „gemessen, kostet nichts".
 */

/**
 * ⚠ DIE EINSPEISUNG WIRD IN ALLEN DREI REIHEN GLEICH BEHANDELT — und das ist eine bewusste
 * Abweichung von der ursprünglich skizzierten Formel, die sie nur in der Speicher-Reihe nettete.
 *
 * Nur dort genettet, verglichen die Balken zwei verschiedene Grössen: „Bezugskosten" gegen
 * „Bezugskosten abzüglich Einspeiseerlös". Die Speicher-Reihe sähe damit besser aus als sie ist,
 * und zwar genau in dem Fall, in dem der Kunde viel einspeist — der Fehler wüchse mit der
 * PV-Anlage. Fachlich ist die Frage der Reihen „was kostet mich dieser Monat am Netz", und darauf
 * gehört der Einspeiseerlös in jede Antwort oder in keine.
 *
 * Bewertet wird mit der Einspeisevergütung des Kunden (`einspeiseverguetungCtPerKwh`, Schritt 2),
 * in allen drei Reihen mit demselben Satz: sein Einspeisevertrag ist ein anderer Vertrag als sein
 * Bezugstarif und ändert sich durch einen aWATTar-Wechsel nicht. Bei einem Lastgang ohne
 * Einspeisung (der reale Bestandsfall, an dem dies gemessen wurde) ist die Regel folgenlos.
 */

/** Tage des Kalendermonats — schaltjahres-korrekt, weil `new Date(y, m, 0)` den letzten Tag liefert. */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Tage des Kalenderjahres — 366 im Schaltjahr. Bezugsgrösse der Netz-Jahrespauschale. */
function daysInYear(year: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return leap ? 366 : 365
}

/**
 * Die JAHRESPAUSCHALE einer Tarifzeile — oder `0`, wenn sie keine trägt.
 *
 * ── ⚠ NUR `eur_per_year` ZÄHLT HIER, UND DAS IST DIE TRAGENDE UNTERSCHEIDUNG ───────────────────
 * `eur_per_kw_year` ist der LEISTUNGSPREIS. Er steht bereits als Jahreszahl im Report (aus dem
 * Formular in Schritt 2, §3.4/§3.5) und dürfte hier auf keinen Fall ein zweites Mal auftauchen —
 * das wäre eine Doppelzählung derselben Kosten in derselben Auswertung. Ausserdem hängt er an
 * einem kW-Wert, dessen Verteilung auf Monate genau die Aufteilungsregel bräuchte, die dieser
 * Chart bewusst nicht erfindet.
 *
 * Ein unbekannter Einheiten-Wert wird wie eine fehlende Angabe behandelt: es wird NICHTS
 * eingerechnet. Eine geratene Deutung wäre hier besonders teuer — die beiden Einheiten
 * unterscheiden sich um den Faktor der Anschlussleistung.
 */
function annualFlatNetworkFeeEur(row: GridTariffRowInput | null): number {
  if (row == null) return 0
  if (row.grundpreisUnit !== 'eur_per_year') return 0
  const amount = row.grundpreisAmount
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : 0
}

/**
 * Der Messpreis einer Tarifzeile, umgerechnet auf den Anteil EINES Kalendertags.
 *
 * Zwei Einheiten, zwei Bezugsgrössen: ein Monatsbetrag wird durch die Länge SEINES Monats geteilt,
 * ein Jahresbetrag durch die Länge SEINES Jahres. Eine unbekannte Einheit wird wie eine fehlende
 * Angabe behandelt — es wird nichts eingerechnet, nicht etwas geraten.
 */
function meteringFeeDayShareEur(
  row: GridTariffRowInput | null,
  daysThisMonth: number,
  daysThisYear: number,
): number {
  if (row == null) return 0
  const amount = row.messpreisAmount
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return 0
  if (row.messpreisUnit === 'eur_per_month') return amount / daysThisMonth
  if (row.messpreisUnit === 'eur_per_year') return amount / daysThisYear
  return 0
}

/**
 * Die drei Monatsreihen — oder `undefined`, wenn der kombinierte Preis nicht gebildet werden kann.
 *
 * `undefined` ist im regulären Ablauf unerreichbar: der Aufrufer ruft erst auf, wenn
 * `tariffOptimization.computable === true` ist, und das ist genau die Aussage, dass beide
 * Preisseiten den ganzen Zeitraum abdecken. Der Zweig steht trotzdem — er ist die Zusage, dass
 * hier NIE eine halbe Reihe entsteht, falls ein künftiger Aufrufer die Reihenfolge ändert.
 *
 * @param gridAfterKw Netzbezug nach dem Dispatch eines Speichers (signiert, + = Bezug) — der
 *                     bestehenden Anlage, sonst der empfohlenen Katalog-Batterie (D7). Welcher der
 *                     beiden, entscheidet der Aufrufer; diese Funktion rechnet für beide gleich.
 */
export function buildMonthlyTariffComparison(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs,
  /**
   * K3b-2: `undefined` heisst „es gibt keinen Speicher, über den etwas zu sagen wäre" — dann
   * entsteht die Reihe „mit Ladesteuerung" NICHT, statt auf der ungesteuerten zu liegen. Wann das
   * zulässig ist, entscheidet der Aufrufer (`compute-analysis.ts`) und ausdrücklich nicht diese
   * Funktion; sie rechnet nur, was sie bekommt.
   */
  gridAfterKw: number[] | undefined,
): MonthlyTariffComparison | undefined {
  return buildMonthlyTariffComparisonWithParts(loadProfile, tariffParams, pricing, gridAfterKw)
    ?.comparison
}

/** Wie `buildMonthlyTariffComparison`, dazu die Kosten je Weg in Teilen (`annualCostsOf`). */
export function buildMonthlyTariffComparisonWithParts(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs,
  gridAfterKw: number[] | undefined,
): { comparison: MonthlyTariffComparison; parts: MonthlyComparisonParts } | undefined {
  const spotSide = combinedIntervalPrices(loadProfile, pricing)
  if ('blocker' in spotSide) return undefined
  return monthlyComparisonOf(loadProfile, tariffParams, pricing, gridAfterKw, spotSide) as
    | { comparison: MonthlyTariffComparison; parts: MonthlyComparisonParts }
    | undefined
}

/**
 * Der Vergleich OHNE Börsenseite: fehlen nur die Konditionen des dynamischen Tarifs, steht „Ihr
 * Tarif heute" vollständig da (Arbeitspreis, Netz, Abgaben, Fixkosten); aWATTar- und
 * Vergleichstarif-Reihen entfallen. `undefined` bei unbekanntem Liefertarif oder Lücke.
 */
export function buildOwnTariffMonthlyComparison(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs,
): MonthlyCostComparison | undefined {
  return buildOwnTariffMonthlyComparisonWithParts(loadProfile, tariffParams, pricing)?.comparison
}

/** Wie `buildOwnTariffMonthlyComparison`, dazu die Kosten von „Ihr Tarif heute" in Teilen. */
export function buildOwnTariffMonthlyComparisonWithParts(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs,
): { comparison: MonthlyCostComparison; parts: MonthlyComparisonParts } | undefined {
  if (tariffParams.supplierTariff === 'unknown') return undefined
  return monthlyComparisonOf(loadProfile, tariffParams, pricing, undefined, null)
}

/**
 * Der Intervallpreis von „Ihr Tarif heute": Arbeitspreis samt Aufschlag, flach (ohne HT/NT), mit Netz
 * und Abgaben. `null` bei unbekanntem Liefertarif.
 */
export function ownTariffIntervalPrices(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs,
): CombinedIntervalPrices | null {
  if (tariffParams.supplierTariff === 'unknown') return null
  return combinedIntervalPrices(
    loadProfile,
    pricing,
    withSupplierSurcharge(tariffParams, tariffParams.energyPriceCtPerKwh),
  )
}

/**
 * Kosten eines Wegs ohne Speicher über den Messzeitraum (€, nicht hochgerechnet), in den Teilen von
 * `WayCostComponents`; die Abgaben bildet `annualCostsOf` als Rest der Monatsreihe.
 */
export type WayCostParts = { energyEur: number; gridEur: number; feedInEur: number }
export type MonthlyComparisonParts = {
  own?: WayCostParts
  comparison?: WayCostParts
  dynamic?: WayCostParts
}

function monthlyComparisonOf(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs,
  gridAfterKw: number[] | undefined,
  /** `null` = ohne Börsenseite. */
  spotSide: { prices: number[]; parts: IntervalPriceParts } | null,
): { comparison: MonthlyCostComparison; parts: MonthlyComparisonParts } | undefined {
  const spotPrices = spotSide ? spotSide.prices : null
  // Bei unbekanntem Liefertarif gibt es „Ihr Tarif heute" nicht — die Reihe wird `null`, nicht 0.
  const currentSide = ownTariffIntervalPrices(loadProfile, tariffParams, pricing)
  if (currentSide !== null && 'blocker' in currentSide) return undefined

  /*
   * D7-Revision Weg 2 — der selbst gefundene Vergleichstarif. Dieselbe Funktion, dieselben Netz-,
   * Mess- und Abgabenposten; getauscht wird GENAU der Energiepreis. Brutto Eingetragenes ist hier
   * schon netto (`mapDraftToTariffParams`); ein unumgerechnetes `'gross'` lässt den Weg entfallen.
   */
  const comparisonTariff =
    spotPrices && tariffParams.comparisonSupplier?.priceBasis === 'net'
      ? tariffParams.comparisonSupplier
      : null
  const comparisonSide = comparisonTariff
    ? combinedIntervalPrices(loadProfile, pricing, comparisonTariff.energyPriceCtPerKwh)
    : null
  const comparisonOk = comparisonSide && !('blocker' in comparisonSide) ? comparisonSide : null
  const comparisonPrices = comparisonOk ? comparisonOk.prices : null

  const deltaHours = intervalHours(loadProfile)
  const feedInCt = feedInTariffCtPerKwh(loadProfile, tariffParams)
  const covered = new Array<boolean>(12).fill(false)
  /*
   * Die belegten Kalendertage je Monat, als lokale `YYYY-MM-DD`-Zeichenketten. Ein Set, weil ein
   * Tag 96 Intervalle hat und die Gebühr genau EINMAL je Tag anteilig anfällt.
   *
   * ⚠ Der Schlüssel trägt das JAHR mit — anders als der Monatsindex des Charts, der einen
   * einzelnen Jahrgang voraussetzt (dokumentierte Grenze). Über einen mehrjährigen Lastgang würden
   * die Balken sich zwar weiterhin überlagern, die Tageszählung bliebe aber korrekt; ein Schlüssel
   * ohne Jahr zählte den 15. Jänner zweier Jahre als einen Tag und rechnete die Gebühr zu niedrig.
   */
  const coveredDates = new Set<string>()
  const monthIndex = new Array<number>(loadProfile.readings.length)
  const rawKw = new Array<number>(loadProfile.readings.length)
  // Fehlt der Dispatch-Wert (kann nur bei abweichender Reihenlänge passieren), gilt der rohe
  // Bezug — dann steht die Reihe „mit Speicher" auf der Reihe „ohne Steuerung", statt eine
  // Ersparnis zu behaupten, die nicht gerechnet wurde.
  const afterKw = gridAfterKw ? new Array<number>(loadProfile.readings.length) : null

  for (let i = 0; i < loadProfile.readings.length; i++) {
    const reading = loadProfile.readings[i]!
    // Monatsgrenzen nach LOKALER Wanduhr — dieselbe Ableitung wie `coveredMonthlyPeaksKw` (§3.4/§3.5).
    // Ausdrücklich NICHT `periodIndexByInterval`: das folgt dem Abrechnungsmodell und lieferte bei
    // `annual_max` einen einzigen Balken für das ganze Jahr.
    const { year, month, day } = utcMsToLocalFields(Date.parse(reading.ts), loadProfile.timezoneMeta)
    monthIndex[i] = month - 1
    covered[month - 1] = true
    coveredDates.add(
      `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    )
    rawKw[i] = reading.gridPowerKw
    if (afterKw) afterKw[i] = gridAfterKw![i] ?? reading.gridPowerKw
  }

  // Dieselbe Bewertung wie die Energie-Ersparnis (`energyCostEur`); getauscht wird je Reihe nur der Preis.
  const costByMonth = (grid: number[], drawCtPerKwh: number[]): number[] =>
    energyCostEur(grid, { drawCtPerKwh, feedInCtPerKwh: feedInCt, deltaHours }, monthIndex).byMonthEur
  const zeros = (): number[] => new Array<number>(12).fill(0)
  const current = currentSide ? costByMonth(rawKw, currentSide.prices) : zeros()
  const withoutControl = spotPrices ? costByMonth(rawKw, spotPrices) : zeros()
  const withBattery = afterKw && spotPrices ? costByMonth(afterKw, spotPrices) : zeros()
  const comparison = comparisonPrices ? costByMonth(rawKw, comparisonPrices) : zeros()

  // Teile der Bezugskosten ohne Speicher (Preisteile aus `combinedIntervalPrices`), Einspeisung je Weg gleich.
  const drawPartEur = (ctPerKwh: readonly number[]): number => {
    let eur = 0
    for (let i = 0; i < rawKw.length; i++) {
      if (rawKw[i]! > 0) eur += (rawKw[i]! * ctPerKwh[i]! * deltaHours) / 100
    }
    return eur
  }
  let feedInEur = 0
  for (let i = 0; i < rawKw.length; i++) {
    if (rawKw[i]! < 0) feedInEur += (rawKw[i]! * feedInCt * deltaHours) / 100
  }

  /*
   * ── DIE FIXKOSTEN, TAGWEISE AUFGETEILT (Delta 19) ────────────────────────────────────────────
   * Je belegtem Kalendertag ein Tagesanteil: die Monatsgebühren durch die Länge IHRES Monats, die
   * Netz-Jahrespauschale durch die Länge IHRES Jahres. Beides schaltjahres-korrekt, weil die
   * Längen aus dem Datum kommen und nicht aus einer angenommenen 30 bzw. 365.
   *
   * ⚠ Die Netzentgelt-Zeile wird JE TAG gesucht (`findGridTariffRow`, dieselbe Auswahl wie beim
   * Arbeitspreis) — ein Preisblattwechsel mitten im Zeitraum wird damit von selbst richtig
   * bewertet, statt den Stand des ersten Tages über den ganzen Lastgang zu ziehen.
   */
  const supplierFeeEurPerMonth = tariffParams.supplierBaseFeeEurPerMonth ?? 0
  // `null` kann hier nicht vorkommen: `combinedIntervalPrices` hat den Vergleich dann schon verweigert.
  const dynamicTariff = resolveDynamicTariff(pricing)
  const awattarFeeEurPerMonth = !spotPrices
    ? 0
    : dynamicTariff
      ? dynamicTariff.baseFeeEurPerMonth
      : AWATTAR_BASE_FEE.eurPerMonth
  const networkFix = new Array<number>(12).fill(0)
  const meteringFix = new Array<number>(12).fill(0)
  const eagFlatFix = new Array<number>(12).fill(0)
  const usageChargeFix = new Array<number>(12).fill(0)
  const supplierFix = new Array<number>(12).fill(0)
  const awattarFix = new Array<number>(12).fill(0)
  const comparisonFix = new Array<number>(12).fill(0)
  // Gebrauchsabgabe auf die Lieferanten-Grundgebühr (WGAG Tarif C Post 1a) — je Reihe, weil jede
  // Reihe ihre eigene Gebühr trägt. Die Gebührenfelder in `fixedCosts` bleiben netto.
  const supplierLevyFix = new Array<number>(12).fill(0)
  const awattarLevyFix = new Array<number>(12).fill(0)
  const comparisonLevyFix = new Array<number>(12).fill(0)

  for (const date of coveredDates) {
    const year = Number(date.slice(0, 4))
    const month = Number(date.slice(5, 7))
    const idx = month - 1
    const daysThisMonth = daysInMonth(year, month)
    const daysThisYear = daysInYear(year)
    const monthShare = 1 / daysThisMonth
    const yearShare = 1 / daysThisYear

    const row = findGridTariffRow(pricing.gridTariffRows ?? [], date)
    const networkDay = annualFlatNetworkFeeEur(row) * yearShare
    const meteringDay = meteringFeeDayShareEur(row, daysThisMonth, daysThisYear)
    /*
     * ⚠ Der Abgabenzeitraum wird JE TAG gesucht, genau wie die Tarifzeile. `combinedIntervalPrices`
     * hat oben bereits sichergestellt, dass jeder Tag einen trägt; fehlte hier trotzdem einer,
     * bliebe die Gebrauchsabgabe für diesen Tag aus, statt mit einem geratenen Satz zu rechnen.
     */
    const levy: LevyPeriodInput | null = findLevyPeriod(pricing.levies?.periods ?? [], date)

    networkFix[idx]! += networkDay
    meteringFix[idx]! += meteringDay
    /*
     * Förderpauschale UND der Grundpreis-Teil des Förderbeitrags — beide verbrauchsunabhängig,
     * beide tagesanteilig.
     *
     * ⚠ Vom Grundpreis zählt hier NUR die Einheit `eur_per_year`. Ein Satz in €/kW·Jahr ist ein
     * LEISTUNGSpreis und gehört damit in dieselbe Rechnung wie der Netz-Grundpreis derselben
     * Einheit — den `annualFlatNetworkFeeEur` aus genau diesem Grund ebenfalls überspringt. Diese
     * drei Reihen vergleichen Arbeitspreise und Fixbeträge; ein leistungsabhängiger Posten stünde
     * in allen dreien gleich hoch und verschöbe nur das Niveau (s. Modulkopf).
     */
    eagFlatFix[idx]! += (levy?.eagPauschaleEurPerYear ?? 0) * yearShare
    if (levy?.eagFoerderbeitragGrundpreisUnit === 'eur_per_year') {
      eagFlatFix[idx]! += levy.eagFoerderbeitragGrundpreisAmount * yearShare
    }
    // Bemessungsgrundlage hier: die beiden NETZ-Fixposten; die Lieferantengebühren folgen je Reihe.
    // Die EAG-Pauschale steht draussen — eine Abgabe bemisst sich nicht an einer Abgabe.
    const usageRate = levy?.gebrauchsabgabeRate ?? 0
    usageChargeFix[idx]! += (networkDay + meteringDay) * usageRate
    supplierFix[idx]! += supplierFeeEurPerMonth * monthShare
    supplierLevyFix[idx]! += supplierFeeEurPerMonth * monthShare * usageRate
    awattarFix[idx]! += awattarFeeEurPerMonth * monthShare
    awattarLevyFix[idx]! += awattarFeeEurPerMonth * monthShare * usageRate
    if (comparisonTariff) {
      comparisonFix[idx]! += comparisonTariff.baseFeeEurPerMonth * monthShare
      comparisonLevyFix[idx]! += comparisonTariff.baseFeeEurPerMonth * monthShare * usageRate
    }
  }

  for (let idx = 0; idx < 12; idx++) {
    // Alles, was am ANSCHLUSS oder am Gesetz hängt, geht in ALLE DREI Reihen; die beiden
    // Lieferanten-Gebühren jeweils nur dorthin, wo sie tatsächlich anfallen.
    const shared =
      networkFix[idx]! + meteringFix[idx]! + eagFlatFix[idx]! + usageChargeFix[idx]!
    const awattar = awattarFix[idx]! + awattarLevyFix[idx]!
    current[idx]! += shared + supplierFix[idx]! + supplierLevyFix[idx]!
    withoutControl[idx]! += shared + awattar
    if (gridAfterKw) withBattery[idx]! += shared + awattar
    comparison[idx]! += shared + comparisonFix[idx]! + comparisonLevyFix[idx]!
  }

  const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0)
  const fixedCosts: MonthlyCostComparison['fixedCosts'] = {
    networkBaseFeeEur: sum(networkFix),
    meteringFeeEur: sum(meteringFix),
    eagFlatFeeEur: sum(eagFlatFix),
    usageChargeOnFixedEur: sum(usageChargeFix),
    supplierBaseFeeEur: sum(supplierFix),
    ...(spotPrices ? { awattarBaseFeeEur: sum(awattarFix) } : {}),
    supplierFeeEurPerMonth,
    ...(spotPrices ? { awattarFeeEurPerMonth } : {}),
    coveredDays: coveredDates.size,
    ...(comparisonPrices ? { comparisonSupplierBaseFeeEur: sum(comparisonFix) } : {}),
  }

  const mask = (values: number[]): (number | null)[] =>
    values.map((v, i) => (covered[i] ? v : null))

  const gridFixEur = sum(networkFix) + sum(meteringFix) + sum(usageChargeFix)
  const wayParts = (parts: IntervalPriceParts, supplierFixEur: number): WayCostParts => ({
    energyEur: drawPartEur(parts.energyCtPerKwh) + supplierFixEur,
    gridEur: drawPartEur(parts.gridCtPerKwh) + gridFixEur,
    feedInEur,
  })
  const parts: MonthlyComparisonParts = {
    ...(currentSide ? { own: wayParts(currentSide.parts, sum(supplierFix) + sum(supplierLevyFix)) } : {}),
    ...(comparisonOk && comparisonTariff
      ? { comparison: wayParts(comparisonOk.parts, sum(comparisonFix) + sum(comparisonLevyFix)) }
      : {}),
    ...(spotSide ? { dynamic: wayParts(spotSide.parts, sum(awattarFix) + sum(awattarLevyFix)) } : {}),
  }

  const comparisonResult: MonthlyCostComparison = {
    currentTariffEur: currentSide ? mask(current) : null,
    ...(spotPrices ? { spotWithoutControlEur: mask(withoutControl) } : {}),
    ...(gridAfterKw && spotPrices ? { spotWithBatteryEur: mask(withBattery) } : {}),
    ...(comparisonPrices && comparisonTariff
      ? {
          comparisonTariffEur: mask(comparison),
          comparisonSupplier: comparisonTariff.supplier,
          ...(comparisonTariff.relation === 'own_contract'
            ? { comparisonRelation: comparisonTariff.relation }
            : {}),
        }
      : {}),
    coveredMonths: covered.filter(Boolean).length,
    fixedCosts,
  }
  return { comparison: comparisonResult, parts }
}
