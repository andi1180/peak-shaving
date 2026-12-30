import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { createElement as h } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'

import { buildCustomerReport, type CustomerReport } from '@/lib/pdf-report/customer-report'
import { customerReportCopy, type CustomerReportCopy } from '@/lib/pdf-report/customer-report-copy'
import { CustomerReportDocument } from '@/lib/pdf-report/customer-report-document'
import { prepareBaseLetters } from '@/lib/pdf-report/fonts'
import type { PdfReportInput } from '@/lib/pdf-report/types'
// Registriert die Report-Schrift aus Dateien.
import { EMBLEM } from '@/test/customer-brief-render'

/**
 * Rendert den Bericht in Node (Eingang schon in der Anzeigebasis) und zählt die Seiten am erzeugten
 * PDF. Mit `CUSTOMER_REPORT_PDF_DIR` wird die Datei dort abgelegt (zum Ansehen).
 */
export async function renderCustomerReport(
  input: PdfReportInput,
  name: string,
): Promise<{ pdf: Buffer; pages: number; report: CustomerReport; copy: CustomerReportCopy }> {
  const report = buildCustomerReport(input)
  const copy = customerReportCopy(report)
  await prepareBaseLetters()
  const pdf = await renderToBuffer(
    h(CustomerReportDocument, { report, copy, emblem: EMBLEM }) as never,
  )
  const dir = process.env.CUSTOMER_REPORT_PDF_DIR
  if (dir) writeFileSync(path.join(dir, `${name.replace(/[^a-z0-9.-]+/gi, '_')}.pdf`), pdf)
  const pages = (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length
  return { pdf, pages, report, copy }
}
