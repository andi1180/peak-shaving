import type { PdfReportAnalysis, PdfReportInput } from './types'

/**
 * Spitzenkappung mit geplanter PV im Modus `measured_peaks`: alle Spitzen des Ergebnisses stammen aus
 * dem gemessenen Lastgang, die Energie aus dem Lastgang nach PV-Abzug.
 */
export function peaksAreMeasured(analysis: PdfReportAnalysis): boolean {
  return analysis.assumptions.estimatedPvPeakMode === 'measured_peaks'
}

/** Der Lastgang, aus dem der Report Spitzen zeigt — ohne den Modus der gerechnete Lastgang selbst. */
export function peakLoadProfileOf(
  input: Pick<PdfReportInput, 'loadProfile' | 'measuredLoadProfile'>,
): PdfReportInput['loadProfile'] {
  return input.measuredLoadProfile ?? input.loadProfile
}
