import { AWATTAR_HOURLY_AT_DYNAMIC, LEVIES_NONE, sumCovered } from 'shared'
import type { BatteryCandidate, LoadProfile, TariffParams, TariffPricingInputs } from 'shared'
import { describe, expect, it } from 'vitest'

import { computeAnalysis } from '../compute-analysis'

/*
 * Synthetischer Haushalt, 30 Tage ab 01.06.2026 (Wiener Zeit): 0,5 kW Grundlast, 2 kW von 17 bis
 * 22 Uhr. Börse nachts und mittags 6 ct, 17–22 Uhr 22 ct; der Ist-Tarif ist ohne Speicher billiger.
 */
const DAYS = 30
const START_MS = Date.parse('2026-05-31T22:00:00Z')
const isEvening = (hour: number) => hour >= 17 && hour < 22

const load: LoadProfile = {
  readings: Array.from({ length: DAYS * 96 }, (_, i) => ({
    ts: new Date(START_MS + i * 900_000).toISOString(),
    gridPowerKw: isEvening((i % 96) / 4) ? 2 : 0.5,
  })),
  intervalMinutes: 15,
  timezoneMeta: 'Europe/Vienna',
  source: 'import_only',
}

const pricing: TariffPricingInputs = {
  gridTariffRows: [
    {
      validFrom: '2025-01-01',
      validUntil: null,
      netzverlustCtPerKwh: 0.5,
      priceBasis: 'net',
      windows: [
        {
          label: 'normal',
          monthDayFrom: null,
          monthDayTo: null,
          timeFrom: '00:00:00',
          timeTo: '24:00:00',
          ctPerKwh: 6,
        },
      ],
    },
  ],
  spotPrices: {
    prices: Array.from({ length: DAYS * 24 }, (_, h) => ({
      tsStart: new Date(START_MS + h * 3_600_000).toISOString(),
      tsEnd: new Date(START_MS + (h + 1) * 3_600_000).toISOString(),
      ctPerKwh: isEvening(h % 24) ? 22 : 6,
      priceBasis: 'net' as const,
    })),
    complete: true,
    missingRanges: [],
  },
  levies: LEVIES_NONE,
  dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC,
}

const tariff: TariffParams = {
  leistungspreisEurPerKwYear: 0,
  billingModel: null,
  minBillableKw: 0,
  energyPriceCtPerKwh: 10,
  supplierBaseFeeEurPerMonth: 3,
}

const device = (usableCapacityKwh: number): BatteryCandidate => ({
  id: `synthetisch-${usableCapacityKwh}`,
  name: `synthetisch-${usableCapacityKwh}`,
  manufacturer: 'Synthetik',
  class: 'residential',
  usableCapacityKwh,
  maxPowerKw: 5,
  roundTripEfficiency: 0.9,
  pricePerKwh: 100,
  inverterIncluded: true,
  requiresFoundation: false,
  controlType: 'dynamic',
})

const analyse = (t: TariffParams, tariffPricing: TariffPricingInputs | undefined) =>
  computeAnalysis(
    {
      tariff: t,
      pv: null,
      tariffPricing,
      load: {
        fileName: 'synthetisch.csv',
        profile: load,
        dataQuality: {
          coveredDays: DAYS,
          coveredMonths: 1,
          gapsInterpolated: 0,
          largestGapSlots: 0,
          warnings: [],
        },
      },
    } as Parameters<typeof computeAnalysis>[0],
    10,
    [device(5), device(10)],
  )

const comparisonOf = (result: ReturnType<typeof analyse>) => {
  const status = result.tariffOptimization
  if (status?.computable !== true) throw new Error('Monatsvergleich erwartet')
  return status.monthlyComparison!
}

const NEW_FIELDS = [
  'storagePath',
  'fixedTariffSide',
  'bestWithoutStorage',
  'savingVsBestWithoutStoragePerYear',
  'amortizationVsBestYears',
  'netVsBestOverHorizon',
]

describe('Pfadwahl je Gerät', () => {
  it('Ist-Tarif ohne Speicher billiger, Börse mit Speicher besser: dynamic, abzüglich Tarifnachteil', () => {
    const result = analyse(tariff, pricing)
    const top = result.perBattery[0]!
    const factor = 365 / DAYS
    const months = comparisonOf(result)
    const own = sumCovered(months.currentTariffEur!) * factor
    const dynamic = sumCovered(months.spotWithoutControlEur) * factor
    expect(dynamic - own).toBeGreaterThan(50)

    expect(top.storagePath).toBe('dynamic')
    expect(top).not.toHaveProperty('fixedTariffSide')
    expect(top.bestWithoutStorage!.side).toBe('own')
    expect(top.bestWithoutStorage!.costPerYearEur).toBeCloseTo(own, 8)
    // Ersparnis am Börsentarif minus Nachteil des Börsentarifs ohne Speicher.
    expect(top.savingVsBestWithoutStoragePerYear).toBeCloseTo(
      top.totalSavingPerYear - (dynamic - own),
      8,
    )
    expect(top.netVsBestOverHorizon).toBeCloseTo(
      top.savingVsBestWithoutStoragePerYear! * 10 - top.netInvestment,
      8,
    )
    expect(top.amortizationVsBestYears).toBeCloseTo(
      top.netInvestment / top.savingVsBestWithoutStoragePerYear!,
      8,
    )
  })

  it('Festpreis gewählt: der Weg „aWATTar mit Ladesteuerung" bleibt der dynamic-Lauf des Geräts', () => {
    const cheap = {
      supplier: 'Synthetik Energie',
      energyPriceCtPerKwh: 2,
      baseFeeEurPerMonth: 1,
      priceBasis: 'net' as const,
    }
    // Referenz mit teurem Ist-Tarif: dort trägt jeder Eintrag die Werte des dynamic-Laufs.
    const dynamicOnly = analyse({ ...tariff, energyPriceCtPerKwh: 40 }, pricing)
    const result = analyse({ ...tariff, comparisonSupplier: cheap }, pricing)
    const top = result.perBattery[0]!
    expect(top).toMatchObject({ storagePath: 'fixed', fixedTariffSide: 'comparison' })
    expect(top.bestWithoutStorage!.side).toBe('comparison')

    const sameDevice = dynamicOnly.perBattery.find((e) => e.battery.id === top.battery.id)!
    const months = comparisonOf(result)
    expect(
      sumCovered(months.spotWithoutControlEur) - sumCovered(months.spotWithBatteryEur!),
    ).toBeCloseTo(sameDevice.energySavingOverCoveredPeriod, 8)
    expect(sameDevice.storagePath).toBe('dynamic')
    expect(sameDevice.energySavingOverCoveredPeriod).toBeGreaterThan(5)

    const path = result.recommendedFixedPath!
    expect(path.batteryId).toBe(result.recommendation!.batteryId)
    expect(path.costWithStoragePerYearEur).toBeCloseTo(
      path.costWithoutStoragePerYearEur - path.energySavingPerYear - path.peakShavingSavingPerYear,
      8,
    )
  })

  it('eigener Vertrag mit Preiserhöhung: Festpreis-Pfad und bester Weg rechnen zum neuen Preis, nicht zum heutigen', () => {
    const today = { ...tariff, energyPriceCtPerKwh: 1 }
    const next = {
      supplier: 'Synthetik Energie',
      energyPriceCtPerKwh: 2,
      baseFeeEurPerMonth: 3,
      priceBasis: 'net' as const,
    }
    const offer = analyse({ ...today, comparisonSupplier: next }, pricing)
    const contract = analyse(
      { ...today, comparisonSupplier: { ...next, relation: 'own_contract' } },
      pricing,
    )
    const months = comparisonOf(contract)
    const factor = 365 / DAYS
    const own = sumCovered(months.currentTariffEur!) * factor
    const future = sumCovered(months.comparisonTariffEur!) * factor
    expect(future - own).toBeGreaterThan(5)

    expect(comparisonOf(offer)).not.toHaveProperty('comparisonRelation')
    expect(offer.perBattery[0]!.bestWithoutStorage).toEqual({ side: 'own', costPerYearEur: own })
    expect(offer.recommendedFixedPath!.tariffSide).toBe('own')

    expect(months.comparisonRelation).toBe('own_contract')
    const best = contract.perBattery[0]!.bestWithoutStorage!
    expect(best.side).toBe('comparison')
    expect(best.costPerYearEur).toBeCloseTo(future, 8)
    expect(contract.recommendedFixedPath!.tariffSide).toBe('comparison')
    expect(contract.recommendedFixedPath!.costWithoutStoragePerYearEur).toBeCloseTo(future, 8)
  })

  it('ohne dynamischen Tarif: keine neuen Felder, Reihung nach Netto über den Horizont', () => {
    for (const prices of [undefined, { ...pricing, dynamicTariff: null }]) {
      const result = analyse(tariff, prices)
      expect(result).not.toHaveProperty('recommendedFixedPath')
      for (const entry of result.perBattery) {
        for (const field of NEW_FIELDS) expect(entry).not.toHaveProperty(field)
      }
      const nets = result.perBattery.map((e) => e.netSavingOverHorizon)
      expect(nets).toEqual([...nets].sort((a, b) => b - a))
    }
  })
})
