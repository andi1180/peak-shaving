import type { BatteryCandidate, LoadProfile, TariffParams, TariffPricingInputs } from 'shared'

import { feedInTariffCtPerKwh } from '../refusal'
import { drawSeries, intervalHours, startSoc, toPhysics } from './helpers'
import { peakConstraints } from './peak-constraints'
import { runSurplusOptimizedDispatch } from './surplus-optimization'
import { intervalTariffRates, isDynamicPriceSeries } from './tou'

/** Feiner als `SOC_STATES`: mit 100 Stufen lag das Optimum bei tiefer Kappung unter dem Wert (gemessen). */
const OPTIMUM_SOC_STATES = 400

/**
 * Netzbezug bei bestmöglicher Steuerung mit voller Kenntnis des ganzen Zeitraums: EIN Plan über alle
 * Intervalle auf den tatsächlichen Werten, unter denselben Schranken (Schwelle, Reserve, Nachladen)
 * wie der Fahrplan. Rückblick-Obergrenze im Modus `measured_peaks` (`compute-analysis.ts`); braucht
 * eine rechenbare Preisreihe.
 */
export function optimalControlGridKw(
  loadProfile: LoadProfile,
  battery: BatteryCandidate,
  tariffParams: TariffParams,
  pricing: TariffPricingInputs,
  measuredLoad: LoadProfile,
): number[] {
  const physics = toPhysics(battery)
  const draws = drawSeries(loadProfile)
  const { capForInterval, socFloorKwh } = peakConstraints(
    loadProfile,
    battery,
    tariffParams,
    pricing,
    measuredLoad,
  )
  const rates = intervalTariffRates(loadProfile, tariffParams, pricing)
  return runSurplusOptimizedDispatch({
    loadProfile,
    draws,
    planKw: draws,
    drawCtPerKwh: rates.rateCtPerKwh,
    feedInCtPerKwh: feedInTariffCtPerKwh(loadProfile, tariffParams),
    capForInterval,
    socFloorKwh,
    physics,
    startSocKwh: startSoc(physics),
    deltaH: intervalHours(loadProfile),
    measuredDraws: drawSeries(measuredLoad),
    fullHorizon: true,
    states: OPTIMUM_SOC_STATES,
    // Dieselbe Regel wie der Fahrplan (`simulate.ts`), sonst könnte die Obergrenze unter dem Wert liegen.
    tieBreak: isDynamicPriceSeries(rates) ? undefined : 'discharge',
  }).gridAfterKw
}
