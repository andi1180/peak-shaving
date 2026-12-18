'use client'

import * as React from 'react'
import { useActionState } from 'react'
import { Loader2 } from 'lucide-react'
import type { EstimatedPvPeakMode } from 'shared'

import { Button } from '@/components/ui/button'
import { saveMeteringPointPvPeakModeAction } from '@/lib/admin/data-entry-actions'
import { ADMIN_INITIAL_STATE } from '@/lib/admin/schema'
import { AdminError, AdminSuccess } from './ui'

const ID = 'dateneingabe-pv-lastspitzen'

/** Der Schalter für die Spitzenkappung — nur bei geplanter PV gerendert (`data-entry-pv.tsx`). */
export function DataEntryPvPeakMode({
  projectId,
  meteringPointId,
  mode,
}: {
  projectId: string
  meteringPointId: string
  /** Der gespeicherte Stand; ein Entwurf ohne Schlüssel kommt als `'blocked'` an. */
  mode: EstimatedPvPeakMode
}) {
  const [state, action, isSaving] = useActionState(
    saveMeteringPointPvPeakModeAction,
    ADMIN_INITIAL_STATE,
  )

  return (
    <form action={action} noValidate className="flex flex-col items-start gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="meteringPointId" value={meteringPointId} />
      {state.success && <AdminSuccess>{state.success}</AdminSuccess>}
      {state.formError && <AdminError>{state.formError}</AdminError>}

      <div className="flex items-start gap-3">
        {/* `key`: React setzt das Formular nach der Action zurück; so gilt danach der gespeicherte Stand. */}
        <input
          key={mode}
          id={ID}
          type="checkbox"
          name="peakMode"
          value="measured_peaks"
          defaultChecked={mode === 'measured_peaks'}
          disabled={isSaving}
          aria-describedby={`${ID}-hinweis`}
          className="mt-1 h-4 w-4 rounded border-line accent-[var(--color-accent)]"
        />
        <div className="min-w-0">
          <label htmlFor={ID} className="text-small font-medium text-ink">
            Lastspitzen vorsichtig rechnen: geplante PV bei den Spitzen nicht anrechnen (empfohlen)
          </label>
          <p id={`${ID}-hinweis`} className="mt-1 max-w-prose text-small text-text-muted">
            Die Spitzenkappung wird mit dem gemessenen Lastgang gerechnet, als ob die PV im Moment der
            Spitze nichts liefert. Die PV senkt nur die Energiekosten. Ohne diese Option rechnet der
            Report bei geplanter PV keine Spitzenkappung.
          </p>
        </div>
      </div>

      <Button type="submit" variant="secondary" size="md" disabled={isSaving}>
        {isSaving && (
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden="true" />
        )}
        Auswahl speichern
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {isSaving ? 'Wird gespeichert …' : ''}
      </span>
    </form>
  )
}
