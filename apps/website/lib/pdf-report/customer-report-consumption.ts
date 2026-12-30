import { localDateKey } from '@/lib/local-time'
import type { CustomerBrief } from './customer-brief'
import { pvMonthsOf, roundedTo } from './customer-report-plants'
import { totalGridImportKwh } from './load'
import { monthlyPeaksOf } from './monthly-peaks'
import { peakLoadProfileOf } from './peak-load'
import type { PdfReportInput } from './types'

/** „Ihr Stromverbrauch" auf Seite 2, wenn es weder Stromkosten noch Stromspitzen zu zeigen gibt. */

/** Gemessene Menge im Messzeitraum; `grid`: nur der Netzbezug, weil es schon eine PV-Anlage gibt. */
export type ReportMeasuredUse = { kwh: number; kind: 'consumption' | 'grid' | 'after-pv' }

/** Mit geplanter PV Netzbezug + Eigenverbrauch; fehlt der, der gemessene Lastgang, sonst der Rest nach Abzug. */
export function measuredUseOf(input: PdfReportInput): ReportMeasuredUse {
  const { analysis, loadProfile, measuredLoadProfile } = input
  const kwh = totalGridImportKwh(loadProfile)
  if (!analysis.costsIncludePlannedPv) {
    return { kwh, kind: input.hasPv === true ? 'grid' : 'consumption' }
  }
  const pv = analysis.plannedPvValue
  if (pv) return { kwh: kwh + pv.measured.selfConsumptionKwh, kind: 'consumption' }
  return measuredLoadProfile
    ? { kwh: totalGridImportKwh(measuredLoadProfile), kind: 'consumption' }
    : { kwh, kind: 'after-pv' }
}

export type ReportConsumption = {
  gridOnly: boolean
  measuredDays: number
  fullYear: boolean
  totalKwh: number
  perDayKwh: number
  highest: { kw: number; utcMs: number; timeZone: string }
  /** 1–12, in der Reihenfolge des Messzeitraums; zusammen `totalKwh`. */
  months: { month: number; kwh: number }[]
  /** Unter vollen Kalendermonaten, ab drei davon. */
  extremes: { most: number; least: number } | null
}

const DAYS_PER_YEAR = 365
const MIN_MONTHS = 2
const MIN_FULL_MONTHS = 3

/** Kalendermonate, für die jeder Tag gemessen ist — auch aus zwei Jahren zusammen. */
function fullMonthsOf({ readings, timezoneMeta }: PdfReportInput['loadProfile']): Set<number> {
  const days = new Set(readings.map((r) => localDateKey(Date.parse(r.ts), timezoneMeta)))
  const byMonth = new Map<number, { days: Set<string>; year: number }>()
  for (const key of days) {
    const [year, month, day] = key.split('-') as [string, string, string]
    const found = byMonth.get(Number(month)) ?? { days: new Set<string>(), year: Number(year) }
    found.days.add(day)
    byMonth.set(Number(month), found)
  }
  return new Set(
    [...byMonth].flatMap(([month, m]) =>
      m.days.size >= new Date(Date.UTC(m.year, month, 0)).getUTCDate() ? [month] : [],
    ),
  )
}

export function reportConsumptionOf(
  input: PdfReportInput,
  b: CustomerBrief,
): ReportConsumption | null {
  // Ein Standardprofil ist keine Messung.
  if (input.loadProfile.source === 'standard_profile') return null
  const { composition, waterfall, bars } = b.costs
  if (composition || waterfall || bars || b.peaks) return null
  const use = measuredUseOf(input)
  if (use.kind === 'after-pv' || !(use.kwh > 0) || b.measuredDays <= 0) return null
  const { analysis } = input
  const profile =
    analysis.costsIncludePlannedPv && !analysis.plannedPvValue
      ? input.measuredLoadProfile!
      : input.loadProfile
  const months = pvMonthsOf({ ...input, loadProfile: profile })
  if (months.length < MIN_MONTHS) return null
  const peakProfile = peakLoadProfileOf(input)
  const highest = monthlyPeaksOf(peakProfile)
    .map((m) => m.peak)
    .reduce((max, peak) => (peak.kw > max.kw ? peak : max))
  if (highest.ts === null) return null

  const totalKwh = Math.round(use.kwh)
  const shown = roundedTo(
    months.map((m) => m.ownKwh + m.gridKwh),
    totalKwh,
  )
  const full = fullMonthsOf(profile)
  const ranked = months
    .map((m, i) => ({ month: m.month, kwh: shown[i]! }))
    .filter((m) => full.has(m.month))
    .sort((x, y) => y.kwh - x.kwh)
  return {
    gridOnly: use.kind === 'grid',
    measuredDays: b.measuredDays,
    fullYear: b.measuredDays >= DAYS_PER_YEAR,
    totalKwh,
    perDayKwh: use.kwh / b.measuredDays,
    highest: {
      kw: highest.kw,
      utcMs: Date.parse(highest.ts),
      timeZone: peakProfile.timezoneMeta,
    },
    months: months.map((m, i) => ({ month: m.month, kwh: shown[i]! })),
    extremes:
      ranked.length >= MIN_FULL_MONTHS
        ? { most: ranked[0]!.month, least: ranked.at(-1)!.month }
        : null,
  }
}
