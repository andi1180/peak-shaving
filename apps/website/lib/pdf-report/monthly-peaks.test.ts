import { readFileSync } from 'node:fs'
import path from 'node:path'
import { analyzeCurrentPeaks, parseLoadProfile } from 'engine'
import {
  REPORT_OPTIONAL_SECTIONS,
  type AnalysisResult,
  type BillingModel,
  type LoadProfile,
  type TariffParams,
} from 'shared'
import { describe, expect, it } from 'vitest'

import { buildReportContext } from './context'
import { buildMonthlyPeaksChapter, hasMonthlyPeaksChapter } from './monthly-peaks'
import type { PdfReportInput } from './types'

const BAECKEREI = path.resolve(
  import.meta.dirname,
  '../../../../packages/engine/test/golden/baeckerei',
)
/** Fenster 05.01.2025–04.01.2026, `monthly_max_sum`, 50 €/kW·a, mit Kappung — zwei Jänner. */
const GOLDEN = JSON.parse(
  readFileSync(path.join(BAECKEREI, 'expected.json'), 'utf8'),
) as AnalysisResult
const parsed = parseLoadProfile({
  content: readFileSync(path.join(BAECKEREI, 'lastgang.csv'), 'utf8'),
  fileName: 'lastgang.csv',
})
if (!parsed.ok) throw new Error('Lastgang der Bäckerei nicht lesbar')

const inputOf = (
  analysis: AnalysisResult,
  loadProfile: LoadProfile,
  patch: Partial<PdfReportInput> = {},
): PdfReportInput =>
  ({
    analysis,
    loadProfile,
    optionalSections: REPORT_OPTIONAL_SECTIONS,
    ...patch,
  }) as unknown as PdfReportInput

const baeckerei = inputOf(GOLDEN, parsed.profile)

const plain = (value: unknown) => String(value).replace(/\u00a0/g, ' ')
const rowsOf = (input: PdfReportInput) =>
  buildMonthlyPeaksChapter(input)!.table.rows.map((row) => ({
    key: row.key,
    cells: row.cells.map(plain),
  }))
const eur = (cell: string) => Number(cell.replace(/[^\d,-]/g, '').replace(',', '.'))
const isMonth = (row: { key: string }) => /^\d{4}-\d{2}$/.test(row.key)

/** Lastgang mit 10 kW Grundlast und einzelnen Spitzen, samt Ist-Auswertung der Engine; ohne Speicher. */
function syntheticInput(
  fromUtc: string,
  toUtc: string,
  spikes: Record<string, number>,
  tariff: Partial<TariffParams> = {},
): PdfReportInput {
  const readings: LoadProfile['readings'] = []
  for (let ms = Date.parse(fromUtc); ms < Date.parse(toUtc); ms += 900_000) {
    const ts = new Date(ms).toISOString()
    readings.push({ ts, gridPowerKw: spikes[ts] ?? 10 })
  }
  const profile: LoadProfile = {
    readings,
    intervalMinutes: 15,
    timezoneMeta: 'Europe/Vienna',
    source: 'import_only',
  }
  const billingModel: BillingModel = (tariff.billingModel as BillingModel) ?? 'monthly_max_sum'
  const { current } = analyzeCurrentPeaks(profile, {
    billingModel,
    leistungspreisEurPerKwYear: 60,
    minBillableKw: 0,
    energyPriceCtPerKwh: 25,
    einspeiseverguetungCtPerKwh: 8,
    ...tariff,
  } as TariffParams)
  const months = new Set(current.monthlyPeaksKw.flatMap((kw, i) => (kw > 0 ? [i] : [])))
  const analysis = {
    current,
    assumptions: { billingModel },
    dataQuality: { coveredMonths: months.size },
    perBattery: [],
    recommendation: null,
  } as unknown as AnalysisResult
  return inputOf(analysis, profile)
}

describe('Baustein „Monatsspitzen" — Bedingungen', () => {
  it('steht nur bei ausdrücklicher Wahl — eine fehlende Liste schliesst ihn aus', () => {
    expect(hasMonthlyPeaksChapter(baeckerei)).toBe(true)
    expect(hasMonthlyPeaksChapter({ ...baeckerei, optionalSections: undefined })).toBe(false)
    expect(hasMonthlyPeaksChapter({ ...baeckerei, optionalSections: ['addon'] })).toBe(false)
  })

  it('nur bei monatlicher Abrechnung mit Leistungspreis', () => {
    const withAssumptions = (billingModel: BillingModel | null) =>
      inputOf({ ...GOLDEN, assumptions: { ...GOLDEN.assumptions, billingModel } }, parsed.profile)
    expect(hasMonthlyPeaksChapter(withAssumptions('monthly_max_average'))).toBe(true)
    expect(hasMonthlyPeaksChapter(withAssumptions('annual_max'))).toBe(false)
    expect(hasMonthlyPeaksChapter(withAssumptions(null))).toBe(false)
    const free = { ...GOLDEN, current: { ...GOLDEN.current, leistungspreisCostPerYear: 0 } }
    expect(hasMonthlyPeaksChapter(inputOf(free, parsed.profile))).toBe(false)
  })

  it('der Kontext des Dokuments liest dieselbe Antwort', () => {
    expect(buildReportContext(baeckerei).hasMonthlyPeaks).toBe(true)
    expect(buildReportContext({ ...baeckerei, optionalSections: undefined }).hasMonthlyPeaks).toBe(false)
  })
})

describe('Baustein „Monatsspitzen" — Bäckerei mit doppeltem Jänner', () => {
  const rows = rowsOf(baeckerei)
  const months = rows.filter(isMonth)

  it('zwei getrennte Jänner mit eigener Spitze, eigener Schwelle und Anteil nach Tagen', () => {
    expect(months).toHaveLength(13)
    expect(months[0]!.cells[0]).toBe('Jänner 2025 (5.–31.)')
    expect(months[1]!.cells[0]).toBe('Februar 2025')
    expect(months[12]!.cells[0]).toBe('Jänner 2026 (1.–4.)')

    const caps = GOLDEN.perBattery[0]!.dispatchTrace!.monthlyCapsChrono!
    const peaks = GOLDEN.current.monthlyPeaksChrono!
    expect(caps[0]!.capKw).not.toBe(caps[12]!.capKw)
    for (const i of [0, 12]) {
      expect(eur(months[i]!.cells[4]!)).toBeCloseTo(peaks[i]!.peakKw * 50 * peaks[i]!.weight, 2)
      expect(eur(months[i]!.cells[5]!)).toBeCloseTo(caps[i]!.capKw * 50 * caps[i]!.weight, 2)
    }
  })

  it('Prüfsumme: die Monate ergeben den Leistungspreis heute und mit Speicher', () => {
    const sum = rows.find((row) => row.key === 'sum')!
    const { billedKw, leistungspreisCostPerYear } = GOLDEN.current
    const storage = (leistungspreisCostPerYear * GOLDEN.perBattery[0]!.newBilledKw) / billedKw
    expect(sum.cells[0]).toBe('Leistungspreis pro Jahr')
    expect(eur(sum.cells[4]!)).toBeCloseTo(leistungspreisCostPerYear, 2)
    expect(eur(sum.cells[5]!)).toBeCloseTo(storage, 2)
    // Je Zelle auf den Cent gerundet: 13 Zeilen können zusammen höchstens 6,5 Cent abweichen.
    for (const [column, total] of [[4, leistungspreisCostPerYear], [5, storage]] as const) {
      const added = months.reduce((acc, row) => acc + eur(row.cells[column]!), 0)
      expect(Math.abs(added - total)).toBeLessThan(0.07)
    }
    expect(rows.some((row) => row.key === 'residual')).toBe(false)
  })

  it('ohne chronologische Schwellen (ältere Ergebnisse) entfallen die Speicher-Spalten', () => {
    const old = structuredClone(GOLDEN)
    for (const entry of old.perBattery) delete entry.dispatchTrace!.monthlyCapsChrono
    const chapter = buildMonthlyPeaksChapter(inputOf(old, parsed.profile))!
    expect(chapter.table.columns.map((column) => column.label)).toEqual([
      'Monat',
      'Höchste Viertelstunde',
      'Zeitpunkt',
      'Leistungspreis heute',
    ])
    for (const row of chapter.table.rows) expect(row.cells).toHaveLength(4)
  })
})

describe('Baustein „Monatsspitzen" — Zeitpunkt, Teiljahr, Mindestleistung', () => {
  it('Zeitpunkt ist der Beginn der Viertelstunde in Ortszeit, Sommer wie Winter', () => {
    const months = rowsOf(
      syntheticInput('2025-12-31T23:00:00Z', '2026-12-31T23:00:00Z', {
        '2026-02-10T05:30:00.000Z': 40, // Winterzeit: 06:30
        '2026-07-15T12:15:00.000Z': 50, // Sommerzeit: 14:15
        '2026-08-31T22:15:00.000Z': 60, // 01.09. 00:15 Ortszeit — zählt zum September
      }),
    )
    expect(months[1]!.cells.slice(1, 3)).toEqual(['40 kW', '10.02.2026, 06:30'])
    expect(months[6]!.cells.slice(1, 3)).toEqual(['50 kW', '15.07.2026, 14:15'])
    expect(months[7]!.cells[1]).toBe('10 kW')
    expect(months[8]!.cells.slice(1, 3)).toEqual(['60 kW', '01.09.2026, 00:15'])
  })

  it('Teiljahr: Summe der gemessenen Monate und Hochrechnung getrennt', () => {
    const input = syntheticInput('2026-03-27T23:00:00Z', '2026-05-31T22:00:00Z', {
      '2026-04-10T08:00:00.000Z': 40,
    })
    const rows = rowsOf(input)
    expect(rows[0]!.cells[0]).toBe('März 2026 (28.–31.)')
    const cells = (key: string) => rows.find((row) => row.key === key)!.cells
    // (10 + 40 + 10) kW × 60 € ÷ 12 = 300 €, auf zwölf Monate × 4.
    expect(cells('sum')[0]).toBe('Summe über 3 Monate')
    expect(eur(cells('sum')[3]!)).toBe(300)
    expect(eur(cells('annual')[3]!)).toBe(1200)
    expect(input.analysis.current.leistungspreisCostPerYear).toBeCloseTo(1200, 8)
  })

  it.each(['monthly_max_sum', 'monthly_max_average'] as const)(
    '%s: eine bindende Mindestleistung steht als eigene Zeile, die Summe geht auf',
    (billingModel) => {
      const rows = rowsOf(
        syntheticInput('2025-12-31T23:00:00Z', '2026-12-31T23:00:00Z', {}, {
          billingModel,
          minBillableKw: 25,
        }),
      )
      const eurOf = (key: string) => eur(rows.find((row) => row.key === key)!.cells[3]!)
      expect(eurOf('sum')).toBe(1500)
      expect(eurOf('residual')).toBe(900)
      expect(rows.filter(isMonth).reduce((acc, row) => acc + eur(row.cells[3]!), 0)).toBe(600)
    },
  )
})
