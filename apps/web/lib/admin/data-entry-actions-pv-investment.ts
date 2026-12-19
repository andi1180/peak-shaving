'use server'

import { PV_INVESTMENT_DRAFT_KEY, readPvStage } from 'shared'

import { setDraftField } from '@/lib/project-chat/draft'
import { parseAmountInput } from './analysis-assumptions-draft'
import {
  GENERIC,
  UNKNOWN_PROJECT,
  UUID,
  readProjectId,
  updateMeteringPointDraft,
  withoutDraftFields,
} from './data-entry-actions-shared'
import type { AdminState } from './schema'

/** Die Investition der geplanten PV (netto, €) speichern; ein leeres Feld nimmt die Angabe zurück. */
export async function saveMeteringPointPvInvestmentAction(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  const projectId = readProjectId(formData)
  if (projectId === null) return { formError: UNKNOWN_PROJECT }

  const meteringPointId = String(formData.get('meteringPointId') ?? '')
  if (!UUID.test(meteringPointId)) return { formError: GENERIC }

  const raw = String(formData.get('pvInvestment') ?? '').trim()
  const amount = raw === '' ? null : parseAmountInput(raw)
  if (amount !== null && !(Number.isFinite(amount) && amount > 0)) {
    return {
      fieldErrors: { pvInvestment: 'Bitte einen Betrag über 0 € eintragen oder das Feld leeren.' },
      values: { pvInvestment: raw },
    }
  }

  let planned = true
  const failure = await updateMeteringPointDraft(
    projectId,
    meteringPointId,
    (draft) => {
      planned = readPvStage(draft) === 'planned'
      if (!planned) return draft
      return amount === null
        ? withoutDraftFields(draft, [PV_INVESTMENT_DRAFT_KEY])
        : setDraftField(draft, PV_INVESTMENT_DRAFT_KEY, amount, 'measured', undefined, new Date())
    },
    'PV-Investition',
  )
  if (failure) return failure
  if (!planned) {
    return { formError: 'Die PV-Anlage ist nicht mehr als geplant erfasst. Es wurde nichts geändert.' }
  }
  return {
    success:
      amount === null ? 'Investition der PV-Anlage entfernt.' : 'Investition der PV-Anlage gespeichert.',
  }
}
