import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { resolveOutlookAssumptions, type AnalysisResult, type LoadProfile } from 'shared'

import { buildBasisChapter } from './basis'
import {
  REPORT_UNAVAILABLE,
  buildReportInputFromRenderRequest,
  readRenderRequest,
} from './build-report-input'
import { dailyPeaksOf } from './daily-peaks'
import { peakLoadProfileOf } from './peak-load'
import { TARIFF_SOURCE_UNTRACKED } from './types'

/**
 * D12 Abschluss — die zwei Stellen, an denen dieser Weg eigene Entscheidungen trifft: was aus einer
 * Übergabe als Dokument-Eingang entsteht, und was passiert, wenn es keine gibt.
 */

const ANALYSIS: AnalysisResult = {
  current: {
    annualPeakKw: 48,
    monthlyPeaksKw: [48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48],
    billedKw: 48,
    leistungspreisCostPerYear: 3980.16,
  },
  peaks: { top: [{ ts: '2025-03-17T06:00:00.000Z', kw: 48 }], distribution: { byHour: [], byWeekday: [], byMonth: [] } },
  perBattery: [],
  recommendation: { batteryId: 'keiner', rationale: { code: 'best_net_saving', totalSavingPerYear: 0, amortizationYears: 0, netSavingOverHorizon: 0, horizonYears: 10 } },
  assumptions: {
    roundTripEfficiency: 0.9,
    horizonYears: 10,
    energyPriceCtPerKwh: 24.5,
    einspeiseverguetungCtPerKwh: 7.2,
    billingModel: 'monthly_max_sum',
  },
  tariffOptimization: { computable: true },
  dataQuality: {
    coveredDays: 365,
    coveredMonths: 12,
    gapsInterpolated: 0,
    largestGapSlots: 0,
    warnings: [],
  },
}

const LOAD_PROFILE: LoadProfile = {
  readings: [
    { ts: '2025-03-17T00:00:00.000Z', gridPowerKw: 9 },
    { ts: '2025-12-30T23:45:00.000Z', gridPowerKw: 11 },
  ],
  intervalMinutes: 15,
  timezoneMeta: 'Europe/Vienna',
  source: 'net_signed',
}

/**
 * ⚠ DER STICHTAG LIEGT IM ZEITRAUM DES LASTGANGS. `tariffVintageNote` sagt NUR dann etwas, wenn der
 * ausgewertete Zeitraum ins laufende Kalenderjahr reicht — mit einem Stichtag im Folgejahr wäre das
 * Feld immer `null`, und die Prüfung der zwei Fassungen liefe ins Leere.
 */
const NOW = new Date('2025-09-16T09:00:00Z')

/** Eine vollständige Antwort des Wrappers, so wie supabase-js sie liefert: eine Zeile in einer Liste. */
const ROW = {
  analysis_result: ANALYSIS,
  load_profile: LOAD_PROFILE,
  report_input_meta: {
    customerLabel: 'Bäckerei Gruber GmbH',
    netzbetreiber: 'wiener_netze',
    supplierBaseFeeEurPerMonth: 3.5,
    meteringPointId: '0f9f0c2e-0000-4000-8000-000000000001',
    projectId: '0f9f0c2e-0000-4000-8000-000000000002',
  },
}

/** D6 Teil 3 — das Jahres-Szenario, wie `runAnalysisFromMeteringPointDraft` es in die Übergabe schreibt. */
const SCENARIO: NonNullable<AnalysisResult['annualScenario']> = {
  windowFromDate: '2025-09-22',
  windowToDate: '2026-09-21',
  measuredDays: 209,
  projectedDays: 156,
  fill: { blockFromDate: '2026-02-02', blockToDate: '2026-08-23', blockWeeks: 29 },
  ways: {
    currentTariffEur: 3733.37,
    comparisonTariffEur: 3947.61,
    comparisonSupplier: 'gogreenenergy',
    spotWithoutControlEur: 3689.93,
    controlledEur: 3311.72,
    controlVariant: 'predictive',
    peakShavingSavingEur: 0,
  },
}

/** D6 Teil 2b — heute von keinem Weg gesetzt, aber aus demselben Grund verloren gegangen. */
const PV_VALUE: NonNullable<AnalysisResult['pvValue']> = {
  coveredDays: 209,
  measured: { withPvEur: 1021.89, withoutPvEur: 1675.89, valueEur: 654 },
  annual: {
    withPvEur: 1800,
    withoutPvEur: 2942,
    valueEur: 1142,
    windowFromDate: '2025-09-22',
    windowToDate: '2026-09-21',
    projectedDays: 156,
  },
  months: [
    { year: 2026, month: 2, selfConsumptionKwh: null, outage: true },
    { year: 2026, month: 5, selfConsumptionKwh: 612.4, outage: false },
  ],
  estimatedGenerationKwh: 5212.67,
}

const SWITCH_PLAN: NonNullable<AnalysisResult['tariffSwitchPlan']> = {
  status: 'insufficient_data',
  reason: 'short_period',
}

const ANNUAL_SWITCH_PLAN = { status: 'insufficient_data', reason: 'short_measurement' } as const

const PROJECTION: NonNullable<AnalysisResult['annualProjection']> = {
  currentTariffEur: { measuredEur: 9000, projectedEur: 4000, totalEur: 13000 },
  spotWithoutControlEur: { measuredEur: 8200, projectedEur: 3600, totalEur: 11800 },
  windowFromDate: '2025-01-01',
  windowToDate: '2025-12-31',
  measuredDays: 209,
  projectedDays: 156,
  consumption: {
    method: 'winter_reference',
    missingDays: 156,
    referenceRateKwhPerDay: 480,
    referenceSegments: [],
    estimatedAnnualConsumptionKwh: 175000,
  },
  marketPrices: {
    coverage: [],
    hoursByOrigin: { database: 0, fetched: 0, assumed: 0 },
    missingRanges: [],
  },
}

const RATES_AS_OF = {
  date: '2027-01-01',
  demandPriceEurPerKwYear: 55,
  draftDemandPriceEurPerKwYear: 66,
}

describe('buildReportInputFromRenderRequest', () => {
  it('baut aus einer vollständigen Übergabe den Dokument-Eingang', () => {
    const readout = readRenderRequest({ data: [ROW], error: null })
    expect(readout.status).toBe('ok')
    if (readout.status !== 'ok') return

    const input = buildReportInputFromRenderRequest(readout.request, NOW)

    expect(input.title).toBe('Wirtschaftlichkeitsanalyse Batteriespeicher & Ladeoptimierung')
    expect(input.subtitle).toBe('Auf Basis Ihres Viertelstunden-Lastgangs')
    expect(input.period).toBe('17.03.2025 – 31.12.2025')
    expect(input.printedAt).toBe('16.09.2025')
    expect(input.loadProfile).toBe(LOAD_PROFILE)

    /* NUR die Firma — Name und Adresse werden auf diesem Weg nicht erhoben. */
    expect(input.customer).toEqual({ company: 'Bäckerei Gruber GmbH' })

    /* Die zwei Festlegungen dieses Weges: keine behauptete Herkunft, keine geschätzte PV. */
    expect(input.tariffSource).toBe(TARIFF_SOURCE_UNTRACKED)
    expect(input.estimatedPv).toBeUndefined()

    /* D9-Vorgriff: der Netzbetreiber reist als Angabe mit und steht im Tarifquellen-Satz. */
    expect(input.netzbetreiber).toBe('wiener_netze')
    expect(buildBasisChapter(input).tariffSource).toContain('laut hinterlegtem Tarif Wiener Netze')

    /* Der Preisstand-Satz nennt die Grundgebühr, weil die Übergabe eine trägt. */
    expect(input.tariffVintage).toContain('Arbeitspreis und Grundgebühr basieren')

    /* Verengt auf die gelesenen Felder — `peaks` reist NICHT mit. */
    expect(Object.keys(input.analysis).sort()).toEqual([
      'annualCosts',
      'annualProjection',
      'annualScenario',
      'assumptions',
      'current',
      'dataQuality',
      'existingBatteryAnalysis',
      'installationCoverage',
      'noRecommendationReason',
      'perBattery',
      'pvValue',
      'ratesAsOf',
      'recommendation',
      'recommendedFixedPath',
      'tariffOptimization',
      'tariffSwitchPlan',
    ])
    expect('peaks' in input.analysis).toBe(false)
  })

  /**
   * ⚠ DIE PRÜFUNG, DIE BEIM BAU VON D6 TEIL 3 GEFEHLT HAT.
   *
   * `annualScenario` und `annualProjection` sind auf `AnalysisResult` OPTIONAL; die Verengung
   * (`reduceAnalysis`) liess sie weg, und weil ein `Pick<…>` auch ohne optionale Felder erfüllt
   * ist, meldete weder Build noch Typecheck etwas. Am echten Fall gemessen (Übergabe `362797a4`,
   * 22.09.2026): die gerechnete Analyse trug das Szenario, das Dokument sah es nie.
   *
   * ⚠ ALLE BESTEHENDEN KAPITEL-TESTS BAUEN IHR `PdfReportAnalysis` VON HAND (`annual-scenario.test.ts`)
   * — sie prüfen, was das Kapitel aus dem Feld macht, nie ob das Feld ankommt. Genau diese Naht
   * prüft dieser Test, und nur er. Der zweite Halt ist der Rückgabetyp `Complete<…>`, der ein
   * weggelassenes Feld zum Typfehler macht.
   */
  it('liest die Herkunft des Vergleichstarifs und verwirft fremde Werte', () => {
    const inputWith = (comparisonTariffOrigin: unknown) => {
      const readout = readRenderRequest({
        data: [{ ...ROW, report_input_meta: { ...ROW.report_input_meta, comparisonTariffOrigin } }],
        error: null,
      })
      if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')
      return buildReportInputFromRenderRequest(readout.request, NOW)
    }

    expect(
      inputWith({ source: 'angebot', offerDate: '2026-10-12', enteredPriceBasis: 'gross' })
        .comparisonTariffOrigin,
    ).toEqual({ source: 'angebot', offerDate: '2026-10-12', enteredPriceBasis: 'gross' })
    expect(inputWith({ source: 'quatsch', offerDate: '2026-02-31' })).not.toHaveProperty(
      'comparisonTariffOrigin',
    )
  })

  it('Outlook-Annahmen kommen als Werte an; fehlend oder kaputt ergibt null', () => {
    const outlookFor = (outlookAssumptions: unknown) => {
      const readout = readRenderRequest({
        data: [{ ...ROW, report_input_meta: { ...ROW.report_input_meta, outlookAssumptions } }],
        error: null,
      })
      if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')
      return buildReportInputFromRenderRequest(readout.request, NOW).outlookAssumptions
    }
    const resolved = resolveOutlookAssumptions('AT', '2026-12-22', {})
    expect(outlookFor(JSON.parse(JSON.stringify(resolved)))).toEqual(resolved)
    expect(outlookFor(undefined)).toBeNull()

    const broken = JSON.parse(JSON.stringify(resolved))
    broken.values.energyLow.percentPerYear = 'zwei'
    expect(outlookFor(broken)).toBeNull()
  })

  it('Förderhinweis: gültig kommt an, ältere Übergabe ohne Feld und zu lang ergeben null', () => {
    const noteFor = (meta: Record<string, unknown>) => {
      const readout = readRenderRequest({
        data: [{ ...ROW, report_input_meta: { ...ROW.report_input_meta, ...meta } }],
        error: null,
      })
      if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')
      return buildReportInputFromRenderRequest(readout.request, NOW).subsidyNote
    }
    expect(noteFor({ subsidyNote: 'Zuschuss möglich' })).toBe('Zuschuss möglich')
    expect(noteFor({})).toBeNull()
    expect(noteFor({ subsidyNote: 'x'.repeat(121) })).toBeNull()
    expect(noteFor({ subsidyNote: 7 })).toBeNull()
  })

  it('reicht die optionalen Felder unverändert durch', () => {
    const readout = readRenderRequest({
      data: [
        {
          ...ROW,
          analysis_result: {
            ...ANALYSIS,
            annualScenario: { ...SCENARIO, switchPlan: ANNUAL_SWITCH_PLAN },
            annualProjection: PROJECTION,
            pvValue: PV_VALUE,
            tariffSwitchPlan: SWITCH_PLAN,
            ratesAsOf: RATES_AS_OF,
          },
        },
      ],
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')

    const input = buildReportInputFromRenderRequest(readout.request, NOW)

    /* Identität, nicht Gleichheit: 1:1 durchgereicht, keine Umformung und kein Vorgabewert. */
    expect(input.analysis.annualScenario?.switchPlan).toBe(ANNUAL_SWITCH_PLAN)
    expect(input.analysis.annualScenario?.ways).toBe(SCENARIO.ways)
    expect(input.analysis.annualProjection).toBe(PROJECTION)
    /* ⚠ `pvValue` steht von Anfang an in dieser Prüfung — nicht erst, nachdem es gefehlt hat. */
    expect(input.analysis.pvValue).toBe(PV_VALUE)
    expect(input.analysis.ratesAsOf).toBe(RATES_AS_OF)
    expect(input.analysis.tariffSwitchPlan).toBe(SWITCH_PLAN)
    /* Positivkontrolle: ein Feld, das schon immer durchgereicht wird, mit derselben Prüfung. */
    expect(input.analysis.tariffOptimization).toBe(ANALYSIS.tariffOptimization)
  })

  it('reicht die Teile der Energie-Ersparnis bis in den Report-Input durch', () => {
    const golden = JSON.parse(
      readFileSync(
        new URL('../../../../packages/engine/test/golden/baeckerei/expected.json', import.meta.url),
        'utf8',
      ),
    ) as AnalysisResult
    const components = { energyPartPerYear: 3, gridPartPerYear: 2, leviesPartPerYear: 1, feedInPartPerYear: -0.5 }
    const device = { batteryId: 'x', energySavingPerYear: 5.5, energySavingComponents: components, peakShavingSavingEur: 0 }
    const readout = readRenderRequest({
      data: [
        {
          ...ROW,
          analysis_result: {
            ...ANALYSIS,
            perBattery: golden.perBattery,
            recommendedFixedPath: golden.recommendedFixedPath,
            annualScenario: { ...SCENARIO, devices: [device] },
          },
        },
      ],
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')

    const { analysis } = buildReportInputFromRenderRequest(readout.request, NOW)

    expect(analysis.perBattery[0]!.energySavingComponents).toBeDefined()
    expect(analysis.perBattery[0]!.energySavingComponents).toEqual(golden.perBattery[0]!.energySavingComponents)
    expect(analysis.recommendedFixedPath?.energySavingComponents).toBeDefined()
    expect(analysis.recommendedFixedPath?.energySavingComponents).toEqual(
      golden.recommendedFixedPath?.energySavingComponents,
    )
    expect(analysis.annualScenario?.devices?.[0]?.energySavingComponents).toEqual(components)
  })

  it('reicht Jahreskosten je Weg und die Teile des PV-Werts bis in den Report-Input durch', () => {
    const golden = JSON.parse(
      readFileSync(
        new URL(
          '../../../../packages/extractors/test/golden/gewerbe-geplante-pv-kappung/expected-measured-peaks.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ).result as AnalysisResult
    const atContract = {
      valueEur: 6,
      valueComponents: { energyPartPerYear: 3, gridPartPerYear: 2, leviesPartPerYear: 1.5, feedInPartPerYear: -0.5 },
    }
    const plannedPvValue = { ...golden.plannedPvValue!, annualAtContractPrice: atContract }
    const readout = readRenderRequest({
      data: [
        {
          ...ROW,
          analysis_result: { ...ANALYSIS, annualCosts: golden.annualCosts, plannedPvValue },
        },
      ],
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')

    const { analysis } = buildReportInputFromRenderRequest(readout.request, NOW)

    expect(golden.annualCosts?.ways.own).toBeDefined()
    expect(analysis.annualCosts).toEqual(golden.annualCosts)
    expect(golden.plannedPvValue?.annualValueComponents).toBeDefined()
    expect(analysis.plannedPvValue?.annualValueComponents).toEqual(golden.plannedPvValue?.annualValueComponents)
    expect(analysis.plannedPvValue?.annualAtContractPrice).toEqual(atContract)
  })

  it('lässt die Grundgebühr ohne Angabe aus dem Preisstand-Satz weg', () => {
    const readout = readRenderRequest({
      data: [{ ...ROW, report_input_meta: { customerLabel: null, supplierBaseFeeEurPerMonth: null } }],
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')

    const input = buildReportInputFromRenderRequest(readout.request, NOW)

    expect(input.tariffVintage).toContain('Der Arbeitspreis basiert')
    /* Ohne Bezeichnung gar kein Kundenblock statt eines leeren Feldes auf dem Deckblatt. */
    expect(input.customer).toBeUndefined()
  })

  /**
   * ⚠ EINE UNBEKANNTE KENNUNG IST DERSELBE FALL WIE „keine Angabe". Die Schreibseite prüft bewusst
   * nicht gegen eine feste Liste; ohne diese Prüfung stünde `linz_netz` als Name auf dem Blatt.
   */
  it('lässt einen unbekannten Netzbetreiber weg und den Satz damit unverändert', () => {
    const readout = readRenderRequest({
      data: [{ ...ROW, report_input_meta: { ...ROW.report_input_meta, netzbetreiber: 'linz_netz' } }],
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')

    const input = buildReportInputFromRenderRequest(readout.request, NOW)

    expect(input.netzbetreiber).toBeUndefined()
    expect(buildBasisChapter(input).tariffSource).not.toContain('Netzbetreiber:')
    expect(buildBasisChapter(input).tariffSource).not.toContain('linz_netz')
  })
  it('K3c: reicht die Katalog-Beiwerte durch und verwirft einen unbrauchbaren Eintrag einzeln', () => {
    const good = { memodoId: 15838, priceAsOf: '2026-09-22', rteSource: 'annahme', listPriceNet: 7199 }
    const readout = readRenderRequest({
      data: [
        {
          ...ROW,
          report_input_meta: {
            ...ROW.report_input_meta,
            batteryCatalogMeta: { a: good, b: { ...good, priceAsOf: 'gestern' } },
          },
        },
      ],
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')

    expect(buildReportInputFromRenderRequest(readout.request, NOW).batteryCatalogMeta).toEqual({ a: good })
  })

  it('reicht gridProfileContainsPv nur bei strikt true durch, sonst fehlt der Schlüssel', () => {
    const inputFor = (extra: Record<string, unknown>) => {
      const readout = readRenderRequest({
        data: [{ ...ROW, report_input_meta: { ...ROW.report_input_meta, ...extra } }],
        error: null,
      })
      if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')
      return buildReportInputFromRenderRequest(readout.request, NOW)
    }

    expect(inputFor({ gridProfileContainsPv: true }).gridProfileContainsPv).toBe(true)
    // Altübergabe ohne Feld und fremd getypter Wert: Eingang identisch zum bisherigen.
    const without = inputFor({})
    expect('gridProfileContainsPv' in without).toBe(false)
    expect(inputFor({ gridProfileContainsPv: 'true' })).toEqual(without)
  })
})

describe('gemessene Reihe im Modus `measured_peaks`', () => {
  const inputFor = (mode: 'measured_peaks' | undefined, measuredGridPowerKw: unknown) => {
    const readout = readRenderRequest({
      data: {
        analysis_result: {
          ...ANALYSIS,
          assumptions: { ...ANALYSIS.assumptions, ...(mode ? { estimatedPvPeakMode: mode } : {}) },
        },
        load_profile: { ...LOAD_PROFILE, pvSource: 'estimated' },
        report_input_meta: { measuredGridPowerKw },
      },
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe nicht lesbar')
    return buildReportInputFromRenderRequest(readout.request, NOW)
  }

  it('wird je Messwert zugeordnet und ist dann die Quelle der Tagesspitzen', () => {
    const input = inputFor('measured_peaks', [30, 40])
    expect(input.measuredLoadProfile?.pvSource).toBeUndefined()
    expect(dailyPeaksOf(peakLoadProfileOf(input)).map((d) => d.peakKw)).toEqual([30, 40])
    // Die Energieseite bleibt der gerechnete Lastgang.
    expect(input.loadProfile.readings.map((r) => r.gridPowerKw)).toEqual([9, 11])
  })

  it('ohne Modus oder mit unpassender Reihe fehlt der Schlüssel', () => {
    for (const input of [
      inputFor(undefined, [30, 40]),
      inputFor('measured_peaks', [30]),
      inputFor('measured_peaks', [30, null]),
      inputFor('measured_peaks', undefined),
    ]) {
      expect(input).not.toHaveProperty('measuredLoadProfile')
    }
  })
})

describe('readRenderRequest — eine Meldung für jeden Fehlschlag', () => {
  /**
   * ⚠ DER KERN DIESES SCHRITTS: unbekannte Kennung, abgelaufene Kennung und ein Lesefehler führen
   * zu DEMSELBEN Zustand — und damit zu derselben Anzeige. Ein eigener Zustand für „gab es, ist
   * abgelaufen" machte das Raten von Kennungen zu einer Suche mit Rückmeldung.
   */
  it.each([
    ['unbekannt oder abgelaufen (leere Antwort)', { data: [], error: null }],
    ['keine Zeile', { data: null, error: null }],
    ['Lesefehler, z. B. unpassend geformte Kennung', { data: null, error: { code: '22P02' } }],
    ['Zeile ohne Lastgang', { data: [{ ...ROW, load_profile: {} }], error: null }],
  ])('%s → unavailable', (_name, result) => {
    expect(readRenderRequest(result)).toEqual({ status: 'unavailable' })
  })

  it('hat genau EINEN Text für diesen Zustand', () => {
    expect(REPORT_UNAVAILABLE).toContain('nicht verfügbar')
    /* Weder „unbekannt" noch „abgelaufen" als unterscheidende Auskunft über eine fremde Kennung. */
    expect(REPORT_UNAVAILABLE).not.toContain('unbekannt')
  })
})

/** Müldür-Zuschnitt: Lastgang 27.03.–31.08.2026, fünf Monatsrechnungen (Juni fehlt), Stichtag im selben Jahr. */
describe('Preisgrundlage bei Preisen aus Rechnungen', () => {
  const MULDUR_LOAD: LoadProfile = {
    ...LOAD_PROFILE,
    readings: [
      { ts: '2026-03-27T00:00:00.000Z', gridPowerKw: 9 },
      { ts: '2026-06-15T10:00:00.000Z', gridPowerKw: 11 },
      { ts: '2026-08-31T21:45:00.000Z', gridPowerKw: 10 },
    ],
  }
  const MULDUR_PERIODS = [
    { from: '2026-07-01', to: '2026-07-31', assumed: false },
    { from: '2026-03-01', to: '2026-03-31', assumed: false },
    { from: '2026-02-01', to: '2026-02-28', assumed: false },
    { from: '2026-04-01', to: '2026-04-30', assumed: false },
    { from: '2026-05-01', to: '2026-05-31', assumed: false },
  ]
  const MULDUR_NOW = new Date('2026-09-30T10:00:00Z')

  const vintageFor = (meta: Record<string, unknown>) => {
    const readout = readRenderRequest({
      data: [{ ...ROW, load_profile: MULDUR_LOAD, report_input_meta: { ...ROW.report_input_meta, ...meta } }],
      error: null,
    })
    if (readout.status !== 'ok') throw new Error('Übergabe sollte lesbar sein')
    return buildReportInputFromRenderRequest(readout.request, MULDUR_NOW).tariffVintage
  }

  it('nennt die Rechnungen, ihre Bereiche und die Monate ohne Rechnung', () => {
    const text = vintageFor({ priceFromInvoice: true, invoicePeriods: MULDUR_PERIODS })

    expect(text).toBe(
      'Arbeitspreis und Grundgebühr stammen aus Ihren 5 Kundenrechnungen (01.02.–31.05.2026 und ' +
        '01.07.–31.07.2026) und sind für den gesamten ausgewerteten Zeitraum unverändert ' +
        'angenommen. Für Juni und August liegt keine Rechnung vor; dort sind dieselben Preise ' +
        'angenommen.',
    )
    expect(text).not.toContain('Vorjahresrechnung')
  })

  it('entfällt bei überlappenden Rechnungen, wenn der Preis von Hand eingetragen ist', () => {
    expect(vintageFor({ priceFromInvoice: false, invoicePeriods: MULDUR_PERIODS })).toBeNull()
  })

  it('bleibt beim bisherigen Satz ohne Rechnung, ohne Überlappung oder ohne Zeiträume', () => {
    const legacy = vintageFor({})
    expect(legacy).toContain('2025er-Vorjahresrechnung')

    expect(
      vintageFor({
        priceFromInvoice: false,
        invoicePeriods: [{ from: '2025-01-01', to: '2025-12-31', assumed: false }],
      }),
    ).toBe(legacy)
    expect(
      vintageFor({
        priceFromInvoice: true,
        invoicePeriods: [{ from: '2025-01-01', to: '2025-12-31', assumed: false }],
      }),
    ).toBe(legacy)
    expect(vintageFor({ priceFromInvoice: true, invoicePeriods: [] })).toBe(legacy)
  })
})
