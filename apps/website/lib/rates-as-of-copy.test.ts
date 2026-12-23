import { describe, expect, it } from 'vitest'

import { ratesAsOfNoticeText, ratesAsOfShortSentence } from './rates-as-of-copy'

const loadProfile = {
  readings: [
    { ts: '2025-11-30T23:00:00.000Z', gridPowerKw: 1 },
    { ts: '2026-11-30T22:45:00.000Z', gridPowerKw: 1 },
  ],
  timezoneMeta: 'Europe/Vienna',
}
const info = (demand: number, draft: number | null) => ({
  ratesAsOf: {
    date: '2027-01-01',
    demandPriceEurPerKwYear: demand,
    draftDemandPriceEurPerKwYear: draft,
  },
})

describe('Sätze zum gewählten Tarifstand', () => {
  it('nennt Stand, gemessenen Zeitraum und den geänderten Leistungspreis', () => {
    // `formatEur2` setzt ein geschütztes Leerzeichen nach dem €-Zeichen.
    expect(ratesAsOfNoticeText(info(55, 66), loadProfile)?.replace(/\u00a0/g, ' ')).toBe(
      'Netzentgelte und Abgaben sind in diesem Report mit den Sätzen ab 01.01.2027 gerechnet. ' +
        'Verbrauch und Börsenpreise stammen aus dem gemessenen Zeitraum vom 01.12.2025 bis 30.11.2026. ' +
        '„Heute" bedeutet deshalb: Ihr bisheriger Energiepreis mit diesen Netzentgelten und Abgaben. ' +
        'Der Leistungspreis beträgt damit € 55,00 je kW und Jahr statt bisher € 66,00. ' +
        'Erneuerbaren-Förderbeitrag und Erneuerbaren-Förderpauschale sind für 2027 ausgesetzt und deshalb mit 0 gerechnet.',
    )
  })

  it('der Satz zu ausgesetzten Abgaben steht nur für Österreich und nur bei einem Datum in 2027', () => {
    expect(ratesAsOfNoticeText(info(55, 66), loadProfile, 'DE')).not.toContain('ausgesetzt')
    const dated2026 = { ratesAsOf: { ...info(55, 66).ratesAsOf, date: '2026-12-01' } }
    expect(ratesAsOfNoticeText(dated2026, loadProfile, 'AT')).not.toContain('ausgesetzt')
  })

  it('ohne Änderung oder ohne Leistungspreis entfällt der Leistungspreis-Satz; ohne Wahl gar nichts', () => {
    expect(ratesAsOfNoticeText(info(66, 66), loadProfile)).not.toContain('Leistungspreis')
    expect(ratesAsOfNoticeText(info(0, null), loadProfile)).not.toContain('Leistungspreis')
    expect(ratesAsOfNoticeText({}, loadProfile)).toBeNull()
    expect(ratesAsOfShortSentence({})).toBeNull()
  })
})
