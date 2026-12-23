import { describe, expect, it } from 'vitest'

import { EXECUTIVE_SUMMARY_CASES, PLANNED_PV_SUMMARY_CASES } from '@/test/executive-summary-cases'
import { renderCustomerBrief } from '@/test/customer-brief-render'
import { buildCustomerBrief, type CustomerBrief } from './customer-brief'
import { briefEur, customerBriefCopy, customerBriefTexts, yearsDative } from './customer-brief-copy'
import { paybackChartOf } from './customer-brief-document'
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
        storage: ['payback'],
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
    },
    30_000,
  )

  it('Gleichheit: ein verfälschter Wert fällt auf (Positivkontrolle)', () => {
    const input = Object.values(CASES).find((c) => buildCustomerBrief(c).case === 'storage')!
    const brief = buildCustomerBrief(input)
    expect(brief.case).toBe('storage')
    const tampered = structuredClone(brief)
    tampered.measure!.paybackYears += 0.05
    tampered.payback!.points.at(-1)!.eur += 1
    expect(mismatches(input, tampered)).toHaveLength(2)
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
