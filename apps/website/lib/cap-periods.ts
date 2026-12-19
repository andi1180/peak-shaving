import type { BillingModel, DispatchTrace } from 'shared'

import { localDateKey, localMonthIndex } from '@/lib/local-time'

/** Die Kapp-Schwellen eines Geräts und die Zuordnung eines Zeitpunkts zu seiner Schwelle. */
export type CapPeriods = { capKw: number[]; slotOf: (utcMs: number) => number }

/**
 * Monatliche Abrechnung: je Jahr + Monat aus `monthlyCapsChrono`. Ältere Ergebnisse tragen die Liste
 * nicht — dort bleibt es beim Kalendermonat ohne Jahr (`capKwByPeriod`), nachgerechnet wird nichts.
 */
export function capPeriodsOf(
  trace: Pick<DispatchTrace, 'capKwByPeriod' | 'monthlyCapsChrono'> | undefined,
  billingModel: BillingModel,
  timeZone: string,
): CapPeriods {
  const byPeriod = trace?.capKwByPeriod ?? []
  if (billingModel === 'annual_max' || byPeriod.length <= 1) {
    return { capKw: byPeriod, slotOf: () => 0 }
  }
  const chrono = trace?.monthlyCapsChrono
  if (!chrono) return { capKw: byPeriod, slotOf: (ms) => localMonthIndex(ms, timeZone) }

  const slots = new Map(chrono.map((month, slot) => [month.yearMonth, slot]))
  return {
    capKw: chrono.map((month) => month.capKw),
    slotOf: (ms) => slots.get(localDateKey(ms, timeZone).slice(0, 7)) ?? -1,
  }
}
