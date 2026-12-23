import type { AnalysisTaxAssumptions, EnergySavingComponents } from './analysis-result'

/**
 * Der Wert einer GEPLANTEN PV-Anlage — PV allein, ohne Speicher.
 *
 * „Ohne PV" ist der gemessene Lastgang, „mit PV" derselbe Lastgang abzüglich der geschätzten
 * Erzeugung. Das ist umgekehrt zu `PvValueScenario` (bestehende Anlage: „mit" gemessen, „ohne"
 * rekonstruiert), deshalb ein eigenes Feld.
 *
 * Beide Kostenseiten sind „Ihr Tarif heute": Energie samt Aufschlag, Netz-Arbeitspreis, Netzverlust,
 * Abgaben je kWh, Einspeisung zur Einspeisevergütung. Verbrauchsunabhängige Gebühren stehen auf
 * beiden Seiten gleich und fallen aus dem Wert heraus. Leistungspreis, EAG-Beitrag je kW und die
 * Korrektur aus Benutzungsdauer-Stufen fehlen: eine PV senkt hier keine abgerechnete Spitze.
 */
export type PlannedPvPeriod = {
  /** Geschätzte Erzeugung. */
  generationKwh: number
  /** Davon im selben Intervall verbraucht: Erzeugung − Einspeisung. */
  selfConsumptionKwh: number
  feedInKwh: number
  /** Einspeisung × Einspeisevergütung, in `withPvEur` bereits abgezogen. */
  feedInRevenueEur: number
  withoutPvEur: number
  withPvEur: number
  /** `withoutPvEur − withPvEur`. */
  valueEur: number
}

export type PlannedPvMonth = {
  year: number
  /** 1–12, Ortszeit. */
  month: number
  generationKwh: number
  selfConsumptionKwh: number
  valueEur: number
}

export type PlannedPvValue = {
  source: 'estimated'
  /** Herkunft der Ertragsschätzung; die Wetterjahre stehen in `estimatedPvMetadata`. */
  yieldSource: { provider: 'PVGIS'; systemLossPercent: number }
  coveredDays: number
  /** 1 − Einspeisung ÷ Erzeugung (0–1); `null` ohne Erzeugung. */
  selfConsumptionShare: number | null
  /** Der Messzeitraum. */
  measured: PlannedPvPeriod
  /** Dieselben Grössen je Jahr; `null` unter 365 Messtagen — die fehlende Jahreszeit wird nicht geschätzt. */
  annual: PlannedPvPeriod | null
  /** `annual.valueEur` in Teilen; gesetzt genau dann, wenn `annual` gesetzt ist. */
  annualValueComponents?: EnergySavingComponents
  /**
   * Derselbe Jahreswert zum künftigen Preis des eigenen Vertrags (Vergleichstarif `own_contract`,
   * netto, ohne heutigen Aufschlag). Nur mit `annual`.
   */
  annualAtContractPrice?: { valueEur: number; valueComponents: EnergySavingComponents }
  /** Chronologisch (Jahr + Monat), nur Monate mit Messwerten. */
  months: PlannedPvMonth[]
  /** Investition netto, nur wenn im Entwurf gesetzt. */
  investmentEur?: number
  /** (Investition − Förderung) ÷ Wert je Jahr, gemeinsam mit `investmentEur`; `null` ohne Jahreswert oder bei Wert ≤ 0. */
  amortizationYears?: number | null
  /** Eingetragene Förderung netto, wie im Entwurf; gerechnet wird höchstens die Investition. */
  subsidyEur?: number
  /** Steuerangaben der PV (nur Gewerbe, mit Steuersatz und PV-Abschreibungsdauer); `depreciationYears` ist die der PV. */
  tax?: AnalysisTaxAssumptions
}
