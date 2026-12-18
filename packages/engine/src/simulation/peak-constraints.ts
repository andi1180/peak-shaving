import type { BatteryCandidate, LoadProfile, TariffParams, TariffPricingInputs } from 'shared'

import { searchCaps } from './cap-search'
import { drawSeries, intervalHours, periodSlotCount, toPhysics } from './helpers'
import { isPeakShavingDisabled } from './peak-shaving'
import { computeSocFloor } from './reserve'

/**
 * Die beiden Spitzenschutz-Schranken eines Kandidaten (§3.6 Schritte 1+2): Kapp-Schwelle je
 * Abrechnungsperiode und Reserve-Trajektorie `socFloor(t)`.
 *
 * ── WARUM EIN EIGENES MODUL ────────────────────────────────────────────────────────────────────
 * Weg a: der vorausschauend geplante Fahrplan und seine Rückblick-Obergrenze (`planning.ts`)
 * rechnen unter DENSELBEN Schranken, nur mit anderer Verbrauchserwartung — die Differenz der
 * beiden Zahlen liegt damit allein an der Prognose.
 */
export type PeakConstraints = {
  /** Kapp-Schwelle je Contract-Slot (§3.10): Länge 1 (`annual_max`) / 12 (`monthly_*`), s. `searchCaps`. */
  capKwByPeriod: number[]
  /** Die geltende Schwelle je Intervall — aus der eigenen Periode, nicht aus dem Slot. */
  capForInterval: number[]
  /** Spitzen-Reserve je Intervall (kWh). */
  socFloorKwh: number[]
  /** War die Spitzenkappung gesperrt (`peakShavingBlockers`)? Dann `cap = ∞` und `socFloor ≡ 0`. */
  peakShavingDisabled: boolean
}

export function peakConstraints(
  loadProfile: LoadProfile,
  battery: BatteryCandidate,
  tariffParams: TariffParams,
  pricing?: Pick<TariffPricingInputs, 'gridTariffRows'>,
  /** Modus `measured_peaks`: Schwelle und Reserve aus diesem Lastgang statt aus dem Netto-Lastgang. */
  measuredLoad?: LoadProfile,
): PeakConstraints {
  const physics = toPhysics(battery)
  const peakLoad = measuredLoad ?? loadProfile
  const draws = drawSeries(peakLoad)
  const peakShavingDisabled = isPeakShavingDisabled(
    loadProfile,
    battery,
    tariffParams,
    pricing,
    measuredLoad,
  )

  // 1. Kapp-Suche (§3.6.1). Ohne Spitzenkappung → `cap = ∞` je Contract-Slot.
  const { capKwByPeriod, capForInterval } = peakShavingDisabled
    ? {
        capKwByPeriod: new Array<number>(periodSlotCount(tariffParams.billingModel)).fill(Infinity),
        capForInterval: new Array<number>(draws.length).fill(Infinity),
      }
    : searchCaps(peakLoad, physics, tariffParams.billingModel)

  // 2. Spitzen-Reserve (§3.6-Kasten). Bei `cap = ∞` ergäbe `computeSocFloor` ohnehin überall 0.
  const socFloorKwh = peakShavingDisabled
    ? new Array<number>(draws.length).fill(0)
    : computeSocFloor(draws, capForInterval, physics, intervalHours(loadProfile))

  return { capKwByPeriod, capForInterval, socFloorKwh, peakShavingDisabled }
}
