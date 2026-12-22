import { describe, expect, it } from 'vitest'

import { OUTLOOK_DRAFT_KEYS, OUTLOOK_REASON_DRAFT_KEY } from './metering-point-draft'
import {
  OUTLOOK_VALUE_KEYS,
  PRICE_OUTLOOK_TABLE,
  isOutlookValueInRange,
  outlookScenariosOrdered,
  parseResolvedOutlookAssumptions,
  resolveOutlookAssumptions,
} from './price-outlook'

const DATE = '2026-12-22'
const REASON = 'Kunde hat einen Festpreisvertrag bis 2029.'

/** Alle acht Werte als Projektangabe — für DE der einzige Weg zu einem Outlook. */
function fullDraft(): Record<string, unknown> {
  return {
    [OUTLOOK_DRAFT_KEYS.energyLow]: -1,
    [OUTLOOK_DRAFT_KEYS.energyMid]: 2,
    [OUTLOOK_DRAFT_KEYS.energyHigh]: 5,
    [OUTLOOK_DRAFT_KEYS.gridLow]: 0,
    [OUTLOOK_DRAFT_KEYS.gridMid]: 3,
    [OUTLOOK_DRAFT_KEYS.gridHigh]: 6,
    [OUTLOOK_DRAFT_KEYS.agingPv]: 0.5,
    [OUTLOOK_DRAFT_KEYS.agingStorage]: 2,
    [OUTLOOK_REASON_DRAFT_KEY]: REASON,
  }
}

describe('PRICE_OUTLOOK_TABLE', () => {
  it('jeder Wert trägt Begründung und Fundstelle, liegt im Bereich, Niedrig ≤ Mittel ≤ Hoch', () => {
    expect(PRICE_OUTLOOK_TABLE.length).toBeGreaterThan(0)
    for (const entry of PRICE_OUTLOOK_TABLE) {
      for (const key of OUTLOOK_VALUE_KEYS) {
        const value = entry.values[key]
        expect(value.reason.trim(), `${entry.country} ${key}`).not.toBe('')
        expect(value.sourceNote.trim(), `${entry.country} ${key}`).not.toBe('')
        expect(isOutlookValueInRange(key, value.percentPerYear)).toBe(true)
      }
      expect(outlookScenariosOrdered((key) => entry.values[key].percentPerYear)).toBe(true)
    }
    expect(PRICE_OUTLOOK_TABLE.some((entry) => entry.country === 'DE')).toBe(false)
  })
})

describe('resolveOutlookAssumptions', () => {
  it('AT ohne Angaben: alle acht Werte aus der Tabelle', () => {
    const resolved = resolveOutlookAssumptions('AT', DATE, {})
    expect(resolved?.statedOn).toBe('2026-12-22')
    for (const key of OUTLOOK_VALUE_KEYS) {
      expect(resolved?.values[key].origin).toBe('default')
    }
    expect(resolved?.values.gridMid).toEqual({
      percentPerYear: 2.5,
      basis: 'sourced',
      reason: PRICE_OUTLOOK_TABLE[0]!.values.gridMid.reason,
      origin: 'default',
    })
    // Die interne Fundstelle reist nicht mit.
    expect(JSON.stringify(resolved)).not.toContain('sourceNote')
  })

  it('AT mit einem Projektwert: nur dieser stammt aus dem Projekt, mit dessen Begründung', () => {
    const resolved = resolveOutlookAssumptions('AT', DATE, {
      [OUTLOOK_DRAFT_KEYS.energyHigh]: 6,
      [OUTLOOK_REASON_DRAFT_KEY]: REASON,
    })
    expect(resolved?.values.energyHigh).toEqual({
      percentPerYear: 6,
      basis: 'assumed',
      reason: REASON,
      origin: 'project',
    })
    expect(resolved?.values.energyMid.origin).toBe('default')
  })

  it('Projektwert 0 gilt als gesetzt, nicht als leer', () => {
    const resolved = resolveOutlookAssumptions('AT', DATE, {
      [OUTLOOK_DRAFT_KEYS.agingStorage]: 0,
      [OUTLOOK_REASON_DRAFT_KEY]: REASON,
    })
    expect(resolved?.values.agingStorage).toMatchObject({ percentPerYear: 0, origin: 'project' })
  })

  it('Projektwert ohne gültige Begründung ergibt keinen Outlook', () => {
    expect(resolveOutlookAssumptions('AT', DATE, { [OUTLOOK_DRAFT_KEYS.energyHigh]: 6 })).toBeNull()
  })

  it('DE leer: null; DE vollständig: alles aus dem Projekt, ohne Tabellenstand', () => {
    expect(resolveOutlookAssumptions('DE', DATE, {})).toBeNull()
    const partial = fullDraft()
    delete partial[OUTLOOK_DRAFT_KEYS.agingPv]
    expect(resolveOutlookAssumptions('DE', DATE, partial)).toBeNull()

    const resolved = resolveOutlookAssumptions('DE', DATE, fullDraft())
    expect(resolved?.statedOn).toBeNull()
    for (const key of OUTLOOK_VALUE_KEYS) {
      expect(resolved?.values[key]).toMatchObject({
        origin: 'project',
        basis: 'assumed',
        reason: REASON,
      })
    }
  })

  it('vor dem Beginn der AT-Tabelle gibt es keinen Standard', () => {
    expect(resolveOutlookAssumptions('AT', '2026-12-21', {})).toBeNull()
  })
})

describe('parseResolvedOutlookAssumptions', () => {
  it('liest eine aufgelöste Fassung unverändert zurück, kaputte Werte ergeben null', () => {
    const resolved = resolveOutlookAssumptions('AT', DATE, {})
    expect(parseResolvedOutlookAssumptions(JSON.parse(JSON.stringify(resolved)))).toEqual(resolved)

    const broken = JSON.parse(JSON.stringify(resolved))
    broken.values.gridHigh.percentPerYear = 99
    expect(parseResolvedOutlookAssumptions(broken)).toBeNull()
    const noReason = JSON.parse(JSON.stringify(resolved))
    noReason.values.agingPv.reason = ' '
    expect(parseResolvedOutlookAssumptions(noReason)).toBeNull()
    expect(parseResolvedOutlookAssumptions('kaputt')).toBeNull()
  })
})
