import type { AnalysisResult } from 'shared'

import { formatEur } from '@/lib/format'

/**
 * Der Vergleichstarif als künftiger Preis des EIGENEN Vertrags: die Preisänderung kommt von selbst
 * und ist nie eine Maßnahme — Ersparnis zählt gegenüber dem neuen Preis, nicht gegenüber heute.
 */
export const OWN_CONTRACT_NEW_PRICE = 'Ihr eigener Vertrag zum neuen Preis'
/** Dativ, für „gegenüber …" und „als mit …". */
export const OWN_CONTRACT_NEW_PRICE_DATIVE = 'Ihrem eigenen Vertrag zum neuen Preis'

// Mit Komma, nicht in Klammern: der Name steht oft selbst schon in Klammern (Wege-Beschriftung).
const NAME_SUFFIX = ', Ihr eigener Vertrag'

export const isOwnContract = (analysis: Pick<AnalysisResult, 'tariffOptimization'>): boolean =>
  analysis.tariffOptimization?.monthlyComparison?.comparisonRelation === 'own_contract'

/**
 * Das Ergebnis für die Darstellung: der Tarif heisst überall „<Name>, Ihr eigener Vertrag", und die
 * Prüfung eines halbjährlichen Wechsels entfällt (ein laufender Vertrag lässt ihn nicht zu). Genau
 * einmal am Eingang von PDF und Bildschirm; ohne eigenen Vertrag unverändert dasselbe Objekt.
 */
export function analysisWithOwnContract<
  T extends Pick<AnalysisResult, 'tariffOptimization' | 'annualScenario'> &
    Partial<Pick<AnalysisResult, 'tariffSwitchPlan'>>,
>(analysis: T): T {
  if (!isOwnContract(analysis)) return analysis
  const named = (supplier: string) => `${supplier}${NAME_SUFFIX}`
  const status = analysis.tariffOptimization!
  const comparison = status.monthlyComparison!
  const scenario = analysis.annualScenario
  return {
    ...analysis,
    tariffSwitchPlan: undefined,
    tariffOptimization: {
      ...status,
      monthlyComparison: { ...comparison, comparisonSupplier: named(comparison.comparisonSupplier!) },
    },
    ...(scenario && {
      annualScenario: {
        ...scenario,
        switchPlan: undefined,
        ways: {
          ...scenario.ways,
          comparisonSupplier:
            scenario.ways.comparisonSupplier && named(scenario.ways.comparisonSupplier),
        },
      },
    }),
  }
}

/** Name des Wegs „Speicher im Festpreis" auf dem Vergleichstarif — beim eigenen Vertrag ohne Lieferantennamen. */
export function comparisonStorageWayLabel(tariffName: string, ownContract: boolean): string {
  return ownContract ? `${OWN_CONTRACT_NEW_PRICE}, mit Speicher` : `${tariffName} mit Speicher`
}

/** Die Informationszeile; `changeEur` = heutige Kosten minus Kosten zum neuen Preis. */
export function contractPriceNote(changeEur: number, period: string): string {
  const eur = Math.round(changeEur)
  return eur === 0
    ? 'Ihr neuer Vertragspreis ändert Ihre Stromkosten kaum.'
    : `Ihr neuer Vertragspreis: rund ${formatEur(Math.abs(eur))} ${period} ${eur > 0 ? 'weniger' : 'mehr'}, ohne Ihr Zutun.`
}
