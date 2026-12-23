import type {
  BatteryCandidate,
  GridTariffRowInput,
  LevyPeriodInput,
  SpotPriceSeriesInput,
} from 'shared'
import { netzNoeLastgangCsv, netzNoeLastgangRows } from 'shared/fixtures'

/**
 * Vollständig synthetischer Gewerbefall mit GEPLANTER PV, als Formel statt als Datei: exakt
 * reproduzierbar, und eine Änderung steht im Diff. Zeitraum lokal 01.12.2025 – 30.11.2026.
 */

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const FIRST_DAY_MS = Date.parse('2025-12-01T00:00:00Z')
const DAYS = 365
const HOURS_PER_YEAR = 8760

/** Deterministischer Wert in [0, 1) aus ganzen Zahlen — keine Zufallsquelle. */
const wobble = (n: number, salt: number): number => ((n * 7919 + salt * 104_729) % 1000) / 1000
const round = (value: number, digits: number): number => Number(value.toFixed(digits))

/** Einzelne Spitzen-Viertelstunden: Ortstag → [Stunde, kW zusätzlich]. Die am 14.01. liegt vor Sonnenaufgang. */
const SPIKES: Record<string, [hour: number, kw: number]> = {
  '2026-01-14': [6.5, 88],
  '2026-03-18': [12.25, 74],
  '2026-06-09': [11.75, 96],
  '2026-09-23': [13, 81],
}

/** Leistung (kW) eines Ortszeit-Slots: Grundlast, Arbeitstag, Mittagsspitze und einzelne Ausreisser. */
function loadKw(isoDay: string, hour: number): number {
  const ms = Date.parse(`${isoDay}T00:00:00Z`)
  const day = (ms - FIRST_DAY_MS) / DAY_MS
  const weekend = [0, 6].includes(new Date(ms).getUTCDay())
  const working = !weekend && hour >= 6 && hour < 18 ? 34 + 8 * wobble(day, 1) : 0
  const midday = !weekend && hour >= 11 && hour < 13 ? 28 + 42 * wobble(day, 2) : 0
  const spike = SPIKES[isoDay]
  return 19 + working + midday + (spike && hour === spike[0] ? spike[1] : 0)
}

/** Der gemessene Lastgang als Netz-NÖ-Export (kWh je Viertelstunde, Stempel = Intervallende). */
export function buildLoadProfileCsv(): string {
  const isoDays = Array.from({ length: DAYS }, (_, d) =>
    new Date(FIRST_DAY_MS + d * DAY_MS).toISOString().slice(0, 10),
  )
  const rows = isoDays.flatMap((isoDay) =>
    netzNoeLastgangRows([isoDay]).map(({ stamp }) => {
      const endHour = Number(stamp.slice(11, 13)) + Number(stamp.slice(14, 16)) / 60
      const hour = (endHour === 0 ? 24 : endHour) - 0.25
      return { stamp, kwh: round(loadKw(isoDay, hour) / 4, 4) }
    }),
  )
  return netzNoeLastgangCsv(rows)
}

/** Stundenreihe (kW, UTC-Referenzjahr) einer Fläche: Tagesbogen um `noonUtc` × Jahreszeit × Bewölkung. */
function arrayHourlyKw(kwp: number, noonUtc: number): number[] {
  return Array.from({ length: HOURS_PER_YEAR }, (_, i) => {
    const day = Math.floor(i / 24)
    const season = 0.55 - 0.35 * Math.cos(((day + 10) / 365) * 2 * Math.PI)
    const cloud = 0.35 + 0.65 * wobble(day, 3)
    const arc = Math.max(0, Math.cos((((i % 24) + 0.5 - noonUtc) / 12) * Math.PI))
    return round(kwp * season * cloud * arc, 3)
  })
}

/** Zwei Flächen: 110 kWp Süd 15° und 35 kWp Ost 10° (Bogen am Vormittag). */
export function buildPvHourlySeries(): number[][] {
  return [arrayHourlyKw(110, 11), arrayHourlyKw(35, 9.5)]
}

/** Stündliche Spotreihe (netto): Mittagstal im Sommer, Morgen- und Abendspitze. */
export function buildSpotPrices(): SpotPriceSeriesInput {
  const startMs = FIRST_DAY_MS - HOUR_MS
  const prices = Array.from({ length: DAYS * 24 }, (_, i) => {
    const ms = startMs + i * HOUR_MS
    const day = Math.floor(i / 24)
    const hour = new Date(ms).getUTCHours()
    const summer = 0.5 - 0.5 * Math.cos(((day - 20) / 365) * 2 * Math.PI)
    const valley = hour >= 9 && hour < 15 ? -5 * summer : 0
    const evening = hour >= 16 && hour < 20 ? 5 : 0
    return {
      tsStart: new Date(ms).toISOString(),
      tsEnd: new Date(ms + HOUR_MS).toISOString(),
      ctPerKwh: round(9 + valley + evening + 3 * wobble(day, 4), 3),
      priceBasis: 'net',
    }
  })
  return { prices, complete: true, missingRanges: [] }
}

/** Netzentgelt-Zeile NE 6, Sätze von Hand gesetzt — kein Preisblatt. */
export const GRID_TARIFF_ROWS: GridTariffRowInput[] = [
  {
    validFrom: '2025-01-01',
    validUntil: null,
    netzverlustCtPerKwh: 0.35,
    grundpreisAmount: 66,
    grundpreisUnit: 'eur_per_kw_year',
    messpreisAmount: 55,
    messpreisUnit: 'eur_per_month',
    priceBasis: 'net',
    windows: [
      {
        label: 'normal',
        monthDayFrom: null,
        monthDayTo: null,
        timeFrom: '00:00:00',
        timeTo: '24:00:00',
        ctPerKwh: 2.1,
      },
    ],
  },
]

/** Tarifstand 2027, synthetisch: 55 €/kW·a, 1,8 ct Arbeitspreis, 0,25 ct Netzverlust, kein Messpreis. */
export const GRID_TARIFF_ROW_2027: GridTariffRowInput = {
  validFrom: '2027-01-01',
  validUntil: null,
  netzverlustCtPerKwh: 0.25,
  grundpreisAmount: 55,
  grundpreisUnit: 'eur_per_kw_year',
  priceBasis: 'net',
  windows: [{ ...GRID_TARIFF_ROWS[0]!.windows[0]!, ctPerKwh: 1.8 }],
}

/** Die Zeile oben, bis Ende 2026 begrenzt, gefolgt von der Zeile 2027. */
export const GRID_TARIFF_ROWS_WITH_2027: GridTariffRowInput[] = [
  { ...GRID_TARIFF_ROWS[0]!, validUntil: '2026-12-31' },
  GRID_TARIFF_ROW_2027,
]

/** Abgaben 2027 (Elektrizitätsabgabe 1,5 ct, alles andere 0) — gleich dem Plan aus `levies.ts` für Netz NÖ, NE 6. */
export const LEVY_PERIOD_2027: LevyPeriodInput = {
  validFrom: '2027-01-01',
  validUntil: '2027-12-31',
  elektrizitaetsabgabeCtPerKwh: 1.5,
  eagFoerderbeitragCtPerKwh: 0,
  eagFoerderbeitragGrundpreisAmount: 0,
  eagFoerderbeitragGrundpreisUnit: 'eur_per_kw_year',
  eagPauschaleEurPerYear: 0,
  gebrauchsabgabeRate: 0,
}

const device = (usableCapacityKwh: number, maxPowerKw: number, pricePerKwh: number) =>
  ({
    id: `synthetisch-${usableCapacityKwh}-${maxPowerKw}`,
    name: `Synthetik ${usableCapacityKwh} kWh / ${maxPowerKw} kW`,
    manufacturer: 'Synthetik',
    class: 'commercial',
    usableCapacityKwh,
    maxPowerKw,
    roundTripEfficiency: 0.9,
    pricePerKwh,
    inverterIncluded: true,
    requiresFoundation: false,
    controlType: 'dynamic',
  }) satisfies BatteryCandidate

export const BATTERY_CATALOG: BatteryCandidate[] = [
  device(30, 15, 420),
  device(60, 30, 360),
  device(100, 50, 320),
  device(200, 100, 280),
]

/** Der Wizard-Entwurf OHNE PV; die PV-Schlüssel kommen in `PLANNED_PV_DRAFT` dazu. */
export const BASE_DRAFT: Record<string, unknown> = {
  netzebene: 'NE 6',
  netzbetreiber: 'netz_noe',
  billingModel: 'monthly_max_sum',
  leistungspreisEurPerKwYear: 66,
  minBillableKw: 0,
  energyPriceCtPerKwh: 11.5,
  supplierSurchargeCtPerKwh: 2.48,
  supplierBaseFeeEurPerMonth: 12,
  supplierPriceBasis: 'net',
  arbeitspreisNetzCtPerKwh: 2.1,
  einspeiseverguetungCtPerKwh: 5,
}

export const PLANNED_PV_DRAFT: Record<string, unknown> = {
  ...BASE_DRAFT,
  hasPv: true,
  pvStage: 'planned',
  _pvArrays: [
    { slopeDeg: 15, direction: 'S', peakPowerKwp: 110 },
    { slopeDeg: 10, direction: 'O', peakPowerKwp: 35 },
  ],
  pvProfileSource: 'generated',
  pvGeneratedDocumentId: 'pv-erzeugung',
}
