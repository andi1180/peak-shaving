import { readFileSync } from 'node:fs'
import path from 'node:path'
import { resolveOutlookAssumptions, type AnalysisResult } from 'shared'
import { describe, expect, it } from 'vitest'

import { buildReportInputFromRenderRequest, readRenderRequest } from './build-report-input'
import { buildOutlookChapter, hasOutlookChapter, signedPercent } from './outlook'
import { reportInputForDisplay } from './price-display'

const GOLDEN = path.resolve(import.meta.dirname, '../../../../packages/extractors/test/golden')
// Synthetischer Golden-Fall (Wizard-Pfad).
const MEASURED = (
  JSON.parse(
    readFileSync(
      path.join(GOLDEN, 'gewerbe-geplante-pv-kappung/expected-measured-peaks.json'),
      'utf8',
    ),
  ) as { result: AnalysisResult }
).result

function inputOf(result: AnalysisResult, meta: Record<string, unknown> = {}) {
  const readout = readRenderRequest({
    data: {
      analysis_result: result,
      load_profile: {
        intervalMinutes: 15,
        source: 'import_only',
        timezoneMeta: 'Europe/Vienna',
        readings: [{ ts: '2025-12-01T00:00:00.000Z', gridPowerKw: 9 }],
      },
      report_input_meta: {
        outlookAssumptions: resolveOutlookAssumptions('AT', '2026-12-22', {}),
        optionalSections: ['outlook'],
        ...meta,
      },
    },
    error: null,
  })
  if (readout.status !== 'ok') throw new Error('Übergabe nicht lesbar')
  return reportInputForDisplay(
    buildReportInputFromRenderRequest(readout.request, new Date('2026-12-22T08:00:00Z')),
  )
}

const labels = (result: AnalysisResult) =>
  buildOutlookChapter(inputOf(result))!.table.rows.map((row) => row.cells[0])

describe('Ausblick: Seite', () => {
  it('steht nur bei ausdrücklicher Wahl', () => {
    expect(hasOutlookChapter(inputOf(MEASURED))).toBe(true)
    expect(hasOutlookChapter(inputOf(MEASURED, { optionalSections: [] }))).toBe(false)
    expect(hasOutlookChapter(inputOf(MEASURED, { optionalSections: undefined }))).toBe(false)
  })

  it('nennt nie „Prognose" und keine interne Fundstelle', () => {
    const text = JSON.stringify(buildOutlookChapter(inputOf(MEASURED)))
    expect(text).not.toMatch(/Prognose|Oesterreichs Energie|power2market|Informationsklasse/)
  })

  it('ohne PV-Investition: keine PV-Zeilen, keine Summe', () => {
    expect(labels(MEASURED)).toEqual([
      'Energiepreis pro Jahr',
      'Netzentgelt pro Jahr',
      'Stromkosten ohne Maßnahmen, Jahr 10',
      'Stromkosten mit Maßnahmen, Jahr 10',
      'Amortisation Speicher',
      'Netto über 10 Jahre: Speicher',
      'Netto über 10 Jahre: Tarifwahl',
    ])
  })

  it('negatives Netto: der Satz sagt, dass es sich nicht rechnet', () => {
    const rec = MEASURED.recommendation!.batteryId
    const result: AnalysisResult = {
      ...MEASURED,
      plannedPvValue: { ...MEASURED.plannedPvValue!, investmentEur: 900_000 },
      perBattery: MEASURED.perBattery.map((e) =>
        e.battery.id === rec ? { ...e, netInvestment: 500_000 } : e,
      ),
    }
    const chapter = buildOutlookChapter(inputOf(result))!
    expect(chapter.summary).toContain('rechnet sich das in diesem Szenario nicht')
    expect(chapter.table.rows.find((r) => r.key === 'storage_amortization')!.cells[1]).toBe(
      'rechnet sich nicht',
    )
  })

  it('Begründungen: Alterung nur für vorhandene Maßnahmen, Kennzeichnung je Herkunft', () => {
    const reasons = buildOutlookChapter(inputOf(MEASURED))!.reasons.rows
    expect(reasons.map((r) => r.key)).toContain('agingPv')
    expect(reasons.find((r) => r.key === 'gridMid')!.cells[2]).toBe('belegt')
    expect(reasons.find((r) => r.key === 'energyHigh')!.cells[2]).toBe('unsere Annahme')
  })

  it('Vorzeichen der Sätze', () => {
    expect([signedPercent(0.025), signedPercent(-0.02), signedPercent(0)]).toEqual([
      '+2,5 %',
      '−2 %',
      '0 %',
    ])
  })
})
