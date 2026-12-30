import {
  AWATTAR_BASE_FEE,
  AWATTAR_HOURLY_AT_DYNAMIC,
  controlValueOf,
  displayedPriceBasis,
  sumCovered,
  VAT_INCLUSIVE_LABEL,
  type AnalysisResult,
  type AnalysisSubsidyProgram,
  type AnalysisTaxAssumptions,
  type BatteryCandidate,
  type BatteryCatalogMeta,
  type BatteryNotice,
  type BatteryResultEntry,
  type BatteryRoiEntry,
  type BatteryRoiSummary,
  type BatteryTaxEffect,
  type LevyComponentLabel,
  type LoadProfile,
  type MonthlyCostComparison,
  type MonthlyTariffComparison,
  type PvStage,
  type RecommendationRationale,
} from 'shared'

import type { IfbEffect } from './ifb-effect'
import { OWN_CONTRACT_TODAY_LABEL } from './own-contract'
import { formatDateOnly, formatEur, formatKw, formatKwh1, formatPercent, formatYears } from './format'

/**
 * Report-Texte, die an MEHR ALS EINER Stelle stehen müssen (Delta 16a).
 *
 * Der Fahrplan-Vorbehalt (§6.2, Pflicht) steht an der Ersparnis-Aufschlüsselung und im
 * Methodik-Kapitel; zweimal ausgeschrieben liefen die Fassungen beim nächsten Umformulieren
 * auseinander. Das ist der einzige Grund für diese Datei; sie ist bewusst kein allgemeiner
 * „Textkatalog".
 */

/** Die Namen der verwendeten Abgabenposten als Aufzählung, mit grammatischer Zahl. */
export type LevyNames = { text: string; plural: boolean }

/**
 * Die Abgaben-Namen aus dem Ergebnis (`assumptions.levyComponents`), oder `null`, wenn es keine
 * trägt — dann bleibt jede Stelle bei ihrem bisherigen (österreichischen) Wortlaut. Nur Namen,
 * nie Sätze oder Beträge.
 */
export function levyNamesOf(
  assumptions: { levyComponents?: readonly LevyComponentLabel[] } | undefined,
): LevyNames | null {
  const labels = (assumptions?.levyComponents ?? []).map((c) => c.label)
  if (labels.length === 0) return null
  const text =
    labels.length === 1 ? labels[0]! : `${labels.slice(0, -1).join(', ')} und ${labels[labels.length - 1]}`
  return { text, plural: labels.length > 1 }
}

/** Die Seite „Abgaben" eines Blocker-Befunds; ohne Namen der bisherige Wortlaut. */
export function levySideLabel(names: LevyNames | null): string {
  return names
    ? `gesetzliche Abgaben (${names.text})`
    : 'gesetzliche Abgaben (Elektrizitätsabgabe, EAG, Gebrauchsabgabe)'
}

/** §3.7.1 — die Kennzeichnung jeder Zahl, deren Energie-Anteil aus weniger als 365 Tagen hochgerechnet ist. */
export const ANNUALIZED_LABEL = 'auf ein Jahr hochgerechnet'

export function isAnnualized(entry: Pick<BatteryResultEntry, 'annualizationFactor'>): boolean {
  return entry.annualizationFactor > 1
}

/** „pro Jahr", bei hochgerechneter Zahl mit Kennzeichnung. */
export function perYearText(entry: Pick<BatteryResultEntry, 'annualizationFactor'>): string {
  return isAnnualized(entry) ? `pro Jahr (${ANNUALIZED_LABEL})` : 'pro Jahr'
}

/**
 * Fehlen nur die Konditionen des dynamischen Tarifs, trägt der Blocker den Monatsvergleich OHNE
 * Börsenseite: „Ihr Tarif heute" vollständig, kein Tarifvergleich. Sonst `undefined`.
 */
export function ownTariffOnlyComparisonOf(
  analysis: Pick<AnalysisResult, 'tariffOptimization'>,
): MonthlyCostComparison | undefined {
  const status = analysis.tariffOptimization
  return status?.computable === false && status.side === 'dynamic_tariff'
    ? status.monthlyComparison
    : undefined
}

/** Nur der erste Satz — für die Vorderseite, deren Satz davor den heutigen Tarif schon nennt (zwei Zeilen Platz). */
export const NO_DYNAMIC_TARIFF_COMPARISON =
  'Ein Vergleich mit einem dynamischen Börsentarif ist nicht gerechnet.'

/** Der eine Hinweis eines Reports ohne dynamischen Tarif: was nicht gerechnet ist und womit stattdessen bewertet wird. */
export const NO_DYNAMIC_TARIFF_TERMS_NOTE = `${NO_DYNAMIC_TARIFF_COMPARISON} Ihre Stromkosten und der Speicher sind mit Ihrem heutigen Tarif bewertet.`

/** Zusatz im Hinweiskasten (PDF und Bildschirm), direkt hinter `NO_DYNAMIC_TARIFF_TERMS_NOTE`. */
export const OWN_TARIFF_FULL_PRICE_NOTE =
  'Angesetzt ist dabei der volle Preis: Arbeitspreis, Netzentgelte und Abgaben.'

/** §3.7 — ohne rechenbare Preisdaten ist der Energie-Anteil nur zum Arbeitspreis bewertet. */
export const ENERGY_PRICE_ONLY_NOTE =
  'Der Energie-Anteil ist nur mit Ihrem Arbeitspreis bewertet, ohne Netzentgelte und Abgaben auf ' +
  'die eingesparte Menge — für diesen Zeitraum liegen uns keine vollständigen Preisdaten vor. ' +
  'Mit ihnen fiele er in der Regel höher aus.'

export function hasEnergyPriceOnlyBasis(entry: Pick<BatteryResultEntry, 'energySavingBasis'>): boolean {
  return entry.energySavingBasis === 'energy_price_only'
}

/**
 * Der Wert der Ladesteuerung — EINE Zahl für Wege-Kapitel, Empfehlungskapitel und Bildschirmkarte:
 * die Differenz „aWATTar ohne Steuerung" − „aWATTar mit Ladesteuerung" über die gemessenen Tage.
 * Das ist exakt der gemessene Energie-Anteil des gezeigten Speichers (§3.7-Revision 25.09.2026).
 */
export type LoadControlValue = {
  overCoveredDaysEur: number
  coveredDays: number
  /** Auf ein Jahr hochgerechnet; `null`, wenn nichts hochgerechnet ist (dann gilt die Zahl oben). */
  annualizedEur: number | null
}

export function loadControlValueOf(
  entry: Pick<BatteryResultEntry, 'energySavingPerYear' | 'energySavingOverCoveredPeriod' | 'annualizationFactor' | 'coveredDays'>,
  comparison: MonthlyTariffComparison | undefined,
): LoadControlValue {
  const withBattery = comparison?.spotWithBatteryEur
  return {
    overCoveredDaysEur:
      comparison && withBattery
        ? controlValueOf({
            spotWithoutControlEur: sumCovered(comparison.spotWithoutControlEur),
            spotWithBatteryEur: sumCovered(withBattery),
          })
        : entry.energySavingOverCoveredPeriod,
    coveredDays: entry.coveredDays,
    annualizedEur: isAnnualized(entry) ? entry.energySavingPerYear : null,
  }
}

export type DispatchMethodInput = {
  analysis: Pick<AnalysisResult, 'tariffOptimization' | 'current' | 'assumptions'> &
    Partial<Pick<AnalysisResult, 'perBattery' | 'recommendation' | 'existingBatteryAnalysis'>>
  isStandardProfile: boolean
  /** Nur das Methodik-Kapitel nennt die Rückblick-Obergrenze der Ladesteuerung als Zahl. */
  withUpperBound: boolean
}

/** Beschriftung des Leistungs-Anteils bei Netzentgelt-Stufen — eine Zahl aus Leistung UND Stufe. */
export const NETWORK_TIER_SAVING_LABEL = 'Netzentgelt (Leistung und Stufe)'

/**
 * Wird der Leistungs-Anteil eines Geräts gezeigt? Ohne Stufen nur, wenn er positiv ist; mit
 * Netzentgelt-Stufen jeder Wert ≠ 0, auch negativ (er gehört dann zur Gesamtersparnis dazu).
 */
export function demandSavingShown(
  entry: Pick<BatteryResultEntry, 'leistungspreisSavingPerYear' | 'networkTier'>,
): boolean {
  return entry.networkTier
    ? entry.leistungspreisSavingPerYear !== 0
    : entry.leistungspreisSavingPerYear > 0
}

/** Beschriftung des Leistungs-Anteils eines Geräts: mit Stufen `NETWORK_TIER_SAVING_LABEL`. */
export function demandSavingLabel(
  entry: Pick<BatteryResultEntry, 'networkTier'>,
  plain: string,
): string {
  return entry.networkTier ? NETWORK_TIER_SAVING_LABEL : plain
}

/**
 * Hat der Anschluss einen leistungsabhängigen Netzentgelt-Bestandteil? Ein Satz mit abgerechnetem
 * Wert (Kosten > 0) oder Netzentgelt-Stufen — dort ist `leistungspreisCostPerYear` die
 * Stufenkorrektur und darf ≤ 0 sein. Die EINE Stelle dieser Bedingung im Report.
 */
export function hasDemandChargeComponent(
  current: Pick<AnalysisResult['current'], 'leistungspreisCostPerYear' | 'networkTier'>,
): boolean {
  return current.leistungspreisCostPerYear > 0 || current.networkTier !== undefined
}

/** Zusatz an Kosten, denen der Leistungsteil fehlt; leer, wo es keinen gibt. */
export function withoutPeakFeeSuffix(
  current: Pick<AnalysisResult['current'], 'leistungspreisCostPerYear' | 'networkTier'>,
): string {
  if (!hasDemandChargeComponent(current)) return ''
  return current.networkTier ? ', ohne Netzentgelt aus Leistung und Stufe' : ', ohne Spitzengebühr'
}

/**
 * Worauf der EINE Fahrplan beruht (§3.6/§3.7, Revisionen 25.09.2026) — Methodik-Kapitel (PDF und
 * Druck) und Ersparnis-Aufschlüsselung lesen denselben Wortlaut.
 */
export function dispatchMethodText({ analysis, isStandardProfile, withUpperBound }: DispatchMethodInput): string {
  const comparison =
    analysis.tariffOptimization?.computable === true ? analysis.tariffOptimization.monthlyComparison : undefined
  const ownTariffOnly = ownTariffOnlyComparisonOf(analysis) !== undefined
  // Läuft der empfohlene Speicher im Festpreis, plant er mit dessen Preisen; die Rückblick-Obergrenze gilt dem Börsentarif.
  const fixed =
    analysis.existingBatteryAnalysis == null &&
    analysis.perBattery?.find((e) => e.battery.id === analysis.recommendation?.batteryId)
      ?.storagePath === 'fixed'
  const plan =
    analysis.tariffOptimization?.computable !== true && !ownTariffOnly
      ? 'Ohne Börsenpreise gibt es keinen Tagesplan: der Speicher lädt aus PV-Überschuss und im ' +
        'günstigen Tarif-Fenster und entscheidet dabei nur mit dem, was bis zu diesem Zeitpunkt ' +
        'bekannt ist.'
      : isStandardProfile
        ? 'Ihr Verbrauch ist ein Standardprofil aus Ihrem Jahresverbrauch; der Speicher plant jeden ' +
          'Tag mit genau diesem Profil, es ist zugleich Erwartung und gerechneter Verbrauch.'
        : ownTariffOnly
          ? 'Der Speicher plant jeden Tag am Vorabend: mit den Preisen Ihres heutigen Tarifs und ' +
            'einer Verbrauchserwartung aus Ihren eigenen früheren Messwerten, nicht mit dem ' +
            'tatsächlichen Verbrauch des Tages. Ausgeführt wird dieser Plan auf Ihrem echten ' +
            'Lastgang; Ersparnis, Amortisation und die Reihung der Geräte stammen aus genau diesem ' +
            'Fahrplan.'
          : `Der Speicher plant jeden Tag am Vorabend: mit den ${fixed ? 'Preisen seines Tarifs' : 'dann bekannten Börsenpreisen'} und einer ` +
            'Verbrauchserwartung aus Ihren eigenen früheren Messwerten, nicht mit dem tatsächlichen ' +
            'Verbrauch des Tages. Ausgeführt wird dieser Plan auf Ihrem echten Lastgang; Ersparnis, ' +
            'Amortisation und die Reihung der Geräte stammen aus genau diesem Fahrplan.'
  const peak = hasDemandChargeComponent(analysis.current)
    ? ' Anders die Spitzenkappung: Kappschwelle und Reserve für die Spitzen sind aus dem ganzen ' +
      'Zeitraum bestimmt, also mit dem Wissen, wann die Spitzen kommen. Der Leistungs-Anteil ' +
      'der Ersparnis ist deshalb eine Obergrenze.'
    : ''
  const hindsight = comparison?.spotWithBatteryHindsightEur
  const upperBoundEur =
    comparison && hindsight
      ? controlValueOf({
          spotWithoutControlEur: sumCovered(comparison.spotWithoutControlEur),
          spotWithBatteryEur: sumCovered(hindsight),
        })
      : null
  // Im Modus `measured_peaks` ist die Obergrenze ein Optimum, sonst derselbe Planer mit echten Werten.
  const upperBoundBasis =
    analysis.assumptions.estimatedPvPeakMode === 'measured_peaks'
      ? 'Bei bestmöglicher Steuerung mit voller Kenntnis des ganzen Zeitraums'
      : 'Mit vollem Rückblick auf Ihren tatsächlichen Verbrauch'
  const upperBound =
    withUpperBound && !fixed && comparison && upperBoundEur !== null
      ? ` ${upperBoundBasis} wäre die Ladesteuerung über die ` +
        `${comparison.fixedCosts.coveredDays} gemessenen Tage höchstens ${formatEur(upperBoundEur)} ` +
        'wert gewesen — die Obergrenze dieser Rechnung, nicht ihr Ergebnis.'
      : ''
  return plan + peak + upperBound
}

/**
 * Wessen Speicher die dritte Reihe des Monatsvergleichs fährt — Dativ, für „aWATTar mit …".
 *
 * ⚠ Seit D7 entsteht diese Reihe auch OHNE Bestandsanlage, aus dem Dispatch der empfohlenen
 * Katalog-Batterie (`compute-analysis.ts`). „Ihrem Speicher" wäre dort eine Behauptung über ein
 * Gerät, das der Kunde nicht besitzt. Die Fallunterscheidung ist dieselbe wie bei der Kapp-Linie
 * (`report.tsx`, `pdf-report/recommendation.ts`); der Wortlaut steht hier, damit die Stellen, die
 * sie treffen, nicht auseinanderlaufen.
 */
export function monthlyBatteryRef(isExisting: boolean): string {
  return isExisting ? 'Ihrem Speicher' : 'der empfohlenen Batterie'
}

/**
 * Wie die Reihe/der Weg „aWATTar, gesteuert" ÜBERALL heisst, wo sie BESCHRIFTET wird —
 * Balkenlabel, Legende, Tabellenzeile, Absatzüberschrift.
 *
 * ── ⚠ EIN NAME, WEIL ES EINE SACHE IST ────────────────────────────────────────────────────────
 * Bis zum 21.09.2026 stand hier `aWATTar mit ${monthlyBatteryRef(isExisting)}` — gerendert also
 * „aWATTar mit" plus Possessivum („Ihrem Speicher" bzw. „der empfohlenen Batterie"), und im
 * Monatsvergleich zusätzlich mit dem Anhang „(Ladung optimiert)". Derselbe Gegenstand trug damit
 * im selben Dokument bis zu drei Beschriftungen, und im Wege-Kapitel las sich die Achse anders als
 * die Überschrift darunter.
 *
 * ⚠ Der Wortlaut ist DER DES ZIELBILDS: `Urbanz_Wirtschaftlichkeitsanalyse V2.pdf`, Seite 5,
 * „Weg 3 — aWATTar mit Ladesteuerung". Er nennt bewusst kein Gerät — wessen Speicher gesteuert
 * wird, sagt der Fliesstext daneben (`monthlyBatteryRef`), wo ein Satz den Dativ auch tragen kann.
 * Eine Beschriftung ohne Possessivum ist ausserdem in BEIDEN Fällen richtig (Bestandsanlage wie
 * empfohlene Batterie) und braucht die Fallunterscheidung gar nicht erst.
 */
export const CONTROLLED_WAY_LABEL = 'aWATTar mit Ladesteuerung'

/** Weg 4 mit dem Namen des dynamischen Tarifs (`dynamicTariffOf`); `CONTROLLED_WAY_LABEL` ist der Fallback. */
export function controlledWayLabel(name: string): string {
  return `${name} mit Ladesteuerung`
}

/**
 * Die gerechneten Kosten enthalten schon die geschätzte Erzeugung einer geplanten PV — „heute" zahlt
 * der Kunde noch ohne sie. Bei bestehender Anlage (Standardprofil minus Schätzung) bleibt „heute" richtig.
 */
export function costsIncludePlannedPv(input: {
  loadProfile: Pick<LoadProfile, 'pvSource'>
  pvStage?: PvStage
}): boolean {
  return input.loadProfile.pvSource === 'estimated' && input.pvStage !== 'existing'
}

/**
 * Name der Bezugsgrösse „heutiger Vertrag" — mit abgezogener geplanter PV ist es nicht „heute". Beim
 * eigenen Vertrag mit neuem Preis sagt die Überschrift daneben, dass die PV enthalten ist.
 */
export function currentTariffLabel(plannedPv: boolean, ownContract = false): string {
  if (ownContract) return OWN_CONTRACT_TODAY_LABEL
  return plannedPv ? 'Ihr Tarif mit der geplanten PV' : 'Ihr Tarif heute'
}

/** Titel des Monatsvergleichs am Bildschirm; zwei Karten zitieren ihn. Mit gewähltem Stand ist „jetzt" gerechnet, nicht gezahlt. */
export function monthlyComparisonTitle(
  tariffName: string,
  plannedPv: boolean,
  ratesAsOfDate: string | null = null,
): string {
  return plannedPv
    ? `Mit der geplanten PV: Ihr Tarif vs. ${tariffName}`
    : ratesAsOfDate
      ? `Das hätten Sie gezahlt (Tarifstand ${ratesAsOfDate}) vs. mit ${tariffName}`
      : `Das zahlen Sie jetzt vs. mit ${tariffName}`
}

/** Weg 3 mit dem Namen des dynamischen Tarifs. */
export function uncontrolledWayLabel(name: string): string {
  return `${name} ohne Steuerung`
}

/** Name und Konditionen (netto) des dynamischen Tarifs, wie der Report sie nennt. */
export type DynamicTariffView = { name: string; markupCtPerKwh: number; baseFeeEurPerMonth: number }

/** Was der Report ohne `assumptions.dynamicTariff` nennt (Ergebnisse vor Fassung 20). */
export const FALLBACK_DYNAMIC_TARIFF: DynamicTariffView = {
  name: AWATTAR_BASE_FEE.supplier,
  markupCtPerKwh: AWATTAR_HOURLY_AT_DYNAMIC.markupCtPerKwh,
  baseFeeEurPerMonth: AWATTAR_BASE_FEE.eurPerMonth,
}

/** Der dynamische Tarif aus dem Ergebnis; fehlt das Feld, der bisherige feste Wortlaut. */
export function dynamicTariffOf(
  analysis: { assumptions: Pick<AnalysisResult['assumptions'], 'dynamicTariff'> } | null | undefined,
): DynamicTariffView {
  return analysis?.assumptions.dynamicTariff ?? FALLBACK_DYNAMIC_TARIFF
}

/**
 * K3d — Herkunft des angezeigten Wirkungsgrads eines Katalog-Geräts, am Bildschirm-Druck und im
 * PDF gleich. `null`, wo die Herkunft nicht vermerkt ist: dann steht der Wert ohne Zusatz.
 */
export function rteSourceNote(rteSource: string | null | undefined): string | null {
  if (rteSource === 'datenblatt') return 'laut Datenblatt'
  if (rteSource === 'annahme') return 'angenommen'
  return null
}

/**
 * H3 — der USt-Zusatz am Bildschirm, abgelesen an den gezeigten Zahlen (`analysisForDisplay`):
 * Privatkunden sehen „inkl. 20 % USt", Betriebe unverändert „exkl. MwSt.".
 */
export function vatNote(view: object | null | undefined): string {
  return displayedPriceBasis(view) === 'gross' ? VAT_INCLUSIVE_LABEL : 'exkl. MwSt.'
}

/**
 * Ein §3.8-Hinweis als Satz (Karte, PDF, CSV). Die Beträge kommen aus dem Ergebnis in der
 * Anzeigebasis — bei `heim` also brutto, passend zu den Investitionszeilen daneben.
 */
export function batteryNoticeText(notice: BatteryNotice): string {
  switch (notice.code) {
    case 'foundation_required':
      return `Betonsockel nötig (+${formatEur(notice.foundationCost)}).`
    case 'separate_inverter':
      return `Separater Wechselrichter nötig (+${formatEur(notice.extraInverterCost)}).`
    case 'power_limited':
      return (
        `Leistung des Kandidaten reicht nicht für alle Spitzen (${formatKw(notice.maxPowerKw)} maximale ` +
        'Lade-/Entladeleistung) — die Kappung ist leistungs-, nicht energiebegrenzt.'
      )
  }
}

/** Alle Hinweise eines Eintrags in der bisherigen Reihenfolge: Ersparnisrechnung, dann §3.8. */
export function batteryNoteTexts(entry: { warnings: string[]; notices?: BatteryNotice[] }): string[] {
  // `?? []`: Ergebnisse von vor der Umstellung (Fassung ≤ 10) tragen noch keine `notices`.
  return [...entry.warnings, ...(entry.notices ?? []).map(batteryNoticeText)]
}

/**
 * Das Katalog-Gerät hinter der Speicherreihe des Monatsvergleichs — `undefined` beim
 * Bestandsspeicher (bezahlt, keine Investition) und ohne Kandidaten.
 */
export function catalogStorageEntry(
  analysis: Pick<AnalysisResult, 'perBattery' | 'recommendation' | 'existingBatteryAnalysis'>,
): BatteryRoiEntry | undefined {
  if (analysis.existingBatteryAnalysis) return undefined
  const id = analysis.recommendation?.batteryId
  return analysis.perBattery.find((p) => p.battery.id === id) ?? analysis.perBattery[0]
}

/** Rechnet sich das Gerät im Betrachtungszeitraum? Dieselbe Schwelle wie Gerätetabelle und Engine-Reihung. */
export function storagePaysOff(entry: Pick<BatteryRoiEntry, 'netSavingOverHorizon'>): boolean {
  return entry.netSavingOverHorizon > 0
}

/** Das Speicher-Urteil — wortgleich überall, wo ein Betrag „mit Speicher" steht. */
export function storageJudgementText(
  entry: Pick<BatteryRoiEntry, 'netSavingOverHorizon'>,
  horizonYears: number,
): string {
  return `Im Betrachtungszeitraum von ${horizonYears} Jahren rechnet er sich damit${storagePaysOff(entry) ? '' : ' nicht'}.`
}

/**
 * Eine Förderung ist eingetragen (Tarif-Station bzw. Annahmen-Panel) — Amortisation und „Netto über
 * N Jahre" rechnen dann schon mit der Investition nach Förderung (`roi.ts`).
 */
export function hasEnteredSubsidy(entry: Pick<BatteryRoiSummary, 'subsidyAmount'>): boolean {
  return entry.subsidyAmount > 0
}

type SubsidyEntry = Pick<BatteryRoiSummary, 'totalInvestment' | 'subsidyAmount' | 'subsidyProgramAmounts'>

/** Eine Förderzeile, wie sie im Report steht: Betrag in GANZEN Euro, positiv. */
export type SubsidyLine = { label: string; amountEur: number }

/**
 * Investition, Förderzeilen und Nettoinvestition, wie sie angezeigt werden — in ganzen Euro und so,
 * dass angezeigte Investition − angezeigte Förderung = angezeigte Nettoinvestition exakt gilt.
 * Ergeben die Programme gerundet mehr als die Investition, steht die Kürzung in `capEur`.
 */
export function displayedInvestmentOf(
  entry: SubsidyEntry,
  programs?: readonly AnalysisSubsidyProgram[],
): { investmentEur: number; lines: SubsidyLine[]; capEur: number; subsidyEur: number; netEur: number } {
  const investmentEur = Math.round(entry.totalInvestment)
  const lines: SubsidyLine[] = !hasEnteredSubsidy(entry)
    ? []
    : entry.subsidyProgramAmounts !== undefined
      ? entry.subsidyProgramAmounts.map((amount, i) => ({
          label: subsidyProgramLabel(programs?.[i], i),
          amountEur: Math.round(amount),
        }))
      : [{ label: SUBSIDY_ROW_LABEL, amountEur: Math.round(entry.subsidyAmount) }]
  const linesEur = lines.reduce((sum, line) => sum + line.amountEur, 0)
  const subsidyEur = Math.min(linesEur, investmentEur)
  return { investmentEur, lines, capEur: linesEur - subsidyEur, subsidyEur, netEur: investmentEur - subsidyEur }
}

/** Investition nach der eingetragenen Förderung, in ganzen Euro wie angezeigt — ohne Steuervorteil. */
export function investmentAfterSubsidy(entry: SubsidyEntry): number {
  return displayedInvestmentOf(entry).netEur
}

/** „Wiener Landesförderung (150 €/kWh, max. 10 kWh, max. 30 %)" — ohne Bezeichnung „Förderprogramm 1 (…)". */
export function subsidyProgramLabel(program: AnalysisSubsidyProgram | undefined, index: number): string {
  const name = program?.label ?? `Förderprogramm ${index + 1}`
  if (program === undefined) return name
  const parts = [
    `${new Intl.NumberFormat('de-AT', { maximumFractionDigits: 2 }).format(program.eurPerKwh)} €/kWh`,
    ...(program.maxKwh === null ? [] : [`max. ${formatKwh1(program.maxKwh)}`]),
    ...(program.maxPercent === null ? [] : [`max. ${formatPercent(program.maxPercent)}`]),
  ]
  return `${name} (${parts.join(', ')})`
}

export const SUBSIDY_ROW_LABEL = 'Förderung (von Ihnen eingetragen)'
export const SUBSIDY_CAP_LABEL = 'Begrenzt auf die Investition'
export const NET_INVESTMENT_AFTER_SUBSIDY_LABEL = 'Nettoinvestition nach Förderung'
export const SUBSIDY_NOTE =
  'Nettoinvestition nach einer von Ihnen eingetragenen Förderung — keine geprüfte Zusage.'
export const SUBSIDY_PROGRAMS_NOTE =
  'Voraussetzungen und Kombinierbarkeit der Programme bitte beim Fördergeber prüfen.'

/** Der Förderhinweis — mit Programmen „€ pro kWh" um den Prüfhinweis zu den Programmen ergänzt. */
export function subsidyNoteOf(programs: readonly AnalysisSubsidyProgram[] | undefined): string {
  return programs?.length ? `${SUBSIDY_NOTE} ${SUBSIDY_PROGRAMS_NOTE}` : SUBSIDY_NOTE
}

export const TAX_EFFECT_TITLE = 'Steuerliche Wirkung (Richtwert)'
export const TAX_EFFECT_NOTE =
  'Richtwert auf Basis Ihrer Angaben — keine Steuerberatung. Die Einsparungen erhöhen den ' +
  'steuerpflichtigen Gewinn und sind berücksichtigt.'

/** Jahresangabe der IFB-Wirkung mit Einzahl bei genau 1,0 — bewusst nicht in `formatYears`, das überall „Jahre" sagt. */
function ifbYearsPhrase(years: number): string {
  return Math.round(years * 10) / 10 === 1 ? '1 Jahr' : formatYears(years)
}

/** Der Hinweistext unter dem Steuerblock — ist die Nach-Steuer-Amortisation länger als die vor Steuern, erklärt er das. */
export function taxEffectNoteOf(ifb: IfbEffect | null | undefined): string {
  if (!ifb?.taxedLonger) return TAX_EFFECT_NOTE
  const head = 'Richtwert, keine Steuerberatung. Die Ersparnis ist steuerpflichtig und berücksichtigt, deshalb dauert die Amortisation nach Steuern länger'
  return ifb.deltaYears === null
    ? `${head}.`
    : `${head}; der Investitionsfreibetrag verkürzt sie um ${ifbYearsPhrase(ifb.deltaYears)}.`
}

export type TaxEffectLine = { label: string; value: string; total?: boolean; negative?: boolean }

/** Die Zeilen des Steuerblocks — getrennt von Förderung und Investition, PDF und Bildschirm gleich; die IFB-Verkürzung steht im Wert der IFB-Zeile. */
export function taxEffectLines(
  effect: BatteryTaxEffect,
  tax: AnalysisTaxAssumptions,
  horizonYears: number,
  ifb?: IfbEffect | null,
): TaxEffectLine[] {
  return [
    ...(tax.investitionsfreibetragPercent === null
      ? []
      : [
          {
            label: 'Investitionsfreibetrag, einmalig',
            value:
              formatEur(effect.ifbEffect) +
              (ifb?.deltaYears == null ? '' : ` · Amortisation ${ifbYearsPhrase(ifb.deltaYears)} kürzer`),
          },
        ]),
    ...(tax.depreciationYears === null
      ? []
      : [
          {
            label: `Steuerersparnis durch Abschreibung, über ${tax.depreciationYears} Jahre`,
            value: `${formatEur(effect.annualDepreciationEffect)} / Jahr`,
          },
        ]),
    { label: 'Amortisation nach Steuern', value: formatYears(effect.amortizationYearsAfterTax) },
    {
      label: `Netto nach Steuern über ${horizonYears} Jahre`,
      value: formatEur(effect.netSavingOverHorizonAfterTax),
      total: true,
      negative: effect.netSavingOverHorizonAfterTax < 0,
    },
  ]
}

/** Die Steuerangaben als Annahmen-Zeilen — nur, wo sie gerechnet sind. */
export function taxAssumptionLines(tax: AnalysisTaxAssumptions): { label: string; value: string }[] {
  return [
    { label: 'Steuersatz', value: formatPercent(tax.taxRatePercent) },
    ...(tax.investitionsfreibetragPercent === null
      ? []
      : [{ label: 'Investitionsfreibetrag', value: formatPercent(tax.investitionsfreibetragPercent) }]),
    ...(tax.depreciationYears === null
      ? []
      : [{ label: 'Abschreibungsdauer', value: `${tax.depreciationYears} Jahre` }]),
  ]
}

/** „Investition € X" bzw. „Investition € X, nach Förderung € Y". */
export function investmentText(entry: SubsidyEntry): string {
  return (
    `Investition ${formatEur(entry.totalInvestment)}` +
    (hasEnteredSubsidy(entry) ? `, nach Förderung ${formatEur(investmentAfterSubsidy(entry))}` : '')
  )
}

/** Gerät, Investition und Urteil in einer Zeile — für Kopfzahlen und Diagramm-Legenden. */
export function storageInvestmentNote(entry: BatteryRoiEntry, horizonYears: number): string {
  return (
    `Speicher: ${entry.battery.name}, ${investmentText(entry)}. ` +
    storageJudgementText(entry, horizonYears)
  )
}

/** Die Zeile zur Speicherreihe eines Ergebnisses — `null` beim Bestandsspeicher und ohne Kandidaten. */
export function catalogStorageNote(
  analysis: Pick<AnalysisResult, 'perBattery' | 'recommendation' | 'existingBatteryAnalysis' | 'assumptions'>,
): string | null {
  const entry = catalogStorageEntry(analysis)
  if (!entry) return null
  const note = storageInvestmentNote(entry, analysis.assumptions.horizonYears)
  // Neben Börsentarif-Kosten gezeigt: das Urteil gilt dem Speicher im Festpreis, nicht diesem Weg.
  return entry.storagePath === 'fixed' ? `${note} Das gilt im Festpreis, nicht am Börsenpreis.` : note
}

/**
 * Der Satz zur Empfehlung, aus den Werten der Engine; `annualized` = Energie-Anteil hochgerechnet,
 * `subsidized` = Amortisation und Netto enthalten eine eingetragene Förderung.
 */
export function recommendationRationaleText(
  batteryName: string,
  r: RecommendationRationale,
  annualized = false,
  subsidized = false,
  /** `againstBestText` — leer, wo der bisherige Wortlaut gilt. */
  against = '',
): string {
  const amortization = Number.isFinite(r.amortizationYears)
    ? `nach ${new Intl.NumberFormat('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(r.amortizationYears)} Jahren`
    : 'innerhalb des Betrachtungszeitraums nicht'
  return (
    `${batteryName} spart voraussichtlich ${formatEur(r.totalSavingPerYear)} ` +
    `${annualized ? `pro Jahr (${ANNUALIZED_LABEL})` : 'pro Jahr'}${against && ` ${against}`} und ` +
    `amortisiert sich ${subsidized ? 'mit der von Ihnen eingetragenen Förderung ' : ''}${amortization} — ` +
    `Netto-Ersparnis über ${r.horizonYears} Jahre: ` +
    `${formatEur(r.netSavingOverHorizon)}.`
  )
}

/** Statt eines Heimspeichers ohne jede Ersparnis (∞ Amortisation), s. `dynamicTariffHintKind`. */
export const DYNAMIC_TARIFF_HINT =
  'Ein Speicher lohnt sich für Haushalte nur mit einem dynamischen Tarif (Börsenpreis). ' +
  'Aktivieren Sie den Börsenpreis-Vergleich, um die Wirkung zu sehen.'

/** Derselbe Befund, wenn der Vergleich angefordert war, aber nicht gerechnet werden konnte. */
export const DYNAMIC_TARIFF_HINT_NOT_COMPUTABLE =
  'Ein Speicher lohnt sich für Haushalte nur mit einem dynamischen Tarif (Börsenpreis). ' +
  'Der Börsenpreis-Vergleich ließ sich für Ihre Angaben nicht rechnen — die Gründe stehen im ' +
  'Abschnitt „Vergleich mit Börsen-Strompreisen".'

export type DynamicTariffHintKind = 'not_requested' | 'not_computable'

/**
 * Heimspeicher, kein berechneter Börsenpreis-Vergleich (nicht angefordert ODER angefordert und
 * nicht berechenbar) und kein Kandidat spart etwas → Hinweis statt der ganzen Speicher-Strecke.
 * Mit eigenem Speicher bleibt dessen Karte stehen. `null` = kein Hinweis.
 */
export function dynamicTariffHintKind(
  analysis: Pick<AnalysisResult, 'perBattery' | 'recommendation' | 'tariffOptimization' | 'existingBatteryAnalysis'>,
): DynamicTariffHintKind | null {
  const kind =
    analysis.tariffOptimization === undefined
      ? 'not_requested'
      : analysis.tariffOptimization.computable === false
        ? 'not_computable'
        : null
  if (
    kind === null ||
    analysis.recommendation == null ||
    analysis.existingBatteryAnalysis != null ||
    analysis.perBattery.length === 0 ||
    !analysis.perBattery.every((e) => e.battery.class === 'residential' && e.totalSavingPerYear === 0)
  ) {
    return null
  }
  return kind
}

export function dynamicTariffHintText(kind: DynamicTariffHintKind): string {
  return kind === 'not_requested' ? DYNAMIC_TARIFF_HINT : DYNAMIC_TARIFF_HINT_NOT_COMPUTABLE
}

/** K4 — die Investitionszeile der Pauschale, wortgleich in Karte und PDF. */
export const INSTALLATION_ROW_LABEL = 'Installationspauschale (Richtwert)'

/** K4 — „, exkl. Installation" nur an einem Gerät, das keine Pauschale trägt. */
export function installationExclusionSuffix(battery: Pick<BatteryCandidate, 'installationCost'>): string {
  return battery.installationCost == null ? ', exkl. Installation' : ''
}

/** K4 — der Satz zur Pauschale samt Preisstand; leer ohne Pauschale. */
export function installationPriceText(
  battery: Pick<BatteryCandidate, 'installationCost'>,
  meta: Pick<BatteryCatalogMeta, 'installationPriceAsOf'> | undefined,
): string {
  if (battery.installationCost == null) return ''
  const asOf = meta?.installationPriceAsOf
  return ` ${INSTALLATION_ROW_LABEL}${asOf ? `, Preisstand ${formatDateOnly(asOf)}` : ''}.`
}

/** K4 — die benannte Einschränkung, wenn Kandidaten gemischt mit und ohne Installation gerechnet sind. */
export function installationPartialText(
  analysis: Pick<AnalysisResult, 'installationCoverage' | 'perBattery'>,
): string | null {
  const ids = analysis.installationCoverage?.withoutInstallation
  if (!ids?.length) return null
  const names = ids.map((id) => analysis.perBattery.find((p) => p.battery.id === id)?.battery.name ?? id)
  const listed = names.length > 3 ? `${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere` : names.join(', ')
  return (
    `Nicht alle verglichenen Geräte tragen eine Installationspauschale: bei ${listed} ist die ` +
    'Investition ohne Installation gerechnet. Diese Geräte erscheinen in der Reihung deshalb günstiger, ' +
    'als sie sind.'
  )
}
