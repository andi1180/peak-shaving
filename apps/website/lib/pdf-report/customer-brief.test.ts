import { describe, expect, it } from 'vitest'
import { calculateTaxEffectForBasis, combinedPayback } from 'engine'

import {
  editRecommended,
  EXECUTIVE_SUMMARY_CASES,
  PLANNED_PV_SUMMARY_CASES,
} from '@/test/executive-summary-cases'
import { costInvariantErrors, shownAmountErrors } from '@/test/customer-brief-checks'
import { renderCustomerBrief } from '@/test/customer-brief-render'
import {
  FIXED_STORAGE_CONTRACT,
  FIXED_STORAGE_SUPPLIER,
  FIXED_STORAGE_YEAR,
  ownContractOnSpot,
  withStorageOnOwnTariff,
  yearCase,
  YEARS,
} from '@/test/year-case'
import {
  buildCustomerBrief,
  remainingOf,
  splitHeroApplies,
  type CustomerBrief,
} from './customer-brief'
import {
  customerBriefCopy,
  customerBriefTexts,
  exactEur,
  factorPhrase,
  textsIn,
  yearsDative,
  yearsNumber,
  type BriefWaterfallColumn,
} from './customer-brief-copy'
import { paybackChartOf, waterfallChartOf } from './customer-brief-charts'
import { customerBriefLayout, customerBriefPageFill } from './customer-brief-document'
import { PLANT_CHART_W } from './customer-brief-total'
import type { ChartLabel } from './customer-brief-style'
import { buildExecutiveSummary } from './executive-summary'
import { headlineStorageOf, taxEffectOf } from './headline-storage'
import { plannedPvFirstOf } from './planned-pv'
import { reportInputForDisplay } from './price-display'
import { recommendedEntryOf } from './summary'
import type { PdfReportInput } from './types'

const CASES: Record<string, PdfReportInput> = {
  ...EXECUTIVE_SUMMARY_CASES,
  ...PLANNED_PV_SUMMARY_CASES,
}

const textsOf = (value: unknown) => textsIn(value).join(' ').replaceAll('\u00a0', ' ')

/** Abweichungen der Kurzfassung von den ungerundeten Zahlen des vollen Reports. */
function mismatches(input: PdfReportInput, brief: CustomerBrief): string[] {
  const out: string[] = []
  const same = (label: string, a: number | null | undefined, b: number | null | undefined) => {
    if (a == null || b == null ? a != b : Math.abs(a - b) > 1e-6) out.push(`${label}: ${a} ≠ ${b}`)
  }
  const a = input.analysis
  const st = brief.steps
  /** Schritt 2 (ohne Förderung Schritt 1) und Schritt 3 je Anlage = die Rückzahlzeiten des vollen Reports. */
  const sameSteps = (
    kind: 'pv' | 'storage',
    payback: number,
    afterTax: number | null,
  ) => {
    const i = st?.plants.indexOf(kind) ?? -1
    if (!st || i < 0) return
    same(`Schritt 2 ${kind}`, (st.subsidy.payback ?? st.grossPayback).plants[i], payback)
    same(`Schritt 3 ${kind}`, st.tax?.payback.plants[i] ?? null, brief.privat ? null : st.tax ? afterTax : null)
  }
  const pvMeasure = brief.measure?.kind === 'pv' ? brief.measure : null
  const storageMeasure = brief.measure?.kind === 'storage' ? brief.measure : brief.second
  if (brief.case === 'pv' || brief.case === 'both') {
    const pv = plannedPvFirstOf(a)!
    same('Stufe PV', brief.costs.waterfall?.stages.find((s) => s.id === 'pv')?.eur ?? pv.valueEur, pv.valueEur)
    if (brief.hero.kind === 'pv-open') same('Jahreswert PV', brief.hero.savingEur, Math.round(pv.valueEur))
    if (pvMeasure) {
      same('Jahreswert PV', pvMeasure.savingPerYearEur, pv.rawValueEur)
      same('Rückzahlzeit PV', pvMeasure.paybackYears, pv.amortizationYears)
      same('Investition PV', pvMeasure.netInvestmentEur, pv.netInvestmentEur)
      sameSteps('pv', pv.amortizationYears!, pv.taxEffect?.amortizationYearsAfterTax ?? null)
    }
  }
  const entry = recommendedEntryOf(a)
  if (storageMeasure && entry) {
    const headline = headlineStorageOf(a, entry, input)
    same('Rückzahlzeit Speicher', storageMeasure.paybackYears, headline.amortizationYears)
    same('Jahreswert Speicher', storageMeasure.savingPerYearEur, headline.savingPerYearEur)
    same('Investition Speicher', storageMeasure.netInvestmentEur, entry.netInvestment)
    const tax = taxEffectOf(a, entry, headline)
    sameSteps('storage', headline.amortizationYears, tax?.amortizationYearsAfterTax ?? null)
  }
  // Seite 1 und 2: Rückfluss vor Förderung und Steuer (Schritt 1).
  for (const [m, chart] of [
    [brief.measure, brief.payback],
    [brief.second, brief.secondPayback],
  ] as const) {
    if (m && chart && chart.years === m.horizonYears) {
      same('Endwert', chart.points.at(-1)!.eur, m.savingPerYearEur * m.horizonYears - m.investmentEur)
    }
  }
  return out
}

// Auf der CI-Maschine dauern Tests über alle Fälle mehr als die 5 s der Vorgabe.
describe('Kurzfassung für den Kunden', { timeout: 30_000 }, () => {
  it.each(Object.keys(CASES))(
    '%s: eine Hauptaussage, geplante Seiten, Zahlen wie im Report',
    async (name) => {
      const input = CASES[name]!
      const brief = buildCustomerBrief(input)
      const kinds = {
        both: ['dual'],
        pv: ['payback', 'pv-open'],
        storage: ['payback', 'split'],
        tariff: ['tariff'],
        none: ['none'],
      }
      expect(kinds[brief.case]).toContain(brief.hero.kind)
      expect(mismatches(input, brief)).toEqual([])
      const { pages, layoutPages } = await renderCustomerBrief(input, name)
      expect(pages, 'gerenderte Seiten = geplante Seiten').toBe(layoutPages)
      const expected = { both: [3], pv: [2, 3], storage: [2, 3], tariff: [1], none: [1] }
      expect(expected[brief.case], name).toContain(layoutPages)
      // Mit einer Anschaffung endet keine Seite unter zwei Dritteln.
      const copy = customerBriefCopy(brief)
      const fill = customerBriefPageFill(brief, copy, customerBriefLayout(brief, copy))
      if (brief.measure || brief.case === 'pv') {
        for (const f of fill) expect(f, `${name}: Seite gefüllt`).toBeGreaterThanOrEqual(2 / 3)
      }
      for (const f of fill) expect(f, `${name}: Seite nicht überfüllt`).toBeLessThanOrEqual(1.0001)
    },
    30_000,
  )

  // 120 Zeichen ohne Schlusspunkt — die Obergrenze des Formulars.
  const NOTE_120 =
    'Für den Speicher ist ein Zuschuss aus der Landesförderung möglich, der Antrag muss vor der ' +
    'Bestellung beim Land eingehen'
  const withNote = Object.entries(CASES).filter(([, i]) => buildCustomerBrief(i).steps !== null)

  it.each(withNote.map(([name]) => name))(
    '%s mit Förderhinweis (120 Zeichen): wörtlich mit Punkt unter der Förderung, Seiten wie geplant',
    async (name) => {
      expect(NOTE_120).toHaveLength(120)
      const input = { ...CASES[name]!, subsidyNote: NOTE_120 }
      const steps = customerBriefCopy(buildCustomerBrief(input)).steps!
      expect(steps.sections[1]!.title).toBe('Schritt 2: Danach kommt die Förderung')
      expect(steps.sections[1]!.note).toBe(`${NOTE_120}.`)
      expect(steps.sections.filter((section) => section.note !== null)).toHaveLength(1)
      const { pages, layoutPages } = await renderCustomerBrief(input, `note120-${name}`)
      expect(pages).toBe(layoutPages)
    },
    30_000,
  )

  /** Steuer (und wahlweise Förderung) für jede gezeigte Anlage — wie die Engine sie rechnet. */
  function withTax(
    input: PdfReportInput,
    options: { pvYears?: number | null; storageYears?: number | null; storageSubsidyEur?: number; pvSubsidyEur?: number },
  ): PdfReportInput {
    const out = structuredClone(input)
    const a = out.analysis
    const base = { taxRatePercent: 23, investitionsfreibetragPercent: 15 }
    const storageTax = options.storageYears ? { ...base, depreciationYears: options.storageYears } : null
    a.perBattery = a.perBattery.map((e) => {
      const subsidyAmount = Math.min(options.storageSubsidyEur ?? e.subsidyAmount, e.totalInvestment)
      const netInvestment = e.totalInvestment - subsidyAmount
      const { taxEffect: _drop, ...rest } = e
      void _drop
      return {
        ...rest,
        subsidyAmount,
        netInvestment,
        amortizationYears: netInvestment / e.totalSavingPerYear,
        taxEffectsIncluded: storageTax !== null,
        ...(storageTax
          ? {
              taxEffect: calculateTaxEffectForBasis(
                netInvestment,
                e.totalSavingPerYear,
                a.assumptions.horizonYears,
                storageTax,
              ),
            }
          : {}),
      }
    })
    if (storageTax) a.assumptions = { ...a.assumptions, tax: storageTax }
    else {
      const { tax: _t, ...assumptions } = a.assumptions
      void _t
      a.assumptions = assumptions
    }
    const pv = a.plannedPvValue
    if (pv) {
      if (options.pvYears) pv.tax = { ...base, depreciationYears: options.pvYears }
      else delete pv.tax
      if (options.pvSubsidyEur !== undefined) pv.subsidyEur = options.pvSubsidyEur
    }
    return out
  }

  const BOTH = CASES['geplante PV mit Speicher und Tarifwechsel']!

  it('Förderhinweis: ohne Hinweis keine Zeile, ein Schlusspunkt wird nicht verdoppelt', () => {
    const note = (i: PdfReportInput) => customerBriefCopy(buildCustomerBrief(i)).steps!.sections[1]!.note
    expect(note(BOTH)).toBeNull()
    expect(note({ ...BOTH, subsidyNote: 'Zuschuss möglich.' })).toBe('Zuschuss möglich.')
  })

  it('Gleichheit: ein verfälschter Wert fällt auf (Positivkontrolle)', () => {
    const input = Object.values(CASES).find((c) => buildCustomerBrief(c).case === 'storage')!
    const brief = buildCustomerBrief(input)
    expect(brief.case).toBe('storage')
    const tampered = structuredClone(brief)
    tampered.measure!.paybackYears += 0.05
    tampered.payback!.points.at(-1)!.eur += 1
    expect(mismatches(input, tampered)).toHaveLength(2)
  })

  it('geteilter Kasten genau dann, wenn der Tarifwechsel mindestens so viel bringt wie der Speicher', () => {
    const brief = buildCustomerBrief(
      Object.values(CASES).find((c) => buildCustomerBrief(c).hero.kind === 'split')!,
    )
    const storage = brief.measure!.shownSavingEur
    const applies = (eur: number, measuredDays: number | null = null) =>
      splitHeroApplies('storage', brief.measure, { ...brief.tariff!, eur, measuredDays })
    expect(applies(storage)).toBe(true)
    expect(applies(storage - 1)).toBe(false)
    // Ein Betrag über N Tage steht nie neben einem pro Jahr.
    expect(applies(storage + 1, 157)).toBe(false)
  })

  /** Geplante PV mit stimmigem „heute": die Fixture trägt den PV-Wert eines anderen Falls. */
  const consistentPv = (input: PdfReportInput): PdfReportInput => {
    const out = structuredClone(input)
    const s = buildExecutiveSummary(out)
    if (!s.plannedPvFirst || s.header.basis === 'measured') return out
    const own = s.ownContract ? s.ways.find((way) => way.id === 'comparison')! : null
    out.analysis.plannedPvValue!.measured.withoutPvEur =
      (own?.costPerYearEur ?? s.todayCostPerYearEur!) + s.plannedPvFirst.valueEur
    return out
  }

  it('Kosten: der Wasserfall trifft die Wege des Reports (Positivkontrolle: verfälschte Stufe fällt auf)', () => {
    let waterfalls = 0
    for (const [name, raw] of Object.entries(CASES)) {
      const input = consistentPv(raw)
      const { costs } = buildCustomerBrief(input)
      expect(costInvariantErrors(input, costs), name).toEqual([])
      if (!costs.waterfall) continue
      waterfalls += 1
      const tampered = structuredClone(costs)
      tampered.waterfall!.startEur += 2
      expect(costInvariantErrors(input, tampered).length, name).toBeGreaterThan(0)
    }
    expect(waterfalls).toBeGreaterThan(5)
  })

  it('jede Summe ist die der gezeigten Zahlen, jeder Betrag steht überall gleich da', () => {
    for (const [name, input] of Object.entries({ ...CASES, ...stressCases })) {
      const brief = buildCustomerBrief(input)
      expect(shownAmountErrors(brief, customerBriefCopy(brief)), name).toEqual([])
    }
    // Positivkontrollen: ein abweichender Endwert, eine abweichende Kennzahl.
    const brief = buildCustomerBrief(BOTH)
    const copy = customerBriefCopy(brief)
    const end = structuredClone(copy)
    end.costs!.waterfall!.at(-1)!.amount = exactEur(1)
    expect(shownAmountErrors(brief, end)).toHaveLength(1)
    const figure = structuredClone(copy)
    figure.plants[0]!.figures[1]!.value = exactEur(1)
    expect(shownAmountErrors(brief, figure).length).toBeGreaterThan(0)
  })

  const allTexts = (input: PdfReportInput) => {
    const { body, footnotes } = customerBriefTexts(customerBriefCopy(buildCustomerBrief(input)))
    return { body, footnotes, all: `${body} ${footnotes}` }
  }

  it('Speicher nur am Börsenpreis: der Vorschlag nennt den nötigen Tarif, „Künftig" auch', () => {
    const SENTENCE = 'Diese Rechnung gilt nur mit einem Börsenpreis-Tarif.'
    const at = (input: PdfReportInput) => {
      const brief = buildCustomerBrief(input)
      const copy = customerBriefCopy(brief)
      return { brief, proposal: textsOf(copy.proposal), copy }
    }
    const [nine, fourteen, eighteen] = YEARS.map((year) => at(yearCase(year)))
    expect(fourteen!.proposal).toContain(SENTENCE)
    const { waterfall } = fourteen!.brief.costs
    expect([waterfall!.startShownEur, waterfall!.endShownEur]).toEqual([24_348, 22_443])
    expect(textsOf(fourteen!.copy.costs!.waterfall!.at(-1))).toContain('mit neuem Tarif und Speicher')
    for (const other of [nine!, eighteen!]) expect(other.proposal).not.toContain(SENTENCE)

    const own = at(ownContractOnSpot())
    expect(own.proposal).toContain(SENTENCE)
    expect(own.proposal).not.toContain('Beim Stromvertrag bleiben.')
    const fixed = at(ownContractOnSpot('fixed'))
    expect(fixed.proposal).not.toContain(SENTENCE)
    expect(fixed.proposal).toContain('Beim Stromvertrag bleiben.')
  })

  it('Speicher im Festpreis, ohne ihn wäre der Börsenpreis günstiger: ein Vorschlag, keine geänderte Zahl', () => {
    const STAY = 'Nur ohne ihn wäre ein Börsenpreis-Tarif günstiger.'
    const at = (input: PdfReportInput) => {
      const brief = buildCustomerBrief(reportInputForDisplay(input))
      return { brief, copy: customerBriefCopy(brief) }
    }
    const { brief, copy } = at(yearCase(FIXED_STORAGE_YEAR))
    const w = brief.costs.waterfall!
    expect([w.startShownEur, ...w.stages.map((s) => -s.shownEur), w.endShownEur]).toEqual([
      27_774, -302, -2_442, 25_030,
    ])
    const titles = copy.proposal.items.map((item) => item.lead)
    expect(titles).toEqual(['Speicher einplanen.'])
    expect(textsOf(copy.proposal)).toContain(`Mit dem Speicher bleiben Sie bei Ihrem Tarif. ${STAY}`)
    expect(textsOf(copy.costs!.waterfall!)).toContain('Tarifwechsel allein')
    expect(textsOf(copy.costs!.waterfall!)).toContain('mit Speicher, Tarif wie heute')
    expect(costInvariantErrors(reportInputForDisplay(yearCase(FIXED_STORAGE_YEAR)))).toEqual([])

    const contract = at(yearCase(FIXED_STORAGE_CONTRACT))
    expect(contract.copy.proposal.items.map((item) => item.lead)).not.toContain('Tarif wechseln.')
    expect(textsOf(contract.copy.proposal)).toContain(
      `Mit dem Speicher bleiben Sie bei Ihrem Vertrag. ${STAY}`,
    )
    expect(textsOf(contract.copy.costs!.waterfall!)).not.toContain('Tarif wie heute')
    const supplier = at(yearCase(FIXED_STORAGE_SUPPLIER))
    expect(textsOf(supplier.copy.proposal)).toContain(
      'Diese Rechnung gilt nur mit dem Tarif von Synthetik Energie.',
    )

    // Positivkontrolle: Speicher und günstigster Weg im selben Tarif, der Satz fehlt.
    for (const year of YEARS) expect(textsOf(at(yearCase(year)).copy.proposal)).not.toContain(STAY)
    expect(textsOf(at(ownContractOnSpot('fixed')).copy.proposal)).not.toContain(STAY)
  })

  it('Balken im Teiljahr: „Börsenpreis und Speicher" nur, wenn der Speicher am Börsenpreis rechnet (Positivkontrolle)', () => {
    const base = EXECUTIVE_SUMMARY_CASES['messzeitraum']!
    const barsOf = (input: PdfReportInput) =>
      customerBriefCopy(buildCustomerBrief(input)).costs!.bars!.map((bar) => [bar.label, bar.eur])
    const dearerSpot = structuredClone(base)
    const monthly = dearerSpot.analysis.tariffOptimization!.monthlyComparison!
    monthly.spotWithoutControlEur = monthly.spotWithoutControlEur!.map((v) => v && v * 1.5)
    expect(barsOf(withStorageOnOwnTariff(dearerSpot))).toEqual([
      ['Heute', 14_864],
      ['Mit Börsenpreis', 16_021],
      ['Mit Speicher', 14_290],
    ])
    expect(barsOf(base)).toContainEqual(['Mit Börsenpreis und Speicher', 10_107])
  })

  it('„Solaranlage" kommt nirgends vor', () => {
    expect(/Solaranlage/.test('Ihre Solaranlage')).toBe(true)
    for (const [name, input] of Object.entries({ ...CASES, ...stressCases })) {
      expect(allTexts(input).all, name).not.toMatch(/Solaranlage/)
    }
  })

  it('Zeitraum 15 Jahre: nirgends „10 Jahre" (Positivkontrolle: bei 10 Jahren steht es da)', () => {
    const TEN = /(nach|von) 10 Jahren|\b10 J\./
    let control = 0
    for (const [name, input] of Object.entries(CASES)) {
      if (TEN.test(allTexts(input).body)) control += 1
      const longer = structuredClone(input)
      longer.analysis.assumptions.horizonYears = 15
      expect(allTexts(longer).body, name).not.toMatch(TEN)
    }
    expect(control).toBeGreaterThan(5)
  })

  it('Tarif unbekannt: nie „schon günstig", sondern der Grund und zuerst die Rechnung', () => {
    const unknown = Object.entries(CASES).filter(
      ([, i]) => buildExecutiveSummary(i).todayCostPerYearEur === null,
    )
    expect(unknown.length).toBeGreaterThan(0)
    for (const [name, input] of unknown) {
      const brief = buildCustomerBrief(input)
      const copy = customerBriefCopy(brief)
      expect(allTexts(input).all, name).not.toContain('schon günstig')
      expect(copy.proposal.items[0]!.lead, name).toBe('Stromrechnung nachreichen.')
      expect([copy.costs, copy.composition], name).toEqual([null, null])
    }
  })

  it('keine Ersparnis: „Beim Tarif bleiben" nur nach einem Tarifvergleich', () => {
    const STAY = 'Beim Tarif bleiben. Sie müssen nichts tun.'
    const COMPARE =
      'Tarif noch nicht wechseln. Erst ein Vergleich zeigt, ob sich ein anderer für Sie lohnt.'
    // Verglichen, aber der Börsenpreis ist teurer als heute und kein Speicher zur Wahl.
    const cheap = structuredClone(CASES['nur-tarif (Katalog leer)']!)
    const ways = cheap.analysis.annualScenario!.ways
    ways.spotWithoutControlEur = ways.currentTariffEur! + 1_000
    ways.controlledEur = ways.currentTariffEur! + 500
    const seen = { cheap: 0, 'not-compared': 0 }
    for (const [name, input] of Object.entries({ ...CASES, 'Tarif schon günstig': cheap })) {
      const brief = buildCustomerBrief(input)
      if (brief.hero.kind !== 'none' || brief.hero.reason === 'unknown-tariff') continue
      if (brief.ownContract) continue
      const { reason } = brief.hero
      seen[reason] += 1
      const items = customerBriefCopy(brief)
        .proposal.items.map((i) => `${i.lead} ${i.text}`)
        .join(' ')
      expect(items, name).toContain(reason === 'cheap' ? STAY : COMPARE)
      expect(items, name).not.toContain(
        reason === 'cheap' ? 'Tarif noch nicht wechseln' : 'Beim Tarif bleiben',
      )
    }
    expect(seen.cheap).toBeGreaterThan(0)
    expect(seen['not-compared']).toBeGreaterThan(0)
  })

  it('der Gerätename steht vollständig neben der Investition', () => {
    const named = Object.entries(CASES).filter(([, i]) => buildCustomerBrief(i).measure?.device)
    expect(named.length).toBeGreaterThan(0)
    for (const [name, input] of named) {
      const brief = buildCustomerBrief(input)
      const { sub } = customerBriefCopy(brief).plants[0]!.figures[0]!
      expect(sub, name).toContain(brief.measure!.device!.name)
      expect(sub, name).not.toContain('…')
    }
  })

  it('Privat: kein Wort zur Steuer', () => {
    const STEUER = /Steuer/
    expect(STEUER.test('Förderung und Steuer')).toBe(true)
    const privat = Object.entries(CASES).filter(([, i]) => buildCustomerBrief(i).privat)
    expect(privat.length).toBeGreaterThan(0)
    for (const [name, input] of privat) {
      const { body, footnotes } = customerBriefTexts(customerBriefCopy(buildCustomerBrief(input)))
      expect(`${body} ${footnotes}`.match(STEUER), name).toBeNull()
    }
  })

  const FORBIDDEN = /Amortisation|Lastgang|Leistungspreis|Kappung|Dispatch|EPEX|HOURLY/i
  it('kein Fachbegriff in Text und Fussnoten', () => {
    expect(FORBIDDEN.test('der Leistungspreis')).toBe(true)
    for (const [name, input] of Object.entries(CASES)) {
      const { body, footnotes } = customerBriefTexts(customerBriefCopy(buildCustomerBrief(input)))
      expect(body.match(FORBIDDEN), name).toBeNull()
      expect(footnotes.match(FORBIDDEN), name).toBeNull()
    }
  })

  it('Rundung und Jahre', () => {
    expect(exactEur(27_149.4)).toBe('27.149\u00a0€')
    expect(exactEur(-173_500)).toBe('−173.500\u00a0€')
    expect(yearsDative(1.04)).toBe('1 Jahr')
    expect(yearsDative(6.43)).toBe('6,4 Jahren')
  })

  /** Paare von Beschriftungen, die sich überdecken oder aus dem Diagramm ragen. */
  const overlaps = (labels: ChartLabel[], width: number): string[] =>
    labels.flatMap((a, i) => [
      ...(a.x < -0.01 || a.x + a.w > width + 0.01 ? [`${a.text}: ausserhalb`] : []),
      ...labels
        .slice(i + 1)
        .filter(
          (b) =>
            a.x + a.w > b.x &&
            b.x + b.w > a.x &&
            a.y + a.size * 1.2 > b.y &&
            b.y + b.size * 1.2 > a.y,
        )
        .map((b) => `${a.text} / ${b.text}`),
    ])

  it('überdeckte Beschriftungen fallen auf (Positivkontrolle)', () => {
    const label = { text: 'a', x: 0, y: 0, w: 20, size: 10, bold: false, color: '#000' }
    expect(overlaps([label, { ...label, text: 'b', x: 19 }], 100)).toEqual(['a / b'])
    expect(overlaps([label, { ...label, text: 'b', x: 21 }], 100)).toEqual([])
  })

  it.each([
    ['8,5 von 10 Jahren', 10, 8.5],
    ['10,2 von 13 Jahren', 13, 10.2],
    ['bezahlt fast sofort', 10, 0.2],
    ['bezahlt genau am Ende', 10, 9.97],
    ['20 Balken, bezahlt kurz vor dem Ende', 20, 17.8],
    ['15 Balken', 15, 13.2],
  ])('Rückfluss %s: nichts überdeckt sich, auch nicht die Marke', (_, years, payback) => {
    const points = Array.from({ length: years + 1 }, (_, year) => ({
      year,
      eur: -100_000 + (year * 100_000) / payback,
    }))
    const texts = {
      startAmount: '−100.000\u00a0€',
      endAmount: '+12.345.700\u00a0€',
      paid: 'bezahlt',
      yearLabels: points.map((p) =>
        p.year === 0 ? 'Start' : p.year === years ? `${years} J.` : String(p.year),
      ),
    }
    for (const [width, height] of [
      [PLANT_CHART_W, 118],
      [511, 165],
    ] as const) {
      const l = paybackChartOf(points, payback, texts, width, height)
      expect(l.labels.map((label) => label.text)).toEqual(
        expect.arrayContaining([texts.startAmount, texts.endAmount, texts.paid]),
      )
      expect(overlaps(l.labels, width)).toEqual([])
      for (const label of l.labels) {
        expect(label.size).toBeGreaterThanOrEqual(9)
        const crossed =
          l.marker.x > label.x &&
          l.marker.x < label.x + label.w &&
          l.marker.y1 < label.y + label.size * 1.2 &&
          l.marker.y2 > label.y
        expect(crossed, `Marke durch ${label.text}`).toBe(false)
      }
    }
  })

  it.each([
    ['sechs Spalten', [54_339, -10_420, -14_159, -2_000, -4_069]],
    ['teurerer Vertrag', [54_339, 6_420, -14_159, -4_069]],
    ['winzige Stufe', [169_000, -12, -27_000, -3]],
    ['siebenstellig', [2_345_678, -1_110_420, -314_159, -200_000, -104_069]],
    ['Einspeisung übersteigt die Kosten', [2_000, -2_600]],
  ])('Wasserfall, %s: nichts überdeckt sich, jede Stufe sichtbar', (_, chain) => {
    const [start, ...steps] = chain
    let level = start!
    const ids = ['contract', 'pv', 'tariff', 'storage'] as const
    const column = { name: 'x', sub: 'x' }
    const columns: BriefWaterfallColumn[] = [
      { ...column, id: 'today', fromEur: 0, toEur: level, qualifier: null, amount: exactEur(level) },
      ...steps.map((step, i) => ({
        ...column,
        id: ids[i]!,
        fromEur: level,
        toEur: (level += step),
        qualifier: i === steps.length - 1 ? 'bis zu' : null,
        amount: `${step > 0 ? '+' : ''}${exactEur(step)}`,
      })),
      { ...column, id: 'future', fromEur: 0, toEur: level, qualifier: 'bestenfalls', amount: exactEur(level) },
    ]
    for (const height of [104, 272]) {
      const l = waterfallChartOf(columns, 511, height)
      expect(overlaps(l.labels, 511)).toEqual([])
      for (const label of l.labels) {
        expect(label.y, label.text).toBeGreaterThanOrEqual(-0.01)
        expect(label.size).toBeGreaterThanOrEqual(9)
        const covered = l.bars.some(
          (bar) =>
            bar.x < label.x + label.w &&
            bar.x + bar.w > label.x &&
            bar.y < label.y + label.size * 1.2 &&
            bar.y + bar.h > label.y,
        )
        expect(covered, `Balken hinter ${label.text}`).toBe(false)
      }
      for (const bar of l.bars) expect(bar.h).toBeGreaterThanOrEqual(1.5)
    }
  })

  /** Werte einer Tabellenzeile als Zahlen („+5.986 €", „−2.000 €", „bis zu 3.118 €"); `null` für „noch offen". */
  const amountsOf = (values: string[]) =>
    values.map((v) => {
      const m = /([+−-]?)([\d.]+)\u00a0€/.exec(v)
      return m ? (m[1] === '−' || m[1] === '-' ? -1 : 1) * Number(m[2]!.replace(/\./g, '')) : null
    })

  /** Fehler je Betragszeile, deren Gesamtspalte nicht die Summe der Anlagen ist. */
  function columnSumErrors(copy: ReturnType<typeof customerBriefCopy>): string[] {
    const steps = copy.steps
    if (!steps || steps.columns.length < 3) return []
    return steps.sections.flatMap((section) =>
      section.rows.flatMap((row) => {
        const values = amountsOf(row.values)
        if (values.some((v) => v === null) || row.values.some((v) => v.includes('Jahr'))) return []
        const plants = values.slice(0, -1) as number[]
        const sum = plants.reduce((a, v) => a + v, 0)
        return sum === values.at(-1) ? [] : [`${row.label}: ${sum} ≠ ${values.at(-1)}`]
      }),
    )
  }

  const stressCases: Record<string, PdfReportInput> = {
    'beide, Förderung und Steuer': withTax(BOTH, { pvYears: 20, storageYears: 10, storageSubsidyEur: 2_000, pvSubsidyEur: 20_000 }),
    'beide, Steuer ohne Förderung': withTax(BOTH, { pvYears: 20, storageYears: 10, storageSubsidyEur: 0 }),
    'beide, kurze Abschreibung': withTax(BOTH, { pvYears: 3, storageYears: 2, storageSubsidyEur: 0 }),
    'beide, nur PV-Anlage mit Steuer': withTax(BOTH, { pvYears: 20, storageYears: null, storageSubsidyEur: 0 }),
    // 15 Jahre Betrachtung: sonst rechnet sich ein Speicher mit 12,4 Jahren nicht und der Fall wäre „nur PV-Anlage".
    'beide, langer Gerätename, 12,4 Jahre': (() => {
      const input = structuredClone(BOTH)
      input.analysis.assumptions.horizonYears = 15
      editRecommended(input, (e) => {
        e.battery = {
          ...e.battery,
          name: 'Kostal & Dyness Retrofit Gewerbespeicher Hochvolt mit Solinteg MHT-50K-100 und Zusatzmodul',
        }
      })
      const s = buildCustomerBrief(input).second!
      editRecommended(input, (e) => {
        e.totalInvestment = s.savingPerYearEur * 12.4
        e.netInvestment = e.totalInvestment
        e.amortizationYears = 12.4
        e.netSavingOverHorizon = s.savingPerYearEur * 15 - e.totalInvestment
      })
      return withTax(input, { pvYears: 20, storageYears: 10, storageSubsidyEur: 0 })
    })(),
    'beide, siebenstellig, negatives Ergebnis': withTax(
      (() => {
        const input = structuredClone(BOTH)
        input.analysis.plannedPvValue!.investmentEur = 1_250_000
        return input
      })(),
      { pvYears: 20, storageYears: 10, storageSubsidyEur: 0 },
    ),
  }

  it.each(Object.keys(stressCases))('%s: Zahlen wie im Report, drei Seiten', async (name) => {
    const input = stressCases[name]!
    const brief = buildCustomerBrief(input)
    expect(brief.case).toBe('both')
    expect(mismatches(input, brief)).toEqual([])
    expect(columnSumErrors(customerBriefCopy(brief))).toEqual([])
    const { pages, layoutPages } = await renderCustomerBrief(input, `stress-${name}`)
    expect(layoutPages).toBe(3)
    expect(pages).toBe(layoutPages)
    const copy = customerBriefCopy(brief)
    for (const f of customerBriefPageFill(brief, copy, customerBriefLayout(brief, copy))) {
      expect(f, 'Seite gefüllt').toBeGreaterThanOrEqual(2 / 3)
    }
  }, 30_000)

  it('Grenzfälle: „frühestens 12,4 Jahren", negatives Endergebnis ohne Schönreden', () => {
    const long = customerBriefCopy(buildCustomerBrief(stressCases['beide, langer Gerätename, 12,4 Jahre']!))
    expect(long.hero).toMatchObject({ right: { label: 'ist bezahlt nach frühestens', number: '12,4' } })
    const negative = customerBriefCopy(buildCustomerBrief(stressCases['beide, siebenstellig, negatives Ergebnis']!))
    expect(negative.result!.right.label).toBe('nach 10 Jahren fehlen noch')
    expect(negative.result!.right.amount).not.toContain('−')
    expect(negative.result!.sub).not.toContain('Danach sparen Sie')
  })

  it('Spaltensummen gehen in jedem Fall auf (Positivkontrolle: eine verfälschte Zelle fällt auf)', () => {
    const all = { ...CASES, ...stressCases }
    for (const [name, input] of Object.entries(all)) {
      expect(columnSumErrors(customerBriefCopy(buildCustomerBrief(input))), name).toEqual([])
    }
    const copy = customerBriefCopy(buildCustomerBrief(stressCases['beide, Förderung und Steuer']!))
    const tampered = structuredClone(copy)
    tampered.steps!.sections[0]!.rows[0]!.values[2] = '1\u00a0€'
    expect(columnSumErrors(tampered)).toHaveLength(1)
  })

  it('Endergebnis = letzter gerechneter Schritt der Tabelle, Gesamtanlage aus combinedPayback', () => {
    const all = { ...CASES, ...stressCases }
    for (const [name, input] of Object.entries(all)) {
      const brief = buildCustomerBrief(input)
      const copy = customerBriefCopy(brief)
      const st = brief.steps
      if (!st) continue
      const last = st.tax?.payback ?? st.subsidy.payback ?? st.grossPayback
      expect(st.result.years, name).toBe(last.total)
      // Die letzte Ergebniszeile der Tabelle („Bezahlt nach …").
      const lastRow = copy.steps?.sections.flatMap((section) => section.rows).filter((r) => r.emphasis).at(-1)
      if (Number.isFinite(last.total)) {
        if (lastRow) expect(lastRow.values.at(-1), name).toBe(`${yearsNumber(last.total)} ${yearsNumber(last.total) === '1' ? 'Jahr' : 'Jahren'}`)
        expect(copy.result!.left.number, name).toBe(yearsNumber(last.total))
      }
      const measures = [brief.measure, brief.second].filter((m) => m !== null)
      const engine = combinedPayback(
        measures.map((m) => ({
          basis: st.subsidy.payback || st.tax ? m.netInvestmentEur : m.investmentEur,
          savingPerYear: m.savingPerYearEur,
          tax: st.tax ? m.tax : null,
        })),
        st.result.horizonYears,
      )
      // Vor Förderung und Steuer die Summe der gezeigten Beträge, sonst die gerechnete Gesamtanlage.
      const shownTotal = measures.reduce((sum, m) => sum + remainingOf(m), 0)
      const net = st.result.includes === 'none' ? shownTotal : engine.netSavingOverHorizon
      expect(st.result.netEur, name).toBe(net)
      expect(Math.abs(net - engine.netSavingOverHorizon), name).toBeLessThanOrEqual(measures.length)
      expect(st.result.years, name).toBe(engine.amortizationYears)
    }
  })

  it('Förderung nur für eine von zwei Anlagen: das Endergebnis nennt beide', () => {
    const partly = (options: Parameters<typeof withTax>[1]) =>
      customerBriefCopy(buildCustomerBrief(withTax(BOTH, options))).result!.sub
    expect(partly({ storageSubsidyEur: 0, pvSubsidyEur: 20_000 })).toMatch(
      /^mit Förderung für die PV-Anlage, für den Speicher noch offen, vor Steuer\./,
    )
    expect(
      partly({ pvYears: 20, storageYears: 10, storageSubsidyEur: 2_000, pvSubsidyEur: 0 }),
    ).toMatch(/^mit Förderung für den Speicher, für die PV-Anlage noch offen, nach Steuer\./)
  })

  it('Fall beide: der Tarif ist nie Teil der Gesamtanlage', () => {
    const both = Object.entries({ ...CASES, ...stressCases }).filter(
      ([, i]) => buildCustomerBrief(i).case === 'both',
    )
    expect(both.length).toBeGreaterThan(0)
    for (const [name, input] of both) {
      const brief = buildCustomerBrief(input)
      const sum = brief.measure!.shownSavingEur + brief.second!.shownSavingEur
      expect(brief.hero.kind === 'dual' && brief.hero.together.eur, name).toBe(sum)
      expect(brief.steps!.saving.reduce((a, v) => a + v, 0), name).toBe(sum)
    }
  })

  it('Schritt 3 nur, wenn die Steuer für ALLE Anlagen gerechnet ist; Gewerbe sagt sonst einen Satz', () => {
    const both = customerBriefCopy(buildCustomerBrief(stressCases['beide, Steuer ohne Förderung']!))
    expect(both.steps!.sections.map((s) => s.title)).toContain('Schritt 3: Danach kommt die Steuer')
    expect(both.steps!.after).toMatch(/^Stromkosten sind eine Betriebsausgabe\./)
    const onlyPv = customerBriefCopy(buildCustomerBrief(stressCases['beide, nur PV-Anlage mit Steuer']!))
    expect(onlyPv.steps!.sections.map((s) => s.title)).not.toContain('Schritt 3: Danach kommt die Steuer')
    expect(onlyPv.steps!.after).toBe('Die Steuer ist hier nicht eingerechnet.')
    expect(onlyPv.result!.sub).toMatch(/^vor Förderung und Steuer\./)
    expect(both.result!.sub).toMatch(/^nach Steuer, noch ohne Förderung\./)
    const all = customerBriefCopy(buildCustomerBrief(stressCases['beide, Förderung und Steuer']!))
    expect(all.result!.sub).toMatch(/^nach Förderung und Steuer\./)
    expect(all.footnotes.tax).toContain('Gilt, wenn der Betrieb Gewinn macht.')
    expect(all.footnotes.tax).toContain('Abschreibung 20 Jahre (PV-Anlage) und 10 Jahre (Speicher)')
  })

  it('Steuerzeilen: Bonus, Abschreibung und Mehrsteuer wie im Report, „pro Jahr" in den Beschriftungen', () => {
    const input = stressCases['beide, Förderung und Steuer']!
    const brief = buildCustomerBrief(input)
    const st = brief.steps!.tax!
    const pv = plannedPvFirstOf(input.analysis)!.taxEffect!
    expect(st.ifb[0]).toBe(Math.round(pv.ifbEffect))
    expect(st.depreciation[0]).toBe(Math.round(pv.annualDepreciationEffect))
    expect(st.profitTax[0]).toBe(-Math.round(brief.measure!.savingPerYearEur * 0.23))
    const rows = customerBriefCopy(brief).steps!.sections[2]!.rows
    expect(rows.map((r) => [r.label, r.perYear])).toEqual([
      ['Steuerbonus im 1. Jahr', false],
      ['Weniger Steuer durch Abschreibung', true],
      ['Mehr Steuer durch höheren Gewinn', true],
      ['Bezahlt nach, mit Steuer', false],
    ])
  })

  it('Unser Vorschlag: Zahlwort von zwei bis zwölf, darüber ein Vielfaches', () => {
    expect(factorPhrase(1.5)).toBe('rund zweimal so viel')
    expect(factorPhrase(8.7)).toBe('rund neunmal so viel')
    expect(factorPhrase(12.4)).toBe('rund zwölfmal so viel')
    expect(factorPhrase(12.6)).toBe('ein Vielfaches')
    const brief = buildCustomerBrief(stressCases['beide, langer Gerätename, 12,4 Jahre']!)
    const factor = brief.measure!.savingPerYearEur / brief.second!.savingPerYearEur
    const items = customerBriefCopy(brief).proposal.items.map((i) => `${i.lead} ${i.text}`)
    expect(items[0]).toBe(`PV-Anlage bauen. Sie bringt ${factorPhrase(factor)} wie der Speicher.`)
    expect(items.at(-1)).toContain(
      'Speicher danach prüfen. Mit echten Messwerten, sobald die PV-Anlage läuft.',
    )
    // Auch nach allen Schritten nicht innerhalb des Zeitraums bezahlt: „prüfen" statt „bauen".
    const dear = buildCustomerBrief(stressCases['beide, siebenstellig, negatives Ergebnis']!)
    expect(customerBriefCopy(dear).proposal.items[0]!.lead).toBe('PV-Anlage prüfen.')
    for (const [name, input] of Object.entries({ ...CASES, ...stressCases })) {
      const { length } = customerBriefCopy(buildCustomerBrief(input)).proposal.items
      expect(length, name).toBeGreaterThan(0)
      expect(length, name).toBeLessThanOrEqual(3)
    }
  })
})
