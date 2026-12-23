'use client'

import * as React from 'react'
import { useActionState } from 'react'
import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { saveMeteringPointPvInvestmentAction } from '@/lib/admin/data-entry-actions'
import type { ProjectSegment } from '@/lib/admin/projects'
import { ADMIN_INITIAL_STATE } from '@/lib/admin/schema'
import { AdminError, AdminField, AdminSuccess } from './ui'

const NUMBER = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 2, useGrouping: false })

/**
 * Investition, Förderung und Abschreibungsdauer der geplanten PV — nur bei geplanter PV gerendert
 * (`data-entry-pv.tsx`); die Abschreibungsdauer nur im Gewerbepfad (`segment === 'betrieb'`).
 */
export function DataEntryPvInvestment({
  projectId,
  meteringPointId,
  investmentEurNet,
  subsidyEurNet,
  depreciationYears,
  segment,
}: {
  projectId: string
  meteringPointId: string
  /** Die gespeicherten Stände, netto; `null` ohne Angabe. */
  investmentEurNet: number | null
  subsidyEurNet: number | null
  depreciationYears: number | null
  segment: ProjectSegment | null
}) {
  const [state, action, isSaving] = useActionState(
    saveMeteringPointPvInvestmentAction,
    ADMIN_INITIAL_STATE,
  )
  const format = (n: number | null) => (n === null ? '' : NUMBER.format(n))
  const investment = state.values?.pvInvestment ?? format(investmentEurNet)
  const subsidy = state.values?.pvSubsidy ?? format(subsidyEurNet)
  const years = state.values?.pvDepreciationYears ?? (depreciationYears === null ? '' : String(depreciationYears))
  const withTax = segment === 'betrieb'

  return (
    <form action={action} noValidate className="flex max-w-prose flex-col items-start gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="meteringPointId" value={meteringPointId} />
      {withTax && <input type="hidden" name="taxFields" value="1" />}
      {state.success && <AdminSuccess>{state.success}</AdminSuccess>}
      {state.formError && <AdminError>{state.formError}</AdminError>}

      {/* `key`: React setzt das Formular nach der Action zurück; so gilt danach der gespeicherte Stand. */}
      <AdminField
        key={`i-${investment}`}
        id="dateneingabe-pv-investition"
        name="pvInvestment"
        label="Investition PV-Anlage (€, netto, optional)"
        inputMode="numeric"
        defaultValue={investment}
        hint="Für die Amortisation der PV im Report. Ohne Angabe zeigt der Report nur den jährlichen Wert."
        error={state.fieldErrors?.pvInvestment}
      />
      <AdminField
        key={`s-${subsidy}`}
        id="dateneingabe-pv-foerderung"
        name="pvSubsidy"
        label="Förderung PV-Anlage (€, netto, optional)"
        inputMode="numeric"
        defaultValue={subsidy}
        hint="Nur eintragen, wenn die Förderung zugesagt oder sicher ist."
        error={state.fieldErrors?.pvSubsidy}
      />
      {withTax && (
        <AdminField
          key={`d-${years}`}
          id="dateneingabe-pv-abschreibung"
          name="pvDepreciationYears"
          label="Abschreibungsdauer PV-Anlage (Jahre, optional)"
          inputMode="numeric"
          defaultValue={years}
          hint="Üblich sind 20 Jahre (BMF, PV-Erlass 30.07.2025). Mit dem Steuersatz aus der Tarif-Station rechnet der Report die Steuerwirkung."
          error={state.fieldErrors?.pvDepreciationYears}
        />
      )}

      <Button type="submit" variant="secondary" size="md" disabled={isSaving}>
        {isSaving && (
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden="true" />
        )}
        Angaben speichern
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {isSaving ? 'Wird gespeichert …' : ''}
      </span>
    </form>
  )
}
