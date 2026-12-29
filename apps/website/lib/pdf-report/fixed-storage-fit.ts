import { RECOMMENDATION_SECTION } from './content'
import type { ReportBuildContext } from './context'
import { buildReportLayout } from './layout'
import type { PageNumberSink } from './page-numbers'
import { buildReportRegistry, type ReportBaukastenRegistry } from './registry'
import type { ReportLayout } from './report-text'
import { fixedStorageWayOf } from './summary'
import type { PdfReportInput } from './types'

export type PreparedReport = {
  context: ReportBuildContext
  registry: ReportBaukastenRegistry
  layout: ReportLayout
}

const prepare = (input: PdfReportInput, context: ReportBuildContext): PreparedReport => {
  const registry = buildReportRegistry(input, context)
  return { context, registry, layout: buildReportLayout(input, context, registry) }
}

/** Seiten des Empfehlungs-Kapitels: bis zum Beginn des nächsten Kapitels. */
function recommendationPages({ pages, totalPages }: PageNumberSink): number {
  const start = pages[RECOMMENDATION_SECTION.id]
  if (start === undefined) return 0
  return Math.min(totalPages + 1, ...Object.values(pages).filter((page) => page > start)) - start
}

/**
 * Der Messdurchlauf samt Platzregel: Schiebt der Festpreis-Satz in der Empfehlung die Gerätehinweise auf
 * eine zweite Seite und zeigt ihn das Wege-Kapitel ohnehin, entfällt er. Gemessen wird immer am VOLLEN
 * Dokument — ein allein gerendertes Kapitel mit „Ü", aber ohne „U" liesse „U" für alle weiteren Durchläufe
 * ohne Zeichen im gemeinsamen Schrift-Cache von fontkit, und der Zeilenumbruch bräche mitten im Wort.
 */
export async function measureReport<P extends { sink: PageNumberSink }>(
  input: PdfReportInput,
  context: ReportBuildContext,
  measure: (report: PreparedReport) => Promise<P>,
): Promise<{ report: PreparedReport; measured: P; attempts: P[] }> {
  const report = prepare(input, context)
  const measured = await measure(report)
  const removable = context.hasWays && fixedStorageWayOf(input.analysis) !== null
  if (!removable || recommendationPages(measured.sink) < 2) return { report, measured, attempts: [measured] }
  const shorter = prepare(input, { ...context, omitFixedStorageNote: true })
  const remeasured = await measure(shorter)
  const attempts = [measured, remeasured]
  return remeasured.sink.totalPages < measured.sink.totalPages
    ? { report: shorter, measured: remeasured, attempts }
    : { report, measured, attempts }
}
