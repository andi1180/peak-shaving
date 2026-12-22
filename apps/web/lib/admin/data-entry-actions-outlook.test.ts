import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OUTLOOK_ALL_DRAFT_KEYS, OUTLOOK_DRAFT_KEYS, OUTLOOK_REASON_DRAFT_KEY } from 'shared'

const rpc = vi.fn()
const createClient = vi.fn(async () => ({ rpc }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createClient: () => createClient() }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
// Stichtag fest: die AT-Tabelle beginnt am 22.12.2026.
vi.mock('./tariff-draft', async (original) => ({
  ...(await original<typeof import('./tariff-draft')>()),
  offerDateToday: () => '2026-12-22',
}))

const { saveMeteringPointOutlookAssumptionsAction } = await import('./data-entry-actions-outlook')
const { saveMeteringPointAnalysisAssumptionsAction } = await import('./data-entry-actions-tarif')

const PROJECT_ID = '11111111-2222-4333-8444-555555555555'
const POINT_ID = '66666666-7777-4888-8999-aaaaaaaaaaaa'
const REASON = 'Kunde rechnet mit stärker steigenden Preisen.'

let draft: Record<string, unknown> = {}
let projectCountry: 'AT' | 'DE' = 'AT'

beforeEach(() => {
  draft = {}
  projectCountry = 'AT'
  rpc.mockReset()
  rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'list_metering_points') {
      return { data: { status: 'ok', metering_points: [{ id: POINT_ID, draft }] }, error: null }
    }
    if (fn === 'admin_get_project') {
      return {
        data: { status: 'ok', project: { id: PROJECT_ID, country: projectCountry } },
        error: null,
      }
    }
    if (fn === 'update_metering_point_draft') {
      draft = args.p_draft as Record<string, unknown>
      return { data: { status: 'ok' }, error: null }
    }
    throw new Error(`unerwarteter Wrapper: ${fn}`)
  })
})

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  data.set('projectId', PROJECT_ID)
  data.set('meteringPointId', POINT_ID)
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

const save = (fields: Record<string, string>) =>
  saveMeteringPointOutlookAssumptionsAction({}, form(fields))

const writes = () => rpc.mock.calls.filter(([fn]) => fn === 'update_metering_point_draft').length

describe('Tarif-Station — Outlook: Preisszenarien', () => {
  it('eine Abweichung ohne Begründung wird abgelehnt, ohne zu schreiben', async () => {
    const state = await save({ [OUTLOOK_DRAFT_KEYS.energyHigh]: '6' })
    expect(state.fieldErrors?.[OUTLOOK_REASON_DRAFT_KEY]).toBeDefined()
    expect(writes()).toBe(0)
  })

  it('-2 und −2 (U+2212) ergeben denselben Wert; ein Feld mit dem Standardwert wird geleert', async () => {
    await save({
      [OUTLOOK_DRAFT_KEYS.energyLow]: '-3',
      [OUTLOOK_DRAFT_KEYS.energyMid]: '2',
      [OUTLOOK_REASON_DRAFT_KEY]: REASON,
    })
    const viaHyphen = draft[OUTLOOK_DRAFT_KEYS.energyLow]
    // Mittel 2 ist der Standard: keine Abweichung, kein Schlüssel.
    expect(OUTLOOK_DRAFT_KEYS.energyMid in draft).toBe(false)

    await save({ [OUTLOOK_DRAFT_KEYS.energyLow]: '\u22123', [OUTLOOK_REASON_DRAFT_KEY]: REASON })
    expect(viaHyphen).toBe(-3)
    expect(draft[OUTLOOK_DRAFT_KEYS.energyLow]).toBe(-3)
    expect(draft[OUTLOOK_REASON_DRAFT_KEY]).toBe(REASON)
  })

  it('falsche Reihenfolge (mit Standardwerten gerechnet) wird abgelehnt', async () => {
    // Niedrig 3 > Mittel-Standard 2.
    const state = await save({
      [OUTLOOK_DRAFT_KEYS.energyLow]: '3',
      [OUTLOOK_REASON_DRAFT_KEY]: REASON,
    })
    expect(state.formError).toMatch(/aufsteigen/)
    expect(writes()).toBe(0)
  })

  it('alles leer entfernt alle Outlook-Schlüssel; Förder- und Steuerfelder bleiben unangetastet', async () => {
    await saveMeteringPointAnalysisAssumptionsAction(
      {},
      form({
        subsidyMode: 'percent',
        subsidyValue: '30',
        taxFields: '1',
        taxRatePercent: '23',
      }),
    )
    await save({ [OUTLOOK_DRAFT_KEYS.agingStorage]: '0', [OUTLOOK_REASON_DRAFT_KEY]: REASON })
    expect(draft[OUTLOOK_DRAFT_KEYS.agingStorage]).toBe(0)
    expect(draft.subsidyPercent).toBe(30)
    expect(draft.taxRatePercent).toBe(23)

    await save({})
    for (const key of OUTLOOK_ALL_DRAFT_KEYS) expect(key in draft).toBe(false)
    expect(draft.subsidyPercent).toBe(30)
    expect(draft.taxRatePercent).toBe(23)
  })

  it('DE ohne Standardwerte verlangt alle acht Werte', async () => {
    projectCountry = 'DE'
    const state = await save({
      [OUTLOOK_DRAFT_KEYS.energyHigh]: '6',
      [OUTLOOK_REASON_DRAFT_KEY]: REASON,
    })
    expect(state.formError).toMatch(/alle acht/)
    expect(writes()).toBe(0)
  })
})
