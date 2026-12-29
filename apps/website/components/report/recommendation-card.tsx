import { AlertTriangle, Info } from 'lucide-react'
import {
  buildRealSavingBreakdown,
  displayedPriceLabel,
  type AddonBatteryScenario,
  type AnalysisSubsidyProgram,
  type AnalysisTaxAssumptions,
  type BatteryCandidate,
  type BatteryCatalogMeta,
  type BatteryResultEntry,
  type BatteryRoiEntry,
  type MonthlyTariffComparison,
} from 'shared'

import { ifbEffectOf } from '@/lib/ifb-effect'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import {
  formatDateOnly,
  formatEur,
  formatKw,
  formatKwh1,
  formatPercent,
  formatYears,
} from '@/lib/format'
import {
  demandSavingLabel,
  demandSavingShown,
  ANNUALIZED_LABEL,
  batteryNoteTexts,
  controlledWayLabel,
  FALLBACK_DYNAMIC_TARIFF,
  uncontrolledWayLabel,
  ENERGY_PRICE_ONLY_NOTE,
  hasEnergyPriceOnlyBasis,
  displayedInvestmentOf,
  hasEnteredSubsidy,
  INSTALLATION_ROW_LABEL,
  installationExclusionSuffix,
  installationPriceText,
  isAnnualized,
  NET_INVESTMENT_AFTER_SUBSIDY_LABEL,
  SUBSIDY_CAP_LABEL,
  subsidyNoteOf,
  taxEffectNoteOf,
  TAX_EFFECT_TITLE,
  taxEffectLines,
  vatNote,
  currentTariffLabel,
  monthlyComparisonTitle,
} from '@/lib/report-copy'
import { sumCovered } from './monthly-tariff-chart'
import { Num } from './num'

const classLabel: Record<BatteryCandidate['class'], string> = {
  residential: 'Heimspeicher',
  commercial: 'Gewerbespeicher',
}

function SavingRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between border-t border-border py-2 text-sm">
      <span className="text-text-muted">{label}</span>
      <Num className={value < 0 ? 'font-medium text-warning' : 'font-medium text-positive'}>
        {formatEur(value)}
      </Num>
    </div>
  )
}

/**
 * Eine Zeile der REALEN Aufschlüsselung (02.09.2026) — anders als `SavingRow` vorzeichenbewusst.
 *
 * ⚠ Der „reine Tarifwechsel" ist im gemessenen Realfall NEGATIV: der Wechsel allein kostet mehr,
 * erst die Ladesteuerung dreht das Vorzeichen. Ein grün gefärbtes Minus wäre an dieser Stelle die
 * schlimmere Art Fehler — es sähe aus wie eine Ersparnis. Das Vorzeichen bleibt deshalb in der
 * Zahl stehen (hier IST es die Information) und die Farbe folgt ihm.
 */
function DeltaRow({ label, hint, value }: { label: string; hint: string; value: number }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border py-2 text-sm">
      <span className="text-text-muted">
        {label}
        <span className="block text-xs">{hint}</span>
      </span>
      <Num className={value < 0 ? 'font-medium text-warning' : 'font-medium text-positive'}>
        {formatEur(value)}
      </Num>
    </div>
  )
}

function CostRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between py-1 text-sm">
      <span className="text-text-muted">{label}</span>
      <Num className="text-text">{formatEur(value)}</Num>
    </div>
  )
}

/**
 * Die Ergebniskarte eines Kandidaten.
 *
 * ── ⚠ DREI VARIANTEN, EINE KOMPONENTE — und warum die Props eine Union sind ────────────────────
 * `catalog` (Vorgabe) beantwortet eine KAUFENTSCHEIDUNG: was kostet das Gerät, und ab wann hat es
 * sich bezahlt gemacht. `existing` beschreibt eine Anlage, die der Kunde BEREITS BESITZT — dort
 * sind Investition und Amortisation keine Auskunft, sondern eine Irreführung: die Anschaffung ist
 * bezahlt (Sunk Cost), und eine Amortisationszeit beantwortet eine Frage, die für dieses Gerät
 * niemand mehr stellt. `addon` (01.09.2026) beantwortet die dritte Frage: was brächte ein
 * ZUSÄTZLICHES Gerät neben der bestehenden Anlage — dort sind alle Ersparnis-Zahlen DIFFERENZEN,
 * und das muss auf der Karte stehen, sonst liest sie sich wie eine Bruttozahl.
 *
 * Alle drei zeigen ansonsten DASSELBE — Ersparnis, Aufschlüsselung, Fahrplan-Vorbehalt,
 * Warnungen. Eine zweite Komponente wäre eine zweite Stelle, an der dieselbe Aufschlüsselung
 * gepflegt werden müsste.
 *
 * ⚠ Die Props sind eine DISKRIMINIERTE UNION und nicht ein gemeinsamer Typ mit optionalen
 * ROI-Feldern: `BatteryResultEntry` (die bestehende Anlage) trägt gar keine Investition, und das
 * soll das Typsystem durchsetzen statt die Oberfläche. Ein `entry.totalInvestment` im
 * `existing`-Zweig ist damit kein Anzeigefehler, sondern ein Compile-Fehler.
 */
type RecommendationCardProps = (
  | {
      entry: BatteryResultEntry
      variant: 'existing'
      primary?: boolean
      /**
       * `true` = der Wirkungsgrad ist die dokumentierte Annahme, weil der Kunde keinen genannt hat
       * (`ASSUMED_EXISTING_ROUND_TRIP_EFFICIENCY`). Die einzige Zahl dieses Blocks, die nicht von
       * ihm stammt — sie als seine Angabe zu zeigen wäre die stille Sorte Unwahrheit, die dieser
       * Bauabschnitt gerade beseitigt.
       */
      efficiencyAssumed?: boolean
      /**
       * Der Monatsvergleich, WENN er entstanden ist (02.09.2026) — dann zeigt die Karte oben den
       * REALEN Vorteil gegenüber dem heutigen Tarif statt der aWATTar-internen Attributionszahl.
       *
       * ⚠ SEIN VORHANDENSEIN IST DIE GANZE BEDINGUNG. Der Worker setzt `monthlyComparison`
       * ausschliesslich, wenn der Delta-4-Hebel berechenbar ist UND eine Bestandsanlage vorliegt —
       * exakt die zwei Voraussetzungen dieser Darstellung. Eine hier nachgebaute Zweitprüfung an
       * `tariffOptimization.computable` könnte davon abweichen; die Frage „darf ich diese Zahlen
       * zeigen" hat einen Ort (dieselbe Regel wie beim Monatsvergleich selbst in `report.tsx`).
       *
       * Fehlt es, bleibt die bisherige Darstellung unverändert stehen — nicht leer, nicht
       * blockierend: `totalSavingPerYear` mit der dreizeiligen §3.7-Aufschlüsselung.
       */
      monthlyComparison?: MonthlyTariffComparison
    }
  | { entry: AddonBatteryScenario; variant: 'addon'; primary?: boolean }
  | {
      entry: BatteryRoiEntry
      variant?: 'catalog'
      primary?: boolean
      /**
       * K3b: die Beiwerte der Katalogzeile — Preisstand und Herkunft des Wirkungsgrads.
       *
       * ⚠ Sie sind der Grund, warum die Karte ab jetzt sagen kann, WORAUF sich ihre Zahlen
       * stützen: der Preis ist ein Hardware-LISTENpreis von einem bestimmten Tag und enthält keine
       * Installation, und ein Wirkungsgrad aus `rte_source = 'annahme'` ist ein Erfahrungswert
       * (0,88) und kein Datenblattwert. Beides läuft in jede ROI-Zahl — ungekennzeichnet sähe eine
       * Annahme aus wie ein Beleg.
       *
       * `undefined` heisst „keine Katalogzeile dahinter" (Platzhalter-Katalog, Bündel älterer
       * Fassung): dann steht die Zeile nicht da, statt eine Herkunft zu behaupten.
       */
      catalogMeta?: BatteryCatalogMeta
      /** Steuerangaben und Horizont für den Nach-Steuer-Richtwert — nur, wo er gerechnet ist. */
      tax?: { assumptions: AnalysisTaxAssumptions; horizonYears: number }
      /** Bezug der Ersparnis und Tarifunterschied — nur, wo nicht der Börsentarif selbst die Bezugsgrösse ist. */
      tariffGap?: { against: string; label: string; eur: number }
    }
) & {
  /** §6.2-Vorbehalt zum Fahrplan (`dispatchMethodText`), einmal im Report gebildet. */
  dispatchNote?: string
  /** K4: benannte Einschränkung bei gemischten Kandidaten (`installationPartialText`). */
  installationNote?: string | null
  /** Die Förderprogramme „€ pro kWh" (`assumptions.subsidyPrograms`) für die Förderzeilen. */
  subsidyPrograms?: readonly AnalysisSubsidyProgram[]
  /** Name des dynamischen Tarifs (`dynamicTariffOf`); fehlt = Fallback-Name. */
  tariffName?: string
  /** Die Kosten enthalten die geplante PV (`costsIncludePlannedPv`). */
  plannedPv?: boolean
  /** Gewählter Tarifstand (`ratesAsOfDateText`), sonst leer. */
  ratesAsOfDate?: string | null
}

export function RecommendationCard(props: RecommendationCardProps) {
  const { entry, primary = false, dispatchNote, installationNote } = props
  const tariffName = props.tariffName ?? FALLBACK_DYNAMIC_TARIFF.name
  const plannedPv = props.plannedPv ?? false
  const isExisting = props.variant === 'existing'
  const noteTexts = batteryNoteTexts(entry)
  // Narrowing über die Union: beide Nicht-`existing`-Zweige tragen die ROI-Felder.
  const roi = props.variant === 'existing' ? null : props.entry
  const addon = props.variant === 'addon' ? props.entry : null
  const efficiencyAssumed = props.variant === 'existing' && props.efficiencyAssumed === true
  /* K3b: nur am Katalog-Gerät — der Bestandsspeicher hat seine eigene Annahme-Kennzeichnung. */
  const catalogMeta = props.variant === 'existing' || props.variant === 'addon' ? undefined : props.catalogMeta
  const tax = props.variant === 'existing' || props.variant === 'addon' ? undefined : props.tax
  const tariffGap =
    props.variant === 'existing' || props.variant === 'addon' ? undefined : props.tariffGap
  const subsidyShown =
    roi && hasEnteredSubsidy(roi) ? displayedInvestmentOf(roi, props.subsidyPrograms) : null
  const ifb =
    roi && tax ? ifbEffectOf(roi, tax.assumptions, tax.horizonYears, roi.totalSavingPerYear) : null
  const rteAssumed = catalogMeta?.rteSource === 'annahme'

  /*
   * ── ⚠ DIE KOPFZAHL: REALER VORTEIL STATT AWATTAR-INTERNER ATTRIBUTION (02.09.2026) ───────────
   * Liegt der Monatsvergleich vor, zeigt diese Karte die Frage, die ein Kunde als erste stellt —
   * „was zahle ich real weniger als heute?" — und nicht mehr `totalSavingPerYear`. Bei einem
   * Kunden ohne Leistungspreis und ohne PV war Letztere praktisch identisch mit der Zahl der
   * Karte „Wert der Ladesteuerung unter aWATTar" daneben: zwei Karten, dieselbe Zahl, und keine
   * beantwortete die Kundenfrage. Jene Karte bleibt unverändert und ist ab jetzt die einzige
   * Stelle mit dem aWATTar-INTERNEN, hochgerechneten Wert — dadurch wird sie informativ statt
   * redundant.
   *
   * ⚠ Die Summen kommen aus `sumCovered` — DEMSELBEN Helfer wie die Legende des Monatscharts und
   * die Warnung auf der Ladesteuerungs-Karte. Ein zweiter Reducer könnte davon abweichen, und
   * dann stünden im selben Report drei anders gebildete Summen derselben drei Reihen.
   *
   * ⚠ KEINE HOCHRECHNUNG. Bewusste Abweichung vom Muster der §3.7-Zeilen darunter: die fehlenden
   * Monate liegen nicht gleichverteilt über das Jahr (im gemessenen Realfall fehlt der Winter),
   * und eine aus Frühjahr und Sommer hochgerechnete Jahreszahl unterschätzte den Winterverbrauch
   * systematisch. Die Karte nennt deshalb den gemessenen Zeitraum.
   */
  const comparison = props.variant === 'existing' ? props.monthlyComparison : undefined
  /* K3b-2: Diese Karte gibt es nur MIT Speicher; die Reihe ist dann gesetzt. Fehlt sie doch,
     entfällt die Aufschlüsselung — es gäbe nichts aufzuschlüsseln. */
  const withBattery = comparison?.spotWithBatteryEur
  const current = comparison?.currentTariffEur
  const real =
    comparison && withBattery && current
      ? buildRealSavingBreakdown({
          currentTariffEur: sumCovered(current),
          spotWithoutControlEur: sumCovered(comparison.spotWithoutControlEur),
          spotWithBatteryEur: sumCovered(withBattery),
        })
      : null

  const b = entry.battery
  const baseCost = b.usableCapacityKwh * b.pricePerKwh
  const foundation = b.requiresFoundation ? (b.foundationCost ?? 0) : 0
  const inverter = b.inverterIncluded ? 0 : (b.extraInverterCost ?? 0)
  const installation = b.installationCost ?? 0

  return (
    <Card
      className={primary ? 'border-accent' : undefined}
      data-testid={isExisting ? 'bestandsbatterie' : addon ? 'zusatzspeicher' : undefined}
    >
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          {/*
            Das Abzeichen benennt, WELCHE Frage diese Karte beantwortet — die drei dürfen sich
            nicht vermischen. Kein „Empfehlung" für ein Gerät, das der Kunde schon hat (empfohlen
            wird, was man noch kaufen kann), und keines für ein Zusatzgerät, dessen Zahlen
            Differenzen zur bestehenden Anlage sind.
          */}
          {isExisting ? (
            <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
              Ihre bestehende Anlage
            </span>
          ) : addon ? (
            <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
              Zusätzlich zu Ihrem Bestand
            </span>
          ) : (
            primary && (
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
                Empfehlung
              </span>
            )
          )}
          <span className="rounded-full bg-surface-alt px-2 py-0.5 text-xs font-medium text-text-muted">
            {classLabel[b.class]}
          </span>
        </div>
        <h3 className="mt-1 text-xl font-semibold text-ink">{b.name}</h3>
        <p className="text-sm text-text-muted">{b.manufacturer}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-4">
          {real && comparison ? (
            <div data-testid="realer-vorteil">
              {/*
                ⚠ Bei einem Mehrbetrag trägt die BESCHRIFTUNG das Vorzeichen und die Zahl steht
                ohne Minus da: „Mehrkosten −€ 84" wäre doppelt verneint und würde beim Überfliegen
                als Ersparnis gelesen. In der Aufschlüsselung darunter ist es umgekehrt — dort ist
                das Vorzeichen die Information (s. `DeltaRow`).
              */}
              <p className="text-xs uppercase tracking-wide text-text-muted">
                {real.totalEur < 0 ? `Mehrkosten mit ${tariffName}` : `Ersparnis mit ${tariffName}`}
              </p>
              <Num
                className={
                  real.totalEur < 0
                    ? 'text-2xl font-semibold text-warning'
                    : 'text-2xl font-semibold text-positive'
                }
              >
                {formatEur(Math.abs(real.totalEur))}
              </Num>
              <p className="text-xs text-text-muted">
                über <Num>{comparison.coveredMonths}</Num> gemessene Monate — nicht hochgerechnet,{' '}
                {vatNote(comparison)}.
              </p>
            </div>
          ) : (
            <div>
              {/*
                ⚠ Die Beschriftung sagt im Zusatzfall AUSDRÜCKLICH, dass es eine Differenz ist. Ohne
                sie stünde dieselbe Zahlengrösse wie auf einer Katalog-Karte, meinte aber etwas
                anderes — und der Leser addierte sie zur Ersparnis seiner bestehenden Anlage.
              */}
              <p className="text-xs uppercase tracking-wide text-text-muted">
                {addon ? 'Zusätzliche Ersparnis / Jahr' : 'Ersparnis / Jahr'}
              </p>
              <Num className="text-2xl font-semibold text-positive">
                {formatEur(entry.totalSavingPerYear)}
              </Num>
              {/*
                Gerechnet wird durchgängig netto (Delta 6). Der Hinweis steht an der grossen Zahl und
                nicht nur im Methodik-Abschnitt: sie ist der Betrag, den ein Kunde mit seiner Rechnung
                vergleicht — und die trägt Umsatzsteuer.
              */}
              <p className="text-xs text-text-muted">
                {vatNote(entry)}
                {isAnnualized(entry) && `, ${ANNUALIZED_LABEL}`}
                {tariffGap && `, ${tariffGap.against}`}
              </p>
            </div>
          )}
          {/*
            Amortisation, wo es eine Anschaffung gibt. Für ein bereits installiertes Gerät stünde
            hier eine Zahl, die die Anschaffung erneut in die Zukunft rechnet — sie ist längst
            bezahlt. Im Zusatzfall bezieht sie sich auf den Preis des NEUEN Geräts und die
            zusätzliche Ersparnis (`calculateRoi(addon, …)`, s. Worker).
          */}
          {roi && (
            <div>
              <p className="text-xs uppercase tracking-wide text-text-muted">Amortisation</p>
              <Num className="text-2xl font-semibold text-ink">
                {formatYears(roi.amortizationYears)}
              </Num>
            </div>
          )}
        </div>

        {real && comparison ? (
          <div data-testid="realer-vorteil-aufschluesselung">
            <p className="mb-1 text-sm font-medium text-ink">Woraus sich das zusammensetzt</p>
            {/*
              ⚠ ZWEI ZEILEN, WEIL ES ZWEI URSACHEN SIND — und die erste ist im gemessenen Realfall
              negativ. Eine einzelne Gesamtzahl liesse den Wechsel als solchen vorteilhaft
              erscheinen; tatsächlich kostet er allein mehr, und erst die Ladesteuerung dreht das
              Vorzeichen. Die §3.7-Zeilen (Spitzenkappung / Energie) entfallen
              HIER: sie schlüsseln eine andere Grösse auf (die hochgerechnete
              Attribution des Speichers) und stünden unter einer Kopfzahl, die sie nicht ergeben.
              An der Rechnung selbst ändert das nichts — sie stehen unverändert in der CSV und im
              Analyse-Bündel.
            */}
            <DeltaRow
              label="Reiner Tarifwechsel"
              hint={`${currentTariffLabel(plannedPv, comparison?.comparisonRelation === 'own_contract')} gegenüber ${tariffName} ohne jede Steuerung`}
              value={real.tariffSwitchEur}
            />
            <DeltaRow
              label="Wert der Ladesteuerung"
              hint={`${uncontrolledWayLabel(tariffName)} gegenüber ${controlledWayLabel(tariffName)}`}
              value={real.controlValueEur}
            />
            <div className="flex items-center justify-between border-t-2 border-border py-2 text-sm font-semibold">
              <span className="text-ink">Gesamt</span>
              <Num className={real.totalEur < 0 ? 'text-warning' : 'text-positive'}>
                {formatEur(real.totalEur)}
              </Num>
            </div>
            {dispatchNote && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-text-muted">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {dispatchNote}
              </p>
            )}
            <div className="mt-2 rounded-md bg-surface-alt p-3 text-xs text-text-muted print:break-inside-avoid">
              <p>
                {`Beide Beträge stammen aus dem Monatsvergleich „${monthlyComparisonTitle(tariffName, plannedPv, props.ratesAsOfDate ?? null)}" — dieselben Summen über dieselben`}{' '}
                <Num>{comparison.coveredMonths}</Num> gemessenen Monate.{' '}
                <strong className="text-ink">Nicht auf ein Jahr hochgerechnet:</strong> die
                fehlenden Monate liegen nicht gleichmässig über das Jahr verteilt, und eine daraus
                gebildete Jahreszahl wäre eher zu optimistisch als zu vorsichtig.
              </p>
              {/*
                ⚠ Der Leistungspreis steckt in KEINER der beiden Zeilen — der Monatsvergleich
                führt ausschliesslich Arbeits- und Netz-Arbeitspreis samt Grundgebühren. Bei einem
                Kunden mit Leistungsmessung wäre die Kopfzahl sonst stillschweigend unvollständig.
                Er wird deshalb genannt und ausdrücklich NICHT mitaddiert: er ist eine Jahresgrösse
                und die Zahl darüber ein Zeitraumbetrag — addiert wären es zwei Zeiträume in einer
                Summe.
              */}
              {demandSavingShown(entry) &&
                (entry.networkTier ? (
                  <p className="mt-2">
                    <strong className="text-ink">
                      Nicht enthalten: das Netzentgelt aus Leistung und Stufe.
                    </strong>{' '}
                    Ihr Speicher ändert es um{' '}
                    <Num className="font-medium text-text">
                      {formatEur(entry.leistungspreisSavingPerYear)}
                    </Num>{' '}
                    je Jahr. Der Betrag hängt am Netzentgelt Ihres Netzbetreibers und nicht am
                    Stromvertrag; er ist eine Jahresgrösse und deshalb oben nicht mitaddiert.
                  </p>
                ) : (
                  <p className="mt-2">
                    <strong className="text-ink">Nicht enthalten: die Spitzenkappung.</strong> Ihr
                    Speicher senkt zusätzlich den abgerechneten Leistungswert — das sind{' '}
                    <Num className="font-medium text-text">
                      {formatEur(entry.leistungspreisSavingPerYear)}
                    </Num>{' '}
                    je Jahr. Der Betrag hängt am Leistungspreis Ihres Netzbetreibers und nicht am
                    Stromvertrag; er ist eine Jahresgrösse und deshalb oben nicht mitaddiert.
                  </p>
                ))}
            </div>
          </div>
        ) : (
          <div>
            <p className="mb-1 text-sm font-medium text-ink">
              {addon ? 'Zusätzliche Ersparnis aufgeschlüsselt' : 'Ersparnis aufgeschlüsselt'}
            </p>
            {/*
              ⚠ Der Satz, ohne den die Zeilen darunter falsch gelesen werden. Simuliert wurde
              der KOMBINIERTE Speicher (Bestand + dieses Gerät); ausgewiesen ist die Differenz zur
              bestehenden Anlage allein. Er nennt zugleich die resultierende Gesamtgrösse — sonst
              bleibt offen, worauf sich „zusätzlich" bezieht.
            */}
            {addon && (
              <p className="mb-2 text-xs text-text-muted">
                Gerechnet als ein gemeinsamer Speicher aus Ihrer Anlage und diesem Gerät (
                <Num>{formatKwh1(addon.combined.usableCapacityKwh)}</Num> /{' '}
                <Num>{formatKw(addon.combined.maxPowerKw)}</Num>). Alle Zahlen hier sind das, was{' '}
                <strong>über Ihre bestehende Anlage hinaus</strong> herauskommt — nicht die Ersparnis
                des gemeinsamen Speichers.
              </p>
            )}
            <SavingRow
              label={demandSavingLabel(entry, 'Leistungspreis-Anteil')}
              value={entry.leistungspreisSavingPerYear}
            />
            <SavingRow label="Energie-Anteil" value={entry.energySavingPerYear} />
            {tariffGap && Math.round(tariffGap.eur) !== 0 && (
              <SavingRow label={tariffGap.label} value={tariffGap.eur} />
            )}
            <div className="flex items-center justify-between border-t-2 border-border py-2 text-sm font-semibold">
              <span className="text-ink">Gesamt</span>
              <Num className="text-positive">{formatEur(entry.totalSavingPerYear)}</Num>
            </div>
            {dispatchNote && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-text-muted">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {dispatchNote}
              </p>
            )}
            {hasEnergyPriceOnlyBasis(entry) && (
              <p className="mt-2 text-xs text-text-muted" data-testid="energie-nur-arbeitspreis">
                {ENERGY_PRICE_ONLY_NOTE}
              </p>
            )}
            {/*
              ── Jahres-Hochrechnung der ENERGIE-Zeile (§3.7) ─────────────────────────────────────
              Steht bewusst HIER, unmittelbar unter der betroffenen Zeile, und nicht als
              Fussnote am Seitenende: die Zahlen darüber tragen das Etikett „pro Jahr", obwohl der
              Lastgang weniger als ein Jahr abdeckt — wer sie liest, muss im selben Blick sehen, was
              gemessen und was angenommen ist. Der gemessene Rohwert steht deshalb im Klartext daneben
              und nicht bloss in der CSV.

              Die Spitzenkappungs-Zeile darüber ist ausdrücklich NICHT betroffen (ratenbasiert,
              €/kW·Jahr) — das zu sagen ist Teil der Auskunft, sonst überträgt der Leser den Vorbehalt
              auf die ganze Aufschlüsselung.

              Sichtbar am Bildschirm UND im Druck: auf einem weitergereichten Blatt ist die Frage
              „worauf beruht die Jahreszahl?" die erste, die jemand stellt.
            */}
            {entry.annualizationFactor > 1 && (
              <div
                className="mt-2 rounded-md bg-surface-alt p-3 text-xs text-text-muted print:break-inside-avoid"
                data-testid="hochrechnung-hinweis"
              >
                <strong className="text-ink">Der Energie-Anteil ist auf ein Jahr hochgerechnet.</strong>{' '}
                Ihr Lastgang deckt <Num>{entry.coveredDays}</Num> von 365 Tagen ab. Gemessen wurden in
                diesem Zeitraum{' '}
                <Num className="font-medium text-text">
                  {formatEur(entry.energySavingOverCoveredPeriod)}
                </Num>
                . Für die Jahreszahl oben nehmen wir an, dass sich die übrigen{' '}
                <Num>{365 - entry.coveredDays}</Num> Tage im Mittel wie die gemessenen verhalten — bei
                einem reinen Sommer- oder Winterzeitraum ist das eher zu optimistisch bzw. zu
                vorsichtig. <strong className="text-ink">Der Leistungspreis-Anteil ist nicht betroffen</strong>
                : er hängt am Leistungspreis (€ je kW und Jahr) und ist bereits eine Jahresgrösse.
              </div>
            )}
          </div>
        )}

        {isExisting ? (
          <div className="flex flex-col gap-3">
            {/*
              ⚠ DIE WERTE DES KUNDEN, SICHTBAR. Sie stehen sonst nirgends auf dieser Karte: der
              Investitionsblock, der Kapazität und Leistung sonst nennt, entfällt hier gerade. Ohne
              diese Zeile wüsste der Kunde nicht, womit gerechnet wurde — und das ist genau die
              Frage, die der frühere Katalog-Ersatz aufgeworfen hat.
            */}
            <div data-testid="bestandsbatterie-werte">
              <p className="mb-1 text-sm font-medium text-ink">Gerechnet mit Ihren Werten</p>
              <div className="flex items-center justify-between border-t border-border py-1 text-sm">
                <span className="text-text-muted">Nutzbare Kapazität</span>
                <Num className="text-text">{formatKwh1(b.usableCapacityKwh)}</Num>
              </div>
              <div className="flex items-center justify-between border-t border-border py-1 text-sm">
                <span className="text-text-muted">Lade-/Entladeleistung</span>
                <Num className="text-text">{formatKw(b.maxPowerKw)}</Num>
              </div>
              <div className="flex items-center justify-between border-t border-border py-1 text-sm">
                <span className="text-text-muted">
                  Wirkungsgrad{(efficiencyAssumed || rteAssumed) && ' (angenommen)'}
                </span>
                <Num className="text-text">{formatPercent(b.roundTripEfficiency * 100)}</Num>
              </div>
              {efficiencyAssumed && (
                <p className="mt-1 text-xs text-text-muted">
                  Ihre Angabe nennt keinen Wirkungsgrad — wir rechnen mit einem branchenüblichen
                  Wert. Kapazität und Leistung sind Ihre eigenen Angaben.
                </p>
              )}
              {rteAssumed && (
                <p className="mt-1 text-xs text-text-muted" data-testid="rte-angenommen">
                  Wirkungsgrad angenommen ({formatPercent(b.roundTripEfficiency * 100)}): das
                  Datenblatt dieses Geräts nennt keinen Systemwirkungsgrad über Laden und Entladen.
                  Kapazität, Leistung und Preis sind belegt.
                </p>
              )}
            </div>
            <div className="rounded-md bg-surface-alt p-3">
              <p className="text-sm text-text-muted">
                <strong className="text-ink">Keine Investition, keine Amortisation.</strong> Dieser
                Speicher steht bereits bei Ihnen — die Anschaffung ist bezahlt, und eine
                Amortisationszeit beantwortet eine Kaufentscheidung, die längst gefallen ist. Was
                oben steht, ist allein das, was die Anlage in diesem Zeitraum eingespart hätte. Ob
                sich zusätzlich ein neues Gerät lohnt, steht im Vergleich darunter.
              </p>
            </div>
          </div>
        ) : (
          roi && (
          <div>
            <p className="mb-1 text-sm font-medium text-ink">
              {addon ? 'Investition (nur das Zusatzgerät)' : 'Investition'}
            </p>
            <CostRow
              label={`Speicher (${formatKw(b.maxPowerKw)} / ${formatKwh1(b.usableCapacityKwh)})`}
              value={baseCost}
            />
            {foundation > 0 && <CostRow label="Betonsockel" value={foundation} />}
            {inverter > 0 && <CostRow label="Separater Wechselrichter" value={inverter} />}
            {installation > 0 && <CostRow label={INSTALLATION_ROW_LABEL} value={installation} />}
            <div className="flex items-center justify-between border-t border-border py-2 text-sm font-semibold">
              <span className="text-ink">Gesamtinvestition</span>
              <Num className="text-ink">{formatEur(roi.totalInvestment)}</Num>
            </div>
            {subsidyShown && (
              <>
                {subsidyShown.lines.map((line) => (
                  <CostRow key={line.label} label={line.label} value={-line.amountEur} />
                ))}
                {subsidyShown.capEur > 0 && (
                  <CostRow label={SUBSIDY_CAP_LABEL} value={subsidyShown.capEur} />
                )}
                <div className="flex items-center justify-between border-t border-border py-2 text-sm font-semibold">
                  <span className="text-ink">{NET_INVESTMENT_AFTER_SUBSIDY_LABEL}</span>
                  <Num className="text-ink">{formatEur(subsidyShown.netEur)}</Num>
                </div>
                <p className="mt-1 text-xs text-text-muted">{subsidyNoteOf(props.subsidyPrograms)}</p>
              </>
            )}
            {roi.taxEffect && tax && (
              <div className="mt-3" data-testid="steuerwirkung">
                <p className="mb-1 text-sm font-medium text-ink">{TAX_EFFECT_TITLE}</p>
                {taxEffectLines(roi.taxEffect, tax.assumptions, tax.horizonYears, ifb).map((line) => (
                  <div
                    key={line.label}
                    className={
                      line.total
                        ? 'flex items-center justify-between border-t border-border py-2 text-sm font-semibold'
                        : 'flex items-center justify-between py-1 text-sm'
                    }
                  >
                    <span className={line.total ? 'text-ink' : 'text-text-muted'}>{line.label}</span>
                    <Num className={line.total ? 'text-ink' : 'text-text'}>{line.value}</Num>
                  </div>
                ))}
                <p className="mt-1 text-xs text-text-muted">{taxEffectNoteOf(ifb)}</p>
              </div>
            )}
            {catalogMeta && (
              <p className="mt-1 text-xs text-text-muted" data-testid="preisherkunft">
                Hardware-Listenpreis {displayedPriceLabel(entry)}
                {installationExclusionSuffix(b)}
                {catalogMeta.priceAsOf
                  ? `, Preisstand ${formatDateOnly(catalogMeta.priceAsOf)}`
                  : ' — für dieses Gerät ist kein Preisstand erfasst'}
                .{installationPriceText(b, catalogMeta)}
              </p>
            )}
            {catalogMeta && installationNote && (
              <p className="mt-1 text-xs text-text-muted" data-testid="installation-einschraenkung">
                {installationNote}
              </p>
            )}
            {!roi.taxEffectsIncluded && (
              <p className="mt-1 text-xs text-text-muted">
                {hasEnteredSubsidy(roi)
                  ? 'Steuervorteil: keine Angabe (nicht in die Rechnung einbezogen).'
                  : 'Förderung & Steuervorteil: keine Angabe (nicht in die Rechnung einbezogen).'}
              </p>
            )}
            {/*
              Bei einem Zusatzgerät ist die Abgrenzung die halbe Aussage: bezahlt wird ausschliesslich
              das neue Gerät, die bestehende Anlage steckt in keiner dieser Zahlen.
            */}
            {addon && (
              <p className="mt-1 text-xs text-text-muted">
                Nur dieses Gerät — Ihre bestehende Anlage ist bezahlt und geht in keine dieser
                Zahlen ein.
              </p>
            )}
          </div>
          )
        )}

        {noteTexts.length > 0 && (
          <Alert variant="warning">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-4">
                {noteTexts.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
