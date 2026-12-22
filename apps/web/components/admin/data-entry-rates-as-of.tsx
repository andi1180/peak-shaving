'use client'

import { useActionState, useId, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { RATES_AS_OF_DRAFT_KEY } from 'shared'
import { Button } from '@/components/ui/button'
import { saveMeteringPointRatesAsOfAction } from '@/lib/admin/data-entry-actions'
import type { MeteringPointSummary } from '@/lib/admin/metering-points'
import { formatRatesAsOfDate, type RatesAsOfChoice } from '@/lib/admin/rates-as-of-draft'
import { ADMIN_INITIAL_STATE } from '@/lib/admin/schema'
import { AdminError, AdminPanel, AdminSelect, AdminSuccess } from './ui'

const NOT_RENDERABLE = 'Der Report lässt sich damit noch nicht erzeugen.'

/**
 * „Tarifstand für Netz und Abgaben" — rechnet den Report mit der Netzentgelt-Zeile und den Abgaben
 * eines späteren Datums. Eigene Aktion; der Server prüft Datum und Zeile selbst.
 */
export function DataEntryRatesAsOf({
  projectId,
  meteringPoint,
  choice,
}: {
  projectId: string
  meteringPoint: MeteringPointSummary
  /** Serverseitig gebildet; `null`, wenn die Liste nicht lesbar war. */
  choice: RatesAsOfChoice | null
}) {
  const [state, action, isSaving] = useActionState(
    saveMeteringPointRatesAsOfAction,
    ADMIN_INITIAL_STATE,
  )
  const formId = useId()
  const stored = choice?.stored
  const storedDate = stored && 'date' in stored ? stored.date : ''
  const [selected, setSelected] = useState(storedDate)
  const options = choice?.options ?? []
  const selectedOption = options.find((o) => o.date === selected)

  return (
    <AdminPanel>
      <h3 className="text-h4 text-ink">Tarifstand für Netz und Abgaben</h3>
      <p className="mt-1 text-caption text-text-muted">
        Netzentgelte und Abgaben eines späteren Datums über den ganzen Report. Verbrauch und
        Börsenpreise bleiben aus dem gemessenen Zeitraum, Energiepreis und Abrechnungsmodell aus dem
        Entwurf.
        {choice?.lastMeasuredDate
          ? ` Letzter Messtag: ${formatRatesAsOfDate(choice.lastMeasuredDate)}.`
          : ''}
      </p>

      {choice === null && (
        <AdminError>Die gepflegten Netzentgelt-Zeilen liessen sich gerade nicht lesen.</AdminError>
      )}
      {stored && 'invalid' in stored && (
        <p role="status" className="mt-3 text-small text-text">
          Der gespeicherte Tarifstand ist kein gültiges Datum — bitte neu wählen.
        </p>
      )}
      {stored && 'date' in stored && !stored.onList && (
        <p role="status" className="mt-3 text-small text-text">
          Der gespeicherte Tarifstand {formatRatesAsOfDate(stored.date)} zeigt auf keine gepflegte
          Netzentgelt-Zeile dieses Anschlusses nach dem letzten Messtag mehr. {NOT_RENDERABLE}
        </p>
      )}
      {choice !== null && options.length === 0 && (
        <p className="mt-3 text-small text-text-muted">
          Für diesen Anschluss ist keine Netzentgelt-Zeile nach dem letzten Messtag gepflegt.
        </p>
      )}

      <form key={storedDate} action={action} className="mt-4 flex flex-col gap-4 sm:max-w-md">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="meteringPointId" value={meteringPoint.id} />
        <AdminSelect
          id={`${formId}-rates-as-of`}
          name={RATES_AS_OF_DRAFT_KEY}
          label="Tarifstand"
          value={selected}
          onValueChange={setSelected}
          hint={
            selectedOption
              ? selectedOption.leviesMaintained
                ? 'Abgaben für dieses Datum gepflegt.'
                : `Abgaben für dieses Datum nicht gepflegt. ${NOT_RENDERABLE}`
              : undefined
          }
        >
          <option value="">Wie bisher (Zeitraum des Lastgangs)</option>
          {options.map((option) => (
            <option key={option.date} value={option.date}>
              ab {formatRatesAsOfDate(option.date)}
              {option.leviesMaintained ? '' : ' (Abgaben nicht gepflegt)'}
            </option>
          ))}
          {stored && 'date' in stored && !stored.onList && (
            <option value={stored.date}>
              ab {formatRatesAsOfDate(stored.date)} (keine Zeile mehr)
            </option>
          )}
        </AdminSelect>
        <div>
          <Button type="submit" variant="secondary" size="sm" disabled={isSaving}>
            {isSaving && (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden="true" />
            )}
            Tarifstand speichern
          </Button>
        </div>
      </form>

      {state.formError && <AdminError>{state.formError}</AdminError>}
      {state.success && <AdminSuccess>{state.success}</AdminSuccess>}
    </AdminPanel>
  )
}
