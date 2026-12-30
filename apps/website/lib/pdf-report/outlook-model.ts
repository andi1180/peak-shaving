import type {
  AnnualCosts,
  BatteryRoiEntry,
  EnergySavingComponents,
  ResolvedOutlookAssumptions,
  WayCostComponents,
} from 'shared'

import { isOwnContract } from '@/lib/own-contract'
import { headlineStorageOf } from './headline-storage'
import { plannedPvYearOf } from './planned-pv'
import type { PdfReportInput } from './types'

/**
 * Baustein „Ausblick": Stromkosten und Amortisation, wenn sich Energiepreis und Netzentgelt ändern.
 * Reine Rechnung auf dem Report-Eingang NACH `reportInputForDisplay` — Jahr 1 sind die Zahlen, die der
 * Report zeigt, ab Jahr 2 wird je Kostenteil fortgeschrieben. Vor Steuern, ohne Barwert.
 */

/** Je Kostenteil, pro Jahr: Energie, Netz, Abgaben, Einspeisung. */
export type OutlookVector = { energy: number; grid: number; levies: number; feedIn: number }

export type OutlookScenarioKey = 'unchanged' | 'low' | 'mid' | 'high'
export const OUTLOOK_SCENARIO_KEYS: readonly OutlookScenarioKey[] = [
  'unchanged',
  'low',
  'mid',
  'high',
]

export type OutlookRates = {
  /** Anteile pro Jahr (0,02 = 2 %). */
  energy: number
  grid: number
  agingPv: number
  agingStorage: number
}

type OutlookPlant = {
  amortizationYears: number | null
  /** Dieselbe Rechnung auf die Investition VOR Förderung (Kurzfassung). */
  amortizationYearsBeforeSubsidy: number | null
  netEur: number
}

export type OutlookScenario = {
  key: OutlookScenarioKey
  rates: OutlookRates
  /** Jahr 1 bis Horizont. */
  years: { year: number; withoutEur: number; withEur: number }[]
  /** Wert je Anlage in Jahr 1 bis Horizont, ohne die Tarifwahl; leer ohne die Anlage. */
  plantYears: { pv: number[]; storage: number[] }
  /** `null` ohne PV oder ohne Investition; Amortisation `null`, wenn sie nicht bis Jahr 40 erreicht ist. */
  pv: OutlookPlant | null
  storage: OutlookPlant | null
  /** `null`, wenn die Tarifwahl nichts bringt. */
  tariff: { netEur: number } | null
  /** Summe der Netto-Werte; `null`, wenn eine Investition fehlt. */
  totalNetEur: number | null
}

export type OutlookModel = {
  horizonYears: number
  /** Woher die Speicher-Zahlen stammen — wie `headlineStorageOf`. */
  basis: 'annual' | 'linear'
  /** Tarifpfad des Speichers; `null` ohne Speicher oder ohne Pfadwahl. */
  storagePath: 'dynamic' | 'fixed' | null
  ownContract: boolean
  hasPv: boolean
  /** PV ohne bekannte Investition: Amortisation, Netto und Gesamtsumme entfallen. */
  pvInvestmentKnown: boolean
  /** Wert der PV im Jahr 1 (beim eigenen Vertrag zum neuen Preis); `null` ohne PV. */
  pvValuePerYearEur: number | null
  hasStorage: boolean
  hasTariff: boolean
  assumptions: ResolvedOutlookAssumptions
  scenarios: Record<OutlookScenarioKey, OutlookScenario>
}

/** Bis hierhin wird die Amortisation gesucht; darüber „rechnet sich nicht". */
export const OUTLOOK_MAX_YEARS = 40

const ZERO: OutlookVector = { energy: 0, grid: 0, levies: 0, feedIn: 0 }

const add = (a: OutlookVector, b: OutlookVector): OutlookVector => ({
  energy: a.energy + b.energy,
  grid: a.grid + b.grid,
  levies: a.levies + b.levies,
  feedIn: a.feedIn + b.feedIn,
})
const sub = (a: OutlookVector, b: OutlookVector): OutlookVector => ({
  energy: a.energy - b.energy,
  grid: a.grid - b.grid,
  levies: a.levies - b.levies,
  feedIn: a.feedIn - b.feedIn,
})
const isZero = (v: OutlookVector) =>
  v.energy === 0 && v.grid === 0 && v.levies === 0 && v.feedIn === 0

const wayVector = (way: WayCostComponents): OutlookVector => ({
  energy: way.energyCostPerYear,
  grid: way.gridCostPerYear,
  levies: way.leviesCostPerYear,
  feedIn: way.feedInCostPerYear,
})
const savingVector = (c: EnergySavingComponents): OutlookVector => ({
  energy: c.energyPartPerYear,
  grid: c.gridPartPerYear,
  levies: c.leviesPartPerYear,
  feedIn: c.feedInPartPerYear,
})

type Side = 'own' | 'comparison' | 'dynamic'
const wayOf = (costs: AnnualCosts, side: Side): WayCostComponents | undefined => costs.ways[side]

/** Jahr-1-Vektoren und Investitionen; `null`, wenn eine benötigte Grösse fehlt. */
type Base = {
  basis: 'annual' | 'linear'
  ausgang: OutlookVector
  leistung: OutlookVector
  pv: { vector: OutlookVector; investmentEur: number | null; grossInvestmentEur: number | null } | null
  tariff: OutlookVector
  storage: {
    vector: OutlookVector
    gap: OutlookVector
    path: 'dynamic' | 'fixed' | null
    investmentEur: number
    grossInvestmentEur: number
  } | null
  ownContract: boolean
}

function buildBase(input: PdfReportInput): Base | null {
  const { analysis } = input
  if (analysis.existingBatteryAnalysis) return null
  const ownContract = isOwnContract(analysis)

  const entry: BatteryRoiEntry | undefined = analysis.recommendation
    ? analysis.perBattery.find((e) => e.battery.id === analysis.recommendation!.batteryId)
    : undefined
  const headline = entry ? headlineStorageOf(analysis, entry, input) : null
  const basis = headline?.basis ?? 'linear'

  // Eine Basis, nie gemischt: im Jahresfall Kosten und Speicher-Teile aus dem Jahreslauf.
  const device =
    basis === 'annual' && entry
      ? analysis.annualScenario?.devices?.find((d) => d.batteryId === entry.battery.id)
      : undefined
  if (basis === 'annual' && !device) return null
  const costs = basis === 'annual' ? analysis.annualScenario?.annualCosts : analysis.annualCosts
  if (!costs) return null

  const startWay = wayOf(costs, ownContract ? 'comparison' : 'own')
  if (!startWay) return null
  const ausgang = wayVector(startWay)
  const leistung: OutlookVector = {
    energy: 0,
    grid: costs.demand.gridCostPerYear,
    levies: costs.demand.leviesCostPerYear,
    feedIn: 0,
  }

  let pv: Base['pv'] = null
  const planned = analysis.plannedPvValue
  if (planned) {
    if (!planned.annual) return null
    const components = ownContract
      ? planned.annualAtContractPrice?.valueComponents
      : planned.annualValueComponents
    if (!components) return null
    // Investition nach Förderung, dieselbe Zahl wie im PV-Kapitel.
    const year = plannedPvYearOf(analysis)
    pv = {
      vector: savingVector(components),
      investmentEur: year?.netInvestmentEur ?? null,
      grossInvestmentEur: year?.investmentEur ?? null,
    }
  }

  // Die Pfadwahl gilt für alle Geräte gleich; ohne Gerät gibt es keinen Pfad und keine Tarifwahl.
  const pathFields = device ?? entry
  let tariff = ZERO
  if (pathFields?.bestWithoutStorage) {
    const best = wayOf(costs, pathFields.bestWithoutStorage.side)
    if (!best) return null
    tariff = sub(ausgang, wayVector(best))
  }

  let storage: Base['storage'] = null
  if (entry && headline) {
    const components = device ? device.energySavingComponents : entry.energySavingComponents
    if (!components) return null
    let peakGrid: number
    let peakLevies: number
    if (device) {
      // Im Jahreslauf liegt die Kappung nur als Summe vor; beide Teile sind linear in kW.
      const { gridCostPerYear, leviesCostPerYear } = costs.demand
      const total = gridCostPerYear + leviesCostPerYear
      const gridShare = total > 0 ? gridCostPerYear / total : 1
      peakGrid = device.peakShavingSavingEur * gridShare
      peakLevies = device.peakShavingSavingEur - peakGrid
    } else {
      peakGrid = entry.leistungspreisSavingPerYear
      peakLevies = entry.eagDemandSavingPerYear ?? 0
    }
    const vector = add(savingVector(components), {
      energy: 0,
      grid: peakGrid,
      levies: peakLevies,
      feedIn: 0,
    })
    let gap = ZERO
    const path = pathFields?.storagePath ?? null
    if (pathFields?.bestWithoutStorage && path) {
      const side: Side = path === 'fixed' ? pathFields.fixedTariffSide! : 'dynamic'
      if (side !== pathFields.bestWithoutStorage.side) {
        const best = wayOf(costs, pathFields.bestWithoutStorage.side)
        const own = wayOf(costs, side)
        if (!best || !own) return null
        gap = sub(wayVector(best), wayVector(own))
      }
    }
    storage = {
      vector,
      gap,
      path,
      investmentEur: entry.netInvestment,
      grossInvestmentEur: entry.totalInvestment,
    }
  }

  if (!pv && !storage) return null
  return { basis, ausgang, leistung, pv, tariff, storage, ownContract }
}

/** Fortschreibung eines Vektors in Jahr y (k = y − 1); Abgaben bleiben, Einspeisung steigt nie. */
export function scaleVector(
  v: OutlookVector,
  rates: Pick<OutlookRates, 'energy' | 'grid'>,
  k: number,
  options: { aging?: number; spreadBound?: boolean } = {},
): OutlookVector {
  const falling = 1 + Math.min(rates.energy, 0)
  // Ein positiver Energie-Vorteil am Börsenpreis hängt an der Spreizung, nicht am Preisniveau.
  const energyFactor = options.spreadBound && v.energy > 0 ? falling ** k : (1 + rates.energy) ** k
  const aging = (1 - (options.aging ?? 0)) ** k
  return {
    energy: v.energy * energyFactor * aging,
    grid: v.grid * (1 + rates.grid) ** k * aging,
    levies: v.levies * aging,
    feedIn: v.feedIn * falling ** k * aging,
  }
}

const total = (v: OutlookVector) => v.energy + v.grid + v.levies + v.feedIn

/** Jahre bis die Summe der Jahreswerte die Investition deckt, im Jahr linear; `null` über 40 Jahre. */
export function amortizationOf(
  investmentEur: number,
  valueOfYear: (y: number) => number,
): number | null {
  if (investmentEur <= 0) return 0
  let cumulative = 0
  for (let y = 1; y <= OUTLOOK_MAX_YEARS; y += 1) {
    const value = valueOfYear(y)
    if (value > 0 && cumulative + value >= investmentEur) {
      return y - 1 + (investmentEur - cumulative) / value
    }
    cumulative += value
  }
  return null
}

function ratesOf(key: OutlookScenarioKey, assumptions: ResolvedOutlookAssumptions): OutlookRates {
  if (key === 'unchanged') return { energy: 0, grid: 0, agingPv: 0, agingStorage: 0 }
  const percent = (k: keyof ResolvedOutlookAssumptions['values']) =>
    assumptions.values[k].percentPerYear / 100
  const suffix = key === 'low' ? 'Low' : key === 'mid' ? 'Mid' : 'High'
  return {
    energy: percent(`energy${suffix}`),
    grid: percent(`grid${suffix}`),
    agingPv: percent('agingPv'),
    agingStorage: percent('agingStorage'),
  }
}

function scenarioOf(
  key: OutlookScenarioKey,
  base: Base,
  assumptions: ResolvedOutlookAssumptions,
  horizonYears: number,
): OutlookScenario {
  const rates = ratesOf(key, assumptions)
  const start = add(add(base.ausgang, base.leistung), base.pv?.vector ?? ZERO)

  const pvOf = (y: number) =>
    base.pv ? total(scaleVector(base.pv.vector, rates, y - 1, { aging: rates.agingPv })) : 0
  const tariffOf = (y: number) => total(scaleVector(base.tariff, rates, y - 1))
  const storageOf = (y: number) => {
    const s = base.storage
    if (!s) return 0
    const k = y - 1
    const storage = scaleVector(s.vector, rates, k, {
      aging: rates.agingStorage,
      spreadBound: s.path === 'dynamic',
    })
    return total(storage) + total(scaleVector(s.gap, rates, k))
  }

  const years = Array.from({ length: horizonYears }, (_, i) => {
    const y = i + 1
    // Die gerechneten Kosten enthalten die geplante PV schon: „ohne" addiert sie ungealtert zurück.
    const withoutEur = total(scaleVector(start, rates, i))
    return { year: y, withoutEur, withEur: withoutEur - pvOf(y) - tariffOf(y) - storageOf(y) }
  })

  const sumOver = (valueOf: (y: number) => number) =>
    years.reduce((sum, { year }) => sum + valueOf(year), 0)

  const pvInvestment = base.pv?.investmentEur ?? null
  const pv =
    base.pv && pvInvestment !== null
      ? {
          amortizationYears: amortizationOf(pvInvestment, pvOf),
          amortizationYearsBeforeSubsidy: amortizationOf(
            base.pv.grossInvestmentEur ?? pvInvestment,
            pvOf,
          ),
          netEur: sumOver(pvOf) - pvInvestment,
        }
      : null
  const storage = base.storage
    ? {
        amortizationYears: amortizationOf(base.storage.investmentEur, storageOf),
        amortizationYearsBeforeSubsidy: amortizationOf(base.storage.grossInvestmentEur, storageOf),
        netEur: sumOver(storageOf) - base.storage.investmentEur,
      }
    : null
  const tariff = isZero(base.tariff) ? null : { netEur: sumOver(tariffOf) }
  const totalNetEur =
    base.pv && pvInvestment === null
      ? null
      : (pv?.netEur ?? 0) + (storage?.netEur ?? 0) + (tariff?.netEur ?? 0)

  const plantYears = {
    pv: base.pv ? years.map(({ year }) => pvOf(year)) : [],
    storage: base.storage ? years.map(({ year }) => storageOf(year)) : [],
  }
  return { key, rates, years, plantYears, pv, storage, tariff, totalNetEur }
}

/** Das Modell, oder `null`, wenn eine Voraussetzung fehlt (s. Kopf). */
export function buildOutlookModel(input: PdfReportInput): OutlookModel | null {
  const assumptions = input.outlookAssumptions
  if (!assumptions) return null
  const base = buildBase(input)
  if (!base) return null
  const horizonYears = input.analysis.assumptions.horizonYears
  const scenarios = Object.fromEntries(
    OUTLOOK_SCENARIO_KEYS.map((key) => [key, scenarioOf(key, base, assumptions, horizonYears)]),
  ) as Record<OutlookScenarioKey, OutlookScenario>
  return {
    horizonYears,
    basis: base.basis,
    storagePath: base.storage?.path ?? null,
    ownContract: base.ownContract,
    hasPv: base.pv !== null,
    pvInvestmentKnown: base.pv?.investmentEur != null,
    pvValuePerYearEur: base.pv ? total(base.pv.vector) : null,
    hasStorage: base.storage !== null,
    hasTariff: !isZero(base.tariff),
    assumptions,
    scenarios,
  }
}
