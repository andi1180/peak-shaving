import { describe, expect, it } from 'vitest'

import {
  EXECUTIVE_SUMMARY_CASES as CASES,
  editRecommended,
  muster,
  existingBattery,
  privatYear,
  SIMPLE_SUMMARY_CASES,
  unknownTariffYear,
} from '@/test/executive-summary-cases'
import { dailyPeaksOf } from './daily-peaks'
import { buildExecutiveSummary, type ExecutiveSummary } from './executive-summary'
import { headlineStorageOf } from './headline-storage'
import {
  recommendedEntryOf,
  summaryAnnualTotalOf,
  summaryCostTodayYearOf,
  summaryWaysOf,
  unknownTariffWaysOf,
} from './summary'
import { reportInputForDisplay } from './price-display'
import { NO_DYNAMIC_TARIFF_TERMS_NOTE } from '@/lib/report-copy'

const summaries = Object.fromEntries(
  Object.entries(CASES).map(([name, input]) => [name, buildExecutiveSummary(input)!]),
) as Record<string, ExecutiveSummary>

describe('buildExecutiveSummary', () => {
  it('Müldür-Jahr: Stufen, Rückzahlzeit und Netto aus den bestehenden Zahlen', () => {
    const s = summaries['jahr (Müldür)']!
    expect(s.variant).toBe('tarif-und-speicher')
    expect(s.header.basis).toBe('projected')
    expect(s.stages.map((stage) => stage.savingPerYearEur)).toEqual([8025, 2125])
    expect(s.header.savingPerYearEur).toBe(10150)
    expect(s.header.savingPercent).toBeUndefined()
    expect(s.header.customerName).toBe('Muster Gastro GmbH')
    expect(s.storage).toMatchObject({
      loadShiftEur: 965,
      peakEur: 1160,
      netSavingOverHorizonEur: 12700,
    })
    expect(s.storage!.amortizationYears.toFixed(1)).toBe('4.0')
    expect(s.storage!.breakEven).toHaveLength(11)
    expect(s.ways.map((w) => [w.id, w.isRecommended])).toEqual([
      ['today', false],
      ['spot', false],
      ['spot-storage', true],
    ])
    expect(s.load.capSegments!.length).toBeGreaterThan(0)
    // Tarifwechsel = Weg 1 − 2, günstig laden = Weg 2 − 3, zusammen mit den Spitzen die Hauptzahl.
    const [today, spot, storage] = s.ways.map((w) => w.costPerYearEur)
    expect(Math.round(today! - spot!)).toBe(8025)
    expect(Math.round(spot! - storage!)).toBe(965)
    expect(8025 + s.storage!.loadShiftEur + s.storage!.peakEur).toBe(s.header.savingPerYearEur)
  })

  it('Rückzahlzeit = Investition ÷ Speicher-Ersparnis, mit und ohne Förderung und Spitzen', () => {
    const rows = [
      // Fall, Investition nach Förderung, Ersparnis, Jahre, Jahre ohne Spitzen, jenseits des Horizonts
      ['jahr (Müldür)', 8550, 2125, '4.0', '8.9', false],
      ['mit Förderung', 6550, 2125, '3.1', '6.8', false],
      ['ohne Spitzenersparnis', 8550, 965, '8.9', undefined, false],
      ['Worst Case', 15000, 2125, '7.1', '15.5', true],
    ] as const
    for (const [name, investment, saving, years, withoutPeaks, beyond] of rows) {
      const st = summaries[name]!.storage!
      expect([st.investment.netEur, st.savingPerYearEur], name).toEqual([investment, saving])
      expect((investment / saving).toFixed(1), name).toBe(years)
      expect(st.amortizationYears.toFixed(1), name).toBe(years)
      expect(st.paybackWithoutPeaksYears?.toFixed(1), name).toBe(withoutPeaks)
      expect(st.paybackWithoutPeaksBeyondHorizon, name).toBe(beyond)
    }
  })

  const fullNames = Object.keys(CASES).filter((name) => !summaries[name]!.simple)
  it.each(fullNames)('%s: Stufen summieren sich, Speicher = Hauptzahl', (name) => {
    const s = summaries[name]!
    const input = CASES[name]!
    expect(s.header.savingPerYearEur).toBe(
      s.stages.reduce((sum, st) => sum + st.savingPerYearEur, 0),
    )
    if (s.storage) {
      const headline = headlineStorageOf(input.analysis, recommendedEntryOf(input.analysis)!, input)
      expect(s.storage.savingPerYearEur).toBe(headline.savingPerYearEur)
      expect(s.stages.at(-1)!.savingPerYearEur).toBe(headline.savingPerYearEur)
    }
  })

  it('Varianten: Stufen und Speicherblock je Fall', () => {
    expect(summaries['nur-tarif (Katalog leer)']).toMatchObject({
      variant: 'nur-tarif',
      storage: null,
    })
    expect(summaries['nur-tarif (Katalog leer)']!.stages).toEqual([
      { id: 'ohne-anschaffung', savingPerYearEur: 8025 },
    ])
    const noPay = summaries['speicher-lohnt-nicht']!
    expect(noPay).toMatchObject({ variant: 'speicher-lohnt-nicht', storage: null })
    expect(noPay.storageVerdict!.judgement).toContain('rechnet er sich damit nicht')
    const subsidy = summaries['mit Förderung']!.storage!
    expect(subsidy.hasSubsidy).toBe(true)
    expect(subsidy.amortizationYears).toBeCloseTo(subsidy.investment.netEur / 2125, 6)
    const noPeak = summaries['ohne Spitzenersparnis']!
    expect(noPeak.storage).toMatchObject({ peakEur: 0, upperBound: false, savingPerYearEur: 965 })
    expect(noPeak.load.capSegments).toBeNull()
    expect(summaries['volles Jahr (konstruiert)']!.header.basis).toBe('annual')
  })


  it('gibt es für Privat (Brutto-Anzeige) mit Brutto-Kennzeichnung', () => {
    const s = buildExecutiveSummary(privatYear())!
    expect(s.priceBasis).toBe('gross')
    expect(s.storage!.peakEur).toBeGreaterThan(0)
    const net = buildExecutiveSummary(muster(true))
    expect('priceBasis' in net).toBe(false)
    const grossExisting = reportInputForDisplay({ ...existingBattery(), priceDisplay: 'gross' })
    expect(buildExecutiveSummary(grossExisting).variant).toBe('bestandsspeicher')
  })
})

describe('einfachere Fassungen (statt keiner Vorderseite)', () => {
  const simple = Object.fromEntries(
    Object.entries(SIMPLE_SUMMARY_CASES).map(([name, input]) => [
      name,
      { s: buildExecutiveSummary(input) },
    ]),
  )

  it.each(Object.keys(SIMPLE_SUMMARY_CASES))(
    '%s: Variante, Lastgang, Speicher = Hauptzahl, keine Stufen',
    (name) => {
      const { s } = simple[name]!
      expect(s.variant).toBe(name)
      expect(s.simple).toBeDefined()
      expect(s.load.dailyPeaks.length).toBeGreaterThan(0)
      // Kein Tarifwechsel-Anteil in den Stufen: nichts addiert Zeitraum- und Jahreswert.
      expect(s.stages).toEqual([])
      if (s.storage) {
        const input = SIMPLE_SUMMARY_CASES[name]!
        const headline = headlineStorageOf(input.analysis, recommendedEntryOf(input.analysis)!, input)
        expect(s.storage.savingPerYearEur).toBe(headline.savingPerYearEur)
      }
    },
  )

  it('Positivkontrolle: die vollen Fassungen tragen kein `simple`', () => {
    for (const [name, s] of Object.entries(summaries)) {
      if (name in SIMPLE_SUMMARY_CASES) continue
      expect(s.simple, name).toBeUndefined()
    }
  })

  it('Messzeitraum: Balken = gemessene Wege, unskaliert', () => {
    const { s } = simple['messzeitraum']!
    const measured = summaryWaysOf(SIMPLE_SUMMARY_CASES['messzeitraum']!.analysis)!
    expect(s.header.basis).toBe('measured')
    expect(s.ways.find((w) => w.id === 'today')!.costPerYearEur).toBe(measured.costTodayEur)
    expect(s.confidence.isProjected).toBe(false)
  })

  it('anderes Gerät im Jahreslauf: zurück auf den gemessenen Zeitraum, nicht die Jahreswege', () => {
    expect(simple['messzeitraum-anderes-geraet']!.s.header.basis).toBe('measured')
  })

  it('Bestandsspeicher: kein neuer Speicher, Ersparnis aus den Tarifwegen', () => {
    const { s } = simple['bestandsspeicher']!
    expect(s.storage).toBeNull()
    expect(s.storageVerdict).toBeNull()
    const today = s.ways.find((w) => w.isToday)!.costPerYearEur
    const best = s.ways.find((w) => w.isRecommended)!.costPerYearEur
    expect(s.simple!.switchSavingEur).toBe(today - best)
  })

  it('nur Kosten: nur der heutige Weg, warum kein Vergleich und kein Speicher', () => {
    const { s } = simple['nur-kosten']!
    expect(s.ways.map((w) => w.id)).toEqual(['today'])
    expect(NO_DYNAMIC_TARIFF_TERMS_NOTE).toBe(
      'Ein Vergleich mit einem dynamischen Börsentarif ist nicht gerechnet. Ihre Stromkosten und der Speicher sind mit Ihrem heutigen Tarif bewertet.',
    )
    expect(s.simple!.noStorageNote).toContain('kein Speicher im Katalog freigegeben')
  })

  it('Tarif unbekannt: kein „Ihr Tarif heute"; ohne lohnenden Speicher nur das Urteil', () => {
    for (const name of ['tarif-unbekannt-messzeitraum', 'tarif-unbekannt-ohne-speicher']) {
      expect(simple[name]!.s.ways.some((w) => w.isToday), name).toBe(false)
    }
    const { s } = simple['tarif-unbekannt-ohne-speicher']!
    expect(s.storage).toBeNull()
    expect(s.storageVerdict!.judgement).toMatch(/rechnet er sich damit nicht\.$/)
  })

  it('die Leser im Körper behandeln die einfachere Fassung wie keine Vorderseite', () => {
    for (const [name, { s }] of Object.entries(simple)) {
      const input = SIMPLE_SUMMARY_CASES[name]!
      expect(summaryAnnualTotalOf(input.analysis, s), name).toBeNull()
      expect(summaryCostTodayYearOf(input, s), name).toBeNull()
    }
  })
})

describe('Variante „tarif-unbekannt"', () => {
  const name = 'tarif-unbekannt (konstruiert)'
  const s = summaries[name]!

  it('Hauptzahl = günstiges Laden + Stromspitzen, zwei Balken aus dem Modell, keine Teilzahlen', () => {
    const input = CASES[name]!
    const headline = headlineStorageOf(input.analysis, recommendedEntryOf(input.analysis)!, input)
    expect(s.variant).toBe('tarif-unbekannt')
    expect(s.header.savingPerYearEur).toBe(headline.ladesteuerungEur + headline.spitzenEur)
    const unknown = unknownTariffWaysOf(input.analysis)!
    expect(s.ways.map((w) => [w.id, w.costPerYearEur, w.isRecommended])).toEqual([
      ['spot', unknown.uncontrolledEur, false],
      ['spot-storage', unknown.controlledEur, true],
    ])
    expect(s.todayCostPerYearEur).toBeNull()
  })

  it('einfachere Fassung bei Teiljahr oder ohne Speicher, der sich rechnet', () => {
    const partYear = (withAnnualScenario: boolean) => {
      const input = structuredClone(muster(withAnnualScenario))
      const optimization = input.analysis.tariffOptimization
      if (optimization?.computable !== true) throw new Error('Fixture ohne Tarifvergleich')
      optimization.monthlyComparison!.currentTariffEur = null
      return input
    }
    expect(buildExecutiveSummary(partYear(false)).variant).toBe('tarif-unbekannt-messzeitraum')
    expect(buildExecutiveSummary(partYear(true)).variant).toBe('tarif-unbekannt-messzeitraum')
    const noCatalog = unknownTariffYear(({ analysis }) => {
      analysis.recommendation = null
      analysis.perBattery = []
    })
    expect(buildExecutiveSummary(noCatalog).variant).toBe('tarif-unbekannt-ohne-speicher')
    const notWorth = unknownTariffYear((input) =>
      editRecommended(input, (e) => {
        e.netSavingOverHorizon = -1
      }),
    )
    expect(buildExecutiveSummary(notWorth).variant).toBe('tarif-unbekannt-ohne-speicher')
  })
})

describe('dailyPeaksOf', () => {
  it('nimmt das Maximum je lokalem Kalendertag', () => {
    const peaks = dailyPeaksOf({
      timezoneMeta: 'Europe/Vienna',
      readings: [
        { ts: '2026-03-27T22:45:00Z', gridPowerKw: 9 }, // 27.03. 23:45 lokal
        { ts: '2026-03-27T23:00:00Z', gridPowerKw: 4 }, // 28.03. 00:00 lokal
        { ts: '2026-03-28T11:00:00Z', gridPowerKw: 7 },
      ],
    } as never)
    expect(peaks).toEqual([
      { day: '2026-03-27', peakKw: 9 },
      { day: '2026-03-28', peakKw: 7 },
    ])
  })

  it('deckt im Müldür-Lastgang jeden Tag ab und trifft die Gesamtspitze', () => {
    const { loadProfile } = muster(false)
    const peaks = dailyPeaksOf(loadProfile)
    expect(Math.max(...peaks.map((p) => p.peakKw))).toBe(
      Math.max(...loadProfile.readings.map((r) => r.gridPowerKw)),
    )
    expect(peaks.length).toBeGreaterThanOrEqual(157)
  })
})
