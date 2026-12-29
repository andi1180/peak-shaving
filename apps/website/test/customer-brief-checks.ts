import { buildCustomerBrief, type CustomerBrief } from '@/lib/pdf-report/customer-brief'
import type { CustomerBriefCopy } from '@/lib/pdf-report/customer-brief-copy'
import { buildExecutiveSummary } from '@/lib/pdf-report/executive-summary'
import { COST_TOLERANCE_EUR, type ReportCosts } from '@/lib/pdf-report/report-costs'
import type { PdfReportInput } from '@/lib/pdf-report/types'

/** Prüfungen der Kurzfassung, die Unit-Tests und Report-Snapshots gemeinsam benutzen. */

/** Der Wasserfall trifft die Wege des Reports, der Ring den Start (ungerundet auf 1,50 €). */
export function costInvariantErrors(
  input: PdfReportInput,
  costs: ReportCosts = buildCustomerBrief(input).costs,
): string[] {
  const s = buildExecutiveSummary(input)
  const errors: string[] = []
  const near = (label: string, a: number, b: number) => {
    if (Math.abs(a - b) > COST_TOLERANCE_EUR) errors.push(`${label}: ${a} ≠ ${b}`)
  }
  const { waterfall: w, composition: c } = costs
  if (w) {
    const fee = costs.peakFeeIncluded ? costs.peakFeeEur : 0
    const base = s.ownContract ? 'comparison' : 'today'
    // Ein vorhandener Speicher ist keine Anschaffung: sein Weg zählt mit.
    const existing = s.variant === 'bestandsspeicher'
    const without = s.ways.filter(
      (way) =>
        way.id === base ||
        way.id === 'comparison' ||
        way.id === 'spot' ||
        (existing && way.id === 'spot-storage'),
    )
    const levelAfter = (last: string[]) =>
      w.stages
        .filter((stage) => last.includes(stage.id))
        .reduce((rest, stage) => rest - stage.eur, w.startEur)
    near(
      'Stand nach der PV-Stufe',
      levelAfter(['contract', 'pv']),
      s.ways.find((way) => way.id === base)!.costPerYearEur + fee,
    )
    near(
      'Stand nach dem Tarifwechsel',
      levelAfter(['contract', 'pv', 'tariff']),
      Math.min(...without.map((way) => way.costPerYearEur)) + fee,
    )
  }
  if (c) {
    near('Summe der Teile', c.totalEur, w?.startEur ?? costs.bars?.bars[0]!.shownEur ?? c.totalEur)
  }
  return errors
}

const eurosOf = (text: string) =>
  [...text.matchAll(/([−+]?)([\d.]+)\u00a0€/g)].map((m) => Number(m[2]!.replace(/\./g, '')))

/**
 * Jede gezeigte Summe ist die Summe der gezeigten Zahlen, und ein Betrag, der mehrfach vorkommt,
 * steht überall gleich da — gelesen aus den fertigen Texten.
 */
export function shownAmountErrors(brief: CustomerBrief, copy: CustomerBriefCopy): string[] {
  const errors: string[] = []
  const same = (label: string, values: (number | undefined)[]) => {
    const shown = values.filter((v): v is number => v !== undefined)
    if (new Set(shown).size > 1) errors.push(`${label}: ${shown.join(' / ')}`)
  }
  const euro = (text: string | undefined) => (text === undefined ? undefined : eurosOf(text)[0])
  const columns = copy.costs?.waterfall ?? []
  const column = (id: string) => columns.find((c) => c.id === id)
  const signed = (text: string) => (text.startsWith('−') ? -1 : 1) * eurosOf(text)[0]!

  if (columns.length > 0) {
    const [start, ...rest] = columns
    const end = rest.pop()!
    const sum = rest.reduce((level, c) => level + signed(c.amount), signed(start!.amount))
    same('Endwert des Wasserfalls', [sum, signed(end.amount)])
  }
  if (copy.composition) {
    const parts = copy.composition.legend.reduce((sum, part) => sum + eurosOf(part.amount)[0]!, 0)
    const feedIn = brief.costs.composition!.feedInShownEur
    same('Zusammensetzung', [parts + feedIn, euro(copy.composition.total)])
    same('Heute', [
      euro(copy.composition.total),
      euro(column('today')?.amount),
      euro(copy.costs?.bars?.[0]?.amount),
    ])
  }

  const steps = copy.steps
  const cells = (label: string, i: number) =>
    euro(steps?.sections[0]!.rows.find((r) => r.label === label)?.values[i])
  const kinds = [brief.measure, brief.second].flatMap((m) => (m ? [m.kind] : []))
  const ring = (key: string) => euro(copy.ring?.legend.find((l) => l.key === key)?.amount)
  kinds.forEach((kind, i) => {
    const plant = copy.plants[i]!
    same(`Investition ${kind}`, [
      euro(plant.figures[0]!.value),
      euro(column(kind)?.sub),
      euro(plant.payback?.startAmount),
      cells('Investition', i),
    ])
    same(`Ersparnis ${kind}`, [
      euro(plant.figures[1]!.value),
      euro(column(kind)?.amount),
      ring(kind),
      cells('Ersparnis pro Jahr', i),
      brief.hero.kind === 'payback' ? brief.hero.savingEur : undefined,
    ])
  })
  if (brief.hero.kind === 'dual') {
    same('Zusammen', [
      brief.hero.together.eur,
      euro(copy.plants[0]!.figures[1]!.value)! + euro(copy.plants[1]!.figures[1]!.value)!,
      euro(copy.ring?.total),
      cells('Ersparnis pro Jahr', 2),
    ])
  }
  if (brief.hero.kind === 'split') {
    same('Tarif und Speicher', [
      brief.hero.totalEur,
      euro(column('tariff')?.amount)! + euro(column('storage')?.amount)!,
    ])
  }
  if (brief.hero.kind === 'tariff') same('Tarif', [brief.hero.eur, euro(column('tariff')?.amount)])
  if (brief.hero.kind === 'pv-open') same('PV-Anlage', [brief.hero.savingEur, euro(column('pv')?.amount)])
  if (copy.totalPayback && copy.result && brief.totalPayback!.years === brief.horizonYears) {
    same('Endergebnis', [euro(copy.totalPayback.endAmount), euro(copy.result.right.amount)])
  }
  return errors
}
