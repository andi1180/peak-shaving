'use server'

import {
  DEPRECIATION_YEARS_MAX,
  DEPRECIATION_YEARS_MIN,
  PV_DEPRECIATION_YEARS_DRAFT_KEY,
  PV_INVESTMENT_DRAFT_KEY,
  PV_SUBSIDY_DRAFT_KEY,
  readPvStage,
} from 'shared'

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

/**
 * Investition, Förderung und (nur Gewerbe, `taxFields`) Abschreibungsdauer der geplanten PV speichern;
 * ein leeres Feld nimmt die jeweilige Angabe zurück. Förderung und Abschreibungsdauer brauchen eine Investition.
 */
export async function saveMeteringPointPvInvestmentAction(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  const projectId = readProjectId(formData)
  if (projectId === null) return { formError: UNKNOWN_PROJECT }

  const meteringPointId = String(formData.get('meteringPointId') ?? '')
  if (!UUID.test(meteringPointId)) return { formError: GENERIC }

  const withTax = formData.get('taxFields') === '1'
  const raw = String(formData.get('pvInvestment') ?? '').trim()
  const subsidyRaw = String(formData.get('pvSubsidy') ?? '').trim()
  const yearsRaw = withTax ? String(formData.get('pvDepreciationYears') ?? '').trim() : ''
  const values = {
    pvInvestment: raw,
    pvSubsidy: subsidyRaw,
    ...(withTax ? { pvDepreciationYears: yearsRaw } : {}),
  }

  const amount = raw === '' ? null : parseAmountInput(raw)
  const subsidy = subsidyRaw === '' ? null : parseAmountInput(subsidyRaw)
  const years = yearsRaw === '' ? null : Number(yearsRaw)
  const fieldErrors: Record<string, string> = {}
  if (amount !== null && !(Number.isFinite(amount) && amount > 0)) {
    fieldErrors.pvInvestment = 'Bitte einen Betrag über 0 € eintragen oder das Feld leeren.'
  } else if (amount === null && (subsidyRaw !== '' || yearsRaw !== '')) {
    fieldErrors.pvInvestment =
      'Förderung und Abschreibungsdauer brauchen eine Investition. Bitte eintragen oder alle Felder leeren.'
  }
  if (subsidy !== null && !(Number.isFinite(subsidy) && subsidy > 0)) {
    fieldErrors.pvSubsidy = 'Bitte einen Betrag über 0 € eintragen oder das Feld leeren.'
  } else if (subsidy !== null && amount !== null && subsidy > amount) {
    fieldErrors.pvSubsidy = 'Die Förderung kann nicht höher sein als die Investition.'
  }
  if (
    years !== null &&
    !(Number.isInteger(years) && years >= DEPRECIATION_YEARS_MIN && years <= DEPRECIATION_YEARS_MAX)
  ) {
    fieldErrors.pvDepreciationYears = `Bitte eine ganze Zahl von ${DEPRECIATION_YEARS_MIN} bis ${DEPRECIATION_YEARS_MAX} Jahren angeben.`
  }
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values }

  const now = new Date()
  const entries: [string, number | null][] = [
    [PV_INVESTMENT_DRAFT_KEY, amount],
    [PV_SUBSIDY_DRAFT_KEY, subsidy],
    // Ohne Steuerfelder im Formular (Privat) bleibt die Abschreibungsdauer unberührt, ausser alles wird geleert.
    ...(withTax || amount === null ? [[PV_DEPRECIATION_YEARS_DRAFT_KEY, years] as [string, number | null]] : []),
  ]

  let planned = true
  const failure = await updateMeteringPointDraft(
    projectId,
    meteringPointId,
    (draft) => {
      planned = readPvStage(draft) === 'planned'
      if (!planned) return draft
      const cleared = entries.filter(([, value]) => value === null).map(([key]) => key)
      return entries.reduce(
        (next, [key, value]) =>
          value === null ? next : setDraftField(next, key, value, 'measured', undefined, now),
        withoutDraftFields(draft, cleared),
      )
    },
    'PV-Investition',
  )
  if (failure) return failure
  if (!planned) {
    return { formError: 'Die PV-Anlage ist nicht mehr als geplant erfasst. Es wurde nichts geändert.' }
  }
  return {
    success: amount === null ? 'Angaben zur PV-Investition entfernt.' : 'Angaben zur PV-Investition gespeichert.',
  }
}
