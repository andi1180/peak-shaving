'use client'

import { useActionState, useId } from 'react'
import { Loader2 } from 'lucide-react'
import {
  OUTLOOK_REASON_DRAFT_KEY,
  OUTLOOK_REASON_MAX_LENGTH,
  outlookValueLimits,
  priceOutlookEntryFor,
  type Country,
  type OutlookValueKey,
} from 'shared'
import { Button } from '@/components/ui/button'
import { FieldHint, Input, Label, Textarea } from '@/components/ui/input'
import { saveMeteringPointOutlookAssumptionsAction } from '@/lib/admin/data-entry-actions'
import type { MeteringPointSummary } from '@/lib/admin/metering-points'
import {
  OUTLOOK_FORM_FIELDS,
  outlookStatedOnIsStale,
  readOutlookForm,
} from '@/lib/admin/outlook-draft'
import { ADMIN_INITIAL_STATE } from '@/lib/admin/schema'
import { offerDateToday } from '@/lib/admin/tariff-draft'
import { AdminError, AdminPanel, AdminSuccess } from './ui'

const NUMBER = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 2, useGrouping: false })

const SCENARIO_ROWS: {
  label: string
  keys: [OutlookValueKey, OutlookValueKey, OutlookValueKey]
}[] = [
  { label: 'Energiepreis', keys: ['energyLow', 'energyMid', 'energyHigh'] },
  { label: 'Netzentgelte', keys: ['gridLow', 'gridMid', 'gridHigh'] },
]
const AGING_ROWS: { label: string; key: OutlookValueKey }[] = [
  { label: 'Alterung PV', key: 'agingPv' },
  { label: 'Alterung Speicher', key: 'agingStorage' },
]

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

/**
 * „Outlook: Preisszenarien" — Preissteigerung und Alterung je Zählpunkt. Leeres Feld = Standardwert
 * aus `price-outlook.ts`; eine Abweichung braucht eine Begründung. Eigene Aktion, damit die
 * Annahmen für die Wirtschaftlichkeit beim Speichern unberührt bleiben.
 */
export function DataEntryOutlook({
  projectId,
  meteringPoint,
  country,
}: {
  projectId: string
  meteringPoint: MeteringPointSummary
  country: Country
}) {
  const [state, action, isSaving] = useActionState(
    saveMeteringPointOutlookAssumptionsAction,
    ADMIN_INITIAL_STATE,
  )
  const formId = useId()
  const today = offerDateToday()
  const entry = priceOutlookEntryFor(country, today)
  const stored = readOutlookForm(meteringPoint.draft)
  const storedKey = JSON.stringify(stored)

  const fieldValue = (key: OutlookValueKey) => {
    const field = OUTLOOK_FORM_FIELDS[key]
    const value = stored.values[key]
    return state.values?.[field] ?? (value === null ? '' : NUMBER.format(value))
  }

  const cell = (key: OutlookValueKey, label: string) => {
    const field = OUTLOOK_FORM_FIELDS[key]
    const fallback = entry?.values[key]
    const { min, max } = outlookValueLimits(key)
    const error = state.fieldErrors?.[field]
    return (
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${formId}-${field}`} className="sr-only">
          {label}
        </Label>
        <Input
          id={`${formId}-${field}`}
          name={field}
          inputMode="text"
          defaultValue={fieldValue(key)}
          placeholder={fallback ? NUMBER.format(fallback.percentPerYear) : `${min} bis ${max}`}
          aria-invalid={error ? true : undefined}
          className="tabular-nums"
        />
        {error && <FieldHint tone="error">{error}</FieldHint>}
        {fallback && (
          <details className="text-caption text-text-muted">
            <summary className="cursor-pointer">
              Begründung{fallback.basis === 'assumed' ? ' (Annahme)' : ''}
            </summary>
            <p className="mt-1">{fallback.reason}</p>
          </details>
        )}
      </div>
    )
  }

  return (
    <AdminPanel>
      <h3 className="text-h4 text-ink">Outlook: Preisszenarien</h3>
      <p className="mt-1 text-caption text-text-muted">
        Prozent pro Jahr. Leeres Feld = Standardwert (als Platzhalter sichtbar).
        {entry ? ` Stand der Standardwerte: ${formatDate(entry.statedOn)}.` : ''}
      </p>

      {entry === null && (
        <p className="mt-3 text-small text-text">
          Für Deutschland sind keine Standardwerte hinterlegt. Der Outlook erscheint nur mit
          vollständigen eigenen Werten und Begründung.
        </p>
      )}
      {entry !== null && outlookStatedOnIsStale(entry.statedOn, today) && (
        <p
          role="status"
          className="mt-3 rounded-md border border-warning-border bg-warning-subtle px-3 py-2 text-small text-text"
        >
          Stand älter als 12 Monate, bitte mit der Jahrespflege prüfen.
        </p>
      )}

      <form key={storedKey} action={action} className="mt-4 flex flex-col gap-4">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="meteringPointId" value={meteringPoint.id} />

        <div className="grid grid-cols-[minmax(7rem,auto)_repeat(3,minmax(0,1fr))] gap-x-3 gap-y-3">
          <span />
          {['Niedrig', 'Mittel', 'Hoch'].map((head) => (
            <span key={head} className="text-small font-medium text-ink">
              {head}
            </span>
          ))}
          {SCENARIO_ROWS.map((row) => (
            <div key={row.label} className="contents">
              <span className="pt-2 text-small text-ink">{row.label} (%/Jahr)</span>
              {row.keys.map((key, i) => (
                <div key={key}>{cell(key, `${row.label} ${['Niedrig', 'Mittel', 'Hoch'][i]}`)}</div>
              ))}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-3 sm:max-w-md">
          {AGING_ROWS.map((row) => (
            <div key={row.key} className="contents">
              <span className="pt-2 text-small text-ink">{row.label} (%/Jahr)</span>
              {cell(row.key, row.label)}
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${formId}-reason`}>Begründung der Abweichung</Label>
          <Textarea
            id={`${formId}-reason`}
            name={OUTLOOK_REASON_DRAFT_KEY}
            rows={3}
            maxLength={OUTLOOK_REASON_MAX_LENGTH}
            defaultValue={state.values?.[OUTLOOK_REASON_DRAFT_KEY] ?? stored.reason ?? ''}
            aria-invalid={state.fieldErrors?.[OUTLOOK_REASON_DRAFT_KEY] ? true : undefined}
          />
          <FieldHint tone={state.fieldErrors?.[OUTLOOK_REASON_DRAFT_KEY] ? 'error' : 'muted'}>
            {state.fieldErrors?.[OUTLOOK_REASON_DRAFT_KEY] ??
              'Pflicht, sobald ein Wert vom Standard abweicht. Steht im Report bei jedem eigenen Wert.'}
          </FieldHint>
        </div>

        <div>
          <Button type="submit" variant="secondary" size="sm" disabled={isSaving}>
            {isSaving && (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden="true" />
            )}
            Outlook speichern
          </Button>
        </div>
      </form>

      {state.formError && <AdminError>{state.formError}</AdminError>}
      {state.success && <AdminSuccess>{state.success}</AdminSuccess>}
    </AdminPanel>
  )
}
