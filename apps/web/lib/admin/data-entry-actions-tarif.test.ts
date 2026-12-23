import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readDraftDynamicTariff } from 'shared'
import {
  TARIFF_COMPARISON_BASE_FEE_KEY,
  TARIFF_COMPARISON_ENERGY_PRICE_KEY,
  TARIFF_COMPARISON_PRICE_BASIS_KEY,
  TARIFF_COMPARISON_OFFER_DATE_KEY,
  TARIFF_COMPARISON_PROVIDER_NAME_KEY,
  TARIFF_COMPARISON_SOURCE_KEY,
  comparisonFormValues,
  TARIFF_COMPARISON_RELATION_KEY,
  offerDateToday,
} from './tariff-draft'

/**
 * B24, Teil 1 — die TARIF-Station.
 *
 * ⚠ Bis zum 15.09.2026 prüfte diese Datei zusätzlich `saveMeteringPointTariffPreferenceAction`
 * („behalten" gegen „optimieren"). Die Action ist ERSATZLOS entfernt — der Tarifvergleich mit
 * aWATTar ist keine Kundenentscheidung mehr, sondern automatisch; die Begründung steht im Kopf von
 * `data-entry-actions-tarif.ts`. Übrig bleibt die eine ANGABE, die diese Station noch erhebt.
 */

const rpc = vi.fn()
const createClient = vi.fn(async () => ({ rpc }))
const revalidatePath = vi.fn()

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createClient: () => createClient() }))
vi.mock('next/cache', () => ({ revalidatePath: (p: string) => revalidatePath(p) }))

const {
  deleteMeteringPointDynamicTariffAction,
  deleteMeteringPointTariffComparisonAction,
  saveMeteringPointAnalysisAssumptionsAction,
  saveMeteringPointDynamicTariffAction,
  saveMeteringPointTariffComparisonAction,
} = await import('./data-entry-actions-tarif')

const PROJECT_ID = '11111111-2222-4333-8444-555555555555'
const POINT_ID = '66666666-7777-4888-8999-aaaaaaaaaaaa'

/** Ein bereits gelesener Stand, wie ihn die Rechnungs-Station hinterlässt. */
const EXISTING = { energyPriceCtPerKwh: 24.5 }

let draft: Record<string, unknown> = {}
let projectCountry: 'AT' | 'DE' = 'AT'

/** Der Entwurf-Fake ist zustandsbehaftet und ERSETZT — genau die Semantik des Wrappers. */
function withDraftWrappers() {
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
}

/**
 * Der selbst gefundene Vergleichstarif (15.09.2026).
 *
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * ⚠ WAS SICH NUR HIER PRÜFEN LÄSST — ZWEI DINGE, UND BEIDE WÄREN IN DER DATENBANK UNSICHTBAR
 * ══════════════════════════════════════════════════════════════════════════════════════════════
 * (1) DAS DEZIMALKOMMA. Die Karte formatiert de-AT, und der Nutzer tippt genau das ab, was auf dem
 * Vergleichsportal steht („14,94"). `Number('14,94')` ist `NaN` — ohne `.replace(',', '.')` würde
 * der Regelfall als „keine Zahl" abgewiesen. Gemessen werden deshalb BEIDE Schreibweisen, und dass
 * sie denselben Wert ergeben.
 *
 * (2) DASS ALLE VIER FELDER GEMEINSAM GELTEN. `update_metering_point_draft` nimmt ein beliebiges
 * jsonb entgegen und kennt kein Vokabular für Vergleichstarife — ein halb gefüllter Eintrag
 * (Preis ohne Preisbasis) liefe dort widerspruchslos durch und stünde danach als vollständiger
 * Vergleich in der Zusammenfassung. Geprüft wird deshalb je Feld, dass GAR KEIN Wrapper-Aufruf
 * entsteht.
 */

/** Ein vollständiger, gültiger Vergleich — Grundlage aller Feld-Proben. */
const VALID_COMPARISON = {
  providerName: 'Beispiel Energie',
  energyPriceCtPerKwh: '14,94',
  baseFeeEurPerMonth: '3,90',
  priceBasis: 'net',
  source: 'tarife_at',
  offerDate: '2026-10-12',
  relation: 'other_supplier',
}

function comparisonForm(overrides: Partial<typeof VALID_COMPARISON> = {}): FormData {
  const fd = new FormData()
  fd.set('projectId', PROJECT_ID)
  fd.set('meteringPointId', POINT_ID)
  for (const [key, value] of Object.entries({ ...VALID_COMPARISON, ...overrides })) {
    fd.set(key, value)
  }
  return fd
}

const COMPARISON_KEYS = [
  TARIFF_COMPARISON_PROVIDER_NAME_KEY,
  TARIFF_COMPARISON_ENERGY_PRICE_KEY,
  TARIFF_COMPARISON_BASE_FEE_KEY,
  TARIFF_COMPARISON_PRICE_BASIS_KEY,
  TARIFF_COMPARISON_SOURCE_KEY,
  TARIFF_COMPARISON_OFFER_DATE_KEY,
  TARIFF_COMPARISON_RELATION_KEY,
]

describe('Tarif-Station — Vergleichstarif', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    draft = { ...EXISTING }
    withDraftWrappers()
  })

  it('schreibt alle sieben Felder in EINEM Aufruf — Komma als Dezimaltrennzeichen', async () => {
    const state = await saveMeteringPointTariffComparisonAction({}, comparisonForm())

    expect(state.fieldErrors).toBeUndefined()
    expect(state.formError).toBeUndefined()
    expect(state.success).toContain('Beispiel Energie')

    expect(draft[TARIFF_COMPARISON_PROVIDER_NAME_KEY]).toBe('Beispiel Energie')
    // ⚠ ZAHL, nicht Zeichenkette: jeder spätere Leser müsste sonst die Komma-Frage erneut stellen.
    expect(draft[TARIFF_COMPARISON_ENERGY_PRICE_KEY]).toBe(14.94)
    expect(draft[TARIFF_COMPARISON_BASE_FEE_KEY]).toBe(3.9)
    expect(draft[TARIFF_COMPARISON_PRICE_BASIS_KEY]).toBe('net')
    expect(draft[TARIFF_COMPARISON_SOURCE_KEY]).toBe('tarife_at')
    expect(draft[TARIFF_COMPARISON_OFFER_DATE_KEY]).toBe('2026-10-12')
    expect(draft[TARIFF_COMPARISON_RELATION_KEY]).toBe('other_supplier')

    // Der Bestand der übrigen Stationen bleibt unberührt.
    expect(draft.energyPriceCtPerKwh).toBe(EXISTING.energyPriceCtPerKwh)

    // GENAU EIN Schreibvorgang für alle Felder — `update_metering_point_draft` ERSETZT den
    // Entwurf, einzelne Aufrufe nähmen einander die Felder wieder weg.
    expect(rpc.mock.calls.filter(([fn]) => fn === 'update_metering_point_draft')).toHaveLength(1)
    expect(revalidatePath).toHaveBeenCalledTimes(1)
  })

  it('nimmt denselben Betrag auch mit Punkt als Dezimaltrennzeichen an', async () => {
    const state = await saveMeteringPointTariffComparisonAction(
      {},
      comparisonForm({ energyPriceCtPerKwh: '14.94', baseFeeEurPerMonth: '3.90' }),
    )

    expect(state.fieldErrors).toBeUndefined()
    expect(state.success).toBeDefined()
    // Bit-gleich zum Komma-Lauf: die zwei Schreibweisen sind derselbe Preis.
    expect(draft[TARIFF_COMPARISON_ENERGY_PRICE_KEY]).toBe(14.94)
    expect(draft[TARIFF_COMPARISON_BASE_FEE_KEY]).toBe(3.9)
  })

  it.each([
    ['providerName', { providerName: '   ' }, 'providerName'],
    ['priceBasis', { priceBasis: 'quatsch' }, 'priceBasis'],
    ['energyPriceCtPerKwh (leer)', { energyPriceCtPerKwh: '' }, 'energyPriceCtPerKwh'],
    ['energyPriceCtPerKwh (keine Zahl)', { energyPriceCtPerKwh: 'abc' }, 'energyPriceCtPerKwh'],
    ['energyPriceCtPerKwh (negativ)', { energyPriceCtPerKwh: '-1' }, 'energyPriceCtPerKwh'],
    ['baseFeeEurPerMonth (leer)', { baseFeeEurPerMonth: '' }, 'baseFeeEurPerMonth'],
    ['baseFeeEurPerMonth (keine Zahl)', { baseFeeEurPerMonth: 'abc' }, 'baseFeeEurPerMonth'],
    ['baseFeeEurPerMonth (negativ)', { baseFeeEurPerMonth: '-0,5' }, 'baseFeeEurPerMonth'],
    ['source (leer)', { source: '' }, 'source'],
    ['source (unbekannt)', { source: 'quatsch' }, 'source'],
    ['relation (unbekannt)', { relation: 'quatsch' }, 'relation'],
    ['offerDate (leer)', { offerDate: '' }, 'offerDate'],
    ['offerDate (kein Kalendertag)', { offerDate: '2026-02-31' }, 'offerDate'],
    ['offerDate (Zukunft)', { offerDate: '2999-01-01' }, 'offerDate'],
  ])(
    '⚠ weist %s ab, OHNE die Datenbank zu fragen',
    async (_name, overrides: Partial<typeof VALID_COMPARISON>, field: string) => {
      const state = await saveMeteringPointTariffComparisonAction({}, comparisonForm(overrides))

      expect(state.fieldErrors?.[field]).toBeDefined()
      expect(state.success).toBeUndefined()
      // Ohne Aufruf kein Schreibvorgang — der Wrapper könnte den halben Vergleich nicht abweisen.
      expect(rpc).not.toHaveBeenCalled()
      expect(revalidatePath).not.toHaveBeenCalled()
      for (const key of COMPARISON_KEYS) expect(draft).not.toHaveProperty(key)
    },
  )

  it('gibt bei einem Feldfehler alle Eingaben zurück — die Preise überstehen den Formular-Reset', async () => {
    const state = await saveMeteringPointTariffComparisonAction({}, comparisonForm({ source: '' }))

    expect(state.values).toMatchObject({
      energyPriceCtPerKwh: '14,94',
      baseFeeEurPerMonth: '3,90',
      priceBasis: 'net',
      offerDate: '2026-10-12',
    })
  })

  it('das Datum „heute" gilt in Wiener Ortszeit, auch wenn in UTC noch gestern ist', () => {
    expect(offerDateToday(new Date('2026-11-05T23:30:00Z'))).toBe('2026-11-06')
  })

  it('Bearbeiten: alle sieben Werte vorbelegt, ungerundet und mit Komma', () => {
    expect(
      comparisonFormValues({
        providerName: 'Beispiel Energie',
        energyPriceCtPerKwh: 14.945,
        baseFeeEurPerMonth: 3.9,
        priceBasis: 'gross',
        source: 'angebot',
        offerDate: '2026-10-12',
        relation: 'own_contract',
      }),
    ).toEqual({
      providerName: 'Beispiel Energie',
      energyPriceCtPerKwh: '14,945',
      baseFeeEurPerMonth: '3,9',
      priceBasis: 'gross',
      source: 'angebot',
      offerDate: '2026-10-12',
      relation: 'own_contract',
    })
  })

  it('Bearbeiten im Bestand: Quelle leer, Datum heute', () => {
    const values = comparisonFormValues({
      providerName: 'Beispiel Energie',
      energyPriceCtPerKwh: 14.94,
      baseFeeEurPerMonth: 3.9,
      priceBasis: 'net',
      source: null,
      offerDate: null,
      relation: 'other_supplier',
    })
    expect(values.source).toBe('')
    expect(values.offerDate).toBe(offerDateToday())
  })

  it('Speichern nach dem Bearbeiten überschreibt den Satz, ein zweiter entsteht nicht', async () => {
    await saveMeteringPointTariffComparisonAction({}, comparisonForm())
    const keysBefore = Object.keys(draft).sort()

    const state = await saveMeteringPointTariffComparisonAction(
      {},
      comparisonForm({ providerName: 'Anderer Anbieter', source: 'angebot', energyPriceCtPerKwh: '12,5' }),
    )

    expect(state.success).toContain('Anderer Anbieter')
    expect(Object.keys(draft).sort()).toEqual(keysBefore)
    expect(draft[TARIFF_COMPARISON_PROVIDER_NAME_KEY]).toBe('Anderer Anbieter')
    expect(draft[TARIFF_COMPARISON_ENERGY_PRICE_KEY]).toBe(12.5)
    expect(draft[TARIFF_COMPARISON_SOURCE_KEY]).toBe('angebot')
  })

  it('Löschen entfernt alle sieben Schlüssel, der Bestand bleibt', async () => {
    await saveMeteringPointTariffComparisonAction({}, comparisonForm())
    const fd = new FormData()
    fd.set('projectId', PROJECT_ID)
    fd.set('meteringPointId', POINT_ID)

    const state = await deleteMeteringPointTariffComparisonAction({}, fd)

    expect(state.success).toBeDefined()
    expect(COMPARISON_KEYS).toHaveLength(7)
    for (const key of COMPARISON_KEYS) expect(draft).not.toHaveProperty(key)
    expect(draft.energyPriceCtPerKwh).toBe(EXISTING.energyPriceCtPerKwh)
  })

  it('⚠ ein leeres Betragsfeld gilt NICHT als 0 — `Number("")` ist 0 und wäre endlich', async () => {
    const state = await saveMeteringPointTariffComparisonAction(
      {},
      comparisonForm({ energyPriceCtPerKwh: '' }),
    )

    expect(state.fieldErrors?.energyPriceCtPerKwh).toBeDefined()
    expect(draft).not.toHaveProperty(TARIFF_COMPARISON_ENERGY_PRICE_KEY)
  })

  it('gibt eine entzogene Rolle als solche zurück, ohne den Entwurf anzufassen', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } })

    const state = await saveMeteringPointTariffComparisonAction({}, comparisonForm())

    expect(state.formError).toBe('Keine Berechtigung. Bitte laden Sie die Seite neu.')
    expect(state.success).toBeUndefined()
    for (const key of COMPARISON_KEYS) expect(draft).not.toHaveProperty(key)
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('Tarif-Station — Annahmen für die Wirtschaftlichkeit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    draft = { ...EXISTING, subsidyPercent: 30 }
    withDraftWrappers()
  })

  function assumptionsForm(values: Record<string, string>): FormData {
    const fd = new FormData()
    fd.set('projectId', PROJECT_ID)
    fd.set('meteringPointId', POINT_ID)
    for (const [key, value] of Object.entries(values)) fd.set(key, value)
    return fd
  }

  it('ein Fixbetrag inkl. USt wird netto gespeichert und ersetzt den Prozentwert', async () => {
    const state = await saveMeteringPointAnalysisAssumptionsAction(
      {},
      assumptionsForm({
        horizonYears: '15',
        subsidyMode: 'fixed',
        subsidyValue: '6.000',
        subsidyPriceBasis: 'gross',
      }),
    )
    expect(state.success).toBeDefined()
    expect(draft.horizonYears).toBe(15)
    expect(draft.fixedSubsidyEur).toBe(5000)
    expect(draft.fixedSubsidyPriceBasis).toBe('gross')
    expect(draft).not.toHaveProperty('subsidyPercent')
    expect(draft.energyPriceCtPerKwh).toBe(EXISTING.energyPriceCtPerKwh)
  })

  it('€ pro kWh: Programmzeilen lückenlos und netto gespeichert, Prozentwert entfernt, Satz Pflicht', async () => {
    draft = { ...EXISTING, subsidyPercent: 30, subsidyProgram3EurPerKwh: 99 }
    const state = await saveMeteringPointAnalysisAssumptionsAction(
      {},
      assumptionsForm({
        subsidyMode: 'per_kwh',
        subsidyPriceBasis: 'gross',
        program0Label: 'Wiener Landesförderung',
        program0EurPerKwh: '150',
        program0MaxKwh: '10',
        program0MaxPercent: '30',
        program2EurPerKwh: '120',
      }),
    )
    expect(state.success).toBeDefined()
    expect(draft).toMatchObject({
      subsidyProgramsPriceBasis: 'gross',
      subsidyProgram1Label: 'Wiener Landesförderung',
      subsidyProgram1EurPerKwh: 125,
      subsidyProgram1MaxKwh: 10,
      subsidyProgram1MaxPercent: 30,
      subsidyProgram2EurPerKwh: 100,
    })
    expect(draft).not.toHaveProperty('subsidyPercent')
    expect(draft).not.toHaveProperty('subsidyProgram3EurPerKwh')

    const invalid = await saveMeteringPointAnalysisAssumptionsAction(
      {},
      assumptionsForm({ subsidyMode: 'per_kwh', subsidyPriceBasis: 'net', program0MaxKwh: '10' }),
    )
    expect(invalid.fieldErrors?.program0EurPerKwh).toBeDefined()
    expect(draft.subsidyProgram1EurPerKwh).toBe(125)
  })

  it('leere Felder entfernen Horizont und Förderung — der Lauf rechnet wie ohne Angabe', async () => {
    draft = { ...EXISTING, horizonYears: 20, subsidyPercent: 30 }
    const state = await saveMeteringPointAnalysisAssumptionsAction(
      {},
      assumptionsForm({ subsidyMode: 'percent' }),
    )
    expect(state.success).toBeDefined()
    expect(draft).not.toHaveProperty('horizonYears')
    expect(draft).not.toHaveProperty('subsidyPercent')
  })

  it('weist einen Horizont ausserhalb 1–30 und einen Anteil über 100 % ab, ohne zu schreiben', async () => {
    const state = await saveMeteringPointAnalysisAssumptionsAction(
      {},
      assumptionsForm({ horizonYears: '31', subsidyMode: 'percent', subsidyValue: '120' }),
    )
    expect(state.fieldErrors?.horizonYears).toBeDefined()
    expect(state.fieldErrors?.subsidyValue).toBeDefined()
    expect(draft.subsidyPercent).toBe(30)
    expect(rpc).not.toHaveBeenCalledWith('update_metering_point_draft', expect.anything())
  })

  it('Steuerangaben nur mit Marker (Gewerbe-Formular); ohne Marker bleiben sie unberührt', async () => {
    draft = { ...EXISTING }
    await saveMeteringPointAnalysisAssumptionsAction(
      {},
      assumptionsForm({
        taxFields: '1',
        investitionsfreibetragPercent: '20',
        taxRatePercent: '23',
        depreciationYears: '10',
      }),
    )
    expect(draft).toMatchObject({
      investitionsfreibetragPercent: 20,
      taxRatePercent: 23,
      depreciationYears: 10,
    })

    await saveMeteringPointAnalysisAssumptionsAction({}, assumptionsForm({ horizonYears: '12' }))
    expect(draft).toMatchObject({ horizonYears: 12, taxRatePercent: 23, depreciationYears: 10 })

    const state = await saveMeteringPointAnalysisAssumptionsAction(
      {},
      assumptionsForm({ taxFields: '1', depreciationYears: '7,5' }),
    )
    expect(state.fieldErrors?.depreciationYears).toBeDefined()
  })

  it('Förderhinweis: genau 120 Zeichen gespeichert, 121 abgewiesen, leer entfernt, ohne Feld unberührt', async () => {
    draft = { ...EXISTING }
    const note = 'x'.repeat(120)
    expect((await saveMeteringPointAnalysisAssumptionsAction({}, assumptionsForm({ subsidyNote: note }))).success).toBeDefined()
    expect(draft.subsidyNote).toBe(note)

    const tooLong = await saveMeteringPointAnalysisAssumptionsAction({}, assumptionsForm({ subsidyNote: `${note}y` }))
    expect(tooLong.fieldErrors?.subsidyNote).toBeDefined()
    expect(tooLong.values?.subsidyNote).toBe(`${note}y`)
    expect(draft.subsidyNote).toBe(note)

    await saveMeteringPointAnalysisAssumptionsAction({}, assumptionsForm({ horizonYears: '12' }))
    expect(draft.subsidyNote).toBe(note)

    await saveMeteringPointAnalysisAssumptionsAction({}, assumptionsForm({ subsidyNote: '  ' }))
    expect(draft).not.toHaveProperty('subsidyNote')
  })
})

describe('Tarif-Station — dynamischer Tarif (alle Länder)', () => {
  const KEYS = ['dynamicSupplierName', 'dynamicMarkupCtPerKwh', 'dynamicBaseFeeEurPerMonth']

  function dynamicForm(fields: Record<string, string>): FormData {
    const fd = new FormData()
    fd.set('projectId', PROJECT_ID)
    fd.set('meteringPointId', POINT_ID)
    for (const [key, value] of Object.entries(fields)) fd.set(key, value)
    return fd
  }

  const VALID = {
    supplierName: ' Beispiel Spot ',
    markupCtPerKwh: '1,5',
    baseFeeEurPerMonth: '4,90',
  }

  const writes = () => rpc.mock.calls.filter(([fn]) => fn === 'update_metering_point_draft')

  beforeEach(() => {
    vi.clearAllMocks()
    draft = { energyPriceCtPerKwh: 24.5, [TARIFF_COMPARISON_PROVIDER_NAME_KEY]: 'Fremder Anbieter' }
    projectCountry = 'DE'
    withDraftWrappers()
  })

  it.each(['AT', 'DE'] as const)(
    '%s: speichert genau die drei Schlüssel (Komma, getrimmter Name, 0 gültig), löscht sie, fremde bleiben',
    async (country) => {
      projectCountry = country

      const state = await saveMeteringPointDynamicTariffAction(
        {},
        dynamicForm({ ...VALID, baseFeeEurPerMonth: '0' }),
      )

      expect(state.fieldErrors).toBeUndefined()
      expect(state.formError).toBeUndefined()
      expect(draft.dynamicSupplierName).toBe('Beispiel Spot')
      expect(draft.dynamicMarkupCtPerKwh).toBe(1.5)
      expect(draft.dynamicBaseFeeEurPerMonth).toBe(0)
      expect(draft.energyPriceCtPerKwh).toBe(24.5)
      expect(draft[TARIFF_COMPARISON_PROVIDER_NAME_KEY]).toBe('Fremder Anbieter')
      expect(writes()).toHaveLength(1)
      expect(rpc.mock.calls.some(([fn]) => fn === 'admin_get_project')).toBe(false)

      const deleted = await deleteMeteringPointDynamicTariffAction({}, dynamicForm({}))
      expect(deleted.formError).toBeUndefined()
      for (const key of KEYS) expect(key in draft).toBe(false)
      expect(draft.energyPriceCtPerKwh).toBe(24.5)
      expect(draft[TARIFF_COMPARISON_PROVIDER_NAME_KEY]).toBe('Fremder Anbieter')
    },
  )

  it('Speichern über die Maske macht vorbelegte Werte zur Nutzereingabe (Herkunft measured)', async () => {
    const at = '2026-10-01T00:00:00.000Z'
    draft = {
      dynamicSupplierName: 'aWATTar HOURLY',
      dynamicMarkupCtPerKwh: 1.5,
      dynamicBaseFeeEurPerMonth: 4.79,
      _provenance: Object.fromEntries(KEYS.map((key) => [key, { source: 'assumed', at }])),
    }

    const state = await saveMeteringPointDynamicTariffAction(
      {},
      dynamicForm({ supplierName: 'aWATTar HOURLY', markupCtPerKwh: '1,8', baseFeeEurPerMonth: '4,79' }),
    )

    expect(state.formError).toBeUndefined()
    expect(draft.dynamicMarkupCtPerKwh).toBe(1.8)
    const provenance = draft._provenance as Record<string, { source: string }>
    for (const key of KEYS) expect(provenance[key]?.source).toBe('measured')
  })

  it.each([
    ['nur ein Wert', { ...VALID, baseFeeEurPerMonth: '' }],
    ['negativer Wert', { ...VALID, markupCtPerKwh: '-1' }],
    ['Text statt Zahl', { ...VALID, markupCtPerKwh: 'abc' }],
  ])('speichert nicht bei ungültiger Eingabe: %s', async (_name, fields) => {
    const state = await saveMeteringPointDynamicTariffAction({}, dynamicForm(fields))

    expect(Object.keys(state.fieldErrors ?? {}).length).toBeGreaterThan(0)
    expect(writes()).toHaveLength(0)
  })

  it('Round-Trip: der Leser liest genau das Gespeicherte; leerer Name ergibt „Börsentarif"', async () => {
    await saveMeteringPointDynamicTariffAction({}, dynamicForm(VALID))
    expect(readDraftDynamicTariff(draft)).toEqual({
      supplier: 'Beispiel Spot',
      markupCtPerKwh: 1.5,
      baseFeeEurPerMonth: 4.9,
    })

    // Ein leerer Name entfernt einen früheren Namen, statt ihn stehen zu lassen.
    await saveMeteringPointDynamicTariffAction({}, dynamicForm({ ...VALID, supplierName: '  ' }))
    expect('dynamicSupplierName' in draft).toBe(false)
    expect(readDraftDynamicTariff(draft)).toEqual({
      supplier: 'Börsentarif',
      markupCtPerKwh: 1.5,
      baseFeeEurPerMonth: 4.9,
    })
  })
})
