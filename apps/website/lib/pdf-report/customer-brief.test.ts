import { describe, expect, it } from 'vitest'
import { calculateTaxEffectForBasis, combinedPayback } from 'engine'

import {
  editRecommended,
  EXECUTIVE_SUMMARY_CASES,
  PLANNED_PV_SUMMARY_CASES,
} from '@/test/executive-summary-cases'
import { renderCustomerBrief } from '@/test/customer-brief-render'
import { buildCustomerBrief, splitHeroApplies, type CustomerBrief } from './customer-brief'
import {
  briefEur,
  customerBriefCopy,
  customerBriefTexts,
  factorPhrase,
  yearsDative,
  yearsNumber,
} from './customer-brief-copy'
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
    same(
      'Jahreswert PV',
      brief.tiles?.savingEur ?? (brief.hero.kind === 'saving' ? brief.hero.eur : null),
      pv.valueEur,
    )
    if (pvMeasure) {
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
    if (brief.case === 'storage') {
      for (const part of brief.ring?.parts ?? []) {
        if (part.key === 'control') same('Ring günstig laden', part.eur, headline.ladesteuerungEur)
        if (part.key === 'peak') same('Ring Spitzen', part.eur, headline.spitzenEur)
      }
    }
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
  if (brief.ring?.title === 'who') {
    const pv = plannedPvFirstOf(a)!
    same(
      'Ring Solaranlage',
      brief.ring.parts.find((p) => p.key === 'pv')!.eur,
      // Fall beide: der ungerundete Jahreswert, mit dem auch die Gesamtanlage rechnet.
      brief.case === 'both' ? pv.rawValueEur : pv.valueEur,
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
        both: ['dual'],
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
      expect(pages, 'gerenderte Seiten = geplante Seiten').toBe(layoutPages)
      // Beide: genau drei Seiten; Solaranlage mit Rechnung: zwei; Speicher: höchstens drei.
      const expected = { both: [3], pv: brief.measure ? [2] : [1, 2], storage: [2, 3], tariff: [1, 2], none: [1, 2] }
      expect(expected[brief.case], name).toContain(layoutPages)
      // Keine Seite endet unter zwei Dritteln, ausser die Kurzfassung hat nur eine.
      const copy = customerBriefCopy(brief)
      const fill = customerBriefPageFill(brief, copy, customerBriefLayout(brief, copy))
      if (fill.length >= 2 && (brief.case !== 'pv' || brief.measure)) {
        for (const f of fill) expect(f, `${name}: Seite gefüllt`).toBeGreaterThanOrEqual(2 / 3)
      }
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
    const [name, input] = withNote[0]!
    const note = (i: PdfReportInput) => customerBriefCopy(buildCustomerBrief(i)).steps!.sections[1]!.note
    expect(note(input), name).toBeNull()
    expect(note({ ...input, subsidyNote: 'Zuschuss möglich.' })).toBe('Zuschuss möglich.')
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
      chapters: { pv: copy.chapters.pv, storage: null, total: null },
      secondTiles: null,
      secondPayback: null,
      peaks: null,
      ring: null,
      ringSentence: null,
      storageAside: null,
      outlook: null,
      advice: null,
      priceTable: null,
      steps: null,
      result: null,
      footnotes: { page1: [], page2: [], page3: [] },
    }).body.split(amount).length - 1

  it('der Tarifbetrag steht auf Seite 1 nie doppelt', () => {
    const control = customerBriefCopy(buildCustomerBrief(storageCases[0]![1]))
    expect(
      pageOneCount({ ...control, tariffLine: 'rund 8.000 € und 8.000 €' }, '8.000 €'),
    ).toBeGreaterThanOrEqual(2)
    for (const [name, input] of Object.entries(CASES)) {
      const brief = buildCustomerBrief(input)
      if (brief.case !== 'storage' && brief.case !== 'pv' && brief.case !== 'both') continue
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

  /** Werte einer Tabellenzeile als Zahlen („+5.986 €", „−2.000 €", „bis zu 3.118 €"); `null` für „noch offen". */
  const amountsOf = (values: string[]) =>
    values.map((v) => {
      const m = /([+−-]?)([\d.]+) €/.exec(v)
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
    'beide, nur Solaranlage mit Steuer': withTax(BOTH, { pvYears: 20, storageYears: null, storageSubsidyEur: 0 }),
    // 15 Jahre Betrachtung: sonst rechnet sich ein Speicher mit 12,4 Jahren nicht und der Fall wäre „nur Solaranlage".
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
  }, 30_000)

  it('Grenzfälle: „frühestens 12,4 Jahren", negatives Endergebnis ohne Schönreden', () => {
    const long = customerBriefCopy(buildCustomerBrief(stressCases['beide, langer Gerätename, 12,4 Jahre']!))
    expect(long.hero.dual!.right).toMatchObject({ label: 'ist bezahlt nach frühestens', number: '12,4' })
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
    tampered.steps!.sections[0]!.rows[0]!.values[2] = '1 €'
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
      const lastRow = copy.steps!.sections.flatMap((section) => section.rows).filter((r) => r.emphasis).at(-1)!
      if (Number.isFinite(last.total)) {
        expect(lastRow.values.at(-1), name).toBe(`${yearsNumber(last.total)} ${yearsNumber(last.total) === '1' ? 'Jahr' : 'Jahren'}`)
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
      expect(st.result.netEur, name).toBe(engine.netSavingOverHorizon)
      expect(st.result.years, name).toBe(engine.amortizationYears)
    }
  })

  it('Fall beide: Tarifersparnis nie in Gesamtanlage oder Ring (Positivkontrolle: mit Tarif fiele es auf)', () => {
    const both = Object.entries({ ...CASES, ...stressCases }).filter(
      ([, i]) => buildCustomerBrief(i).case === 'both',
    )
    expect(both.length).toBeGreaterThan(0)
    const check = (brief: CustomerBrief) => {
      const allowed = brief.ring!.parts.every((p) => p.key === 'pv' || p.key === 'storage')
      const sum = brief.measure!.savingPerYearEur + brief.second!.savingPerYearEur
      return allowed && Math.abs(brief.ring!.totalEur - sum) < 1e-6 &&
        brief.steps!.saving.reduce((a, v) => a + v, 0) ===
          Math.round(brief.measure!.savingPerYearEur) + Math.round(brief.second!.savingPerYearEur)
    }
    for (const [name, input] of both) {
      const brief = buildCustomerBrief(input)
      expect(brief.tariffLine !== null || brief.hero.kind === 'dual', name).toBe(true)
      expect(check(brief), name).toBe(true)
    }
    const brief = buildCustomerBrief(both[0]![1])
    const tampered = structuredClone(brief)
    tampered.ring!.parts.push({ key: 'switch', eur: 1000 })
    tampered.ring!.totalEur += 1000
    expect(check(tampered)).toBe(false)
  })

  it('Schritt 3 nur, wenn die Steuer für ALLE Anlagen gerechnet ist; Gewerbe sagt sonst einen Satz', () => {
    const both = customerBriefCopy(buildCustomerBrief(stressCases['beide, Steuer ohne Förderung']!))
    expect(both.steps!.sections.map((s) => s.title)).toContain('Schritt 3: Danach kommt die Steuer')
    expect(both.steps!.after).toMatch(/^Stromkosten sind eine Betriebsausgabe\./)
    const onlyPv = customerBriefCopy(buildCustomerBrief(stressCases['beide, nur Solaranlage mit Steuer']!))
    expect(onlyPv.steps!.sections.map((s) => s.title)).not.toContain('Schritt 3: Danach kommt die Steuer')
    expect(onlyPv.steps!.after).toBe('Die Steuer ist hier nicht eingerechnet.')
    expect(onlyPv.result!.sub).toMatch(/^vor Förderung und Steuer\./)
    expect(both.result!.sub).toMatch(/^nach Steuer, noch ohne Förderung\./)
    const all = customerBriefCopy(buildCustomerBrief(stressCases['beide, Förderung und Steuer']!))
    expect(all.result!.sub).toMatch(/^nach Förderung und Steuer\./)
    expect(all.footnotes.page3.join(' ')).toContain('Gilt, wenn der Betrieb Gewinn macht.')
    expect(all.footnotes.page3.join(' ')).toContain('Abschreibung 20 Jahre (Solaranlage) und 10 Jahre (Speicher)')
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

  it('Unser Rat: Zahlwort von zwei bis zwölf, darüber ein Vielfaches', () => {
    expect(factorPhrase(1.5)).toBe('rund zweimal so viel')
    expect(factorPhrase(8.7)).toBe('rund neunmal so viel')
    expect(factorPhrase(12.4)).toBe('rund zwölfmal so viel')
    expect(factorPhrase(12.6)).toBe('ein Vielfaches')
    const brief = buildCustomerBrief(stressCases['beide, langer Gerätename, 12,4 Jahre']!)
    const advice = customerBriefCopy(brief).advice!
    const factor = brief.measure!.savingPerYearEur / brief.second!.savingPerYearEur
    expect(advice.text).toContain(`Zuerst die Solaranlage bauen, sie bringt ${factorPhrase(factor)}.`)
    expect(advice.text).toContain('Den Speicher danach mit echten Messwerten neu prüfen.')
  })
})
