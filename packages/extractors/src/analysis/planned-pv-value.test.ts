import type { LoadProfile, TariffParams, TariffPricingInputs } from 'shared'
import { describe, expect, it } from 'vitest'

import { buildPlannedPvValue } from './planned-pv-value'

/** Synthetisch: konstant 10 kW Verbrauch, täglich 11–15 Uhr (UTC = lokal) 16 kW Erzeugung. */
function loads(firstDay: string, days: number) {
  const startMs = Date.parse(`${firstDay}T00:00:00Z`)
  const load = (kwAt: (hour: number) => number): LoadProfile => ({
    readings: Array.from({ length: days * 96 }, (_, i) => ({
      ts: new Date(startMs + i * 900_000).toISOString(),
      gridPowerKw: kwAt((i % 96) / 4),
    })),
    intervalMinutes: 15,
    timezoneMeta: 'UTC',
    source: 'import_only',
  })
  const measuredLoad = load(() => 10)
  const netLoad: LoadProfile = {
    ...load((hour) => (hour >= 11 && hour < 15 ? 10 - 16 : 10)),
    pvSource: 'estimated',
  }
  return { measuredLoad, netLoad }
}

const tariff: TariffParams = {
  billingModel: 'monthly_max_sum',
  leistungspreisEurPerKwYear: 66,
  minBillableKw: 0,
  energyPriceCtPerKwh: 11.5,
  supplierSurchargeCtPerKwh: 2.48,
  supplierBaseFeeEurPerMonth: 12,
  einspeiseverguetungCtPerKwh: 5,
}

const SPOT_START_MS = Date.parse('2025-01-01T00:00:00Z')
/** In den Wert geht kein Börsenpreis ein, „Ihr Tarif heute" verlangt die Reihe aber lückenlos. */
const spotPrices: TariffPricingInputs['spotPrices'] = {
  prices: Array.from({ length: 450 * 24 }, (_, i) => ({
    tsStart: new Date(SPOT_START_MS + i * 3_600_000).toISOString(),
    tsEnd: new Date(SPOT_START_MS + (i + 1) * 3_600_000).toISOString(),
    ctPerKwh: 99,
    priceBasis: 'net',
  })),
  complete: true,
  missingRanges: [],
}

const pricing: TariffPricingInputs = {
  gridTariffRows: [
    {
      validFrom: '2025-01-01',
      validUntil: null,
      netzverlustCtPerKwh: 0.35,
      grundpreisAmount: 66,
      grundpreisUnit: 'eur_per_kw_year',
      messpreisAmount: 55,
      messpreisUnit: 'eur_per_month',
      priceBasis: 'net',
      windows: [
        {
          label: 'normal',
          monthDayFrom: null,
          monthDayTo: null,
          timeFrom: '00:00:00',
          timeTo: '24:00:00',
          ctPerKwh: 2.1,
        },
      ],
    },
  ],
  spotPrices,
  levies: {
    periods: [
      {
        validFrom: '2025-01-01',
        validUntil: null,
        elektrizitaetsabgabeCtPerKwh: 0.82,
        eagFoerderbeitragCtPerKwh: 0.209,
        eagFoerderbeitragGrundpreisAmount: 5.252,
        eagFoerderbeitragGrundpreisUnit: 'eur_per_kw_year',
        eagPauschaleEurPerYear: 553.36,
        gebrauchsabgabeRate: 0.06,
      },
    ],
  },
}

const build = (
  firstDay: string,
  days: number,
  overrides: Partial<Parameters<typeof buildPlannedPvValue>[0]> = {},
) => {
  const value = buildPlannedPvValue({
    ...loads(firstDay, days),
    tariff,
    pricing,
    investmentEur: null,
    ...overrides,
  })
  if (value === null) throw new Error('kein Wert gerechnet')
  return value
}

describe('buildPlannedPvValue', () => {
  it('Jänner von Hand: Energie, Aufschlag, Netz, Netzverlust, Abgaben und Einspeisung', () => {
    const value = build('2026-01-01', 31)
    const selfKwh = 31 * 4 * 10
    const feedInKwh = 31 * 4 * 6
    const eur = (kwh: number, ct: number) => (kwh * ct) / 100

    const energy = eur(selfKwh, 11.5)
    const surcharge = eur(selfKwh, 2.48)
    const grid = eur(selfKwh, 2.1)
    const gridLoss = eur(selfKwh, 0.35)
    const usageCharge = (energy + surcharge + grid + gridLoss) * 0.06
    const perKwhLevies = eur(selfKwh, 0.82) + eur(selfKwh, 0.209)
    const feedIn = eur(feedInKwh, 5)
    const expected = energy + surcharge + grid + gridLoss + usageCharge + perKwhLevies + feedIn
    expect(expected).toBeCloseTo(265.92, 2)

    expect(value.measured.valueEur).toBeCloseTo(expected, 8)
    expect(value.measured.valueEur).toBe(value.measured.withoutPvEur - value.measured.withPvEur)
    expect(value.measured.generationKwh).toBeCloseTo(selfKwh + feedInKwh, 8)
    expect(value.measured.selfConsumptionKwh).toBeCloseTo(selfKwh, 8)
    expect(value.measured.feedInRevenueEur).toBeCloseTo(feedIn, 8)
    expect(value.selfConsumptionShare).toBeCloseTo(10 / 16, 10)
    expect(value.months).toHaveLength(1)
    expect(value.months[0]!.valueEur).toBeCloseTo(expected, 8)
  })

  it('⚠ der Leistungspreis geht nicht in den Wert ein', () => {
    const high = { ...tariff, leistungspreisEurPerKwYear: 6_600 }
    const highRow = { ...pricing.gridTariffRows![0]!, grundpreisAmount: 6_600 }
    expect(
      build('2026-01-01', 31, {
        tariff: high,
        pricing: { ...pricing, gridTariffRows: [highRow] },
      }),
    ).toEqual(build('2026-01-01', 31))
  })

  it('Jahreswert und Amortisation erst ab 365 Tagen, Amortisation nur mit Investition', () => {
    const year = build('2025-03-01', 365, { investmentEur: 30_000 })
    expect(year.annual).toEqual(year.measured)
    expect(year.amortizationYears).toBeCloseTo(30_000 / year.measured.valueEur, 10)
    expect(build('2025-03-01', 365)).not.toHaveProperty('amortizationYears')
    expect(build('2025-03-01', 364, { investmentEur: 30_000 })).toMatchObject({
      annual: null,
      amortizationYears: null,
    })
  })

  it('Förderung senkt die Amortisation, ohne sie bitgleich; Steuerangaben nur mit Investition', () => {
    const tax = { taxRatePercent: 23, investitionsfreibetragPercent: null, depreciationYears: 20 }
    const year = build('2025-03-01', 365, { investmentEur: 30_000, subsidyEur: 5_000, tax })
    expect(year.amortizationYears).toBeCloseTo(25_000 / year.measured.valueEur, 10)
    expect(year).toMatchObject({ subsidyEur: 5_000, tax })
    expect(build('2025-03-01', 365, { investmentEur: 30_000, subsidyEur: null })).toEqual(
      build('2025-03-01', 365, { investmentEur: 30_000 }),
    )
    const noInvestment = build('2025-03-01', 365, { subsidyEur: 5_000, tax })
    expect(noInvestment).not.toHaveProperty('subsidyEur')
    expect(noInvestment).not.toHaveProperty('tax')
  })

  it('Monate zählen chronologisch, auch bei doppeltem Jänner, und ergeben den Gesamtwert', () => {
    const value = build('2025-01-05', 365)
    expect(value.months.map((m) => `${m.year}-${m.month}`)).toEqual([
      ...Array.from({ length: 12 }, (_, i) => `2025-${i + 1}`),
      '2026-1',
    ])
    expect(value.months.reduce((sum, m) => sum + m.valueEur, 0)).toBeCloseTo(
      value.measured.valueEur,
      6,
    )
  })

  describe('Jahreswert in Teilen', () => {
    // Ein Jahr ab 01.03.2025: täglich 40 kWh selbst verbraucht, 24 kWh eingespeist.
    const selfKwh = 365 * 40
    const feedInKwh = 365 * 24
    const eur = (kwh: number, ct: number) => (kwh * ct) / 100
    const shared = {
      gridPartPerYear: eur(selfKwh, 2.1 + 0.35) * 1.06,
      leviesPartPerYear: eur(selfKwh, 0.82 + 0.209),
      feedInPartPerYear: eur(feedInKwh, 5),
    }
    const sumOf = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0)
    const contract = (energyPriceCtPerKwh: number, relation?: 'own_contract') => ({
      ...tariff,
      comparisonSupplier: {
        supplier: 'Vertrag',
        energyPriceCtPerKwh,
        baseFeeEurPerMonth: 9,
        priceBasis: 'net' as const,
        ...(relation ? { relation } : {}),
      },
    })

    it('von Hand: Energie samt Aufschlag, Netz, Abgaben, Einspeisung; Summe = Jahreswert', () => {
      const value = build('2025-03-01', 365)
      const parts = value.annualValueComponents!
      expect(parts.energyPartPerYear).toBeCloseTo(eur(selfKwh, 11.5 + 2.48) * 1.06, 6)
      expect(parts.gridPartPerYear).toBeCloseTo(shared.gridPartPerYear, 6)
      expect(parts.leviesPartPerYear).toBeCloseTo(shared.leviesPartPerYear, 6)
      expect(parts.feedInPartPerYear).toBeCloseTo(shared.feedInPartPerYear, 6)
      expect(Math.abs(sumOf(parts) - value.annual!.valueEur)).toBeLessThan(1e-6)
      expect(value).not.toHaveProperty('annualAtContractPrice')
    })

    it.each([20, 9])('künftiger Vertragspreis %s ct: nur der Energie-Teil ändert sich', (price) => {
      const value = build('2025-03-01', 365, { tariff: contract(price, 'own_contract') })
      const atContract = value.annualAtContractPrice!
      expect(atContract.valueComponents.energyPartPerYear).toBeCloseTo(eur(selfKwh, price) * 1.06, 6)
      expect(atContract.valueComponents.gridPartPerYear).toBeCloseTo(shared.gridPartPerYear, 6)
      expect(atContract.valueComponents.leviesPartPerYear).toBeCloseTo(shared.leviesPartPerYear, 6)
      expect(atContract.valueComponents.feedInPartPerYear).toBeCloseTo(shared.feedInPartPerYear, 6)
      expect(Math.abs(sumOf(atContract.valueComponents) - atContract.valueEur)).toBeLessThan(1e-6)
      // Der Wert zum heutigen Preis bleibt unverändert.
      expect(value.annual).toEqual(build('2025-03-01', 365).annual)
    })

    it('ohne own_contract fehlt der Vertragswert, ohne dynamische Konditionen steht er da', () => {
      expect(build('2025-03-01', 365, { tariff: contract(20) })).not.toHaveProperty('annualAtContractPrice')
      const noDynamic = build('2025-03-01', 365, {
        tariff: contract(20, 'own_contract'),
        pricing: { ...pricing, dynamicTariff: null },
      })
      expect(noDynamic.annualAtContractPrice).toBeDefined()
    })

    it('Teiljahr: keine Teile und kein Vertragswert', () => {
      const value = build('2025-03-01', 364, { tariff: contract(20, 'own_contract') })
      expect(value).not.toHaveProperty('annualValueComponents')
      expect(value).not.toHaveProperty('annualAtContractPrice')
    })
  })

  it('entsteht nicht ohne bekannten Ist-Tarif oder ohne Preisdaten', () => {
    const options = { ...loads('2026-01-01', 2), pricing, investmentEur: null }
    const { energyPriceCtPerKwh: _, ...rest } = tariff as Extract<
      TariffParams,
      { energyPriceCtPerKwh: number }
    >
    const unknown = { ...rest, supplierTariff: 'unknown' } as TariffParams
    expect(buildPlannedPvValue({ ...options, tariff: unknown })).toBeNull()
    expect(buildPlannedPvValue({ ...options, tariff, pricing: undefined })).toBeNull()
  })
})
