import 'server-only'

import { tariffPricingSubject } from 'extractors'
import { COUNTRY_DISPLAY, DEFAULT_COUNTRY, parseNetzebeneDraftValue, type Country } from 'shared'

import type { createClient } from '@/lib/supabase/server'
import { batteryCategoryForSegment } from './battery-catalog-source'
import type { MeteringPointSummary } from './metering-points'
import {
  lastMeasuredLocalDate,
  leviesMaintainedAt,
  ratesAsOfChoiceOf,
  type RatesAsOfChoice,
} from './rates-as-of-draft'

type AdminClient = Awaited<ReturnType<typeof createClient>>

/**
 * Die wählbaren Tarifstände eines Zählpunkts: `valid_from` der gepflegten Netzentgelt-Zeilen seines
 * Anschlusses nach dem letzten Messtag, je mit dem Hinweis, ob die Abgaben dort gepflegt sind.
 * Ohne Netzanschluss oder Lastgang ist die Liste leer. Ein Lesefehler wird geworfen.
 */
export async function readRatesAsOfChoice(
  supabase: AdminClient,
  point: Pick<MeteringPointSummary, 'draft' | 'coveredTo'>,
  project: { segment: string | null; postal_code: string | null; country: Country | null },
): Promise<RatesAsOfChoice> {
  const country = project.country ?? DEFAULT_COUNTRY
  const subject = tariffPricingSubject(point.draft, parseNetzebeneDraftValue(point.draft.netzebene))
  const lastMeasuredDate = lastMeasuredLocalDate(point.coveredTo, COUNTRY_DISPLAY[country].timeZone)
  const { operatorId, netzebene, meteringVariant } = subject
  if (operatorId === null || netzebene === null) {
    return ratesAsOfChoiceOf([], lastMeasuredDate, () => false, point.draft)
  }

  const base = supabase
    .from('grid_tariffs')
    .select('valid_from')
    .eq('operator_id', operatorId)
    .eq('country', country)
    .eq('netzebene', netzebene)
  const { data, error } = await (meteringVariant === null
    ? base.is('metering_variant', null)
    : base.eq('metering_variant', meteringVariant))
  if (error) throw new Error(`grid_tariffs konnte nicht gelesen werden: ${error.message}`)

  // Ob ein Abgabenzeitraum existiert, hängt nicht an der Kategorie; ohne Segment gilt Gewerbe.
  const context = {
    category: batteryCategoryForSegment(project.segment) ?? 'gewerbe',
    postalCode: project.postal_code,
    country,
  }
  return ratesAsOfChoiceOf(
    (data ?? []).map((row) => row.valid_from),
    lastMeasuredDate,
    (date) => leviesMaintainedAt({ operatorId, netzebene, meteringVariant }, date, context),
    point.draft,
  )
}
