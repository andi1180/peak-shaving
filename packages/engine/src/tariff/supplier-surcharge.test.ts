import { buildLevySchedule, withSupplierSurcharge } from 'shared'
import type { AnalysisResult, LevySchedule, TariffParams, TariffPricingInputs } from 'shared'
import { describe, expect, it } from 'vitest'

import { computeAnalysis, type CalculatorPayload } from '../compute-analysis'
import {
  basisWithPvLoadProfile,
  flatTariff,
  GATE_CATALOG,
  GATE_HORIZON_YEARS,
  N_DAYS,
} from '../fixtures/profiles'
import { ownTariffContext } from '../savings/own-tariff-storage'
import { intervalTariffRates } from '../simulation/tou'

const SURCHARGE_CT = 2.48
const HOUR = 60 * 60 * 1000
const T0 = Date.parse('2026-02-02T00:00:00Z')

// Das synthetische Profil auf 2026 verschoben: erst dort sind die Abgaben für NÖ und Wien belegt.
const source = basisWithPvLoadProfile()
const shift = T0 - Date.parse(source.readings[0]!.ts)
const LOAD = {
  ...source,
  readings: source.readings.map((r) => ({
    ...r,
    ts: new Date(Date.parse(r.ts) + shift).toISOString(),
  })),
}
const DRAW_KWH = LOAD.readings.reduce((sum, r) => sum + Math.max(r.gridPowerKw, 0) * 0.25, 0)

const levies = (operator: 'netz_noe' | 'wiener_netze'): LevySchedule =>
  buildLevySchedule(operator, 7, '2026-01-01', '2026-03-31', 'ohne_leistungsmessung', {
    category: 'gewerbe',
    postalCode: operator === 'wiener_netze' ? '1010' : '3100',
  })

function pricing(schedule: LevySchedule): TariffPricingInputs {
  return {
    gridTariffRows: [
      {
        validFrom: '2026-01-01',
        validUntil: null,
        netzverlustCtPerKwh: 0.7,
        priceBasis: 'net',
        windows: [
          {
            label: 'normal',
            monthDayFrom: null,
            monthDayTo: null,
            timeFrom: '00:00:00',
            timeTo: '24:00:00',
            ctPerKwh: 6.98,
          },
        ],
      },
    ],
    spotPrices: {
      prices: Array.from({ length: (N_DAYS + 1) * 24 }, (_, h) => ({
        tsStart: new Date(T0 + h * HOUR).toISOString(),
        tsEnd: new Date(T0 + (h + 1) * HOUR).toISOString(),
        ctPerKwh: h % 24 < 6 ? 2 : 20,
        priceBasis: 'net' as const,
      })),
      complete: true,
      missingRanges: [],
    },
    levies: schedule,
  }
}

const TARIFF = flatTariff('annual_max', {
  comparisonSupplier: {
    supplier: 'Vergleich',
    energyPriceCtPerKwh: 12,
    baseFeeEurPerMonth: 5,
    priceBasis: 'net',
  },
})
const withSurcharge = (tariff: TariffParams): TariffParams =>
  ({ ...tariff, supplierSurchargeCtPerKwh: SURCHARGE_CT }) as TariffParams

function analyse(tariff: TariffParams, tariffPricing?: TariffPricingInputs): AnalysisResult {
  const dataQuality = {
    coveredDays: N_DAYS,
    coveredMonths: 1,
    gapsInterpolated: 0,
    largestGapSlots: 0,
    warnings: [],
  }
  const payload: CalculatorPayload = {
    ...(tariffPricing ? { tariffPricing } : {}),
    load: { fileName: 'last.csv', profile: LOAD, dataQuality },
    tariff,
    pv: null,
  }
  return computeAnalysis(payload, GATE_HORIZON_YEARS, GATE_CATALOG)
}

function comparisonOf(result: AnalysisResult) {
  const status = result.tariffOptimization
  if (status?.computable !== true || !status.monthlyComparison) throw new Error('kein Vergleich')
  return status.monthlyComparison
}
const sum = (series: readonly (number | null)[] | null | undefined): number =>
  (series ?? []).reduce<number>((total, value) => total + (value ?? 0), 0)

describe('Aufschlag Lieferant', () => {
  it('ohne Aufschlag (fehlend oder 0) bleibt das Ergebnis tief-gleich, mit und ohne Tarifvergleich', () => {
    const zero = { ...TARIFF, supplierSurchargeCtPerKwh: 0 } as TariffParams
    for (const prices of [pricing(levies('netz_noe')), undefined]) {
      const base = analyse(TARIFF, prices)
      expect(analyse(zero, prices)).toStrictEqual(base)
      expect(base.assumptions).not.toHaveProperty('supplierSurchargeCtPerKwh')
      // Gegenprobe: der Vergleich würde einen wirksamen Aufschlag sehen.
      expect(analyse(withSurcharge(TARIFF), prices)).not.toEqual(base)
    }
  })

  it('NÖ: „Ihr Tarif heute" steigt um 2,48 ct × Bezug, Börse, Vergleich und Leistungspreis bleiben', () => {
    const prices = pricing(levies('netz_noe'))
    const before = analyse(TARIFF, prices)
    const after = analyse(withSurcharge(TARIFF), prices)
    const a = comparisonOf(before)
    const b = comparisonOf(after)

    expect(sum(b.currentTariffEur) - sum(a.currentTariffEur)).toBeCloseTo(
      (SURCHARGE_CT * DRAW_KWH) / 100,
      6,
    )
    expect(sum(a.comparisonTariffEur)).toBeGreaterThan(0)
    expect(b.comparisonTariffEur).toEqual(a.comparisonTariffEur)
    expect(b.spotWithoutControlEur).toEqual(a.spotWithoutControlEur)
    expect(b.spotWithBatteryEur).toEqual(a.spotWithBatteryEur)

    const peak = (r: AnalysisResult) => r.perBattery.map((e) => e.leistungspreisSavingPerYear)
    expect(Math.max(...peak(before))).toBeGreaterThan(0)
    expect(peak(after)).toEqual(peak(before))
  })

  it('Wien: der Aufschlag trägt die Gebrauchsabgabe mit, auch im eigenen Tarif mit Speicher', () => {
    const schedule = levies('wiener_netze')
    const rate = schedule.periods[0]!.gebrauchsabgabeRate
    expect(rate).toBeGreaterThan(0)
    const prices = pricing(schedule)
    const expected = (SURCHARGE_CT * (1 + rate) * DRAW_KWH) / 100

    const current = (t: TariffParams) => sum(comparisonOf(analyse(t, prices)).currentTariffEur)
    expect(current(withSurcharge(TARIFF)) - current(TARIFF)).toBeCloseTo(expected, 6)

    const own = (t: TariffParams) => {
      const context = ownTariffContext(LOAD, t, prices)
      if (!context.ok) throw new Error(context.reason)
      return context.costWithoutStorageEur
    }
    expect(own(withSurcharge(TARIFF)) - own(TARIFF)).toBeCloseTo(expected, 6)
  })

  it('ohne Börsenvergleich liegt er auf Arbeits-, Nacht- und Fensterpreis', () => {
    const variants = [
      flatTariff('annual_max', { energyPriceNightCtPerKwh: 18 }),
      flatTariff('annual_max', {
        timeOfUseWindows: [
          { from: '22:00', to: '06:00', ctPerKwh: 10 },
          { from: '12:00', to: '14:00', ctPerKwh: 15 },
        ],
      }),
    ]
    for (const tariff of variants) {
      const base = intervalTariffRates(LOAD, tariff)
      const raised = intervalTariffRates(LOAD, withSurcharge(tariff))
      expect(new Set(base.rateCtPerKwh).size).toBeGreaterThan(1)
      expect(raised.rateCtPerKwh).toEqual(base.rateCtPerKwh.map((ct) => ct + SURCHARGE_CT))
      expect(raised.isCheapWindow).toEqual(base.isCheapWindow)
    }
  })

  it('ohne Konditionen des dynamischen Tarifs trägt ihn die eigene Preisreihe', () => {
    const prices = { ...pricing(levies('netz_noe')), dynamicTariff: null } as TariffPricingInputs
    const base = intervalTariffRates(LOAD, TARIFF, prices)
    expect(base.ownTariffPriceSeries).toBe(true)
    const raised = intervalTariffRates(LOAD, withSurcharge(TARIFF), prices)
    raised.rateCtPerKwh.forEach((ct, i) =>
      expect(ct).toBeCloseTo(withSupplierSurcharge({ supplierSurchargeCtPerKwh: SURCHARGE_CT }, base.rateCtPerKwh[i]!), 9),
    )
  })
})
