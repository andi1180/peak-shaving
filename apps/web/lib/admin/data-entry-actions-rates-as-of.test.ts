import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const validFroms = ['2025-01-01', '2027-01-01']

/** Die Abfrage auf `grid_tariffs`: jede Kettenmethode gibt sich selbst zurück, am Ende die Zeilen. */
function gridTariffs() {
  const builder: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: validFroms.map((valid_from) => ({ valid_from })), error: null }).then(
        resolve,
      ),
  }
  for (const method of ['select', 'eq', 'is']) builder[method] = () => builder
  return builder
}

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc, from: () => gridTariffs() }),
}))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))

const { saveMeteringPointRatesAsOfAction } = await import('./data-entry-actions-rates-as-of')

const PROJECT_ID = '11111111-2222-4333-8444-555555555555'
const POINT_ID = '66666666-7777-4888-8999-aaaaaaaaaaaa'
const CONNECTION = { netzbetreiber: 'netz_noe', netzebene: 'NE 6' }

let draft: Record<string, unknown> = {}

beforeEach(() => {
  draft = { ...CONNECTION }
  rpc.mockReset()
  rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'list_metering_points') {
      return {
        data: {
          status: 'ok',
          // Letztes Intervall endet 01.12.2026 00:00 Wien → letzter Messtag 30.11.2026.
          metering_points: [{ id: POINT_ID, draft, covered_to: '2026-11-30T23:00:00Z' }],
        },
        error: null,
      }
    }
    if (fn === 'admin_get_project') {
      return {
        data: {
          status: 'ok',
          project: { id: PROJECT_ID, country: 'AT', segment: 'betrieb', postal_code: '3100' },
        },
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

const save = (value: string) => {
  const data = new FormData()
  data.set('projectId', PROJECT_ID)
  data.set('meteringPointId', POINT_ID)
  data.set('ratesAsOfDate', value)
  return saveMeteringPointRatesAsOfAction({}, data)
}

const writes = () => rpc.mock.calls.filter(([fn]) => fn === 'update_metering_point_draft').length

describe('Tarif-Station — Tarifstand für Netz und Abgaben', () => {
  it('speichert einen Stand aus der Liste und sagt, wenn die Abgaben fehlen', async () => {
    const state = await save('2099-01-01')
    expect(state.formError).toBeDefined()
    expect(writes()).toBe(0)

    validFroms.push('2099-01-01')
    try {
      const saved = await save('2099-01-01')
      expect(draft.ratesAsOfDate).toBe('2099-01-01')
      expect(saved.success).toContain('Der Report lässt sich damit noch nicht erzeugen.')
    } finally {
      validFroms.pop()
    }
  })

  it('weist ein Datum ohne Zeile nach dem letzten Messtag und ein ungültiges Datum ab', async () => {
    expect((await save('2025-01-01')).formError).toBeDefined()
    expect((await save('2027-02-30')).formError).toBeDefined()
    expect(writes()).toBe(0)
  })

  it('„Wie bisher" entfernt den Schlüssel', async () => {
    draft = { ...CONNECTION, ratesAsOfDate: '2027-01-01' }
    const state = await save('')
    expect(state.success).toBeDefined()
    expect('ratesAsOfDate' in draft).toBe(false)
  })
})
