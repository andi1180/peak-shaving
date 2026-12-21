import { readFileSync } from 'node:fs'
import type { BatteryCandidate, LoadProfile, TariffParams, TariffPricingInputs } from 'shared'
import { describe, expect, it } from 'vitest'

import { applyEstimatedPv } from '../pv-generation'
import { feedInTariffCtPerKwh } from '../refusal'
import { energyCostEur } from './energy-cost'
import { drawSeries, intervalHours, startSoc, toPhysics } from './helpers'
import { peakConstraints } from './peak-constraints'
import { dispatchPlanningFor } from './planning'
import { simulateBattery } from './simulate'
import { runSurplusOptimizedDispatch } from './surplus-optimization'
import { intervalTariffRates } from './tou'

/** Ohne dynamischen Tarif gewinnt bei Gleichstand das Entladen, mit Börsenpreisen ändert sich nichts. */

const DAYS = 14 // die letzten beiden Tage plant der Randwert des Zeitraums, sie bleiben ohne PV
const SLOTS = 96
const START_MS = Date.UTC(2025, 5, 1, 22) // 02.06.2025 00:00 Wiener Zeit

/*
 * Synthetisch: 5 kW Grundlast, tagsüber 25, abends 20 kW; PV bis 70 kW an jedem dritten Tag. Die
 * Vorabend-Prognose (Mittel der übrigen Tage) erwartet keinen Überschuss — Halten und Entladen
 * kosten im Plan bei konstantem Preis deshalb gleich viel.
 */
const hourOf = (i: number) => (i % SLOTS) / 4
const isSunny = (day: number) => day % 3 === 2 && day < DAYS - 2
const measured: LoadProfile = {
  readings: Array.from({ length: DAYS * SLOTS }, (_, i) => ({
    ts: new Date(START_MS + i * 900_000).toISOString(),
    gridPowerKw: hourOf(i) >= 9 && hourOf(i) < 16 ? 25 : hourOf(i) >= 18 && hourOf(i) < 22 ? 20 : 5,
  })),
  intervalMinutes: 15,
  timezoneMeta: 'Europe/Vienna',
  source: 'import_only',
}
const pvKw = measured.readings.map((_, i) =>
  isSunny(Math.floor(i / SLOTS)) && hourOf(i) >= 9 && hourOf(i) < 16
    ? 70 * Math.sin(((hourOf(i) - 9) / 7) * Math.PI)
    : 0,
)
const net = applyEstimatedPv(measured, pvKw)

const dynamic = JSON.parse(
  readFileSync(new URL('../../test/golden/baeckerei/tariff-pricing.json', import.meta.url), 'utf8'),
) as TariffPricingInputs
const fixed: TariffPricingInputs = { ...dynamic, dynamicTariff: null }

const tariffWith = (leistungspreisEurPerKwYear: number): TariffParams => ({
  billingModel: 'monthly_max_sum',
  leistungspreisEurPerKwYear,
  minBillableKw: 0,
  energyPriceCtPerKwh: 25,
  einspeiseverguetungCtPerKwh: 8,
})

const battery: BatteryCandidate = {
  id: 'synthetisch-60-30',
  name: 'synthetisch-60-30',
  manufacturer: 'Synthetisch',
  class: 'commercial',
  usableCapacityKwh: 60,
  maxPowerKw: 30,
  roundTripEfficiency: 0.9,
  pricePerKwh: 350,
  inverterIncluded: true,
  requiresFoundation: false,
  controlType: 'dynamic',
}

const simulate = (tariff: TariffParams, pricing: TariffPricingInputs, measuredLoad?: LoadProfile) =>
  simulateBattery(net, battery, tariff, undefined, pricing, undefined, measuredLoad)

/** Derselbe Fahrplan ohne `tieBreak` — das Verhalten vor der Regel. */
function withoutTieBreak(
  tariff: TariffParams,
  pricing: TariffPricingInputs,
  measuredLoad?: LoadProfile,
) {
  const physics = toPhysics(battery)
  const draws = drawSeries(net)
  const plan = dispatchPlanningFor(net)
  return runSurplusOptimizedDispatch({
    loadProfile: net,
    draws,
    planKw: plan.basis === 'forecast' ? plan.forecast.forecastKw : draws,
    drawCtPerKwh: intervalTariffRates(net, tariff, pricing).rateCtPerKwh,
    feedInCtPerKwh: feedInTariffCtPerKwh(net, tariff),
    ...peakConstraints(net, battery, tariff, pricing, measuredLoad),
    physics,
    startSocKwh: startSoc(physics),
    deltaH: intervalHours(net),
    measuredDraws: measuredLoad && drawSeries(measuredLoad),
  })
}

const eveningDischargeKwh = (batteryPowerKw: number[], day: number) =>
  batteryPowerKw
    .slice(day * SLOTS + 18 * 4, day * SLOTS + 22 * 4)
    .reduce((sum, kw) => sum + Math.max(0, -kw) / 4, 0)

describe('Gleichstand im Fahrplan mit PV-Überschuss', () => {
  it('Fixpreis: der Speicher entlädt am Abend jedes PV-Tags, die Energiekosten sinken', () => {
    const tariff = tariffWith(0)
    const { rateCtPerKwh, dispatch } = simulate(tariff, fixed)
    expect(new Set(rateCtPerKwh).size).toBe(1)

    const before = withoutTieBreak(tariff, fixed)
    for (let day = 0; day < DAYS; day++) {
      if (!isSunny(day)) continue
      expect(eveningDischargeKwh(dispatch.batteryPowerKw, day)).toBeGreaterThan(40)
      expect(eveningDischargeKwh(before.batteryPowerKw, day)).toBeLessThan(1)
    }
    const cost = (grid: number[]) =>
      energyCostEur(grid, {
        drawCtPerKwh: rateCtPerKwh,
        feedInCtPerKwh: 8,
        deltaHours: intervalHours(net),
      }).totalEur
    expect(cost(dispatch.gridAfterKw)).toBeLessThan(cost(before.gridAfterKw) - 1)
  })

  it.each([
    ['ohne Kappung', 0, undefined],
    ['mit Kappung', 82.92, measured],
  ])('dynamischer Tarif, %s: bitgleich zum Fahrplan ohne tieBreak', (_, demand, load) => {
    const tariff = tariffWith(demand)
    expect(simulate(tariff, dynamic, load).dispatch).toEqual(withoutTieBreak(tariff, dynamic, load))
  })

  it.each([
    ['Fixpreis', fixed],
    ['dynamischer Tarif', dynamic],
  ])('%s mit Kappung: Schwelle und Reserve halten in jedem Intervall', (_, pricing) => {
    const { capForInterval, socFloorKwh, dispatch } = simulate(tariffWith(82.92), pricing, measured)
    expect(capForInterval.some(Number.isFinite)).toBe(true)
    expect(Math.max(...socFloorKwh)).toBeGreaterThan(0)
    expect(dispatch.gridAfterKw.filter((kw, i) => kw > capForInterval[i]! + 1e-6)).toEqual([])
    expect(dispatch.socKwh.filter((soc, i) => soc < (socFloorKwh[i + 1] ?? 0) - 1e-6)).toEqual([])
  })
})
