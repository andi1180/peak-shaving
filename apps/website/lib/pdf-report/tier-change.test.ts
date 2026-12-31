import { describe, expect, it } from 'vitest'
import type { NetworkTierSummary } from 'shared'

import { buildSavingsDonut } from './savings-donut'
import { tierChangesWithStorage } from './tier-change'

const tier = (t: 1 | 2): NetworkTierSummary => ({
  tier: t,
  thresholdHours: 2500,
  usageHours: 2400,
  costTier1Eur: 0,
  costTier2Eur: 0,
  correctionEur: 0,
})

describe('tierChangesWithStorage', () => {
  it('Stufe 1 → 2 wahr, 1 → 1 falsch, ohne Stufen-Daten falsch', () => {
    expect(tierChangesWithStorage({ networkTier: tier(1) }, { networkTier: tier(2) })).toBe(true)
    expect(tierChangesWithStorage({ networkTier: tier(1) }, { networkTier: tier(1) })).toBe(false)
    expect(tierChangesWithStorage({}, { networkTier: tier(2) })).toBe(false)
    expect(tierChangesWithStorage({ networkTier: tier(1) }, undefined)).toBe(false)
  })
})

describe('Beschriftung des Leistungs-Anteils', () => {
  it('mit Stufenwechsel nennt der Ring ihn, sonst nur die Kappung', () => {
    const labelOf = (tierChange?: boolean) =>
      buildSavingsDonut({ switchEur: 1, controlEur: 1, peakEur: 1 }, tierChange)!.segments[2]!.label
    expect(labelOf(true)).toBe('Kappung und Stufenwechsel (Obergrenze)')
    expect(labelOf()).toBe('Spitzenkappung (Obergrenze)')
  })
})
