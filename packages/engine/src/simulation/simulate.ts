import type { BatteryCandidate, LoadProfile, PvProfile, TariffParams, TariffPricingInputs } from 'shared'

import { feedInTariffCtPerKwh, hasFeedIn } from '../refusal'
import { getTariffStrategy } from '../tariff/strategy'
import { dailyPriceOrder, type DailyPriceOrder } from './daily-price-order'
import { runCombinedDispatch, type DispatchResult } from './dispatch'
import { drawSeries, intervalHours, startSoc, toPhysics } from './helpers'
import { peakConstraints } from './peak-constraints'
import {
  dispatchPlanningFor,
  withoutPlanOnDaysMissingPattern,
  type DispatchPlanning,
} from './planning'
import { alignPvGrossToLoad } from './pv'
import { runSurplusOptimizedDispatch } from './surplus-optimization'
import { hasPriceSeries, intervalTariffRates, isDynamicPriceSeries } from './tou'

/**
 * Gesamt-Ergebnis der Batterie-Simulation für EINEN Kandidaten (§3.6/§3.6.1). Trägt die
 * physikalischen Größen, aus denen §3.7 (benannte Ersparnis-Felder) und §6.2 (Charts) schöpfen —
 * hier werden noch KEINE Ersparnis-/ROI-Felder gerechnet (eigene Prompts §3.7/§3.9).
 */
export type BatterySimulationResult = {
  /** Kapp-Schwelle je Contract-Slot (§3.10): Länge 1 (`annual_max`) / 12 (`monthly_*`). 0 = Monat nicht abgedeckt. */
  capKwByPeriod: number[]
  /** Die im Fahrplan geltende Kapp-Schwelle je Intervall. */
  capForInterval: number[]
  /** Neuer ABGERECHNETER kW-Wert — via TariffStrategy (§3.5) auf dem gekappten Profil, inkl. Mindestleistung. */
  newBilledKw: number
  /** Spitzen-Reserve-Trajektorie `socFloor(t)` (§3.6, kWh je Intervall). */
  socFloorKwh: number[]
  /** Der kombinierte Dispatch-Fahrplan (SoC/Netz-nach-Batterie/Batterieleistung je Intervall). */
  dispatch: DispatchResult
  /** Start-SoC am 1.1. (§3.6.1 [ANNAHME] = 50 % nutzbare Kapazität) — für Transparenz mitgeführt. */
  startSocKwh: number
  /**
   * Brutto-PV-Erzeugung je Intervall (kW, ≥ 0) — NUR gesetzt, wenn ein `PvProfile` übergeben wurde
   * (auf die Einspeisung hochgeklemmt, §3.1-Konsistenz, s. `alignPvGrossToLoad`). Speist den echten
   * PV-Strom (`pvGenerationKw`) + den abgeleiteten Verbrauch der §6.2-Charts (`buildDispatchTrace`).
   * Ohne PvProfile `undefined` → der Trace fällt auf die am Zähler sichtbare Einspeisung zurück.
   * Ändert NICHT den Dispatch/die Ersparnis (der speicherbare Überschuss = Einspeisung ist bereits im
   * signierten `gridPowerKw` enthalten, s. Kopf-Kommentar `simulateBattery`).
   */
  grossPvKw?: number[]
  /**
   * Der Arbeitspreis je Intervall (ct/kWh), MIT DEM DIESER FAHRPLAN ENTSTANDEN IST — nicht eine
   * daneben gerechnete zweite Preisreihe. Er liegt in `simulateBattery` ohnehin vor
   * (`intervalTariffRates`, Schritt 3) und wird seit dem 02.09.2026 mit herausgereicht, damit die
   * Trace-Auswertung („zu welchem Preis wurde geladen?") ihn nicht ein zweites Mal bilden muss —
   * zwei Wege zu derselben Preisreihe liefen beim nächsten Preisblatt-Ausbau auseinander, und die
   * ausgewiesene Ladepreis-Zahl gehörte dann zu einem anderen Preis als der Fahrplan.
   */
  rateCtPerKwh: number[]
  /**
   * War das eine ECHTE Preiskurve (Delta-4-Hebel angefordert UND rechenbar)?
   *
   * ⚠ Die Unterscheidung ist nötig, weil `rateCtPerKwh` IMMER gefüllt ist: im nicht berechenbaren
   * Fall bewusst durchgehend mit dem Standard-Arbeitspreis (s. `intervalTariffRates`). Eine
   * Preis-Auswertung darüber zeigte in jedem Monat denselben Wert und behauptete damit, die
   * Ladesteuerung bringe nichts — statt zu sagen, dass sie nicht bewertbar ist. Das statische
   * HT/NT-Fenster ist aus demselben Grund NICHT „computable": dort nimmt der Preis genau zwei
   * Werte an, und ein Mittel darüber misst Fensterlängen, keine Preisbewegung.
   */
  priceCurveComputable: boolean
  /**
   * Enthält der simulierte Lastgang mindestens ein Intervall mit Netto-Bezug < 0 (PV-Überschuss)?
   * Gate des Überschuss-Pfads: nur mit `true` (und echter Preiskurve, gesperrter Spitzenkappung
   * oder Modus `measured_peaks`) plant `runSurplusOptimizedDispatch`, alle anderen Läufe nehmen den
   * bisherigen Dispatch.
   */
  hasFeedIn: boolean
}

/**
 * Vollständige SoC-Simulation eines Batterie-Kandidaten (§3.6 + §3.6.1), rein & deterministisch.
 * Ablauf:
 *   1. Kapp-Suche je Periode, sequenziell mit echtem SoC-Übertrag (§3.6.1).
 *   2. Spitzen-Reserve `socFloor(t)` aus den gefundenen Caps (§3.6-Kasten).
 *   3. Kombinierter Dispatch (die 6 Schritte, §3.6), der die Reserve respektiert.
 *   4. Neuer abgerechneter kW-Wert = TariffStrategy (§3.5) auf dem gekappten Profil (`gridAfterKw`).
 *
 * PvProfile (OPTIONAL, §3.1): liefert die BRUTTO-PV-Erzeugung. WICHTIG — es ändert den DISPATCH und
 * damit die Ersparnis NICHT: der für die Batterie speicherbare Überschuss ist die am Zähler sichtbare
 * Einspeisung `max(0, −gridPowerKw)`, und die steckt bereits im signierten Netz-Lastgang (§3.1: der
 * Netz-Lastgang „enthält den PV-Effekt bereits"). Brutto-PV, die vor Ort direkt verbraucht wird, ist
 * schon in der Last aufgegangen und kann nicht ein zweites Mal gespeichert werden — sie erhöht den
 * Eigenverbrauchs-Anteil NICHT (sonst Energie aus dem Nichts / Bilanzbruch). Die Brutto-PV wird daher
 * nur AUSGERICHTET/konsistenzgeprüft (`alignPvGrossToLoad`, §3.1) und als `grossPvKw` mitgeführt — sie
 * speist den echten 4. Strom (abgeleiteter Verbrauch) der §6.2-Charts, nicht die Physik. Ohne PvProfile:
 * unveränderter Pfad, `grossPvKw` bleibt `undefined` (bit-identisch — Regressionstest).
 *
 * `controlType` (Martins bestätigte Semantik, OP#5) ist eine Frage der STEUERUNGS-Konfiguration,
 * nicht der Batteriezelle, und wählt hier — im Orchestrator — die Kappungs-Konfiguration:
 *   • `dynamic` → Spitzenkappung (reaktiv/prädiktiv): Kapp-Suche (§3.6.1) + Spitzen-Reserve (§3.6).
 *   • `static`  → NUR Eigenverbrauch/Lastverschiebung, KEINE Spitzenkappung → keine Kapp-Schwelle
 *     (`cap = ∞` je Slot) und damit reserve-frei (`socFloor ≡ 0`): die volle Kapazität steht dem
 *     Eigenverbrauch zur Verfügung (nicht durch eine Spitzen-Reserve gebunden).
 * Seit Delta 9b-1 gibt es weitere Gründe für dieselbe reserve-freie Konfiguration: einen
 * SYNTHETISCHEN Lastgang (`loadProfile.source === 'standard_profile'`, Delta 8) — dort ist die
 * Spitze kein Messwert, sondern eine Eigenschaft der Durchschnittskurve, sie zu kappen ergäbe eine
 * Ersparnis auf eine erfundene Zahl — und einen Tarif OHNE Leistungspreis
 * (`leistungspreisEurPerKwYear === 0`, Delta 3/5). Beim Letzteren war die Zuschreibung schon immer
 * folgenlos (× 0 = 0); hier im Orchestrator ist er es NICHT: sonst bände `socFloor` weiter
 * Kapazität, um eine Spitze zu schützen, deren Senkung nichts wert ist — zu Lasten des
 * Eigenverbrauchs. Alle Gründe stehen in `peakShavingBlockers` (peak-shaving.ts).
 *
 * Die Kern-Physik-Primitiven (`searchCaps`/`computeSocFloor`/`runCombinedDispatch`) bleiben
 * controlType-agnostisch — sie bekommen Caps/Reserve als Eingabe; NUR dieser Orchestrator entscheidet,
 * welche er ihnen für `static` vs. `dynamic` reicht. Die Ersparnis-Zuschreibung folgt in §3.7.
 */
export function simulateBattery(
  loadProfile: LoadProfile,
  battery: BatteryCandidate,
  tariffParams: TariffParams,
  pvProfile?: PvProfile,
  pricing?: TariffPricingInputs,
  /** Fehlt sie, wird sie hier gebildet — Aufrufer mit mehreren Geräten reichen sie einmal je Lauf. */
  planning?: DispatchPlanning,
  /** Modus `measured_peaks` (`peak-mode.ts`): Spitzenseite aus diesem Lastgang, Fahrplan auf `loadProfile`. */
  measuredLoad?: LoadProfile,
): BatterySimulationResult {
  const physics = toPhysics(battery)
  const deltaH = intervalHours(loadProfile)
  const draws = drawSeries(loadProfile)

  /*
   * 1.+2. Kapp-Suche (§3.6.1) und Spitzen-Reserve (§3.6-Kasten) — inklusive der Delta-3/Delta-8-
   * Sperre, die beide auf `cap = ∞` / `socFloor ≡ 0` setzt. Seit dem 21.09.2026 in
   * `peak-constraints.ts`, weil der vorausschauende Lauf (Weg a) DIESELBEN Schranken übernimmt.
   */
  const { capKwByPeriod, capForInterval, socFloorKwh, peakShavingDisabled } = peakConstraints(
    loadProfile,
    battery,
    tariffParams,
    pricing,
    measuredLoad,
  )

  // 3. Kombinierter Dispatch (§3.6). Günstige Tarif-Fenster (§3.7 Schritt 5a) steuern das
  //    tarifbewusste Laden; ohne Fenster ist `isCheapWindow` überall false → reiner Spitzenschutz.
  // `pricing` (Delta 4, B21-3b) ändert nur den INHALT von `isCheapWindow` — welche Stunden günstig
  //    sind, entscheidet dann der kombinierte Preis statt eines Wanduhr-Fensters.
  const rates = intervalTariffRates(loadProfile, tariffParams, pricing)
  const { isCheapWindow } = rates

  /*
   * ── TAGES-RANGFOLGE (§3.6 Schritt 5, Produktentscheidung 02.09.2026) ──────────────────────────
   * Die Preisschwelle sagt, WELCHE Stunden günstig sind; die Rangfolge sagt, WELCHE davon die
   * günstigsten sind, die heute noch kommen — und spiegelbildlich, für welche teuren Stunden
   * Energie liegen bleiben muss. Sie entsteht hier im Orchestrator, weil sie beide Seiten braucht,
   * die es sonst nirgends zusammen gibt: die Preisreihe (`tou.ts`) UND die Physik des Kandidaten.
   *
   * ⚠ NUR bei einer ECHTEN Preiskurve (`computable === true`, also mit angefordertem und
   * rechenbarem Delta-4-Hebel). Beim statischen Wanduhr-Fenster (HT/NT) gibt es innerhalb eines
   * Tages gar keine Rangfolge — alle Nachtstunden kosten exakt dasselbe, und eine Reihenfolge
   * unter Gleichen wäre erfunden. Der statische Zweig bleibt damit unverändert (§3.6 Schritt 5 in
   * seiner bisherigen Form), und der nicht berechenbare Fall fällt weiterhin auf gar nichts zurück
   * statt auf eine andere Grundlage (Delta 15 Regel C).
   */
  const orderFor = (planDraws: number[]) =>
    dailyPriceOrder({
      loadProfile,
      rateCtPerKwh: rates.rateCtPerKwh,
      preferChargeInterval: isCheapWindow,
      capForInterval,
      draws: planDraws,
      physics,
      deltaH,
    })
  // Bei Einspeisung und echter Preiskurve plant `runSurplusOptimizedDispatch` statt der Rangfolge,
  // die den Überschuss nicht kennt — ohne Spitzenkappung oder im Modus `measured_peaks`. Bestehende
  // PV mit Spitzenkappung bleibt vorerst auf dem bisherigen Pfad (eigener Folge-PR).
  const feedIn = hasFeedIn(loadProfile)
  const surplusOptimized =
    feedIn && (peakShavingDisabled || measuredLoad !== undefined) && hasPriceSeries(rates)
  // Geplant wird mit der Erwartung vom Vorabend (`planning.ts`), ausgeführt unten auf `draws`.
  let priceOrder: DailyPriceOrder | undefined
  if (!surplusOptimized && hasPriceSeries(rates)) {
    const plan = planning ?? dispatchPlanningFor(loadProfile)
    priceOrder =
      plan.basis === 'forecast'
        ? withoutPlanOnDaysMissingPattern(
            orderFor(plan.forecast.forecastKw),
            plan.forecast.hasPattern,
            physics.usableCapacityKwh,
          )
        : orderFor(draws)
  }

  const socStart = startSoc(physics)
  const surplusPlan = surplusOptimized ? (planning ?? dispatchPlanningFor(loadProfile)) : null
  const dispatch = surplusPlan
    ? runSurplusOptimizedDispatch({
        loadProfile,
        draws,
        planKw: surplusPlan.basis === 'forecast' ? surplusPlan.forecast.forecastKw : draws,
        drawCtPerKwh: rates.rateCtPerKwh,
        feedInCtPerKwh: feedInTariffCtPerKwh(loadProfile, tariffParams),
        capForInterval,
        socFloorKwh,
        physics,
        startSocKwh: socStart,
        deltaH,
        measuredDraws: measuredLoad && drawSeries(measuredLoad),
        tieBreak: isDynamicPriceSeries(rates) ? undefined : 'discharge',
      })
    : runCombinedDispatch(
        draws,
        capForInterval,
        socFloorKwh,
        physics,
        socStart,
        deltaH,
        isCheapWindow,
        priceOrder,
        measuredLoad && drawSeries(measuredLoad),
      )

  // 4. Neuer abgerechneter kW-Wert via die bereits gebaute TariffStrategy (§3.5) auf dem gekappten Profil.
  //    Modus `measured_peaks`: die Monatsschwelle selbst, also der an ihr gekappte gemessene Lastgang —
  //    der Netzbezug des Fahrplans läge um die PV tiefer, und die darf die Spitze nicht senken.
  const cappedProfile: LoadProfile = measuredLoad
    ? {
        ...measuredLoad,
        readings: measuredLoad.readings.map((r, i) => ({
          ts: r.ts,
          gridPowerKw: Math.min(r.gridPowerKw, capForInterval[i] ?? Infinity),
        })),
      }
    : {
        ...loadProfile,
        readings: loadProfile.readings.map((r, i) => ({
          ts: r.ts,
          gridPowerKw: dispatch.gridAfterKw[i] ?? r.gridPowerKw,
        })),
      }
  const newBilledKw = getTariffStrategy(tariffParams.billingModel).billedKw(cappedProfile, tariffParams)

  // Brutto-PV (optional): NUR ausgerichtet + konsistenzgeprüft, kein Physik-Eingriff (s. Kopf-Kommentar).
  const grossPvKw = pvProfile ? alignPvGrossToLoad(loadProfile, pvProfile).grossPvKw : undefined

  return {
    capKwByPeriod,
    capForInterval,
    newBilledKw,
    socFloorKwh,
    dispatch,
    startSocKwh: socStart,
    grossPvKw,
    rateCtPerKwh: rates.rateCtPerKwh,
    priceCurveComputable: hasPriceSeries(rates),
    hasFeedIn: feedIn,
  }
}
