'use client'

import * as React from 'react'
import { useActionState } from 'react'
import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { saveMeteringPointPvInvestmentAction } from '@/lib/admin/data-entry-actions'
import { ADMIN_INITIAL_STATE } from '@/lib/admin/schema'
import { AdminError, AdminField, AdminSuccess } from './ui'

const NUMBER = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 2, useGrouping: false })

/** Investition der geplanten PV — nur bei geplanter PV gerendert (`data-entry-pv.tsx`). */
export function DataEntryPvInvestment({
  projectId,
  meteringPointId,
  investmentEurNet,
}: {
  projectId: string
  meteringPointId: string
  /** Der gespeicherte Stand, netto; `null` ohne Angabe. */
  investmentEurNet: number | null
}) {
  const [state, action, isSaving] = useActionState(
    saveMeteringPointPvInvestmentAction,
    ADMIN_INITIAL_STATE,
  )
  const stored = investmentEurNet === null ? '' : NUMBER.format(investmentEurNet)
  const value = state.values?.pvInvestment ?? stored

  return (
    <form action={action} noValidate className="flex max-w-prose flex-col items-start gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="meteringPointId" value={meteringPointId} />
      {state.success && <AdminSuccess>{state.success}</AdminSuccess>}
      {state.formError && <AdminError>{state.formError}</AdminError>}

      {/* `key`: React setzt das Formular nach der Action zurück; so gilt danach der gespeicherte Stand. */}
      <AdminField
        key={value}
        id="dateneingabe-pv-investition"
        name="pvInvestment"
        label="Investition PV-Anlage (€, netto, optional)"
        inputMode="numeric"
        defaultValue={value}
        hint="Für die Amortisation der PV im Report. Ohne Angabe zeigt der Report nur den jährlichen Wert."
        error={state.fieldErrors?.pvInvestment}
      />

      <Button type="submit" variant="secondary" size="md" disabled={isSaving}>
        {isSaving && (
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden="true" />
        )}
        Investition speichern
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {isSaving ? 'Wird gespeichert …' : ''}
      </span>
    </form>
  )
}
