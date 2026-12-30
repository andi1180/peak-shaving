import { readFileSync } from 'node:fs'
import path from 'node:path'
import { resolveOutlookAssumptions, type AnalysisResult } from 'shared'
import { describe, expect, it } from 'vitest'

import { buildReportInputFromRenderRequest, readRenderRequest } from './build-report-input'
import {
  amortizationText,
  buildOutlookChapter,
  hasOutlookChapter,
  netSentences,
  signedPercent,
} from './outlook'
import { buildOutlookModel } from './outlook-model'
import { formatEur } from '@/lib/format'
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

  it('negatives Netto: jede verlierende Maßnahme mit Betrag, Amortisation „über 20 Jahre"', () => {
    const rec = MEASURED.recommendation!.batteryId
    const result: AnalysisResult = {
      ...MEASURED,
      plannedPvValue: { ...MEASURED.plannedPvValue!, investmentEur: 900_000 },
      perBattery: MEASURED.perBattery.map((e) =>
        e.battery.id === rec ? { ...e, netInvestment: 500_000 } : e,
      ),
    }
    const chapter = buildOutlookChapter(inputOf(result))!
    expect(chapter.summary).toContain(
      'Die PV-Anlage rechnet sich in diesem Szenario über 10 Jahre nicht',
    )
    expect(chapter.summary).toContain(
      'Der Speicher rechnet sich in diesem Szenario über 10 Jahre nicht',
    )
    expect(chapter.summary).toContain('Die Tarifwahl allein bringt rund')
    expect(chapter.table.rows.find((r) => r.key === 'storage_amortization')!.cells[1]).toBe(
      'über 20 Jahre',
    )
  })

  it('Hinweis zur Alterung nennt die vorhandenen Anlagen', () => {
    expect(buildOutlookChapter(inputOf(MEASURED))!.notes).toContain(
      'rechnet ohne Alterung der PV-Anlage und des Speichers.',
    )
  })

  it('Begründungen: Alterung nur für vorhandene Maßnahmen, Kennzeichnung je Herkunft', () => {
    const reasons = buildOutlookChapter(inputOf(MEASURED))!.reasons.rows
    expect(reasons.map((r) => r.key)).toContain('agingPv')
    expect(reasons.find((r) => r.key === 'gridMid')!.cells[2]).toBe('belegt')
    expect(reasons.find((r) => r.key === 'energyHigh')!.cells[2]).toBe('unsere Annahme')
  })

  it('Einleitung nennt das erste Jahr und, mit Leistungspreis, dessen Einrechnung', () => {
    const chapter = buildOutlookChapter(inputOf(MEASURED))!
    const first = buildOutlookModel(inputOf(MEASURED))!.scenarios.mid.years[0]!
    const summary = chapter.summary.replace(/\u00a0/g, ' ')
    expect(summary).toContain(
      `Im ersten Jahr sind es rund ${formatEur(first.withoutEur).replace(/\u00a0/g, ' ')} ohne und rund ` +
        `${formatEur(first.withEur).replace(/\u00a0/g, ' ')} mit Maßnahmen. Der Leistungspreis ist hier eingerechnet, anders als bei den Tarifvergleichen davor.`,
    )
  })

  it('Vorzeichen der Sätze', () => {
    expect([signedPercent(0.025), signedPercent(-0.02), signedPercent(0)]).toEqual([
      '+2,5 %',
      '−2 %',
      '0 %',
    ])
  })
})

describe('Ausblick: Netto-Sätze der Einleitung', () => {
  const plain = (lines: string[]) => lines.join(' ').replace(/\u00a0/g, ' ')
  const parts = (pv: number | null, storage: number | null, tariff: number | null) => [
    ...(pv === null ? [] : [{ kind: 'pv' as const, netEur: pv }]),
    ...(storage === null ? [] : [{ kind: 'storage' as const, netEur: storage }]),
    ...(tariff === null ? [] : [{ kind: 'tariff' as const, netEur: tariff }]),
  ]

  it('Summe positiv, alle Teile positiv: ein Satz', () => {
    expect(plain(netSentences(parts(1000, 2000, 300), 3300, 10, 2))).toBe(
      'Über 10 Jahre bleiben nach Abzug der Investitionen rund € 3.300.',
    )
  })

  it('Summe positiv, Speicher negativ: der Speicher wird genannt', () => {
    expect(plain(netSentences(parts(null, -1200.4, 5000), 3799.6, 10, 1))).toBe(
      'Über 10 Jahre bleiben nach Abzug der Investition rund € 3.800. ' +
        'Der Speicher für sich rechnet sich dabei nicht: Es fehlen rund € 1.200.',
    )
  })

  it('Summe positiv, PV und Speicher negativ: beide genannt', () => {
    expect(plain(netSentences(parts(-100, -200, 900), 600, 10, 2))).toBe(
      'Über 10 Jahre bleiben nach Abzug der Investitionen rund € 600. ' +
        'Die PV-Anlage für sich rechnet sich dabei nicht: Es fehlen rund € 100. ' +
        'Der Speicher für sich rechnet sich dabei nicht: Es fehlen rund € 200.',
    )
  })

  it('Summe negativ, ein Teil positiv: erst der verlierende Teil, dann der gewinnende', () => {
    expect(plain(netSentences(parts(null, -4174, 1018), -3156, 10, 1))).toBe(
      'Der Speicher rechnet sich in diesem Szenario über 10 Jahre nicht: Es fehlen rund € 4.174. ' +
        'Die Tarifwahl allein bringt rund € 1.018. ' +
        'Zusammen fehlen nach Abzug der Investition rund € 3.156.',
    )
    expect(plain(netSentences(parts(2000, -5000, null), -3000, 10, 2))).toContain(
      'Die PV-Anlage allein bringt nach Abzug ihrer Investition rund € 2.000.',
    )
  })

  it('Summe negativ, alle Teile negativ', () => {
    expect(plain(netSentences(parts(-10, -20, null), -30, 10, 2))).toBe(
      'Die PV-Anlage rechnet sich in diesem Szenario über 10 Jahre nicht: Es fehlen rund € 10. ' +
        'Der Speicher rechnet sich in diesem Szenario über 10 Jahre nicht: Es fehlen rund € 20. ' +
        'Zusammen fehlen nach Abzug der Investitionen rund € 30.',
    )
  })

  it('nur eine Maßnahme: wie bisher', () => {
    expect(plain(netSentences(parts(null, -1570, null), -1570, 10, 1))).toBe(
      'Über 10 Jahre rechnet sich das in diesem Szenario nicht: nach Abzug der Investition fehlen rund € 1.570.',
    )
  })
})

describe('Ausblick: Amortisation in der Tabelle', () => {
  it('bis einschliesslich 20 Jahre als Zahl, darüber und ohne Amortisation „über 20 Jahre"', () => {
    expect([19.9, 20, 20.1, null].map(amortizationText)).toEqual([
      '19,9 Jahre',
      '20 Jahre',
      'über 20 Jahre',
      'über 20 Jahre',
    ])
  })
})
