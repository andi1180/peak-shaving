import { describe, expect, it, vi } from 'vitest'

/*
 * Vorbereitung Drei-Wege-Vergleich — die drei Eigenschaften, die NUR hier falsch werden können.
 *
 * Was der Supabase-Client aus einer Abfrage macht, ist im DB-Gate gemessen (B21-1). Geprüft wird
 * hier, was dieses Modul entscheidet und was ohne Meldung schiefginge:
 *
 *   1. Ein Lastgang über einen Tarifwechsel bekommt ALLE überschneidenden Zeilen — nicht die erste.
 *      Nur eine gelesen, rechnete der Rest des Jahres mit den Preisen des Vorjahres: keine
 *      Fehlermeldung, nur ein falsches Ergebnis.
 *   2. Über 1.000 Preise werden SEITENWEISE gelesen. Ohne Seitenschleife käme der Rest als LÜCKE
 *      zurück — der Vergleich wäre „nicht berechenbar", und der Grund (fehlende Pagination) stünde
 *      nirgends; es sähe aus wie ein stehengebliebener Cron.
 *   3. Eine ECHTE Lücke wird trotzdem als solche gemeldet — sonst wäre (2) durch „meldet nie eine
 *      Lücke" trivial erfüllbar.
 */

vi.mock('server-only', () => ({}))

const { buildLevySchedule } = await import('shared')

const { readGridTariffRowsForAnalysis, readSpotPricesForAnalysis, readTariffPricingForAnalysis } =
  await import('./analysis-tariff-inputs')

type Call = { method: string; args: unknown[] }

/**
 * Ein Abfragebau, der GENAU die Kette bedient, die das Modul fährt, und die Aufrufe mitschreibt.
 * `results` ist eine Warteschlange: jede aufgelöste Abfrage nimmt den nächsten Eintrag — nur so
 * lässt sich eine Seitenschleife überhaupt beobachten.
 */
function stubClient(results: { data: unknown[] | null; error: { message: string } | null }[]) {
  const calls: Call[] = []
  let next = 0

  const builder: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(results[Math.min(next++, results.length - 1)]).then(resolve),
  }
  for (const method of ['select', 'eq', 'is', 'or', 'lte', 'gte', 'gt', 'lt', 'order', 'range'] as const) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args })
      return builder
    }
  }

  const supabase = {
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] })
      return builder
    },
  }

  // Zur Laufzeit derselbe Weg; der echte Client trägt nur deutlich mehr Methoden.
  return { supabase: supabase as never, calls }
}

const WINDOW = { startIso: '2025-06-01T00:00:00.000Z', endIso: '2026-05-31T23:45:00.000Z' }

describe('readGridTariffRowsForAnalysis', () => {
  it('liefert ALLE überschneidenden Zeilen in Rechenkern-Form, nicht nur die erste', async () => {
    const { supabase, calls } = stubClient([
      {
        data: [
          {
            netzverlust_ct_per_kwh: '0.91',
            grundpreis_amount: '38.52',
            grundpreis_unit: 'eur_per_kw_year',
            price_basis: 'net',
            valid_from: '2025-01-01',
            // INKLUSIV letzter Gültigkeitstag — die Kette schliesst lückenlos an die nächste Zeile an.
            valid_until: '2025-12-31',
            grid_tariff_rate_windows: [
              {
                label: 'normal',
                month_day_from: null,
                month_day_to: null,
                time_from: '00:00:00',
                time_to: '24:00:00',
                ct_per_kwh: '1.23',
              },
            ],
          },
          {
            netzverlust_ct_per_kwh: '0.95',
            grundpreis_amount: '40.00',
            grundpreis_unit: 'eur_per_kw_year',
            price_basis: 'net',
            valid_from: '2026-01-01',
            valid_until: null,
            grid_tariff_rate_windows: [],
          },
        ],
        error: null,
      },
    ])

    const rows = await readGridTariffRowsForAnalysis(supabase, {
      operatorId: 'wiener_netze',
      netzebene: 3,
      meteringVariant: null,
      country: 'AT',
      window: WINDOW,
    })

    expect(rows).toEqual([
      {
        validFrom: '2025-01-01',
        validUntil: '2025-12-31',
        netzverlustCtPerKwh: 0.91,
        grundpreisAmount: 38.52,
        grundpreisUnit: 'eur_per_kw_year',
        priceBasis: 'net',
        windows: [
          {
            label: 'normal',
            monthDayFrom: null,
            monthDayTo: null,
            timeFrom: '00:00:00',
            timeTo: '24:00:00',
            ctPerKwh: 1.23,
          },
        ],
      },
      {
        validFrom: '2026-01-01',
        validUntil: null,
        netzverlustCtPerKwh: 0.95,
        grundpreisAmount: 40,
        grundpreisUnit: 'eur_per_kw_year',
        priceBasis: 'net',
        windows: [],
      },
    ])

    // ⚠ `>=` auf `valid_until`: halboffen gelesen fiele der letzte Gültigkeitstag jedes Stands
    // heraus — bei einem Lastgang, der am 31.12. endet, wäre das der ganze Treffer.
    expect(calls).toContainEqual({
      method: 'or',
      args: ['valid_until.is.null,valid_until.gte.2025-06-01'],
    })
    expect(calls).toContainEqual({ method: 'lte', args: ['valid_from', '2026-05-31'] })
    // Auf NE 3 steht `null` in der Spalte; `.eq(..., null)` fände dort NIE eine Zeile.
    expect(calls).toContainEqual({ method: 'is', args: ['metering_variant', null] })
  })

  it('reicht Benutzungsdauer-Stufen durch; ohne Stufen fehlen die Schlüssel ganz', async () => {
    const base = {
      netzverlust_ct_per_kwh: '0',
      grundpreis_amount: '20.5',
      grundpreis_unit: 'eur_per_kw_year',
      price_basis: 'net',
      valid_until: null,
      grid_tariff_rate_windows: [],
    }
    const { supabase, calls } = stubClient([
      {
        data: [
          {
            ...base,
            valid_from: '2025-01-01',
            tier_threshold_hours: '2500',
            tier2_leistungspreis_eur_per_kw_year: '110.4',
            tier2_arbeitspreis_ct_per_kwh: '1.9',
          },
          {
            ...base,
            valid_from: '2026-01-01',
            tier_threshold_hours: null,
            tier2_leistungspreis_eur_per_kw_year: null,
            tier2_arbeitspreis_ct_per_kwh: null,
          },
        ],
        error: null,
      },
    ])

    const [withTiers, without] = await readGridTariffRowsForAnalysis(supabase, {
      operatorId: 'gate_de',
      netzebene: 5,
      meteringVariant: null,
      country: 'DE',
      window: WINDOW,
    })

    expect(withTiers).toMatchObject({
      tierThresholdHours: 2500,
      tier2LeistungspreisEurPerKwYear: 110.4,
      tier2ArbeitspreisCtPerKwh: 1.9,
    })
    expect(Object.keys(without!)).not.toContain('tierThresholdHours')
    expect(Object.keys(without!)).not.toContain('tier2LeistungspreisEurPerKwYear')
    expect(Object.keys(without!)).not.toContain('tier2ArbeitspreisCtPerKwh')
    const select = calls.find((c) => c.method === 'select')?.args[0] as string
    expect(select).toContain('tier_threshold_hours')
  })

  it('wirft bei einem Datenbankfehler, statt eine Fehlanzeige im Preisblatt zu behaupten', async () => {
    const { supabase } = stubClient([{ data: null, error: { message: 'connection reset' } }])

    await expect(
      readGridTariffRowsForAnalysis(supabase, {
        operatorId: 'wiener_netze',
        netzebene: 7,
        meteringVariant: 'mit_leistungsmessung',
        country: 'AT',
        window: WINDOW,
      }),
    ).rejects.toThrow('connection reset')
  })
})

describe('readGridTariffRowsForAnalysis — Land', () => {
  /** Ein Bestand mit Land; der Stub wendet die `.eq`-Filter wirklich an. */
  function filteringClient(rows: Record<string, unknown>[]) {
    const filters: [string, unknown][] = []
    const builder: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({
          data: rows.filter((row) => filters.every(([col, val]) => row[col] === val)),
          error: null,
        }).then(resolve),
    }
    for (const method of ['select', 'is', 'or', 'lte', 'order'] as const) {
      builder[method] = () => builder
    }
    builder.eq = (col: string, val: unknown) => {
      filters.push([col, val])
      return builder
    }
    return { from: () => builder } as never
  }

  const AT_ROW = {
    operator_id: 'wiener_netze',
    country: 'AT',
    netzebene: 6,
    netzverlust_ct_per_kwh: '0.9',
    grundpreis_amount: '40',
    grundpreis_unit: 'eur_per_kw_year',
    price_basis: 'net',
    valid_from: '2025-01-01',
    valid_until: null,
    grid_tariff_rate_windows: [],
  }

  it('ein DE-Projekt mit AT-Betreiber findet keine Zeile — keine stille Kreuzung', async () => {
    const rows = await readGridTariffRowsForAnalysis(filteringClient([AT_ROW]), {
      operatorId: 'wiener_netze',
      netzebene: 6,
      meteringVariant: null,
      country: 'DE',
      window: WINDOW,
    })
    expect(rows).toEqual([])
  })

  it('ein AT-Projekt findet dieselbe Zeile wie bisher', async () => {
    const rows = await readGridTariffRowsForAnalysis(filteringClient([AT_ROW]), {
      operatorId: 'wiener_netze',
      netzebene: 6,
      meteringVariant: null,
      country: 'AT',
      window: WINDOW,
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.grundpreisAmount).toBe(40)
  })
})

/** Stundenpreise ab `startIso`, lückenlos — die Form, in der `spot_prices` sie führt. */
function hourlyRows(startIso: string, count: number) {
  const startMs = Date.parse(startIso)
  return Array.from({ length: count }, (_, i) => ({
    ts_start: new Date(startMs + i * 3_600_000).toISOString(),
    ts_end: new Date(startMs + (i + 1) * 3_600_000).toISOString(),
    ct_per_kwh: '9.5',
    price_basis: 'net',
  }))
}

describe('readSpotPricesForAnalysis', () => {
  it('⚠ liest über die 1.000-Zeilen-Deckelung hinaus weiter, statt still zu kürzen', async () => {
    // 1.100 Stunden ≈ 46 Tage — PostgREST lieferte davon ohne `range()` die ersten 1.000.
    const all = hourlyRows('2026-01-01T00:00:00.000Z', 1100)
    const { supabase, calls } = stubClient([
      { data: all.slice(0, 1000), error: null },
      { data: all.slice(1000), error: null },
    ])

    const series = await readSpotPricesForAnalysis(
      supabase,
      { startIso: '2026-01-01T00:00:00.000Z', endIso: '2026-02-15T19:45:00.000Z' },
      15,
      'awattar_at',
    )

    // Reihenfolge UND Vollständigkeit in einer Zusage: eine blosse Länge liesse offen, ob die
    // zweite Seite an der richtigen Stelle anschliesst.
    expect(series.prices.map((price) => price.tsStart)).toEqual(all.map((row) => row.ts_start))
    // Ohne Seitenschleife wäre der Rest eine LÜCKE — und der wahre Grund stünde nirgends.
    expect(series.complete).toBe(true)
    expect(series.missingRanges).toEqual([])

    const ranges = calls.filter((call) => call.method === 'range').map((call) => call.args)
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ])
  })

  it('meldet eine echte Lücke, statt sie zu überbrücken', async () => {
    // Sechs Stunden, in der Mitte fehlen zwei (04:00–06:00).
    const rows = [...hourlyRows('2026-01-01T00:00:00.000Z', 4), ...hourlyRows('2026-01-01T06:00:00.000Z', 2)]
    const { supabase } = stubClient([{ data: rows, error: null }])

    const series = await readSpotPricesForAnalysis(
      supabase,
      // Das Fenster endet mit dem BEGINN der letzten Viertelstunde; 15 Minuten kommen hinzu.
      { startIso: '2026-01-01T00:00:00.000Z', endIso: '2026-01-01T07:45:00.000Z' },
      15,
      'awattar_at',
    )

    expect(series.complete).toBe(false)
    expect(series.missingRanges).toEqual([
      { fromIso: '2026-01-01T04:00:00.000Z', toIso: '2026-01-01T06:00:00.000Z' },
    ])
    // Der Aufschlag der Intervalldauer: ohne ihn endete die Abfrage um 07:45 und die letzte Stunde
    // (07:00–08:00) gälte als nicht abgedeckt — für JEDEN vollständigen Lastgang eine Lücke.
    expect(series.prices).toHaveLength(6)
  })
})

/**
 * Ein Stub, der die Filter WIRKLICH anwendet — der obige gibt jede Zeile zurück und könnte eine
 * zu enge Abfrage nie zeigen. Stundenpreise 2025-12-31 22:00 bis 2026-01-01 06:00 UTC.
 */
function spotTable(skipHourIso?: string) {
  const rows = hourlyRows('2025-12-31T22:00:00.000Z', 8)
    .filter((row) => row.ts_start !== skipHourIso)
    .map((row) => ({ ...row, provider: 'awattar_at' }))
  const time = (value: unknown) => Date.parse(String(value))
  const client = {
    from: () => {
      const filters: ((row: Record<string, unknown>) => boolean)[] = []
      let range: [number, number] = [0, Infinity]
      const builder: Record<string, unknown> = {
        select: () => builder,
        order: () => builder,
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), builder),
        gt: (c: string, v: unknown) => (filters.push((r) => time(r[c]) > time(v)), builder),
        gte: (c: string, v: unknown) => (filters.push((r) => time(r[c]) >= time(v)), builder),
        lt: (c: string, v: unknown) => (filters.push((r) => time(r[c]) < time(v)), builder),
        range: (from: number, to: number) => ((range = [from, to]), builder),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({
            data: rows.filter((r) => filters.every((f) => f(r))).slice(range[0], range[1] + 1),
            error: null,
          }).then(resolve),
      }
      return builder
    },
  }
  return client as never
}

describe('readSpotPricesForAnalysis — angebrochene Randstunden', () => {
  it.each([
    ['Beginn :15 — die angebrochene erste Stunde fehlt nicht', '2026-01-01T00:15:00.000Z', '2026-01-01T02:30:00.000Z'],
    ['Ende :45 — die angebrochene letzte Stunde ist dabei', '2026-01-01T00:00:00.000Z', '2026-01-01T02:30:00.000Z'],
    ['Beginn zur vollen Stunde — die Stunde davor bleibt draussen', '2026-01-01T00:00:00.000Z', '2026-01-01T02:45:00.000Z'],
  ])('%s', async (_, startIso, endIso) => {
    const series = await readSpotPricesForAnalysis(spotTable(), { startIso, endIso }, 15, 'awattar_at')

    expect(series.prices.map((price) => price.tsStart)).toEqual([
      '2026-01-01T00:00:00.000Z',
      '2026-01-01T01:00:00.000Z',
      '2026-01-01T02:00:00.000Z',
    ])
    expect(series.complete).toBe(true)
    expect(series.missingRanges).toEqual([])
  })

  it('eine echte fehlende Stunde in der Mitte bleibt eine benannte Lücke', async () => {
    const series = await readSpotPricesForAnalysis(
      spotTable('2026-01-01T01:00:00.000Z'),
      { startIso: '2026-01-01T00:15:00.000Z', endIso: '2026-01-01T02:30:00.000Z' },
      15,
      'awattar_at',
    )

    expect(series.complete).toBe(false)
    expect(series.missingRanges).toEqual([
      { fromIso: '2026-01-01T01:00:00.000Z', toIso: '2026-01-01T02:00:00.000Z' },
    ])
  })
})

describe('readTariffPricingForAnalysis', () => {
  it('⚠ lässt jede Preisseite für sich scheitern, statt die ganze Analyse abzubrechen', async () => {
    // Erste Abfrage: Netzentgelte → Fehler. Danach zwei volle Spotpreis-Seiten.
    const { supabase } = stubClient([
      { data: null, error: { message: 'connection reset' } },
      { data: hourlyRows('2026-01-01T00:00:00.000Z', 24), error: null },
    ])
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    const pricing = await readTariffPricingForAnalysis(supabase, {
      operatorId: 'wiener_netze',
      netzebene: 7,
      meteringVariant: 'mit_leistungsmessung',
      window: { startIso: '2026-01-01T00:00:00.000Z', endIso: '2026-01-01T23:45:00.000Z' },
      intervalMinutes: 15,
    }, { category: 'gewerbe', postalCode: null }, {})

    // Die eine Seite fällt aus (⇒ Hebel nicht berechenbar), die andere steht — kein Wurf.
    expect(pricing.gridTariffRows).toBeNull()
    expect(pricing.spotPrices?.prices).toHaveLength(24)
    expect(pricing.spotPrices?.complete).toBe(true)
    // Ohne die Logzeile stünde nirgends, WARUM die Seite fehlt.
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })

  it('fragt die Netzentgelt-Seite ohne Netzbetreiber gar nicht erst an', async () => {
    const { supabase, calls } = stubClient([
      { data: hourlyRows('2026-01-01T00:00:00.000Z', 24), error: null },
    ])

    const pricing = await readTariffPricingForAnalysis(supabase, {
      operatorId: null,
      netzebene: null,
      meteringVariant: null,
      window: { startIso: '2026-01-01T00:00:00.000Z', endIso: '2026-01-01T23:45:00.000Z' },
      intervalMinutes: 15,
    }, { category: 'gewerbe', postalCode: null }, {})

    expect(pricing.gridTariffRows).toBeNull()
    expect(pricing.spotPrices).not.toBeNull()
    expect(calls).not.toContainEqual({ method: 'from', args: ['grid_tariffs'] })
  })
})

describe('readTariffPricingForAnalysis — gewählter Tarifstand', () => {
  it('Netzentgelt-Zeile und Abgaben am Stichtag, Börsenpreise für den Lastgang-Zeitraum', async () => {
    const dbRow = (validFrom: string, validUntil: string | null, netzverlust: string) => ({
      netzverlust_ct_per_kwh: netzverlust,
      grundpreis_amount: '40.00',
      grundpreis_unit: 'eur_per_kw_year',
      price_basis: 'net',
      valid_from: validFrom,
      valid_until: validUntil,
      grid_tariff_rate_windows: [],
    })
    const { supabase, calls } = stubClient([
      // Zwei Zeilen, die sich am Stichtag überlappen (Eingriff von Hand): die spätere gilt.
      { data: [dbRow('2025-01-01', null, '0.91'), dbRow('2026-01-01', null, '0.95')], error: null },
      { data: hourlyRows('2025-06-01T00:00:00.000Z', 24), error: null },
    ])

    const pricing = await readTariffPricingForAnalysis(
      supabase,
      {
        operatorId: 'wiener_netze',
        netzebene: 7,
        meteringVariant: 'mit_leistungsmessung',
        window: { startIso: '2025-06-01T00:00:00.000Z', endIso: '2025-06-01T23:45:00.000Z' },
        intervalMinutes: 15,
        ratesAsOf: '2026-03-01',
      },
      { category: 'gewerbe', postalCode: '1100' },
      {},
    )

    expect(calls).toContainEqual({ method: 'lte', args: ['valid_from', '2026-03-01'] })
    expect(calls).toContainEqual({
      method: 'or',
      args: ['valid_until.is.null,valid_until.gte.2026-03-01'],
    })
    expect(calls).toContainEqual({ method: 'gt', args: ['ts_end', '2025-06-01T00:00:00.000Z'] })
    expect(pricing.gridTariffRows?.map((row) => row.validFrom)).toEqual(['2026-01-01'])
    expect(pricing.levies).toEqual(
      buildLevySchedule('wiener_netze', 7, '2026-03-01', '2026-03-01', 'mit_leistungsmessung', {
        category: 'gewerbe',
        postalCode: '1100',
      }),
    )
  })
})

describe('readTariffPricingForAnalysis — Abgabenplan nach Land', () => {
  const window = { startIso: '2026-01-01T00:00:00.000Z', endIso: '2026-01-01T01:45:00.000Z' }
  const withoutGrid = { operatorId: null, netzebene: null, meteringVariant: null, window, intervalMinutes: 15 }
  const read = (request: typeof withoutGrid | Record<string, unknown>, country: 'AT' | 'DE') =>
    readTariffPricingForAnalysis(
      stubClient([{ data: [], error: null }]).supabase,
      request as typeof withoutGrid,
      { category: 'gewerbe', postalCode: '1100', country },
      {},
    )

  it('DE ohne Netzbetreiber und Netzebene: der Plan entsteht mit den DE-Posten', async () => {
    const { levies } = await read(withoutGrid, 'DE')
    expect(levies?.periods.length).toBeGreaterThan(0)
    expect(levies?.periods.every((period) => (period.perKwhComponents?.length ?? 0) > 0)).toBe(true)
  })

  it('AT ohne Netzbetreiber oder Netzebene: kein Plan; mit beiden derselbe Plan wie direkt gebaut', async () => {
    expect((await read(withoutGrid, 'AT')).levies).toBeNull()
    expect((await read({ ...withoutGrid, operatorId: 'wiener_netze' }, 'AT')).levies).toBeNull()
    expect((await read({ ...withoutGrid, netzebene: 7 }, 'AT')).levies).toBeNull()

    const full = { ...withoutGrid, operatorId: 'wiener_netze', netzebene: 7, meteringVariant: 'mit_leistungsmessung' }
    expect((await read(full, 'AT')).levies).toEqual(
      buildLevySchedule('wiener_netze', 7, '2026-01-01', '2026-01-01', 'mit_leistungsmessung', {
        category: 'gewerbe',
        postalCode: '1100',
        country: 'AT',
      }),
    )
  })
})

describe('readSpotPricesForAnalysis — Anbieter nach Projektland', () => {
  const window = { startIso: '2026-01-01T00:00:00.000Z', endIso: '2026-01-01T01:45:00.000Z' }
  const providerFilter = (calls: Call[]) =>
    calls.find((call) => call.method === 'eq' && call.args[0] === 'provider')?.args[1]

  it('fragt über readTariffPricingForAnalysis für ein AT-Projekt awattar_at, für DE awattar_de', async () => {
    const at = stubClient([{ data: [], error: null }])
    await readTariffPricingForAnalysis(
      at.supabase,
      { operatorId: null, netzebene: null, meteringVariant: null, window, intervalMinutes: 15 },
      { category: 'gewerbe', postalCode: null, country: 'AT' },
      {},
    )
    expect(providerFilter(at.calls)).toBe('awattar_at')

    const de = stubClient([{ data: [], error: null }])
    await readTariffPricingForAnalysis(
      de.supabase,
      { operatorId: null, netzebene: null, meteringVariant: null, window, intervalMinutes: 15 },
      { category: 'gewerbe', postalCode: null, country: 'DE' },
      {},
    )
    expect(providerFilter(de.calls)).toBe('awattar_de')
  })
})

describe('readTariffPricingForAnalysis — Konditionen des dynamischen Tarifs', () => {
  const window = { startIso: '2026-01-01T00:00:00.000Z', endIso: '2026-01-01T01:45:00.000Z' }
  const request = { operatorId: null, netzebene: null, meteringVariant: null, window, intervalMinutes: 15 }
  const read = async (country: 'AT' | 'DE', draft: Record<string, unknown>) =>
    readTariffPricingForAnalysis(
      stubClient([{ data: [], error: null }]).supabase,
      request,
      { category: 'gewerbe', postalCode: null, country },
      draft,
    )
  const values = { dynamicSupplierName: 'Testtarif', dynamicMarkupCtPerKwh: 1.5, dynamicBaseFeeEurPerMonth: 10 }

  it.each(['AT', 'DE'] as const)('%s: ohne Werte null, mit Werten das Objekt — kein Länderunterschied', async (country) => {
    expect((await read(country, {})).dynamicTariff).toBeNull()
    expect((await read(country, values)).dynamicTariff).toEqual({
      supplier: 'Testtarif',
      markupCtPerKwh: 1.5,
      baseFeeEurPerMonth: 10,
    })
  })

  it('DE: ungültige Werte ergeben null, leerer Name den Vorgabenamen', async () => {
    expect((await read('DE', {})).dynamicTariff).toBeNull()
    expect((await read('DE', values)).dynamicTariff).toEqual({
      supplier: 'Testtarif',
      markupCtPerKwh: 1.5,
      baseFeeEurPerMonth: 10,
    })
    expect((await read('DE', { ...values, dynamicMarkupCtPerKwh: -1 })).dynamicTariff).toBeNull()
    expect((await read('DE', { ...values, dynamicBaseFeeEurPerMonth: 'zehn' })).dynamicTariff).toBeNull()
    expect((await read('DE', { ...values, dynamicSupplierName: undefined })).dynamicTariff?.supplier).toBe('Börsentarif')
  })
})
