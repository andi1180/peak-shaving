import { analysisForDisplay, vatFactor } from 'shared'
import { analysisWithOwnContract } from '@/lib/own-contract'
import { costsIncludePlannedPv } from '@/lib/report-copy'
import { analysisWithStorageEconomics } from '@/lib/storage-economics'
import type { PdfReportInput } from './types'

/**
 * H3 — der Report-Eingang in seiner Anzeigebasis: Ergebnis und Katalog-Listenpreise × (1 + USt)
 * für Privatkunden, sonst unverändert. Genau EINMAL am Eingang von `renderReportPdf`, damit
 * Kapitel, Tabellen und Diagramme dieselben Zahlen sehen. Hier entsteht auch die Marke
 * `costsIncludePlannedPv`, aus demselben Grund: eine Antwort für alle Beschriftungen — und die
 * Speicher-Zahlen gegen den günstigsten Weg ohne Speicher (`analysisWithStorageEconomics`),
 * dazu der Vergleichstarif als eigener Vertrag (`analysisWithOwnContract`).
 */
export function reportInputForDisplay(rawInput: PdfReportInput): PdfReportInput {
  const economics = analysisWithOwnContract(analysisWithStorageEconomics(rawInput.analysis))
  const costed = economics === rawInput.analysis ? rawInput : { ...rawInput, analysis: economics }
  const input = costsIncludePlannedPv(costed)
    ? { ...costed, analysis: { ...costed.analysis, costsIncludePlannedPv: true as const } }
    : costed
  const basis = input.priceDisplay ?? 'net'
  if (basis === 'net') return input
  const factor = vatFactor(basis)
  return {
    ...input,
    analysis: analysisForDisplay(input.analysis, basis),
    batteryCatalogMeta:
      input.batteryCatalogMeta &&
      Object.fromEntries(
        Object.entries(input.batteryCatalogMeta).map(([id, meta]) => [
          id,
          { ...meta, listPriceNet: meta.listPriceNet * factor },
        ]),
      ),
  }
}
