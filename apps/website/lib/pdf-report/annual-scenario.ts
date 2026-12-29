import { EXISTING_BATTERY_ID, annualBasisApplies, displayedPriceLabel } from 'shared'
import type { AnnualScenario, AnnualScenarioWays } from 'shared'

import { formatEur } from '@/lib/format'
import {
  comparisonStorageWayLabel,
  contractPriceNote,
  isOwnContract,
  OWN_CONTRACT_NEW_PRICE_DATIVE,
} from '@/lib/own-contract'
import {
  controlledWayLabel,
  currentTariffLabel,
  dynamicTariffOf,
  uncontrolledWayLabel,
} from '@/lib/report-copy'
import {
  againstBestText,
  storageEconomicsOf,
  tariffSideName,
  type StorageEconomics,
} from '@/lib/storage-economics'
import { hasAdviceChapter } from './advice'
import { ADVICE_SECTION } from './content'
import {
  annualSwitchNoticeOf,
  annualSwitchOf,
  annualSwitchStatementOf,
  switchPlanNamesOf,
} from './seasonal-switch'
import type { ReportNotice, ReportRow, ReportStatement } from './statement'
import { headlineStorageOf } from './headline-storage'
import { recommendedEntryOf } from './summary'
import type { PdfReportInput } from './types'
import { buildSavingsDonut, type SavingsDonut } from './savings-donut'
import { tierChangesWithStorage } from './tier-change'

/**
 * D6 Teil 3 — das Kapitel „Hochrechnung auf ein ganzes Jahr", direkt hinter den Wegen.
 *
 * ⚠ ES KONKURRIERT NICHT MIT DER ERSPARNIS-SPANNE DER ZUSAMMENFASSUNG (D8): die Kopfzahlen vorne
 * beziehen sich auf den GEMESSENEN Zeitraum, die Zahlen hier auf 365 Tage; `summary.ts` liest
 * `annualScenario` nirgends. Hier dürfen die drei Ersparnisanteile addiert werden, weil alle drei
 * Jahresgrössen auf demselben hochgerechneten Lastgang sind.
 *
 * ⚠ DIESE DATEI DARF `@react-pdf/renderer` NICHT ANFASSEN — gerendert wird in `document.tsx`.
 */

export type AnnualScenarioChapter = {
  /** Die Absätze in Dokumentreihenfolge. */
  statements: ReportStatement[]
  /** Das Ringdiagramm unter „Woher die Ersparnis kommt" — `null`, wenn ein Anteil ≤ 0 € ist. */
  donut: SavingsDonut | null
  /** Der Annahme-Kasten; steht unter dem Ringdiagramm und deshalb nicht am Statement. */
  assumption: ReportNotice
  /** Die Jahres-Gesamtersparnis = Summe der gerundeten Zeilen. */
  totalSavingEur: number
}

export const ANNUAL_SAVINGS_STATEMENT_ID = 'annual_scenario_savings'

export function hasAnnualScenarioChapter(input: PdfReportInput): boolean {
  return buildAnnualScenarioChapter(input) !== null
}

/** `YYYY-MM-DD` → `TT.MM.JJJJ`. Reine Zeichenkettenarbeit: das Datum ist bereits Ortszeit. */
function formatDate(date: string): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`
}

/** Ganze Euro — die Zeilen der Übersicht werden VOR dem Summieren gerundet, damit die Summe stimmt. */
const euros = (value: number): number => Math.round(value)

/** Wie der Speicher im Fliesstext heisst: der eigene als „Ihr bestehender Speicher", sonst sein Name. */
function deviceRef(scenario: AnnualScenario): string {
  const device = scenario.device!
  return device.batteryId === EXISTING_BATTERY_ID
    ? 'Ihrem bestehenden Speicher'
    : `dem Speicher „${device.name}"`
}

/** Was die Bedingung des Kapitels ausser dem Ergebnis liest: die PV-Angaben. */
export type AnnualScenarioPvInput = Pick<PdfReportInput, 'hasPv' | 'estimatedPv' | 'loadProfile'>

export type AnnualScenarioSavings = {
  scenario: AnnualScenario
  currentTariffEur: number
  /** `null` ohne Börsenseite: dann ist `controlledEur` „Ihr Tarif heute mit Speicher". */
  spotWithoutControlEur: number | null
  controlledEur: number
  /** Die gerundeten Zeilen des Kapitels; `controlEur + peakEur` ist „Davon durch den Speicher". */
  switchEur: number
  controlEur: number
  peakEur: number
  /** Speicher-Zahlen gegen den günstigsten Weg ohne Speicher — `null` ohne Pfadfelder im Ergebnis. */
  economics: StorageEconomics | null
}

/**
 * Die Bedingung des Kapitels und seine gerundeten Ersparnisanteile — geteilt mit der
 * Speicher-Hauptzahl (`headline-storage.ts`), die das Kapitel selbst nicht bauen darf: es liest
 * `hasAdviceChapter`, und das Vorschlags-Kapitel liest die Hauptzahl.
 */
export function annualScenarioSavingsOf(
  analysis: PdfReportInput['analysis'],
  pv: AnnualScenarioPvInput,
): AnnualScenarioSavings | null {
  const scenario = analysis.annualScenario
  // Auch ohne Börsenseite (Konditionen des dynamischen Tarifs fehlen) trägt der Blocker den Vergleich.
  const comparison = analysis.tariffOptimization?.monthlyComparison
  // Dieselbe Bedingung, an der der Wizard-Lauf die Jahresreihung festmacht (`shared`).
  if (!scenario || !annualBasisApplies(scenario, comparison, pv)) return null
  const { currentTariffEur, spotWithoutControlEur, controlledEur } = scenario.ways
  if (currentTariffEur === null || controlledEur === null) return null
  // Beim eigenen Vertrag zählt die Ersparnis ab dessen neuem Preis; seine Änderung ist keine Maßnahme.
  const referenceEur =
    (isOwnContract(analysis) ? scenario.ways.comparisonTariffEur : null) ?? currentTariffEur
  const recommended = analysis.perBattery.find((p) => p.battery.id === scenario.device?.batteryId)
  const economics = recommended ? storageEconomicsOf(analysis, recommended) : null
  if (economics?.path && economics.basis === 'annual') {
    return {
      scenario,
      currentTariffEur,
      spotWithoutControlEur,
      controlledEur,
      // Tarifwahl: vom heutigen Tarif auf den, auf dem der Speicher läuft.
      switchEur:
        economics.path.side === 'own'
          ? 0
          : euros(referenceEur - economics.path.costWithoutStorageEur),
      controlEur: economics.energyEur,
      peakEur: economics.peakEur,
      economics,
    }
  }
  return {
    scenario,
    currentTariffEur,
    spotWithoutControlEur,
    controlledEur,
    economics: null,
    switchEur: spotWithoutControlEur === null ? 0 : euros(referenceEur - spotWithoutControlEur),
    controlEur: euros((spotWithoutControlEur ?? currentTariffEur) - controlledEur),
    peakEur: peakEurOf(scenario.ways.peakShavingSavingEur),
  }
}

const peakEurOf = (peakShavingSavingEur: number): number => euros(Math.max(0, peakShavingSavingEur))

/** Die Speicher-Jahresersparnis des Kapitels: Ladesteuerung plus Spitzenkappung, je gerundet. */
function waysSavingEur(ways: AnnualScenarioWays): number | null {
  // Ohne Börsenseite misst sich die Ladesteuerung am eigenen Tarif ohne Speicher.
  const base = ways.spotWithoutControlEur ?? ways.currentTariffEur
  if (ways.controlledEur === null || base === null) return null
  return euros(base - ways.controlledEur) + peakEurOf(ways.peakShavingSavingEur)
}

/**
 * Jahres-Ersparnis eines Katalog-Geräts, gebildet wie die Hauptzahl (gerundeter Energie- plus
 * gerundeter Leistungs-Anteil). Für das Gerät des Kapitels aus `ways` — dieselbe Zahl wie dort.
 */
export function annualDeviceSavingEur(scenario: AnnualScenario, batteryId: string): number | null {
  if (batteryId === scenario.device?.batteryId) return waysSavingEur(scenario.ways)
  const device = scenario.devices?.find((d) => d.batteryId === batteryId)
  return device ? euros(device.energySavingPerYear) + peakEurOf(device.peakShavingSavingEur) : null
}

export function buildAnnualScenarioChapter(input: PdfReportInput): AnnualScenarioChapter | null {
  const analysis = input.analysis
  const savings = annualScenarioSavingsOf(analysis, input)
  if (!savings) return null
  const { scenario, currentTariffEur, spotWithoutControlEur, controlledEur } = savings
  // Ohne Börsenseite: kein Tarifwechsel, die Ladesteuerung wirkt im eigenen Tarif.
  const ownTariff = spotWithoutControlEur === null

  const days = scenario.measuredDays + scenario.projectedDays
  const measuredPercent = Math.round((scenario.measuredDays / days) * 100)
  const priceLabel = displayedPriceLabel(analysis)
  const tariffName = dynamicTariffOf(analysis).name
  // Läuft der Speicher im Festpreis, steht dieser Weg zusätzlich da; der Tarifwechsel meint dann ihn.
  const path = savings.economics?.path ?? null
  const fixed = path?.kind === 'fixed'
  const ownContract = isOwnContract(analysis)
  const switchTarget = path ? tariffSideName(analysis, path.side) : tariffName
  const comparisonCostEur =
    ownContract || (path && [path.side, path.best.side].includes('comparison'))
      ? scenario.ways.comparisonTariffEur
      : null
  const window = `${formatDate(scenario.windowFromDate)} bis ${formatDate(scenario.windowToDate)}`
  const ratesNote = scenario.ratesAsOf
    ? `Netzentgelte und Abgaben im Stand vom ${formatDate(scenario.ratesAsOf)}`
    : 'Netzentgelte und Abgaben zum jeweiligen Datum'

  /* Zeigen die Seiten davor für dieses Gerät schon die Jahreszahl, gibt es keine Abweichung zu erklären. */
  const recommended = recommendedEntryOf(analysis)
  const tierChange = tierChangesWithStorage(analysis.current, recommended)
  const noDeviation =
    recommended !== undefined && headlineStorageOf(analysis, recommended, input).basis === 'annual'

  const basis: ReportStatement = {
    id: 'annual_scenario_basis',
    title: 'Worauf diese Hochrechnung beruht',
    amount: null,
    rows: [],
    body:
      `Für ${scenario.measuredDays} von ${days} Tagen (${measuredPercent} %) liegen Messdaten vor. ` +
      `Die übrigen ${scenario.projectedDays} Tage haben wir ergänzt, indem wir Ihr gemessenes ` +
      'Verbrauchsmuster Woche für Woche rückwärts fortgeschrieben haben: jeder Tag bekommt den ' +
      'Verlauf desselben Wochentags, Feiertage sind nicht gesondert berücksichtigt. Gerechnet ist ' +
      `der Zeitraum ${window} ${ownTariff ? 'mit Ihrem heutigen Tarif' : 'mit den echten aWATTar-Börsenpreisen dieser Tage'}; ${ratesNote}.` +
      (noDeviation
        ? ''
        : ' Alle Zahlen auf den Seiten davor beruhen auf dem gemessenen Zeitraum — die Jahreszahlen ' +
          'stehen nur in diesem Kapitel.'),
  }

  const annualSwitch = annualSwitchOf(analysis, input)
  const switchNames = switchPlanNamesOf(analysis)
  const switchStatement = annualSwitch && annualSwitchStatementOf(annualSwitch, switchNames)
  const switchNotice = annualSwitch && annualSwitchNoticeOf(annualSwitch, switchNames)

  const costs: ReportStatement = {
    id: 'annual_scenario_costs',
    title: 'Ihre Stromkosten über ein Jahr',
    amount: null,
    rows: [
      { label: currentTariffLabel(false, ownContract), value: formatEur(currentTariffEur), tone: 'neutral' },
      ...(comparisonCostEur === null
        ? []
        : [
            {
              label: tariffSideName(analysis, 'comparison'),
              value: formatEur(comparisonCostEur),
              tone: 'neutral' as const,
            },
          ]),
      ...(spotWithoutControlEur === null
        ? [{ label: 'Ihr Tarif heute mit Speicher', value: formatEur(controlledEur), tone: 'neutral' as const }]
        : [
            { label: uncontrolledWayLabel(tariffName), value: formatEur(spotWithoutControlEur), tone: 'neutral' as const },
            { label: controlledWayLabel(tariffName), value: formatEur(controlledEur), tone: 'neutral' as const },
            ...(path && fixed
              ? [
                  {
                    label: comparisonStorageWayLabel(switchTarget, ownContract && path.side === 'comparison'),
                    value: formatEur(path.costWithoutStorageEur - savings.controlEur),
                    tone: 'neutral' as const,
                  },
                ]
              : []),
          ]),
    ],
    body: `Hochgerechnete Jahreskosten (${priceLabel}), gerechnet mit ${deviceRef(scenario)}.`,
    ...(switchNotice ? { notice: switchNotice } : {}),
  }

  const { switchEur, controlEur, peakEur } = savings
  const totalSavingEur = switchEur + controlEur + peakEur
  const toneOf = (eur: number): ReportRow['tone'] => (eur >= 0 ? 'positive' : 'warning')

  const rows: ReportRow[] = [
    ...(ownTariff || path?.side === 'own' || (ownContract && path?.side === 'comparison')
      ? []
      : [{ label: `Tarifwechsel zu ${switchTarget}`, value: formatEur(switchEur), tone: toneOf(switchEur) }]),
    {
      label: fixed ? 'Speicher im Festpreis' : 'Ladesteuerung des Speichers',
      value: formatEur(controlEur),
      tone: toneOf(controlEur),
    },
    ...(peakEur > 0
      ? [
          {
            label: `${tierChange ? 'Kappung und Stufenwechsel' : 'Spitzenkappung'} durch den Speicher (Obergrenze)`,
            value: formatEur(peakEur),
            tone: 'positive' as const,
          },
        ]
      : []),
    { label: 'Summe', value: formatEur(totalSavingEur), tone: toneOf(totalSavingEur), total: true },
  ]

  const assumption: ReportNotice = {
    id: 'annual_scenario_assumption',
    tone: 'neutral',
    title: 'Annahme',
    body: 'Diese Hochrechnung ist eine Annahme auf Grundlage Ihrer gemessenen Tage — keine Prognose und keine Zusage.',
    list: {
      label: null,
      items: [
        ...(peakEur > 0
          ? [
              'Die Spitzenkappung ist eine Obergrenze: sie setzt voraus, dass der Speicher jede ' +
                'Lastspitze rechtzeitig voll geladen erreicht.',
            ]
          : []),
        'Angenommen ist ein über das Jahr gleichbleibendes Verbrauchsmuster. Heizung, Lüftung, ' +
          'Kühlung oder Saisonbetrieb können die ergänzten Monate deutlich verändern.',
        `Die ${scenario.projectedDays} ergänzten Tage wurden nie gemessen.`,
      ],
    },
    hints: [],
  }

  const overview: ReportStatement = {
    id: ANNUAL_SAVINGS_STATEMENT_ID,
    title: 'Woher die Ersparnis kommt',
    amount: {
      value: formatEur(totalSavingEur),
      caption: `pro Jahr, geschätzt, ${priceLabel}`,
      tone: totalSavingEur >= 0 ? 'positive' : 'warning',
    },
    rows,
    body:
      `Gegenüber ${ownContract ? OWN_CONTRACT_NEW_PRICE_DATIVE : 'Ihrem heutigen Tarif'}, je Jahr. ` +
      (ownContract && comparisonCostEur !== null
        ? `${contractPriceNote(currentTariffEur - comparisonCostEur, 'pro Jahr')} `
        : '') +
      'Die Zeilen bauen aufeinander auf und dürfen hier ' +
      'zusammengezählt werden: alle drei beziehen sich auf dieselben 365 Tage.' +
      (savings.economics && Math.round(savings.economics.tariffGapEur) !== 0
        ? ` Der Speicher selbst bringt ${formatEur(savings.economics.savingPerYearEur)} pro Jahr ` +
          `${againstBestText(analysis, path)}; diese Zahl steht hinter Amortisation und Empfehlung.`
        : ''),
  }

  const hasAdvice = hasAdviceChapter(input)
  const elsewhere = hasAdvice ? `im Kapitel „${ADVICE_SECTION.title}"` : 'auf den Seiten davor'
  const deviation: ReportStatement = {
    id: 'annual_scenario_deviation',
    title: hasAdvice
      ? `Warum weicht die Speicher-Ersparnis hier von „${ADVICE_SECTION.title}" ab?`
      : 'Warum weicht die Speicher-Ersparnis hier ab?',
    amount: null,
    rows: [],
    body:
      `Die Ersparnis des Speichers ${elsewhere} ist aus dem gemessenen Zeitraum gleichmässig auf ` +
      'ein Jahr hochgerechnet. ' +
      (ownTariff
        ? 'Dieses Kapitel rechnet die ergänzten Monate dagegen mit ihrem fortgeschriebenen ' +
          'Verbrauchsmuster und den Sätzen Ihres heutigen Tarifs.'
        : 'Dieses Kapitel rechnet die ergänzten Monate dagegen mit den echten Börsenpreisen dieser ' +
          'Monate. Im Winter ist die Spanne zwischen günstigen und teuren Stunden meist kleiner — ' +
          'die Ladesteuerung bringt dort weniger als im Messzeitraum.'),
  }

  return {
    statements: [
      basis,
      costs,
      ...(switchStatement ? [switchStatement] : []),
      overview,
      ...(noDeviation ? [] : [deviation]),
    ],
    donut: buildSavingsDonut({ switchEur, controlEur, peakEur }, tierChange, fixed),
    assumption,
    totalSavingEur,
  }
}
