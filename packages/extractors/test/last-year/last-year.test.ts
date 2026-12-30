import { readFileSync } from 'node:fs'
import { parseLoadProfile } from 'engine'
import { AWATTAR_HOURLY_AT_DYNAMIC, type LevySchedule } from 'shared'
import { describe, expect, it, vi } from 'vitest'

import type { MeteringPointAnalysisRun } from '../../src/analysis/run-from-draft'
import { buildGeneratedPvSeriesFile } from '../../src/pv-reference/generated-series'
import {
  BASE_DRAFT,
  BATTERY_CATALOG,
  buildPvHourlySeries,
  GRID_TARIFF_ROWS,
} from '../golden/gewerbe-geplante-pv-kappung/fixture'
import {
  buildLongCsv,
  buildLongSpotPrices,
  buildUploadedPvCsv,
  buildYearCsv,
  OWN_CONTRACT_PLANNED_PV_DRAFT,
  UPLOADED_PV_DRAFT,
} from './fixture'

vi.mock('server-only', () => ({}))

/**
 * Eine Datei über 396 Tage rechnet genau wie eine, die nur deren letzte 365 Tage enthält. Preise und
 * eine hochgeladene PV-Datei decken in beiden Läufen alle 396 Tage.
 */

const LONG = buildLongCsv()
const YEAR = buildYearCsv()
const spotPrices = buildLongSpotPrices()
const levies = JSON.parse(
  readFileSync(
    new URL('../golden/gewerbe-geplante-pv-kappung/levies.json', import.meta.url),
    'utf8',
  ),
) as LevySchedule

const timestampsOf = (csv: string): string[] => {
  const parsed = parseLoadProfile({ content: csv, fileName: 'lastgang.csv' })
  if (!parsed.ok) throw new Error('Fixture nicht lesbar')
  return parsed.profile.readings.map((r) => r.ts)
}
/** Die gespeicherte Schätzreihe trägt die Zeitstempel der ganzen Datei, zu der sie erzeugt wurde. */
const estimatedPv = (csv: string) =>
  buildGeneratedPvSeriesFile({
    hourlySeries: buildPvHourlySeries(),
    timestamps: timestampsOf(csv),
    weatherYears: { from: 2014, to: 2023 },
    smoothingOptimismPercent: 4.9,
  }).text

async function run(
  draft: Record<string, unknown>,
  csv: string,
  pv?: { name: string; text: string },
) {
  const { runAnalysisFromMeteringPointDraft } = await import('../../src/analysis/run-from-draft')
  return runAnalysisFromMeteringPointDraft(
    'zaehlpunkt',
    {
      batteryCatalog: BATTERY_CATALOG.slice(1, 3),
      readMeteringPoint: async () => ({ draft, sourceDocumentId: 'lastgang' }),
      readDocument: async (id) => ({
        bytes: new TextEncoder().encode(id === 'lastgang' ? csv : pv!.text).buffer as ArrayBuffer,
        filename: id === 'lastgang' ? 'lastgang.csv' : pv!.name,
      }),
      fetchTariffPricing: async () => ({
        gridTariffRows: GRID_TARIFF_ROWS,
        spotPrices,
        levies,
        dynamicTariff: AWATTAR_HOURLY_AT_DYNAMIC,
      }),
    },
    { category: 'gewerbe' },
  )
}

/** Alles ausser Warnungen und Lückenangaben — die beschreiben die ganze Datei. */
const comparable = ({ result, ...rest }: MeteringPointAnalysisRun) => {
  const {
    warnings: _w,
    gapsInterpolated: _g,
    largestGapSlots: _l,
    ...dataQuality
  } = result.dataQuality
  return { ...rest, result: { ...result, dataQuality } }
}

describe('Lastgang über 396 Tage = seine letzten 365 Tage', () => {
  it.each([
    ['ohne PV', BASE_DRAFT, () => undefined],
    [
      'geplante PV, neuer Preis des eigenen Vertrags',
      OWN_CONTRACT_PLANNED_PV_DRAFT,
      (csv: string) => ({ name: 'pv.json', text: estimatedPv(csv) }),
    ],
    [
      'hochgeladene PV-Erzeugung',
      UPLOADED_PV_DRAFT,
      () => ({ name: 'pv.csv', text: buildUploadedPvCsv(timestampsOf(LONG)) }),
    ],
  ])(
    '%s',
    async (_name, draft, pvOf) => {
      const long = await run(draft, LONG, pvOf(LONG))
      const year = await run(draft, YEAR, pvOf(YEAR))

      expect(long.result.dataQuality.coveredDays).toBe(365)
      expect(comparable(long)).toEqual(comparable(year))

      const hint = long.result.dataQuality.warnings.filter((w) =>
        w.startsWith('Ihr Lastgang umfasst'),
      )
      expect(hint).toEqual([
        expect.stringContaining(
          '396 Tage (31.10.2025–30.11.2026). Ausgewertet sind die letzten 365 Tage',
        ),
      ])
      expect(year.result.dataQuality.warnings.join()).not.toContain('Ausgewertet sind')
    },
    120_000,
  )

  it('eine PV-Reihe zu einer anderen Datei wird weiter abgelehnt', async () => {
    await expect(
      run(OWN_CONTRACT_PLANNED_PV_DRAFT, LONG, { name: 'pv.json', text: estimatedPv(YEAR) }),
    ).rejects.toMatchObject({ reason: 'timestamp_mismatch' })
  })
})
