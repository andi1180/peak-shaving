'use server'

import { ESTIMATED_PV_PEAK_MODE_DRAFT_KEY, readPvStage, type EstimatedPvPeakMode } from 'shared'

import { setDraftField } from '@/lib/project-chat/draft'
import {
  GENERIC,
  UNKNOWN_PROJECT,
  UUID,
  readProjectId,
  updateMeteringPointDraft,
} from './data-entry-actions-shared'
import type { AdminState } from './schema'

/**
 * Spitzenkappung mit geplanter PV an- oder abwählen (Checkbox `peakMode` der PV-Station).
 *
 * Abgehakt wird `'blocked'` GESPEICHERT und nicht gelöscht — das ist eine Entscheidung. Ist die
 * Anlage inzwischen nicht mehr als geplant erfasst (zweiter Tab), wird nichts gesetzt.
 */
export async function saveMeteringPointPvPeakModeAction(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  const projectId = readProjectId(formData)
  if (projectId === null) return { formError: UNKNOWN_PROJECT }

  const meteringPointId = String(formData.get('meteringPointId') ?? '')
  if (!UUID.test(meteringPointId)) return { formError: GENERIC }

  const mode: EstimatedPvPeakMode =
    formData.get('peakMode') === 'measured_peaks' ? 'measured_peaks' : 'blocked'

  let planned = true
  const failure = await updateMeteringPointDraft(
    projectId,
    meteringPointId,
    (draft) => {
      planned = readPvStage(draft) === 'planned'
      return planned
        ? setDraftField(draft, ESTIMATED_PV_PEAK_MODE_DRAFT_KEY, mode, 'measured', undefined, new Date())
        : draft
    },
    'PV-Lastspitzen',
  )
  if (failure) return failure
  if (!planned) {
    return { formError: 'Die PV-Anlage ist nicht mehr als geplant erfasst. Es wurde nichts geändert.' }
  }

  return {
    success:
      mode === 'measured_peaks'
        ? 'Gespeichert: Lastspitzen werden ohne die geplante PV gerechnet.'
        : 'Gespeichert: Der Report rechnet bei geplanter PV keine Spitzenkappung.',
  }
}
