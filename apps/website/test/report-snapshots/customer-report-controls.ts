import type { CustomerReportCopy } from '@/lib/pdf-report/customer-report-copy'

/**
 * Kontrollwerte des Berichts (Eingaben: die Fixtures der Report-Snapshots, keine Kundendaten).
 * Von Hand bzw. aus dem Kostenmodell gerechnet, nicht aus dem Bericht übernommen.
 */

const PLANNED = 'gewerbe-geplante-pv-kappung'
const PART_YEAR = 'gewerbe-leistungspreis-teiljahr'

/** Die Fälle mit `<Fall>.bericht.txt` und ihre Seitenzahl. */
export const REPORT_PAGES: Record<string, number> = {
  'privat-bestand-pv-wien': 3,
  'synthetisch-nur-tarif': 3,
  'synthetisch-keine-ersparnis': 3,
  [`${PLANNED}.festpreis-speicher-eigener-vertrag`]: 4,
  [`${PLANNED}.eigener-vertrag-datum-geraetehinweise`]: 4,
  [`${PART_YEAR}-wien`]: 4,
  [`${PART_YEAR}-jahr-wien`]: 4,
  'de-gewerbe-benutzungsdauer-stufe1': 4,
  'gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15-steuer': 4,
  [`${PLANNED}.beide-ausblick-foerderung-steuer`]: 5,
  [`${PLANNED}.beide-ohne-steuer`]: 5,
  [`${PLANNED}.beide-steuer-ohne-foerderung`]: 5,
  [`${PLANNED}.eigener-vertrag-pv-foerderung-steuer`]: 5,
  [`${PLANNED}.measured-peaks-ausblick`]: 5,
  [`${PLANNED}.nur-solaranlage`]: 5,
  [`${PLANNED}.speicher-und-tarif-ohne-pv`]: 5,
  [`${PART_YEAR}-jahr-steuer-wien`]: 5,
  [`${PLANNED}.blocked`]: 4,
  [`${PLANNED}.measured-peaks-tarifstand`]: 5,
}

type ReportControl = {
  /** Der Satz auf Seite 2. */
  headline: string
  /** Je Spalte Investition, Ersparnis, bezahlt nach, bleibt; `null` = keine Tabelle. */
  table: string[][] | null
  tableNote?: string
  /** Cent, Verbrauchssatz, Anteile. */
  today?: { cent: string; consumption: string; shares: string[] }
  /** Zahl und Unterzeile je Kachel. */
  tiles?: string[]
}

const PV_ONLY = ['145.000 €', '22.591 €', '6,4 Jahren', '80.911 €']
const HIGHEST = '188,7 kW am 18.03.2026 um 12:15 Uhr'
const MEAN = '136,7 kW Grundlage der Gebühr heute'
const STORAGE = '86,7 kW spart bis zu 3.572 € pro Jahr'
const TODAY = {
  cent: '21,1 Cent',
  consumption: 'Ihr Verbrauch: 311.049 kWh im Jahr.',
  shares: ['66,5 %', '12,6 %', '14,9 %', '6,0 %', '100,0 %'],
}
const TODAY_OWN_CONTRACT = {
  ...TODAY,
  cent: '17,5 Cent',
  shares: ['59,5 %', '15,2 %', '18,0 %', '7,3 %', '100,0 %'],
}

export const REPORT_CONTROLS: Record<string, ReportControl> = {
  [`${PLANNED}.beide-ausblick-foerderung-steuer`]: {
    headline:
      'Ihre Stromkosten sinken von 65.630 € auf bestenfalls 31.144 € pro Jahr. Das sind bis zu 34.486 € weniger.',
    table: [
      PV_ONLY,
      ['32.000 €', 'bis zu 5.904 €', 'frühestens 5,4 Jahren', 'bis zu 27.041 €'],
      ['177.000 €', 'bis zu 28.495 €', 'frühestens 6,2 Jahren', 'bis zu 107.952 €'],
    ],
    today: TODAY,
    tiles: [HIGHEST, MEAN, STORAGE],
  },
  [`${PLANNED}.eigener-vertrag-pv-foerderung-steuer`]: {
    headline:
      'Ihre Stromkosten sinken von 54.339 € auf bestenfalls 25.691 € pro Jahr. 10.420 € davon bringt Ihr neuer Vertragspreis von selbst, ohne Investition.',
    table: [
      ['145.000 €', '14.159 €', '10,2 Jahren', '−3.414 €'],
      ['32.000 €', 'bis zu 4.069 €', 'frühestens 7,9 Jahren', 'bis zu 8.688 €'],
      ['177.000 €', 'bis zu 18.228 €', 'frühestens 9,7 Jahren', 'bis zu 5.274 €'],
    ],
    today: TODAY_OWN_CONTRACT,
    tiles: [HIGHEST, MEAN, STORAGE],
  },
  [`${PLANNED}.nur-solaranlage`]: {
    headline:
      'Ihre Stromkosten sinken von 65.630 € auf 37.048 € pro Jahr. Das sind 28.582 € weniger.',
    table: [PV_ONLY],
    today: TODAY,
    tiles: [HIGHEST, MEAN],
  },
  [`${PLANNED}.speicher-und-tarif-ohne-pv`]: {
    headline:
      'Ihre Stromkosten sinken von 65.630 € auf bestenfalls 48.502 € pro Jahr. Das sind bis zu 17.128 € weniger.',
    table: [['32.000 €', 'bis zu 4.652 €', 'frühestens 6,9 Jahren', 'bis zu 14.522 €']],
    today: TODAY,
    tiles: [HIGHEST, MEAN, STORAGE],
  },
  [`${PLANNED}.festpreis-speicher-eigener-vertrag`]: {
    headline:
      'Ihre Stromkosten sinken von 54.339 € auf 29.760 € pro Jahr. 10.420 € davon bringt Ihr neuer Vertragspreis von selbst, ohne Investition.',
    table: null,
    today: TODAY_OWN_CONTRACT,
    tiles: [HIGHEST, MEAN],
  },
  'de-gewerbe-benutzungsdauer-stufe1': {
    headline:
      'Ihre Stromkosten sinken von 40.455 € auf bestenfalls 27.977 € pro Jahr. Das sind bis zu 12.478 € weniger.',
    table: [['5.000 €', 'bis zu 663 €', 'frühestens 7,5 Jahren', 'bis zu 1.627 €']],
    tiles: ['49,0 kW am 12.11.2025 um 10:00 Uhr', '44,0 kW spart bis zu 454 € pro Jahr'],
  },
  [`${PART_YEAR}-jahr-wien`]: {
    headline:
      'Ihre Stromkosten sinken von 38.568 € auf bestenfalls 28.444 € pro Jahr. Das sind bis zu 10.124 € weniger.',
    table: [['7.691 €', 'bis zu 2.099 €', 'frühestens 3,7 Jahren', 'bis zu 13.299 €']],
    tiles: [
      '45,0 kW am 24.06.2026 um 07:30 Uhr',
      '42,6 kW Grundlage der Gebühr heute',
      '27,6 kW spart bis zu 1.415 € pro Jahr',
    ],
  },
  [`${PART_YEAR}-wien`]: {
    headline: 'In den 157 gemessenen Tagen hätten Sie 4.757 € gespart.',
    table: [['8.550 €', 'bis zu 2.495 €', 'frühestens 3,4 Jahren', 'bis zu 16.398 €']],
    tiles: [
      '45,0 kW am 24.06.2026 um 07:30 Uhr',
      '42,6 kW Grundlage der Gebühr heute',
      '30,3 kW spart bis zu 1.160 € pro Jahr',
    ],
  },
  'privat-bestand-pv-wien': {
    headline: 'In den 209 gemessenen Tagen hätten Sie 234 € gespart.',
    table: null,
    today: {
      cent: '30,0 Cent',
      consumption: 'Bezug aus dem Netz: 4.019 kWh in 209 Tagen.',
      shares: ['58,4 %', '37,4 %', '4,2 %', '100,0 %'],
    },
  },
  'gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15-steuer': {
    headline:
      'Ihren heutigen Stromtarif kennen wir nicht. Deshalb zeigen wir, was die Anlage spart, aber nicht Ihre Stromkosten.',
    table: [['7.691 €', '352 €', '21,9 Jahren', '−2.415 €']],
    tableNote: 'Vor Förderung und Steuer. Die ganze Rechnung steht auf Seite 3.',
  },
  'synthetisch-nur-tarif': {
    headline:
      'Ihre Stromkosten sinken von 38.568 € auf 30.543 € pro Jahr. Das sind 8.025 € weniger.',
    table: null,
  },
}

const plainSpaces = (text: string) => text.replaceAll('\u00a0', ' ')

/** Was der Bericht zeigt, in der Form der Kontrollwerte. */
export function shownControl(copy: CustomerReportCopy): ReportControl {
  const { keyFigures, today } = copy
  const sentence = plainSpaces((today?.sentence ?? []).map((run) => run.text).join(''))
  return {
    headline: plainSpaces(copy.headline.map((run) => run.text).join('')),
    table: keyFigures
      ? keyFigures.table.columns
          .slice(1)
          .map((_, i) => keyFigures.table.rows.map((row) => plainSpaces(row.cells[i + 1]!.text)))
      : null,
    ...(keyFigures?.note ? { tableNote: plainSpaces(keyFigures.note) } : {}),
    ...(today
      ? {
          today: {
            cent: /[\d,]+ Cent/.exec(sentence)?.[0] ?? '',
            consumption: /(Ihr Verbrauch|Bezug aus dem Netz): .*$/.exec(sentence)?.[0] ?? '',
            shares: today.table.rows.map((row) => plainSpaces(row.cells[3]!.text)),
          },
        }
      : {}),
    ...(copy.tiles.length > 0
      ? { tiles: copy.tiles.map((tile) => plainSpaces(`${tile.value} ${tile.sub}`)) }
      : {}),
  }
}
