import { describe, expect, it } from 'vitest'
import { calculateTaxEffectForBasis } from 'engine'

import { EXECUTIVE_SUMMARY_CASES, PLANNED_PV_SUMMARY_CASES } from '@/test/executive-summary-cases'
import { renderCustomerBrief } from '@/test/customer-brief-render'
import { buildCustomerBrief, splitHeroApplies, type CustomerBrief } from './customer-brief'
import { briefEur, customerBriefCopy, customerBriefTexts, yearsDative } from './customer-brief-copy'
import { paybackChartOf } from './customer-brief-charts'
import { customerBriefLayout, customerBriefPageFill } from './customer-brief-document'
import { buildExecutiveSummary } from './executive-summary'
import { headlineStorageOf, taxEffectOf } from './headline-storage'
import { plannedPvFirstOf } from './planned-pv'
import { recommendedEntryOf } from './summary'
import type { PdfReportInput } from './types'

const CASES: Record<string, PdfReportInput> = {
  ...EXECUTIVE_SUMMARY_CASES,
  ...PLANNED_PV_SUMMARY_CASES,
}

/** Abweichungen der Kurzfassung von den ungerundeten Zahlen des vollen Reports. */
function mismatches(input: PdfReportInput, brief: CustomerBrief): string[] {
  const out: string[] = []
  const same = (label: string, a: number | null | undefined, b: number | null | undefined) => {
    if (a == null || b == null ? a != b : Math.abs(a - b) > 1e-6) out.push(`${label}: ${a} ≠ ${b}`)
  }
  const a = input.analysis
  const summary = buildExecutiveSummary(input)
  const m = brief.measure
  if (brief.case === 'pv') {
    const pv = plannedPvFirstOf(a)!
    same(
      'Jahreswert PV',
      brief.tiles?.savingEur ?? (brief.hero.kind === 'saving' ? brief.hero.eur : null),
      pv.valueEur,
    )
    if (m) {
      same('Rückzahlzeit PV', m.paybackYears, pv.amortizationYears)
      same('Investition PV', m.netInvestmentEur, pv.netInvestmentEur)
      same(
        'Steuer PV',
        brief.incentives?.afterTaxYears ?? null,
        brief.privat ? null : (pv.taxEffect?.amortizationYearsAfterTax ?? null),
      )
      same(
        'Steuerbonus PV',
        brief.incentives?.ifb?.eur ?? null,
        !brief.privat && pv.taxEffect?.ifbEffect ? pv.taxEffect.ifbEffect : null,
      )
    }
  }
  const entry = recommendedEntryOf(a)
  if (brief.case === 'storage' && m && entry) {
    const headline = headlineStorageOf(a, entry, input)
    same('Rückzahlzeit Speicher', m.paybackYears, headline.amortizationYears)
    same('Jahreswert Speicher', m.savingPerYearEur, headline.savingPerYearEur)
    same('Investition Speicher', m.netInvestmentEur, entry.netInvestment)
    const tax = taxEffectOf(a, entry, headline)
    same(
      'Steuer Speicher',
      brief.incentives?.afterTaxYears ?? null,
      brief.privat || !tax ? null : tax.amortizationYearsAfterTax,
    )
    for (const part of brief.ring?.parts ?? []) {
      if (part.key === 'control') same('Ring günstig laden', part.eur, headline.ladesteuerungEur)
      if (part.key === 'peak') same('Ring Spitzen', part.eur, headline.spitzenEur)
    }
  }
  if (m && brief.payback && brief.payback.years === m.horizonYears) {
    same('Endwert', brief.payback.points.at(-1)!.eur, m.netOverHorizonEur)
  }
  if (brief.ring?.title === 'who') {
    same(
      'Ring Solaranlage',
      brief.ring.parts.find((p) => p.key === 'pv')!.eur,
      plannedPvFirstOf(a)!.valueEur,
    )
    same(
      'Ring Speicher',
      brief.ring.parts.find((p) => p.key === 'storage')!.eur,
      summary.storage!.savingPerYearEur,
    )
  }
  if (brief.case === 'tariff' && brief.hero.kind === 'saving') {
    same(
      'Tarifersparnis',
      brief.hero.eur,
      summary.simple
        ? summary.simple.switchSavingEur
        : summary.stages.find((s) => s.id === 'ohne-anschaffung')!.savingPerYearEur,
    )
  }
  return out
}

describe('Kurzfassung für den Kunden', () => {
  it.each(Object.keys(CASES))(
    '%s: eine Hauptaussage, Stromspitzen, 1–2 Seiten, Zahlen wie im Report',
    async (name) => {
      const input = CASES[name]!
      const brief = buildCustomerBrief(input)
      const kinds = {
        pv: ['payback', 'saving'],
        storage: ['payback', 'split'],
        tariff: ['saving'],
        none: ['none'],
      }
      expect(kinds[brief.case]).toContain(brief.hero.kind)
      expect(brief.peaks?.dailyPeaks.length, name).toBeGreaterThan(0)
      if (brief.ring) expect(brief.ring.parts.length).toBeGreaterThanOrEqual(2)
      expect(mismatches(input, brief)).toEqual([])
      const { pages, layoutPages } = await renderCustomerBrief(input, name)
      expect([1, 2]).toContain(layoutPages)
      expect(pages, 'gerenderte Seiten = geplante Seiten').toBe(layoutPages)
      // Keine Seite endet unter zwei Dritteln, ausser die Kurzfassung hat nur eine.
      const copy = customerBriefCopy(brief)
      const fill = customerBriefPageFill(brief, copy, customerBriefLayout(brief, copy))
      if (fill.length === 2 && brief.case !== 'pv') {
        for (const f of fill) expect(f, `${name}: Seite gefüllt`).toBeGreaterThanOrEqual(2 / 3)
      }
    },
    30_000,
  )

  // 120 Zeichen ohne Schlusspunkt — die Obergrenze des Formulars.
  const NOTE_120 =
    'Für den Speicher ist ein Zuschuss aus der Landesförderung möglich, der Antrag muss vor der ' +
    'Bestellung beim Land eingehen'
  const withNote = Object.entries(CASES).filter(([, i]) => buildCustomerBrief(i).incentives !== null)

  it.each(withNote.map(([name]) => name))(
    '%s mit Förderhinweis (120 Zeichen): wörtlich mit Punkt, weiter 1–2 Seiten',
    async (name) => {
      expect(NOTE_120).toHaveLength(120)
      const input = { ...CASES[name]!, subsidyNote: NOTE_120 }
      const brief = buildCustomerBrief(input)
      const i = customerBriefCopy(brief).incentives!
      const texts = i.slim ? [i.slim.text] : i.cards.filter((c) => c.label === 'Förderung').map((c) => c.text)
      expect(texts).toHaveLength(1)
      const expected = i.slim
        ? `${NOTE_120}. ${customerBriefCopy(buildCustomerBrief(CASES[name]!)).incentives!.slim!.text}`
        : brief.incentives!.subsidyEur !== null
          ? `Ist schon eingerechnet. ${NOTE_120}.`
          : `${NOTE_120}. Noch nicht eingerechnet.`
      expect(texts[0]).toBe(expected)
      const { pages, layoutPages } = await renderCustomerBrief(input, `note120-${name}`)
      expect([1, 2]).toContain(layoutPages)
      expect(pages).toBe(layoutPages)
    },
    30_000,
  )

  /** Ein Gewerbe-Speicherfall mit Steuerwirkung — drei Karten, die Förderkarte so schmal wie möglich. */
  function withStorageTax(input: PdfReportInput, subsidyEur: number): PdfReportInput {
    const tax = { taxRatePercent: 23, investitionsfreibetragPercent: 15, depreciationYears: 10 }
    const a = input.analysis
    const perBattery = a.perBattery.map((e) => {
      const subsidyAmount = Math.min(subsidyEur, e.totalInvestment)
      const netInvestment = e.totalInvestment - subsidyAmount
      return {
        ...e,
        subsidyAmount,
        netInvestment,
        taxEffectsIncluded: true,
        taxEffect: calculateTaxEffectForBasis(netInvestment, e.totalSavingPerYear, a.assumptions.horizonYears, tax),
      }
    })
    return { ...input, analysis: { ...a, perBattery, assumptions: { ...a.assumptions, tax } } }
  }

  it.each([
    ['noch offen', 0],
    ['mit Förderung', 2000],
  ] as const)('drei Karten (%s) mit 120 Zeichen: gleiche Zeile, weiter 1–2 Seiten', async (label, subsidy) => {
    const input = { ...withStorageTax(CASES['messzeitraum']!, subsidy), subsidyNote: NOTE_120 }
    const brief = buildCustomerBrief(input)
    const i = customerBriefCopy(brief).incentives!
    expect(i.cards.map((c) => c.label)).toEqual(['Förderung', 'Steuerbonus im 1. Jahr', 'Abschreibung pro Jahr'])
    expect(i.cards[0]!.text).toContain(NOTE_120)
    const { pages, layoutPages } = await renderCustomerBrief(input, `note120-drei-karten-${label}`)
    expect([1, 2]).toContain(layoutPages)
    expect(pages).toBe(layoutPages)
  }, 30_000)

  it('Förderhinweis: ohne Hinweis bleibt der Standardtext, ein Schlusspunkt wird nicht verdoppelt', () => {
    const [name, input] = withNote[0]!
    const plain = customerBriefCopy(buildCustomerBrief(input)).incentives!
    const dotted = customerBriefCopy(buildCustomerBrief({ ...input, subsidyNote: 'Zuschuss möglich.' }))
      .incentives!
    const text = (c: typeof plain) => c.slim?.text ?? c.cards.find((x) => x.label === 'Förderung')!.text
    expect(text(plain), name).not.toContain('Zuschuss')
    expect(text(dotted)).toContain('Zuschuss möglich.')
    expect(text(dotted)).not.toContain('möglich..')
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

  /** Die Fälle mit vollem Speicherfall (Stufe „ohne Anschaffung" als Jahreswert). */
  const storageCases = Object.entries(CASES).filter(([, input]) => {
    const brief = buildCustomerBrief(input)
    return brief.case === 'storage' && !buildExecutiveSummary(input).simple
  })

  it('geteilter Kasten genau dann, wenn der Tarifwechsel mindestens so viel bringt wie der Speicher', () => {
    const [, input] = storageCases.find(([, i]) => buildCustomerBrief(i).hero.kind === 'split')!
    const s = buildExecutiveSummary(input)
    const brief = buildCustomerBrief(input)
    const storage = brief.measure!.savingPerYearEur
    const withStage = (eur: number) => ({
      ...s,
      stages: s.stages.map((st) =>
        st.id === 'ohne-anschaffung' ? { ...st, savingPerYearEur: eur } : st,
      ),
    })
    expect(splitHeroApplies('storage', withStage(storage + 1), brief.measure)).toBe(true)
    expect(splitHeroApplies('storage', withStage(storage), brief.measure)).toBe(true)
    expect(splitHeroApplies('storage', withStage(storage - 1), brief.measure)).toBe(false)
    // Positivkontrolle: als einfache Fassung (Tarif über N Tage) nie geteilt.
    expect(
      splitHeroApplies(
        'storage',
        { ...withStage(storage + 1), simple: s.simple ?? ({} as never) },
        brief.measure,
      ),
    ).toBe(false)
  })

  it.each(storageCases.map(([name]) => name))(
    '%s: Gesamtersparnis, Ring und Stromkosten passen zur Vorderseite',
    (name) => {
      const input = CASES[name]!
      const s = buildExecutiveSummary(input)
      const brief = buildCustomerBrief(input)
      const stage = s.stages.find((st) => st.id === 'ohne-anschaffung')?.savingPerYearEur ?? 0
      if (brief.hero.kind === 'split') {
        expect(brief.hero.totalEur).toBe(s.header.savingPerYearEur)
        expect(Math.abs(brief.ring!.totalEur - s.header.savingPerYearEur)).toBeLessThanOrEqual(1)
      }
      if (stage > 0) {
        // Heute (bzw. neuer Vertragspreis) − Tarif ohne Speicher = Tarifanteil im Ring, auf 1 € genau.
        expect(brief.costs, `${name}: Stromkosten fehlen`).not.toBeNull()
        const [from, to] = brief.costs!.bars
        const ringSwitch = brief.ring?.parts.find((p) => p.key === 'switch')?.eur ?? stage
        expect(Math.abs(from!.eur - to!.eur - ringSwitch)).toBeLessThanOrEqual(1)
      }
    },
  )

  /** Wie oft ein Betrag in den Texten von Seite 1 vorkommt. */
  const pageOneCount = (copy: ReturnType<typeof customerBriefCopy>, amount: string) =>
    customerBriefTexts({
      ...copy,
      peaks: null,
      ring: null,
      ringSentence: null,
      storageAside: null,
      outlook: null,
      incentives: null,
      footnotes: { page1: [], page2: [] },
    }).body.split(amount).length - 1

  it('der Tarifbetrag steht auf Seite 1 nie doppelt', () => {
    const control = customerBriefCopy(buildCustomerBrief(storageCases[0]![1]))
    expect(
      pageOneCount({ ...control, tariffLine: 'rund 8.000 € und 8.000 €' }, '8.000 €'),
    ).toBeGreaterThanOrEqual(2)
    for (const [name, input] of Object.entries(CASES)) {
      const brief = buildCustomerBrief(input)
      if (brief.case !== 'storage' && brief.case !== 'pv') continue
      const s = buildExecutiveSummary(input)
      const tariff = s.simple
        ? (s.simple.switchSavingEur ?? 0)
        : (s.stages.find((st) => st.id === 'ohne-anschaffung')?.savingPerYearEur ?? 0)
      if (!(tariff > 0)) continue
      expect(pageOneCount(customerBriefCopy(brief), briefEur(tariff)), name).toBeLessThanOrEqual(1)
    }
  })

  it('der Gerätename steht vollständig in der Investitionskachel', () => {
    const named = Object.entries(CASES).filter(([, i]) => buildCustomerBrief(i).measure?.device)
    expect(named.length).toBeGreaterThan(0)
    for (const [name, input] of named) {
      const brief = buildCustomerBrief(input)
      const lines = customerBriefCopy(brief).tiles!.invest.sub
      expect(lines, name).toContain(brief.measure!.device!.name)
      expect(lines.join(' '), name).not.toContain('…')
    }
    // Positivkontrolle: ein gekürzter Name fiele auf.
    expect(['Speicher mit 29,2 kWh', 'Kostal & Dyness…']).not.toContain(
      'Kostal & Dyness Retrofit S',
    )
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
  it('kein Fachbegriff im Text, „Leistungspreis" nur in der Fussnote', () => {
    expect(FORBIDDEN.test('der Leistungspreis')).toBe(true)
    for (const [name, input] of Object.entries(CASES)) {
      const { body, footnotes } = customerBriefTexts(customerBriefCopy(buildCustomerBrief(input)))
      expect(body.match(FORBIDDEN), name).toBeNull()
      expect(footnotes.replace(/Leistungspreis/g, '').match(FORBIDDEN), name).toBeNull()
    }
  })

  it('Rundung und Jahre', () => {
    expect(briefEur(27_149)).toBe('27.100 €')
    expect(briefEur(984)).toBe('980 €')
    expect(briefEur(-173_500)).toBe('−173.500 €')
    expect(yearsDative(1.04)).toBe('1 Jahr')
    expect(yearsDative(6.43)).toBe('6,4 Jahren')
  })

  it.each([
    ['20 Balken, bezahlt kurz vor dem Ende', 20, 17.8],
    ['bezahlt fast sofort', 10, 0.2],
    ['bezahlt genau am Ende', 10, 9.97],
    ['15 Balken', 15, 13.2],
  ])('Rückfluss %s: keine Beschriftung überdeckt eine andere', (_, years, payback) => {
    const net = 100_000
    const saving = net / payback
    const points = Array.from({ length: years + 1 }, (_, year) => ({
      year,
      eur: -net + year * saving,
    }))
    const labels = points.map((p) =>
      p.year === 0 ? 'Start' : p.year === years ? `${years} Jahre` : String(p.year),
    )
    const l = paybackChartOf(
      points,
      payback,
      {
        startAmount: '−100.000 €',
        endAmount: '+12.345.700 €',
        paid: 'bezahlt',
        yearLabels: labels,
      },
      511,
      150,
    )
    const texts = l.labels.map((label) => label.text)
    expect(texts).toEqual(expect.arrayContaining(['−100.000 €', '+12.345.700 €', 'bezahlt']))
    for (const [i, a] of l.labels.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0)
      expect(a.x + a.w).toBeLessThanOrEqual(511 + 0.01)
      for (const b of l.labels.slice(i + 1)) {
        const apart =
          a.x + a.w <= b.x ||
          b.x + b.w <= a.x ||
          a.y + a.size * 1.2 <= b.y ||
          b.y + b.size * 1.2 <= a.y
        expect(apart, `${a.text} / ${b.text}`).toBe(true)
      }
    }
  })
})
