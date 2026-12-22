// SoC-Simulation, Kapp-Schwellen-Suche & Spitzen-Reserve (§3.6/§3.6.1). Reine, deterministische
// Physik, kein I/O. Die Primitiven (searchCaps/computeSocFloor/runCombinedDispatch) sind controlType-
// agnostisch; der `simulateBattery`-Orchestrator wählt die Kappungs-Konfiguration je controlType
// (`static` = reserve-frei, keine Spitzenkappung — OP#5). Ein optionales `PvProfile` (§3.1) wird
// AUSGERICHTET/konsistenzgeprüft (`alignPvGrossToLoad`) und als Brutto-PV in den Trace geführt, ändert
// aber NICHT den Dispatch (der speicherbare Überschuss steckt bereits im signierten Netz-Lastgang). Die
// Ersparnis-Zuschreibung (§3.7), die Empfehlung (§3.8) und die Worker-/UI-Verdrahtung sind eigene,
// hier NICHT enthaltene Bausteine.
export { simulateBattery } from './simulate'
export type { BatterySimulationResult } from './simulate'
export { searchCaps, searchCapForPeriod } from './cap-search'
export type { CapSearchResult } from './cap-search'
export { computeSocFloor } from './reserve'
export { runCombinedDispatch } from './dispatch'
export type { DispatchResult } from './dispatch'
export { runPeakProtection } from './peak-protection'
// Delta 3/8 (9b-1): die EINE Stelle, an der entschieden wird, ob die Spitzenkappung überhaupt
// gerechnet und kreditiert wird — von `simulateBattery` (§3.6) und `computeBatterySavings` (§3.7)
// gemeinsam benutzt.
export { peakShavingBlockers, isPeakShavingDisabled } from './peak-shaving'
export type { PeakShavingBlocker } from './peak-shaving'
export { measuredPeakLoad, type EstimatedPvPeakMode } from './peak-mode'
export { buildDispatchTrace } from './trace'
export { alignPvGrossToLoad, pvConsistencyWarning, pvCoverageWarning } from './pv'
// Delta 4 (B21-3b): der kombinierte Intervallpreis. `evaluateTariffOptimization` ist der Weg für
// einen Aufrufer, der EINMAL profilweit wissen will, ob der Tarifoptimierungs-Hebel rechenbar ist —
// dieselbe Rechnung wie in `intervalTariffRates`, keine zweite Prüfung daneben.
export {
  intervalTariffRates,
  evaluatePriceSeries,
  evaluateTariffOptimization,
  combinedIntervalPrices,
} from './tou'
export type { IntervalTariffRates, CombinedIntervalPrices, IntervalPriceParts } from './tou'
// Tages-Rangfolge für Laden/Entladen (§3.6 Schritt 5, 02.09.2026): zwei Schranken auf denselben
// EINEN Fahrplan — Ladeobergrenze und Preis-Untergrenze —, gebildet aus der Preisreihe (Delta 4)
// und der Physik des Kandidaten. Aktiv nur bei einer echten Preiskurve, nicht beim HT/NT-Fenster.
export { dailyPriceOrder } from './daily-price-order'
export type { DailyPriceOrder, DailyPriceOrderInputs } from './daily-price-order'
// Monatsvergleich „Ist vs. aWATTar ohne Steuerung vs. aWATTar mit Speicher" (01.09.2026) — reine
// Aggregation über den bereits gerechneten Dispatch; beide Preisreihen kommen aus DERSELBEN
// `combinedIntervalPrices`, nur mit unterschiedlicher Energiepreis-Eingabe.
export {
  buildMonthlyTariffComparison,
  buildMonthlyTariffComparisonWithParts,
  buildOwnTariffMonthlyComparison,
  buildOwnTariffMonthlyComparisonWithParts,
  ownTariffIntervalPrices,
} from './monthly-tariff-comparison'
export type { MonthlyComparisonParts, WayCostParts } from './monthly-tariff-comparison'
// ⚠ `parseClockMinutes` wird hier NICHT mehr re-exportiert: Es liegt seit dem 02.09.2026 in
// `shared` (`tariff-window-rules.ts`) und ist von dort erreichbar. Ein zweiter Weg zur selben
// Funktion wäre genau die Doppelung, die das Verschieben vermeiden sollte — und er hatte
// ausserhalb dieser Datei ohnehin null Konsumenten (gemessen).
export { findGridTariffRow, findGridTariffWindow } from './grid-tariff-window'
export type { PvAlignment } from './pv'
export {
  START_SOC_FRACTION,
  startSoc,
  intervalHours,
  drawSeries,
  toPhysics,
  periodIndexByInterval,
} from './helpers'
export type { BatteryPhysics } from './helpers'
export { dispatchPlanningFor, HINDSIGHT_PLANNING } from './planning'
export type { DispatchPlanning } from './planning'
