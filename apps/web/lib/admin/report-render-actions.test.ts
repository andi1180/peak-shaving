import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * D12 Teil 2 — die Admin-Aktion, die einen Zählpunkt durchrechnet und daraus eine Übergabe für den
 * Report-Renderer anlegt.
 *
 * ⚠ GEMESSEN WIRD DER INHALT DER ÜBERGABE, NICHT NUR IHR ZUSTANDEKOMMEN. `create_report_render_request`
 * nimmt zwei beliebige `jsonb` entgegen und kennt kein Vokabular für Analysen: eine leere oder
 * vertauschte Nutzlast liefe dort widerspruchslos durch, und der Renderer bekäme eine Übergabe, die
 * vollständig aussieht. Der Test greift deshalb die Argumente des Wrappers ab.
 */

import {
  REPORT_OPTIONAL_SECTIONS_FIELD,
  REPORT_OPTIONAL_SECTIONS_MARKER,
  emptyInvoiceExtraction,
  resolveOutlookAssumptions,
  type InvoiceExtraction,
} from 'shared'

import { DEMO_BATTERY_CATALOG } from 'shared/fixtures'

import { setDraftField } from '@/lib/project-chat/draft'
import { invoiceDraftValues } from './invoice-extractions'
import { buildGeneratedPvSeriesFile } from '../../../../packages/extractors/src/pv-reference/generated-series'

const rpc = vi.fn()
const readProjectDocument = vi.fn()
const fetchCatalog = vi.fn()
const CATALOG_META = { [DEMO_BATTERY_CATALOG[0]!.id]: { memodoId: 1, priceAsOf: '2026-09-22', rteSource: 'annahme', listPriceNet: 1 } }

/*
 * Der Drei-Wege-Vergleich fragt seit dem `fetchTariffPricing`-Port zwei Tabellen ab. Hier ist nichts
 * gepflegt — die Abfragen antworten leer, der Hebel ist damit nicht berechenbar, und genau das ist
 * der Punkt: die Analyse läuft trotzdem durch. Ohne diesen Stub wäre der Lauf zwar ebenfalls grün
 * (jede Seite scheitert für sich), aber mit zwei Fehler-Protokollzeilen in einem passenden Test.
 */
const emptyQuery: Record<string, unknown> = {
  then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
}
for (const method of ['select', 'eq', 'is', 'or', 'lte', 'gte', 'lt', 'order', 'range']) {
  emptyQuery[method] = () => emptyQuery
}

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc, from: () => emptyQuery }),
}))
vi.mock('./battery-catalog-source', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./battery-catalog-source')>()),
  fetchBatteryCatalogForAnalysis: (_client: unknown, category: string) => fetchCatalog(category),
}))
// Stichtag der Übergabe fest: die AT-Outlook-Tabelle beginnt am 22.12.2026.
vi.mock('./tariff-draft', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./tariff-draft')>()),
  offerDateToday: () => '2026-12-22',
}))
vi.mock('@/lib/project-documents/documents', () => ({
  readProjectDocument: (id: string) => readProjectDocument(id),
}))

const { createReportRenderRequestAction } = await import('./report-render-actions')

const PROJECT_ID = '11111111-2222-4333-8444-555555555555'
const POINT_ID = '66666666-7777-4888-8999-aaaaaaaaaaaa'
const REQUEST_ID = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'
const DOCUMENT_ID = 'cccccccc-dddd-4eee-8fff-000000000000'

/** Ein vollständiger Tarif-Entwurf, wie ihn die Rechnung-Station hinterlässt. */
const DRAFT: Record<string, unknown> = {
  netzebene: 'NE 7',
  meteringVariant: 'mit_leistungsmessung',
  leistungspreisEurPerKwYear: 82.92,
  minBillableKw: 0,
  energyPriceCtPerKwh: 24.5,
  einspeiseverguetungCtPerKwh: 7.2,
  supplierBaseFeeEurPerMonth: 14.9,
  netzbetreiber: 'wiener_netze',
}

/** Ein Tag mit Morgenspitze — 96 Viertelstunden, ISO-Zeitstempel, Semikolon/Dezimalkomma. */
function loadProfileCsv(): string {
  const rows: string[] = ['Zeitstempel;Bezug (kW)']
  for (let i = 0; i < 96; i += 1) {
    const at = new Date(Date.UTC(2025, 2, 17, 0, 0) + i * 15 * 60_000)
    const hour = at.getUTCHours()
    const kw = hour >= 5 && hour < 8 ? 48 : hour >= 8 && hour < 18 ? 22 : 9
    rows.push(`${at.toISOString().slice(0, 16)};${String(kw).replace('.', ',')}`)
  }
  return rows.join('\n')
}

function form(): FormData {
  const fd = new FormData()
  fd.set('projectId', PROJECT_ID)
  fd.set('meteringPointId', POINT_ID)
  return fd
}

function withWrappers(draft: Record<string, unknown>, segment: string | null = 'betrieb') {
  rpc.mockImplementation(async (fn: string) => {
    if (fn === 'admin_get_project') {
      return {
        data: { status: 'ok', project: { id: PROJECT_ID, customer_label: 'Bäckerei Gruber', segment } },
        error: null,
      }
    }
    if (fn === 'list_metering_points') {
      return {
        data: {
          status: 'ok',
          metering_points: [
            { id: POINT_ID, draft, source_document_id: DOCUMENT_ID },
          ],
        },
        error: null,
      }
    }
    if (fn === 'create_report_render_request') return { data: REQUEST_ID, error: null }
    throw new Error(`unerwarteter Wrapper: ${fn}`)
  })
}

beforeEach(() => {
  fetchCatalog.mockReset()
  fetchCatalog.mockImplementation(async (category: string) => ({
    kind: 'available',
    category,
    batteries: DEMO_BATTERY_CATALOG,
    meta: CATALOG_META,
    skipped: [],
  }))
  rpc.mockReset()
  readProjectDocument.mockReset()
  readProjectDocument.mockResolvedValue({
    ok: true,
    bytes: new TextEncoder().encode(loadProfileCsv()).buffer,
    filename: 'lastgang-2025.csv',
    contentType: 'text/csv',
  })
})

describe('createReportRenderRequestAction', () => {
  it('legt aus einem vollständigen Entwurf eine Übergabe an — mit Ergebnis UND Lastgang', async () => {
    withWrappers(DRAFT)

    const state = await createReportRenderRequestAction({}, form())
    expect(state.formError).toBeUndefined()
    /*
     * ⚠ Die Kennung steht seit dem D12-Abschluss im ZIEL, nicht im Meldungstext: sie führt auf die
     * Leseseite in `apps/website`, und eine von Hand übertragene Kennung mit Tippfehler sähe aus wie
     * eine abgelaufene Übergabe.
     */
    expect(state.successHref).toContain(REQUEST_ID)
    expect(state.successHref).toContain('/report/')

    const call = rpc.mock.calls.find(([fn]) => fn === 'create_report_render_request')
    expect(call).toBeDefined()
    const args = call![1] as Record<string, unknown>

    // Das Ergebnis ist gerechnet, nicht leer durchgereicht.
    const result = args.p_analysis_result as { current: { billedKw: number }; perBattery: unknown[] }
    expect(result.current.billedKw).toBeCloseTo(48, 6)
    expect(result.perBattery.length).toBeGreaterThan(0)

    // Der Lastgang steht daneben — er kommt im AnalysisResult nicht vor.
    const loadProfile = args.p_load_profile as { readings: unknown[]; intervalMinutes: number }
    expect(loadProfile.readings).toHaveLength(96)
    expect(loadProfile.intervalMinutes).toBe(15)

    /*
     * Zehn Felder, als WERTE — kein Verweis auf den veränderlichen Entwurf.
     *
     * ⚠ `optionalSections` FEHLT hier, und das ist die Zusage: dieses Formular führt die Auswahl
     * nicht, und ein fehlendes Feld heisst auf der Leseseite ALLE VIER (Report-Baukasten C). Eine
     * leere Liste hiesse das Gegenteil — s. den Marker-Test unten.
     */
    expect(args.p_report_input_meta).toEqual({
      customerLabel: 'Bäckerei Gruber',
      netzbetreiber: 'wiener_netze',
      // Projekt ohne Landesangabe → Vorgabeland.
      country: 'AT',
      netzebene: 7,
      supplierBaseFeeEurPerMonth: 14.9,
      /*
       * D5 — `null` heisst „die PV-Frage wurde nie beantwortet" (dieser Entwurf stellt sie nicht),
       * und der Befund ist leer, weil ein Tageslastgang die Mindest-Tageszahl je Monat nicht
       * erreicht und deshalb gar nicht erst bewertet wird.
       */
      hasPv: null,
      /* Ohne Anlage gibt es keine Stufe — der Report liest `null` wie `existing` und ändert damit
         kein Wort (`DEFAULT_PV_STAGE`). */
      pvStage: null,
      /* Ohne erfasste Modulfläche gibt es keine Nennleistung — der Satz der Zusammenfassung steht
         dann ohne Klammerwert (`PdfReportInput.pvPeakPowerKwp`). */
      pvPeakPowerKwp: null,
      pvOutageMonths: [],
      /*
       * D9 — beide leer: dieser Entwurf hat keinen Netzbetreiber-Preisblatt-Treffer (der Port ist
       * im Prüfstand nicht gesetzt) und keine gelesene Rechnung. Leer heisst in der
       * Datenquellen-Tabelle „nicht nachverfolgt"/„nicht erfasst" — nie ein erfundener Stand.
       */
      gridTariffValidFrom: [],
      invoicePeriods: [],
      batteryCatalogMeta: CATALOG_META,
      // H3: Segment betrieb → Anzeige netto.
      priceDisplay: 'net',
      // Outlook ohne Projektwerte: die AT-Tabelle, als Werte.
      outlookAssumptions: resolveOutlookAssumptions('AT', '2026-12-22', {}),
      meteringPointId: POINT_ID,
      projectId: PROJECT_ID,
    })
    expect(JSON.stringify(args.p_report_input_meta)).not.toContain('sourceNote')
    expect(args.p_ttl_hours).toBe(24)
    expect(fetchCatalog).toHaveBeenCalledWith('gewerbe')
  })

  /*
   * ⚠ DER FALL, DER DEN FEHLER VOM 16.09.2026 SICHTBAR MACHT. Der Entwurf entsteht hier NICHT von
   * Hand, sondern genau so, wie die Rechnung-Station ihn nach einem reinen Scan hinterlässt — über
   * `invoiceDraftValues`. Ein von Hand gesetztes `netzbetreiber` im Fixture prüfte nur die Fixture.
   */
  it('⚠ trägt den Netzbetreiber auch nach einem REINEN Rechnungs-Scan in die Übergabe', async () => {
    const gelesen: InvoiceExtraction = {
      ...emptyInvoiceExtraction(),
      netzbetreiber: 'wiener_netze',
      netzebene: 7,
      meteringVariant: 'mit_leistungsmessung',
      rates: {
        ...emptyInvoiceExtraction().rates,
        leistungspreisEurPerKwYear: 82.92,
        minBillableKw: 0,
        energyPriceCtPerKwh: 24.5,
        einspeiseverguetungCtPerKwh: 7.2,
      },
    }

    let draft: Record<string, unknown> = {}
    for (const { field, value } of invoiceDraftValues(gelesen)) {
      draft = setDraftField(draft, field, value, 'measured', undefined, new Date('2026-09-16T08:00:00Z'))
    }
    withWrappers(draft)

    const state = await createReportRenderRequestAction({}, form())
    expect(state.formError).toBeUndefined()

    const call = rpc.mock.calls.find(([fn]) => fn === 'create_report_render_request')
    const meta = call![1].p_report_input_meta as Record<string, unknown>
    expect(meta.netzbetreiber).toBe('wiener_netze')
  })

  it('geplante PV: die gemessene Reihe reist nur im Modus `measured_peaks` mit', async () => {
    const timestamps = Array.from({ length: 96 }, (_, i) =>
      new Date(Date.UTC(2025, 2, 16, 23, 0) + i * 15 * 60_000).toISOString(),
    )
    const pvJson = buildGeneratedPvSeriesFile({
      hourlySeries: [Array.from({ length: 8760 }, () => 5)],
      timestamps,
      weatherYears: { from: 2014, to: 2023 },
      smoothingOptimismPercent: 4.9,
    }).text
    readProjectDocument.mockImplementation(async (id: string) => ({
      ok: true,
      bytes: new TextEncoder().encode(id === 'pv-1' ? pvJson : loadProfileCsv()).buffer,
      filename: id === 'pv-1' ? 'pv.json' : 'lastgang-2025.csv',
      contentType: 'text/plain',
    }))
    const planned = {
      ...DRAFT,
      hasPv: true,
      pvStage: 'planned',
      pvProfileSource: 'generated',
      pvGeneratedDocumentId: 'pv-1',
    }
    const transferFor = async (draft: Record<string, unknown>) => {
      rpc.mockReset()
      withWrappers(draft)
      expect((await createReportRenderRequestAction({}, form())).formError).toBeUndefined()
      return rpc.mock.calls.find(([fn]) => fn === 'create_report_render_request')![1]
    }

    const active = await transferFor({ ...planned, estimatedPvPeakMode: 'measured_peaks' })
    const measured = active.p_report_input_meta.measuredGridPowerKw as number[]
    const net = active.p_load_profile.readings as { gridPowerKw: number }[]
    expect(measured).toHaveLength(96)
    expect(Math.max(...measured)).toBe(48)
    expect(Math.max(...net.map((r) => r.gridPowerKw))).toBe(43)

    // Der Hinweis „PV-Erzeugung geschätzt" braucht die Wetterjahre — mit und ohne Modus.
    expect(active.p_report_input_meta.estimatedPv.weatherYears).toEqual({ from: 2014, to: 2023 })

    const blocked = (await transferFor(planned)).p_report_input_meta
    expect(blocked).not.toHaveProperty('measuredGridPowerKw')
    expect(blocked).toHaveProperty('estimatedPv')
  })

  it('Quelle, Angebotsdatum und Brutto-Eingabe des Vergleichstarifs reisen in die Übergabe', async () => {
    withWrappers({
      ...DRAFT,
      tariffComparisonSource: 'tarife_at',
      tariffComparisonOfferDate: '2026-10-12',
      tariffComparisonPriceBasis: 'gross',
    })

    await createReportRenderRequestAction({}, form())

    const call = rpc.mock.calls.find(([fn]) => fn === 'create_report_render_request')
    expect(call![1].p_report_input_meta.comparisonTariffOrigin).toEqual({
      source: 'tarife_at',
      offerDate: '2026-10-12',
      enteredPriceBasis: 'gross',
    })
  })

  it('Outlook reist als Wertkopie: ein später geänderter Entwurf ändert die Übergabe nicht', async () => {
    const draft: Record<string, unknown> = {
      ...DRAFT,
      outlookEnergyHighPercent: 6,
      outlookReason: 'Kunde rechnet mit stärker steigenden Preisen.',
    }
    withWrappers(draft)
    await createReportRenderRequestAction({}, form())
    draft.outlookEnergyHighPercent = 8
    await createReportRenderRequestAction({}, form())

    const metas = rpc.mock.calls
      .filter(([fn]) => fn === 'create_report_render_request')
      .map(([, args]) => args.p_report_input_meta.outlookAssumptions)
    expect(metas[0].values.energyHigh).toEqual({
      percentPerYear: 6,
      basis: 'assumed',
      reason: 'Kunde rechnet mit stärker steigenden Preisen.',
      origin: 'project',
    })
    expect(metas[1].values.energyHigh.percentPerYear).toBe(8)
  })

  it('ohne Grundgebühr im Entwurf steht `null` — nicht 0', async () => {
    const { supplierBaseFeeEurPerMonth: _weg, ...ohneGrundgebuehr } = DRAFT
    withWrappers(ohneGrundgebuehr)

    const state = await createReportRenderRequestAction({}, form())
    expect(state.formError).toBeUndefined()

    const call = rpc.mock.calls.find(([fn]) => fn === 'create_report_render_request')
    const meta = call![1].p_report_input_meta as Record<string, unknown>
    // 0 hiesse „keine Grundgebühr vereinbart" — eine Angabe, die niemand gemacht hat.
    expect(meta.supplierBaseFeeEurPerMonth).toBeNull()
  })

  it('Report-Baukasten C: die Auswahl reist nur MIT dem Marker, und dann auch leer', async () => {
    withWrappers(DRAFT)

    const gewaehlt = form()
    gewaehlt.set(REPORT_OPTIONAL_SECTIONS_MARKER, '1')
    gewaehlt.append(REPORT_OPTIONAL_SECTIONS_FIELD, 'pv_outage')
    gewaehlt.append(REPORT_OPTIONAL_SECTIONS_FIELD, 'hour_flow')
    gewaehlt.append(REPORT_OPTIONAL_SECTIONS_FIELD, 'erfunden')

    expect((await createReportRenderRequestAction({}, gewaehlt)).formError).toBeUndefined()
    const gewaehltMeta = rpc.mock.calls.find(
      ([fn]) => fn === 'create_report_render_request',
    )![1].p_report_input_meta as Record<string, unknown>
    /* Reihenfolge aus der Konstante, unbekannter Wert verworfen — was aus einem Formular kommt,
       kommt aus einem Browser. */
    expect(gewaehltMeta.optionalSections).toEqual(['hour_flow', 'pv_outage'])

    /*
     * ⚠ ALLE VIER ABGEWÄHLT ist eine AUSGEÜBTE Wahl und muss als leere Liste ankommen — nicht als
     * fehlendes Feld. Ohne den Marker sähen beide Fälle im `FormData` gleich aus, und sie bedeuten
     * das Gegenteil voneinander.
     */
    rpc.mockClear()
    withWrappers(DRAFT)
    const keine = form()
    keine.set(REPORT_OPTIONAL_SECTIONS_MARKER, '1')

    expect((await createReportRenderRequestAction({}, keine)).formError).toBeUndefined()
    const keineMeta = rpc.mock.calls.find(
      ([fn]) => fn === 'create_report_render_request',
    )![1].p_report_input_meta as Record<string, unknown>
    expect(keineMeta.optionalSections).toEqual([])
  })

  it('⚠ bei gesperrtem Entwurf (geschätzte PV) entsteht GAR KEINE Zeile', async () => {
    withWrappers({ ...DRAFT, hasPv: true, pvProfileSource: 'generated', pvEstimatedAnnualKwh: 12_000 })

    const state = await createReportRenderRequestAction({}, form())

    // Die Meldung des Laufs kommt unverändert an — sie nennt die betroffenen Felder.
    expect(state.success).toBeUndefined()
    expect(state.formError).toContain('pvProfileSource')
    expect(rpc.mock.calls.some(([fn]) => fn === 'create_report_render_request')).toBe(false)
  })
})

describe('K3c — Speicherkatalog aus dem Segment', () => {
  it('privat liest den Heim-Katalog; leer ergibt eine Analyse ohne Vorschlag und den Hinweis', async () => {
    withWrappers(DRAFT, 'privat')
    fetchCatalog.mockResolvedValue({ kind: 'empty', category: 'heim', skipped: [] })

    const state = await createReportRenderRequestAction({}, form())

    expect(fetchCatalog).toHaveBeenCalledWith('heim')
    expect(state.formError).toBeUndefined()
    expect(state.success).toContain('Privathaushalte im Aufbau')
    const call = rpc.mock.calls.find(([fn]) => fn === 'create_report_render_request')!
    const args = call[1] as { p_analysis_result: { recommendation: unknown }; p_report_input_meta: object }
    expect(args.p_analysis_result.recommendation).toBeNull()
    expect(args.p_report_input_meta).not.toHaveProperty('batteryCatalogMeta')
  })

  it('ohne Segment und bei gescheitertem Abruf entsteht KEINE Übergabe', async () => {
    withWrappers(DRAFT, null)
    expect((await createReportRenderRequestAction({}, form())).formError).toContain('kein Segment')
    expect(fetchCatalog).not.toHaveBeenCalled()

    withWrappers(DRAFT)
    fetchCatalog.mockResolvedValue({ kind: 'failed', reason: 'request_failed', message: 'x' })
    expect((await createReportRenderRequestAction({}, form())).formError).toContain('erneut versuchen')
    expect(rpc.mock.calls.some(([fn]) => fn === 'create_report_render_request')).toBe(false)
  })
})
