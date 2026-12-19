import type {
  BatteryCandidate,
  BillingModel,
  LoadProfile,
  MonthlyCapChrono,
  MonthlyPeakChrono,
  TariffParams,
} from 'shared'
import { describe, expect, it } from 'vitest'

import { utcMsToLocalFields } from '../parser/datetime'
import { computeSocFloor } from '../simulation/reserve'
import { searchCaps } from '../simulation/cap-search'
import { simulateBattery } from '../simulation/simulate'
import { buildDispatchTrace } from '../simulation/trace'
import { getTariffStrategy } from '../tariff/strategy'
import { analyzeCurrentPeaks } from './analyze'
import { chronologicalMonths } from './chronological-months'

const TZ = 'Europe/Vienna'

/** Stundenwerte von `fromUtc` bis vor `toUtc`, Bezug mit schiefen Nachkommastellen. */
function windowLoad(fromUtc: string, toUtc: string): LoadProfile {
  const readings: LoadProfile['readings'] = []
  for (let ms = Date.parse(fromUtc), i = 0; ms < Date.parse(toUtc); ms += 3_600_000, i++) {
    readings.push({ ts: new Date(ms).toISOString(), gridPowerKw: 30 + 29.7 * Math.sin(i * 1.37) * Math.sin(i / 991) })
  }
  return { readings, intervalMinutes: 60, timezoneMeta: TZ, source: 'import_only' }
}

const CALENDAR_YEAR = windowLoad('2025-12-31T23:00:00Z', '2026-12-31T23:00:00Z')
const DEC_TO_NOV = windowLoad('2025-11-30T23:00:00Z', '2026-11-30T23:00:00Z')
const PARTIAL = windowLoad('2026-03-27T23:00:00Z', '2026-08-31T22:00:00Z')
const TWO_JANUARIES = windowLoad('2025-01-04T23:00:00Z', '2026-01-04T23:00:00Z')
const TWO_DECEMBERS = windowLoad('2024-11-30T23:00:00Z', '2025-12-31T23:00:00Z')

const tariff = (billingModel: BillingModel, minBillableKw = 0): TariffParams => ({
  billingModel,
  leistungspreisEurPerKwYear: 82.92,
  minBillableKw,
  energyPriceCtPerKwh: 25,
  einspeiseverguetungCtPerKwh: 8,
})

/** Die Abrechnung vor der chronologischen Zählung: Maximum je Kalendermonat, ohne Jahr. */
function billedKwByCalendarMonth(load: LoadProfile, model: BillingModel, min: number): number {
  const peaks: Array<number | undefined> = new Array(12).fill(undefined)
  for (const r of load.readings) {
    const idx = utcMsToLocalFields(Date.parse(r.ts), TZ).month - 1
    peaks[idx] = Math.max(peaks[idx] ?? 0, r.gridPowerKw)
  }
  const covered = peaks.filter((p): p is number => p !== undefined)
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)
  if (model === 'annual_max') return Math.max(...covered, min)
  return model === 'monthly_max_sum'
    ? Math.max(sum(covered.map((p) => Math.max(p, min))), min)
    : Math.max(sum(covered) / covered.length, min)
}

describe('Fenster ohne doppelten Kalendermonat — bitgleich zur Zählung je Kalendermonat', () => {
  it.each([
    ['Kalenderjahr', CALENDAR_YEAR],
    ['01.12.–30.11.', DEC_TO_NOV],
    ['Teiljahr 28.03.–31.08.', PARTIAL],
  ])('%s', (_, load) => {
    expect(chronologicalMonths(load).months.every((m) => m.share === 1)).toBe(true)
    for (const model of ['monthly_max_sum', 'monthly_max_average', 'annual_max'] as const) {
      for (const min of [0, 58]) {
        const { current } = analyzeCurrentPeaks(load, tariff(model, min))
        expect(current.billedKw).toBe(billedKwByCalendarMonth(load, model, min))
        expect(current).not.toHaveProperty('monthlyPeaksChrono')
      }
    }
  })
})

describe('Fenster mit doppeltem Kalendermonat', () => {
  const chronoOf = (load: LoadProfile) =>
    analyzeCurrentPeaks(load, tariff('monthly_max_sum')).current.monthlyPeaksChrono!

  it('05.01.2025–04.01.2026: zwei Jänner mit 27/31 und 4/31 eines Zwölftels', () => {
    const chrono = chronoOf(TWO_JANUARIES)
    expect(chrono).toHaveLength(13)
    expect(chrono[0]).toMatchObject({ yearMonth: '2025-01', daysInWindow: 27 })
    expect(chrono[12]).toMatchObject({ yearMonth: '2026-01', daysInWindow: 4 })
    expect(chrono[0]!.weight).toBeCloseTo(27 / 31 / 12, 12)
    expect(chrono[12]!.weight).toBeCloseTo(4 / 31 / 12, 12)
    for (const m of chrono.slice(1, 12)) expect(m.weight).toBe(1 / 12)
    expect(chrono.reduce((sum, m) => sum + m.weight, 0)).toBeCloseTo(1, 12)
  })

  it('13 Monate mit zwei vollen Dezembern: je 1/24', () => {
    const chrono = chronoOf(TWO_DECEMBERS)
    expect(chrono.map((m) => m.yearMonth).filter((k) => k.endsWith('-12'))).toEqual(['2024-12', '2025-12'])
    expect(chrono[0]!.weight).toBe(1 / 24)
    expect(chrono[12]!.weight).toBe(1 / 24)
  })

  it('Leistungspreis = Σ Spitze × Gewicht × Jahressatz; Mindestleistung je Teilmonat', () => {
    const min = 58
    for (const load of [TWO_JANUARIES, TWO_DECEMBERS]) {
      const { current } = analyzeCurrentPeaks(load, tariff('monthly_max_sum', min))
      const expected = current.monthlyPeaksChrono!.reduce(
        (sum, m) => sum + Math.max(m.peakKw, min) * m.weight * 82.92,
        0,
      )
      expect(current.leistungspreisCostPerYear).toBeCloseTo(expected, 8)
    }
  })

  it('annual_max bleibt unberührt, `monthlyPeaksKw` trägt weiter das Maximum', () => {
    const { current } = analyzeCurrentPeaks(TWO_JANUARIES, tariff('annual_max'))
    expect(current.billedKw).toBe(billedKwByCalendarMonth(TWO_JANUARIES, 'annual_max', 0))
    expect(current.monthlyPeaksKw[0]).toBe(
      Math.max(current.monthlyPeaksChrono![0]!.peakKw, current.monthlyPeaksChrono![12]!.peakKw),
    )
  })

  it('Schwellensuche: jeder Jänner hat seine eigene Schwelle, der Ladezustand läuft chronologisch', () => {
    const physics = { usableCapacityKwh: 60, maxPowerKw: 30, roundTripEfficiency: 0.9 }
    const high: LoadProfile = {
      ...TWO_JANUARIES,
      // Im zweiten Jänner doppelter Bezug: seine Schwelle darf die des ersten nicht anheben.
      readings: TWO_JANUARIES.readings.map((r) =>
        r.ts >= '2025-12-31T23' ? { ...r, gridPowerKw: r.gridPowerKw * 2 } : r,
      ),
    }
    const { capForInterval, capKwByPeriod, periodEndSocKwh } = searchCaps(high, physics, 'monthly_max_sum')
    const last = capForInterval.length - 1
    expect(periodEndSocKwh).toHaveLength(13)
    expect(capForInterval[last]!).toBeGreaterThan(capForInterval[0]! + 1)
    expect(capKwByPeriod).toHaveLength(12)
    expect(capKwByPeriod[0]).toBe(capForInterval[last])
    // Der erste Jänner allein gerechnet ergibt dieselbe Schwelle.
    const alone = { ...high, readings: high.readings.filter((r) => r.ts < '2025-01-31T23') }
    expect(searchCaps(alone, physics, 'monthly_max_sum').capKwByPeriod[0]).toBe(capForInterval[0])
    // Haltbar: die Reserve zu Beginn liegt nicht über dem Start-Ladezustand.
    const floor = computeSocFloor(high.readings.map((r) => r.gridPowerKw), capForInterval, physics, 1)
    expect(floor[0]!).toBeLessThanOrEqual(30 + 1e-6)
  })
})

describe('Schwellen im Ergebnis (`monthlyCapsChrono`)', () => {
  const battery: BatteryCandidate = {
    id: 'b',
    name: 'b',
    manufacturer: 'b',
    class: 'commercial',
    usableCapacityKwh: 60,
    maxPowerKw: 30,
    roundTripEfficiency: 0.9,
    pricePerKwh: 300,
    inverterIncluded: true,
    requiresFoundation: false,
    controlType: 'dynamic',
  }
  const traceOf = (load: LoadProfile, params: TariffParams) =>
    buildDispatchTrace(load, simulateBattery(load, battery, params), [])

  it('je chronologischem Monat die eigene Schwelle, mit den Gewichten der Abrechnung', () => {
    const trace = traceOf(TWO_JANUARIES, tariff('monthly_max_sum'))
    const caps = trace.monthlyCapsChrono!
    const { current } = analyzeCurrentPeaks(TWO_JANUARIES, tariff('monthly_max_sum'))
    const key = ({ yearMonth, daysInWindow, weight }: MonthlyCapChrono | MonthlyPeakChrono) => ({
      yearMonth,
      daysInWindow,
      weight,
    })
    expect(caps.map(key)).toEqual(current.monthlyPeaksChrono!.map(key))
    expect(Math.max(caps[0]!.capKw, caps[12]!.capKw)).toBe(trace.capKwByPeriod[0])
    expect(caps[0]!.capKw).not.toBe(caps[12]!.capKw)
    expect(traceOf(CALENDAR_YEAR, tariff('monthly_max_average')).monthlyCapsChrono).toHaveLength(12)
  })

  it('kein Feld ohne Kappung und bei Jahresabrechnung', () => {
    const free = { ...tariff('monthly_max_sum'), leistungspreisEurPerKwYear: 0 }
    expect(traceOf(PARTIAL, free)).not.toHaveProperty('monthlyCapsChrono')
    expect(traceOf(PARTIAL, tariff('annual_max'))).not.toHaveProperty('monthlyCapsChrono')
  })
})

describe('monthly_max_average', () => {
  it('bleibt ein Zwölftel der Summe, auch mit doppeltem Kalendermonat', () => {
    const sum = getTariffStrategy('monthly_max_sum').billedKw(TWO_JANUARIES, tariff('monthly_max_sum'))
    const avg = getTariffStrategy('monthly_max_average').billedKw(TWO_JANUARIES, tariff('monthly_max_average'))
    expect(avg).toBeCloseTo(sum / 12, 12)
  })
})
