'use server'

import {
  OUTLOOK_REASON_DRAFT_KEY,
  OUTLOOK_VALUE_KEYS,
  priceOutlookEntryFor,
  type OutlookValueKey,
} from 'shared'
import { createClient } from '@/lib/supabase/server'
import { OUTLOOK_FORM_FIELDS, planOutlookSave } from './outlook-draft'
import { readAdminProject } from './projects'
import type { AdminState } from './schema'
import { offerDateToday } from './tariff-draft'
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
 * „Outlook: Preisszenarien" in der Tarif-Station — eigene Aktion neben den Annahmen für die
 * Wirtschaftlichkeit, damit Förder- und Steuerfelder beim Speichern unangetastet bleiben.
 */
export async function saveMeteringPointOutlookAssumptionsAction(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  const projectId = readProjectId(formData)
  if (projectId === null) return { formError: UNKNOWN_PROJECT }

  const meteringPointId = String(formData.get('meteringPointId') ?? '')
  if (!UUID.test(meteringPointId)) return { formError: GENERIC }

  const raw = {} as Record<OutlookValueKey, string>
  for (const key of OUTLOOK_VALUE_KEYS) {
    raw[key] = String(formData.get(OUTLOOK_FORM_FIELDS[key]) ?? '')
  }
  const reason = String(formData.get(OUTLOOK_REASON_DRAFT_KEY) ?? '')
  const values: Record<string, string> = Object.fromEntries(
    OUTLOOK_VALUE_KEYS.map((key) => [OUTLOOK_FORM_FIELDS[key], raw[key]]),
  )
  values[OUTLOOK_REASON_DRAFT_KEY] = reason

  // Das Land kommt aus der Datenbank, nicht aus dem Formular — es entscheidet über die Standardwerte.
  const supabase = await createClient()
  const projectRes = await supabase.rpc('admin_get_project', { p_id: projectId })
  if (projectRes.error) {
    if (isForbidden(projectRes.error)) return { formError: FORBIDDEN }
    console.error('[admin/dateneingabe] admin_get_project (Outlook):', projectRes.error)
    return { formError: GENERIC }
  }
  const project = readAdminProject(projectRes.data)
  if (project === 'not_found') return { formError: UNKNOWN_PROJECT }
  if (project === null) return { formError: GENERIC }

  const entry = priceOutlookEntryFor(project.country, offerDateToday())
  const plan = planOutlookSave({ ...raw, reason }, entry)
  if (!plan.ok) {
    return {
      fieldErrors: plan.fieldErrors,
      ...(plan.formError ? { formError: plan.formError } : {}),
      values,
    }
  }

  const failure = await replaceMeteringPointDraftFields(
    projectId,
    meteringPointId,
    plan.set,
    plan.clear,
    'Outlook Preisszenarien',
  )
  if (failure) return failure

  return {
    success:
      plan.set.length === 0
        ? 'Outlook: es gelten die Standardwerte.'
        : 'Outlook-Preisszenarien gespeichert.',
  }
}
