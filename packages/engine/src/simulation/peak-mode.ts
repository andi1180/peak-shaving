import type { EstimatedPvPeakMode, LoadProfile } from 'shared'

export type { EstimatedPvPeakMode }

/**
 * Spitzenkappung bei GESCHÄTZTER, vom Lastgang abgezogener PV (`pvSource: 'estimated'`).
 *
 *   • `'blocked'` (Vorgabe): keine Spitzenkappung, Blocker `estimated_pv`.
 *   • `'measured_peaks'`: Pessimismus-Regel — die PV darf eine abgerechnete Spitze nie senken.
 *     Spitzen heute, Schwelle, Reserve und abgerechnete Spitze mit Speicher kommen aus dem
 *     GEMESSENEN Lastgang ohne PV-Abzug; Fahrplan und Energie laufen auf dem Netto-Lastgang. Es
 *     bleibt bei einem Dispatch.
 *
 * Bewusst akzeptiert: der Fahrplan lädt auch „im Schatten der PV", also mit einer Ladeleistung, die
 * nur dank der Erzeugung unter der Schwelle bleibt. Ein reales EMS regelt am Zähler und nimmt sie
 * zurück, wenn die PV einbricht; die Spitzensicherheit hängt an Schwelle und Reserve.
 *
 * Das Nachladen bis zur Reserve ist dagegen pessimistisch begrenzt: gemessener Bezug + Ladeleistung
 * ≤ Schwelle, auch im PV-Überschuss (`runCombinedDispatch`, `measuredDraws`). Damit folgt der
 * Ladestand der Reserve, die auf demselben gemessenen Lastgang gerechnet ist.
 *
 * Liefert den gemessenen Lastgang der Spitzenseite — nur im aktiven Modus, sonst `undefined`.
 */
export function measuredPeakLoad(
  loadProfile: LoadProfile,
  options: { estimatedPvPeakMode?: EstimatedPvPeakMode; measuredLoad?: LoadProfile },
): LoadProfile | undefined {
  if (options.estimatedPvPeakMode !== 'measured_peaks' || loadProfile.pvSource !== 'estimated') {
    return undefined
  }
  const measured = options.measuredLoad
  if (!measured || measured.pvSource === 'estimated') {
    throw new Error("estimatedPvPeakMode 'measured_peaks' braucht den gemessenen Lastgang.")
  }
  // Zugeordnet wird je Index — eine verschobene Reihe ergäbe still falsche Schwellen.
  if (
    measured.readings.length !== loadProfile.readings.length ||
    measured.readings.some((r, i) => r.ts !== loadProfile.readings[i]!.ts)
  ) {
    throw new Error('Gemessener Lastgang und Netto-Lastgang haben verschiedene Zeitstempel.')
  }
  return measured
}
