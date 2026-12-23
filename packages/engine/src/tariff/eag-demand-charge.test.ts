import { buildLevySchedule, demandChargePerYear } from 'shared'
import type { LoadProfile, TariffPricingInputs } from 'shared'
import { describe, expect, it } from 'vitest'

import { eagDemandChargePerYear, eagDemandRatePartsOf } from './eag-demand-charge'

/**
 * Der Grundpreis-Teil des EAG-Förderbeitrags als Jahresgrösse — gemessen an den ECHTEN belegten
 * Sätzen aus `packages/shared/src/levies.ts` (EX104), nicht an erfundenen.
 *
 * Der Zuschnitt spiegelt den Bäckerei-Fixture: ein 2026er-Fenster an Wiener Netze, einmal auf
 * Netzebene 6 (Grundpreis ist dort ein LEISTUNGSpreis) und einmal auf NE 7 ohne Leistungsmessung
 * (fixer Jahresbetrag — der Urbanz-Zuschnitt).
 */

const BILLED_KW = 20.78
/** EX104, Tarifjahr 2026, Netzebene 6 — s. `levies.ts`. */
const NE6_RATE_EUR_PER_KW_YEAR = 5.252

function profile(fromUtc: string, toUtc: string): LoadProfile {
  return {
    readings: [
      { ts: fromUtc, gridPowerKw: 1 },
      { ts: toUtc, gridPowerKw: 1 },
    ],
    intervalMinutes: 15,
    timezoneMeta: 'Europe/Vienna',
    source: 'import_only',
  }
}

function pricing(netzebene: number, variant: string | null, from: string, to: string): TariffPricingInputs {
  return {
    gridTariffRows: null,
    spotPrices: null,
    levies: buildLevySchedule('wiener_netze', netzebene, from, to, variant, { category: 'gewerbe', postalCode: null }),
  }
}

/** Der Bäckerei-Zuschnitt: ein volles Kalenderjahr 2026 in Ortszeit. */
const YEAR_2026 = profile('2025-12-31T23:00:00Z', '2026-12-31T22:45:00Z')

describe('eagDemandChargePerYear', () => {
  it('Netzebene 6, 2026er-Fenster: Satz × abgerechneter Leistungswert', () => {
    expect(eagDemandChargePerYear(YEAR_2026, pricing(6, null, '2026-01-01', '2026-12-31'), BILLED_KW, 'annual_max')).toBeCloseTo(
      NE6_RATE_EUR_PER_KW_YEAR * BILLED_KW,
      9,
    )
  })

  it('NE 7 ohne Leistungsmessung bleibt aussen vor — dort ist der Grundpreis ein fixer Jahresbetrag', () => {
    /*
     * Der Urbanz-Fall. Ein Betrag entstünde hier zu Unrecht: dieser Satz steckt bereits
     * tagesanteilig in `MonthlyFixedCosts.eagFlatFeeEur`, und eine zweite Ausweisung wäre genau die
     * Doppelzählung, gegen die dieses Modul gebaut ist.
     */
    expect(
      eagDemandChargePerYear(
        YEAR_2026,
        pricing(7, 'ohne_leistungsmessung', '2026-01-01', '2026-12-31'),
        BILLED_KW,
        'annual_max',
      ),
    ).toBeUndefined()
  })

  it('Fenster 01.12.2025–30.11.2026 an NE 6: nach Tagen gewichteter Satz aus beiden Tarifjahren', () => {
    const span = profile('2025-11-30T23:00:00Z', '2026-11-30T22:45:00Z')
    const p = pricing(6, null, '2025-12-01', '2026-11-30')
    const rateOf = (year: string) =>
      p.levies!.periods.find((x) => x.validFrom.startsWith(year))!.eagFoerderbeitragGrundpreisAmount
    const [r2025, r2026] = [rateOf('2025'), rateOf('2026')]
    expect([r2025, r2026]).toEqual([7.358, NE6_RATE_EUR_PER_KW_YEAR])

    expect(eagDemandChargePerYear(span, p, BILLED_KW, 'annual_max')).toBeCloseTo(
      ((r2025 * 31 + r2026 * 334) / 365) * BILLED_KW,
      9,
    )
    // Der Wechsel der Gebrauchsabgabe am 01.03.2026 teilt 2026 im Plan, aber nicht in den Teilsätzen.
    expect(eagDemandRatePartsOf(span, p.levies)).toEqual([
      { year: 2025, eurPerKwYear: r2025, days: 31 },
      { year: 2026, eurPerKwYear: r2026, days: 334 },
    ])
  })

  it('ein Fenster ganz in 2026 rechnet mit dem unveränderten Satz und trägt keine Teilsätze', () => {
    const span = profile('2026-01-31T23:00:00Z', '2026-10-31T22:45:00Z')
    const p = pricing(6, null, '2026-02-01', '2026-10-31')
    expect(eagDemandChargePerYear(span, p, BILLED_KW, 'annual_max')).toBe(
      demandChargePerYear(BILLED_KW, NE6_RATE_EUR_PER_KW_YEAR, 'annual_max', 2),
    )
    expect(eagDemandRatePartsOf(span, p.levies)).toBeUndefined()
  })

  it('Fenster Februar 2026 bis Jänner 2027 an NE 6: 2027 zählt mit 0, 5,252 × 334 / 365', () => {
    const span = profile('2026-01-31T23:00:00Z', '2027-01-31T22:45:00Z')
    const p = pricing(6, null, '2026-02-01', '2027-01-31')
    expect(eagDemandRatePartsOf(span, p.levies)).toEqual([
      { year: 2026, eurPerKwYear: NE6_RATE_EUR_PER_KW_YEAR, days: 334 },
      { year: 2027, eurPerKwYear: 0, days: 31 },
    ])
    const charge = eagDemandChargePerYear(span, p, BILLED_KW, 'annual_max')!
    expect(charge / BILLED_KW).toBeCloseTo(4.806, 3)
  })

  it('wechselt im Fenster die EINHEIT des Satzes, entsteht keine Zahl', () => {
    const span = profile('2025-11-30T23:00:00Z', '2026-11-30T22:45:00Z')
    const p = pricing(6, null, '2025-12-01', '2026-11-30')
    const periods = p.levies!.periods.map((x) =>
      x.validFrom.startsWith('2025')
        ? { ...x, eagFoerderbeitragGrundpreisUnit: 'eur_per_year' as const }
        : x,
    )
    expect(
      eagDemandChargePerYear(span, { levies: { ...p.levies!, periods } }, BILLED_KW, 'annual_max'),
    ).toBeUndefined()
  })

  it('ohne abgerechneten Leistungswert und ohne belegte Sätze entsteht keine Zahl', () => {
    expect(eagDemandChargePerYear(YEAR_2026, pricing(6, null, '2026-01-01', '2026-12-31'), 0, 'annual_max')).toBeUndefined()
    // Salzburg Netz: Gebrauchsabgabe nicht erfasst → gar kein Abgabenzeitraum, also auch kein Grundpreis.
    expect(
      eagDemandChargePerYear(
        YEAR_2026,
        { gridTariffRows: null, spotPrices: null, levies: buildLevySchedule('salzburg_netz', 6, '2026-01-01', '2026-12-31', null, { category: 'gewerbe', postalCode: null }) },
        BILLED_KW,
        'annual_max',
      ),
    ).toBeUndefined()
  })
})
