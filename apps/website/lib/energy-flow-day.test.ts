import { describe, expect, it } from 'vitest'

import { flowDayName, threeHourTicks } from '@/components/report/energy-flow-chart'
import { formatTimeLabel } from './local-time'

const TZ = 'Europe/Vienna'

/** Alle Viertelstunden eines Ortstags ab dem UTC-Beginn. */
const dayPoints = (startIso: string, hours: number) =>
  Array.from({ length: hours * 4 }, (_, i) => ({ x: Date.parse(startIso) + i * 15 * 60_000 }))

describe('Tagesbild', () => {
  it('Tagesname: „teuerste" nur, wenn der Tag aus demselben Lastgang wie die Spitzengebühr stammt', () => {
    expect(flowDayName('worst_caught_peak', false)).toBe('Teuerste abgefangene Spitze')
    expect(flowDayName('worst_caught_peak', true)).toBe('Beispiel für eine abgefangene Spitze')
    expect(flowDayName('pv_strong', true)).toBe('Starke PV-Einspeisung')
  })

  it.each([
    ['normaler Tag', '2026-06-14T22:00:00Z', 24],
    ['Beginn der Sommerzeit', '2026-03-28T23:00:00Z', 23],
    ['Ende der Sommerzeit', '2026-10-24T22:00:00Z', 25],
  ])('Achse alle drei Stunden Ortszeit: %s', (_, start, hours) => {
    const labels = threeHourTicks(dayPoints(start, hours), TZ).map((ms) => formatTimeLabel(ms, TZ))
    expect(labels).toEqual(['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00'])
  })
})
