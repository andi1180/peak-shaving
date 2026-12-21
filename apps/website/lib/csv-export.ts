import type { AnalysisResult } from 'shared'

import { formatEur, formatYears } from './format'
import { storageEconomicsOf } from './storage-economics'
import { batteryNoteTexts, NETWORK_TIER_SAVING_LABEL } from './report-copy'

type Entry = AnalysisResult['perBattery'][number]

const classLabel: Record<Entry['battery']['class'], string> = {
  residential: 'Heimspeicher',
  commercial: 'Gewerbespeicher',
}

// RFC 4180: Feld in Anführungszeichen, sobald es das Trennzeichen, ein Anführungszeichen oder
// einen Zeilenumbruch enthält (Warnungen sind volle deutsche Sätze — die enthalten fast immer
// Kommas). Eingebettete Anführungszeichen werden verdoppelt, nicht escaped (RFC-Konvention).
function csvField(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function csvRow(fields: string[]): string {
  return fields.map(csvField).join(',') + '\r\n'
}

/**
 * Export §6.2 — das VOLLSTÄNDIGE `perBattery`-Array (nicht nur die Empfehlung), damit die
 * Ergebnistabelle offline (Excel/Sheets) mit allen Kandidaten weiterverwendet werden kann.
 * Zahlenwerte in derselben Formatierung wie im Report (`formatEur`/`formatYears`, de-AT) —
 * konsistent mit dem, was der Nutzer bereits auf dem Bildschirm sieht, kein zweites Zahlenformat.
 *
 * ── DER ENERGIE-ANTEIL, ZWEIMAL (§3.7-Jahres-Hochrechnung) ────────────────────────────────────────
 * Der Energie-Anteil steht zweimal: einmal auf ein Jahr HOCHGERECHNET (die
 * Zahl, die in `Gesamtersparnis pro Jahr` und damit in Amortisation und Netto-Ersparnis eingeht)
 * und einmal als GEMESSENE Summe über den tatsächlich abgedeckten Zeitraum. Dazwischen stehen die
 * Bezugsgrössen `Abgedeckte Tage` und `Hochrechnungsfaktor`, damit sich der Weg von der einen zur
 * anderen Zahl in der Tabelle nachrechnen lässt — bei voller Jahresabdeckung ist der Faktor 1 und
 * beide Werte sind identisch. Nur die hochgerechnete Zahl auszugeben hiesse, eine ANNAHME als
 * Messung zu exportieren; nur die gemessene, sie mit einem Leistungspreis-Anteil in eine Zeile zu
 * stellen, der bereits eine Jahresgrösse ist.
 */
export function buildPerBatteryCsv(perBattery: Entry[], horizonYears: number): string {
  // Gesamtzahlen gegen den günstigsten Weg ohne Speicher, wie im Report; die Spalte dazu nur, wo sie zählt.
  const economics = perBattery.map((entry) => storageEconomicsOf({}, entry))
  const withGap = economics.some((e) => Math.round(e.tariffGapEur) !== 0)
  const header = [
    'Modell',
    'Klasse',
    'Investition',
    `${perBattery.some((entry) => entry.networkTier) ? NETWORK_TIER_SAVING_LABEL : 'Leistungspreis-Anteil'} pro Jahr`,
    'Energie-Anteil pro Jahr',
    'Abgedeckte Tage',
    'Hochrechnungsfaktor',
    'Energie-Anteil gemessen (abgedeckter Zeitraum)',
    'Energie-Anteil bewertet mit',
    ...(withGap ? ['Tarifunterschied zum günstigsten Weg ohne Speicher'] : []),
    'Gesamtersparnis pro Jahr',
    'Amortisation',
    `Netto-Ersparnis über ${horizonYears} Jahre`,
    'Warnungen',
  ]

  const rows = perBattery.map((entry, i) =>
    csvRow([
      entry.battery.name,
      classLabel[entry.battery.class],
      formatEur(entry.totalInvestment),
      formatEur(entry.leistungspreisSavingPerYear),
      formatEur(entry.energySavingPerYear),
      String(entry.coveredDays),
      // Der Faktor ausgeschrieben statt gerundet: er ist der Rechenweg zwischen den beiden
      // Energie-Werten nebenan, und mit zwei Nachkommastellen ginge er in einer Tabellenkalkulation
      // nicht mehr sauber auf. de-AT-Dezimalkomma wie die übrigen Spalten (`formatEur`).
      entry.annualizationFactor.toFixed(4).replace('.', ','),
      formatEur(entry.energySavingOverCoveredPeriod),
      entry.energySavingBasis === 'full_price'
        ? 'vollem Intervallpreis (Energie, Netz, Abgaben)'
        : entry.energySavingBasis === 'own_tariff_full_price'
          ? `vollem Preis des ${entry.fixedTariffSide === 'comparison' ? 'Vergleichstarifs' : 'eigenen Tarifs'} (Energie, Netz, Abgaben)`
          : 'nur Arbeitspreis (ohne Netz und Abgaben)',
      ...(withGap ? [formatEur(economics[i]!.tariffGapEur)] : []),
      formatEur(economics[i]!.savingPerYearEur),
      formatYears(economics[i]!.amortizationYears),
      formatEur(economics[i]!.netSavingOverHorizonEur),
      batteryNoteTexts(entry).join(' | '),
    ]),
  )

  // BOM: Excel erkennt die UTF-8-Kodierung sonst nicht zuverlässig (€, Umlaute in Warnungen).
  return '﻿' + csvRow(header) + rows.join('')
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
