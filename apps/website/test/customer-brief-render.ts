import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { createElement as h } from 'react'
import { Font, renderToBuffer } from '@react-pdf/renderer'

import { buildCustomerBrief } from '@/lib/pdf-report/customer-brief'
import { customerBriefCopy } from '@/lib/pdf-report/customer-brief-copy'
import {
  CustomerBriefDocument,
  customerBriefLayout,
} from '@/lib/pdf-report/customer-brief-document'
import type { PdfReportInput } from '@/lib/pdf-report/types'

export const EMBLEM = path.resolve(import.meta.dirname, '../public/brand/coolin-emblem.png')
const FONT_DIR = path.resolve(import.meta.dirname, '../public/report-fonts')
Font.register({
  family: 'Inter',
  fonts: [
    { src: `${FONT_DIR}/Inter-Regular.woff`, fontWeight: 400 },
    { src: `${FONT_DIR}/Inter-SemiBold.woff`, fontWeight: 600 },
    { src: `${FONT_DIR}/Inter-Bold.woff`, fontWeight: 700 },
  ],
})
Font.registerHyphenationCallback((word) => [word])

/**
 * Rendert die Kurzfassung in Node (Eingang schon in der Anzeigebasis) und zählt die Seiten am
 * erzeugten PDF. Mit `CUSTOMER_BRIEF_PDF_DIR` wird die Datei dort abgelegt (zum Ansehen).
 */
export async function renderCustomerBrief(
  input: PdfReportInput,
  name: string,
): Promise<{ pdf: Buffer; pages: number; layoutPages: number }> {
  const brief = buildCustomerBrief(input)
  const copy = customerBriefCopy(brief)
  const layout = customerBriefLayout(brief, copy)
  const pdf = await renderToBuffer(h(CustomerBriefDocument, { brief, copy, layout, emblem: EMBLEM }) as never)
  const dir = process.env.CUSTOMER_BRIEF_PDF_DIR
  if (dir) writeFileSync(path.join(dir, `${name.replace(/[^a-z0-9.-]+/gi, '_')}.pdf`), pdf)
  const pages = (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length
  return { pdf, pages, layoutPages: layout.pages.length }
}
