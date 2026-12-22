'use server'

import { RATES_AS_OF_DRAFT_KEY } from 'shared'
import { createClient } from '@/lib/supabase/server'
import { readMeteringPointList } from './metering-points'
import { readAdminProject } from './projects'
import { readRatesAsOfChoice } from './rates-as-of-options'
import { formatRatesAsOfDate, planRatesAsOfSave } from './rates-as-of-draft'
import type { AdminState } from './schema'
import {
  FORBIDDEN,
  GENERIC,
  UNKNOWN_PROJECT,
  UUID,
  isForbidden,
  readProjectId,
  replaceMeteringPointDraftFields,
} from './data-entry-actions-shared'

/**
 * „Tarifstand für Netz und Abgaben" in der Tarif-Station. Der Server bildet die wählbaren Stände
 * selbst neu und nimmt nur ein Datum daraus an; leer entfernt den Schlüssel.
 */
export async function saveMeteringPointRatesAsOfAction(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  const projectId = readProjectId(formData)
  if (projectId === null) return { formError: UNKNOWN_PROJECT }

  const meteringPointId = String(formData.get('meteringPointId') ?? '')
  if (!UUID.test(meteringPointId)) return { formError: GENERIC }
  const raw = String(formData.get(RATES_AS_OF_DRAFT_KEY) ?? '')

  let options: Awaited<ReturnType<typeof readRatesAsOfChoice>>['options'] = []
  if (raw.trim() !== '') {
    const supabase = await createClient()
    const [projectRes, listRes] = await Promise.all([
      supabase.rpc('admin_get_project', { p_id: projectId }),
      supabase.rpc('list_metering_points', { p_project_id: projectId }),
    ])
    for (const res of [projectRes, listRes]) {
      if (res.error) {
        if (isForbidden(res.error)) return { formError: FORBIDDEN }
        console.error('[admin/dateneingabe] Tarifstand lesen:', res.error)
        return { formError: GENERIC }
      }
    }
    const project = readAdminProject(projectRes.data)
    if (project === 'not_found') return { formError: UNKNOWN_PROJECT }
    if (project === null) return { formError: GENERIC }
    const point = readMeteringPointList(listRes.data)?.find((p) => p.id === meteringPointId)
    if (!point) {
      return { formError: 'Diesen Zählpunkt gibt es nicht (mehr). Bitte laden Sie die Seite neu.' }
    }
    try {
      options = (await readRatesAsOfChoice(supabase, point, project)).options
    } catch (error) {
      console.error('[admin/dateneingabe] Tarifstand-Optionen:', error)
      return { formError: GENERIC }
    }
  }

  const plan = planRatesAsOfSave(raw, options)
  if (!plan.ok) return { formError: plan.formError }

  const failure = await replaceMeteringPointDraftFields(
    projectId,
    meteringPointId,
    plan.set,
    plan.clear,
    'Tarifstand',
  )
  if (failure) return failure

  const chosen = plan.set[0]?.value
  if (chosen === undefined) return { success: 'Tarifstand: wie bisher (Zeitraum des Lastgangs).' }
  const leviesMaintained = options.find((o) => o.date === chosen)?.leviesMaintained === true
  return {
    success:
      `Tarifstand ${formatRatesAsOfDate(chosen)} gespeichert.` +
      (leviesMaintained
        ? ''
        : ' Die Abgaben sind für dieses Datum noch nicht gepflegt. Der Report lässt sich damit ' +
          'noch nicht erzeugen.'),
  }
}
