import { readFileSync } from 'node:fs'

import {
  buildLevySchedule,
  sumCovered,
  type AnalysisResult,
  type BatteryCandidate,
  type GridTariffRowInput,
  type LoadProfile,
  type TariffParams,
  type TariffPricingInputs,
} from 'shared'
import { afterEach, describe, expect, it } from 'vitest'

import { computeAnalysis, type ComputeAnalysisOptions } from '../compute-analysis'
import { parseLoadProfile } from '../parser'
import { applyEstimatedPv } from '../pv-generation'
import { runCombinedDispatch } from '../simulation/dispatch'
import { peakConstraints } from '../simulation/peak-constraints'
import { simulateBattery } from '../simulation/simulate'
import { annualizationFactor } from './annualization'
import { computeBatterySavings } from './attribute'
import {
  middayPeakLoad,
  PEAK_DEVICES,
  STATIC_DEVICE,
  syntheticPvKw,
} from './__fixtures__/midday-peak-load'

/**
 * Modus `estimatedPvPeakMode: 'measured_peaks'` (`simulation/peak-mode.ts`): die geschätzte PV darf
 * eine abgerechnete Spitze nie senken. Alle Lastgänge und PV-Reihen hier sind synthetisch.
 */

/** Lange Rechenstrecken am Stück lassen den vitest-Worker in CI mit „onTaskUpdate" ablaufen. */
const releaseEventLoop = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
afterEach(releaseEventLoop)

const tariff: TariffParams = {
  billingModel: 'monthly_max_sum',
  leistungspreisEurPerKwYear: 82.92,
  minBillableKw: 0,
  energyPriceCtPerKwh: 25,
  energyPriceNightCtPerKwh: 12,
  einspeiseverguetungCtPerKwh: 8,
}

// NE 6: der EAG-Förderbeitrag hängt dort an der abgerechneten Leistung.
const levies = buildLevySchedule('wiener_netze', 6, '2025-01-05', '2025-12-31', null, {
  category: 'gewerbe',
  postalCode: null,
})
const pricing: TariffPricingInputs = {
  ...(JSON.parse(
    readFileSync(new URL('../../test/golden/baeckerei/tariff-pricing.json', import.meta.url), 'utf8'),
  ) as TariffPricingInputs),
  levies,
}

const measured = middayPeakLoad(120)
const net = applyEstimatedPv(measured, syntheticPvKw(measured, 120))
const NO_DATA_ISSUES = { warnings: [] } as unknown as AnalysisResult['dataQuality']
const CATALOG: BatteryCandidate[] = [...PEAK_DEVICES, STATIC_DEVICE]
const MEASURED_PEAKS: ComputeAnalysisOptions = {
  estimatedPvPeakMode: 'measured_peaks',
  measuredLoad: measured,
}

function analyze(
  profile: LoadProfile,
  options?: ComputeAnalysisOptions,
  withPricing = true,
): AnalysisResult {
  return computeAnalysis(
    {
      tariff,
      ...(withPricing ? { tariffPricing: pricing } : {}),
      levies,
      pv: null,
      load: {
        fileName: 'synthetisch.csv',
        profile,
        dataQuality: NO_DATA_ISSUES,
      },
    },
    10,
    CATALOG,
    options,
  )
}

const entryOf = (result: AnalysisResult, id: string) =>
  result.perBattery.find((e) => e.battery.id === id)!

/** Verletzungen von Schwelle und Reserve, gemessen an den Schranken des gemessenen Lastgangs. */
function violations(
  load: LoadProfile,
  pvKw: number[],
  battery: BatteryCandidate,
  prices: TariffPricingInputs | undefined,
) {
  const netLoad = applyEstimatedPv(load, pvKw)
  const { capForInterval, socFloorKwh } = peakConstraints(netLoad, battery, tariff, prices, load)
  const { dispatch, priceCurveComputable } = simulateBattery(
    netLoad,
    battery,
    tariff,
    undefined,
    prices,
    undefined,
    load,
  )
  expect(priceCurveComputable).toBe(prices !== undefined)
  return {
    overCap: dispatch.gridAfterKw.filter((kw, i) => kw > capForInterval[i]! + 1e-6).length,
    belowReserve: dispatch.socKwh.filter((soc, i) => soc < (socFloorKwh[i + 1] ?? 0) - 1e-6).length,
  }
}

describe('Modus fehlt oder `blocked` — nichts ändert sich', () => {
  it.each([
    ['mit geschätzter PV', net],
    ['ohne PV', measured],
  ])('%s: tief gleich, ohne Kennzeichnung', (_, profile) => {
    const without = analyze(profile)
    expect(analyze(profile, { estimatedPvPeakMode: 'blocked' })).toEqual(without)
    expect(without.assumptions).not.toHaveProperty('estimatedPvPeakMode')
  })
})

describe('Modus `measured_peaks` mit geschätzter PV', () => {
  it.each([
    ['mit Preiskurve', true],
    ['ohne Preisdaten', false],
  ])('⚠ Kern-Invariante (%s): Spitzen-Ersparnis wie auf dem gemessenen Lastgang ohne PV', (_, withPricing) => {
    const withoutPv = analyze(measured, undefined, withPricing)
    const withPv = analyze(net, MEASURED_PEAKS, withPricing)

    expect(withPv.current).toEqual(withoutPv.current)
    expect(withPv.peaks).toEqual(withoutPv.peaks)
    expect(withPv.assumptions.estimatedPvPeakMode).toBe('measured_peaks')
    for (const { id } of CATALOG) {
      const a = entryOf(withoutPv, id)
      const b = entryOf(withPv, id)
      expect(b.newBilledKw).toBeCloseTo(a.newBilledKw, 6)
      expect(b.leistungspreisSavingPerYear).toBeCloseTo(a.leistungspreisSavingPerYear, 6)
      expect(b.eagDemandSavingPerYear ?? 0).toBeCloseTo(a.eagDemandSavingPerYear ?? 0, 6)
    }
    // Gegenprobe: hier wird wirklich gekappt, die Gleichheit ist nicht 0 = 0.
    for (const { id } of PEAK_DEVICES) {
      expect(entryOf(withPv, id).leistungspreisSavingPerYear).toBeGreaterThan(100)
      expect(entryOf(withPv, id).eagDemandSavingPerYear).toBeGreaterThan(10)
    }
  })

  it('die Energie-Ersparnis ist nie höher als im Modus `blocked` (die Reserve bindet Kapazität)', () => {
    const blocked = analyze(net)
    const active = analyze(net, MEASURED_PEAKS)
    for (const { id } of PEAK_DEVICES) {
      expect(entryOf(blocked, id).leistungspreisSavingPerYear).toBe(0)
      expect(entryOf(active, id).energySavingPerYear).toBeLessThanOrEqual(
        entryOf(blocked, id).energySavingPerYear,
      )
    }
  })

  it('verlangt den gemessenen Lastgang mit denselben Zeitstempeln', () => {
    expect(() => analyze(net, { estimatedPvPeakMode: 'measured_peaks' })).toThrow(/gemessenen Lastgang/)
    expect(() => analyze(net, { ...MEASURED_PEAKS, measuredLoad: middayPeakLoad(60) })).toThrow(
      /Zeitstempel/,
    )
  })
})

/** 90 Tage: tagsüber knapper PV-Überschuss (0,5 kW), direkt danach eine Abendspitze ohne PV. */
function eveningPeakCase() {
  const hourOf = (i: number) => (i % 96) / 4
  const base = middayPeakLoad(90)
  const load: LoadProfile = {
    ...base,
    readings: base.readings.map((r, i) => ({
      ts: r.ts,
      gridPowerKw: hourOf(i) >= 17 && hourOf(i) < 18 ? 100 : 10,
    })),
  }
  return { load, pvKw: load.readings.map((_, i) => (hourOf(i) >= 7 && hourOf(i) < 17 ? 10.5 : 0)) }
}

describe('Schwelle und Reserve halten im vollen Fahrplan auf dem Netto-Lastgang', () => {
  const year = middayPeakLoad()
  const midday = { load: year, pvKw: syntheticPvKw(year, 120) }

  it.each([
    ['Mittagsspitzen, Preissteuerung', midday, pricing],
    ['Mittagsspitzen, Nachttarif', midday, undefined],
    ['Abendspitze nach knappem Überschuss, Preissteuerung', eveningPeakCase(), pricing],
    ['Abendspitze nach knappem Überschuss, Nachttarif', eveningPeakCase(), undefined],
  ])('%s', (_, { load, pvKw }, prices) => {
    for (const battery of PEAK_DEVICES) {
      expect(violations(load, pvKw, battery, prices)).toEqual({ overCap: 0, belowReserve: 0 })
    }
  })

  it('Wert der Ladesteuerung ≤ Obergrenze, und der PV-Plan schlägt die Tages-Rangfolge', () => {
    const measuredLoad = midday.load
    const netLoad = applyEstimatedPv(measuredLoad, midday.pvKw)
    for (const battery of PEAK_DEVICES) {
      const status = computeAnalysis(
        {
          tariff,
          tariffPricing: pricing,
          levies,
          pv: null,
          load: { fileName: 'synthetisch.csv', profile: netLoad, dataQuality: NO_DATA_ISSUES },
        },
        10,
        [battery],
        { estimatedPvPeakMode: 'measured_peaks', measuredLoad },
      ).tariffOptimization
      const months = status?.computable === true ? status.monthlyComparison : undefined
      const value = sumCovered(months!.spotWithoutControlEur) - sumCovered(months!.spotWithBatteryEur!)
      const bound =
        sumCovered(months!.spotWithoutControlEur) - sumCovered(months!.spotWithBatteryHindsightEur!)
      expect(bound).toBeGreaterThan(value)
      // Vor der PV-Planung (Tages-Rangfolge): 1.132 / 1.970 / 2.969 €.
      expect(value).toBeGreaterThan({ 30: 1400, 60: 2400, 120: 3700 }[battery.usableCapacityKwh]!)
    }
  })

  it('das Reserve-Nachladen im Überschuss hielte die Schwelle auch ohne jede PV', () => {
    // Reserve 20 kWh am Intervallende, 5 kW Überschuss, gemessen 30 kW Bezug, Schwelle 50 kW.
    const physics = { usableCapacityKwh: 100, maxPowerKw: 60, roundTripEfficiency: 1 }
    const run = (measuredDraws?: number[]) =>
      runCombinedDispatch([-5, 0], [50, 50], [0, 20], physics, 0, 0.25, undefined, undefined, measuredDraws)
    expect(run([30, 30]).batteryPowerKw[0]).toBe(20) // 50 − 30, nicht die möglichen 55
    expect(run().batteryPowerKw[0]).toBe(5) // ohne den Modus wie bisher nur der Überschuss
  })
})

describe('⚠ Kern-Invariante über den ganzen Katalog (Bäckerei-Lastgang, synthetische PV 100 kWp)', () => {
  const golden = (name: string) => new URL(`../../test/golden/baeckerei/${name}`, import.meta.url)
  const parsed = parseLoadProfile({
    content: readFileSync(golden('lastgang.csv'), 'utf8'),
    format: 'csv',
  })
  if (!parsed.ok) throw new Error('Lastgang der Bäckerei ist nicht lesbar')
  const load = parsed.profile
  const catalog = JSON.parse(
    readFileSync(golden('battery-catalog.json'), 'utf8'),
  ) as BatteryCandidate[]
  const ST510 = 'b693d47e-d53b-470f-8e3e-174cc1b8947b'

  const netLoad = applyEstimatedPv(load, syntheticPvKw(load, 100))

  function savingsPair(battery: BatteryCandidate) {
    const of = (profile: LoadProfile, measuredLoad?: LoadProfile) => {
      const sim = simulateBattery(
        profile,
        battery,
        tariff,
        undefined,
        pricing,
        undefined,
        measuredLoad,
      )
      const s = computeBatterySavings(profile, battery, tariff, sim, pricing, levies, measuredLoad)
      return [s.leistungspreisSavingPerYear, s.eagDemandSavingPerYear] as const
    }
    return { withoutPv: of(load), withPv: of(netLoad, load) }
  }

  // Nicht bitgleich: ohne PV liest der Lauf die Spitze aus dem Dispatch (Rundung ~1e-12 kW), der
  // Modus nimmt die Schwelle selbst. Verglichen wird auf ein Millionstel Cent.
  it('30 von 31 Geräten: dieselbe Leistungspreis- und EAG-Ersparnis wie ohne PV', async () => {
    const others = catalog.filter((b) => b.id !== ST510)
    expect(others).toHaveLength(30)
    for (const battery of others) {
      const { withoutPv, withPv } = savingsPair(battery)
      expect(withPv[0]).toBeCloseTo(withoutPv[0], 8)
      expect(withPv[1]).toBeCloseTo(withoutPv[1], 8)
      await releaseEventLoop()
    }
  }, 60_000)

  // Das Messfenster trägt den Januar zweimal (ab 05.01.2025, bis 04.01.2026). Als EIN Monat gesucht,
  // ging der Februar von einem zu hohen Ladezustand aus, und seine Schwelle war nicht haltbar.
  it('Sungrow ST510 (Nr. 31): ebenso, bei zwei getrennten Jännern', () => {
    const { withoutPv, withPv } = savingsPair(catalog.find((b) => b.id === ST510)!)
    expect(withPv[0]).toBeCloseTo(withoutPv[0], 8)
    expect(withPv[1]).toBeCloseTo(withoutPv[1], 8)
  })
})

describe('Netzentgelt mit Benutzungsdauer-Stufen', () => {
  it('die Stufe folgt aus Netto-Energie ÷ gemessener Spitze', () => {
    const load = middayPeakLoad(120)
    const pvKw = syntheticPvKw(load, 120)
    const profile = applyEstimatedPv(load, pvKw)
    const tierRow: GridTariffRowInput = {
      validFrom: '2025-01-01',
      validUntil: null,
      netzverlustCtPerKwh: 0,
      grundpreisAmount: 22.75,
      grundpreisUnit: 'eur_per_kw_year',
      priceBasis: 'net',
      tierThresholdHours: 1600, // 22,75 + 0,0371 × 1600 = 82,11
      tier2LeistungspreisEurPerKwYear: 82.11,
      tier2ArbeitspreisCtPerKwh: 4.09,
      windows: [
        {
          label: 'normal',
          monthDayFrom: null,
          monthDayTo: null,
          timeFrom: '00:00:00',
          timeTo: '24:00:00',
          ctPerKwh: 7.8,
        },
      ],
    }
    const tierPricing = { gridTariffRows: [tierRow], spotPrices: null, levies: { periods: [] } }
    const run = (p: LoadProfile, options?: ComputeAnalysisOptions) =>
      computeAnalysis(
        {
          tariff: { ...tariff, billingModel: 'annual_max' },
          tariffPricing: tierPricing,
          pv: null,
          load: { fileName: 'synthetisch.csv', profile: p, dataQuality: NO_DATA_ISSUES },
        },
        10,
        PEAK_DEVICES,
        options,
      ).current.networkTier!

    const annualKwh = (p: LoadProfile) =>
      p.readings.reduce((sum, r) => sum + Math.max(0, r.gridPowerKw) * 0.25, 0) *
      annualizationFactor(p)
    const measuredPeakKw = Math.max(...load.readings.map((r) => r.gridPowerKw))

    const withPv = run(profile, { estimatedPvPeakMode: 'measured_peaks', measuredLoad: load })
    expect(withPv.usageHours).toBeCloseTo(annualKwh(profile) / measuredPeakKw, 6)
    expect(withPv.usageHours!).toBeLessThan(run(load).usageHours!)
    // Die gesunkene Benutzungsdauer wechselt hier die Stufe.
    expect(run(load).tier).toBe(2)
    expect(withPv.tier).toBe(1)
  })
})

describe('bestehende PV (gemessene Einspeisung, nicht geschätzt)', () => {
  it('rechnet in jedem Modus gleich', () => {
    const { pvSource: _, ...existingPv } = net
    const reference = analyze(existingPv)
    expect(analyze(existingPv, MEASURED_PEAKS)).toEqual(reference)
    expect(entryOf(reference, PEAK_DEVICES[0]!.id).leistungspreisSavingPerYear).toBeGreaterThan(0)
  })
})
