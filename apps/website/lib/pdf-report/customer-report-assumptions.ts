import { annualizationFactor } from 'engine'
import { countryDisplay, displayedPriceBasis, vatFactor, type Country } from 'shared'

import { formatDateOnly } from '@/lib/format'
import { costsIncludePlannedPv, dynamicTariffOf, hasDemandChargeComponent } from '@/lib/report-copy'
import { billedKwPerYear, matchingDynamicPreset, operatorLabelOf } from './basis'
import type { BriefMeasure, CustomerBrief } from './customer-brief'
import { exactEur, number, PLANT_NAME } from './customer-brief-copy'
import { measuredUseOf } from './customer-report-consumption'
import type { ReportPv, ReportStorage } from './customer-report-plants'
import type { ReportTariff } from './customer-report-tariff'
import { totalGridImportKwh } from './load'
import { plannedPvYearOf } from './planned-pv'
import type { PdfReportInput } from './types'

/**
 * Das Kapitel „Annahmen und Grenzen": womit gerechnet wurde und woher jeder Wert stammt. Eingang ist
 * die Anzeigebasis; fehlt eine Angabe (alte Ergebnisse), entfällt ihre Zeile. Die Zeilen sind schon
 * Text, weil jede ihre eigene Form hat.
 */

export type ReportAssumptionId =
  | 'consumption'
  | 'peaks'
  | 'energy-price'
  | 'surcharge'
  | 'base-fee'
  | 'comparison-price'
  | 'peak-fee'
  | 'grid'
  | 'spot-tariff'
  | 'feed-in'
  | 'pv-yield'
  | 'pv-price'
  | 'existing-storage'
  | 'storage-price'
  | 'efficiency'
  | 'checked-devices'
  | 'horizon'
  | 'subsidy'
  | 'tax'
  | 'depreciation'

export type ReportAssumption = {
  id: ReportAssumptionId
  label: string
  value: string
  source: string
}

export type ReportAssumptions = {
  rows: ReportAssumption[]
  notIncluded: string[]
  goodToKnow: string[]
}

const DAYS_PER_YEAR = 365

const twoDigits = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const ctPerKwh = (ct: number) => `${twoDigits.format(ct)}\u00a0ct/kWh`
const eurCent = (eur: number) => `${twoDigits.format(eur)}\u00a0€`
const kwhText = (kwh: number) => `${number(kwh)}\u00a0kWh`
const percentText = (value: number) => `${number(value, 1)}\u00a0%`
const daysText = (days: number) => `${days}\u00a0${days === 1 ? 'Tag' : 'Tage'}`

function monthYear(isoDate: string, country: Country | undefined): string {
  const [year, month] = isoDate.split('-')
  return `${countryDisplay(country).monthsLong[Number(month) - 1]} ${year}`
}

/**
 * Der eingetragene Preis des Vergleichstarifs in ct/kWh, zurückgerechnet aus den Jahreskosten. Der
 * heutige Tarif liefert den Faktor der Gebrauchsabgabe; `null`, wenn eine Grösse fehlt.
 */
export function comparisonPriceOf(input: PdfReportInput): number | null {
  const { analysis, loadProfile } = input
  const own = analysis.annualCosts?.ways.own
  const comparison = analysis.annualCosts?.ways.comparison
  const fees = analysis.tariffOptimization?.monthlyComparison?.fixedCosts
  const { energyPriceCtPerKwh: price, supplierSurchargeCtPerKwh: surcharge } = analysis.assumptions
  if (!own || !comparison || !fees || price === null) return null
  if (fees.comparisonSupplierBaseFeeEur === undefined) return null
  const perYear = annualizationFactor(loadProfile)
  const importKwh = totalGridImportKwh(loadProfile) * perYear
  // Der Aufschlag bleibt auch in der Anzeige mit USt netto.
  const fullPrice = price + (surcharge ?? 0) * vatFactor(displayedPriceBasis(analysis))
  const todayEur = (fullPrice / 100) * importKwh + fees.supplierBaseFeeEur * perYear
  if (!(todayEur > 0) || !(importKwh > 0)) return null
  const levyFactor = own.energyCostPerYear / todayEur
  if (!(levyFactor > 0)) return null
  const energyEur =
    comparison.energyCostPerYear / levyFactor - fees.comparisonSupplierBaseFeeEur * perYear
  return (energyEur / importKwh) * 100
}

type Parts = {
  brief: CustomerBrief
  pv: ReportPv | null
  storage: ReportStorage | null
  tariff: ReportTariff | null
  hasOutlook: boolean
  peaksAfterPv: boolean
}

function measuredRows(input: PdfReportInput, parts: Parts): ReportAssumption[] {
  const { brief: b } = parts
  const { gapsInterpolated: gaps } = input.analysis.dataQuality
  const use = measuredUseOf(input)
  const gapText =
    gaps > 0 ? `${number(gaps)} ${gaps === 1 ? 'Wert' : 'Werte'} ergänzt` : 'ohne Lücken'
  const afterPv = 'gemessen, geschätzte PV-Erzeugung abgezogen'
  return [
    {
      id: 'consumption',
      label: use.kind === 'consumption' ? 'Stromverbrauch' : 'Strom aus dem Netz',
      value: `${kwhText(use.kwh)} in ${b.measuredDays}\u00a0Tagen, ${gapText}`,
      source:
        input.loadProfile.source === 'standard_profile'
          ? 'geschätzt, Standardprofil'
          : use.kind === 'after-pv'
            ? afterPv
            : 'gemessen, jede Viertelstunde',
    },
    ...(b.peaks
      ? [
          {
            id: 'peaks' as const,
            label: 'Stromspitzen',
            value: `höchste Viertelstunde ${b.peaks.fee === 'year' ? 'im Jahr' : 'je Monat'}`,
            source: parts.peaksAfterPv ? afterPv : 'gemessen',
          },
        ]
      : []),
  ]
}

const INVOICES = 'Ihre Rechnungen'
const STATED = 'Ihre Angabe'
const IN_PROJECT = 'Angabe im Projekt'

function priceRows(input: PdfReportInput, parts: Parts): ReportAssumption[] {
  const { analysis } = input
  const { brief: b, tariff, storage } = parts
  const a = analysis.assumptions
  /** Bei Preisen inkl. USt steht „netto" an Werten, die netto bleiben. */
  const net = displayedPriceBasis(analysis) === 'gross' ? ' netto' : ''
  const known = a.energyPriceCtPerKwh !== null
  const surcharge = a.supplierSurchargeCtPerKwh
  const fee = analysis.tariffOptimization?.monthlyComparison?.fixedCosts.supplierFeeEurPerMonth
  const operator = operatorLabelOf(input)
  const rows: ReportAssumption[] = [
    known
      ? {
          id: 'energy-price',
          label: 'Energiepreis heute',
          value: ctPerKwh(a.energyPriceCtPerKwh!),
          source: input.priceFromInvoice ? INVOICES : STATED,
        }
      : {
          id: 'energy-price',
          label: 'Energiepreis heute',
          value: 'unbekannt',
          source: 'fehlt, Stromkosten nicht gerechnet',
        },
  ]
  if (surcharge) {
    rows.push({
      id: 'surcharge',
      label: 'Aufschlag des Lieferanten',
      value:
        ctPerKwh(surcharge) +
        net +
        // Mit Komma: Die Bezeichnung trägt oft selbst Klammern.
        (a.supplierSurchargeLabel ? `, ${a.supplierSurchargeLabel}` : ''),
      source: STATED,
    })
  }
  if (known && fee !== undefined) {
    rows.push({
      id: 'base-fee',
      label: 'Grundgebühr des Lieferanten',
      ...(fee > 0
        ? {
            value: `${eurCent(fee)} im Monat`,
            source: input.baseFeeFromInvoice ? INVOICES : STATED,
          }
        : { value: 'keine Angabe', source: 'fehlt, mit 0\u00a0€ gerechnet' }),
    })
  }
  const comparison = tariff?.bars.find((bar) => bar.id === 'comparison')
  if (comparison) {
    const ct = comparisonPriceOf(input)
    rows.push({
      id: 'comparison-price',
      label: b.ownContract
        ? 'Neuer Vertragspreis'
        : `Vergleichstarif${comparison.supplier ? ` ${comparison.supplier}` : ''}`,
      ...(ct === null
        ? { value: 'im Projekt eingetragen', source: STATED }
        : {
            value: [
              `rund ${ctPerKwh(ct)}`,
              ...(surcharge ? ['ohne weiteren Aufschlag'] : []),
              ...(b.ownContract && b.contractStartDate ? [`ab ${b.contractStartDate}`] : []),
            ].join(', '),
            source: 'berechnet aus Ihrer Angabe',
          }),
    })
  }
  const { networkTier, leistungspreisCostPerYear } = analysis.current
  const billedKw = billedKwPerYear(analysis)
  if (hasDemandChargeComponent(analysis.current) && (networkTier || billedKw > 0)) {
    rows.push({
      id: 'peak-fee',
      label: 'Gebühr für Stromspitzen',
      value: networkTier
        ? `Netzentgelt nach Benutzungsdauer, Stufe ${networkTier.tier}`
        : `${eurCent(leistungspreisCostPerYear / billedKw)} je kW und Jahr`,
      source: operator ? `Preisblatt ${operator}` : 'Preisblatt des Netzbetreibers',
    })
  }
  const validFrom = input.tariffProvenance?.gridTariffValidFrom ?? []
  if (analysis.ratesAsOf || validFrom.length > 0) {
    rows.push({
      id: 'grid',
      label: 'Netzpreise und Abgaben',
      value: analysis.ratesAsOf
        ? `zum Stand ${formatDateOnly(analysis.ratesAsOf.date)}`
        : `Preisblatt gültig ab ${validFrom.map((date) => formatDateOnly(date)).join(' und ')}`,
      source: 'Netzbetreiber und Gesetz',
    })
  }
  if (
    tariff?.bars.some((bar) => bar.id === 'spot' || bar.id === 'spot-storage') ||
    storage?.atSpotPrice
  ) {
    const spot = dynamicTariffOf(analysis)
    const preset = matchingDynamicPreset(spot, input.country)
    rows.push({
      id: 'spot-tariff',
      label: 'Börsenpreis-Tarif',
      value:
        `${spot.name}: Stundenpreis + ${ctPerKwh(spot.markupCtPerKwh)}` +
        (spot.baseFeeEurPerMonth > 0 ? ` + ${eurCent(spot.baseFeeEurPerMonth)} im Monat` : '') +
        (net ? `,${net}` : ''),
      source: preset
        ? `hinterlegter Tarif${preset.validFrom ? `, Stand ${formatDateOnly(preset.validFrom)}` : ''}`
        : 'Annahme',
    })
  }
  if (a.einspeiseverguetungCtPerKwh && input.gridProfileContainsPv !== true) {
    rows.push({
      id: 'feed-in',
      label: 'Einspeisevergütung',
      value: ctPerKwh(a.einspeiseverguetungCtPerKwh) + net,
      // Den Satz einer Anlage, die es noch nicht gibt, hat der Kunde nicht genannt.
      source: input.hasPv && input.pvStage !== 'planned' ? STATED : IN_PROJECT,
    })
  }
  return rows
}

/** Der Speicher des Kapitels „Ihr Batteriespeicher" (Anschaffung oder Vorschlag). */
const storageMeasureOf = (b: CustomerBrief): BriefMeasure | null =>
  [b.measure, b.second, b.offered].find((m) => m?.kind === 'storage') ?? null

function plantRows(input: PdfReportInput, parts: Parts): ReportAssumption[] {
  const { analysis, batteryCatalogMeta } = input
  const { brief: b } = parts
  const rows: ReportAssumption[] = []
  const plannedPv = costsIncludePlannedPv(input)
  const pv = plannedPv ? analysis.plannedPvValue : undefined
  if (pv) {
    const period = pv.annual ?? pv.measured
    rows.push({
      id: 'pv-yield',
      label: 'Erzeugung der PV-Anlage',
      value: `${kwhText(period.generationKwh)} ${pv.annual ? 'im Jahr' : `in ${b.measuredDays}\u00a0Tagen`}`,
      source: input.estimatedPv ? 'geschätzt, EU-Dienst PVGIS' : 'geschätzt aus Wetterdaten',
    })
  }
  if (plannedPv) {
    const investmentEur = plannedPvYearOf(analysis)?.investmentEur ?? pv?.investmentEur ?? null
    rows.push({
      id: 'pv-price',
      label: 'Preis der PV-Anlage',
      ...(investmentEur === null
        ? { value: 'noch offen', source: 'fehlt' }
        : { value: exactEur(investmentEur), source: IN_PROJECT }),
    })
  }
  const existing = analysis.existingBatteryAnalysis?.entry.battery
  if (existing) {
    rows.push({
      id: 'existing-storage',
      label: 'Ihr Speicher',
      value: `${kwhText(existing.usableCapacityKwh)} nutzbar`,
      source: STATED,
    })
  }
  const storage = storageMeasureOf(b)
  const id = analysis.recommendation?.batteryId
  const battery = analysis.perBattery.find((e) => e.battery.id === id)?.battery
  if (storage && battery) {
    const meta = batteryCatalogMeta?.[battery.id]
    const { roundTripEfficiency } = analysis.assumptions
    rows.push(
      {
        id: 'storage-price',
        label: 'Preis des Speichers',
        value: `${exactEur(storage.shownInvestmentEur)}${battery.installationCost ? ' mit Einbau' : ''}`,
        source: `Gerätekatalog${meta?.priceAsOf ? `, ${monthYear(meta.priceAsOf, input.country)}` : ''}`,
      },
      ...(roundTripEfficiency === null
        ? []
        : [
            {
              id: 'efficiency' as const,
              label: 'Wirkungsgrad des Speichers',
              value: percentText(roundTripEfficiency * 100),
              source:
                meta?.rteSource === 'datenblatt'
                  ? 'Datenblatt des Herstellers'
                  : meta?.rteSource === 'annahme'
                    ? 'Annahme'
                    : 'Gerätekatalog',
            },
          ]),
    )
  }
  if (!storage && !plannedPv && !existing && analysis.perBattery.length > 0) {
    const count = analysis.perBattery.length
    rows.push({
      id: 'checked-devices',
      label: 'Geprüfte Speicher',
      value: `${number(count)}\u00a0${count === 1 ? 'Gerät' : 'Geräte'}`,
      source: 'Gerätekatalog',
    })
  }
  return rows
}

/** Die Anlagen der Kapitel in ihrer Reihenfolge; ohne Preis hat die PV-Anlage keine Rechnung. */
function plantsOf({ brief: b, pv, storage }: Parts): {
  kind: BriefMeasure['kind']
  measure: BriefMeasure | null
}[] {
  const pvMeasure = [b.measure, b.second].find((m) => m?.kind === 'pv') ?? null
  return [
    ...(pv || pvMeasure ? [{ kind: 'pv' as const, measure: pvMeasure }] : []),
    ...(storage ? [{ kind: 'storage' as const, measure: storageMeasureOf(b) }] : []),
  ]
}

/** Anlagen, für die der Bericht die Steuer rechnet. */
function taxedOf({ brief: b }: Parts): BriefMeasure[] {
  if (b.privat) return []
  if (b.offered) return b.offered.taxEffect && b.offered.tax ? [b.offered] : []
  return b.steps?.tax ? [b.measure, b.second].filter((m) => m !== null) : []
}

const perPlant = (values: { kind: BriefMeasure['kind']; text: string }[]) =>
  values.map(({ kind, text }) => `${text} (${PLANT_NAME[kind]})`).join(' und ')

function calculationRows(parts: Parts): ReportAssumption[] {
  const { brief: b } = parts
  const rows: ReportAssumption[] = [
    {
      id: 'horizon',
      label: 'Zeitraum der Rechnung',
      value: `${b.horizonYears} ${b.horizonYears === 1 ? 'Jahr' : 'Jahre'}`,
      source: 'Annahme',
    },
  ]
  const subsidies = plantsOf(parts).flatMap(({ kind, measure }) =>
    measure?.subsidyEur ? [{ kind, text: exactEur(measure.subsidyEur) }] : [],
  )
  if (subsidies.length > 0) {
    rows.push({
      id: 'subsidy',
      label: 'Förderung',
      value: perPlant(subsidies),
      source: IN_PROJECT,
    })
  }
  const taxed = taxedOf(parts)
  const tax = taxed[0]?.tax
  if (tax) {
    rows.push({
      id: 'tax',
      label: 'Steuer',
      value:
        `${percentText(tax.taxRatePercent)} Steuersatz` +
        (tax.investitionsfreibetragPercent
          ? `, ${percentText(tax.investitionsfreibetragPercent)} Freibetrag`
          : ''),
      source: 'Angabe, bitte mit Steuerberater prüfen',
    })
    const years = taxed.flatMap(({ kind, tax: t }) =>
      t?.depreciationYears
        ? [{ kind, text: `${t.depreciationYears} ${t.depreciationYears === 1 ? 'Jahr' : 'Jahre'}` }]
        : [],
    )
    if (years.length > 0) {
      rows.push({
        id: 'depreciation',
        label: 'Abschreibung',
        value: perPlant(years),
        source: IN_PROJECT,
      })
    }
  }
  return rows
}

function notIncludedOf(parts: Parts): string[] {
  const { brief: b, hasOutlook } = parts
  const plants = plantsOf(parts)
  const onlyOutlook = hasOutlook ? ' (nur im Ausblick)' : ''
  const open = plants.filter(({ measure }) => !measure?.subsidyEur)
  const aging =
    plants.length > 1 ? 'der Anlagen' : plants[0]?.kind === 'pv' ? 'der PV-Anlage' : 'der Batterie'
  return [
    ...(plants.length > 0
      ? [
          ...(open.length === 0
            ? []
            : open.length === plants.length
              ? ['Förderungen, sie sind noch offen']
              : [
                  `Förderung für ${open[0]!.kind === 'pv' ? 'die PV-Anlage' : 'den Speicher'}, sie ist noch offen`,
                ]),
          ...(b.privat || taxedOf(parts).length > 0 ? [] : ['Steuer']),
          'Wartung, Versicherung und Reparaturen',
          'Zinsen für eine Finanzierung',
          `Alterung ${aging}${onlyOutlook}`,
        ]
      : []),
    `Künftige Preisänderungen${onlyOutlook}`,
  ]
}

function goodToKnowOf(input: PdfReportInput, parts: Parts, rows: ReportAssumption[]): string[] {
  const { brief: b, storage } = parts
  return [
    ...(storage && storageMeasureOf(b)?.upperBound
      ? [
          'Die Ersparnis des Speichers ist ein Höchstwert: Er müsste jede Spitze rechtzeitig erkennen.',
        ]
      : []),
    ...(costsIncludePlannedPv(input) ? ['Die PV-Erzeugung schwankt mit dem Wetter.'] : []),
    ...(rows.some((row) => row.id === 'spot-tariff')
      ? [
          'Börsenpreise sind erst im Nachhinein bekannt. In anderen Jahren kann der Vergleich anders ausgehen.',
        ]
      : []),
    ...(b.measuredDays < DAYS_PER_YEAR
      ? [`Gemessen sind ${daysText(b.measuredDays)}, kein ganzes Jahr.`]
      : []),
    'Ändert sich Ihr Verbrauch, ändern sich auch diese Zahlen.',
    'Beträge sind auf ganze Euro gerundet, deshalb sind kleine Abweichungen möglich.',
  ]
}

export function reportAssumptionsOf(input: PdfReportInput, parts: Parts): ReportAssumptions {
  const rows = [
    ...measuredRows(input, parts),
    ...priceRows(input, parts),
    ...plantRows(input, parts),
    ...calculationRows(parts),
  ]
  return {
    rows,
    notIncluded: notIncludedOf(parts),
    goodToKnow: goodToKnowOf(input, parts, rows),
  }
}

// ── Texte ───────────────────────────────────────────────────────────────────────────────────────

export type ReportAssumptionsCopy = {
  subtitle: string
  columns: string[]
  notIncluded: { title: string; items: string[] }
  goodToKnow: { title: string; items: string[] }
  footnotes: string[]
}

export const reportAssumptionsCopy = (
  a: ReportAssumptions,
  priceLabel: string,
): ReportAssumptionsCopy => ({
  subtitle: 'Womit wir gerechnet haben und woher jeder Wert stammt.',
  columns: ['Wert', 'Größe', 'Herkunft'],
  notIncluded: { title: 'Nicht eingerechnet', items: a.notIncluded },
  goodToKnow: { title: 'Was Sie dazu wissen sollten', items: a.goodToKnow },
  footnotes: [
    `Alle Preise ${priceLabel}, wenn nicht anders genannt. Rechenweg und Datenquellen im Einzelnen ` +
      'stehen im Detailbericht, den Sie auf Wunsch bekommen.',
  ],
})
