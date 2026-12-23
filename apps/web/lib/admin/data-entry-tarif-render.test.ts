import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_DYNAMIC_TARIFF_BY_COUNTRY, dynamicTariffDraftFields } from 'shared'

import type { MeteringPointSummary } from './metering-points'

/**
 * Der Block „Dynamischer Tarif (Spotvertrag)" erscheint für jedes Projektland — die Station bekommt
 * gar kein Land mehr. Die Actions sind ersetzt — gerendert wird nur die Komponente.
 */
vi.mock('@/lib/admin/data-entry-actions', () => ({
  deleteMeteringPointDynamicTariffAction: async () => ({}),
  deleteMeteringPointTariffComparisonAction: async () => ({}),
  saveMeteringPointDynamicTariffAction: async () => ({}),
  saveMeteringPointTariffComparisonAction: async () => ({}),
  saveMeteringPointAnalysisAssumptionsAction: async () => ({}),
  saveMeteringPointOutlookAssumptionsAction: async () => ({}),
  saveMeteringPointRatesAsOfAction: async () => ({}),
}))

// Der Test-Transformer nutzt die klassische JSX-Laufzeit: `React` muss vor dem Import global stehen.
;(globalThis as { React?: typeof React }).React = React

const { DataEntryTarif } = await import('@/components/admin/data-entry-tarif')

const point = (draft: Record<string, unknown> = {}) =>
  ({ id: '66666666-7777-4888-8999-aaaaaaaaaaaa', draft }) as unknown as MeteringPointSummary

function render(draft: Record<string, unknown> = {}, country: 'AT' | 'DE' = 'AT'): string {
  return renderToStaticMarkup(
    createElement(DataEntryTarif, {
      projectId: '11111111-2222-4333-8444-555555555555',
      meteringPoint: point(draft),
      meteringPointNumber: 1,
      nextHref: null,
      segment: 'betrieb',
      hasKnownTariff: false,
      awattarAverageCtPerKwh: null,
      ratesAsOfChoice: null,
      country,
    }),
  )
}

describe('Tarif-Station — Vergleichstarif', () => {
  const WARNING = 'Ohne Vergleichstarif keine Wechselprüfung Fix ↔ Börse.'
  const MISSING_ORIGIN = 'Quelle und Angebotsdatum fehlen'
  const saved = {
    tariffComparisonProviderName: 'Beispiel Energie',
    tariffComparisonEnergyPriceCtPerKwh: 14.94,
    tariffComparisonBaseFeeEurPerMonth: 3.9,
    tariffComparisonPriceBasis: 'net',
  }

  it('warnt nur ohne gespeicherten Vergleichstarif', () => {
    expect(render()).toContain(WARNING)
    expect(render(saved)).not.toContain(WARNING)
  })

  it('ein Bestandsentwurf ohne Quelle und Datum gilt als gespeichert und trägt den Hilfetext', () => {
    const html = render(saved)
    expect(html).toContain('Beispiel Energie')
    expect(html).toContain('nur Tarife ohne Bindung und ohne Neukundenbonus')
    expect(html).toContain(MISSING_ORIGIN)
    expect(html).toContain('Bearbeiten')
    expect(html).toContain('Vergleichstarif löschen')
    expect(html).not.toContain('name="providerName"')
  })

  it('vollständiger Satz: Quelle und Datum in „Aktuell vermerkt", kein Hinweis', () => {
    const html = render({
      ...saved,
      tariffComparisonSource: 'durchblicker_at',
      tariffComparisonOfferDate: '2026-10-12',
    })
    expect(html).toContain('durchblicker.at')
    expect(html).toContain('12.10.2026')
    expect(html).not.toContain(MISSING_ORIGIN)
  })

  it('eigener Vertrag steht in „Aktuell vermerkt"; das Formular bietet beide Lesarten, Vorgabe Angebot', () => {
    const OWN = 'Künftiger Preis meines eigenen Vertrags'
    expect(render({ ...saved, tariffComparisonRelation: 'own_contract' })).toContain(OWN)
    expect(render(saved)).not.toContain(OWN)
  })

  it.each([
    ['Quelle fehlt', { tariffComparisonOfferDate: '2026-10-12' }],
    ['Datum fehlt', { tariffComparisonSource: 'angebot' }],
    ['ungültige Quelle', { tariffComparisonSource: 'quatsch', tariffComparisonOfferDate: '2026-10-12' }],
  ])('%s: Hinweis', (_, origin) => {
    expect(render({ ...saved, ...origin })).toContain(MISSING_ORIGIN)
  })
})

describe('Tarif-Station — Block „Dynamischer Tarif"', () => {
  it('Block ohne Länderbezug: leer mit Formular, mit AT-Vorbelegung die vermerkten Werte', () => {
    const empty = render()
    expect(empty).toContain('Dynamischer Tarif (Spotvertrag)')
    expect(empty).toContain('name="markupCtPerKwh"')
    expect(empty).toContain('Werte netto. Leer = kein Vergleich mit dem dynamischen Tarif; 0 = bewusst null.')

    const prefilled = render(
      Object.fromEntries(
        dynamicTariffDraftFields(DEFAULT_DYNAMIC_TARIFF_BY_COUNTRY.AT!).map((f) => [f.field, f.value]),
      ),
    )
    expect(prefilled).toContain('Dynamischer Tarif (Spotvertrag)')
    expect(prefilled).toContain('aWATTar HOURLY')
  })

  it('zeigt gespeicherte Werte nach dem Neuladen und statt des Formulars den Löschknopf', () => {
    const de = render({
      dynamicSupplierName: 'Beispiel Spot',
      dynamicMarkupCtPerKwh: 1.5,
      dynamicBaseFeeEurPerMonth: 4.9,
    })
    expect(de).toContain('Beispiel Spot')
    expect(de).toContain('Löschen')
    expect(de).not.toContain('name="markupCtPerKwh"')
  })
})

describe('Tarif-Station — Annahmen für die Wirtschaftlichkeit', () => {
  const NOTICE = 'Ohne Abschreibungsdauer rechnet der Report für den Speicher keine Steuerwirkung.'

  it('Hinweis nur mit Steuersatz oder Freibetrag und ohne Abschreibungsdauer des Speichers', () => {
    expect(render({ taxRatePercent: 23, investitionsfreibetragPercent: 15 })).toContain(NOTICE)
    expect(render({ investitionsfreibetragPercent: 15 })).toContain(NOTICE)
    expect(render({ taxRatePercent: 23, depreciationYears: 10 })).not.toContain(NOTICE)
    expect(render()).not.toContain(NOTICE)
  })

  it('Förderhinweis: Feld mit 120 Zeichen Grenze, gespeicherter Text steht drin', () => {
    const html = render({ subsidyNote: 'Zuschuss für Speicher möglich' })
    expect(html).toContain('Hinweis zur Förderung für den Kunden (optional)')
    expect(html).toContain('maxLength="120"')
    expect(html).toContain('value="Zuschuss für Speicher möglich"')
  })
})

describe('Tarif-Station — Outlook: Preisszenarien', () => {
  it('AT: Standardwerte als Platzhalter, Begründung je Wert, Stand-Datum', () => {
    const html = render()
    expect(html).toContain('Outlook: Preisszenarien')
    expect(html).toContain('name="outlookGridMidPercent"')
    expect(html).toContain('placeholder="2,5"')
    expect(html).toContain('Fraunhofer ISE nennt im Mittel')
    expect(html).toContain('22.12.2026')
    expect(html).not.toContain('Für Deutschland sind keine Standardwerte hinterlegt')
  })

  it('DE: Hinweis statt Standardwerte; ein gespeicherter Projektwert 0 steht im Feld', () => {
    const html = render({ outlookAgingStoragePercent: 0 }, 'DE')
    expect(html).toContain('Für Deutschland sind keine Standardwerte hinterlegt')
    expect(html).toMatch(
      /name="outlookAgingStoragePercent"[^>]*value="0"|value="0"[^>]*name="outlookAgingStoragePercent"/,
    )
  })
})

describe('Tarif-Station — Tarifstand für Netz und Abgaben', () => {
  const html = (choice: unknown, draft: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(DataEntryTarif, {
        projectId: '11111111-2222-4333-8444-555555555555',
        meteringPoint: point(draft),
        meteringPointNumber: 1,
        nextHref: null,
        segment: 'betrieb',
        hasKnownTariff: false,
        awattarAverageCtPerKwh: null,
        country: 'AT',
        ratesAsOfChoice: choice as never,
      }),
    )

  it('bietet „wie bisher" und die Stände nach dem letzten Messtag, mit Abgaben-Hinweis', () => {
    const out = html(
      {
        lastMeasuredDate: '2026-11-30',
        options: [{ date: '2027-01-01', leviesMaintained: false }],
        stored: { date: '2027-01-01', onList: true },
      },
      { ratesAsOfDate: '2027-01-01' },
    )
    expect(out).toContain('Tarifstand für Netz und Abgaben')
    expect(out).toContain('Wie bisher (Zeitraum des Lastgangs)')
    expect(out).toContain('ab 01.01.2027 (Abgaben nicht gepflegt)')
    expect(out).toContain('Der Report lässt sich damit noch nicht erzeugen.')
  })

  it('sagt, wenn das gespeicherte Datum auf keine Zeile mehr zeigt', () => {
    const out = html({
      lastMeasuredDate: '2026-11-30',
      options: [],
      stored: { date: '2027-01-01', onList: false },
    })
    expect(out).toContain('zeigt auf keine gepflegte')
    expect(out).toContain('ab 01.01.2027 (keine Zeile mehr)')
  })
})
