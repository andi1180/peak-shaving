import type {
  AnalysisResult,
  BatteryCandidate,
  BatteryNotice,
  FinancialParams,
  InstallationCoverageLimitation,
  LevySchedule,
  LoadProfile,
  PvProfile,
  RecommendationRationale,
  RecommendedFixedPath,
  TariffParams,
  TariffPricingInputs,
} from 'shared'

import { topPeaksKw } from '../peaks/metrics'
import { calculateRoi } from '../roi/roi'
import { computeBatterySavings, eagDemandSavingField } from '../savings/attribute'
import { drawSeries, intervalIndicesByPeriod, maxPositiveDraw, periodIndexByInterval } from '../simulation/helpers'
import type { DispatchPlanning } from '../simulation/planning'
import { simulateBattery } from '../simulation/simulate'
import { buildDispatchTrace } from '../simulation/trace'
import { chooseStoragePath, storagePathContext, type StoragePathContext } from './storage-path'

/**
 * Empfehlung & Ranking über den Katalog (§3.8). Reine Engine-Logik, keine Worker-/UI-
 * Verdrahtung. Verkettet für JEDEN Katalog-Kandidaten dieselben, bereits gebauten Bausteine —
 * `simulateBattery` (§3.6) → `computeBatterySavings` (§3.7) → `calculateRoi` (§3.9) — zu einem
 * vollständigen `AnalysisResult.perBattery`-Eintrag. KEINE Vorfilterung: auch offensichtlich
 * ungeeignete Kandidaten (z. B. zu schwach) bekommen eine echte Simulation samt erklärender
 * Warnung — Transparenz statt stilles Weglassen (Prinzip 5).
 */
export type RecommendationResult = Pick<AnalysisResult, 'perBattery' | 'recommendation'> & {
  /**
   * Netzbezug nach dem Dispatch des EMPFOHLENEN Kandidaten (signiert, + = Bezug) — die
   * Eingangsgrösse der Monatsreihe „aWATTar mit der empfohlenen Batterie" (D7).
   *
   * ⚠ Rückgabewert und ausdrücklich KEIN Contract-Feld, exakt wie `ExistingBatteryOutcome`
   * (`compute-analysis.ts`) es für die bestehende Anlage vormacht: eine Rohreihe mit bis zu 35.040
   * Werten im `AnalysisResult` wäre eine zweite, ungenutzte Kopie des Dispatchs — derselbe Grund,
   * aus dem `DispatchTrace` den Lastgang nicht dupliziert.
   *
   * ⚠ Nur der EINE bestgereihte Kandidat. Die Reihen der übrigen Katalog-Geräte entstehen im
   * selben Lauf (sie fallen bei jeder Simulation ohnehin an) und werden nach der Sortierung
   * verworfen; sie wandern nicht mit heraus.
   *
   * ⚠ Mit dynamischem Tarif IMMER die Reihe des dynamic-Pfads, auch wenn für das Gerät der Festpreis
   * gewählt ist (`storagePath: 'fixed'`): die Monatsreihe bewertet sie mit dem Börsenpreis.
   */
  recommendedGridAfterKw: number[] | undefined
  /** Das empfohlene Gerät am günstigeren Festpreis; fehlt ohne dynamischen Tarif oder ohne Festpreis. */
  recommendedFixedPath?: RecommendedFixedPath
}

/**
 * Ein Katalog-Kandidat, wie ihn dieses Modul intern führt: der Contract-Eintrag und die Reihe, die
 * nicht in den Contract darf. Sortiert wird über die Paare, nicht über die Einträge — sonst wäre
 * nach dem Sortieren nicht mehr auffindbar, welche Reihe zum Sieger gehört, und ein zweiter Lauf
 * nur für sie wäre eine zweite Simulation derselben Batterie.
 */
type PerBatteryOutcome = {
  entry: AnalysisResult['perBattery'][number]
  gridAfterKw: number[]
  fixedPath?: RecommendedFixedPath
}

/** Toleranz für den "Leistung reicht nicht"-Heuristikvergleich (kW) — s. `isPowerLimited`. */
const POWER_LIMIT_TOLERANCE_KW = 1e-2

/**
 * Erkennt, ob `maxPowerKw` (statt SoC-Erschöpfung) der limitierende Faktor der Kapp-Suche
 * (§3.6.1) war: die je Periode gefundene `cap` entspricht (bis auf Numerik) dem
 * Perioden-Höchstbezug abzüglich `maxPowerKw` — genau der Wert, den die Batterie mit
 * unbegrenzter Energie, aber begrenzter Leistung erreichen würde. Prüft JEDE Periode einzeln,
 * da bei `monthly_*` einzelne Monate leistungslimitiert sein können und andere nicht.
 */
function isPowerLimited(
  loadProfile: LoadProfile,
  battery: BatteryCandidate,
  tariffParams: TariffParams,
  capForInterval: number[],
): boolean {
  const draws = drawSeries(loadProfile)
  const periodOfInterval = periodIndexByInterval(loadProfile, tariffParams.billingModel)
  const indicesByPeriod = intervalIndicesByPeriod(periodOfInterval)

  for (const indices of indicesByPeriod.values()) {
    const periodPeak = maxPositiveDraw(indices.map((i) => draws[i] ?? 0))
    if (periodPeak <= 0) continue // keine Spitze in dieser Periode → nichts zu kappen

    const cap = capForInterval[indices[0]!] ?? 0
    const powerLimitedCap = periodPeak - battery.maxPowerKw
    const isTight = Math.abs(cap - powerLimitedCap) <= POWER_LIMIT_TOLERANCE_KW
    if (powerLimitedCap > POWER_LIMIT_TOLERANCE_KW && isTight) return true
  }
  return false
}

/** §3.8-Hinweise: Betonsockel, separater Wechselrichter, unzureichende Leistung — als Code mit Nettowerten, den Satz bildet der Report. */
function buildNotices(battery: BatteryCandidate, powerLimited: boolean): BatteryNotice[] {
  const notices: BatteryNotice[] = []

  if (battery.requiresFoundation) {
    notices.push({ code: 'foundation_required', foundationCost: battery.foundationCost ?? 0 })
  }
  if (!battery.inverterIncluded && battery.extraInverterCost != null) {
    notices.push({ code: 'separate_inverter', extraInverterCost: battery.extraInverterCost })
  }
  if (powerLimited) {
    notices.push({ code: 'power_limited', maxPowerKw: battery.maxPowerKw })
  }

  return notices
}

function buildPerBatteryEntry(
  loadProfile: LoadProfile,
  battery: BatteryCandidate,
  tariffParams: TariffParams,
  horizonYears: number,
  financialParams: FinancialParams | undefined,
  topPeaks: Array<{ ts: string; kw: number }>,
  pvProfile: PvProfile | undefined,
  pricing: TariffPricingInputs | undefined,
  levies: LevySchedule | undefined,
  planning: DispatchPlanning | undefined,
  measuredLoad: LoadProfile | undefined,
  paths: StoragePathContext | undefined,
): PerBatteryOutcome {
  // PvProfile ändert Dispatch/Ersparnis NICHT (s. `simulateBattery`) — es reichert nur den Trace um die
  // echte Brutto-PV an. `computeBatterySavings` nutzt denselben `sim` (dessen Dispatch pv-unabhängig ist).
  //
  // `pricing` (Delta 4, B21-3b) dagegen SCHON: der kombinierte Intervallpreis entscheidet mit, in
  // welchen Stunden geladen wird (`isCheapWindow` im Dispatch) und womit eine verschobene kWh
  // bewertet wird. Es muss deshalb an BEIDE Stellen — die Simulation und die Buchhaltung darüber;
  // nur an eine gereicht rechnete die eine gegen einen anderen Preis als die andere.
  const runPath = (tariff: TariffParams, prices: TariffPricingInputs | undefined) => {
    const sim = simulateBattery(loadProfile, battery, tariff, pvProfile, prices, planning, measuredLoad)
    return { sim, savings: computeBatterySavings(loadProfile, battery, tariff, sim, prices, levies, measuredLoad) }
  }
  const base = runPath(tariffParams, pricing)
  // Zweiter Lauf am günstigeren Festpreis — nur mit rechenbarem dynamischem Tarif (`storage-path.ts`).
  const fixed = paths?.fixed ? runPath(paths.fixed.tariff, paths.fixed.pricing) : undefined
  const choice = paths
    ? chooseStoragePath(paths, base.savings, fixed?.savings, (savingPerYear) =>
        calculateRoi(battery, savingPerYear, horizonYears, financialParams),
      )
    : undefined
  const { sim, savings } = choice?.fields.storagePath === 'fixed' && fixed ? fixed : base
  const roi = calculateRoi(battery, savings.totalSavingPerYear, horizonYears, financialParams)
  const powerLimited = isPowerLimited(measuredLoad ?? loadProfile, battery, tariffParams, sim.capForInterval)

  const entry = {
    battery,
    newBilledKw: savings.newBilledKw,
    leistungspreisSavingPerYear: savings.leistungspreisSavingPerYear,
    ...eagDemandSavingField(savings.eagDemandSavingPerYear),
    ...(savings.networkTier ? { networkTier: savings.networkTier } : {}),
    energySavingPerYear: savings.energySavingPerYear,
    energySavingOverCoveredPeriod: savings.energySavingOverCoveredPeriod,
    energySavingBasis: savings.energySavingBasis,
    energySavingComponents: savings.energySavingComponents,
    annualizationFactor: savings.annualizationFactor,
    coveredDays: savings.coveredDays,
    totalSavingPerYear: savings.totalSavingPerYear,
    ...roi,
    ...choice?.fields,
    warnings: savings.warnings,
    notices: buildNotices(battery, powerLimited),
    // §6.2-Charts: aus demselben `sim`-Lauf extrahiert (keine Zweitsimulation). `topPeaks` ist
    // profil- (nicht batterie-)abhängig → in `recommendBattery` einmal gerechnet, hier injiziert.
    dispatchTrace: buildDispatchTrace(loadProfile, sim, topPeaks),
  }

  // Die Reihe reist ausserhalb des Contracts mit — s. `RecommendationResult.recommendedGridAfterKw`.
  return {
    entry,
    gridAfterKw: base.sim.dispatch.gridAfterKw,
    ...(choice?.fixedPath ? { fixedPath: { batteryId: battery.id, ...choice.fixedPath } } : {}),
  }
}

/** Deterministisch aus dem Eintrag — KEIN KI-Layer (das ist ein separat geplanter, späterer Baustein). */
function buildRationale(
  entry: AnalysisResult['perBattery'][number],
  horizonYears: number,
): RecommendationRationale {
  return {
    code: 'best_net_saving',
    totalSavingPerYear: entry.totalSavingPerYear,
    amortizationYears: entry.amortizationYears,
    netSavingOverHorizon: entry.netSavingOverHorizon,
    horizonYears,
  }
}

/**
 * Empfehlung & Ranking (§3.8) über den gesamten Katalog. Für JEDEN Kandidaten: `simulateBattery`
 * (§3.6) → `computeBatterySavings` (§3.7) → `calculateRoi` (§3.9), verkettet zu einem
 * vollständigen `perBattery`-Eintrag. KEINE Vorfilterung.
 *
 * [ANNAHME, fixiert] Sortierung: primär `netSavingOverHorizon` absteigend, Tie-Break
 * `amortizationYears` aufsteigend. `perBattery` ist das VOLLSTÄNDIG sortierte Array — kein
 * separates "alternatives"-Feld (der §3.10-Contract hat keins); eine spätere UI kann den Rest
 * des Arrays direkt als Alternativen anzeigen.
 *
 * Mit rechenbarem dynamischem Tarif zählt statt dessen `netVsBestOverHorizon` (Tie-Break
 * `amortizationVsBestYears`): je Gerät der günstigere Tarifpfad, gemessen am besten Weg ohne Speicher.
 *
 * Parameterreihenfolge bewusst `horizonYears` VOR `financialParams?`: ein optionaler Parameter
 * kann in TypeScript keinem nachfolgenden Pflichtparameter vorausgehen — dieselbe Reihenfolge
 * wie bei `calculateRoi` (§3.9).
 */
export function recommendBattery(
  loadProfile: LoadProfile,
  tariffParams: TariffParams,
  catalog: BatteryCandidate[],
  horizonYears: number,
  financialParams?: FinancialParams,
  pvProfile?: PvProfile,
  pricing?: TariffPricingInputs,
  levies?: LevySchedule,
  planning?: DispatchPlanning,
  /** Vorgegebene Reihung (Geräte-IDs, beste zuerst), z. B. aus dem Jahreslauf; fehlende IDs folgen nach der Regel unten. */
  ranking?: readonly string[],
  /** Modus `measured_peaks` (`peak-mode.ts`): die Spitzenseite jedes Geräts aus diesem Lastgang. */
  measuredLoad?: LoadProfile,
): RecommendationResult {
  // Top-Peaks (§3.4) sind profil-, nicht batterieabhängig — einmal für den ganzen Katalog rechnen und
  // je Kandidat in `buildDispatchTrace` injizieren (dieselbe Menge, die `AnalysisResult.peaks.top` zeigt).
  const topPeaks = topPeaksKw(measuredLoad ?? loadProfile)
  const paths = catalog.length > 0 ? storagePathContext(loadProfile, tariffParams, pricing) : undefined
  const outcomes = catalog.map((battery) =>
    buildPerBatteryEntry(loadProfile, battery, tariffParams, horizonYears, financialParams, topPeaks, pvProfile, pricing, levies, planning, measuredLoad, paths),
  )

  // Sortiert wird das Paar, nicht der Eintrag — s. `PerBatteryOutcome`.
  const netOf = (o: PerBatteryOutcome) => o.entry.netVsBestOverHorizon ?? o.entry.netSavingOverHorizon
  const yearsOf = (o: PerBatteryOutcome) => o.entry.amortizationVsBestYears ?? o.entry.amortizationYears
  const position = ranking ? new Map(ranking.map((id, i) => [id, i])) : undefined
  outcomes.sort((a, b) => {
    const pa = position?.get(a.entry.battery.id) ?? Infinity
    const pb = position?.get(b.entry.battery.id) ?? Infinity
    if (pa !== pb) return pa - pb
    return netOf(b) !== netOf(a) ? netOf(b) - netOf(a) : yearsOf(a) - yearsOf(b)
  })

  /*
   * ── K3b-2: EIN LEERER KATALOG IST EIN GÜLTIGER ZUSTAND, KEIN ABSTURZ ─────────────────────────
   * Bis hierher stand hier `outcomes[0]!` — ein leerer Katalog warf deshalb tief im Rechenkern
   * (`TypeError … reading 'entry'`), und der Nutzer sah einen Absturz statt der Erklärung. Seit
   * der Rechner gegen den ECHTEN Katalog rechnet (K3b), ist „für diese Kategorie ist kein Gerät
   * freigegeben" eine Antwort, die vorkommt — und alles ausser der Gerätewahl bleibt rechenbar.
   *
   * ⚠ Das ist ausdrücklich NICHT der Fall „kein Kandidat rechnet sich": der entsteht bei
   * VOLLEM Katalog, hat `perBattery`-Einträge und eine Empfehlung, von der der Report abrät. Die
   * Unterscheidung ist am Contract ablesbar (`perBattery.length`), und beide Zweige sind hier
   * unverändert nebeneinander.
   */
  const top = outcomes[0]
  const perBattery = outcomes.map((o) => o.entry)
  if (!top) return { perBattery, recommendation: null, recommendedGridAfterKw: undefined }

  const recommendation = {
    batteryId: top.entry.battery.id,
    rationale: buildRationale(top.entry, horizonYears),
  }

  return {
    perBattery,
    recommendation,
    recommendedGridAfterKw: top.gridAfterKw,
    ...(top.fixedPath ? { recommendedFixedPath: top.fixedPath } : {}),
  }
}

/**
 * K4: Tragen nur manche Kandidaten eine Installationspauschale, ist die Reihung verzerrt — die
 * Geräte ohne sähen um die Pauschale billiger aus. Benannt statt still gemischt; `undefined`, wenn
 * alle oder keiner eine tragen.
 */
export function installationCoverageOf(
  catalog: BatteryCandidate[],
): InstallationCoverageLimitation | undefined {
  const withoutInstallation = catalog.filter((b) => b.installationCost == null).map((b) => b.id)
  if (withoutInstallation.length === 0 || withoutInstallation.length === catalog.length) return undefined
  return { code: 'installation_partial', withoutInstallation }
}
