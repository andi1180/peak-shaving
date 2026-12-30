import { pdf } from '@react-pdf/renderer'

import { buildCustomerReport } from './customer-report'
import { customerReportCopy } from './customer-report-copy'
import { CustomerReportDocument } from './customer-report-document'
import { prepareBaseLetters, registerReportFonts } from './fonts'
import { reportInputForDisplay } from './price-display'
import type { PdfReportInput } from './types'

/**
 * Den Bericht erzeugen. Zieht `@react-pdf/renderer` statisch und darf deshalb — wie `render.tsx` —
 * nur dynamisch importiert werden. Ein Durchlauf: die Seitenliste steht vor dem Rendern fest.
 */
export async function renderCustomerReportPdf(
  rawInput: PdfReportInput,
): Promise<{ blob: Blob; totalPages: number }> {
  const input = reportInputForDisplay(rawInput)
  registerReportFonts()
  await prepareBaseLetters()
  const report = buildCustomerReport(input)
  const blob = await pdf(
    <CustomerReportDocument report={report} copy={customerReportCopy(report)} />,
  ).toBlob()
  return { blob, totalPages: report.pages.length }
}
