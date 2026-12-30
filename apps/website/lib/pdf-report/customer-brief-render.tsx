import { pdf } from '@react-pdf/renderer'

import { buildCustomerBrief } from './customer-brief'
import { customerBriefCopy } from './customer-brief-copy'
import { CustomerBriefDocument, customerBriefLayout } from './customer-brief-document'
import { prepareBaseLetters, registerReportFonts } from './fonts'
import { reportInputForDisplay } from './price-display'
import type { PdfReportInput } from './types'

/**
 * Die Kurzfassung erzeugen. Zieht `@react-pdf/renderer` statisch und darf deshalb — wie `render.tsx`
 * — nur dynamisch importiert werden (`download.ts`). Ein Durchlauf: die Kurzfassung hat keine
 * Seitenverweise, und die Seitenaufteilung steht vor dem Rendern fest.
 */
export async function renderCustomerBriefPdf(
  rawInput: PdfReportInput,
): Promise<{ blob: Blob; totalPages: number }> {
  const input = reportInputForDisplay(rawInput)
  registerReportFonts()
  await prepareBaseLetters()
  const brief = buildCustomerBrief(input)
  const copy = customerBriefCopy(brief)
  const layout = customerBriefLayout(brief, copy)
  const blob = await pdf(
    <CustomerBriefDocument brief={brief} copy={copy} layout={layout} />,
  ).toBlob()
  return { blob, totalPages: layout.pages.length }
}
