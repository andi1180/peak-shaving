import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { env } from 'node:process'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Font, renderToBuffer } from '@react-pdf/renderer'
import {
  calculateRoi,
  computeSwitchPlan,
  mapDraftToExistingBatteryInput,
  mapDraftToTariffParams,
  parseLoadProfile,
} from 'engine'
import type { MeteringPointAnalysisPorts } from 'extractors'
import {
  analysisForDisplay,
  AWATTAR_HOURLY_AT_DYNAMIC,
  findGridTariffRow,
  type AnalysisResult,
  type LevyPeriodInput,
  readDraftFinancialParams,
  readPvStage,
  type BatteryCandidate,
  type BatteryCatalogCategory,
  type BatteryCatalogMeta,
  type DisplayPriceBasis,
  type ReportOptionalSection,
  resolveOutlookAssumptions,
  type TariffParams,
  type TariffPricingInputs,
} from 'shared'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Report } from '@/components/report/report'
import {
  buildReportInputFromRenderRequest,
  readRenderRequest,
} from '@/lib/pdf-report/build-report-input'
import type { ReportChartRasters } from '@/lib/pdf-report/charts'
import { buildReportContext } from '@/lib/pdf-report/context'
import { headlineStorageOf } from '@/lib/pdf-report/headline-storage'
import { buildOutlookModel, type OutlookModel } from '@/lib/pdf-report/outlook-model'
import {
  buildExecutiveSummary,
  type ExecutiveSummaryVariant,
} from '@/lib/pdf-report/executive-summary'
import { EXECUTIVE_SUMMARY_CASES, PLANNED_PV_SUMMARY_CASES } from '@/test/executive-summary-cases'
import { costInvariantErrors, shownAmountErrors } from '@/test/customer-brief-checks'
import { renderCustomerBrief } from '@/test/customer-brief-render'
import {
  briefMismatches,
  consumptionErrors,
  frontPageErrors,
  printedErrors,
  reportErrors,
} from '@/test/customer-report-checks'
import { renderCustomerReport } from '@/test/customer-report-render'
import { reportCostErrors, shownCostsOf } from '@/test/report-cost-checks'
import { buildCustomerBrief } from '@/lib/pdf-report/customer-brief'
import { customerBriefCopy } from '@/lib/pdf-report/customer-brief-copy'
import { customerBriefLayout, customerBriefPageFill } from '@/lib/pdf-report/customer-brief-document'
import { customerReportPageFill } from '@/lib/pdf-report/customer-report-document'
import { buildGeneratedPvSeriesFile } from '../../../../packages/extractors/src/pv-reference/generated-series'
import * as plannedPv from '../../../../packages/extractors/test/golden/gewerbe-geplante-pv-kappung/fixture'
import * as lastYear from '../../../../packages/extractors/test/last-year/fixture'
import { ReportDocument } from '@/lib/pdf-report/document'
import { dailyPeaksOf } from '@/lib/pdf-report/daily-peaks'
import { RECOMMENDATION_SECTION } from '@/lib/pdf-report/content'
import { measureReport, type PreparedReport } from '@/lib/pdf-report/fixed-storage-fit'
import { buildRecommendationChapter } from '@/lib/pdf-report/recommendation'
import { createPageNumberSink } from '@/lib/pdf-report/page-numbers'
import { EXECUTIVE_SUMMARY_SECTION_ID } from '@/lib/pdf-report/executive-summary-layout'
import { peakLoadProfileOf } from '@/lib/pdf-report/peak-load'
import { peakShavingChartData } from '@/lib/pdf-report/peak-shaving-chart'
import { reportInputForDisplay } from '@/lib/pdf-report/price-display'
import type { PdfReportInput } from '@/lib/pdf-report/types'
import type { ReportAssumptionId } from '@/lib/pdf-report/customer-report-assumptions'
import {
  ASSUMPTION_CONTROLS,
  CHAPTER_CONTROLS,
  CONSUMPTION_CONTROL,
  LIMIT_CONTROLS,
  OUTLOOK_CONTROLS,
  OUTLOOK_RATES,
  REPORT_CONTROLS,
  REPORT_PAGES,
  shownChapters,
  shownControl,
  shownNewPages,
} from './customer-report-controls'

vi.mock('server-only', () => ({}))

type TariffPricingRequest = Parameters<
  NonNullable<MeteringPointAnalysisPorts['fetchTariffPricing']>
>[0]

type SnapshotCase = {
  name: string
  /** Snapshot-Datei, falls sie mit einem anderen Fall geteilt wird (Vorgabe: `name`). */
  snapshot?: string
  /** Projektsegment des Laufs — Steuerangaben gelten nur bei `gewerbe`. */
  category: BatteryCatalogCategory
  dir: string
  /** Die Uhr des Laufs — sie bestimmt das Jahresfenster und das Druckdatum. */
  runAt: string
  documents: Record<string, string>
  customerLabel: string
  priceDisplay: DisplayPriceBasis
  catalogMetaFile: string | null
  /** Preisherkunft je Gerät aus dem gerechneten Katalog, statt aus `catalogMetaFile`. */
  catalogMetaOf?: (battery: BatteryCandidate) => BatteryCatalogMeta
  /** Zusätzliche Entwurfsfelder über dem eingefrorenen Entwurf (Varianten). */
  draftPatch?: Record<string, unknown>
  /** Felder über jedem eingefrorenen Preisstand (Varianten). */
  pricingPatch?: Partial<TariffPricingInputs>
  /** Zusätzliche Prüfung am Ergebnis des Laufs (netto, wie gerechnet). */
  checkResult?: (result: AnalysisResult, input: PdfReportInput) => void
  /** Variante der Vorderseite „Auf einen Blick". */
  executiveSummary: ExecutiveSummaryVariant
  /** Baustein-Auswahl der Übergabe; fehlt sie, gilt die Vorgabe. */
  optionalSections?: readonly ReportOptionalSection[]
  /** Bildschirm-Markup gegen den Snapshot dieses Falls prüfen (die Auswahl wirkt nur im PDF). */
  screenSnapshot?: string
  /** Erwarteter Schalter `gridProfileContainsPv` aus dem Lauf (Vorgabe: false). */
  gridProfileContainsPv?: boolean
  /** Eingaben aus Code statt aus `dir` (synthetischer Golden-Fall, der keine Dateien trägt). */
  inputs?: () => Promise<CaseInputs>
  /** Texte, die im PDF (Leerraum zusammengezogen) stehen müssen bzw. nicht stehen dürfen. */
  textChecks?: { contains: string[]; absent: string[] }
  /** Stichtag der Outlook-Annahmen (AT-Tabelle) in der Übergabe; fehlt = keine Annahmen. */
  outlookOn?: string
}

type CaseInputs = {
  draft: Record<string, unknown>
  catalog: BatteryCandidate[]
  documents: Record<string, { filename: string; text: string }>
  pricing: TariffPricingInputs
}

// Ausdrücklich statt `REPORT_OPTIONAL_SECTIONS`: ein neuer Baustein soll hier nicht still mitlaufen.
const ALL_SECTIONS_AS_OF_2026_12: readonly ReportOptionalSection[] = [
  'addon',
  'monthly_peaks',
  'hour_flow',
  'charge_price',
  'table_candidates',
  'data_quality',
  'pv_outage',
]

/** Stichtag der Outlook-Tabelle (AT, gültig ab 22.12.2026). */
const OUTLOOK_ON = '2026-12-22'

const APP = path.resolve(import.meta.dirname, '../..')
const SNAPSHOTS = path.join(import.meta.dirname, '__snapshots__')

const PRIVAT: SnapshotCase = {
  name: 'privat-bestand-pv-wien',
  dir: path.resolve(APP, '../../packages/extractors/test/golden/privat-bestand-pv-wien'),
  runAt: '2026-09-24T13:04:38.994Z',
  documents: { lastgang: 'lastgang.csv', 'pv-erzeugung': 'pv-erzeugung.json' },
  customerLabel: 'Referenzfall Privat',
  category: 'heim',
  priceDisplay: 'gross',
  catalogMetaFile: null,
  executiveSummary: 'bestandsspeicher',
}

const GEWERBE: SnapshotCase = {
  name: 'gewerbe-ohne-rechnung-wien',
  dir: path.join(import.meta.dirname, 'fixtures/gewerbe-ohne-rechnung-wien'),
  runAt: '2026-09-27T08:40:00.000Z',
  documents: { lastgang: 'lastgang.csv' },
  customerLabel: 'Referenzfall Gewerbe',
  category: 'gewerbe',
  priceDisplay: 'net',
  catalogMetaFile: 'battery-catalog-meta.json',
  executiveSummary: 'tarif-unbekannt-ohne-speicher',
}

const PLANNED_PV_GOLDEN = path.resolve(
  APP,
  '../../packages/extractors/test/golden/gewerbe-geplante-pv-kappung',
)

const PLANNED_PV_LEVIES = JSON.parse(
  readFileSync(path.join(PLANNED_PV_GOLDEN, 'levies.json'), 'utf8'),
) as { periods: LevyPeriodInput[] }

/** Die Eingaben des Golden-Falls `gewerbe-geplante-pv-kappung`, aus derselben Fixture. */
async function plannedPvInputs(csv = plannedPv.buildLoadProfileCsv()): Promise<CaseInputs> {
  const parsed = parseLoadProfile({ content: csv, fileName: 'lastgang.csv' })
  if (!parsed.ok) throw new Error('Lastgang der Golden-Fixture nicht lesbar')
  return {
    draft: plannedPv.PLANNED_PV_DRAFT,
    catalog: plannedPv.BATTERY_CATALOG,
    documents: {
      lastgang: { filename: 'lastgang.csv', text: csv },
      'pv-erzeugung': {
        filename: 'pv-erzeugung.json',
        text: buildGeneratedPvSeriesFile({
          hourlySeries: plannedPv.buildPvHourlySeries(),
          timestamps: parsed.profile.readings.map((r) => r.ts),
          weatherYears: { from: 2014, to: 2023 },
          smoothingOptimismPercent: 4.9,
        }).text,
      },
    },
    pricing: {
      gridTariffRows: plannedPv.GRID_TARIFF_ROWS,
      spotPrices: plannedPv.buildSpotPrices(),
      levies: PLANNED_PV_LEVIES,
    },
  }
}

const PLANNED_PV: SnapshotCase = {
  name: 'gewerbe-geplante-pv-kappung',
  dir: PLANNED_PV_GOLDEN,
  inputs: plannedPvInputs,
  runAt: '2026-12-18T08:00:00.000Z',
  documents: {},
  customerLabel: 'Referenzfall geplante PV',
  category: 'gewerbe',
  priceDisplay: 'net',
  catalogMetaFile: null,
  executiveSummary: 'tarif-und-speicher',
}

/** Derselbe Fall aus einer Datei über 396 Tage, mit neuem Preis des eigenen Vertrags. */
const LONG_FILE: SnapshotCase = {
  ...PLANNED_PV,
  name: 'lastgang-396-tage',
  inputs: async () => {
    const inputs = await plannedPvInputs(lastYear.buildLongCsv())
    return { ...inputs, pricing: { ...inputs.pricing, spotPrices: lastYear.buildLongSpotPrices() } }
  },
  draftPatch: { ...lastYear.OWN_CONTRACT_PLANNED_PV_DRAFT, pvInvestmentEurNet: 145_000 },
  pricingPatch: { dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC },
}

const FESTPREIS_SPEICHER_DRAFT = {
  estimatedPvPeakMode: 'measured_peaks',
  energyPriceCtPerKwh: 8,
  supplierSurchargeCtPerKwh: 2.35,
  tariffComparisonProviderName: 'Synthetik Energie',
  tariffComparisonEnergyPriceCtPerKwh: 7,
  tariffComparisonBaseFeeEurPerMonth: 12,
  tariffComparisonPriceBasis: 'net',
}

// Varianten mit den Annahmen der Tarif-Station: Förderung und Horizont reisen über den Entwurf.
const CASES: SnapshotCase[] = [
  PRIVAT,
  GEWERBE,
  {
    ...GEWERBE,
    name: 'gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15',
    draftPatch: { subsidyPercent: 50, horizonYears: 15 },
    executiveSummary: 'tarif-unbekannt',
  },
  {
    ...PRIVAT,
    name: 'privat-bestand-pv-wien.foerderung-fix-ueber-investition',
    draftPatch: { fixedSubsidyEur: 100_000, fixedSubsidyPriceBasis: 'gross' },
  },
  {
    ...GEWERBE,
    name: 'gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15-steuer',
    executiveSummary: 'tarif-unbekannt',
    draftPatch: {
      subsidyPercent: 50,
      horizonYears: 15,
      taxRatePercent: 23,
      investitionsfreibetragPercent: 20,
      depreciationYears: 10,
    },
  },
  // Förderung „€ pro kWh", Programm A: 150 €/kWh, max. 10 kWh, max. 30 % (Sätze netto im Entwurf).
  {
    ...GEWERBE,
    name: 'gewerbe-ohne-rechnung-wien.foerderung-pro-kwh-horizont-15-steuer',
    draftPatch: {
      subsidyProgramsPriceBasis: 'net',
      subsidyProgram1Label: 'Wiener Landesförderung',
      subsidyProgram1EurPerKwh: 150,
      subsidyProgram1MaxKwh: 10,
      subsidyProgram1MaxPercent: 30,
      horizonYears: 15,
      taxRatePercent: 23,
      investitionsfreibetragPercent: 20,
      depreciationYears: 10,
    },
  },
  {
    ...PRIVAT,
    name: 'privat-bestand-pv-wien.foerderung-pro-kwh',
    draftPatch: {
      subsidyProgramsPriceBasis: 'gross',
      subsidyProgram1Label: 'Wiener Landesförderung',
      subsidyProgram1EurPerKwh: 125,
      subsidyProgram1MaxKwh: 10,
      subsidyProgram1MaxPercent: 30,
    },
    // Der 30-%-Deckel greift auf der angezeigten Bruttobasis: Förderung = 30 % der Bruttoinvestition.
    checkResult: (result) => {
      const capped = analysisForDisplay(result, 'gross').perBattery.filter(
        (e) => 150 * Math.min(e.battery.usableCapacityKwh, 10) > 0.3 * e.totalInvestment,
      )
      expect(capped.length).toBeGreaterThan(0)
      for (const e of capped) expect(e.subsidyAmount).toBeCloseTo(0.3 * e.totalInvestment, 6)
    },
  },
  // Bestands-PV, Lastgang nur Bezug, keine Erzeugungsreihe: Netzbezug-Texte hinter `gridProfileContainsPv`.
  {
    ...GEWERBE,
    name: 'gewerbe-bestand-pv-nur-bezug-wien',
    gridProfileContainsPv: true,
    executiveSummary: 'speicher-lohnt-nicht',
    draftPatch: {
      hasPv: true,
      pvStage: 'existing',
      invoiceSkipped: false,
      supplierPriceBasis: 'net',
      energyPriceCtPerKwh: 13.339,
      supplierBaseFeeEurPerMonth: 7.58,
      einspeiseverguetungCtPerKwh: 11.0352,
    },
  },
  // Speicher ohne geplante PV, mit Ausblick (Standard aus, ausdrücklich gewählt).
  {
    ...GEWERBE,
    name: 'gewerbe-bestand-pv-nur-bezug-wien.ausblick',
    screenSnapshot: 'gewerbe-bestand-pv-nur-bezug-wien',
    gridProfileContainsPv: true,
    executiveSummary: 'speicher-lohnt-nicht',
    draftPatch: {
      hasPv: true,
      pvStage: 'existing',
      invoiceSkipped: false,
      supplierPriceBasis: 'net',
      energyPriceCtPerKwh: 13.339,
      supplierBaseFeeEurPerMonth: 7.58,
      einspeiseverguetungCtPerKwh: 11.0352,
    },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
    textChecks: { contains: ['Ausblick: Wenn sich die Preise ändern'], absent: ['Alterung PV'] },
  },
  // Eigener Tarif bekannt, Konditionen des dynamischen Tarifs fehlen: kein Tarifvergleich, sonst vollständig.
  {
    ...GEWERBE,
    name: 'gewerbe-ohne-dyn-konditionen-wien',
    executiveSummary: 'speicher-lohnt-nicht',
    draftPatch: {
      invoiceSkipped: false,
      supplierPriceBasis: 'net',
      energyPriceCtPerKwh: 13.339,
      supplierBaseFeeEurPerMonth: 7.58,
      einspeiseverguetungCtPerKwh: 11.0352,
    },
    pricingPatch: { dynamicTariff: null },
  },
  // Privatpfad: Steuerwerte im Entwurf bleiben unbeachtet — derselbe Snapshot wie ohne.
  {
    ...PRIVAT,
    name: 'privat-bestand-pv-wien.steuerwerte-ignoriert',
    snapshot: PRIVAT.name,
    draftPatch: { taxRatePercent: 23, investitionsfreibetragPercent: 20, depreciationYears: 10 },
  },
  // Privatkunde brutto, ohne Bestandsspeicher: Ausblick mit Katalog-Speicher.
  {
    ...PRIVAT,
    name: 'privat-bestand-pv-wien.ohne-speicher-ausblick',
    executiveSummary: 'messzeitraum',
    draftPatch: { hasBattery: false },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
    textChecks: { contains: ['Ausblick: Wenn sich die Preise ändern', 'mit dem Speicher (inkl. 20 % USt)'], absent: [] },
  },
  // Geplante PV, NE 6 mit Leistungspreis: einmal mit Spitzen aus dem gemessenen Lastgang, einmal ohne Kappung.
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.measured-peaks',
    draftPatch: { estimatedPvPeakMode: 'measured_peaks' },
    // Jede gezeigte Spitze stammt aus der gemessenen Reihe; die Netto-Reihe liegt darunter.
    checkResult: (result, input) => {
      const peakOf = (days: { peakKw: number }[]) => Math.max(...days.map((d) => d.peakKw))
      expect(result.assumptions.estimatedPvPeakMode).toBe('measured_peaks')
      expect(peakOf(buildExecutiveSummary(input).load.dailyPeaks)).toBe(result.current.annualPeakKw)
      expect(peakOf(dailyPeaksOf(input.loadProfile))).toBeLessThan(result.current.annualPeakKw)
      const pointsOf = (profile: PdfReportInput['loadProfile']) =>
        peakShavingChartData(input.analysis, profile)!.totalPoints
      expect(pointsOf(peakLoadProfileOf(input))).toBeGreaterThan(pointsOf(input.loadProfile))
    },
    textChecks: {
      contains: [
        'Lastspitzen aus dem gemessenen Lastgang; die geplante PV ist bei den Spitzen vorsichtshalber nicht angerechnet.',
        'Lastspitzen bei geplanter PV',
        'Ø Monatsspitze heute 136,7 kW',
      ],
      absent: ['nach Abzug der geschätzten PV-Erzeugung)', 'nicht gerechnet und nicht kreditiert'],
    },
  },
  // Derselbe Lauf mit ausdrücklich gewähltem Baustein „Monatsspitzen" (Standard aus).
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.measured-peaks-monatsspitzen',
    screenSnapshot: 'gewerbe-geplante-pv-kappung.measured-peaks',
    draftPatch: { estimatedPvPeakMode: 'measured_peaks' },
    optionalSections: ALL_SECTIONS_AS_OF_2026_12,
    textChecks: { contains: ['Ihre Monatsspitzen', 'Leistungspreis pro Jahr € 9.021,51 € 5.721,51', 'Leistungspreis (netto) € 3.300'], absent: [] },
  },
  // Geplante PV im Fixvertrag, ohne dynamischen Tarif: „Unser Vorschlag" ohne Tarifvergleich.
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-ohne-dyn-tarif',
    executiveSummary: 'nur-speicher',
    draftPatch: { estimatedPvPeakMode: 'measured_peaks', pvInvestmentEurNet: 145_000 },
    pricingPatch: { dynamicTariff: null },
    optionalSections: ALL_SECTIONS_AS_OF_2026_12,
    textChecks: {
      contains: [
        '1 Geplante PV-Anlage Ihre geplante Anlage senkt Ihre Stromkosten um geschätzt € 22.591 pro Jahr (netto)',
        '2 Speicher Synthetik 200 kWh / 100 kW spart voraussichtlich',
        'Ihre Monatsspitzen',
      ],
      absent: ['Ihr Lastgang enthält nur den Bezug', 'keine Konditionen angegeben'],
    },
  },
  // Fall G: der Speicher lohnt sich im Festpreis (Vergleichstarif), nicht am Börsentarif.
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.festpreis-speicher',
    draftPatch: FESTPREIS_SPEICHER_DRAFT,
    pricingPatch: { dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC },
    textChecks: {
      contains: [
        'Speicher im Festpreis € 497',
        'Sechs Wege zu weniger Stromkosten',
        'Kosten ohne Speicher pro Jahr, mit Spitzengebühr € 29.760',
        'Kosten mit Speicher pro Jahr, mit Spitzengebühr € 25.691',
        'teurer als der empfohlene „Synthetik Energie mit Speicher"',
        'im Festpreis (Synthetik Energie): € 4.069 pro Jahr gegenüber dem günstigsten Weg ohne Speicher',
        'Im Festpreis lohnt Laden nach Börsenpreis nicht',
        'Welcher Tarif zum Speicher gerechnet ist',
      ],
      absent: ['Wert der Ladesteuerung unter', 'Zu welchem Preis wird geladen?', 'Gesamtmaßnahme'],
    },
  },
  // Fall G, der Vergleichstarif ist der künftige Preis des eigenen Vertrags: keine Maßnahme, nur Information.
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag',
    draftPatch: { ...FESTPREIS_SPEICHER_DRAFT, tariffComparisonRelation: 'own_contract' },
    pricingPatch: { dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC },
    textChecks: {
      contains: [
        'Ihr neuer Vertragspreis: rund € 10.420 pro Jahr weniger, ohne Ihr Zutun.',
        'Synthetik Energie: Zum neuen Preis zahlen Sie rund € 10.420 pro Jahr weniger als heute.',
        'mit der geplanten PV € 6.373 weniger gekostet; ohne PV, so wie heute, sind es € 10.420 pro Jahr.',
        'Ihr laufender Vertrag bekommt einen neuen Preis: Synthetik Energie.',
        'Ihr Vertrag, neuer Preis',
        'Ohne Speicher wäre Ihr Vertrag zum neuen Preis mit',
      ],
      absent: ['gefunden', 'Wechseln Sie', 'Ihr Vergleichstarif', 'Wechsel im Jahreslauf'],
    },
  },
  // Fall G, eigener Vertrag, dazu PV-Investition mit zugesagter Förderung und Steuerwirkung (Gewerbe).
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.eigener-vertrag-pv-foerderung-steuer',
    draftPatch: {
      ...FESTPREIS_SPEICHER_DRAFT,
      tariffComparisonRelation: 'own_contract',
      pvInvestmentEurNet: 145_000,
      pvSubsidyEurNet: 20_000,
      pvDepreciationYears: 20,
      taxRatePercent: 23,
      investitionsfreibetragPercent: 15,
    },
    pricingPatch: { dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC },
    textChecks: {
      contains: [
        'Förderung PV-Anlage',
        'Investition nach Förderung € 125.000',
        'Steuerliche Wirkung der PV-Anlage (Richtwert)',
        'Abschreibungsdauer PV-Anlage',
        'zum neuen Vertragspreis',
        'Ihr Vertrag, neuer Preis, mit Speicher',
        // Eine Kopfzahl: PV-Kapitel, Vorderseite und Vorschlag nennen denselben Wert zum neuen Vertragspreis.
        '€ 14.159 weniger Stromkosten pro Jahr zum neuen Vertragspreis',
        'senkt Ihre Stromkosten um geschätzt € 14.159 pro Jahr',
      ],
      absent: ['Ihr eigener Vertrag mit Speicher'],
    },
  },
  // Eigener Vertrag mit Datum im Namen; Speicher mit Betonsockel und separatem Wechselrichter, mit Steuerblock.
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.eigener-vertrag-datum-geraetehinweise',
    inputs: async () => {
      const inputs = await plannedPvInputs()
      return {
        ...inputs,
        catalog: inputs.catalog.map((b) => ({
          ...b,
          requiresFoundation: true,
          foundationCost: 1_800,
          inverterIncluded: false,
          extraInverterCost: 2_400,
          installationCost: 3_000,
        })),
      }
    },
    // Wie im echten Katalog: ohne Preisherkunft fehlt der Punkt „Woher Preis und Wirkungsgrad stammen".
    catalogMetaOf: (b) => ({
      memodoId: null,
      priceAsOf: '2026-09-22',
      rteSource: 'datenblatt',
      listPriceNet: b.usableCapacityKwh * b.pricePerKwh,
      installationPriceAsOf: '2026-09-24',
    }),
    draftPatch: {
      ...FESTPREIS_SPEICHER_DRAFT,
      tariffComparisonProviderName: 'Muster Energie – Preis ab 01.01.2027',
      tariffComparisonRelation: 'own_contract',
      taxRatePercent: 23,
      investitionsfreibetragPercent: 15,
      depreciationYears: 10,
    },
    pricingPatch: { dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC },
    textChecks: {
      contains: [
        'Ihr Vertrag, neuer Preis ab 01.01.2027',
        'Ihr Vertrag, heutiger Preis',
        'Ihr laufender Vertrag bekommt einen neuen Preis: Muster Energie – Preis ab 01.01.2027.',
        'Muster Energie – Preis ab 01.01.2027: Zum neuen Preis zahlen Sie rund € 10.420 pro Jahr weniger als heute.',
        'Vergleichstarif: Muster Energie – Preis ab 01.01.2027',
      ],
      absent: ['Der Speicher im Festpreis ('],
    },
  },
  // Baustein „Ausblick" (Standard aus) in den Fällen, die seine Bedingungen erfüllen.
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.measured-peaks-ausblick',
    screenSnapshot: 'gewerbe-geplante-pv-kappung.measured-peaks',
    draftPatch: { estimatedPvPeakMode: 'measured_peaks', pvInvestmentEurNet: 145_000 },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
    textChecks: {
      contains: ['Ausblick: Wenn sich die Preise ändern', 'Warum diese Werte', 'Netto über 10 Jahre: zusammen'],
      absent: [],
    },
  },
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag-ausblick',
    screenSnapshot: 'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag',
    draftPatch: { ...FESTPREIS_SPEICHER_DRAFT, tariffComparisonRelation: 'own_contract' },
    pricingPatch: { dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
    textChecks: {
      contains: ['Ausblick: Wenn sich die Preise ändern', 'auch der Wert der PV startet mit diesem Preis'],
      absent: [],
    },
  },
  // Tarifstand 01.01.2027 (synthetische Zeile und Abgaben 2027), mit Ausblick und Monatsspitzen.
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.measured-peaks-tarifstand',
    draftPatch: {
      estimatedPvPeakMode: 'measured_peaks',
      pvInvestmentEurNet: 145_000,
      ratesAsOfDate: '2027-01-01',
    },
    pricingPatch: {
      gridTariffRows: plannedPv.GRID_TARIFF_ROWS_WITH_2027,
      levies: { periods: [...PLANNED_PV_LEVIES.periods, plannedPv.LEVY_PERIOD_2027] },
    },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
    checkResult: (result) => {
      expect(result.ratesAsOf).toEqual({
        date: '2027-01-01',
        demandPriceEurPerKwYear: 55,
        draftDemandPriceEurPerKwYear: 66,
      })
      expect(result.annualCosts!.ways.own!.totalCostPerYear).toBeCloseTo(32030.9, 2)
    },
    textChecks: {
      contains: [
        'Tarifstand dieser Auswertung',
        'Ihre Monatsspitzen',
        'Ausblick: Wenn sich die Preise ändern',
        'gültig ab 01.01.2027',
      ],
      absent: [
        'ausgewerteten Zeitraum galten',
        'aktuellen Jahresstand',
        // Mit gewähltem Stand sind die Kosten gerechnet, nicht gezahlt.
        'atsächlich gezahlt',
        'zahlen Sie rund',
        'ohne PV (gemessen)',
      ],
    },
  },
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.blocked',
    executiveSummary: 'speicher-lohnt-nicht',
    textChecks: {
      contains: [
        'Bei geplanter PV ist die Kappung der Lastspitzen in diesem Report nicht gerechnet.',
        'Höchste Verbrauchsspitze (nach Abzug der geschätzten PV-Erzeugung) 162 kW',
      ],
      absent: ['indem er Verbrauchsspitzen kappt', 'Lastspitzen bei geplanter PV'],
    },
  },
]

/**
 * Fälle aus einer eingefrorenen Render-Anfrage (`platform.report_render_requests`) — derselbe Weg wie
 * `/report/[requestId]`, ohne Neuberechnung und ohne Bildschirm-Report (die Seite rendert nur das PDF).
 */
type RenderRequestCase = {
  name: string
  file: string
  runAt: string
  /** Ersetzt `analysis_result` der Render-Anfrage (Lastgang und Übergabe-Metadaten bleiben). */
  analysisResultFile?: string
  /**
   * Steuerannahmen über der Render-Anfrage: `assumptions.tax` plus je Gerät die lineare Steuerwirkung,
   * gerechnet mit `calculateRoi` wie die Engine (Ersparnis `totalSavingPerYear`, Förderung als Festbetrag).
   */
  tax?: { taxRatePercent: number; investitionsfreibetragPercent: number; depreciationYears: number }
  /** Erwartete Vorderseite (Vorgabe: genau dann, wenn `analysisResultFile` gesetzt ist). */
  executiveSummary?: boolean
  /** Zusätzlich das Bildschirm-Markup, mit Tarifannahmen und Katalog des Laufs. */
  screen?: { tariffFile: string; batteryCatalogFile: string }
  /** Texte, die im PDF stehen müssen bzw. in PDF und Bildschirm nicht stehen dürfen. */
  textChecks?: { contains: string[]; absent: string[] }
}

const DE_GOLDEN = path.resolve(APP, '../../packages/engine/test/golden/de-benutzungsdauer-knick')
const DE_EXECUTIVE_SUMMARY = { stufe1: true, stufe2: true }

const RENDER_REQUEST_CASES: RenderRequestCase[] = [
  {
    name: 'gewerbe-leistungspreis-teiljahr-wien',
    file: path.join(
      import.meta.dirname,
      'fixtures/gewerbe-leistungspreis-teiljahr-wien/render-request.json',
    ),
    runAt: '2026-09-30T18:37:04.946Z',
  },
  {
    name: 'gewerbe-leistungspreis-teiljahr-jahr-wien',
    file: path.join(
      import.meta.dirname,
      'fixtures/gewerbe-leistungspreis-teiljahr-wien/render-request.json',
    ),
    analysisResultFile: path.join(
      import.meta.dirname,
      'fixtures/gewerbe-leistungspreis-teiljahr-jahr-wien/analysis-result.json',
    ),
    runAt: '2026-09-30T18:37:04.946Z',
  },
  {
    name: 'gewerbe-leistungspreis-teiljahr-jahr-steuer-wien',
    file: path.join(
      import.meta.dirname,
      'fixtures/gewerbe-leistungspreis-teiljahr-wien/render-request.json',
    ),
    analysisResultFile: path.join(
      import.meta.dirname,
      'fixtures/gewerbe-leistungspreis-teiljahr-jahr-wien/analysis-result.json',
    ),
    tax: { taxRatePercent: 40, investitionsfreibetragPercent: 22, depreciationYears: 10 },
    runAt: '2026-09-30T18:37:04.946Z',
  },
  // DE-Gewerbe mit Netzentgelt-Stufen, synthetisch (Baseline Schritt 10, s. README im Fixture-Ordner).
  ...(['stufe1', 'stufe2'] as const).map((stufe) => ({
    name: `de-gewerbe-benutzungsdauer-${stufe}`,
    file: path.join(
      import.meta.dirname,
      `fixtures/de-gewerbe-benutzungsdauer/${stufe}/render-request.json`,
    ),
    runAt: '2026-10-15T08:00:00.000Z',
    executiveSummary: DE_EXECUTIVE_SUMMARY[stufe],
    textChecks: {
      contains: ['Deutschland', 'Niederspannung', 'Benutzungsdauer', 'Stufe'],
      absent: [
        'Jän',
        'Gebrauchsabgabe darauf',
        ...(stufe === 'stufe2' ? ['ohne Leistungsmessung', 'keinen Leistungspreis'] : []),
      ],
    },
    screen: {
      tariffFile: path.join(DE_GOLDEN, 'tariff.json'),
      batteryCatalogFile: path.join(DE_GOLDEN, 'battery-catalog.json'),
    },
  })),
]

const FONT_DIR = path.join(APP, 'public/report-fonts')
Font.register({
  family: 'Inter',
  fonts: [
    { src: `${FONT_DIR}/Inter-Regular.woff`, fontWeight: 400 },
    { src: `${FONT_DIR}/Inter-SemiBold.woff`, fontWeight: 600 },
    { src: `${FONT_DIR}/Inter-Bold.woff`, fontWeight: 700 },
  ],
})
Font.registerHyphenationCallback((word) => [word])

// Die Diagramme sind Rasterbilder und tragen keinen Text — der Snapshot misst den Satz.
const NO_CHARTS: ReportChartRasters = {
  load: null,
  loadError: null,
  loadVertices: null,
  ways: null,
  waysError: null,
  peakShaving: null,
  peakShavingError: null,
  cost: null,
  costError: null,
  costKind: null,
  monthly: null,
  monthlyError: null,
  flow: null,
  flowError: null,
  flowDay: null,
  hourFlow: null,
  hourFlowError: null,
  chargePrice: null,
  chargePriceError: null,
  pvSelfConsumption: null,
  pvSelfConsumptionError: null,
  plannedPv: null,
  plannedPvError: null,
  savingsDonut: null,
  savingsDonutError: null,
  comparison: null,
  comparisonError: null,
  comparisonVariant: null,
  captureMs: 0,
  figureMs: {
    load: null,
    ways: null,
    peakShaving: null,
    pvSelfConsumption: null,
    plannedPv: null,
    savingsDonut: null,
    cost: null,
    monthly: null,
    flow: null,
    hourFlow: null,
    chargePrice: null,
    comparison: null,
  },
}

/** Gibt die Event-Loop frei — sonst läuft vitests Worker-RPC bei langen Render-Strecken in den Timeout. */
const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve))

function readJson<T>(c: SnapshotCase, name: string): T {
  return JSON.parse(readFileSync(path.join(c.dir, name), 'utf8')) as T
}

function windowKey(request: Pick<TariffPricingRequest, 'window' | 'intervalMinutes'>): string {
  return `${request.window.startIso}|${request.window.endIso}|${request.intervalMinutes}`
}

/** Der Wizard-Lauf mit eingefrorenen Ports — derselbe Aufbau wie im Golden-Test des Privatfalls. */
async function runCase(c: SnapshotCase) {
  const { runAnalysisFromMeteringPointDraft } = await import('extractors')
  const inputs = await c.inputs?.()
  const draft = {
    ...(inputs?.draft ?? readJson<Record<string, unknown>>(c, 'draft.json')),
    ...c.draftPatch,
  }
  const catalog = inputs?.catalog ?? readJson<BatteryCandidate[]>(c, 'battery-catalog.json')
  const pricingByWindow = new Map(
    inputs
      ? []
      : readJson<{ request: TariffPricingRequest; pricing: TariffPricingInputs }[]>(
          c,
          'tariff-pricing.json',
        ).map(({ request, pricing }) => [windowKey(request), pricing]),
  )
  // Wie `report-render-actions.ts`: die Netzentgelt-Zeilen des LETZTEN Preisabrufs gehen in die Übergabe.
  let lastPricing: TariffPricingInputs | null = null

  const run = await runAnalysisFromMeteringPointDraft('zaehlpunkt', {
    batteryCatalog: catalog,
    readMeteringPoint: async () => ({ draft, sourceDocumentId: 'lastgang' }),
    readDocument: async (documentId) => {
      await yieldToEventLoop()
      const inline = inputs?.documents[documentId]
      if (inline) {
        return {
          bytes: new TextEncoder().encode(inline.text).buffer as ArrayBuffer,
          filename: inline.filename,
        }
      }
      const filename = c.documents[documentId]
      if (filename === undefined) return null
      const bytes = readFileSync(path.join(c.dir, filename))
      return {
        bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        filename,
      }
    },
    fetchTariffPricing: async (request) => {
      await yieldToEventLoop()
      const pricing = inputs?.pricing ?? pricingByWindow.get(windowKey(request))
      if (pricing === undefined)
        throw new Error(`Kein eingefrorener Preisstand für ${windowKey(request)}`)
      const patched = { ...pricing, ...c.pricingPatch }
      // Wie `readTariffPricingForAnalysis`: mit Stichtag nur die Netzentgelt-Zeile dieses Tages.
      const rowAtDate =
        request.ratesAsOf && patched.gridTariffRows
          ? findGridTariffRow(patched.gridTariffRows, request.ratesAsOf)
          : undefined
      lastPricing =
        rowAtDate === undefined ? patched : { ...patched, gridTariffRows: rowAtDate ? [rowAtDate] : [] }
      return lastPricing
    },
  }, { category: c.category })
  return { run, draft, catalog, lastPricing: lastPricing as TariffPricingInputs | null }
}

function pvPeakPowerKwp(draft: Record<string, unknown>): number | null {
  const arrays = Array.isArray(draft._pvArrays)
    ? (draft._pvArrays as { peakPowerKwp?: unknown }[])
    : []
  if (arrays.length === 0) return null
  let total = 0
  for (const array of arrays) {
    if (typeof array.peakPowerKwp !== 'number' || !(array.peakPowerKwp > 0)) return null
    total += array.peakPowerKwp
  }
  return total
}

/** Dieser Einzelfall liegt schon brutto vor; ein zweites Mal umgerechnet trüge er die USt doppelt. */
const displayOf = (input: PdfReportInput): PdfReportInput =>
  input === EXECUTIVE_SUMMARY_CASES['privat (brutto, Bestands-PV)']
    ? input
    : reportInputForDisplay(input)

/** `keepAs`: Name, unter dem das PDF mit `REPORT_PDF_DIR` dort abgelegt wird (zum Ansehen). */
async function renderPdfText(input: PdfReportInput, file: string, keepAs?: string): Promise<string> {
  const display = displayOf(input)
  const pass = async (
    report: PreparedReport,
    agenda: ReturnType<typeof createPageNumberSink>['pages'] | null,
  ) => {
    const sink = createPageNumberSink()
    const pdf = await renderToBuffer(
      h(ReportDocument, {
        input: display,
        charts: NO_CHARTS,
        ...report,
        agenda,
        sink,
      }) as never,
    )
    await yieldToEventLoop()
    return { pdf, sink }
  }
  // Zwei Durchläufe wie `renderReportPdf`: erst messen, dann mit Seitenzahlen in der Agenda.
  const { report, measured } = await measureReport(display, buildReportContext(display), (r) => pass(r, null))
  const pages = measured.sink.pages
  expect(pages.agenda! - pages[EXECUTIVE_SUMMARY_SECTION_ID]!, 'Vorderseite belegt genau eine Seite').toBe(1)
  const final = await pass(report, measured.sink.pages)
  writeFileSync(file, final.pdf)
  if (env.REPORT_PDF_DIR && keepAs) writeFileSync(path.join(env.REPORT_PDF_DIR, `${keepAs.replace(/[^a-z0-9.-]+/gi, '_')}.pdf`), final.pdf)
  return execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8' })
}

/** Der Wizard-Lauf eines Falls als Report-Eingang, über die Übergabe wie in Produktion. */
async function buildCaseInput(c: SnapshotCase) {
  const { run, draft, catalog, lastPricing } = await runCase(c)
  await yieldToEventLoop()
  const { catalogMetaOf } = c
  const catalogMeta: Record<string, BatteryCatalogMeta> = catalogMetaOf
    ? Object.fromEntries(catalog.map((b) => [b.id, catalogMetaOf(b)]))
    : c.catalogMetaFile
      ? readJson(c, c.catalogMetaFile)
      : {}

  // Die Übergabe so, wie `report-render-actions.ts` sie schreibt und die Report-Seite sie liest (jsonb-Rundreise).
  const gridTariffValidFrom = [
    ...new Set((lastPricing?.gridTariffRows ?? []).map((row) => row.validFrom).filter(Boolean)),
  ].sort()
  const row = JSON.parse(
    JSON.stringify({
      analysis_result: run.result,
      load_profile: run.loadProfile,
      report_input_meta: {
        customerLabel: c.customerLabel,
        netzbetreiber: draft.netzbetreiber,
        netzebene: draft.netzebene,
        supplierBaseFeeEurPerMonth:
          typeof draft.supplierBaseFeeEurPerMonth === 'number'
            ? draft.supplierBaseFeeEurPerMonth
            : null,
        hasPv: draft.hasPv === true ? true : draft.hasPv === false ? false : null,
        pvStage: readPvStage(draft),
        pvPeakPowerKwp: pvPeakPowerKwp(draft),
        // Wie `reportEstimatedPvMeta` (apps/web) ohne PLZ und ohne Streuung im Entwurf.
        ...(run.estimatedPvMetadata
          ? {
              estimatedPv: {
                weatherYears: run.estimatedPvMetadata.weatherYears,
                arrayCount: Array.isArray(draft._pvArrays) ? draft._pvArrays.length : 0,
                totalPeakPowerKwp: pvPeakPowerKwp(draft),
                postalCode: null,
                locationName: null,
                spread: null,
              },
            }
          : {}),
        pvOutageMonths: run.pvOutageMonths,
        gridTariffValidFrom,
        invoicePeriods: [],
        batteryCatalogMeta: catalogMeta,
        priceDisplay: c.priceDisplay,
        ...(c.optionalSections ? { optionalSections: c.optionalSections } : {}),
        ...(c.outlookOn
          ? { outlookAssumptions: resolveOutlookAssumptions('AT', c.outlookOn, draft) }
          : {}),
        ...(run.gridProfileContainsPv ? { gridProfileContainsPv: true } : {}),
        ...(run.measuredLoadProfile
          ? { measuredGridPowerKw: run.measuredLoadProfile.readings.map((r) => r.gridPowerKw) }
          : {}),
      },
    }),
  ) as unknown
  const readout = readRenderRequest({ data: row, error: null })
  if (readout.status !== 'ok') throw new Error('Übergabe nicht lesbar')
  const input = buildReportInputFromRenderRequest(readout.request, new Date(c.runAt))
  return { input, run, draft, catalog, catalogMeta }
}

export async function renderSnapshots(
  c: SnapshotCase,
): Promise<{ pdfText: string; screenHtml: string; result: AnalysisResult; input: PdfReportInput }> {
  const { input, run, draft, catalog, catalogMeta } = await buildCaseInput(c)
  const tmp = mkdtempSync(path.join(tmpdir(), 'report-snapshot-'))
  const pdfText = await renderPdfText(input, path.join(tmp, `${c.name}.pdf`), c.name)

  const screenHtml = renderToStaticMarkup(
    <Report
      origin="client"
      result={run.result}
      priceDisplay={c.priceDisplay}
      loadProfile={run.loadProfile}
      batteryCatalog={catalog}
      batteryCatalogMeta={catalogMeta}
      tariffSource={null}
      originalTariff={mapDraftToTariffParams(draft)}
      originalFinancial={readDraftFinancialParams(draft, c.category)}
      recomputing={false}
      recomputeError={null}
      isLive={false}
      existingBattery={mapDraftToExistingBatteryInput(draft).input ?? undefined}
      effectiveInputs={null}
      onRecompute={() => {}}
      onResetAssumptions={() => {}}
    />,
  ).replace(/></g, '>\n<')

  expect(run.gridProfileContainsPv).toBe(c.gridProfileContainsPv ?? false)
  return { pdfText, screenHtml, result: run.result, input }
}

function firstDifferences(expected: string, actual: string, max = 30): string {
  const a = expected.split('\n')
  const b = actual.split('\n')
  const out: string[] = []
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < max; i++) {
    if (a[i] !== b[i]) out.push(`Z. ${i + 1}\n  - ${a[i] ?? '(fehlt)'}\n  + ${b[i] ?? '(fehlt)'}`)
  }
  return out.join('\n')
}

function checkSnapshot(file: string, actual: string): void {
  const target = path.join(SNAPSHOTS, file)
  if (env.REPORT_SNAPSHOT_UPDATE === '1') {
    writeFileSync(target, actual)
    return
  }
  const expected = readFileSync(target, 'utf8')
  expect(expected === actual, `${file} weicht ab:\n${firstDifferences(expected, actual)}`).toBe(
    true,
  )
}

/**
 * Kurzfassung für den Kunden: Text-Snapshot je Fall aus `BRIEF_SNAPSHOTS` (eigene Datei
 * `<Fall>.kurzfassung.txt`) und die gerenderte Seitenzahl gleich der geplanten.
 */
const BRIEF_SNAPSHOTS = new Set([
  'gewerbe-geplante-pv-kappung.eigener-vertrag-pv-foerderung-steuer',
  'gewerbe-geplante-pv-kappung.measured-peaks-ausblick',
  'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag',
  'gewerbe-geplante-pv-kappung.eigener-vertrag-datum-geraetehinweise',
  'gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15-steuer',
  'privat-bestand-pv-wien',
  'gewerbe-leistungspreis-teiljahr-wien',
  'gewerbe-leistungspreis-teiljahr-jahr-wien',
  'gewerbe-leistungspreis-teiljahr-jahr-steuer-wien',
  'de-gewerbe-benutzungsdauer-stufe1',
])

/**
 * Fälle NUR für die Kurzfassung (kein PDF-Text des vollen Reports): Solaranlage und Speicher mit und
 * ohne Förderung und Steuer, und die Solaranlage allein (Speicher rechnet sich nicht).
 */
const PV_BOTH_TAX = { pvDepreciationYears: 20, taxRatePercent: 23, investitionsfreibetragPercent: 15, depreciationYears: 10 }
const BRIEF_ONLY_CASES: SnapshotCase[] = [
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.beide-ausblick-foerderung-steuer',
    draftPatch: {
      estimatedPvPeakMode: 'measured_peaks',
      pvInvestmentEurNet: 145_000,
      pvSubsidyEurNet: 20_000,
      fixedSubsidyEur: 2_000,
      ...PV_BOTH_TAX,
    },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
  },
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.beide-steuer-ohne-foerderung',
    draftPatch: { estimatedPvPeakMode: 'measured_peaks', pvInvestmentEurNet: 145_000, ...PV_BOTH_TAX },
  },
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.beide-ohne-steuer',
    draftPatch: { estimatedPvPeakMode: 'measured_peaks', pvInvestmentEurNet: 145_000 },
  },
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.nur-solaranlage',
    // Derselbe Katalog zum zehnfachen Preis: der Speicher rechnet sich nicht.
    inputs: async () => {
      const inputs = await plannedPvInputs()
      return {
        ...inputs,
        catalog: inputs.catalog.map((b) => ({ ...b, pricePerKwh: b.pricePerKwh * 10 })),
      }
    },
    draftPatch: { estimatedPvPeakMode: 'measured_peaks', pvInvestmentEurNet: 145_000, ...PV_BOTH_TAX },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
  },
  {
    ...PLANNED_PV,
    name: 'gewerbe-geplante-pv-kappung.speicher-und-tarif-ohne-pv',
    // Derselbe Betrieb ohne jede PV-Angabe.
    inputs: async () => {
      const base = await plannedPvInputs()
      const { 'pv-erzeugung': _pv, ...documents } = base.documents
      void _pv
      return { ...base, documents, draft: plannedPv.BASE_DRAFT }
    },
    draftPatch: { taxRatePercent: 23, investitionsfreibetragPercent: 15, depreciationYears: 10 },
    optionalSections: [...ALL_SECTIONS_AS_OF_2026_12, 'outlook'],
    outlookOn: OUTLOOK_ON,
  },
]

type CostControl = {
  /** Start, Stufen, Endwert — bzw. die Balken über die gemessenen Tage. */
  chain: number[]
  /** Energie, Netz, Stromspitzen, Abgaben (0 = Teil fehlt); `null` = kein Ring. */
  parts?: number[] | null
}

/** Kontrollwerte des Kostenmodells in ganzen Euro (Eingaben: die Fixtures dieser Datei). */
const COST_CONTROLS: Record<string, CostControl> = {
  'gewerbe-geplante-pv-kappung.beide-ausblick-foerderung-steuer': {
    chain: [65_630, -22_591, -5_991, -5_904, 31_144],
    parts: [43_628, 8_281, 9_764, 3_957],
  },
  'gewerbe-geplante-pv-kappung.eigener-vertrag-pv-foerderung-steuer': {
    chain: [54_339, -10_420, -14_159, -4_069, 25_691],
    parts: [32_337, 8_281, 9_764, 3_957],
  },
  'gewerbe-geplante-pv-kappung.nur-solaranlage': { chain: [65_630, -22_591, -5_991, 37_048] },
  'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag': {
    chain: [54_339, -10_420, -14_159, 29_760],
  },
  'gewerbe-geplante-pv-kappung.blocked': { chain: [55_866, -22_591, -5_991, 27_284] },
  'gewerbe-geplante-pv-kappung.speicher-und-tarif-ohne-pv': {
    chain: [65_630, -12_476, -4_652, 48_502],
  },
  'gewerbe-bestand-pv-nur-bezug-wien.ausblick': {
    chain: [2_976, -102, 2_874],
    parts: [1_667, 1_030, 0, 279],
  },
  'de-gewerbe-benutzungsdauer-stufe1': { chain: [40_455, -11_815, -663, 27_977], parts: null },
  'gewerbe-leistungspreis-teiljahr-jahr-wien': { chain: [38_568, -8_025, -2_099, 28_444] },
  'gewerbe-leistungspreis-teiljahr-wien': { chain: [14_864, 10_681, 10_107] },
  'privat-bestand-pv-wien': { chain: [1_204, 970], parts: [704, 450, 0, 50] },
}

const PLANNED_CHAIN = [65_630, 43_039, 37_048, 31_144]
const OWN_CONTRACT_CHAIN = [54_339, 43_919, 29_760, 25_691]

/** Kopfzahl und Zeilen der Zusammenfassung mit geplanter PV (synthetische Fixture), in ganzen Euro. */
const SUMMARY_CONTROLS: Record<string, number[]> = {
  'gewerbe-geplante-pv-kappung.measured-peaks': PLANNED_CHAIN,
  'gewerbe-geplante-pv-kappung.measured-peaks-monatsspitzen': PLANNED_CHAIN,
  'gewerbe-geplante-pv-kappung.measured-peaks-ausblick': PLANNED_CHAIN,
  'gewerbe-geplante-pv-ohne-dyn-tarif': [65_630, 43_039, 35_704],
  'gewerbe-geplante-pv-kappung.festpreis-speicher': [54_339, 36_133, 29_760, 25_691],
  'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag': OWN_CONTRACT_CHAIN,
  'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag-ausblick': OWN_CONTRACT_CHAIN,
  'gewerbe-geplante-pv-kappung.eigener-vertrag-pv-foerderung-steuer': OWN_CONTRACT_CHAIN,
  'gewerbe-geplante-pv-kappung.eigener-vertrag-datum-geraetehinweise': OWN_CONTRACT_CHAIN,
  'gewerbe-geplante-pv-kappung.measured-peaks-tarifstand': [62_189, 39_549, 33_558, 28_467],
  'gewerbe-geplante-pv-kappung.blocked': [55_866, 33_275, 27_284],
}

/** Satz in Weg 1 mit geplanter PV: Kosten ohne Spitzengebühr, danach der Startwert des Wasserfalls. */
const PEAK_FEE_SENTENCES: Record<string, [number, number | null]> = {
  'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag': [44_575, 54_339],
  'gewerbe-geplante-pv-kappung.festpreis-speicher-eigener-vertrag-ausblick': [44_575, 54_339],
  'gewerbe-geplante-pv-kappung.eigener-vertrag-datum-geraetehinweise': [44_575, 54_339],
  'gewerbe-geplante-pv-kappung.measured-peaks-tarifstand': [54_671, 62_189],
  'gewerbe-geplante-pv-kappung.blocked': [55_866, null],
}

function checkPeakFeeSentence(name: string, flat: string): void {
  const control = PEAK_FEE_SENTENCES[name]
  if (!control) return
  const [without, withFee] = control.map((eur) => eur?.toLocaleString('de-DE'))
  const dated = name.endsWith('tarifstand')
  expect(flat, name).toContain(
    dated ? `Ohne PV wären es € ${without}.` : `Ohne PV, so wie heute, sind es € ${without} (gemessen).`,
  )
  if (!withFee) return expect(flat, name).not.toMatch(/Mit Spitzengebühr (kostet|wären)/)
  expect(flat, name).toContain(
    `Mit Spitzengebühr ${dated ? 'wären es' : 'kostet Ihr Strom heute'} € ${withFee} pro Jahr.`,
  )
  expect(control[1], `${name}: Kopfzahl der Zusammenfassung`).toBe(SUMMARY_CONTROLS[name]![0])
}

/** Die Speicher-Tabelle im Wege-Kapitel: vorher endete sie auf 15.927 (19.996 ohne die Gebühr). */
const FIXED_STORAGE_TABLE = [29_760, -497, -3_572, 25_691]

/** „Ihre Stromkosten heute" in der Zusammenfassung: Betrag und was die Unterzeile nennt; `null` = keine Zeile. */
type CostTodayControl = { eur: number; caption: string[] } | null
const PROJECTED = ['pro Jahr', 'aus 157 gemessenen Tagen']
const MEASURED_157 = ['über 157 gemessene Tage']
const MEASURED_365 = ['über 365 gemessene Tage']
const FEE = 'mit Spitzengebühr (€ 3.774)'
const NO_FEE = 'ohne Leistungspreis'
const PROJECTED_YEAR = { eur: 38_568, caption: [...PROJECTED, FEE] }
const PERIOD_157 = { eur: 14_864, caption: [...MEASURED_157, NO_FEE] }
const PLANNED_365 = { eur: 55_866, caption: [...MEASURED_365, NO_FEE] }

const COST_TODAY_CONTROLS: Record<string, CostTodayControl> = {
  'gewerbe-leistungspreis-teiljahr-jahr-wien': { eur: 38_568, caption: [FEE] },
  'gewerbe-leistungspreis-teiljahr-jahr-steuer-wien': { eur: 38_568, caption: [FEE] },
  'gewerbe-leistungspreis-teiljahr-wien': { eur: 14_864, caption: [NO_FEE] },
  'de-gewerbe-benutzungsdauer-stufe1': { eur: 40_455, caption: ['mit Spitzengebühr (€ 1.289)'] },
  'de-gewerbe-benutzungsdauer-stufe2': {
    eur: 58_244,
    caption: ['ohne Netzentgelt aus Leistung und Stufe'],
  },
}

/** Dasselbe für die Einzelfälle; jeder steht hier. */
const SINGLE_CASE_COST_TODAY: Record<string, CostTodayControl> = {
  'jahr (Müldür)': PROJECTED_YEAR,
  'nur-tarif (Katalog leer)': PROJECTED_YEAR,
  'speicher-lohnt-nicht': PROJECTED_YEAR,
  'mit Förderung': PROJECTED_YEAR,
  'ohne Spitzenersparnis': PROJECTED_YEAR,
  'Worst Case': PROJECTED_YEAR,
  'volles Jahr (konstruiert)': { eur: 18_638, caption: [...MEASURED_365, FEE] },
  'privat (brutto, Bestands-PV)': {
    eur: 22_365,
    caption: [...MEASURED_365, 'inkl. 20 % USt', 'mit Spitzengebühr (€ 4.529)'],
  },
  messzeitraum: PERIOD_157,
  'messzeitraum-anderes-geraet': PERIOD_157,
  bestandsspeicher: PERIOD_157,
  'nur-kosten': PERIOD_157,
  'geplante PV, Teiljahr (einfachere Fassung)': PERIOD_157,
  'geplante PV mit Speicher und Tarifwechsel': PLANNED_365,
  'geplante PV ohne Investition': PLANNED_365,
  'geplante PV ohne Speicher': PLANNED_365,
  'geplante PV, eigener Vertrag, Speicher, Tarifstand': PLANNED_365,
  'tarif-unbekannt (konstruiert)': null,
  'tarif-unbekannt Worst Case': null,
  'tarif-unbekannt-messzeitraum': null,
  'tarif-unbekannt-ohne-speicher': null,
}

/** Der PV-Wert stammt hier aus einem anderen Fall als die Kosten (s. `PLANNED_PV_SUMMARY_CASES`). */
const EXPECTED_COST_ERRORS: Record<string, string[]> = {
  'geplante PV, eigener Vertrag, Speicher, Tarifstand': [
    'Vertragspreis = Stufe „contract": 5459 ≠ 23871',
    'heute ohne PV − Änderung − PV-Wert = neuer Preis mit PV: 36248 ≠ 17836',
  ],
}
const roundedNumbers = (text: string) =>
  text.replace(/\d+\.\d+/g, (n) => String(Math.round(Number(n))))

/** Die linke Kopfzahl auf Seite 4: gegen das Kostenmodell, gegen Seite 2 und gegen die Kontrollwerte. */
function checkCostToday(
  name: string,
  raw: PdfReportInput,
  pdfText: string,
  control: CostTodayControl | undefined = COST_TODAY_CONTROLS[name],
): void {
  const input = displayOf(raw)
  expect(reportCostErrors(input).map(roundedNumbers), name).toEqual(EXPECTED_COST_ERRORS[name] ?? [])
  const { today } = shownCostsOf(input)
  const [, front, , summary] = pdfText.split('\f').map((page) => page.replace(/\s+/g, ' '))
  if (control === null) {
    expect(today, name).toBeNull()
    expect(summary, name).not.toContain('Ihre Stromkosten heute')
  } else if (control) {
    expect(today?.eur, name).toBe(control.eur)
    const caption = today!.caption.replaceAll('\u00a0', ' ')
    for (const words of control.caption) expect(caption, name).toContain(words)
  }
  if (!today) return
  const amount = today.eur.toLocaleString('de-DE')
  expect(summary, name).toContain(`€ ${amount}`)
  if (today.caption.includes('mit Spitzengebühr')) expect(front, name).toContain(`${amount} €`)
}

/** Kostenstände des vollen Reports: Kontrollwerte, Kostenmodell und der gedruckte Text. */
function checkReportCosts(name: string, raw: PdfReportInput, pdfText: string): void {
  const input = reportInputForDisplay(raw)
  const shown = shownCostsOf(input)
  checkCostToday(name, raw, pdfText)
  expect(shown.summary?.chain, `${name}: Zusammenfassung`).toEqual(SUMMARY_CONTROLS[name])
  checkPeakFeeSentence(name, pdfText.replace(/\s+/g, ' '))
  if (shown.summary) {
    const flat = pdfText.replace(/\s+/g, ' ')
    shown.summary.labels.forEach((label, i) => {
      const eur = shown.summary!.chain[i + 1]!.toLocaleString('de-DE')
      expect(flat, `${name}: ${label}`).toContain(`${label} € ${eur}`)
    })
  }
  if (!SUMMARY_CONTROLS[name] || !shown.storage) return
  expect(shown.storage.values, `${name}: Speicher-Tabelle`).toEqual(FIXED_STORAGE_TABLE)
  // Positivkontrolle: die früheren Zahlen fallen auf.
  const old = { ...shown.storage, values: [19_996, -497, -3_572, 15_927] }
  expect(reportCostErrors(input, { ...shown, storage: old })).not.toEqual([])
  if (shown.contractChangeEur !== null) {
    expect(shown.contractChangeEur, `${name}: neuer Vertragspreis`).toBe(10_420)
    expect(reportCostErrors(input, { ...shown, contractChangeEur: 6_373 })).not.toEqual([])
  }
}

const TAX_BLOCK_TITLE = 'Steuerliche Wirkung (Richtwert)'
const DEVICE_NOTES = /Hinweise? zu diesem Gerät/

/** Fehler, wenn der Hinweiskasten ohne Punkt und ohne Steuerblock der Empfehlung auf einer Seite steht. */
function deviceNotesError(input: PdfReportInput, pdfText: string): string | null {
  const pages = pdfText.split('\f').map((page) => page.replace(/\s+/g, ' '))
  const { recommendation } = buildRecommendationChapter(
    input.analysis,
    input.loadProfile,
    buildReportContext(input),
    input.batteryCatalogMeta,
    input,
  )
  const boxes = pages.filter((page) => DEVICE_NOTES.test(page))
  const titles = [TAX_BLOCK_TITLE, ...(recommendation?.points ?? []).map((point) => point.title)]
  return boxes.every((page) => titles.some((title) => page.includes(title)))
    ? null
    : 'Der Hinweiskasten steht allein'
}

/** Platzregel der Empfehlung: der Festpreis-Satz entfällt nur, wenn er die Gerätehinweise umbrechen lässt. */
async function checkFitRule(input: PdfReportInput): Promise<void> {
  const context = buildReportContext(input)
  const start = 11
  const measureWith = (pagesWithNote: number, pagesWithout: number) =>
    measureReport(input, context, async (report) => {
      const pages = report.context.omitFixedStorageNote ? pagesWithout : pagesWithNote
      return { sink: { pages: { [RECOMMENDATION_SECTION.id]: start, danach: start + pages }, totalPages: 19 + pages } }
    })
  const noteIn = ({ report }: { report: PreparedReport }) =>
    JSON.stringify(
      buildRecommendationChapter(input.analysis, input.loadProfile, report.context, undefined, input),
    ).includes('Im Festpreis lohnt Laden')
  const [fits, tooLong, noGain] = [await measureWith(1, 1), await measureWith(2, 1), await measureWith(2, 2)]
  expect([fits, tooLong, noGain].map(noteIn)).toEqual([true, false, true])
  expect([fits, tooLong, noGain].map((m) => m.attempts.length)).toEqual([1, 2, 2])
}

/** Kostenmodell je Fall: Kontrollwerte exakt, Wasserfall und Ring treffen die Wege des Reports. */
function checkCosts(name: string, raw: PdfReportInput): void {
  const input = reportInputForDisplay(raw)
  const brief = buildCustomerBrief(input)
  const { waterfall, bars, composition } = brief.costs
  expect(costInvariantErrors(input, brief.costs), name).toEqual([])
  expect(shownAmountErrors(brief, customerBriefCopy(brief)), name).toEqual([])
  const control = COST_CONTROLS[name]
  if (!control) return
  const chain = waterfall
    ? [
        waterfall.startShownEur,
        ...waterfall.stages.map((stage) => -stage.shownEur),
        waterfall.endShownEur,
      ]
    : bars!.bars.map((bar) => bar.shownEur)
  expect(chain, `${name}: Kosten`).toEqual(control.chain)
  if (control.parts === undefined) return
  const part = (key: string) => composition!.parts.find((p) => p.key === key)?.shownEur ?? 0
  expect(composition && ['energy', 'grid', 'peaks', 'levies'].map(part), `${name}: Teile`).toEqual(
    control.parts,
  )
}

/** Synthetische Fälle der Vorderseite, die es als Wizard-Lauf nicht gibt. */
const BRIEF_SYNTHETIC: Record<string, string> = {
  'nur-tarif (Katalog leer)': 'synthetisch-nur-tarif',
  'nur-kosten': 'synthetisch-keine-ersparnis',
}

async function checkBriefSnapshot(name: string, input: PdfReportInput): Promise<void> {
  const { pdf, pages, layoutPages } = await renderCustomerBrief(reportInputForDisplay(input), name)
  expect(pages, `${name}: Seiten der Kurzfassung`).toBe(layoutPages)
  // Mit Rechnung endet bei mehreren Seiten keine unter zwei Dritteln.
  const brief = buildCustomerBrief(reportInputForDisplay(input))
  if (brief.steps && layoutPages > 1) {
    const copy = customerBriefCopy(brief)
    for (const fill of customerBriefPageFill(brief, copy, customerBriefLayout(brief, copy))) {
      expect(fill, `${name}: Seite gefüllt`).toBeGreaterThanOrEqual(2 / 3)
    }
  }
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'brief-snapshot-')), `${name}.pdf`)
  writeFileSync(file, pdf)
  checkSnapshot(
    `${name}.kurzfassung.txt`,
    execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8' }),
  )
}

/**
 * Der Bericht: Seiten wie in der Seitenliste, höchstens zehn, keine läuft über, alles gedruckt,
 * Zahlen wie in der Kurzfassung. Text-Snapshot und Kontrollwerte nur für die Fälle in `REPORT_PAGES`.
 */
async function checkCustomerReport(
  name: string,
  raw: PdfReportInput,
  /** Text des Detailberichts desselben Falls: seine Seite 2 ist die des Berichts. */
  detailText?: string,
): Promise<void> {
  const input = displayOf(raw)
  const { pdf, pages, report, copy } = await renderCustomerReport(input, name)
  expect(pages, `${name}: Seiten des Berichts`).toBe(report.pages.length)
  expect(pages, name).toBeLessThanOrEqual(10)
  for (const { id, fill } of customerReportPageFill(report, copy)) {
    expect(fill, `${name}: Seite „${id}" nicht überfüllt`).toBeLessThanOrEqual(1.0001)
  }
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'customer-report-')), `${name}.pdf`)
  writeFileSync(file, pdf)
  const pdfText = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], {
    encoding: 'utf8',
  })
  expect(printedErrors(report, copy, pdfText), name).toEqual([])
  if (detailText !== undefined) {
    const { customerName } = report.brief
    expect(frontPageErrors(detailText, pdfText, customerName), name).toEqual([])
  }
  // Positivkontrolle: fehlt auf den neuen Seiten ein Wort, fällt es auf.
  const LOST = report.outlook ? ['Herkunft', 'Szenarien'] : ['Herkunft']
  for (const word of LOST) {
    expect(printedErrors(report, copy, pdfText.replace(word, '')), `${name}: ${word}`).toHaveLength(1)
  }
  expect(briefMismatches(copy, report.brief), name).toEqual([])
  expect(consumptionErrors(input, report), name).toEqual([])
  expect(reportErrors(report, copy), name).toEqual([])
  const control = REPORT_CONTROLS[name]
  if (control) expect(shownControl(copy), name).toMatchObject(control)
  const chapters = CHAPTER_CONTROLS[name]
  if (chapters) expect(shownChapters(report, copy), name).toMatchObject(chapters)
  const shown = shownNewPages(report, copy)
  expect(shown.limits, `${name}: Höchstpreise`).toEqual(LIMIT_CONTROLS[name])
  expect(shown.consumption, `${name}: Verbrauch`).toEqual(
    name.startsWith('gewerbe-ohne-rechnung-wien') ? CONSUMPTION_CONTROL : undefined,
  )
  expect(shown.outlook, `${name}: Ausblick`).toEqual(OUTLOOK_CONTROLS[name])
  if (shown.outlook) expect(shown.rates, name).toEqual(OUTLOOK_RATES)
  const assumptions = ASSUMPTION_CONTROLS[name]
  if (assumptions) {
    if (assumptions.rows !== undefined) {
      expect(Object.keys(shown.assumptions), `${name}: Annahmen`).toHaveLength(assumptions.rows)
    }
    for (const [id, text] of Object.entries(assumptions.values ?? {})) {
      expect(shown.assumptions[id as ReportAssumptionId], `${name}: ${id}`).toContain(text)
    }
  }
  if (REPORT_PAGES[name] === undefined) return
  expect(pages, name).toBe(REPORT_PAGES[name])
  checkSnapshot(`${name}.bericht.txt`, pdfText)
}

/** „Preise unverändert" trägt exakt die Zahlen des Reports (im Jahresfall auf den Euro wegen der Rundung dort). */
function checkOutlookUnchanged(input: PdfReportInput, model: OutlookModel): void {
  const s = model.scenarios.unchanged
  const { analysis } = input
  const entry = analysis.perBattery.find((e) => e.battery.id === analysis.recommendation?.batteryId)
  if (entry && s.storage) {
    const headline = headlineStorageOf(analysis, entry, input)
    const tolerance = model.basis === 'annual' ? 1 : 0.01
    expect(Math.abs(s.storage.netEur - headline.netSavingOverHorizonEur)).toBeLessThanOrEqual(tolerance)
    if (Number.isFinite(headline.amortizationYears) && headline.amortizationYears <= 40) {
      expect(Math.abs(s.storage.amortizationYears! - headline.amortizationYears)).toBeLessThanOrEqual(0.001)
    } else {
      expect(s.storage.amortizationYears).toBeNull()
    }
  }
  const pv = analysis.plannedPvValue
  if (pv && model.pvValuePerYearEur !== null) {
    const value = model.ownContract ? pv.annualAtContractPrice!.valueEur : pv.annual!.valueEur
    expect(Math.abs(model.pvValuePerYearEur - value)).toBeLessThanOrEqual(0.01)
    if (pv.investmentEur !== undefined && s.pv) {
      expect(Math.abs(s.pv.amortizationYears! - pv.investmentEur / value)).toBeLessThanOrEqual(0.001)
    }
  }
}

/**
 * Jeder Förderblock im PDF-Text: angezeigte Investition − angezeigte Förderzeilen (+ Kürzung auf die
 * Investition) = angezeigte Nettoinvestition, auf den Euro exakt. Liefert die Zahl geprüfter Blöcke.
 */
function checkSubsidyArithmetic(pdfText: string): number {
  const euro = (line: string) => {
    const match = /(-?)€\s?([\d.]+)\s*$/.exec(line)
    return match ? (match[1] === '-' ? -1 : 1) * Number(match[2]!.replace(/\./g, '')) : null
  }
  const lines = pdfText.split('\n')
  let blocks = 0
  lines.forEach((line, i) => {
    if (!/^\s*Gesamtinvestition\s/.test(line)) return
    const investment = euro(line)
    const end = lines.findIndex((l, j) => j > i && /Nettoinvestition nach Förderung\s+€/.test(l))
    if (investment === null || end === -1 || lines.slice(i + 1, end).some((l) => /Gesamtinvestition/.test(l))) {
      return
    }
    const between = lines.slice(i + 1, end).map(euro).filter((v): v is number => v !== null)
    expect(between.length, `Förderzeilen fehlen nach Zeile ${i + 1}`).toBeGreaterThan(0)
    expect(investment + between.reduce((a, b) => a + b, 0), `Förderblock ab Zeile ${i + 1}`).toBe(
      euro(lines[end]!),
    )
    blocks++
  })
  return blocks
}

describe('Report-Snapshots der Referenzfälle', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  for (const c of CASES) {
    it(`${c.name}: PDF-Text und Bildschirm-Markup unverändert`, async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(c.runAt) })
      const { pdfText, screenHtml, result, input } = await renderSnapshots(c)
      checkSnapshot(`${c.snapshot ?? c.name}.pdf.txt`, pdfText)
      // Vorderseite „Auf einen Blick": jeder Fall hat eine; die Variante ist je Fall festgehalten.
      const front = buildExecutiveSummary(reportInputForDisplay(input))
      expect(front.variant).toBe(c.executiveSummary)
      // Mit Speicherempfehlung ist die Gesamtzahl nie kleiner als der beste Einzelweg ohne Speicher (± Rundung).
      if (!front.simple && front.storage && front.todayCostPerYearEur !== null) {
        // Beim eigenen Vertrag zählt ab dessen neuem Preis; der heutige gilt nicht weiter.
        const own = front.ownContract && front.ways.find((way) => way.id === 'comparison')
        const ids = own ? ['comparison', 'spot'] : ['today', 'comparison', 'spot']
        const without = front.ways.filter((way) => ids.includes(way.id))
        const best = Math.min(...without.map((way) => way.costPerYearEur))
        expect(front.header.savingPerYearEur).toBeGreaterThanOrEqual(
          (own?.costPerYearEur ?? front.todayCostPerYearEur) - best - 1,
        )
      }
      // Mit Förderung trägt das PDF mindestens einen Förderblock — ausser kein Zusatzspeicher rechnet sich.
      const blocks = checkSubsidyArithmetic(pdfText)
      if (Object.keys(c.draftPatch ?? {}).some((key) => /^(subsidy|fixedSubsidy)/.test(key))) {
        if (!pdfText.includes('Lohnt sich ein zusätzlicher Speicher?')) expect(blocks).toBeGreaterThan(0)
      }
      // PV-Förderung: gezeigte Investition − gezeigte Förderung = gezeigte Investition nach Förderung.
      if (c.draftPatch?.pvSubsidyEurNet !== undefined) {
        const line = (label: string) => pdfText.split('\n').find((l) => l.trim().startsWith(label))!
        const eur = (l: string) => Number(/(-?)€\s?([\d.]+)/.exec(l)![2]!.replace(/\./g, ''))
        expect(eur(line('Investition PV-Anlage')) - eur(line('Förderung PV-Anlage'))).toBe(
          eur(line('Investition nach Förderung')),
        )
      }
      c.checkResult?.(result, input)
      const shown = reportInputForDisplay(input)
      const outlook = buildOutlookModel(shown)
      if (c.outlookOn) expect(outlook, 'Ausblick rechenbar').not.toBeNull()
      if (outlook) checkOutlookUnchanged(shown, outlook)
      const flat = pdfText.replace(/\s+/g, ' ')
      for (const text of c.textChecks?.contains ?? []) expect(flat, text).toContain(text)
      for (const text of c.textChecks?.absent ?? []) expect(flat, text).not.toContain(text)
      checkSnapshot(`${c.screenSnapshot ?? c.snapshot ?? c.name}.screen.html`, screenHtml)
      checkCosts(c.name, input)
      checkReportCosts(c.name, input, pdfText)
      expect(deviceNotesError(shown, pdfText), c.name).toBeNull()
      if (shownCostsOf(shown).storage) expect(pdfText, c.name).toMatch(DEVICE_NOTES)
      if (c.name.endsWith('geraetehinweise')) await checkFitRule(shown)
      // Fehlt „U“ im Text, ist der Schrift-Cache verdorben und der Umbruch bricht mitten im Wort.
      expect(flat, c.name).toContain('Unterpunkte sind eingerückt')
      for (const text of [pdfText, screenHtml]) expect(text, c.name).not.toMatch(/Ihr\s+eigener\s+Vertrag/)
      if (BRIEF_SNAPSHOTS.has(c.name)) await checkBriefSnapshot(c.name, input)
      await checkCustomerReport(c.name, input, pdfText)
    })
  }

  for (const c of RENDER_REQUEST_CASES) {
    it(`${c.name}: PDF-Text aus der Render-Anfrage unverändert`, async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(c.runAt) })
      const row = JSON.parse(readFileSync(c.file, 'utf8'))
      if (c.analysisResultFile) {
        row.analysis_result = JSON.parse(readFileSync(c.analysisResultFile, 'utf8'))
      }
      if (c.tax) {
        const result = row.analysis_result
        result.assumptions.tax = {
          taxRatePercent: c.tax.taxRatePercent,
          investitionsfreibetragPercent: c.tax.investitionsfreibetragPercent,
          depreciationYears: c.tax.depreciationYears,
        }
        for (const entry of result.perBattery) {
          Object.assign(
            entry,
            calculateRoi(entry.battery, entry.totalSavingPerYear, result.assumptions.horizonYears, {
              fixedSubsidyEur: entry.subsidyAmount,
              ...c.tax,
            }),
          )
        }
      }
      const readout = readRenderRequest({ data: row, error: null })
      if (readout.status !== 'ok') throw new Error('Render-Anfrage nicht lesbar')
      const input = buildReportInputFromRenderRequest(readout.request, new Date(c.runAt))
      // Die volle Vorderseite nur mit Jahresbasis: das Teiljahr ohne Jahresszenario hat die einfachere.
      expect(buildExecutiveSummary(input).simple === undefined).toBe(
        c.executiveSummary ?? c.analysisResultFile !== undefined,
      )
      const tmp = mkdtempSync(path.join(tmpdir(), 'report-snapshot-'))
      const pdfText = await renderPdfText(input, path.join(tmp, `${c.name}.pdf`), c.name)
      checkSnapshot(`${c.name}.pdf.txt`, pdfText)
      expect(deviceNotesError(reportInputForDisplay(input), pdfText), c.name).toBeNull()
      checkCosts(c.name, input)
      if (BRIEF_SNAPSHOTS.has(c.name)) await checkBriefSnapshot(c.name, input)
      await checkCustomerReport(c.name, input, pdfText)
      checkCostToday(c.name, input, pdfText)
      for (const text of c.textChecks?.contains ?? []) expect(pdfText, text).toContain(text)
      for (const text of c.textChecks?.absent ?? []) expect(pdfText, text).not.toContain(text)
      // Ein Leistungspreis-Satz mit negativem Betrag wäre ein zurückgerechneter Stufenwert.
      if (c.textChecks) expect(pdfText).not.toMatch(/-€\s?[\d.,]+ \/ kW·a/)
      if (c.screen) {
        const { tariff } = JSON.parse(readFileSync(c.screen.tariffFile, 'utf8')) as {
          tariff: TariffParams
        }
        const screenHtml = renderToStaticMarkup(
          <Report
            origin="client"
            result={readout.request.analysisResult}
            priceDisplay={readout.request.meta.priceDisplay}
            loadProfile={readout.request.loadProfile}
            batteryCatalog={JSON.parse(readFileSync(c.screen.batteryCatalogFile, 'utf8'))}
            batteryCatalogMeta={{}}
            tariffSource={null}
            originalTariff={tariff}
            originalFinancial={undefined}
            recomputing={false}
            recomputeError={null}
            isLive={false}
            existingBattery={undefined}
            effectiveInputs={null}
            onRecompute={() => {}}
            onResetAssumptions={() => {}}
            country={readout.request.meta.country ?? undefined}
          />,
        ).replace(/></g, '>\n<')
        checkSnapshot(`${c.name}.screen.html`, screenHtml)
        for (const text of c.textChecks?.absent ?? []) expect(screenHtml, text).not.toContain(text)
      }
    })
  }

  for (const c of BRIEF_ONLY_CASES) {
    it(`Kurzfassung und Bericht ${c.name}: PDF-Text unverändert`, async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(c.runAt) })
      const { input } = await buildCaseInput(c)
      checkCosts(c.name, input)
      await checkBriefSnapshot(c.name, input)
      await checkCustomerReport(c.name, input)
    })
  }

  it('Lastgang über 396 Tage: Summen gehen auf, der Hinweis steht in PDF und Bildschirm-Report', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(LONG_FILE.runAt) })
    const { pdfText, screenHtml, input } = await renderSnapshots(LONG_FILE)
    const shown = reportInputForDisplay(input)
    expect(costInvariantErrors(shown)).toEqual([])
    expect(reportCostErrors(shown)).toEqual([])
    expect(deviceNotesError(shown, pdfText)).toBeNull()
    const hint =
      'Ihr Lastgang umfasst 396 Tage (31.10.2025–30.11.2026). Ausgewertet sind die letzten 365 Tage ' +
      '(01.12.2025–30.11.2026), damit „pro Jahr“ genau ein Jahr ist.'
    expect(pdfText.replace(/\s+/g, ' ')).toContain(hint)
    expect(screenHtml).toContain(hint)
  })

  it('Hinweiskasten: rutscht mit dem Steuerblock auf die nächste Seite, statt allein zu stehen', async () => {
    const base = CASES.find((c) => c.name.endsWith('eigener-vertrag-datum-geraetehinweise'))!
    const c = {
      ...base,
      name: 'geraetehinweise-mit-foerderung',
      draftPatch: { ...base.draftPatch, fixedSubsidyEur: 3_000 },
    }
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(c.runAt) })
    const { pdfText, input } = await renderSnapshots(c)
    const shown = reportInputForDisplay(input)
    const pages = pdfText.split('\f')
    const box = pages.find((page) => DEVICE_NOTES.test(page))!
    expect(pages.length - 1).toBe(22)
    expect(box).toContain(TAX_BLOCK_TITLE)
    expect(deviceNotesError(shown, pdfText)).toBeNull()
    // Positivkontrolle: derselbe Kasten auf einer eigenen Seite fällt auf.
    const alone = pdfText.replace(DEVICE_NOTES, (title) => `\f${title}`)
    expect(deviceNotesError(shown, alone)).toBe('Der Hinweiskasten steht allein')
  })

  it('Hinweiskasten: rutscht mit den Punkten der Empfehlung auf die nächste Seite', async () => {
    const c = CASES.find((x) => x.name.endsWith('eigener-vertrag-datum-geraetehinweise'))!
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(c.runAt) })
    const { input } = await buildCaseInput(c)
    const { analysis } = input
    const entry = analysis.perBattery.find((e) => e.battery.id === analysis.recommendation!.batteryId)!
    entry.warnings = [...entry.warnings, 'Zusätzlicher Hinweis eins.', 'Zusätzlicher Hinweis zwei.']
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'report-snapshot-')), 'hinweise.pdf')
    const pdfText = await renderPdfText(input, file, 'geraetehinweise-zwei-mehr')
    const pages = pdfText.split('\f')
    const at = pages.findIndex((page) => DEVICE_NOTES.test(page))
    expect(pages[at]).toContain('Zusätzlicher Hinweis zwei.')
    expect(deviceNotesError(reportInputForDisplay(input), pdfText)).toBeNull()
    // Der Kasten passt nicht mehr auf die erste Seite des Kapitels: er steht mit den Punkten dahinter.
    expect(pages[at]).not.toContain(RECOMMENDATION_SECTION.title)
  })

  it('Kontrollwerte des Kostenmodells: jeder gehört zu einem Fall dieser Datei', () => {
    expect(CASES.map((c) => c.name)).toEqual(
      expect.arrayContaining([...Object.keys(SUMMARY_CONTROLS), ...Object.keys(PEAK_FEE_SENTENCES)]),
    )
    const names = [...CASES, ...RENDER_REQUEST_CASES, ...BRIEF_ONLY_CASES].map((c) => c.name)
    expect(names).toEqual(expect.arrayContaining(Object.keys(COST_CONTROLS)))
    const all = [...names, ...Object.values(BRIEF_SYNTHETIC)]
    expect(all).toEqual(expect.arrayContaining(Object.keys(REPORT_PAGES)))
    expect(Object.keys(REPORT_PAGES)).toEqual(expect.arrayContaining(Object.keys(REPORT_CONTROLS)))
  })

  for (const [source, name] of Object.entries(BRIEF_SYNTHETIC)) {
    it(`Kurzfassung und Bericht ${name}: PDF-Text unverändert`, async () => {
      await checkBriefSnapshot(name, EXECUTIVE_SUMMARY_CASES[source]!)
      await checkCustomerReport(name, EXECUTIVE_SUMMARY_CASES[source]!)
    })
  }

  /* Alle Fälle der Vorderseite, die es nicht als Wizard-Lauf gibt: dieselbe Seite wie im Bericht. */
  for (const [name, input] of Object.entries({
    ...EXECUTIVE_SUMMARY_CASES,
    ...PLANNED_PV_SUMMARY_CASES,
  })) {
    it(`Seite 2 des Detailberichts = Seite 2 des Berichts, Stromkosten auf Seite 4: ${name}`, async () => {
      const tmp = mkdtempSync(path.join(tmpdir(), 'report-snapshot-'))
      const pdfText = await renderPdfText(input, path.join(tmp, 'detail.pdf'), `einzelfall ${name}`)
      expect(Object.keys(SINGLE_CASE_COST_TODAY), 'Kontrollwert fehlt').toContain(name)
      checkCostToday(name, input, pdfText, SINGLE_CASE_COST_TODAY[name])
      await checkCustomerReport(name, input, pdfText)
    })
  }

  const monthly = (winterEur: number, summerEur: number) =>
    Array.from({ length: 12 }, (_, m) => (m >= 3 && m <= 8 ? summerEur : winterEur))
  const SWITCH_PLAN = computeSwitchPlan([
    { id: 'comparison', monthlyEur: monthly(1500, 2000) },
    { id: 'spot', monthlyEur: monthly(1700, 1650) },
  ])
  /** Vorderseite, Inhalt und Zusammenfassung. */
  const frontPagesOf = async (input: PdfReportInput) => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'report-snapshot-'))
    return (await renderPdfText(input, path.join(tmp, 'detail.pdf'))).split('\f').slice(1, 4)
  }

  it('Zusammenfassung: die Rückblick-Zeile steht auch im dichtesten Fall', async () => {
    for (const name of ['Worst Case', 'tarif-unbekannt Worst Case']) {
      const input = EXECUTIVE_SUMMARY_CASES[name]!
      const [, contents, summary] = await frontPagesOf({
        ...input,
        analysis: { ...input.analysis, tariffSwitchPlan: SWITCH_PLAN },
      })
      expect(contents, name).toContain('Inhalt')
      expect(summary, name).toContain('Rückblick Tarifwechsel')
    }
  })

  it('Zusammenfassung: die Zeile zur Hochrechnung steht im dichtesten Fall', async () => {
    const input = EXECUTIVE_SUMMARY_CASES['Worst Case']!
    const annualScenario = { ...input.analysis.annualScenario!, switchPlan: SWITCH_PLAN }
    const [, contents, summary] = await frontPagesOf({
      ...input,
      analysis: { ...input.analysis, annualScenario },
    })
    expect(contents).toContain('Inhalt')
    expect(summary).toContain('Tarifwechsel (Hochrechnung)')
  })
})
