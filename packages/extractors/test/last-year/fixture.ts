import type { SpotPriceSeriesInput } from 'shared'
import { netzNoeLastgangCsv, netzNoeLastgangRows } from 'shared/fixtures'

import * as year from '../golden/gewerbe-geplante-pv-kappung/fixture'

/**
 * Der synthetische Gewerbefall (01.12.2025–30.11.2026) mit 31 Tagen davor: 396 Tage ab 31.10.2025.
 * Die 31 Tage tragen deutlich höhere Werte und die höchste Spitze der Datei — gehen sie in eine Zahl
 * ein, fällt es auf.
 */

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const EXTRA_DAYS = 31
const EXTRA_FROM_MS = Date.parse('2025-10-31T00:00:00Z')

/** Dieselbe Datei wie im Golden-Fall: die letzten 365 Tage. */
export const buildYearCsv = year.buildLoadProfileCsv

export function buildLongCsv(): string {
  const isoDays = Array.from({ length: EXTRA_DAYS }, (_, d) =>
    new Date(EXTRA_FROM_MS + d * DAY_MS).toISOString().slice(0, 10),
  )
  const extra = netzNoeLastgangCsv(
    netzNoeLastgangRows(isoDays).map(({ stamp }) => ({
      stamp,
      kwh: stamp === '12.11.2025 10:15' ? 105 : 40 + (Number(stamp.slice(11, 13)) % 6),
    })),
  )
  const [, ...yearRows] = buildYearCsv().split('\r\n')
  return extra + yearRows.join('\r\n')
}

/** Spotpreise des Golden-Falls, davor 31 Tage zum doppelten Preis. */
export function buildLongSpotPrices(): SpotPriceSeriesInput {
  const series = year.buildSpotPrices()
  const startMs = Date.parse(series.prices[0]!.tsStart)
  const extra = Array.from({ length: EXTRA_DAYS * 24 }, (_, i) => {
    const ms = startMs - (EXTRA_DAYS * 24 - i) * HOUR_MS
    return {
      ...series.prices[0]!,
      tsStart: new Date(ms).toISOString(),
      tsEnd: new Date(ms + HOUR_MS).toISOString(),
      ctPerKwh: 20 + (i % 24) / 2,
    }
  })
  return { ...series, prices: [...extra, ...series.prices] }
}

/** Gemessene PV-Erzeugung über alle 396 Tage (Stempel UTC), Mittagsglocke. */
export function buildUploadedPvCsv(timestamps: string[]): string {
  const rows = timestamps.map((ts) => {
    const hour = new Date(ts).getUTCHours()
    return `${ts};${hour >= 8 && hour < 14 ? 30 - 5 * Math.abs(11 - hour) : 0}`
  })
  return ['Zeitstempel;Erzeugung (kW)', ...rows].join('\n')
}

/** Geplante PV mit neuem Preis des eigenen Vertrags. */
export const OWN_CONTRACT_PLANNED_PV_DRAFT: Record<string, unknown> = {
  ...year.PLANNED_PV_DRAFT,
  estimatedPvPeakMode: 'measured_peaks',
  energyPriceCtPerKwh: 8,
  supplierSurchargeCtPerKwh: 2.35,
  tariffComparisonProviderName: 'Synthetik Energie',
  tariffComparisonEnergyPriceCtPerKwh: 7,
  tariffComparisonBaseFeeEurPerMonth: 12,
  tariffComparisonPriceBasis: 'net',
  tariffComparisonRelation: 'own_contract',
}

export const UPLOADED_PV_DRAFT: Record<string, unknown> = {
  ...year.BASE_DRAFT,
  hasPv: true,
  pvStage: 'existing',
  pvSourceDocumentId: 'pv-erzeugung',
}
