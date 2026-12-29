import { displayedPriceBasis, displayedPriceLabel, effectiveBillingModel } from 'shared'
import type {
  BatteryCatalogMeta,
  BatteryResultEntry,
  BatteryRoiEntry,
  BillingModel,
  LoadProfile,
} from 'shared'

import { ratesAsOfDateText, ratesAsOfShortSentence } from '@/lib/rates-as-of-copy'
import {
  formatDateOnly,
  formatEur,
  formatEur2,
  formatKw,
  formatKwh1,
  formatPercent,
  formatYears,
} from '@/lib/format'
import { capPeriodsOf } from '@/lib/cap-periods'
import {
  ANNUALIZED_LABEL,
  batteryNoteTexts,
  controlledWayLabel,
  dynamicTariffOf,
  uncontrolledWayLabel,
  demandSavingShown,
  hasDemandChargeComponent,
  dynamicTariffHintKind,
  dynamicTariffHintText,
  ENERGY_PRICE_ONLY_NOTE,
  hasEnergyPriceOnlyBasis,
  hasEnteredSubsidy,
  INSTALLATION_ROW_LABEL,
  installationExclusionSuffix,
  installationPartialText,
  installationPriceText,
  investmentAfterSubsidy,
  isAnnualized,
  loadControlValueOf,
  perYearText,
  subsidyNoteOf,
  type DynamicTariffHintKind,
} from '@/lib/report-copy'
import {
  fixedStorageNote,
  fixedStorageTariffName,
  isPlainDynamic,
  tariffSideName,
  tariffSideSubject,
} from '@/lib/storage-economics'
import { billedKwPerYear } from './basis'
import {
  netOverHorizonRow,
  subsidyRows,
  taxEffectBlock,
  totalInvestmentRow,
} from './investment-rows'
import { hasNegativeAddonVerdict, noCatalogDevicePaysOff } from './comparison'
import type { ReportBuildContext } from './context'
import { block, ref, t, REF_SECTION } from './report-text'
import type { ReportNotice, ReportPoint, ReportRow, ReportStatement } from './statement'
import { primaryEntryOf, recommendedEntryOf } from './summary'
import type { AnnualScenarioPvInput } from './annual-scenario'
import { headlineLoadControlEur, headlineStorageOf, ifbEffectForHeadline, taxEffectOf } from './headline-storage'
import { plannedPvYearOf } from './planned-pv'
import type { PdfReportAnalysis } from './types'

/**
 * B23c-2 — das Kapitel „Empfehlung und Wirtschaftlichkeit": welches Gerät, was es kostet, und woher der
 * Wert der Ladesteuerung kommt.
 *
 * ⚠ DAS LASTGANG-BILD IST HIER RAUS und steht als eigenes Kapitel davor (`LOAD_SECTION`). Nur die
 * reinen BILD-Aussagen (gestrichelte Kapp-Linie, markierte Spitzen) sind nicht zurückgekommen —
 * dafür fehlt hier das Bild. Die Kapp-Schwelle und der abgerechnete Leistungswert vorher → nachher
 * hingen nie am Bild und stehen als Zeilen wieder in der Aufschlüsselung (`capRows`).
 *
 * ── ⚠ DIESE DATEI DARF WEDER `@react-pdf/renderer` NOCH RECHARTS ANFASSEN ──────────────────────
 * Sie ist die Ableitung, nicht die Darstellung — derselbe Zuschnitt wie `summary.ts` und
 * `derive.ts`, und aus demselben Grund: die Entscheidung „welche Aussage bleibt bei welchem
 * fehlenden Wert aus" muss lesbar sein, ohne sie aus JSX herauszuklauben. Gerendert wird in
 * `document.tsx`, das Chart-Bild entsteht in `charts.tsx`.
 *
 * ── ⚠ DIESELBE REGEL WIE IN B23c-1: KEINE AUSSAGE OHNE RECHNUNG (D12) ─────────────────────────
 * Fehlt die Grundlage, fehlt die AUSSAGE — nicht ein Strich, nicht eine 0. Konkret:
 *   • die **Kapp-Zeilen** entfallen, wenn der Speicher den abgerechneten Leistungswert nicht senkt
 *     (`static` kappt nicht, ein Anschluss ohne Leistungspreis hat den Posten gar nicht — Delta 3).
 *   • die **Ladesteuerungs-Aussage** entfällt vollständig bei
 *     `tariffOptimization?.computable !== true` (Delta 15 Regel C).
 *
 * ── ⚠ DIE LADESTEUERUNGS-AUSSAGE TRÄGT SEIT DEM ZUSAMMENFASSUNGS-UMBAU WIEDER IHRE KOPFZAHL ───
 * Sie hatte bis dahin bewusst keine: der Betrag stand bit-identisch auf der Kernergebnis-Seite, und
 * zwei gleich grosse Beträge unter zwei ähnlichen Überschriften laden dazu ein, sie zu addieren.
 * Jene Seite trägt seit dem Umbau nur noch EINE Ersparnis-Aussage, und zwar als Spanne über die
 * Tarifwege (Ein-Spanne-Regel D8) — der Ladesteuerungs-Betrag steht dort nicht mehr. Ohne Kopfzahl
 * erklärte dieser Abschnitt danach die Herkunft einer Zahl, die im ganzen Dokument nicht vorkommt.
 *
 * Was hier NEU bleibt, ist die Kaufentscheidung (Investition, Amortisation, Netto über den
 * Horizont, die §3.8-Warnungen). Die Empfehlungs-Aussage steht in BEIDEN Fällen, im Bestandsfall in
 * der Rahmung des Bildschirm-Reports („Falls Sie stattdessen neu kaufen würden").
 */

/** Was das Kapitel hergibt. Jedes `null` heisst: diese Aussage entsteht in diesem Fall nicht. */
export type RecommendationChapter = {
  /**
   * Die Kaufaussage. `null` nur bei leerem Katalog — ein Zustand, den der heutige Katalog nicht
   * herstellt; behandelt, weil ein Kapitel, das dann eine Ausnahme wirft, den ganzen Report kostet.
   */
  recommendation: ReportStatement | null
  /** Woher der Wert der Ladesteuerung kommt. `null` = Hebel nicht berechenbar oder nicht gefragt. */
  loadControl: ReportStatement | null
}

function neutralRow(label: string, value: string): ReportRow {
  return { label, value, tone: 'neutral' }
}

/** Der Teil des Lastgangs, aus dem sich die belegten Monate ablesen lassen. */
export type RecommendationLoadProfile = Pick<LoadProfile, 'readings' | 'timezoneMeta'>

/**
 * Die endlichen Kapp-Schwellen der BELEGTEN Perioden — `Infinity` heisst „diese Periode wird nicht
 * gekappt", ein Monat ohne Messwert trägt in `capKwByPeriod` eine 0 (`simulate.ts`). „Belegt" wie im
 * Lastgang-Chart (`buildCapSegments`): lokaler Monat mit mindestens einem Messwert.
 */
function coveredFiniteCaps(
  entry: BatteryResultEntry,
  billingModel: BillingModel,
  loadProfile: RecommendationLoadProfile,
): number[] {
  const { capKw, slotOf } = capPeriodsOf(
    entry.dispatchTrace,
    billingModel,
    loadProfile.timezoneMeta,
  )
  const covered = new Set(loadProfile.readings.map((r) => slotOf(Date.parse(r.ts))))
  return capKw.filter((kw, slot) => Number.isFinite(kw) && covered.has(slot))
}

/**
 * Kapp-Schwelle und abgerechneter Leistungswert vorher/nachher, als Zeilen statt als Bildlegende.
 * Bedingung wie vor a8f1934 (`buildChartLegend`); Format wie das alte `peak_shaving`-Zeilenpaar aus
 * `summary.ts` (vor #290): „Abgerechneter Leistungswert heute" / „Mit dem Speicher".
 */
function capRows(
  analysis: PdfReportAnalysis,
  entry: BatteryResultEntry,
  loadProfile: RecommendationLoadProfile,
): ReportRow[] {
  if (!demandSavingShown(entry)) return []
  const billingModel = effectiveBillingModel(analysis.assumptions.billingModel)
  const caps = coveredFiniteCaps(entry, billingModel, loadProfile)
  if (caps.length === 0) return []

  const lo = Math.min(...caps)
  const hi = Math.max(...caps)
  const threshold =
    lo === hi
      ? formatKw(lo)
      : `zwischen ${formatKw(lo)} und ${formatKw(hi)} (je Abrechnungsperiode)`

  // Die Summe der Monatsspitzen ist keine Leistung — gezeigt wird ihr Mittel über die belegten Monate.
  const coveredMonths = analysis.dataQuality.coveredMonths
  const asMonthlyMean = billingModel === 'monthly_max_sum' && coveredMonths > 0
  const kw = (value: number) => formatKw(asMonthlyMean ? value / coveredMonths : value)

  return [
    neutralRow('Kapp-Schwelle', threshold),
    neutralRow(
      asMonthlyMean ? 'Ø Monatsspitze heute' : 'Abgerechneter Leistungswert heute',
      kw(analysis.current.billedKw),
    ),
    neutralRow(
      asMonthlyMean ? 'Ø Monatsspitze mit dem Speicher' : 'Mit dem Speicher',
      kw(entry.newBilledKw),
    ),
    ...eagDemandChargeRow(analysis),
  ]
}

/**
 * Der GRUNDPREIS-Teil des EAG-Förderbeitrags — die ZWEITE kW-gebundene Jahresgrösse, unter
 * denselben Bedingungen wie die Kapp-Zeilen darüber (der Aufrufer ist ihr einziger).
 *
 * ── ⚠ EINE EIGENE ZEILE, UND SIE WIRD MIT NICHTS VERSCHMOLZEN ─────────────────────────────────
 * Sie steht neben dem abgerechneten Leistungswert, weil sie an demselben kW-Wert hängt — aber der
 * Leistungspreis ist die Netznutzung des Netzbetreibers und dies eine gesetzliche Abgabe (EAG 2021,
 * Preisblatt EX104). Zu einer Zahl addiert stünde im Report ein Posten, der auf keiner
 * Netzrechnung so dasteht; und weil die Zeile NACH den Summenzeilen des Kapitels steht
 * (`total: true`, s. `buildRecommendation`), geht sie in keine Summe ein.
 *
 * ⚠ SIE ERSCHEINT NUR, WO DER SATZ EIN LEISTUNGSPREIS IST (€/kW·Jahr — Netzebene 3–6 und NE 7 MIT
 * Leistungsmessung). Auf NE 7 OHNE Leistungsmessung ist er ein fixer Jahresbetrag und steckt
 * bereits in den Monatsreihen (`MonthlyFixedCosts.eagFlatFeeEur`); dort entsteht deshalb
 * `eagGrundpreisCostPerYear` gar nicht erst, und hier entfällt die AUSSAGE statt einer 0 zu
 * behaupten (D12).
 *
 * ⚠ [ABGELEITET, keine Contract-Zahl] Der €/kW·a-Satz in Klammern ist `Betrag / billedKwPerYear` —
 * dieselbe Herleitung wie der Leistungspreis-Satz in `basis.ts`, und aus demselben Grund: er
 * macht die Zeile nachrechenbar (Prinzip 5), ohne dass eine zweite Zahl durch den Contract reist.
 */
function eagDemandChargeRow(analysis: PdfReportAnalysis): ReportRow[] {
  const amount = analysis.current.eagGrundpreisCostPerYear
  if (amount === undefined || !(analysis.current.billedKw > 0)) return []

  const rate = amount / billedKwPerYear(analysis)
  return [
    neutralRow(
      'EAG-Förderbeitrag Leistung heute',
      `${formatEur(amount)} pro Jahr (${formatEur2(rate)} / kW·a)`,
    ),
  ]
}

/**
 * Die Kaufaussage.
 *
 * ⚠ `recommendation.rationale` wird BEWUSST NICHT übernommen. Der Satz kommt aus der Engine und
 * formatiert seine Beträge selbst (`€1234` über `toFixed(0)`, `rank.ts`) — im selben Dokument
 * neben `formatEur` („€ 1.234") stünden damit zwei Schreibweisen derselben Währung nebeneinander,
 * und die Zahl sähe aus wie aus einer anderen Rechnung. Dieselben Grössen stehen hier als Zeilen;
 * die Aussage geht nicht verloren, nur ihre Formatierung ist die des Dokuments.
 */
export function buildRecommendation(
  analysis: PdfReportAnalysis,
  entry: BatteryRoiEntry,
  loadProfile: RecommendationLoadProfile,
  /**
   * K3b: die Beiwerte GENAU dieses Geräts (Preisstand, Herkunft des Wirkungsgrads). `undefined`
   * heisst „keine Katalogzeile dahinter" — dann steht der Punkt nicht da, statt eine Herkunft zu
   * behaupten, die niemand nachgeschlagen hat.
   */
  catalogMeta?: BatteryCatalogMeta,
  pv?: AnnualScenarioPvInput,
  /** Der Festpreis-Satz passt nicht mehr auf die Seite (`ReportBuildContext.omitFixedStorageNote`). */
  omitFixedStorageNote = false,
): ReportStatement {
  const b = entry.battery
  const horizonYears = analysis.assumptions.horizonYears
  const headline = headlineStorageOf(analysis, entry, pv)
  const isExisting = analysis.existingBatteryAnalysis != null

  const baseCost = b.usableCapacityKwh * b.pricePerKwh
  const foundation = b.requiresFoundation ? (b.foundationCost ?? 0) : 0
  const inverter = b.inverterIncluded ? 0 : (b.extraInverterCost ?? 0)
  const installation = b.installationCost ?? 0

  const rows: ReportRow[] = [
    neutralRow(
      `Speicher (${formatKw(b.maxPowerKw)} / ${formatKwh1(b.usableCapacityKwh)})`,
      formatEur(baseCost),
    ),
  ]
  /* Nur, wo es sie gibt — eine Zeile „Betonsockel € 0" behauptete einen Posten, den es nicht gibt. */
  if (foundation > 0) rows.push(neutralRow('Betonsockel', formatEur(foundation)))
  if (inverter > 0) rows.push(neutralRow('Separater Wechselrichter', formatEur(inverter)))
  if (installation > 0) rows.push(neutralRow(INSTALLATION_ROW_LABEL, formatEur(installation)))
  rows.push(totalInvestmentRow(entry))
  rows.push(...subsidyRows(entry, analysis.assumptions.subsidyPrograms))
  rows.push({
    label: `Ersparnis ${perYearText(entry)}`,
    value: formatEur(headline.savingPerYearEur),
    tone: 'positive',
  })
  rows.push(netOverHorizonRow({ netSavingOverHorizon: headline.netSavingOverHorizonEur }, horizonYears))
  rows.push(...capRows(analysis, entry, loadProfile))

  /*
   * ⚠ Die Amortisation ist die Kopfzahl und nicht die Ersparnis: Letztere steht als Zeile in der
   * Aufschlüsselung darunter, die Amortisation nirgends sonst. `formatYears(Infinity)` liefert „∞ Jahre" —
   * der Fall entsteht bei einer Ersparnis von 0 (`roi.ts`) und ist eine Antwort, keine Lücke.
   */
  const amortizesWithinHorizon = headline.amortizationYears <= horizonYears

  /*
   * ── ⚠ STUFE D: DER ZWEITE PUNKT HÄNGT AN `addon` UND FÄLLT MIT IHM ──────────────────────────
   * Er war der Grund, aus dem `addon` bis B3-2b nicht abwählbar war
   * (`Report_Baukasten_Auswahlschicht_Verifikation.md` §2.2). Der Verweis umfasst deshalb den
   * GANZEN Satz: ohne den Zusatzspeicher-Baustein gibt es nichts, worauf er zeigen könnte, und ein
   * Rest wie „die dortigen Beträge" zeigte ins Leere. Als eigener Listenpunkt (B3-3) entfällt mit
   * ihm auch seine Nummer — die Zählung schliesst sich, s. `statementPoints`.
   *
   * ⚠ Der Satz überlebt ein Abwählen von `addon` (leere Ersatzfassung), aber nicht sein
   * Verschieben in ein Kapitel ohne Verweisnamen — dann fällt er ebenfalls auf die leere Fassung.
   */
  /*
   * B3-4 — jeder Punkt trägt eine feste Leadzeile. Die beiden Rahmungen schliessen einander aus,
   * tragen aber bewusst VERSCHIEDENE Titel: im Bestandsfall beantwortet die Aussage „was bekäme
   * ich statt meiner Anlage?", im Katalogfall „welches Gerät soll ich nehmen?" — ein gemeinsamer
   * Titel müsste so allgemein ausfallen, dass er in beiden Fällen nichts mehr sagt.
   */
  const framing: ReportPoint[] = isExisting
    ? [
        {
          title: 'Ersatz Ihrer bestehenden Anlage',
          text:
            'Sie haben bereits einen Speicher — diese Aussage beantwortet deshalb nicht „soll ich ' +
            'überhaupt?", sondern „was bekäme ich, wenn ich Ihre Anlage durch ein neues Gerät ersetzte?".',
        },
        {
          title: 'Zusätzlicher Speicher',
          text: t`${ref(
            block('addon'),
            `Ob sich ein ZUSÄTZLICHES Gerät neben Ihrer Anlage lohnt, steht auf der ${REF_SECTION}; die dortigen Beträge sind Differenzen und nicht mit den Zahlen hier vergleichbar.`,
            '',
          )}`,
        },
      ]
    : [
        {
          title: 'Die wirtschaftlichste Option',
          text:
            `Aus dem Katalog schneidet dieses Gerät über ${horizonYears} Jahre am besten ab — gereiht ` +
            'wird nach der Netto-Ersparnis über den Betrachtungszeitraum, nicht nach der Jahresersparnis: ' +
            'ein grösserer Speicher spart fast immer mehr und kostet auch mehr.',
        },
      ]

  /*
   * K3b — die Preis- und Wirkungsgrad-Herkunft steht AM GERÄT und nicht nur in der Quellen-Tabelle
   * am Ende: die Investition oben ist die Zahl, an der eine Kaufentscheidung hängt, und ein
   * Listenpreis von einem bestimmten Tag ohne Installation ist etwas anderes als ein Angebot.
   */
  const provenance: ReportPoint[] = catalogMeta
    ? [
        {
          title: 'Woher Preis und Wirkungsgrad stammen',
          text:
            `Hardware-Listenpreis ${displayedPriceLabel(entry)}${installationExclusionSuffix(b)}` +
            (catalogMeta.priceAsOf ? `, Preisstand ${formatDateOnly(catalogMeta.priceAsOf)}` : '') +
            '.' +
            installationPriceText(b, catalogMeta) +
            ' ' +
            (catalogMeta.rteSource === 'annahme'
              ? `Der Wirkungsgrad (${formatPercent(entry.battery.roundTripEfficiency * 100)}) ist ein ` +
                'Erfahrungswert: das Datenblatt dieses Geräts nennt keinen Systemwirkungsgrad über ' +
                'Laden und Entladen.'
              : catalogMeta.rteSource === 'datenblatt'
                ? 'Der Wirkungsgrad stammt aus dem Datenblatt des Herstellers.'
                : 'Zur Herkunft des Wirkungsgrads ist nichts vermerkt.'),
        },
      ]
    : []

  const partialInstallation = installationPartialText(analysis)
  const installationLimit: ReportPoint[] = partialInstallation
    ? [{ title: 'Installation nicht bei allen Geräten eingerechnet', text: partialInstallation }]
    : []

  /* Wogegen die Ersparnis gerechnet ist — nur, wo es nicht der Börsentarif des Speichers selbst ist. */
  const path = headline.path
  const pathPoint: ReportPoint[] =
    path && !isPlainDynamic(path)
      ? [
          {
            title: 'Gegen den günstigsten Weg ohne Speicher gerechnet',
            text:
              `Ohne Speicher wäre ${tariffSideSubject(analysis, path.best.side)} mit ` +
              `${formatEur(path.best.costPerYearEur)} pro Jahr am günstigsten; Ersparnis, Amortisation ` +
              'und Netto messen den Speicher daran. ' +
              `Er läuft dafür ${path.kind === 'fixed' ? 'im Festpreis' : 'am Börsenpreis'} ` +
              `(${tariffSideName(analysis, path.side)}) und bringt dort ` +
              `${formatEur(headline.ladesteuerungEur)} ${path.kind === 'fixed' ? 'bei den Energiekosten' : 'durch die Ladesteuerung'}` +
              (Math.round(headline.spitzenEur) !== 0
                ? ` und ${formatEur(headline.spitzenEur)} durch weniger Spitzen`
                : '') +
              (Math.round(headline.tariffGapEur) !== 0
                ? `; ${formatEur(-headline.tariffGapEur)} davon gleichen den teureren Tarif aus.`
                : '.') +
              (hasDemandChargeComponent(analysis.current)
                ? ' Die Tarifkosten sind ohne Leistungspreis angegeben.'
                : '') +
              (path.kind === 'fixed' && !isExisting && !omitFixedStorageNote
                ? ` ${fixedStorageNote(pv?.hasPv)}`
                : ''),
          },
        ]
      : []

  /* §3.7.1 — Amortisation und Netto hängen an der hochgerechneten Ersparnis; das steht an ihnen. */
  const annualized: ReportPoint[] = isAnnualized(entry)
    ? [
        {
          title: 'Auf ein Jahr hochgerechnet',
          text:
            `Ihr Lastgang deckt ${entry.coveredDays} von 365 Tagen ab. Der Energie-Anteil der ` +
            `Ersparnis (${formatEur(entry.energySavingOverCoveredPeriod)} über diese Tage) ist ` +
            'daraus auf ein Jahr hochgerechnet, und mit ihm Amortisation und Netto-Ersparnis — ' +
            'unter der Annahme, dass sich die übrigen Tage im Mittel wie die gemessenen verhalten.',
        },
      ]
    : []

  const energyBasis: ReportPoint[] = hasEnergyPriceOnlyBasis(entry)
    ? [{ title: 'Energie-Anteil nur zum Arbeitspreis', text: ENERGY_PRICE_ONLY_NOTE }]
    : []

  const taxBlock = taxEffectBlock(
    taxEffectOf(analysis, entry, headline),
    analysis.assumptions.tax,
    horizonYears,
    ifbEffectForHeadline(analysis, entry, headline),
  )
  const subsidy = hasEnteredSubsidy(entry)
  const subsidyPoint: ReportPoint[] = subsidy
    ? [
        {
          title: 'Mit Förderung gerechnet',
          text: `${subsidyNoteOf(analysis.assumptions.subsidyPrograms)} Amortisation und Netto rechnen mit diesem Betrag.`,
        },
      ]
    : []
  // Ist nur für die geplante PV eine Steuerwirkung gerechnet, gibt es einen Steuersatz: dem Speicher fehlt dann die Abschreibungsdauer.
  const pvTaxOnly = plannedPvYearOf(analysis)?.taxEffect != null
  // Ohne PV-Steuer verrät das Ergebnis nicht, ob gar nichts oder nur die Dauer fehlt — im Gewerbe steht ein Satz, der in beiden Fällen stimmt.
  const business = displayedPriceBasis(analysis) !== 'gross'
  const taxes: ReportPoint[] = entry.taxEffectsIncluded
    ? []
    : [
        pvTaxOnly
          ? {
              title: 'Speicher ohne Steuervorteil gerechnet',
              text:
                'Für den Speicher ist keine Abschreibungsdauer angegeben; die Zahlen dieses Kapitels enthalten ' +
                `deshalb keinen Steuervorteil${subsidy ? '' : ', und eine Förderung ist ebenfalls nicht angegeben'}. ` +
                'Die steuerliche Wirkung der geplanten PV steht in deren Kapitel.',
            }
          : {
              title: 'Ohne Steuervorteil gerechnet',
              text: !business
                ? subsidy
                  ? 'Ein Steuervorteil ist nicht angegeben und deshalb in keiner dieser Zahlen enthalten.'
                  : 'Förderung und Steuervorteil sind nicht angegeben und deshalb in keiner dieser Zahlen ' +
                    'enthalten — mit einer Förderung fiele die Investition niedriger aus.'
                : subsidy
                  ? 'Ein Steuervorteil ist in keiner dieser Zahlen enthalten.'
                  : 'Förderung und Steuervorteil sind in keiner dieser Zahlen enthalten — mit einer ' +
                    'Förderung fiele die Investition niedriger aus.',
            },
      ]

  return {
    id: 'recommendation',
    title: isExisting
      ? `Falls Sie stattdessen neu kaufen würden: ${b.name}`
      : noCatalogDevicePaysOff(analysis)
        ? `Bestes Gerät im Katalog: ${b.name}`
        : `Unsere Empfehlung: ${b.name}`,
    amount: {
      value: formatYears(headline.amortizationYears),
      caption: subsidy
        ? `bis sich die Nettoinvestition nach Förderung von ${formatEur(investmentAfterSubsidy(entry))} bezahlt gemacht hat`
        : `bis sich die Investition von ${formatEur(entry.totalInvestment)} bezahlt gemacht hat`,
      tone: amortizesWithinHorizon ? 'positive' : 'warning',
    },
    rows,
    /*
     * B3-3 (20a) — die Aussage steht als nummerierte Liste und nicht als Absatz; das Zielbild
     * setzt sie so (S. 11). Der Wortlaut ist derselbe, ein Punkt je Satz: weggefallen sind allein
     * die Leerzeichen, mit denen die Sätze im Absatz aneinanderhingen.
     */
    body: '',
    points: [
      ...framing,
      ...pathPoint,
      ...annualized,
      ...energyBasis,
      ...provenance,
      ...installationLimit,
      ...subsidyPoint,
      ...taxes,
      ...ratesAsOfPoint(analysis),
    ],
    /*
     * Die §3.8-Warnungen des Kandidaten, unverändert. Sie stehen NEBEN der Investition und nicht
     * hinter ihr: „Betonsockel nötig (+€1800)" ist eine Kostenaussage, und sie ist in
     * `totalInvestment` bereits enthalten — wer sie überliest, hält die Gesamtsumme für zu hoch.
     */
    notice: deviceNoticeOf(batteryNoteTexts(entry)),
    ...(taxBlock ? { subBlock: taxBlock } : {}),
  }
}

/** Die Gerätehinweise als Kasten im Stil der übrigen Hinweise (STCE 26.09.2026: vorher lose Farbzeilen). */
export function deviceNoticeOf(notes: string[]): ReportNotice | null {
  const [first, ...rest] = notes
  if (first === undefined) return null
  return {
    id: 'recommendation_device_notes',
    tone: 'warning',
    title: rest.length === 0 ? 'Hinweis zu diesem Gerät' : 'Hinweise zu diesem Gerät',
    body: first,
    list: null,
    hints: rest,
  }
}

/** Heimspeicher ohne Ersparnis mangels Börsenpreis: der Hinweis statt eines Geräts mit ∞ Amortisation. */
export function dynamicTariffHintStatement(kind: DynamicTariffHintKind): ReportStatement {
  return {
    id: 'recommendation',
    title: 'Speicher nur mit dynamischem Tarif',
    amount: null,
    rows: [],
    body: dynamicTariffHintText(kind),
  }
}

/** Trägt die Empfehlung den Punkt „Gegen den günstigsten Weg ohne Speicher gerechnet"? */
function hasPathPoint(analysis: PdfReportAnalysis, pv?: AnnualScenarioPvInput): boolean {
  const recommended = recommendedEntryOf(analysis)
  if (!recommended || dynamicTariffHintKind(analysis)) return false
  const { path } = headlineStorageOf(analysis, recommended, pv)
  return path != null && !isPlainDynamic(path)
}

/**
 * Woher der Wert der Ladesteuerung kommt.
 *
 * ── ⚠ ENTFÄLLT VOLLSTÄNDIG, WENN DER HEBEL NICHT BERECHENBAR IST (Delta 15 Regel C) ───────────
 * Nicht gedämpft, nicht „vorläufig", nicht aus dem statischen Fensterschema ersatzweise gebildet.
 * `intervalTariffRates` füllt die Preisreihe im nicht berechenbaren Fall bewusst durchgehend mit
 * dem Standard-Arbeitspreis; eine daraus gebildete Aussage behauptete, die Steuerung bringe
 * nichts, statt zu sagen, dass sie nicht bewertbar ist.
 *
 * ⚠ BENANNTE LÜCKE: der STRUKTURIERTE Befund des Blockers (betroffene Seite, Grund, Zeitbereiche —
 * `TariffOptimizationBlocker`) erscheint damit im PDF noch gar nicht. Am Bildschirm trägt ihn eine
 * eigene Karte. Er gehört zu den „was fehlt und warum"-Aussagen und damit in dasselbe Kapitel wie
 * Datenqualität und Warnungen (B23c-4) — nicht hierher, wo er unter einer Überschrift stünde, die
 * einen Wert ankündigt.
 */
export function buildLoadControl(
  analysis: PdfReportAnalysis,
  primary: BatteryResultEntry | undefined,
  pv?: AnnualScenarioPvInput,
): ReportStatement | null {
  if (analysis.tariffOptimization?.computable !== true) return null
  if (!primary) return null

  const fixedTariff = fixedStorageTariffName(analysis)
  // Der Satz steht am Ende des Punkts „Gegen den günstigsten Weg …", eine eigene Aussage dazu entfällt.
  if (fixedTariff !== null && hasPathPoint(analysis, pv)) return null
  if (fixedTariff !== null) {
    return {
      id: 'load_control',
      title: `Der Speicher im Festpreis (${fixedTariff})`,
      amount: null,
      rows: [],
      body: fixedStorageNote(pv?.hasPv),
    }
  }

  /*
   * EINE Zahl mit den Wegen (Weg 3 − Weg 4): bei vollem Jahr steht sie allein, bei kürzerem
   * Lastgang ist die Kopfzahl hochgerechnet und die gemessene Differenz steht als Zeile darunter.
   */
  const value = loadControlValueOf(primary, analysis.tariffOptimization.monthlyComparison)
  const days = `über die ${value.coveredDays} gemessenen Tage`
  const headline = headlineLoadControlEur(analysis, primary, pv)
  const tariffName = dynamicTariffOf(analysis).name

  return {
    id: 'load_control',
    title: `Wert der Ladesteuerung unter ${tariffName}`,
    amount: {
      value: formatEur(headline),
      caption:
        value.annualizedEur === null
          ? `${days}, ${displayedPriceLabel(analysis)}`
          : `pro Jahr, ${ANNUALIZED_LABEL}, ${displayedPriceLabel(analysis)}`,
      tone: headline > 0 ? 'positive' : 'warning',
    },
    rows:
      value.annualizedEur === null
        ? []
        : [neutralRow(`Gemessen, ${days}`, formatEur(value.overCoveredDaysEur))],
    body:
      'Für jede Viertelstunde Ihres Lastgangs sind der Börsenpreis jener Stunde, das Netzentgelt ' +
      'und die Abgaben angesetzt, statt eines festen Arbeitspreises. Der Speicher lädt nach einem ' +
      'Tagesplan in günstigen Stunden und entlädt in teuren; ausgewiesen ist, was Ihr Strom damit ' +
      'weniger kostet als ohne Steuerung, Ladeverluste eingeschlossen. Das ist genau der Abstand ' +
      `der Wege „${uncontrolledWayLabel(tariffName)}" und „${controlledWayLabel(tariffName)}" ${days}. Er ist der ` +
      'Energie-Anteil der Gesamtersparnis dieses Speichers und steckt dort bereits mit drin. ' +
      (ratesAsOfDateText(analysis)
        ? `Die Börsenpreise sind die tatsächlichen Ihres Zeitraums, Netzentgelte und Abgaben die ` +
          `Sätze ab ${ratesAsOfDateText(analysis)}; ein Versprechen für die Zukunft ist die Zahl nicht.`
        : 'Die Preise sind die tatsächlichen Ihres Zeitraums; ein Versprechen für die Zukunft ist ' +
          'die Zahl nicht.') +
      (value.annualizedEur === null
        ? ''
        : ` Ihr Lastgang deckt ${value.coveredDays} von 365 Tagen ab; die Zahl oben ist daraus ` +
          'auf ein Jahr hochgerechnet.'),
  }
}

/**
 * Gibt es das Kapitel überhaupt? — die Bedingung, an der auch der Agenda-Eintrag hängt.
 *
 * ── ⚠ OHNE BESTANDSANLAGE STEHT ES IMMER ──────────────────────────────────────────────────────
 * Dort IST es die Empfehlung des Reports: welches Gerät gekauft werden soll und was es kostet.
 *
 * ── ⚠ MIT BESTANDSANLAGE ENTFÄLLT ES, SOBALD DIE GERÄTEWAHL „NEIN" GESAGT HAT ─────────────────
 * Dann beantwortet dieses Kapitel eine Kauffrage („Falls Sie stattdessen neu kaufen würden …"),
 * die das Dokument wenige Seiten später verneint. Zwei Seiten, die einander widersprechen, liest
 * ein Kunde als zwei Empfehlungen — und die schwächere steht weiter vorne.
 *
 * ⚠ DIE BEDINGUNG WIRD NICHT HIER ABGELEITET, sondern aus `comparison.ts` gelesen: es ist
 * dieselbe leere Auswahl, die dort zur Antwort „Nein" führt (`hasNegativeAddonVerdict`), und sie
 * trägt den Bestandsfall bereits in sich.
 *
 * ⚠ Der Bestandsfall MIT positiver Zusatzspeicher-Antwort bleibt unberührt — das Kapitel steht
 * dort unverändert.
 */
/** Der Tarifstand für Netz und Abgaben, wenn einer gewählt ist. */
function ratesAsOfPoint(analysis: PdfReportAnalysis): ReportPoint[] {
  const text = ratesAsOfShortSentence(analysis)
  return text ? [{ title: 'Tarifstand', text }] : []
}

export function hasRecommendationChapter(analysis: PdfReportAnalysis): boolean {
  /*
   * ⚠ K3b-2: Ohne Kandidaten hat das Kapitel keine seiner beiden Aussagen — weder eine Empfehlung
   * (kein Gerät) noch die Ladesteuerungs-Zahl (sie hängt am primären Speicher). Es entfällt über
   * DIESE Bedingung und damit über dieselbe Auswahlschicht wie jedes andere Kapitel, samt
   * Agenda-Eintrag; gebaut würde es sonst leer.
   */
  if (analysis.perBattery.length === 0 && !analysis.existingBatteryAnalysis) return false
  return !hasNegativeAddonVerdict(analysis)
}

export function buildRecommendationChapter(
  analysis: PdfReportAnalysis,
  loadProfile: RecommendationLoadProfile,
  /* Report-Baukasten B1 — s. `buildReportSummary`. Ohne ihn wird wie bisher selbst abgeleitet. */
  context?: ReportBuildContext,
  /** K3b: die Beiwerte des Katalogstands; `undefined` beim Wizard-Weg (K3c) und im Prüfstand. */
  catalogMeta?: Record<string, BatteryCatalogMeta>,
  pv?: AnnualScenarioPvInput,
): RecommendationChapter {
  /* ⚠ `context ? … : …` statt `??` — beide Einträge sind selbst gültig `undefined`. */
  const recommended = context ? context.recommendedEntry : recommendedEntryOf(analysis)
  const primary = context ? context.primaryEntry : primaryEntryOf(analysis)

  const hint = dynamicTariffHintKind(analysis)

  return {
    recommendation: !recommended
      ? null
      : hint
        ? dynamicTariffHintStatement(hint)
        : buildRecommendation(
            analysis,
            recommended,
            loadProfile,
            catalogMeta?.[recommended.battery.id],
            pv,
            context?.omitFixedStorageNote,
          ),
    loadControl: buildLoadControl(analysis, primary, pv),
  }
}
