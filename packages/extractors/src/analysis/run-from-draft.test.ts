import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ASSUMED_EXISTING_ROUND_TRIP_EFFICIENCY, LEVIES_NONE, sumCovered } from 'shared'
import {
  DEMO_BATTERY_CATALOG,
  WIENER_NETZE_FIRST_VALUE_KWH,
  wienerNetzeLastgangCsv,
} from 'shared/fixtures'

import { buildGeneratedPvSeriesFile } from '../pv-reference/generated-series'

// `server-only` wirft beim Import ausserhalb einer React-Server-Umgebung.
vi.mock('server-only', () => ({}))

const {
  MeteringPointAnalysisError,
  runAnalysisFromMeteringPointDraft,
} = await import('./run-from-draft')
type Ports = Parameters<typeof runAnalysisFromMeteringPointDraft>[1]

const DRAFT: Record<string, unknown> = {
  netzebene: 'NE 7',
  meteringVariant: 'mit_leistungsmessung',
  leistungspreisEurPerKwYear: 82.92,
  minBillableKw: 0,
  energyPriceCtPerKwh: 24.5,
  einspeiseverguetungCtPerKwh: 7.2,
  netzbetreiber: 'wiener_netze',
}

/** Dieselben 96 Viertelstunden als PV-Erzeugungsreihe — eine Wertspalte, Mittagsglocke. */
function pvProfileCsv(): string {
  const rows: string[] = ['Zeitstempel;Erzeugung (kW)']
  for (let i = 0; i < 96; i += 1) {
    const at = new Date(Date.UTC(2025, 2, 17, 0, 0) + i * 15 * 60_000)
    const hour = at.getUTCHours()
    const kw = hour >= 9 && hour < 16 ? 12 : hour >= 7 && hour < 19 ? 3 : 0
    rows.push(`${at.toISOString().slice(0, 16)};${String(kw).replace('.', ',')}`)
  }
  return rows.join('\n')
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

/** Derselbe Tag, aber mit gemessener Einspeisung über Mittag — ein signierter Lastgang. */
function signedLoadProfileCsv(): string {
  const rows: string[] = ['Zeitstempel;Bezug (kW)']
  for (let i = 0; i < 96; i += 1) {
    const at = new Date(Date.UTC(2025, 2, 17, 0, 0) + i * 15 * 60_000)
    const hour = at.getUTCHours()
    const kw = hour >= 11 && hour < 13 ? -8 : hour >= 5 && hour < 8 ? 48 : 22
    rows.push(`${at.toISOString().slice(0, 16)};${String(kw).replace('.', ',')}`)
  }
  return rows.join('\n')
}

function file(content: string, filename: string) {
  return { bytes: new TextEncoder().encode(content).buffer as ArrayBuffer, filename }
}

function ports(overrides: Partial<Ports> = {}): Ports {
  return {
    batteryCatalog: DEMO_BATTERY_CATALOG,
    readMeteringPoint: async () => ({ draft: DRAFT, sourceDocumentId: 'doc-1' }),
    readDocument: async (id) =>
      id === 'pv-1'
        ? file(pvProfileCsv(), 'pv-2025.csv')
        : file(loadProfileCsv(), 'lastgang-2025.csv'),
    ...overrides,
  }
}

/**
 * Die abgelegte Schätzreihe zu GENAU diesen Zeitstempeln — gebaut mit derselben Funktion, die sie
 * ablegt. Eine von Hand geschriebene Datei prüfte den Leser gegen eine zweite Wahrheit.
 */
function generatedSeriesJson(timestamps: readonly string[]): string {
  return buildGeneratedPvSeriesFile({
    // Mittagsglocke über das ganze Referenzjahr — 9 bis 16 Uhr 12 kW, sonst nichts.
    hourlySeries: [Array.from({ length: 8760 }, (_, i) => (i % 24 >= 9 && i % 24 < 16 ? 12 : 0))],
    timestamps,
    weatherYears: { from: 2014, to: 2023 },
    smoothingOptimismPercent: 4.9,
  }).text
}

/**
 * Ein Entwurf mit abgelegter Schätzreihe.
 *
 * ⚠ OHNE `hasPv`. Bis zum 19.09.2026 stand hier `hasPv: true` — und genau diese Kombination
 * (`import_only` + vorhandene Anlage) ist der nachgebesserte Defekt: der Netzbetreiber-Lastgang
 * enthält die Eigenversorgung bereits, ein Abzug zählte sie ein zweites Mal. Der Gegenbeweis mit
 * `hasPv: true` steht als eigener Fall darunter.
 */
const GENERATED_DRAFT: Record<string, unknown> = {
  ...DRAFT,
  pvProfileSource: 'generated',
  pvGeneratedDocumentId: 'pv-gen-1',
  // Die Kennzahlen daneben sperren nicht mehr, sobald die Reihe selbst benannt ist.
  pvEstimatedAnnualKwh: 12_000,
  pvEstimatedWeatherYearFrom: 2014,
  pvEstimatedWeatherYearTo: 2023,
}

/** Ports, deren `pv-gen-1` die übergebene Reihe liefert. */
function generatedPorts(seriesJson: string, draft: Record<string, unknown> = GENERATED_DRAFT): Ports {
  return ports({
    readMeteringPoint: async () => ({ draft, sourceDocumentId: 'doc-1' }),
    readDocument: async (id) =>
      id === 'pv-gen-1'
        ? file(seriesJson, 'pv-erzeugung-geschaetzt.json')
        : file(loadProfileCsv(), 'lastgang-2025.csv'),
  })
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('runAnalysisFromMeteringPointDraft', () => {
  it('rechnet die volle Kette vom Entwurf bis zum AnalysisResult', async () => {
    const { result, loadProfile } = await runAnalysisFromMeteringPointDraft('mp-1', ports())

    // Der Lastgang reist neben dem Ergebnis heraus — dieselbe Reihe, die gerechnet wurde.
    expect(loadProfile.readings).toHaveLength(96)
    expect(loadProfile.intervalMinutes).toBe(15)

    expect(result.current.billedKw).toBeCloseTo(48, 6)
    expect(result.assumptions.billingModel).toBe('monthly_max_sum')
    expect(result.assumptions.energyPriceCtPerKwh).toBe(24.5)
    expect(result.perBattery.length).toBeGreaterThan(0)
    expect(result.recommendation).toBeDefined()
    // Der Lastgang wurde tatsächlich gelesen, nicht nur der Entwurf ausgewertet.
    expect(result.dataQuality.coveredDays).toBeGreaterThan(0)
    expect(result.existingBatteryAnalysis).toBeUndefined()
  })

  it('rechnet die hochgeladene PV-Reihe und die Bestandsbatterie mit', async () => {
    const { result } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({
        readMeteringPoint: async () => ({
          draft: {
            ...DRAFT,
            hasPv: true,
            pvProfileSource: 'upload',
            pvSourceDocumentId: 'pv-1',
            hasBattery: true,
            existingBatteryCapacityKwh: 19.2,
            existingBatteryMaxPowerKw: 10.6,
          },
          sourceDocumentId: 'doc-1',
        }),
      }),
    )

    // Der Bestandsblock entsteht nur, wenn `existingBattery` tatsächlich im Payload lag.
    const existing = result.existingBatteryAnalysis
    expect(existing).toBeDefined()
    expect(existing?.entry.battery.usableCapacityKwh).toBe(19.2)
    expect(existing?.entry.battery.roundTripEfficiency).toBe(ASSUMED_EXISTING_ROUND_TRIP_EFFICIENCY)
    /*
     * Die Brutto-PV ändert per Entwurf KEINE Ersparnis-Zahl (sie steckt bereits im Lastgang) — sie
     * erscheint im Trace. Ohne PV-Datei stünde dort die am Zähler sichtbare Einspeisung, und die ist
     * bei diesem rein positiven Lastgang durchgehend 0; ein Wert > 0 kann also nur aus der Datei kommen.
     */
    const trace = result.perBattery[0]?.dispatchTrace
    expect(trace).toBeDefined()
    const pvInTrace = (trace?.representativeDays ?? []).flatMap((day) =>
      day.intervals.map((interval) => interval.pvGenerationKw),
    )
    expect(Math.max(...pvInTrace)).toBeGreaterThan(0)
    expect(result.perBattery.length).toBeGreaterThan(0)
  })

  it('warnt sichtbar, wenn eine Batterie bejaht ist, aber ihre Kerndaten fehlen', async () => {
    const { result } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({
        readMeteringPoint: async () => ({
          draft: { ...DRAFT, hasBattery: true },
          sourceDocumentId: 'doc-1',
        }),
      }),
    )

    // Gerechnet wird weiter — nur eben ohne den Speicher, und das steht jetzt im Ergebnis.
    expect(result.existingBatteryAnalysis).toBeUndefined()
    expect(result.perBattery.length).toBeGreaterThan(0)
    expect(
      result.dataQuality.warnings.some((warning) => warning.includes('existingBatteryCapacityKwh')),
    ).toBe(true)
  })

  it('rechnet die abgelegte GESCHÄTZTE Reihe mit — und die Spitzenkappung fällt dabei weg', async () => {
    // Erst der Lauf ohne Schätzreihe: er liefert die Zeitstempel für die Datei UND den Gegenbeweis.
    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    expect(ohne.estimatedPvMetadata).toBeUndefined()
    expect(ohne.result.perBattery.some((e) => e.leistungspreisSavingPerYear > 0)).toBe(true)

    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))
    const { result, loadProfile, estimatedPvMetadata } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      generatedPorts(seriesJson),
    )

    // Gerechnet wurde der GEKOPPELTE Lastgang — daran hängt der Blocker `estimated_pv`.
    expect(loadProfile.pvSource).toBe('estimated')
    expect(result.perBattery.every((e) => e.leistungspreisSavingPerYear === 0)).toBe(true)
    expect(estimatedPvMetadata).toEqual({
      smoothingOptimismPercent: 4.9,
      weatherYears: { from: 2014, to: 2023 },
    })
  })

  it('⚠ zieht die Schätzreihe NICHT ab, wenn der Kunde bereits eine PV-Anlage hat', async () => {
    /*
     * Der reale Urbanz-Fall. Der Wizard bietet den Generator ausschliesslich bei `hasPv === true`
     * an — also genau dem Kunden, dessen Erzeugung im gemessenen Bezug schon steckt. Bis zur
     * Nachbesserung ersetzte der Abzug den echten Lastgang für JEDE nachgelagerte Rechnung.
     */
    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))

    const { result, loadProfile, estimatedPvMetadata } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      generatedPorts(seriesJson, { ...GENERATED_DRAFT, hasPv: true }),
    )

    // Gerechnet ist der ECHTE Lastgang — Wert für Wert der aus Schritt 1, nicht nur in der Summe.
    expect(loadProfile.pvSource).toBeUndefined()
    expect(loadProfile.readings).toEqual(ohne.loadProfile.readings)
    expect(estimatedPvMetadata).toBeUndefined()
    // Und damit steht auch die Spitzenkappung wieder da, die `estimated_pv` still abgeschaltet hat.
    expect(result.perBattery.some((e) => e.leistungspreisSavingPerYear > 0)).toBe(true)

    // Die abgelegte Reihe verpufft nicht still.
    expect(
      result.dataQuality.warnings.some((w) => w.includes('pv_already_in_grid_profile')),
    ).toBe(true)
  })

  it('setzt gridProfileContainsPv nur bei Bestands-PV ohne Einspeisung und ohne Schätzreihe', async () => {
    const existing = { ...DRAFT, hasPv: true, pvStage: 'existing' }
    const withDraft = (draft: Record<string, unknown>, csv = loadProfileCsv()) =>
      ports({
        readMeteringPoint: async () => ({ draft, sourceDocumentId: 'doc-1' }),
        readDocument: async () => file(csv, 'lastgang-2025.csv'),
      })

    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    expect(ohne.gridProfileContainsPv).toBe(false)
    expect((await runAnalysisFromMeteringPointDraft('mp-1', withDraft(existing))).gridProfileContainsPv).toBe(true)
    expect(
      (await runAnalysisFromMeteringPointDraft('mp-1', withDraft(existing, signedLoadProfileCsv())))
        .gridProfileContainsPv,
    ).toBe(false)

    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))
    const mitReihe = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      generatedPorts(seriesJson, { ...GENERATED_DRAFT, hasPv: true, pvStage: 'existing' }),
    )
    expect(mitReihe.gridProfileContainsPv).toBe(false)

    const mitUpload = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({
        readMeteringPoint: async () => ({
          draft: { ...existing, pvProfileSource: 'upload', pvSourceDocumentId: 'pv-1' },
          sourceDocumentId: 'doc-1',
        }),
      }),
    )
    expect(mitUpload.gridProfileContainsPv).toBe(false)
  })

  it('⚠ zieht sie bei einer GEPLANTEN Anlage ab — dieselbe Antwort, gegensätzliche Rechnung', async () => {
    /*
     * ══════════════════════════════════════════════════════════════════════════════════════════
     * DER FALL, DEN DIE STATION BIS ZUM 22.09.2026 NICHT ERFASSEN KONNTE
     * ══════════════════════════════════════════════════════════════════════════════════════════
     * Sie fragte nach einer „bereits errichteten ODER FEST BESTELLTEN" Anlage. Eine bestellte
     * steckt aber NICHT im Lastgang: ohne Abzug entsteht ihre Wirkung in keiner einzigen Zahl,
     * und der Report nannte sie trotzdem „bestehend". Der Test misst beide Richtungen desselben
     * `hasPv: true` gegeneinander.
     */
    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))

    const bestehend = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      generatedPorts(seriesJson, { ...GENERATED_DRAFT, hasPv: true, pvStage: 'existing' }),
    )
    const geplant = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      generatedPorts(seriesJson, { ...GENERATED_DRAFT, hasPv: true, pvStage: 'planned' }),
    )

    // Bestehend: unverändert der echte Lastgang (das Verhalten aus dem Test darüber).
    expect(bestehend.loadProfile.pvSource).toBeUndefined()
    expect(bestehend.loadProfile.readings).toEqual(ohne.loadProfile.readings)

    // Geplant: die Schätzung IST abgezogen — Wert für Wert, nicht nur in der Summe.
    expect(geplant.loadProfile.pvSource).toBe('estimated')
    expect(geplant.loadProfile.readings).not.toEqual(ohne.loadProfile.readings)
    expect(geplant.estimatedPvMetadata).toBeDefined()
    // Und keine Warnung: hier verpufft nichts, die Reihe wird gerechnet.
    expect(
      geplant.result.dataQuality.warnings.some((w) => w.includes('pv_already_in_grid_profile')),
    ).toBe(false)

    /*
     * ⚠ DIE SPITZE ÄNDERT SICH HIER BEWUSST NICHT — und das ist kein schwacher Test, sondern die
     * Physik dieses Fixtures: seine Spitze liegt von 5 bis 8 Uhr, die geschätzte Erzeugung
     * beginnt um 9. Eine PV-Anlage senkt eine Spitze vor Sonnenaufgang nicht. Wer hier eine
     * Änderung erzwänge, hätte einen Test, der eine Wirkung behauptet, die es nicht gibt.
     * Gemessen wird die Wirkung deshalb am ENERGIEBEZUG — und am Leistungswert dort, wo die
     * Spitze tatsächlich in der Sonne liegt (eigener Test darunter).
     */
    expect(geplant.result.current.billedKw).toBe(bestehend.result.current.billedKw)
    const bezug = (p: typeof ohne.loadProfile) =>
      p.readings.reduce((sum, r) => sum + Math.max(0, r.gridPowerKw), 0)
    expect(bezug(geplant.loadProfile)).toBeLessThan(bezug(bestehend.loadProfile))
  })

  it('⚠ eine GEPLANTE Anlage senkt den abgerechneten Leistungswert, wenn die Spitze in der Sonne liegt', async () => {
    /*
     * Der Hotel-Fall in klein: ein tagslastiger Betrieb, dessen Spitze mittags auftritt. Genau
     * dort greift die geplante Anlage — und genau diese Grösse trägt den Leistungspreis. Der Test
     * daneben misst dasselbe an einem Profil mit Spitze vor Sonnenaufgang; zusammen sagen die
     * beiden, dass der Abzug WIRKT und WO er wirkt.
     */
    const middayCsv = (() => {
      const rows: string[] = ['Zeitstempel;Bezug (kW)']
      for (let i = 0; i < 96; i += 1) {
        const at = new Date(Date.UTC(2025, 2, 17, 0, 0) + i * 15 * 60_000)
        const hour = at.getUTCHours()
        // Mittagsspitze 11–14 Uhr, also mitten im Erzeugungsfenster der Schätzreihe (9–16).
        rows.push(`${at.toISOString().slice(0, 16)};${hour >= 11 && hour < 14 ? 48 : 9}`)
      }
      return rows.join('\n')
    })()

    const middayPorts = (draft: Record<string, unknown>): Ports => ({
      batteryCatalog: DEMO_BATTERY_CATALOG,
      readMeteringPoint: async () => ({ draft, sourceDocumentId: 'doc-1' }),
      readDocument: async (id) =>
        id === 'pv-gen-1'
          ? file(seriesForMidday!, 'pv-geschaetzt.json')
          : file(middayCsv, 'lastgang-2025.csv'),
    })

    // Erst der ungekoppelte Lauf — seine Zeitstempel sind der Schlüssel der Schätzreihe.
    const roh = await runAnalysisFromMeteringPointDraft('mp-1', {
      batteryCatalog: DEMO_BATTERY_CATALOG,
      readMeteringPoint: async () => ({ draft: DRAFT, sourceDocumentId: 'doc-1' }),
      readDocument: async () => file(middayCsv, 'lastgang-2025.csv'),
    })
    const seriesForMidday: string | undefined = generatedSeriesJson(
      roh.loadProfile.readings.map((r) => r.ts),
    )

    const bestehend = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      middayPorts({ ...GENERATED_DRAFT, hasPv: true, pvStage: 'existing' }),
    )
    const geplant = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      middayPorts({ ...GENERATED_DRAFT, hasPv: true, pvStage: 'planned' }),
    )

    // 48 kW Spitze minus 12 kW geschätzte Erzeugung — der Leistungswert fällt messbar.
    expect(bestehend.result.current.billedKw).toBe(48)
    expect(geplant.result.current.billedKw).toBe(36)
  })

  it('`estimatedPvPeakMode` wirkt nur bei abgezogener Schätzreihe: Spitzen dann aus dem gemessenen Lastgang', async () => {
    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))
    const json = async (draft: Record<string, unknown>) =>
      JSON.stringify(await runAnalysisFromMeteringPointDraft('mp-1', generatedPorts(seriesJson, draft)))
    const planned = { ...GENERATED_DRAFT, hasPv: true, pvStage: 'planned' }
    const MODE = { estimatedPvPeakMode: 'measured_peaks' }

    // Geplante PV: ohne Schlüssel = `blocked`, mit `measured_peaks` wird gekappt und gekennzeichnet.
    const blocked = await json(planned)
    expect(await json({ ...planned, estimatedPvPeakMode: 'blocked' })).toBe(blocked)
    expect(blocked).not.toContain('estimatedPvPeakMode')
    const active = JSON.parse(await json({ ...planned, ...MODE })) as typeof ohne
    expect(active.result.assumptions.estimatedPvPeakMode).toBe('measured_peaks')
    expect(active.result.current).toEqual(ohne.result.current)
    // Der Report bekommt die gemessene Reihe daneben — nur in diesem Modus.
    expect(active.measuredLoadProfile).toEqual(ohne.loadProfile)
    expect(blocked).not.toContain('measuredLoadProfile')
    expect(active.result.perBattery.some((e) => e.leistungspreisSavingPerYear > 0)).toBe(true)

    // Ohne PV und mit bestehender PV wird nichts abgezogen — der Schlüssel bewegt kein Byte.
    for (const draft of [DRAFT, { ...GENERATED_DRAFT, hasPv: true, pvStage: 'existing' }]) {
      expect(await json({ ...draft, ...MODE })).toBe(await json(draft))
    }
  })

  it('bricht ab, wenn die abgelegte Reihe zu einem anderen Lastgang gehört', async () => {
    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    // Ein um einen Tag verschobener Zeitstempel: positionsweise addiert fiele das nirgends auf.
    const verschoben = ohne.loadProfile.readings.map((r, i) =>
      i === 5 ? new Date(Date.parse(r.ts) + 86_400_000).toISOString() : r.ts,
    )

    await expect(
      runAnalysisFromMeteringPointDraft('mp-1', generatedPorts(generatedSeriesJson(verschoben))),
    ).rejects.toMatchObject({ name: 'GeneratedPvSeriesError', reason: 'timestamp_mismatch' })
  })

  it('bricht bei einer GESCHÄTZTEN PV-Reihe OHNE abgelegte Datei ab — und rechnet dann gar nicht', async () => {
    const readDocument = vi.fn()
    const call = runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({
        readMeteringPoint: async () => ({
          draft: {
            ...DRAFT,
            hasPv: true,
            pvProfileSource: 'generated',
            pvEstimatedAnnualKwh: 12_000,
          },
          sourceDocumentId: 'doc-1',
        }),
        readDocument,
      }),
    )

    await expect(call).rejects.toThrow(MeteringPointAnalysisError)
    await expect(call).rejects.toThrow(/pvProfileSource, pvEstimatedAnnualKwh/)
    expect(readDocument).not.toHaveBeenCalled()
  })

  it('bricht ab, wenn es keine hochgeladene Lastgang-Datei gibt', async () => {
    await expect(
      runAnalysisFromMeteringPointDraft(
        'mp-1',
        ports({ readMeteringPoint: async () => ({ draft: DRAFT, sourceDocumentId: null }) }),
      ),
    ).rejects.toMatchObject({ reason: 'no_uploaded_load_profile' })
  })

  it('rechnet einen Wiener-Netze-Export mit Einheit in eigener Spalte statt load_profile_needs_mapping', async () => {
    const { loadProfile } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({ readDocument: async () => file(wienerNetzeLastgangCsv(), 'wiener-netze.csv') }),
    )
    expect(loadProfile.readings[0]!.gridPowerKw).toBeCloseTo(WIENER_NETZE_FIRST_VALUE_KWH * 4, 9)
  })
})

/*
 * Der Drei-Wege-Vergleich: der dritte, OPTIONALE Port. Geprüft wird, was nur hier falsch werden
 * kann — dass die Abfrage aus DEMSELBEN Profil gebildet wird, das gerechnet wird, dass die
 * Messvariante bei NE 3–6 auf `null` gezwungen wird (sonst findet `.is(metering_variant, null)` nie
 * eine Zeile), und dass ein Aufrufer ohne diesen Port unverändert weiterläuft.
 */
describe('runAnalysisFromMeteringPointDraft — tariffPricing', () => {
  /** Eine Netzentgelt-Zeile, die den ganzen Demo-Tag abdeckt. Netto, ein ganztägiges Fenster. */
  const GRID_ROWS = [
    {
      validFrom: '2025-01-01',
      validUntil: null,
      netzverlustCtPerKwh: 0.91,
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
  ]

  /** Lückenlose Stundenpreise über das Fenster plus die Dauer der letzten Viertelstunde. */
  function spotSeries(window: { startIso: string; endIso: string }, intervalMinutes: number) {
    const startMs = Date.parse(window.startIso)
    const endMs = Date.parse(window.endIso) + intervalMinutes * 60_000
    const prices = []
    for (let ms = startMs; ms < endMs; ms += 3_600_000) {
      prices.push({
        tsStart: new Date(ms).toISOString(),
        tsEnd: new Date(ms + 3_600_000).toISOString(),
        ctPerKwh: 8.5,
        priceBasis: 'net',
      })
    }
    return { prices, complete: true, missingRanges: [] }
  }

  it('Bestands-PV, nur Bezug: die Einspeisevergütung bewegt keine Zahl des Ergebnisses', async () => {
    const run = (feedIn: number) =>
      runAnalysisFromMeteringPointDraft(
        'mp-1',
        ports({
          readMeteringPoint: async () => ({
            draft: { ...DRAFT, hasPv: true, pvStage: 'existing', einspeiseverguetungCtPerKwh: feedIn },
            sourceDocumentId: 'doc-1',
          }),
          fetchTariffPricing: async (request) => ({
            gridTariffRows: GRID_ROWS,
            spotPrices: spotSeries(request.window, request.intervalMinutes),
            levies: LEVIES_NONE,
          }),
        }),
      )
    const [a, b] = await Promise.all([run(11.0352), run(5.0)])
    expect(a.gridProfileContainsPv).toBe(true)
    expect(a.result.tariffOptimization?.computable).toBe(true)
    // Einzig die Annahme selbst unterscheidet sich; K0–K2 und jede Speicher-Ersparnis sind bitgleich.
    const strip = (r: typeof a.result) => ({
      ...r,
      assumptions: { ...r.assumptions, einspeiseverguetungCtPerKwh: null },
    })
    expect(strip(a.result)).toEqual(strip(b.result))
  })

  it('rechnet einen brutto eingetragenen Vergleichstarif mit dem Satz des Projektlands', async () => {
    const baseFeeFor = async (country: 'AT' | 'DE') => {
      const { result } = await runAnalysisFromMeteringPointDraft(
        'mp-1',
        ports({
          readMeteringPoint: async () => ({
            draft: {
              ...DRAFT,
              tariffComparisonProviderName: 'Anbieter',
              tariffComparisonEnergyPriceCtPerKwh: 16.4,
              tariffComparisonBaseFeeEurPerMonth: 2.5,
              tariffComparisonPriceBasis: 'gross',
            },
            sourceDocumentId: 'doc-1',
          }),
          fetchTariffPricing: async (request: {
            window: { startIso: string; endIso: string }
            intervalMinutes: number
          }) => ({
            gridTariffRows: GRID_ROWS,
            spotPrices: spotSeries(request.window, request.intervalMinutes),
            levies: LEVIES_NONE,
          }),
        }),
        { country },
      )
      if (result.tariffOptimization?.computable !== true) throw new Error('nicht berechenbar')
      return result.tariffOptimization.monthlyComparison!.fixedCosts.comparisonSupplierBaseFeeEur!
    }

    expect((await baseFeeFor('AT')) / (await baseFeeFor('DE'))).toBeCloseTo(1.19 / 1.2, 9)
  })

  it('Wechselprüfung des Jahreslaufs: bleibt nur mit Jahresbasis, mit PV fehlt der Schlüssel', async () => {
    const hundredDays = (): string => {
      const rows: string[] = ['Zeitstempel;Bezug (kW)']
      for (let i = 0; i < 100 * 96; i += 1) {
        const at = new Date(Date.UTC(2026, 2, 2, 0, 0) + i * 15 * 60_000)
        rows.push(`${at.toISOString().slice(0, 16)};${at.getUTCHours() >= 5 ? 22 : 9}`)
      }
      return rows.join('\n')
    }
    const scenarioFor = async (extra: Record<string, unknown>) => {
      const { result } = await runAnalysisFromMeteringPointDraft(
        'mp-1',
        ports({
          readDocument: async () => file(hundredDays(), 'lastgang-2026.csv'),
          readMeteringPoint: async () => ({
            draft: {
              ...DRAFT,
              tariffComparisonProviderName: 'Anbieter',
              tariffComparisonEnergyPriceCtPerKwh: 16.4,
              tariffComparisonBaseFeeEurPerMonth: 2.5,
              tariffComparisonPriceBasis: 'net',
              ...extra,
            },
            sourceDocumentId: 'doc-1',
          }),
          fetchTariffPricing: async (request: {
            window: { startIso: string; endIso: string }
            intervalMinutes: number
          }) => ({
            gridTariffRows: GRID_ROWS,
            spotPrices: spotSeries(request.window, request.intervalMinutes),
            levies: LEVIES_NONE,
          }),
        }),
      )
      return result.annualScenario!
    }

    expect((await scenarioFor({})).switchPlan).toMatchObject({ status: 'ok' })
    expect(await scenarioFor({ hasPv: true, pvStage: 'existing' })).not.toHaveProperty('switchPlan')
  }, 90_000) // Drei volle Jahresläufe; in CI neben den Golden-Dateien deutlich über 30 s.

  it('füllt payload.tariffPricing und macht die Tarifoptimierung berechenbar', async () => {
    const fetchTariffPricing = vi.fn(async (request: { window: { startIso: string; endIso: string }; intervalMinutes: number }) => ({
      gridTariffRows: GRID_ROWS,
      spotPrices: spotSeries(request.window, request.intervalMinutes),
      levies: LEVIES_NONE,
    }))

    const { result, loadProfile } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({ fetchTariffPricing }),
    )

    expect(fetchTariffPricing).toHaveBeenCalledTimes(1)
    const request = fetchTariffPricing.mock.calls[0]![0] as {
      operatorId: string | null
      netzebene: number | null
      meteringVariant: string | null
      window: { startIso: string; endIso: string }
      intervalMinutes: number
    }
    expect(request.operatorId).toBe('wiener_netze')
    expect(request.netzebene).toBe(7)
    expect(request.meteringVariant).toBe('mit_leistungsmessung')
    expect(request.intervalMinutes).toBe(15)
    // Das Fenster stammt aus DEMSELBEN Profil, das gerechnet wurde — nicht aus einer zweiten Ableitung.
    expect(request.window.startIso).toBe(loadProfile.readings[0]!.ts)
    expect(request.window.endIso).toBe(loadProfile.readings.at(-1)!.ts)

    /*
     * Seit D7 trägt der Status zusätzlich den Monatsvergleich: der Entwurf kennt keine
     * Bestandsanlage, die dritte Reihe kommt deshalb aus dem Dispatch der empfohlenen
     * Katalog-Batterie. Geprüft wird beides — dass der Hebel berechenbar ist UND dass die Reihe
     * wirklich aus einem Dispatch stammt und nicht bloss die ungesteuerte Reihe wiederholt.
     */
    const status = result.tariffOptimization
    expect(status?.computable).toBe(true)
    const monthly = status?.computable === true ? status.monthlyComparison : undefined
    expect(monthly).toBeDefined()
    const month = monthly!.currentTariffEur!.findIndex((v) => v != null)
    expect(month).toBeGreaterThanOrEqual(0)
    expect(monthly!.spotWithBatteryEur![month]).not.toBeCloseTo(
      monthly!.spotWithoutControlEur[month]!,
      6,
    )
  })

  it('Tarifstand bei NE 7 ohne Leistungsmessung: Jahrespauschale der Zeile ergibt Leistungspreis 0', async () => {
    const draft = { ...DRAFT, meteringVariant: 'ohne_leistungsmessung', ratesAsOfDate: '2027-01-01' }
    delete (draft as Record<string, unknown>).leistungspreisEurPerKwYear
    const fetchTariffPricing = vi.fn(
      async (request: { window: { startIso: string; endIso: string }; intervalMinutes: number }) => ({
        gridTariffRows: [
          { ...GRID_ROWS[0]!, validUntil: '2026-12-31' },
          {
            ...GRID_ROWS[0]!,
            validFrom: '2027-01-01',
            grundpreisAmount: 54,
            grundpreisUnit: 'eur_per_year',
          },
        ],
        spotPrices: spotSeries(request.window, request.intervalMinutes),
        levies: LEVIES_NONE,
      }),
    )
    const { result } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({
        readMeteringPoint: async () => ({ draft, sourceDocumentId: 'doc-1' }),
        fetchTariffPricing,
      }),
    )
    expect(fetchTariffPricing.mock.calls[0]![0]).toMatchObject({ ratesAsOf: '2027-01-01' })
    expect(result.ratesAsOf).toEqual({
      date: '2027-01-01',
      demandPriceEurPerKwYear: 0,
      draftDemandPriceEurPerKwYear: null,
    })
    expect(result.current.leistungspreisCostPerYear).toBe(0)
  })

  it('zwingt die Messvariante bei NE 3–6 auf null, unabhängig vom Entwurfswert', async () => {
    const fetchTariffPricing = vi.fn(
      async (request: { netzebene: number | null; meteringVariant: string | null }) => {
        void request
        return { gridTariffRows: null, spotPrices: null, levies: null }
      },
    )

    await runAnalysisFromMeteringPointDraft(
      'mp-1',
      ports({
        readMeteringPoint: async () => ({
          // NE 5 bietet keine Variante an — der stehengebliebene Wert darf nicht mitfahren.
          draft: { ...DRAFT, netzebene: 'NE 5', meteringVariant: 'mit_leistungsmessung' },
          sourceDocumentId: 'doc-1',
        }),
        fetchTariffPricing,
      }),
    )

    expect(fetchTariffPricing.mock.calls[0]![0]).toMatchObject({
      netzebene: 5,
      meteringVariant: null,
    })
  })

  /**
   * Kapitel „Ihre PV-Anlage" — es entsteht GENAU in der Lage, in der der Lastgang die Frage „was
   * wäre ohne die Anlage gewesen?" nicht selbst beantworten kann.
   *
   * ⚠ `annual` bleibt hier `null`, und das ist richtig: der Demo-Lastgang ist EIN Tag, es gibt
   * also keine volle Woche und damit kein Jahres-Szenario. Genähert wird nichts.
   */
  it('setzt `pvValue` bei bestehender Anlage — und bei einer GEPLANTEN nicht', async () => {
    const fetchTariffPricing = async (request: {
      window: { startIso: string; endIso: string }
      intervalMinutes: number
    }) => ({
      gridTariffRows: GRID_ROWS,
      spotPrices: spotSeries(request.window, request.intervalMinutes),
      levies: LEVIES_NONE,
    })

    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))

    const bestehend = await runAnalysisFromMeteringPointDraft('mp-1', {
      ...generatedPorts(seriesJson, { ...GENERATED_DRAFT, hasPv: true }),
      fetchTariffPricing,
    })
    const pvValue = bestehend.result.pvValue
    expect(pvValue).toBeDefined()
    /* Der rekonstruierte Bezug ist höher — beide Seiten durch dieselbe Tarifrechnung. */
    expect(pvValue!.measured.withoutPvEur).toBeGreaterThan(pvValue!.measured.withPvEur)
    expect(pvValue!.measured.valueEur).toBeGreaterThan(0)
    expect(pvValue!.estimatedGenerationKwh).toBeGreaterThan(0)
    expect(pvValue!.annual).toBeNull()

    /*
     * ⚠ Und der gerechnete Lastgang bleibt davon unberührt: die Rekonstruktion verlässt das
     * Contract-Feld nicht. Ohne diese Zeile wäre der Defekt vom 19.09.2026 in der Gegenrichtung
     * wieder möglich.
     */
    expect(bestehend.loadProfile.readings).toEqual(ohne.loadProfile.readings)

    const geplant = await runAnalysisFromMeteringPointDraft('mp-1', {
      ...generatedPorts(seriesJson, { ...GENERATED_DRAFT, hasPv: true, pvStage: 'planned' }),
      fetchTariffPricing,
    })
    /* Eine geplante Anlage steckt nicht im Lastgang — es gibt nichts zu rekonstruieren. */
    expect(geplant.result.pvValue).toBeUndefined()

    /* `plannedPvValue` ist das Gegenstück: nur bei abgezogener Schätzreihe, „mit PV" = Ihr Tarif heute. */
    const status = geplant.result.tariffOptimization
    const currentEur = status?.computable === true ? status.monthlyComparison!.currentTariffEur! : []
    expect(geplant.result.plannedPvValue!.measured.withPvEur).toBe(sumCovered(currentEur))
    expect(geplant.result.plannedPvValue).not.toHaveProperty('investmentEur')
    expect(bestehend.result).not.toHaveProperty('plannedPvValue')
    const ohnePv = await runAnalysisFromMeteringPointDraft('mp-1', ports({ fetchTariffPricing }))
    expect(ohnePv.result).not.toHaveProperty('plannedPvValue')
  })

  it('`plannedPvValue` fehlt bei unbekanntem Liefertarif, die PV-Investition kommt aus dem Entwurf', async () => {
    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))
    const planned = { ...GENERATED_DRAFT, hasPv: true, pvStage: 'planned', pvInvestmentEurNet: 90_000 }
    const run = (draft: Record<string, unknown>) =>
      runAnalysisFromMeteringPointDraft('mp-1', {
        ...generatedPorts(seriesJson, draft),
        fetchTariffPricing: async (request) => ({
          gridTariffRows: GRID_ROWS,
          spotPrices: spotSeries(request.window, request.intervalMinutes),
          levies: LEVIES_NONE,
        }),
      })

    expect((await run(planned)).result.plannedPvValue).toMatchObject({
      investmentEur: 90_000,
      annual: null,
      amortizationYears: null,
    })
    const { energyPriceCtPerKwh: _, ...withoutPrice } = planned as Record<string, unknown>
    const unknown = await run({ ...withoutPrice, invoiceSkipped: true })
    expect(unknown.result.tariffOptimization?.computable).toBe(true)
    expect(unknown.result).not.toHaveProperty('plannedPvValue')
  })

  it('setzt `pvValue` NICHT, wenn der Lastgang gemessene Einspeisung trägt', async () => {
    /*
     * Der bewusst ausgeklammerte Sonderfall: liegt die Einspeisung gemessen vor, wäre ein
     * DIREKTER Wert möglich — eine Rekonstruktion daneben wäre ein Rückschritt gegenüber der
     * Messung (Prinzip 1).
     */
    const fetchTariffPricing = async (request: {
      window: { startIso: string; endIso: string }
      intervalMinutes: number
    }) => ({
      gridTariffRows: GRID_ROWS,
      spotPrices: spotSeries(request.window, request.intervalMinutes),
      levies: LEVIES_NONE,
    })

    const ohne = await runAnalysisFromMeteringPointDraft('mp-1', ports())
    const seriesJson = generatedSeriesJson(ohne.loadProfile.readings.map((r) => r.ts))

    const { result } = await runAnalysisFromMeteringPointDraft('mp-1', {
      ...generatedPorts(seriesJson, { ...GENERATED_DRAFT, hasPv: true }),
      readDocument: async (id) =>
        id === 'pv-gen-1'
          ? file(seriesJson, 'pv-erzeugung-geschaetzt.json')
          : file(signedLoadProfileCsv(), 'lastgang-2025.csv'),
      fetchTariffPricing,
    })

    expect(result.pvValue).toBeUndefined()
  })

  it('lässt tariffPricing ohne den Port unangetastet — bestehende Aufrufer rechnen wie bisher', async () => {
    const { result } = await runAnalysisFromMeteringPointDraft('mp-1', ports())

    // `undefined` heisst „nicht angefordert": kein Hebel, aber auch kein Blocker-Befund.
    expect(result.tariffOptimization).toBeUndefined()
  })
})

describe('K3c — der Katalog kommt vom Aufrufer', () => {
  it('rechnet mit leerem Katalog ohne Speichervorschlag weiter (K3b-2-Pfad)', async () => {
    const { result } = await runAnalysisFromMeteringPointDraft('mp-1', ports({ batteryCatalog: [] }))
    expect(result.recommendation).toBeNull()
    expect(result.noRecommendationReason).toBe('no_candidates')
    expect(result.perBattery).toEqual([])
    expect(result.current.billedKw).toBeGreaterThan(0)
  })
})

describe('Annahmen der Tarif-Station — Horizont und Förderung aus dem Entwurf', () => {
  const withDraft = (extra: Record<string, unknown>) =>
    ports({
      readMeteringPoint: async () => ({ draft: { ...DRAFT, ...extra }, sourceDocumentId: 'doc-1' }),
    })

  it('50 % Förderung und 15 Jahre fliessen in Nettoinvestition, Amortisation und Netto', async () => {
    const base = (await runAnalysisFromMeteringPointDraft('mp-1', ports())).result
    const withAssumptions = (
      await runAnalysisFromMeteringPointDraft(
        'mp-1',
        withDraft({ horizonYears: 15, subsidyPercent: 50 }),
      )
    ).result

    expect(base.assumptions.horizonYears).toBe(10)
    expect(withAssumptions.assumptions.horizonYears).toBe(15)
    const before = base.perBattery[0]!
    const after = withAssumptions.perBattery.find((e) => e.battery.id === before.battery.id)!
    expect(before.subsidyAmount).toBe(0)
    expect(after.subsidyAmount).toBeCloseTo(before.totalInvestment / 2, 6)
    expect(after.amortizationYears).toBeCloseTo(before.amortizationYears / 2, 6)
    expect(after.netSavingOverHorizon).toBeCloseTo(
      after.totalSavingPerYear * 15 - after.netInvestment,
      6,
    )
  })

  it('ein Fixbetrag über der Investition wird auf die Investition begrenzt', async () => {
    const { result } = await runAnalysisFromMeteringPointDraft(
      'mp-1',
      withDraft({ fixedSubsidyEur: 1e9 }),
    )
    for (const entry of result.perBattery) {
      expect(entry.subsidyAmount).toBe(entry.totalInvestment)
      expect(entry.netInvestment).toBe(0)
    }
  })
})

describe('Zeitzone aus dem Projektland', () => {
  it('liest den Lastgang in der Zeitzone des Projektlands, ohne Land in der Parser-Vorgabe', async () => {
    const zoneOf = async (country?: 'AT' | 'DE') =>
      (await runAnalysisFromMeteringPointDraft('mp-1', ports(), country ? { country } : {}))
        .loadProfile.timezoneMeta

    expect(await zoneOf('DE')).toBe('Europe/Berlin')
    expect(await zoneOf('AT')).toBe('Europe/Vienna')
    expect(await zoneOf()).toBe('Europe/Vienna')
  })

  it('Berlin und Wien ergeben über den Sommerzeitwechsel dieselben Messwerte', async () => {
    // Lokale Wandzeit 29.–31.03.2025, die übersprungene Stunde am 30.03. fehlt wie in einem echten Export.
    const rows: string[] = ['Zeitstempel;Bezug (kW)']
    for (const day of ['2025-03-29', '2025-03-30', '2025-03-31']) {
      for (let q = 0; q < 96; q += 1) {
        const hour = Math.floor(q / 4)
        if (day === '2025-03-30' && hour === 2) continue
        const time = `${String(hour).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}`
        rows.push(`${day}T${time};${String(10 + (q % 7)).replace('.', ',')}`)
      }
    }
    const csv = rows.join('\n')
    const profileFor = async (country: 'AT' | 'DE') =>
      (
        await runAnalysisFromMeteringPointDraft(
          'mp-1',
          ports({ readDocument: async () => file(csv, 'lastgang-dst.csv') }),
          { country },
        )
      ).loadProfile
    const sum = (readings: { gridPowerKw: number }[]) =>
      readings.reduce((acc, r) => acc + r.gridPowerKw, 0)

    const berlin = await profileFor('DE')
    const vienna = await profileFor('AT')

    expect(berlin.readings).toHaveLength(vienna.readings.length)
    expect(berlin.readings.length).toBe(3 * 96 - 4)
    expect(sum(berlin.readings)).toBe(sum(vienna.readings))
    expect(berlin.readings).toEqual(vienna.readings)
  })
})
