import { draftPvPeakPowerKwp, lookupPostalCodeCentroid } from 'shared'

import { readPvArraysDraft } from './pv-array-draft'
import { readPvProfileDraft } from './pv-profile-draft'

/**
 * Die Angaben für den Report-Hinweis „PV-Erzeugung geschätzt — nicht gemessen", als Feld von
 * `report_input_meta`. Nur bei tatsächlich abgezogener Schätzreihe (`metadata` aus dem Lauf), sonst
 * entfällt der Schlüssel. Die Wetterjahre kommen aus der Reihe selbst, die Streuung aus dem Entwurf.
 */
export function reportEstimatedPvMeta(
  draft: Record<string, unknown>,
  metadata: { weatherYears: { from: number; to: number } } | undefined,
  project: { postalCode: string | null; country: string },
) {
  if (metadata === undefined) return {}
  const estimate = readPvProfileDraft(draft).estimate
  const postalCode = project.postalCode || null
  return {
    estimatedPv: {
      weatherYears: metadata.weatherYears,
      arrayCount: readPvArraysDraft(draft).length,
      totalPeakPowerKwp: draftPvPeakPowerKwp(draft),
      postalCode,
      locationName:
        postalCode !== null && project.country === 'AT'
          ? (lookupPostalCodeCentroid(postalCode)?.name ?? null)
          : null,
      spread:
        estimate === null
          ? null
          : { meanKwh: estimate.annualKwh, spreadPercent: estimate.spreadPercent },
    },
  }
}
