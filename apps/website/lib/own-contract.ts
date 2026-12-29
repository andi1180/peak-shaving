import { sumCovered, type AnalysisResult } from 'shared'

import { formatEur } from '@/lib/format'

/**
 * Der Vergleichstarif als künftiger Preis des EIGENEN Vertrags: die Preisänderung kommt von selbst
 * und ist nie eine Maßnahme — Ersparnis zählt gegenüber dem neuen Preis, nicht gegenüber heute.
 */
export const OWN_CONTRACT_NEW_PRICE = 'Ihr Vertrag zum neuen Preis'
/** Dativ, für „gegenüber …" und „als mit …". */
export const OWN_CONTRACT_NEW_PRICE_DATIVE = 'Ihrem Vertrag zum neuen Preis'
/** Name in Diagrammen, Tabellen und Klammern; im Fliesstext gelten die zwei Fassungen darüber. */
export const OWN_CONTRACT_TODAY_LABEL = 'Ihr Vertrag, heutiger Preis'
/** Dasselbe im Fliesstext, Nominativ. */
export const OWN_CONTRACT_TODAY_PRICE = 'Ihr Vertrag zum heutigen Preis'
const OWN_CONTRACT_NEW_LABEL = 'Ihr Vertrag, neuer Preis'

const START_DATE = /(?<![\p{L}\d])ab ((?:0[1-9]|[12]\d|3[01])\.(?:0[1-9]|1[0-2])\.\d{4})(?!\d)/gu

/** Beginn des neuen Preises aus dem frei eingetragenen Tarifnamen — nur bei genau einem „ab TT.MM.JJJJ". */
export function contractStartDateOf(enteredName: string | null | undefined): string | null {
  const dates = [...(enteredName ?? '').matchAll(START_DATE)]
  return dates.length === 1 ? dates[0]![1]! : null
}

/** „Ihr Vertrag, neuer Preis ab TT.MM.JJJJ" — ohne eindeutiges Datum ohne den Zusatz. */
export function ownContractNewLabel(enteredName: string | null | undefined): string {
  const date = contractStartDateOf(enteredName)
  return date ? `${OWN_CONTRACT_NEW_LABEL} ab ${date}` : OWN_CONTRACT_NEW_LABEL
}

/** Marke des Reports, kein Contract-Feld: der eingetragene Tarifname im Original (`analysisWithOwnContract`). */
export type OwnContractMark = { ownContractEnteredName?: string }

export const isOwnContract = (analysis: Pick<AnalysisResult, 'tariffOptimization'>): boolean =>
  analysis.tariffOptimization?.monthlyComparison?.comparisonRelation === 'own_contract'

/**
 * Das Ergebnis für die Darstellung: der Tarif heisst überall „Ihr Vertrag, neuer Preis …", der
 * eingetragene Name reist als Marke mit, und die Prüfung eines halbjährlichen Wechsels entfällt (ein
 * laufender Vertrag lässt ihn nicht zu). Genau einmal am Eingang von PDF und Bildschirm; ohne eigenen
 * Vertrag unverändert dasselbe Objekt.
 */
export function analysisWithOwnContract<
  T extends Pick<AnalysisResult, 'tariffOptimization' | 'annualScenario'> &
    Partial<Pick<AnalysisResult, 'tariffSwitchPlan'>>,
>(analysis: T): T & OwnContractMark {
  if (!isOwnContract(analysis)) return analysis
  const status = analysis.tariffOptimization!
  const comparison = status.monthlyComparison!
  const scenario = analysis.annualScenario
  const enteredName = comparison.comparisonSupplier
  const label = ownContractNewLabel(enteredName)
  return {
    ...analysis,
    ...(enteredName ? { ownContractEnteredName: enteredName } : {}),
    tariffSwitchPlan: undefined,
    tariffOptimization: {
      ...status,
      monthlyComparison: { ...comparison, comparisonSupplier: label },
    },
    ...(scenario && {
      annualScenario: {
        ...scenario,
        switchPlan: undefined,
        ways: {
          ...scenario.ways,
          comparisonSupplier: scenario.ways.comparisonSupplier && label,
        },
      },
    }),
  }
}

/** Name des Wegs „Speicher im Festpreis" auf dem Vergleichstarif — beim eigenen Vertrag ohne Lieferantennamen. */
export function comparisonStorageWayLabel(tariffName: string, ownContract: boolean): string {
  return ownContract ? `${OWN_CONTRACT_NEW_LABEL}, mit Speicher` : `${tariffName} mit Speicher`
}

/**
 * Was der neue Vertragspreis pro Jahr OHNE die geplante PV ändert (heute minus neu) — dieselbe Grösse wie
 * die Stufe „contract" im Kostenmodell. `null` ohne geplante PV oder ohne Jahreswerte zu beiden Preisen.
 */
export function contractChangeWithoutPvOf(
  analysis: Pick<AnalysisResult, 'tariffOptimization' | 'plannedPvValue'>,
): number | null {
  if (!isOwnContract(analysis)) return null
  const { currentTariffEur, comparisonTariffEur } = analysis.tariffOptimization!.monthlyComparison!
  const pv = analysis.plannedPvValue
  if (!currentTariffEur || !comparisonTariffEur || !pv?.annual || !pv.annualAtContractPrice) return null
  const withPv = sumCovered(currentTariffEur) - sumCovered(comparisonTariffEur)
  return withPv + pv.annual.valueEur - pv.annualAtContractPrice.valueEur
}

/**
 * Die Informationszeile; `changeEur` = heutige Kosten minus Kosten zum neuen Preis. `withPlannedPv`: die
 * Änderung ist nur mit der geplanten PV bekannt, und das steht dann dabei.
 */
export function contractPriceNote(changeEur: number, period: string, withPlannedPv = false): string {
  const eur = Math.round(changeEur)
  const pv = withPlannedPv ? ' mit der geplanten PV' : ''
  return eur === 0
    ? `Ihr neuer Vertragspreis ändert Ihre Stromkosten${pv} kaum.`
    : `Ihr neuer Vertragspreis:${pv} rund ${formatEur(Math.abs(eur))} ${period} ${eur > 0 ? 'weniger' : 'mehr'}, ohne Ihr Zutun.`
}
