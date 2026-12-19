import { describe, expect, it } from 'vitest'

import { reportEstimatedPvMeta } from './report-estimated-pv'

describe('reportEstimatedPvMeta', () => {
  const metadata = { weatherYears: { from: 2014, to: 2023 } }
  const draft = {
    _pvArrays: [
      { peakPowerKwp: 100, direction: 'S', slopeDeg: 20 },
      { peakPowerKwp: 45, direction: 'O', slopeDeg: 10 },
    ],
    pvProfileSource: 'generated',
    pvEstimatedAnnualKwh: 150_000,
    pvEstimatedSpreadPercent: 5.8,
    pvEstimatedWeatherYearFrom: 2014,
    pvEstimatedWeatherYearTo: 2023,
  }

  it('trägt Anlage, Ort, Wetterjahre und Streuung; ohne abgezogene Reihe entfällt der Schlüssel', () => {
    const project = { postalCode: '1010', country: 'AT' }
    const { estimatedPv } = reportEstimatedPvMeta(draft, metadata, project) as {
      estimatedPv: Record<string, unknown>
    }
    expect(estimatedPv).toMatchObject({
      weatherYears: { from: 2014, to: 2023 },
      arrayCount: 2,
      totalPeakPowerKwp: 145,
      postalCode: '1010',
      spread: { meanKwh: 150_000, spreadPercent: 5.8 },
    })
    expect(estimatedPv.locationName).toEqual(expect.stringContaining('Wien'))
    expect(reportEstimatedPvMeta(draft, undefined, project)).toEqual({})
  })

  it('lässt Ort und Streuung leer, statt sie zu raten', () => {
    expect(
      reportEstimatedPvMeta({}, metadata, { postalCode: '10115', country: 'DE' }),
    ).toMatchObject({ estimatedPv: { locationName: null, totalPeakPowerKwp: null, spread: null } })
  })
})
