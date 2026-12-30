import type { CustomerReport } from '@/lib/pdf-report/customer-report'
import type { CustomerReportCopy, ReportTableCopy } from '@/lib/pdf-report/customer-report-copy'
import { eurIn } from '@/test/customer-report-checks'

/**
 * Kontrollwerte des Berichts (Eingaben: die Fixtures der Report-Snapshots, keine Kundendaten).
 * Von Hand bzw. aus dem Kostenmodell gerechnet, nicht aus dem Bericht übernommen.
 */

const PLANNED = 'gewerbe-geplante-pv-kappung'
const PART_YEAR = 'gewerbe-leistungspreis-teiljahr'

/** Die Fälle mit `<Fall>.bericht.txt` und ihre Seitenzahl. */
export const REPORT_PAGES: Record<string, number> = {
  'privat-bestand-pv-wien': 4,
  'synthetisch-nur-tarif': 4,
  'synthetisch-keine-ersparnis': 3,
  [`${PLANNED}.festpreis-speicher-eigener-vertrag`]: 5,
  [`${PLANNED}.eigener-vertrag-datum-geraetehinweise`]: 5,
  [`${PART_YEAR}-wien`]: 6,
  [`${PART_YEAR}-jahr-wien`]: 6,
  'de-gewerbe-benutzungsdauer-stufe1': 6,
  'gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15-steuer': 5,
  [`${PLANNED}.beide-ausblick-foerderung-steuer`]: 8,
  [`${PLANNED}.beide-ohne-steuer`]: 8,
  [`${PLANNED}.beide-steuer-ohne-foerderung`]: 8,
  [`${PLANNED}.eigener-vertrag-pv-foerderung-steuer`]: 8,
  [`${PLANNED}.measured-peaks-ausblick`]: 8,
  [`${PLANNED}.nur-solaranlage`]: 7,
  [`${PLANNED}.speicher-und-tarif-ohne-pv`]: 7,
  [`${PART_YEAR}-jahr-steuer-wien`]: 7,
  [`${PLANNED}.blocked`]: 5,
  [`${PLANNED}.measured-peaks-tarifstand`]: 8,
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
    tableNote: 'Vor Förderung und Steuer. Die ganze Rechnung steht auf Seite 4.',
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

/** Kontrollwerte der Kapitel PV-Anlage, Speicher und Stromtarif; `null` = kein Kapitel. */
type ChapterControl = {
  pv?: {
    generation: string
    coverage: string
    selfShare: string
    /** Energie, Netz, Abgaben, Einspeisung, zusammen. */
    parts: number[]
    cent: string
    /** Eigener Strom und Netzbezug in kWh. */
    july: number[]
    december: number[]
    lastStep?: string
  } | null
  storage?: {
    costs?: number[]
    benefits: [label: string, eur: number][]
    saving: number
    /** Geprüft, in H Jahren bezahlt (`0` = keines). */
    devices: number[]
    /** Was je Gerät bleibt, das empfohlene zuerst. */
    remaining: number[]
    lastStep?: string
    /** Muss im Kasten stehen bzw. darf es nicht. */
    tight?: boolean
    smaller?: string
  } | null
  tariff?: {
    bars: number[]
    names?: string[]
    subs?: string[]
    note?: string
    spot: string
    /** „teurer in Monaten". */
    dearer: [months: number, of: number]
  } | null
}

const PEAKS = 'Weniger Spitzengebühr'
const CHARGING = 'Günstiger laden'
const CHARGING_PV = 'Günstiger laden, mehr eigener PV-Strom'
const PV_YIELD = {
  generation: '150.055 kWh',
  coverage: '39 % Ihres Verbrauchs',
  selfShare: '81 % davon verbrauchen Sie selbst',
  july: [14_906, 11_902],
  december: [4_844, 21_841],
}
const PV_TODAY = { ...PV_YIELD, parts: [16_889, 2_960, 1_280, 1_462, 22_591], cent: '17,5 Cent' }
const STORAGE_BOTH = {
  benefits: [
    [PEAKS, 3_572],
    [CHARGING_PV, 2_332],
  ] as [string, number][],
  saving: 5_904,
  devices: [4, 4],
  remaining: [27_041, 25_421, 17_733, 7_802],
}
const TARIFF_BOTH = {
  bars: [31_144, 37_048, 43_039],
  spot: '5.991 € billiger',
  dearer: [0, 12] as [number, number],
}
const OWN_CONTRACT_WAYS = {
  bars: [29_760, 36_133, 39_902],
  spot: '10.142 € teurer',
  dearer: [12, 12] as [number, number],
}
const BOTH = { pv: PV_TODAY, storage: STORAGE_BOTH, tariff: TARIFF_BOTH }

export const CHAPTER_CONTROLS: Record<string, ChapterControl> = {
  [`${PLANNED}.beide-ausblick-foerderung-steuer`]: {
    ...BOTH,
    pv: { ...PV_TODAY, lastStep: 'mit Förderung und Steuer nach 6,4 Jahren' },
  },
  [`${PLANNED}.beide-steuer-ohne-foerderung`]: {
    ...BOTH,
    pv: { ...PV_TODAY, lastStep: 'mit Steuer nach 7,3 Jahren' },
  },
  [`${PLANNED}.beide-ohne-steuer`]: BOTH,
  [`${PLANNED}.measured-peaks-ausblick`]: BOTH,
  [`${PLANNED}.measured-peaks-tarifstand`]: {
    pv: { ...PV_YIELD, parts: [16_889, 2_477, 1_812, 1_462, 22_640], cent: PV_TODAY.cent },
    storage: {
      benefits: [
        [PEAKS, 2_750],
        [CHARGING_PV, 2_341],
      ],
      saving: 5_091,
      devices: [4, 4],
      remaining: [18_906, 12_861, 12_751, 5_370],
    },
    tariff: { bars: [28_467, 33_558, 39_549], spot: '5.991 € billiger', dearer: [0, 12] },
  },
  [`${PLANNED}.eigener-vertrag-pv-foerderung-steuer`]: {
    pv: {
      ...PV_YIELD,
      parts: [8_457, 2_960, 1_280, 1_462, 14_159],
      cent: '10,5 Cent',
      lastStep: 'mit Förderung nach 8,8 Jahren',
    },
    storage: {
      benefits: [
        [PEAKS, 3_572],
        ['Mehr eigener PV-Strom', 497],
      ],
      saving: 4_069,
      devices: [4, 4],
      remaining: [8_688, 6_346, 3_911, 726],
      tight: true,
    },
    tariff: {
      bars: [25_691, 29_760, 33_870, 36_133, 39_902],
      names: [
        'Ihr Vertrag, neuer Preis, mit Speicher',
        'Ihr Vertrag, neuer Preis',
        'Börsenpreis mit Speicher',
        'Ihr Vertrag, heutiger Preis',
        'Börsenpreis ohne Speicher',
      ],
      spot: '10.142 € teurer',
      dearer: [12, 12],
    },
  },
  [`${PLANNED}.festpreis-speicher-eigener-vertrag`]: {
    pv: null,
    storage: null,
    tariff: OWN_CONTRACT_WAYS,
  },
  [`${PLANNED}.eigener-vertrag-datum-geraetehinweise`]: {
    pv: null,
    storage: null,
    tariff: {
      ...OWN_CONTRACT_WAYS,
      subs: ['ab 01.01.2027', 'gilt nur noch bis 31.12.2026', 'aWATTar HOURLY'],
    },
  },
  [`${PLANNED}.festpreis-speicher`]: {
    tariff: {
      bars: [29_760, 36_133, 39_902],
      names: ['Synthetik Energie', 'Ihr Tarif heute', 'Börsenpreis-Tarif'],
      spot: '3.769 € teurer',
      dearer: [12, 12],
    },
  },
  [`${PLANNED}.nur-solaranlage`]: {
    pv: { ...PV_TODAY, lastStep: 'mit Steuer nach 7,3 Jahren' },
    storage: null,
    tariff: { bars: [37_048, 43_039], spot: '5.991 € billiger', dearer: [0, 12] },
  },
  [`${PLANNED}.blocked`]: {
    pv: null,
    storage: null,
    tariff: {
      bars: [27_284, 33_275],
      note: 'ohne Gebühr für Stromspitzen',
      spot: '5.991 € billiger',
      dearer: [0, 12],
    },
  },
  [`${PLANNED}.speicher-und-tarif-ohne-pv`]: {
    pv: null,
    storage: {
      benefits: [
        [PEAKS, 3_572],
        [CHARGING, 1_080],
      ],
      saving: 4_652,
      devices: [4, 3],
      remaining: [14_522, 10_196, 3_697, -1_724],
      smaller: 'Der kleinere Speicher mit 60 kWh ist nach 6,8 Jahren bezahlt',
    },
    tariff: { bars: [48_502, 53_154, 65_630], spot: '12.476 € billiger', dearer: [0, 12] },
  },
  [`${PART_YEAR}-wien`]: {
    pv: null,
    storage: {
      costs: [6_650, 1_900, 8_550],
      benefits: [
        [PEAKS, 1_160],
        [CHARGING, 1_335],
      ],
      saving: 2_495,
      devices: [34, 7],
      remaining: [16_398, 15_155, 7_655, 7_415],
    },
    tariff: { bars: [10_107, 10_681, 14_864], spot: '4.183 € billiger', dearer: [0, 6] },
  },
  [`${PART_YEAR}-jahr-wien`]: {
    pv: null,
    storage: {
      costs: [5_791, 1_900, 7_691],
      benefits: [
        [PEAKS, 1_415],
        [CHARGING, 684],
      ],
      saving: 2_099,
      devices: [34, 10],
      remaining: [13_299, 12_700, 9_151, 7_252],
    },
    tariff: { bars: [28_444, 30_543, 38_568], spot: '4.183 € billiger', dearer: [0, 6] },
  },
  'synthetisch-nur-tarif': {
    pv: null,
    storage: null,
    tariff: { bars: [30_543, 38_568], spot: '4.183 € billiger', dearer: [0, 6] },
  },
  'de-gewerbe-benutzungsdauer-stufe1': {
    pv: null,
    storage: {
      benefits: [
        [PEAKS, 454],
        [CHARGING, 209],
      ],
      saving: 663,
      devices: [2, 1],
      remaining: [1_627, -947],
      tight: true,
    },
    tariff: { bars: [27_977, 28_640, 40_455], spot: '11.815 € billiger', dearer: [0, 12] },
  },
  'gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15-steuer': {
    pv: null,
    storage: {
      benefits: [[CHARGING, 352]],
      saving: 352,
      devices: [34, 0],
      remaining: [-2_415, -3_323, -3_755, -5_666],
      lastStep: 'mit Förderung und Steuer nach 10,3 Jahren',
    },
    tariff: null,
  },
  'privat-bestand-pv-wien': {
    pv: null,
    storage: null,
    tariff: {
      bars: [970, 1_204, 1_212, 1_268],
      names: [
        'Börsenpreis mit Ihrem Speicher',
        'Ihr Tarif heute',
        'Börsenpreis ohne Speicher',
        'gogreenenergy',
      ],
      spot: '8 € teurer',
      dearer: [6, 8],
    },
  },
  'synthetisch-keine-ersparnis': { pv: null, storage: null, tariff: null },
  'gewerbe-ohne-rechnung-wien': { tariff: null },
  'gewerbe-geplante-pv-ohne-dyn-tarif': { tariff: null },
}

const eur = (text: string) => eurIn(text.replaceAll(' ', '\u00a0'))!
const rows = (table: ReportTableCopy) =>
  table.rows.map((row) => row.cells.map((cell) => plainSpaces(cell.text)))

/** Was die drei Kapitel zeigen, in der Form der Kontrollwerte. */
export function shownChapters(report: CustomerReport, copy: CustomerReportCopy) {
  const { pv, storage, tariff } = copy
  const month = (index: number) => {
    const m = report.pv!.months.find((entry) => entry.month === index)!
    return [Math.round(m.ownKwh), Math.round(m.gridKwh)]
  }
  const text = (runs: { text: string }[]) => plainSpaces(runs.map((run) => run.text).join(''))
  const comparison = storage?.comparison
  const checked = /^(\d+) Geräte geprüft, (?:(\d+) )?/.exec(comparison?.sentence ?? '')
  const spot = tariff?.spot
  return {
    pv: pv && {
      generation: /[\d.]+ kWh/.exec(text(pv.yield))![0],
      coverage: /\d+ % Ihres Verbrauchs/.exec(text(pv.yield))![0],
      selfShare: /\d+ % davon verbrauchen Sie selbst/.exec(text(pv.yield))?.[0],
      parts: rows(pv.parts).map((row) => eur(row[1]!)),
      cent: /[\d,]+ Cent/.exec(text(pv.perKwh!))![0],
      july: month(7),
      december: month(12),
      lastStep: pv.tiles[2]!.sub,
    },
    storage: storage && {
      costs: rows(storage.costs).map((row) => eur(row[1]!)),
      benefits: rows(storage.benefits)
        .slice(0, -1)
        .map((row) => [row[0], eur(row[1]!)]),
      saving: eur(rows(storage.benefits).at(-1)![1]!),
      devices: checked ? [Number(checked[1]), Number(checked[2] ?? 0)] : [],
      remaining: comparison ? rows(comparison.table).map((row) => eur(row[5]!)) : [],
      lastStep: storage.tiles[2]!.sub,
      tight: storage.notice.text.startsWith('Das Ergebnis ist knapp.'),
      smaller: plainSpaces(/Der kleinere .* bezahlt/.exec(storage.notice.text)?.[0] ?? ''),
    },
    tariff: tariff && {
      bars: tariff.bars.map((bar) => eur(bar.amount)),
      names: tariff.bars.map((bar) => bar.name),
      subs: tariff.bars.map((bar) => bar.sub),
      note: tariff.note,
      spot: plainSpaces(spot?.sentence.find((run) => run.bold)?.text ?? ''),
      dearer: [
        spot?.months.filter((m) => m.value.startsWith('+')).length ?? 0,
        spot?.months.length ?? 0,
      ],
    },
  }
}
