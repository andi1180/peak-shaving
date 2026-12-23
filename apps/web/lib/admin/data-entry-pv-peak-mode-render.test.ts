import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { MeteringPointSummary } from './metering-points'

/** Die Checkbox „Lastspitzen vorsichtig rechnen" in der PV-Station: nur bei geplanter PV, Stand aus dem Entwurf. */
vi.mock('@/lib/admin/data-entry-actions', () => ({
  addPvArraysFromScanAction: async () => ({}),
  deleteMeteringPointPvAction: async () => ({}),
  deleteMeteringPointPvArrayAction: async () => ({}),
  extractPvArrayTextAction: async () => ({}),
  generatePvProfileAction: async () => ({}),
  saveMeteringPointPvArrayAction: async () => ({}),
  saveMeteringPointPvChoiceAction: async () => ({}),
  saveMeteringPointPvInvestmentAction: async () => ({}),
  saveMeteringPointPvPeakModeAction: async () => ({}),
  scanPvDesignAction: async () => ({}),
  uploadMeteringPointPvProfileAction: async () => ({}),
}))

// Der Test-Transformer nutzt die klassische JSX-Laufzeit: `React` muss vor dem Import global stehen.
;(globalThis as { React?: typeof React }).React = React

const { DataEntryPv } = await import('@/components/admin/data-entry-pv')

const LABEL =
  'Lastspitzen vorsichtig rechnen: geplante PV bei den Spitzen nicht anrechnen (empfohlen)'

function render(draft: Record<string, unknown>, segment: 'privat' | 'betrieb' | null = null): string {
  return renderToStaticMarkup(
    createElement(DataEntryPv, {
      projectId: '11111111-2222-4333-8444-555555555555',
      meteringPoint: {
        id: '66666666-7777-4888-8999-aaaaaaaaaaaa',
        draft,
        coveredFrom: null,
        coveredTo: null,
      } as unknown as MeteringPointSummary,
      meteringPointNumber: 1,
      maxBytes: 1,
      designMaxBytes: 1,
      customerLabel: 'Test',
      postalCode: null,
      country: 'AT',
      nextHref: null,
      segment,
    }),
  )
}

const checkbox = (html: string) => /<input[^>]*name="peakMode"[^>]*>/.exec(html)?.[0]

describe('PV-Station — Lastspitzen bei geplanter PV', () => {
  const planned = { hasPv: true, pvStage: 'planned' }

  it('angehakt nur bei gespeichertem `measured_peaks`; ohne Schlüssel und bei `blocked` aus', () => {
    const on = render({ ...planned, estimatedPvPeakMode: 'measured_peaks' })
    expect(on).toContain(LABEL)
    expect(on).toContain('rechnet der Report bei geplanter PV keine Spitzenkappung.')
    expect(checkbox(on)).toContain('checked=""')
    for (const draft of [planned, { ...planned, estimatedPvPeakMode: 'blocked' }]) {
      expect(checkbox(render(draft))).toBeDefined()
      expect(checkbox(render(draft))).not.toContain('checked')
    }
  })

  it('fehlt ohne Antwort, ohne PV und bei bestehender PV', () => {
    for (const draft of [{}, { hasPv: false }, { hasPv: true, pvStage: 'existing' }, { hasPv: true }]) {
      expect(checkbox(render(draft))).toBeUndefined()
    }
  })
})

const investment = (html: string) => /<input[^>]*name="pvInvestment"[^>]*>/.exec(html)?.[0]

describe('PV-Station — Investition der geplanten PV', () => {
  it('steht nur bei geplanter PV, mit dem gespeicherten Stand', () => {
    const planned = { hasPv: true, pvStage: 'planned' }
    const html = render({ ...planned, pvInvestmentEurNet: 145_000.5 })
    expect(html).toContain('Investition PV-Anlage (€, netto, optional)')
    expect(html).toContain(
      'Für die Amortisation der PV im Report. Ohne Angabe zeigt der Report nur den jährlichen Wert.',
    )
    expect(investment(html)).toContain('value="145000,5"')
    expect(investment(render(planned))).toContain('value=""')
    for (const draft of [{}, { hasPv: false }, { hasPv: true, pvStage: 'existing' }]) {
      expect(investment(render(draft))).toBeUndefined()
    }
  })
})

describe('PV-Station — Förderung und Abschreibungsdauer der geplanten PV', () => {
  const planned = { hasPv: true, pvStage: 'planned', pvInvestmentEurNet: 100_000 }
  const field = (html: string, name: string) => new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0]

  it('Förderung immer, Abschreibungsdauer nur im Gewerbepfad, jeweils mit gespeichertem Stand', () => {
    const betrieb = render({ ...planned, pvSubsidyEurNet: 20_000, pvDepreciationYears: 20 }, 'betrieb')
    expect(field(betrieb, 'pvSubsidy')).toContain('value="20000"')
    expect(field(betrieb, 'pvDepreciationYears')).toContain('value="20"')
    expect(betrieb).toContain('name="taxFields"')
    expect(betrieb).toContain('Angaben speichern')

    const privat = render({ ...planned, pvSubsidyEurNet: 20_000, pvDepreciationYears: 20 }, 'privat')
    expect(field(privat, 'pvSubsidy')).toContain('value="20000"')
    expect(field(privat, 'pvDepreciationYears')).toBeUndefined()
    expect(privat).not.toContain('name="taxFields"')
  })
})
