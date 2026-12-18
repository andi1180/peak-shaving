import type { BatteryCandidate, LoadProfile } from 'shared'

const SLOTS_PER_DAY = 96
/** 05.01.2025 00:00 Wiener Zeit — ab hier decken die eingefrorenen Preisdaten der Bäckerei. */
const START_MS = Date.UTC(2025, 0, 4, 23)

/** Deterministischer Wert in [0, 1) je Tag — keine Zufallsquelle, jeder Lauf ist gleich. */
const wobble = (day: number, salt: number): number => {
  const x = Math.sin(day * 12.9898 + salt * 78.233) * 43758.5453
  return x - Math.floor(x)
}

/** Synthetischer Verbrauch 2025 mit Mittagsspitzen (kW, Viertelstunden ab 05.01.2025). */
export function middayPeakLoad(days = 360): LoadProfile {
  const readings: LoadProfile['readings'] = []
  for (let day = 0; day < days; day++) {
    const weekend = [0, 6].includes(new Date(Date.UTC(2025, 0, 5 + day)).getUTCDay())
    const peakKw = weekend ? 0 : 40 + 60 * wobble(day, 1)
    for (let slot = 0; slot < SLOTS_PER_DAY; slot++) {
      const hour = slot / 4
      const working = !weekend && hour >= 6 && hour < 17 ? 35 : 0
      const midday = hour >= 10.5 && hour < 11.75 ? peakKw : 0
      readings.push({
        ts: new Date(START_MS + (day * SLOTS_PER_DAY + slot) * 900_000).toISOString(),
        gridPowerKw: 18 + 4 * Math.sin((hour / 24) * 2 * Math.PI) + working + midday,
      })
    }
  }
  return { readings, intervalMinutes: 15, timezoneMeta: 'Europe/Vienna', source: 'import_only' }
}

/** Synthetische PV-Erzeugung (kW) zu denselben Zeitstempeln: Tagesbogen × Jahreszeit × Bewölkung. */
export function syntheticPvKw(load: LoadProfile, kwp: number): number[] {
  return load.readings.map((_, i) => {
    const day = Math.floor(i / SLOTS_PER_DAY)
    const hour = (i % SLOTS_PER_DAY) / 4
    const season = 0.6 - 0.35 * Math.cos(((day + 10) / 365) * 2 * Math.PI)
    const cloud = 0.15 + 0.85 * wobble(day, 2)
    return kwp * season * cloud * Math.max(0, Math.sin(((hour - 5) / 13) * Math.PI))
  })
}

const device = (id: string, kwh: number, kw: number, extra: Partial<BatteryCandidate> = {}) =>
  ({
    id,
    name: id,
    manufacturer: 'Synthetisch',
    class: 'commercial',
    usableCapacityKwh: kwh,
    maxPowerKw: kw,
    roundTripEfficiency: 0.9,
    pricePerKwh: 350,
    inverterIncluded: true,
    requiresFoundation: false,
    controlType: 'dynamic',
    ...extra,
  }) satisfies BatteryCandidate

export const PEAK_DEVICES: BatteryCandidate[] = [
  device('klein-30-15', 30, 15),
  device('mittel-60-30', 60, 30),
  device('gross-120-60', 120, 60),
]
export const STATIC_DEVICE: BatteryCandidate = device('statisch-60-30', 60, 30, {
  controlType: 'static',
})
