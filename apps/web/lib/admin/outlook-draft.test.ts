import { describe, expect, it } from 'vitest'

import { outlookStatedOnIsStale } from './outlook-draft'

describe('outlookStatedOnIsStale', () => {
  it('genau 12 Monate gelten noch, ab dem Folgetag ist der Stand alt', () => {
    expect(outlookStatedOnIsStale('2026-12-22', '2027-12-22')).toBe(false)
    expect(outlookStatedOnIsStale('2026-12-22', '2027-12-23')).toBe(true)
  })
})
