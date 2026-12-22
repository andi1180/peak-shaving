import type { AnnualScenario } from './annual-scenario'
import type { AnnualTariffProjection } from './annual-projection'
import type { BatteryCandidate } from './battery'
import type { LevyComponentLabel } from './levies'
import type { PlannedPvValue } from './planned-pv-value'
import type { PvValueScenario } from './pv-value'
import type { BillingModel } from './tariff'
import type { TariffOptimizationStatus } from './tariff-pricing'
import type { TariffSwitchPlan } from './tariff-switch-plan'

/**
 * [ANNAHME, fixiert mit §3.4-Implementierung] Verteilung der Bezugsspitzen für die
 * Report-Aufschlüsselung nach Wochentag/Uhrzeit/Monat. Bucket-Semantik: der
 * MAXIMALE Bezug (kW) innerhalb des Buckets über den gesamten abgedeckten Zeitraum —
 * bewusst nicht Anzahl der Intervalle und nicht aufsummierte Energie. Begründung:
 * für Peak Shaving ist relevant, WANN hoch belastete Zeitfenster liegen (z.B.
 * Morgenspitze einer Bäckerei), nicht wie oft irgendein Bezugswert > 0 vorkommt.
 * Wochentag-Index 0=Montag..6=Sonntag, Monat-Index 0=Jänner — beide nach lokaler
 * Zeit (`LoadProfile.timezoneMeta`), nicht UTC.
 */
export type PeakDistribution = {
  byWeekday: number[] // 7 (Mo..So), Max-kW je Wochentag
  byHour: number[] // 24, Max-kW je Stunde
  byMonth: number[] // 12, Max-kW je Monat
}

/**
 * PROVISORISCH (§3.10 / §6.2) — speist die drei Report-Charts.
 *
 * Bewusster Zuschnitt (Vorschlag, siehe Handover): trägt NUR die Größen, die die UI
 * NICHT selbst aus dem bereits geparsten Lastgang ableiten kann — Kapp-Schwellen,
 * Spitzen-Overlays und die SoC-/Batterie-Zerlegung eines repräsentativen Tages.
 * KEINE Duplikation der bis zu 35.040 15-min-Rohpunkte: die UI besitzt den Lastgang
 * bereits client-side; Downsampling der Jahresübersicht bleibt UI-Sache (DESIGN.md:
 * uPlot/Downsample bei Performance-Bedarf).
 */
export type DispatchTrace = {
  /** Chart 1: Kapp-Schwelle je Abrechnungsperiode (1 bei `annual_max`, 12 bei `monthly_*`). */
  capKwByPeriod: number[]
  /**
   * Die Monatsschwellen chronologisch (Jahr + Monat) — gesetzt GENAU DANN, wenn bei monatlicher
   * Abrechnung (`monthly_*`) eine Kappung gerechnet ist. Bei doppeltem Kalendermonat trägt
   * `capKwByPeriod` nur die höhere der beiden Schwellen, diese Liste beide. Additiv, kein
   * Versionssprung; ältere Ergebnisse tragen das Feld nicht.
   */
  monthlyCapsChrono?: MonthlyCapChrono[]
  /** Chart 1: welche der `peaks.top` wurden abgefangen (anklickbare Spitzen-Details, §6.2). */
  caughtPeaks: Array<{
    ts: string
    originalKw: number
    residualKw: number
    caught: boolean
  }>
  /**
   * Chart 3 (Tages-Energiefluss): repräsentative Tage in voller 15-min-Auflösung.
   * Batterieleistung + SoC sind Simulations-Interna und NUR hier verfügbar; die
   * übrigen Charts kommen ohne Rohreihe aus.
   *
   * Deterministische Auswahl (PROVISORISCH markiert, aber NICHT ermessensoffen —
   * die Auswahl ist eine fachliche Aussage, keine UI-Kosmetik; U2 trifft sie nicht still):
   * - `label: 'worst_caught_peak'` — PFLICHT: der Tag der teuersten ABGEFANGENEN Spitze.
   *   Zeigt den Peak-Shaving-Kernfall (die Batterie fängt die teuerste Spitze ab).
   * - `label: 'pv_strong'` — OPTIONAL: ein PV-starker Tag für den Eigenverbrauchs-Fall.
   * Reihenfolge/Vorhandensein: der Pflicht-Tag ist immer enthalten; der PV-Tag nur,
   * wenn ein PvProfile bzw. Einspeisung vorliegt.
   */
  representativeDays: Array<{
    date: string // ISO-Datum des Tages
    label: 'worst_caught_peak' | 'pv_strong'
    intervals: Array<{
      ts: string
      gridPowerKw: number // nach Batterie
      /**
       * Brutto-PV-Erzeugung (kW, ≥ 0) bei vorhandenem PvProfile; ohne PvProfile die am Zähler
       * sichtbare Einspeisung `max(0,−grid)` (MVP-Fallback). Mit Brutto-PV ist der abgeleitete
       * Verbrauch = `gridPowerKw − batteryPowerKw + pvGenerationKw` (der 4. Strom fürs Chart).
       */
      pvGenerationKw: number
      /** Vorzeichen-Konvention: **+ = laden, − = entladen** (verhindert spiegelverkehrten Fluss in U2). */
      batteryPowerKw: number
      socKwh: number
    }>
  }>
  /**
   * ── STUNDEN-HEATMAP: NETTO-Batteriefluss je (Stunde des Tages × Kalendermonat), in kWh ────────
   *
   * `[stunde 0..23][monat 0..11]`, Vorzeichen wie überall im Trace: **+ = laden, − = entladen**.
   * Gezählt wird die NETZSEITIGE Menge (`batteryPowerKw × Δt`) — also das, was tatsächlich bezogen
   * bzw. abgegeben wurde, nicht die im Speicher ankommende Energie (die läge auf der Ladeseite um
   * den Wirkungsgrad darunter, s. `MonthlyChargePrice.chargedKwh`).
   *
   * ── ⚠ WARUM 24 UND NICHT 96 STUNDEN-SPALTEN ──────────────────────────────────────────────────
   * Der Fahrplan liegt im 15-min-Gitter, die PREISQUELLE aber stündlich (aWATTar, `spot_prices`).
   * Eine Viertelstunden-Achse suggerierte eine Auflösung, die es preisseitig nicht gibt — man sähe
   * vier nebeneinanderliegende Zellen, deren Unterschiede ausschliesslich aus der Last stammen,
   * und läse sie als Steuerungsentscheidung.
   *
   * ── ⚠ `null` HEISST „KEIN MESSWERT", `0` HEISST „SPEICHER RUHT" ──────────────────────────────
   * Eine Zelle ist `null`, wenn in dieser Stunde dieses Monats kein einziges Intervall im Lastgang
   * liegt (Teiljahres-Lastgang: elf leere Spalten). Sie ist `0`, wenn Intervalle vorliegen und sich
   * Laden und Entladen darin zu null aufheben oder gar nichts fliesst — das ist eine Aussage, keine
   * Lücke. Dieselbe Regel wie bei `MonthlyTariffComparison`: eine 0 an der Stelle eines fehlenden
   * Monats sähe aus wie „gemessen, es fliesst nichts".
   *
   * Optional und additiv (kein `bundleVersion`-Sprung, B14-2): ein älteres archiviertes Ergebnis
   * trägt das Feld nicht, und `undefined` ist dort die zutreffende Aussage.
   */
  batteryFlowByHourMonth?: (number | null)[][]
  /**
   * Ø-Ladepreis je Kalendermonat samt den beiden Zahlen, ohne die er nichts aussagt (02.09.2026).
   *
   * ── ⚠ NUR BEI EINER ECHTEN PREISKURVE — SONST GAR NICHT ──────────────────────────────────────
   * Die Engine setzt das Feld ausschliesslich, wenn der Delta-4-Hebel angefordert UND rechenbar
   * war (`tariffOptimization.computable === true`). Der Grund ist derselbe wie beim
   * Monatsvergleich: `intervalTariffRates` füllt die Preisreihe im nicht berechenbaren Fall
   * bewusst durchgehend mit dem Standard-Arbeitspreis — eine daraus gebildete Auswertung zeigte
   * dann in jedem Monat „Ladepreis = Entladepreis = Durchschnitt" und behauptete damit, die
   * Steuerung bringe nichts, statt zu sagen, dass sie nicht bewertbar ist.
   *
   * Auch das statische HT/NT-Fenster ist ausgenommen: dort nimmt der Preis genau zwei Werte an,
   * und ein arithmetisches Mittel darüber ist eine Aussage über Fensterlängen, nicht über
   * Preisbewegung — dieselbe Überlegung, aus der die Tages-Rangfolge (§3.6.2) dort nicht greift.
   */
  monthlyChargePrice?: MonthlyChargePrice
}

/**
 * Ø-Ladepreis, Ø-Entladepreis und der Vergleichswert je Kalendermonat (Index 0 = Jänner, Länge 12).
 *
 * ── ⚠ OHNE `averageCtPerKwh` IST DIE GANZE GRÖSSE WERTLOS ──────────────────────────────────────
 * „Der Speicher hat im März zu 7,2 ct geladen" ist für sich genommen keine Auskunft — teuer oder
 * günstig ist das erst im Verhältnis zu dem, was in diesem März überhaupt zu zahlen war.
 * `averageCtPerKwh` ist deshalb kein Beiwerk, sondern die Bezugsgrösse: das UNGEWICHTETE Mittel
 * über ALLE Intervalle des Monats, also der Preis, den ein Speicher zahlte, der blind über den
 * Monat verteilt lädt. Liegt der Ladepreis darunter, hat die Steuerung tatsächlich die günstigen
 * Stunden getroffen.
 *
 * ── ⚠ `chargedKwh` IST NETZSEITIG — UND DAS IST DIE EINE STELLE, AN DER DER WIRKUNGSGRAD ZÄHLT ─
 * Der Dispatch schreibt `soc += P·Δ·η` beim Laden und `soc −= P·Δ` beim Entladen: die NETZseitige
 * Menge ist `P·Δ` auf beiden Seiten, die im Speicher ankommende Menge liegt auf der LADESEITE um
 * den Faktor η darunter (bei η = 0,9 rund 11 %), auf der Entladeseite ist sie identisch. Gezählt
 * wird durchgängig die netzseitige, bezogene und bezahlte Menge — sie ist die, die auf der
 * Rechnung steht, und sie ist die Gewichtung, zu der der Ladepreis gehört.
 *
 * ⚠ Auf den PREIS selbst wirkt die Wahl nicht: ein gewichtetes Mittel ist gegen einen konstanten
 * Faktor auf allen Gewichten invariant (η kürzt sich aus Zähler und Nenner). Genau deshalb steht
 * `chargedKwh` mit im Contract — an ihm ist die Verwechslung überhaupt erst messbar, und eine
 * still SoC-seitig gerechnete Menge sähe um 11 % daneben ohne dass irgendeine Zahl auffällig würde.
 *
 * ── ⚠ `null` HEISST NICHT ÜBERALL DASSELBE ──────────────────────────────────────────────────────
 * Bei `averageCtPerKwh`/`chargedKwh`/`dischargedKwh`: kein Messwert in diesem Kalendermonat.
 * Bei `chargeCtPerKwh`/`dischargeCtPerKwh` zusätzlich: der Monat ist gemessen, aber es wurde nicht
 * geladen bzw. nicht entladen — dann gibt es kein gewichtetes Mittel, und eine 0 wäre ein Preis,
 * den nie jemand bezahlt hat.
 */
export type MonthlyChargePrice = {
  /** Mit der bezogenen Menge gewichteter Ø-Arbeitspreis der LADE-Intervalle (ct/kWh). */
  chargeCtPerKwh: (number | null)[]
  /** Mit der abgegebenen Menge gewichteter Ø-Arbeitspreis der ENTLADE-Intervalle (ct/kWh). */
  dischargeCtPerKwh: (number | null)[]
  /** Der Vergleichswert: UNGEWICHTETES Mittel über alle Intervalle des Monats (ct/kWh). */
  averageCtPerKwh: (number | null)[]
  /** Netzseitig BEZOGENE Lademenge (kWh) — die Gewichtung von `chargeCtPerKwh`, s. oben. */
  chargedKwh: (number | null)[]
  /** Netzseitig abgegebene Entlademenge (kWh) — die Gewichtung von `dischargeCtPerKwh`. */
  dischargedKwh: (number | null)[]
}
// Chart 2 (Kostenvergleich mit/ohne Batterie über Horizont) wird aus den
// perBattery-Aggregaten (Ersparnis-/Investitionsfelder) gespeist — kein Trace nötig.

/**
 * Das Ergebnis EINER Batterie-Simulation, ohne jede Investitionsrechnung (§3.6/§3.7).
 *
 * ── WARUM DIESER TYP SEIT DEM 01.09.2026 EIGENS BENANNT IST ────────────────────────────────────
 * Er war bis dahin der anonyme Elementtyp von `perBattery` und trug die ROI-Felder mit. Seit dem
 * Bestandsspeicher-Ausbau gibt es einen zweiten, gleichrangigen Ort für dieselben Zahlen, an dem
 * eine Investition ausdrücklich NICHT existiert: die bereits installierte Anlage des Kunden
 * (`existingBatteryAnalysis.entry`). Sie ist bezahlt — eine Amortisationszeit beantwortet dort
 * eine Kaufentscheidung, die längst gefallen ist.
 *
 * Die Trennung ist deshalb kein Refactoring-Selbstzweck: sie macht es dem Typsystem UNMÖGLICH,
 * für die bestehende Anlage eine Investition auszuweisen — statt sich darauf zu verlassen, dass
 * die Oberfläche sie weglässt. Struktur und Feldbedeutung von `perBattery` sind unverändert.
 */
/**
 * Womit der Energie-Anteil bewertet ist: `full_price` = voller Intervallpreis aus den Preisdaten
 * (Energie, Netz, Abgaben); `energy_price_only` = ohne rechenbare Preisdaten nur Arbeitspreis bzw.
 * Nachttarif und Einspeisevergütung — Netzentgelte und Abgaben auf die Mengendifferenz fehlen;
 * `own_tariff_full_price` = voller Intervallpreis des EIGENEN Tarifs (Arbeitspreis, Netz, Abgaben),
 * weil nur die Konditionen des dynamischen Tarifs fehlen und der Tarifvergleich deshalb entfällt.
 */
export type EnergySavingBasis = 'full_price' | 'own_tariff_full_price' | 'energy_price_only'

/**
 * Benutzungsdauer-Stufen einer Netzreihe (DE, Schritt 8b): gewählte Stufe = die günstigere je
 * Abrechnungsjahr, `correctionEur` ersetzt LP · P. Fehlt bei Zeilen ohne Stufen.
 */
export type NetworkTierSummary = {
  tier: 1 | 2
  /** Informativ — entschieden wird über das Kostenminimum, nicht über die Schwelle. */
  thresholdHours: number
  usageHours: number | null
  costTier1Eur: number
  costTier2Eur: number
  correctionEur: number
}

/**
 * `energySavingPerYear` in vier Teilen (netto, pro Jahr, gleicher `annualizationFactor`); die Summe ist
 * `energySavingPerYear`. Die Gebrauchsabgabe steckt in Energie bzw. Netz (Prozentsatz auf ihre Basis),
 * `leviesPartPerYear` ist der Rest (Elektrizitätsabgabe, EAG-Förderbeitrag Arbeit, DE-Posten je kWh).
 * Ohne volle Preisreihe (`energy_price_only`) sind Netz und Abgaben exakt 0.
 */
export type EnergySavingComponents = {
  energyPartPerYear: number
  gridPartPerYear: number
  leviesPartPerYear: number
  /** Änderung des Einspeiseerlöses; negativ, wenn mit Speicher weniger eingespeist wird. */
  feedInPartPerYear: number
}

/**
 * Jahreskosten eines Tarifwegs OHNE Speicher in Teilen (netto, gleicher `annualizationFactor` wie die
 * Monatsreihe). `totalCostPerYear` ist exakt die Jahreszahl der Pfadwahl (Monatsreihe × Faktor), ohne
 * Leistungspreis; `leviesCostPerYear` ist der Rest, damit die Summe aufgeht.
 */
export type WayCostComponents = {
  /** Energiepreis samt Aufschlag und Lieferanten-Grundgebühr, je mit Gebrauchsabgabe. */
  energyCostPerYear: number
  /** Netz-Arbeitspreis, Netzverlust, Netz-Jahrespauschale, Messpreis, je mit Gebrauchsabgabe. */
  gridCostPerYear: number
  /** Abgaben je kWh, EAG-Pauschale, EAG-Grundpreis in €/Jahr. */
  leviesCostPerYear: number
  /** Einspeiseerlös als Kosten: negativ oder 0. */
  feedInCostPerYear: number
  totalCostPerYear: number
}

/** Jahreskosten ohne Speicher je Tarifweg plus der Leistungsteil; fehlt ohne rechenbare Preisreihe. */
export type AnnualCosts = {
  /** Ein Weg fehlt, wenn es seine Monatsreihe nicht gibt (`own`: Ist-Tarif, `dynamic`: Börse ohne Steuerung). */
  ways: { own?: WayCostComponents; comparison?: WayCostComponents; dynamic?: WayCostComponents }
  demand: {
    /**
     * `current.leistungspreisCostPerYear` × Gebrauchsabgabe-Faktor. Anders als das Ist-Kosten-Feld
     * MIT Gebrauchsabgabe, weil die Leistungspreis-Ersparnis des Speichers sie auch enthält.
     */
    gridCostPerYear: number
    /** `current.eagGrundpreisCostPerYear`, sonst 0. */
    leviesCostPerYear: number
  }
}

export type BatteryResultEntry = {
  battery: BatteryCandidate
  newBilledKw: number
  leistungspreisSavingPerYear: number
  /** Stufenergebnis der Speicher-Reihe; nur bei Netzentgelt-Zeilen mit Stufen. */
  networkTier?: NetworkTierSummary
  /**
   * Senkung des EAG-Förderbeitrags Leistung pro Jahr (ohne Gebrauchsabgabe) am selben `billedKw`.
   * Steckt in `totalSavingPerYear`; fehlt, wenn 0 — ältere Ergebnisse tragen das Feld nicht.
   */
  eagDemandSavingPerYear?: number
  /**
   * Energie-Ersparnis PRO JAHR: Energiekosten der Netzreihe ohne Speicher − mit Speicher, über
   * `annualizationFactor` hochgerechnet (§3.7). Zusammen mit `leistungspreisSavingPerYear` ergibt
   * sie `totalSavingPerYear` exakt. Kann negativ sein (Ladeverluste, Kapp-Energie).
   */
  energySavingPerYear: number
  /** Der GEMESSENE Energie-Anteil über den abgedeckten Zeitraum (nicht hochgerechnet). */
  energySavingOverCoveredPeriod: number
  energySavingBasis: EnergySavingBasis
  /** `energySavingPerYear` in Teilen; fehlt bei Ergebnissen vor `ENGINE_VERSION` 1.9.19-mvp. */
  energySavingComponents?: EnergySavingComponents
  /** `365 / coveredDays` bei einem echten Teilzeitraum-Lastgang, sonst exakt `1`. */
  annualizationFactor: number
  /** Abgedeckte Tage — die Bezugsgrösse des Faktors, damit Report/CSV sie benennen können. */
  coveredDays: number
  totalSavingPerYear: number // Summe aus DEMSELBEN Fahrplan (keine Doppelrechnung)
  /** Hinweise der Ersparnisrechnung — ohne Geldbeträge (die stünden sonst netto im Brutto-Report). */
  warnings: string[]
  dispatchTrace?: DispatchTrace
}

/** Die ROI-Felder (§3.9) — nur für ein Gerät, das noch zu kaufen ist. */
export type BatteryRoiSummary = {
  totalInvestment: number
  subsidyAmount: number
  /** IFB- plus AfA-Wirkung innerhalb des Horizonts (Richtwert); NIE von der Investition abgezogen, 0 ohne Steuerwirkung. */
  taxBenefit: number
  /** `true` GENAU DANN, wenn die Steuerwirkung gerechnet ist (Steuersatz UND IFB oder AfA-Dauer) — dann steht `taxEffect`. */
  taxEffectsIncluded: boolean
  /**
   * Betrag je Programm „€ pro kWh" für DIESES Gerät, vor der Begrenzung auf die Investition —
   * Reihenfolge wie `assumptions.subsidyPrograms`; fehlt ohne Programme.
   */
  subsidyProgramAmounts?: number[]
  /** Investition nach Förderung (§3.9) — die Steuerwirkung steckt nicht darin. */
  netInvestment: number
  amortizationYears: number
  netSavingOverHorizon: number
  /** Nach-Steuer-Richtwert (§3.9, Revision 27.09.2026); fehlt ohne Steuerwirkung. */
  taxEffect?: BatteryTaxEffect
}

/** Ein eingetragenes Förderprogramm „€ pro kWh", wie gerechnet (Beträge netto). */
export type AnalysisSubsidyProgram = {
  label: string | null
  eurPerKwh: number
  maxKwh: number | null
  maxPercent: number | null
}

export type AnalysisTaxAssumptions = {
  taxRatePercent: number
  investitionsfreibetragPercent: number | null
  depreciationYears: number | null
}

/** Steuerwirkung auf Basis `netInvestment`; die Einsparung ist mit dem Steuersatz belastet. */
export type BatteryTaxEffect = {
  /** IFB % × Basis × Steuersatz, einmalig im Jahr 1. */
  ifbEffect: number
  /** Basis ÷ Abschreibungsdauer × Steuersatz in den Jahren 1 bis n; 0 ohne Abschreibungsdauer. */
  annualDepreciationEffect: number
  amortizationYearsAfterTax: number
  netSavingOverHorizonAfterTax: number
}

/**
 * Ein §3.8-Hinweis zu einem Katalog-Kandidaten: Code plus Nettowerte. Den Satz bildet der Report,
 * damit Beträge in derselben Anzeigebasis stehen wie alle anderen (H3: `heim` brutto).
 */
export type BatteryNotice =
  | { code: 'foundation_required'; foundationCost: number }
  | { code: 'separate_inverter'; extraInverterCost: number }
  | { code: 'power_limited'; maxPowerKw: number }

/**
 * Speicherwert im EIGENEN Tarif des Kunden, ohne Wechsel zu aWATTar. Eine zusätzliche Zahl neben
 * `totalSavingPerYear` (das immer die aWATTar-Zahl ist): sie steckt in keiner Summe, keiner
 * Amortisation und keiner Reihung.
 *
 * Bewertet mit derselben Kostenfunktion wie „Ihr Tarif heute" im Monatsvergleich (Arbeitspreis
 * plus Netz und Abgaben je Intervall, Einspeisung zur Einspeisevergütung), einmal auf dem rohen
 * Netzbezug und einmal auf dem Netzbezug nach einem Fahrplan, der mit genau dieser Preisreihe
 * geplant ist. Grundgebühren kürzen sich heraus, der Leistungspreis ist nicht enthalten.
 */
export type OwnTariffStorage = {
  /** Kosten „Ihr Tarif heute" ohne − mit Speicher, über `annualizationFactor` hochgerechnet. */
  savingPerYear: number
  /** Dieselbe Differenz über den abgedeckten Zeitraum (nicht hochgerechnet). */
  savingOverCoveredPeriod: number
  /** Immer der volle Intervallpreis; ohne rechenbare Preisdaten entsteht das Feld nicht. */
  basis: 'full_price'
  /** Weniger Einspeisung als ohne Speicher (kWh, abgedeckter Zeitraum): eingelagerte PV. */
  selfConsumptionGainKwh: number
  /** Ladung, die nicht aus PV-Überschuss desselben Intervalls stammt (kWh, abgedeckter Zeitraum). */
  gridChargeKwh: number
  /** Einspeisung mit Speicher (kWh, abgedeckter Zeitraum). */
  feedInKwh: number
  /**
   * `surplus_dp` = Kostenminimum über den Horizont (`runSurplusOptimizedDispatch`); `none` = ohne
   * Einspeisung und ohne lohnende Arbitrage (η × höchster ≤ niedrigster Preis) — der Speicher kann
   * nichts sparen, die Ersparnis ist exakt 0 und wird nicht simuliert.
   */
  planner: 'surplus_dp' | 'none'
}

/**
 * Warum `ownTariffStorage` `null` ist: kein bekannter Arbeitspreis, keine rechenbaren Preisdaten,
 * ein HT/NT-Tarif (den „Ihr Tarif heute" nicht abbildet) oder aktive Spitzenkappung für das Gerät.
 */
export type OwnTariffStorageUnavailableReason =
  'supplier_tariff_unknown' | 'no_price_data' | 'time_of_use_tariff' | 'peak_shaving_active'

/** Ein Katalog-Kandidat, wie ihn `recommendBattery` (§3.8) liefert: Ergebnis PLUS Investition. */
export type BatteryRoiEntry = BatteryResultEntry &
  BatteryRoiSummary & {
    notices: BatteryNotice[]
    /** Fehlt in Ergebnissen vor dieser Fassung; `null` mit `ownTariffStorageReason`, wenn nicht rechenbar. */
    ownTariffStorage?: OwnTariffStorage | null
    /** Gesetzt GENAU DANN, wenn `ownTariffStorage` `null` ist. */
    ownTariffStorageReason?: OwnTariffStorageUnavailableReason
  } & Partial<StoragePathFields>

/** Ein Festpreis: der heutige Tarif des Kunden oder sein selbst gefundener Vergleichstarif. */
export type FixedTariffSide = 'own' | 'comparison'

/**
 * Auf welchem Tarif das Gerät gerechnet ist und was es gegenüber dem besten Weg OHNE Speicher bringt.
 * Die Felder stehen gemeinsam oder gar nicht: gesetzt GENAU DANN, wenn der dynamische Tarif
 * rechenbar ist. Alle übrigen Felder des Eintrags sind die Werte des gewählten Pfads, gemessen an
 * demselben Tarif ohne Speicher. Jahreskosten netto, ohne Leistungspreis.
 */
export type StoragePathFields = {
  /** Der Pfad mit den kleineren Jahreskosten mit Speicher; bei Gleichstand `dynamic`. */
  storagePath: 'dynamic' | 'fixed'
  /** Gesetzt GENAU DANN, wenn `storagePath` `fixed` ist. */
  fixedTariffSide?: FixedTariffSide
  /** Der günstigste Tarif ohne Speicher — für alle Geräte derselbe. */
  bestWithoutStorage: { side: FixedTariffSide | 'dynamic'; costPerYearEur: number }
  /** `bestWithoutStorage` − Jahreskosten mit Speicher auf dem gewählten Pfad. Kann negativ sein. */
  savingVsBestWithoutStoragePerYear: number
  /** Amortisation und Netto über den Horizont auf dieser Ersparnis; das Netto reiht die Geräte. */
  amortizationVsBestYears: number
  netVsBestOverHorizon: number
}

/** Das empfohlene Gerät am günstigeren Festpreis, auch wenn für es `dynamic` gewählt ist (netto, pro Jahr). */
export type RecommendedFixedPath = {
  batteryId: string
  tariffSide: FixedTariffSide
  costWithoutStoragePerYearEur: number
  energySavingPerYear: number
  /** `energySavingPerYear` in Teilen; fehlt bei Ergebnissen vor `ENGINE_VERSION` 1.9.19-mvp. */
  energySavingComponents?: EnergySavingComponents
  /** Leistungspreis inkl. Gebrauchsabgabe plus EAG-Förderbeitrag Leistung. */
  peakShavingSavingPerYear: number
  /** Kosten ohne Speicher − Energie-Ersparnis − Spitzenkappung. */
  costWithStoragePerYearEur: number
}

/** Warum die Empfehlung gewählt ist — Werte netto, den Satz bildet der Report (s. `BatteryNotice`). */
export type RecommendationRationale = {
  code: 'best_net_saving'
  totalSavingPerYear: number
  amortizationYears: number
  netSavingOverHorizon: number
  horizonYears: number
}

/**
 * Ein durchgerechnetes Szenario „bestehende Anlage + EIN Zusatzgerät" (01.09.2026).
 *
 * ── ⚠ ALLE ERSPARNIS-FELDER SIND DIFFERENZEN, KEINE BRUTTOWERTE ────────────────────────────────
 * Simuliert wird der KOMBINIERTE virtuelle Speicher (`combineBatteries`, Kapazität und Leistung
 * addiert, Wirkungsgrad kapazitätsgewichtet). Ausgewiesen wird davon aber ausschliesslich, was
 * ÜBER die bestehende Anlage hinausgeht: `kombiniert − Bestand allein`, je Kategorie und in Summe.
 * Die Bruttozahl der Kombination wäre die Antwort auf eine Frage, die niemand stellt — der Kunde
 * hat seinen Speicher bereits, und dessen Ersparnis bekommt er auch ohne Neukauf.
 *
 * ── UND `battery` IST DAS ZUSATZGERÄT, NICHT DIE KOMBINATION ───────────────────────────────────
 * Bezahlt wird allein das Zusatzgerät. `totalInvestment` und `amortizationYears` entstehen deshalb
 * aus `calculateRoi(zusatzKandidat, inkrementelleErsparnis, …)` — nie aus dem kombinierten
 * Kandidaten, der die addierte Kapazität zum Zusatzpreis trüge und damit eine Investition
 * behauptete, die es nirgends gibt. Der kombinierte Kandidat steht als `combined` daneben, damit
 * der Report die resultierende Gesamtgrösse benennen kann.
 */
export type AddonBatteryScenario = BatteryResultEntry &
  BatteryRoiSummary & {
    /** Der virtuelle Speicher, mit dem tatsächlich simuliert wurde (Bestand + `battery`). */
    combined: BatteryCandidate
  }

/**
 * Die bestehende Anlage des Kunden — der primäre Block des Reports, wenn er einen Speicher hat.
 *
 * ⚠ Ein GESCHWISTERFELD für die Szenarien wäre falsch: sie sind Differenzen GEGEN `entry` und ohne
 * ihn sinnlos. Zwei getrennte optionale Felder liessen den Zustand „Szenarien ohne Bezugsgrösse"
 * überhaupt erst entstehen, und die Oberfläche müsste einen Fall behandeln, den es fachlich nicht
 * gibt. Ein Feld, zwei Mitglieder — sie entstehen gemeinsam oder gar nicht.
 */
export type ExistingBatteryAnalysis = {
  /** Ergebnis der bestehenden Anlage allein, mit ihren EXAKTEN Werten (kein Katalog-Ersatz). */
  entry: BatteryResultEntry
  /** Je Katalog-Kandidat ein Szenario „zusätzlich zum Bestand" — dieselbe Reihenfolge wie `perBattery`. */
  addonScenarios: AddonBatteryScenario[]
}

/**
 * Engine-Ausgabe-Contract (§3.10) — autoritativ, die einzige Wahrheit für beide UIs.
 * Bewusst als TS-Typ (nicht zod): ein zweites, parallel gepflegtes Schema würde genau
 * die Drift erzeugen, die B1 für die Eingaben vermeidet. Ein zod-Mirror kann ergänzt
 * werden, falls der Worker-Harness die gemockte Ausgabe zur Laufzeit validieren soll.
 */
/**
 * Warum eine Analyse ohne Speicherempfehlung dasteht (K3b-2).
 *
 * Heute genau ein Wert; der Typ ist trotzdem ein Aufzählungstyp und kein `'no_candidates'`-Literal,
 * damit ein zweiter Grund (etwa „Kategorie unbekannt") später additiv danebentreten kann, ohne
 * jede Auswertung umzubauen.
 */
export type NoRecommendationReason = 'no_candidates'

/**
 * K4: Nur ein Teil der Kandidaten trägt eine Installationspauschale — die Reihung vergleicht dann
 * Investitionen mit und ohne Installation. `withoutInstallation` sind die Geräte-Kennungen ohne.
 */
export type InstallationCoverageLimitation = {
  code: 'installation_partial'
  withoutInstallation: string[]
}

/** Ein Jahressatz des EAG-Förderbeitrags Leistung (netto) und seine Tage im Auswertungsfenster. */
export type EagDemandRatePart = { year: number; eurPerKwYear: number; days: number }

type ChronoMonth = {
  /** `YYYY-MM`, lokale Zeit. */
  yearMonth: string
  /** Kalendertage des Monats im Messfenster. */
  daysInWindow: number
  /** Gewicht in der Jahressumme: 1/12 × eigene Tage ÷ Tage aller gleichen Kalendermonate im Fenster. */
  weight: number
}

/** Ein chronologischer Monat des Lastgangs mit seiner Bezugsspitze. */
export type MonthlyPeakChrono = ChronoMonth & { peakKw: number }

/** Ein chronologischer Monat des Lastgangs mit der Kapp-Schwelle eines Geräts. */
export type MonthlyCapChrono = ChronoMonth & { capKw: number }

export type AnalysisResult = {
  current: {
    annualPeakKw: number
    monthlyPeaksKw: number[] // 12
    /**
     * Die Monatsspitzen chronologisch (Jahr + Monat) — nur gesetzt, wenn das Fenster einen
     * Kalendermonat mehrfach enthält (dann trägt `monthlyPeaksKw` dort das Maximum).
     */
    monthlyPeaksChrono?: MonthlyPeakChrono[]
    billedKw: number // gem. billingModel (§3.5)
    leistungspreisCostPerYear: number
    /** Stufenergebnis des Ist-Lastgangs; nur bei Netzentgelt-Zeilen mit Stufen (dann = `correctionEur`). */
    networkTier?: NetworkTierSummary
    /**
     * Der GRUNDPREIS-Teil des EAG-Förderbeitrags als Jahresbetrag — aber NUR, wenn er ein
     * LEISTUNGSpreis ist (€/kW·Jahr: Netzebene 3–6 und NE 7 mit Leistungsmessung).
     *
     * ⚠ ER IST NICHT DERSELBE POSTEN WIE DER LEISTUNGSPREIS DES NETZBETREIBERS, auch wenn beide
     * an denselben kW hängen: der eine ist die Netznutzung, der andere eine gesetzliche Abgabe
     * (EAG 2021, Preisblatt EX104). Sie dürfen deshalb nirgends zu einer Zahl verschmelzen.
     *
     * ── ⚠ WARUM ER HIER UND NICHT IN `MonthlyFixedCosts` STEHT ──────────────────────────────
     * `buildMonthlyTariffComparison` überspringt den Grundpreis in dieser Einheit bewusst — aus
     * demselben Grund wie den Netz-Grundpreis derselben Einheit (`annualFlatNetworkFeeEur`): ein
     * leistungsabhängiger Posten auf Monate zu verteilen verlangte eine Aufteilungsregel, die
     * weder Preisblatt noch Pflichtenheft hergeben. Er ist damit eine JAHRESGRÖSSE neben den
     * Monatsreihen — dieselbe Stellung wie `leistungspreisCostPerYear`, und deshalb derselbe Ort.
     * Wer ihn zu einem Monatsbalken addiert, zählt ihn doppelt, sobald er dort einmal auftaucht.
     *
     * `undefined` heisst „nicht bezifferbar" und ausdrücklich nicht `0`: keine Abgabensätze
     * übergeben, kein Satz für den Zeitraum belegt, der Satz ist ein fixer Jahresbetrag
     * (NE 7 ohne Leistungsmessung — dann steckt er bereits in `MonthlyFixedCosts.eagFlatFeeEur`).
     * Über einen Satzwechsel gilt der tagesgewichtete Satz (`assumptions.eagDemandRateParts`).
     * Additiv und optional — wie `monthlyComparison` erzwingt das keinen `bundleVersion`-Sprung.
     */
    eagGrundpreisCostPerYear?: number
  }
  peaks: {
    top: Array<{ ts: string; kw: number }>
    distribution: PeakDistribution
  }
  perBattery: BatteryRoiEntry[]
  /**
   * Das empfohlene Katalog-Gerät — `null`, wenn es gar keine Kandidaten gab (K3b-2).
   *
   * ── ⚠ `null` HEISST NICHT „ES RECHNET SICH KEINER" ────────────────────────────────────────────
   * Das ist der andere, ältere Fall: voller Katalog, `perBattery` gefüllt, eine Empfehlung, von
   * der der Report abrät (`netSavingOverHorizon <= 0`). Hier ist der KATALOG leer — es gab nichts
   * zu bewerten. Warum, steht in `noRecommendationReason`; alles ausser der Gerätewahl (Ist-Kosten,
   * Spitzen, Tarifvergleich) ist unverändert gerechnet.
   */
  recommendation: {
    batteryId: string
    rationale: RecommendationRationale
  } | null
  /**
   * Warum es keine Empfehlung gibt. Gesetzt GENAU DANN, wenn `recommendation === null` —
   * sonst fehlt das Feld, und ein vor K3b-2 abgelegtes Bündel bleibt dadurch wortgleich lesbar.
   *
   * `'no_candidates'`: der übergebene Katalog war leer (heute: für diese Kundenkategorie ist kein
   * Gerät freigegeben). Ein Aufzählungstyp und kein Satz — den Wortlaut wählt die Oberfläche, die
   * ihn zeigt; derselbe Grund wie bei `TariffOptimizationBlocker.kind`.
   */
  noRecommendationReason?: NoRecommendationReason
  /** Gesetzt nur bei rechenbarem dynamischem Tarif und bekanntem Festpreis. */
  recommendedFixedPath?: RecommendedFixedPath
  /** Gesetzt GENAU DANN, wenn die Kandidaten gemischt mit und ohne Installation gerechnet sind. */
  installationCoverage?: InstallationCoverageLimitation
  assumptions: {
    // Transparenz-Panel & Editierbarkeit (§6.2). Erweiterbar (§3.10 „…").
    /** Anzeigewert: Wirkungsgrad der Empfehlung, sonst des Bestandsspeichers, sonst `null` (K3d). */
    roundTripEfficiency: number | null
    horizonYears: number
    /** `null` bei unbekanntem Liefertarif (`TariffParams.supplierTariff: 'unknown'`). */
    energyPriceCtPerKwh: number | null
    /**
     * Aufschlag des heutigen Lieferanten (netto, nicht im Arbeitspreis enthalten) samt Bezeichnung —
     * gesetzt GENAU DANN, wenn mit einem gerechnet ist. Additiv, kein Versionssprung.
     */
    supplierSurchargeCtPerKwh?: number
    supplierSurchargeLabel?: string
    /** `null`, wenn nicht angegeben — dann speist der Lastgang nicht ein (sonst Abbruch). */
    einspeiseverguetungCtPerKwh: number | null
    /** `null`, wenn kein Leistungspreis anfällt (`TariffParams.billingModel`). */
    billingModel: BillingModel | null
    /**
     * Gesetzt, wenn die Wiener Gebrauchsabgabe ohne Standortangabe angenommen wurde
     * (`LevySchedule.locationAssumed`). Optional und additiv — kein Bündel-Versionssprung.
     */
    levyLocationAssumed?: 'vienna'
    /**
     * Die im Rechenzeitraum verwendeten Abgabenposten je kWh (`LevyPeriodInput.perKwhComponents`),
     * nur Namen. Fehlt das Feld, nennt der Report die österreichischen Abgaben (Fassung ≤ 18).
     */
    levyComponents?: LevyComponentLabel[]
    /**
     * Die Teilsätze des EAG-Förderbeitrags Leistung — gesetzt GENAU DANN, wenn der Zeitraum über
     * einen Satzwechsel läuft und deshalb nach Tagen gewichtet wurde. Additiv, kein Versionssprung.
     */
    eagDemandRateParts?: EagDemandRatePart[]
    /**
     * Gesetzt GENAU DANN, wenn die Spitzenkappung trotz geschätzter PV gerechnet ist: alle Spitzen
     * stammen dann aus dem gemessenen Lastgang ohne PV-Abzug. Additiv, kein Versionssprung.
     */
    estimatedPvPeakMode?: 'measured_peaks'
    /**
     * Name und Konditionen (netto) des dynamischen Tarifs, 1:1 aus dem Input — gesetzt GENAU DANN,
     * wenn der Input einen gültigen trägt. Fehlt das Feld, nennt der Report aWATTar (Fassung ≤ 19).
     */
    dynamicTariff?: { name: string; markupCtPerKwh: number; baseFeeEurPerMonth: number }
    /** Die Steuerangaben der Nach-Steuer-Richtwerte — gesetzt GENAU DANN, wenn sie gerechnet sind. */
    tax?: AnalysisTaxAssumptions
    /** Die Förderprogramme „€ pro kWh" — gesetzt GENAU DANN, wenn mit ihnen gerechnet ist. */
    subsidyPrograms?: AnalysisSubsidyProgram[]
  }
  /**
   * Delta 9 (B21-3b/9a): Konnte der Tarifoptimierungs-Hebel für diese Analyse gerechnet werden?
   *
   * `undefined` heisst: gar nicht angefordert (der Hebel war aus) — kein Fehlerfall, sondern der
   * unveränderte Stand vor B21. Sonst trägt das Feld entweder `{ computable: true }` oder den
   * strukturierten Befund (`side`/`kind`/`ranges`/`message`).
   *
   * ── WARUM EIN EIGENES FELD UND NICHT `dataQuality.warnings` ────────────────────────────────────
   * Bis B21-3b reiste der Befund als reiner TEXT in den Warnungen, weil es keine Anzeige gab, die
   * ihn hätte auswerten können. Seit Delta 9a gibt es sie — und eine Oberfläche, die an einem Satz
   * erkennen müsste, ob eine Zahl gezeigt werden darf, wäre genau die Kopplung, die
   * `TariffOptimizationBlocker` mit seinen drei Feldern vermeidet. Der Text steht deshalb nicht
   * mehr zusätzlich in `warnings`: derselbe Befund an zwei Orten liefe beim nächsten Umbau
   * auseinander, und der Leser sähe denselben Satz zweimal auf einer Seite.
   */
  tariffOptimization?: TariffOptimizationStatus
  /**
   * Der bereits installierte Speicher des Kunden samt der Frage „lohnt sich ein zusätzlicher?"
   * (01.09.2026). `undefined` heisst: keine Bestandsanlage angegeben — dann ist dieser Report
   * Zeile für Zeile der bisherige (Katalog-Empfehlung, Investition, Amortisation).
   *
   * ── WARUM EIN OPTIONALES TOP-LEVEL-FELD UND NICHT `perBattery` ────────────────────────────────
   * Präzedenz `tariffOptimization` direkt darüber, und aus demselben Grund: `perBattery` ist der
   * KATALOG-Lauf, sortiert nach `netSavingOverHorizon`, aus dem `recommendation` entsteht. Der
   * Speicher des Kunden hat dort nichts zu suchen — er ist keine Kaufoption, und mit einem
   * Platzhalter-Preis von 0 sortierte er sich zwangsläufig auf Platz 1 und würde als Empfehlung
   * ausgesprochen. Der Katalog-Lauf bleibt deshalb unangetastet; er ist zugleich die Grundlage der
   * Zusatzspeicher-Szenarien.
   *
   * Ein älteres archiviertes Ergebnis trägt das Feld nicht (`undefined`) — das ist kein Fehler,
   * sondern die zutreffende Aussage „damals gab es diese Unterscheidung nicht". Wie bei
   * `tariffOptimization` erzwingt das keinen `bundleVersion`-Sprung (B14-2).
   */
  existingBatteryAnalysis?: ExistingBatteryAnalysis
  /**
   * D6 Teil 2b (17.09.2026): die auf ein volles Jahr hochgerechneten Kosten der beiden Tarifwege
   * „Ihr Tarif heute" und „aWATTar ungesteuert", je aufgeteilt in gemessenen und geschätzten Anteil.
   *
   * `undefined` heisst: nicht angefordert — der Lastgang deckte ein volles Jahr ab, oder der
   * Aufrufer hat die Hochrechnung schlicht nicht ausgeführt. Kein Fehlerfall, und wie bei
   * `tariffOptimization`/`existingBatteryAnalysis` darüber KEIN `bundleVersion`-Sprung (B14-2).
   *
   * ⚠ Es ist ein PARALLELER Weg neben `tariffOptimization`, kein Ersatz: dort gilt der
   * `complete === false`-Blocker für den echten Zeitraum unverändert (Delta 15 Regel C), hier wird
   * für den FEHLENDEN Zeitraum nachgeladen und jede Näherung benannt. Die beiden Zahlen antworten
   * auf verschiedene Fragen und dürfen nicht gegeneinander ausgetauscht werden.
   */
  annualProjection?: AnnualTariffProjection
  /**
   * D6 Teil 3 (22.09.2026): das Kapitel „Hochrechnung auf ein ganzes Jahr" — die FÜNF
   * Wege, gerechnet auf einem synthetischen 365-Tage-Lastgang.
   *
   * `undefined` heisst: nicht angefordert ODER nicht bildbar (volles Jahr, Standardprofil, unter
   * 4 vollen Wochen, Preislücke im Jahresfenster). Kein Fehlerfall, und wie bei den drei Feldern
   * darüber KEIN `bundleVersion`-Sprung (B14-2).
   *
   * ── ⚠ WORIN ES SICH VON `annualProjection` UNTERSCHEIDET ────────────────────────────────────
   * `annualProjection` rechnet ZWEI KOSTENZEILEN über eine flach verteilte Lücke und lässt den
   * Dispatch ausdrücklich aus („eine zweite Simulation über Daten, die es nicht gibt"). Dieses
   * Feld geht den anderen Weg: es baut erst einen vollständigen, aus ECHTEN Messwerten der
   * gemessenen Wochenblocks gefüllten Lastgang und lässt darauf die GANZE Rechenkette laufen — Batterie,
   * Ladesteuerung und Spitzenkappung eingeschlossen. Geschätzt ist damit die EINGABE, nicht das
   * Ergebnis. Die beiden Felder sind nicht gegeneinander austauschbar und sollen auch nicht
   * nebeneinander im selben Kapitel stehen.
   */
  annualScenario?: AnnualScenario
  /**
   * „Ihre PV-Anlage" (22.09.2026): was die BESTEHENDE Anlage über den ausgewerteten Zeitraum wert
   * war — rekonstruiert, indem die geschätzte Erzeugung wieder auf den Netzbezug AUFADDIERT wird.
   *
   * `undefined` heisst: nicht angefordert ODER nicht zutreffend (keine bestehende Anlage, ein
   * Lastgang mit gemessener Einspeisung, keine abgelegte Erzeugungsreihe, keine Preisseiten). Kein
   * Fehlerfall, und wie bei den vier Feldern darüber KEIN `bundleVersion`-Sprung (B14-2).
   *
   * ⚠ ES IST DIE GEGENRICHTUNG ZU `pv_already_in_grid_profile` (`pvGeneratorEligibility`) UND
   * KEIN WIDERSPRUCH DAZU. Dort wird die Schätzung NICHT abgezogen, weil die Erzeugung im
   * gesenkten Bezug bereits steckt; hier wird sie addiert, um den Zustand OHNE Anlage zu bilden.
   * Der gerechnete Lastgang aller übrigen Zahlen bleibt davon unberührt — die Rekonstruktion
   * verlässt dieses Feld nicht.
   *
   * ⚠ DIE ZAHL GEHÖRT IN KEINE ERSPARNIS-SPANNE (D8): sie ist bereits gehoben und steckt in den
   * Ist-Kosten. S. Kopf von `pv-value.ts`.
   */
  pvValue?: PvValueScenario
  /**
   * Wert der GEPLANTEN Anlage ohne Speicher. Nur gesetzt, wenn eine geschätzte Erzeugung abgezogen
   * wurde und der Ist-Tarif bekannt ist. Additiv: kein `bundleVersion`-Sprung.
   */
  plannedPvValue?: PlannedPvValue
  /**
   * Gewählter Tarifstand für Netzentgelte und Abgaben (Entwurf `ratesAsOfDate`). Fehlt ohne Wahl.
   * Additiv: kein `bundleVersion`-Sprung.
   */
  ratesAsOf?: RatesAsOfInfo
  /**
   * Jahreskosten ohne Speicher je Tarifweg in Teilen, auf dem gerechneten Lastgang (bei geplanter PV
   * nach Abzug). Fehlt ohne rechenbare Preisreihe. Additiv: kein `bundleVersion`-Sprung.
   */
  annualCosts?: AnnualCosts
  /**
   * Halbjahreswechsel Fix ↔ Börse, ohne Speicher; Tarif-Kennungen `comparison` und `spot`.
   * Fehlt ohne Vergleichstarif oder Börsenseite ganz. Additiv: kein `bundleVersion`-Sprung.
   */
  tariffSwitchPlan?: TariffSwitchPlan
  dataQuality: {
    coveredDays: number
    /** Anzahl der 12 Kalendermonate (lokal) mit ≥ 1 Messwert. < 12 = Teiljahres-Datensatz (§3.5) —
     * verzerrt `monthly_*`-Abrechnung; der Report zieht daraus die prominente Teiljahres-Warnung. */
    coveredMonths: number
    gapsInterpolated: number
    /**
     * Längste ZUSAMMENHÄNGENDE interpolierte Lücke, in 15-min-Slots (0 = keine).
     *
     * Neben `gapsInterpolated` (der SUMME), weil die Summe die gefährlichere Lage nicht zeigt:
     * 2.000 über das Jahr verstreute Einzelslots sind eine Kleinigkeit, 2.000 am Stück sind drei
     * Wochen ohne jede Messung — linear zwischen den Rändern aufgefüllt, also ohne jede Lastspitze,
     * die dort tatsächlich stattgefunden hat. Der Report zieht daraus einen eigenen Hinweis; er ist
     * ausdrücklich NICHT der Teiljahres-Hinweis (`coveredMonths`): dort FEHLT ein Zeitraum, hier
     * sieht der Zeitraum vollständig aus und hat trotzdem keine Substanz.
     */
    largestGapSlots: number
    warnings: string[]
  }
}

/**
 * Der gewählte Tarifstand: Netzentgelt-Zeile und Abgaben dieses Tages gelten über den ganzen Lauf,
 * Verbrauch und Börsenpreise bleiben aus dem gemessenen Zeitraum.
 */
export type RatesAsOfInfo = {
  /** Stichtag `YYYY-MM-DD`. */
  date: string
  /** Gerechneter Leistungspreis netto in €/kW·a (aus der Netzentgelt-Zeile des Stichtags). */
  demandPriceEurPerKwYear: number
  /** Der Leistungspreis aus dem Entwurf (€/kW·a netto) — `null`, wenn dort keiner steht. */
  draftDemandPriceEurPerKwYear: number | null
}
