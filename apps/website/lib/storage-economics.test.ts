import { calculateRoi } from 'engine'
import type { AnnualScenarioDevice, StoragePathFields } from 'shared'
import { describe, expect, it } from 'vitest'

import { analysisWithStorageEconomics, storageEconomicsOf } from '@/lib/storage-economics'
import { buildProposal } from '@/lib/pdf-report/advice'
import { buildAnnualScenarioChapter } from '@/lib/pdf-report/annual-scenario'
import { buildExecutiveSummary } from '@/lib/pdf-report/executive-summary'
import { executiveSummaryCopy } from '@/lib/pdf-report/executive-summary-copy'
import { headlineStorageOf } from '@/lib/pdf-report/headline-storage'
import { reportInputForDisplay } from '@/lib/pdf-report/price-display'
import type { PdfReportInput } from '@/lib/pdf-report/types'
import { muster, variant } from '@/test/executive-summary-cases'

/** Jahreslauf mit 9/14/18 ct eigenem Arbeitspreis (synthetisch, gemessen in `annual-scenario.test.ts`, extractors). */
const SPOT = { spot: 23698, controlled: 19913 }
const YEARS = [
  { ct: 9, today: 15829, energy: -99, path: 'fixed', best: 'own', saving: 1145, total: 1145 },
  { ct: 14, today: 20574, energy: 3785, path: 'dynamic', best: 'own', saving: 1905, total: 1905 },
  {
    ct: 18,
    today: 24370,
    energy: 3785,
    path: 'dynamic',
    best: 'dynamic',
    saving: 5029,
    total: 5701,
  },
] as const

function yearCase(c: (typeof YEARS)[number]): PdfReportInput {
  return variant(({ analysis }) => {
    const id = analysis.recommendation!.batteryId
    const scenario = analysis.annualScenario!
    const entry = analysis.perBattery.find((e) => e.battery.id === id)!
    const roi = calculateRoi(entry.battery, c.saving, analysis.assumptions.horizonYears, undefined)
    const fields: StoragePathFields = {
      storagePath: c.path,
      ...(c.path === 'fixed' ? { fixedTariffSide: 'own' as const } : {}),
      bestWithoutStorage: { side: c.best, costPerYearEur: c.best === 'own' ? c.today : SPOT.spot },
      savingVsBestWithoutStoragePerYear: c.saving,
      amortizationVsBestYears: roi.amortizationYears,
      netVsBestOverHorizon: roi.netSavingOverHorizon,
    }
    // Der gemessene Lauf wählt absichtlich anders: gelesen werden darf er im Jahresfall nicht.
    Object.assign(entry, {
      ...fields,
      storagePath: 'dynamic',
      fixedTariffSide: undefined,
      savingVsBestWithoutStoragePerYear: 99_999,
    })
    const device: AnnualScenarioDevice = {
      batteryId: id,
      energySavingPerYear: c.energy,
      peakShavingSavingEur: 1244,
      ...fields,
    }
    scenario.devices = [device]
    Object.assign(scenario.ways, {
      currentTariffEur: c.today,
      spotWithoutControlEur: SPOT.spot,
      controlledEur: SPOT.controlled,
      peakShavingSavingEur: 1244,
    })
  })
}

describe('storageEconomicsOf', () => {
  it.each(YEARS)(
    'Jahresfall $ct ct: Zahlen nur aus dem Jahreslauf, gegen den besten Weg ohne Speicher',
    (c) => {
      const input = reportInputForDisplay(yearCase(c))
      const { analysis } = input
      const entry = analysis.perBattery.find(
        (e) => e.battery.id === analysis.recommendation!.batteryId,
      )!
      const headline = headlineStorageOf(analysis, entry, input)
      expect(headline).toMatchObject({ basis: 'annual', savingPerYearEur: c.saving })
      expect(headline.path).toMatchObject({ kind: c.path, best: { side: c.best } })
      expect(headline.ladesteuerungEur + headline.spitzenEur + headline.tariffGapEur).toBeCloseTo(
        c.saving,
        6,
      )
      expect(entry.totalSavingPerYear).toBe(c.saving)

      // Vorderseite: heute − Kosten mit Speicher; Invariante gegen den besten Einzelweg ohne Speicher.
      const summary = buildExecutiveSummary(input)
      expect(summary.header.savingPerYearEur).toBe(c.total)
      const bestSingle = c.today - Math.min(c.today, SPOT.spot)
      expect(summary.header.savingPerYearEur).toBeGreaterThanOrEqual(bestSingle)
      expect(summary.storage!.savingPerYearEur).toBe(c.saving)
      expect(buildAnnualScenarioChapter(input)!.totalSavingEur).toBe(c.total)

      const saving = executiveSummaryCopy(summary).storageSaving!
      expect(saving.includes('gegenüber dem besten Tarif allein')).toBe(
        c.best === 'own',
      )
      expect(summary.ways.map((w) => w.id).at(-1)).toBe(
        c.path === 'fixed' ? 'fixed-storage' : 'spot-storage',
      )
    },
  )

  it('Vorschlag: nennt Gerät, Tarif und Ersparnis; rechnet es sich nicht, sagt er das', () => {
    const textOf = (input: PdfReportInput) =>
      buildProposal(reportInputForDisplay(input))!.points!
        .flatMap((p) => (typeof p.text === 'string' ? [p.text] : p.text.reportText))
        .filter((part) => typeof part === 'string')
        .join('')
    const fixed = textOf(yearCase(YEARS[0]))
    expect(fixed).toContain('im Festpreis (Ihr Tarif heute)')
    expect(fixed).toContain('gegenüber dem günstigsten Weg ohne Speicher (Ihr Tarif heute)')
    expect(fixed).toContain('das ist eine Obergrenze')

    const none = yearCase({ ...YEARS[0], saving: 10 } as never)
    none.analysis.perBattery = none.analysis.perBattery.filter(
      (e) => e.battery.id === none.analysis.recommendation!.batteryId,
    )
    expect(textOf(none)).toContain('Derzeit nicht wirtschaftlich')
  })

  it('ohne Pfadfelder: bisherige Zahlen, und das Ergebnis bleibt dasselbe Objekt', () => {
    const { analysis } = muster(false)
    const entry = analysis.perBattery[0]!
    expect(storageEconomicsOf(analysis, entry)).toMatchObject({
      savingPerYearEur: entry.totalSavingPerYear,
      amortizationYears: entry.amortizationYears,
      netSavingOverHorizonEur: entry.netSavingOverHorizon,
      path: null,
    })
    expect(analysisWithStorageEconomics(analysis)).toBe(analysis)
  })
})
