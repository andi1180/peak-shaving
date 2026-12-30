import { useMemo, useState } from 'react'
import { AlertCircle, AlertTriangle } from 'lucide-react'
import { IMPORT_ONLY_WITHOUT_PV_WARNING } from 'engine'
import {
  demandChargeKwPerYear,
  type AnalysisResult,
  type BatteryCandidate,
  type BatteryCatalogMeta,
  type BillingModel,
  type Country,
  type FinancialParams,
  type LoadProfile,
  type ProposedChange,
  type ReportRequestCurrent,
  type ReportRequestField,
  type TariffParams,
  type EstimatedPvSummary,
  type TariffSourceRef,
  analysisForDisplay,
  type BatteryRoiEntry,
  type DisplayPriceBasis,
  effectiveBillingModel,
  sumCovered,
} from 'shared'

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DEFAULT_HORIZON_YEARS, LARGE_GAP_SLOTS_THRESHOLD } from '@/lib/constants'
import {
  catalogStorageNote,
  dispatchMethodText,
  dynamicTariffHintKind,
  dynamicTariffHintText,
  installationPartialText,
  hasEnteredSubsidy,
  isAnnualized,
  recommendationRationaleText,
  dynamicTariffOf,
  costsIncludePlannedPv,
} from '@/lib/report-copy'
import {
  analysisWithOwnContract,
  contractChangeWithoutPvOf,
  contractPriceNote,
  isOwnContract,
} from '@/lib/own-contract'
import {
  againstBestText,
  analysisWithStorageEconomics,
  fixedStorageTariffName,
  isPlainDynamic,
  storageEconomicsOf,
  tariffGapLabel,
} from '@/lib/storage-economics'
import type { AnalysisRunInputs } from '@/lib/use-analysis'
import { hasNegativeAddonVerdict } from '@/lib/pdf-report/comparison'
import type { PdfReportOrigin } from '@/lib/pdf-report/types'
import type { ExistingBatteryInput, RecomputeInput } from '@/components/flow/types'
import { AssumptionsPanel } from './assumptions-panel'
import { BatteryFlowHeatmap } from './battery-flow-heatmap'
import { ChargePriceChart } from './charge-price-chart'
import { CostChart } from './cost-chart'
import { DemoDisclaimer } from './demo-disclaimer'
import { EnergyFlowChart } from './energy-flow-chart'
import { EstimatedPvNote } from './estimated-pv-note'
import { KeyMetric } from './key-metric'
import { LeadDialog } from './lead-dialog'
import { LoadChart } from './load-chart'
import { MarginalBenefitChart } from './marginal-benefit-chart'
import { MonthlyTariffChart } from './monthly-tariff-chart'
import { Num } from './num'
import { KeinSpeichervorschlag } from '@/components/flow/speicherkatalog-hinweise'
import { PrintAssumptionsSnapshot } from './print-assumptions-snapshot'
import { PrintMethodology } from './print-methodology'
import { RecommendationCard } from './recommendation-card'
import { ReportRequestPanel } from './report-request-panel'
import { TariffOptimizationCard } from './tariff-optimization-card'
import { ratesAsOfDateText, ratesAsOfNoticeText } from '@/lib/rates-as-of-copy'
import { TariffSourceNote } from './tariff-source-note'
import { TariffVintageNote } from './tariff-vintage-note'

// Report — ruhig, datendicht, desktop-first, Tablet Pflicht (§6.2). Bewusst ANDERER
// Charakter als die Marketing-Seite. `loadProfile` ist der rohe, client-seitig geparste Lastgang
// (Prinzip 4 — verlässt den Browser nie): die U2-Charts brauchen ihn für die Jahresübersicht, da
// `AnalysisResult.dispatchTrace` bewusst keine Rohreihe trägt (s. `DispatchTrace`-Kommentar).
//
// `result` ist seit U2 Prompt C der aktuell ANGEZEIGTE Stand (`analysis.displayResult` =
// `liveResult ?? result` im Hook) — nach einer Annahmen-Änderung also das live neu berechnete
// Ergebnis. `originalTariff`/`originalFinancial` bleiben die vom Tarif-Schritt (§5) unveränderten
// Werte (für die Formular-Defaults + den Reset-Vergleich im Annahmen-Panel).
export function Report({
  result: netResult,
  priceDisplay = 'net',
  loadProfile,
  batteryCatalog,
  batteryCatalogMeta,
  tariffSource,
  originalTariff,
  originalFinancial,
  recomputing,
  recomputeError,
  isLive,
  existingBattery,
  estimatedPv,
  effectiveInputs,
  onRecompute,
  onResetAssumptions,
  origin,
  country,
}: {
  /** Nur bei `demo` steht der Demo-Vorbehalt am Fuss — s. `DemoDisclaimer`. */
  origin: PdfReportOrigin
  /** Das gerechnete Ergebnis, netto — Quelle jeder Zahl, die in eine Neuberechnung zurückfliesst. */
  result: AnalysisResult
  /** H3: `gross` für Privatkunden — gezeigt wird dann eine Kopie mit Beträgen inkl. USt. */
  priceDisplay?: DisplayPriceBasis
  loadProfile: LoadProfile
  /**
   * K3b: der Katalogstand, gegen den gerechnet wurde. Er ist die Grundlinie des Annahmen-Panels
   * (Vorbelegung UND Ziel von „Zurücksetzen") — bis K3b war das `DEMO_BATTERY_CATALOG`, also ein
   * anderer Katalog als der gerechnete, sobald der echte kommt.
   */
  batteryCatalog: BatteryCandidate[]
  /** K3b: Preisstand und Wirkungsgrad-Herkunft je Gerät — für die Herkunftszeile am Vorschlag. */
  batteryCatalogMeta: Record<string, BatteryCatalogMeta>
  /** B11: Herkunft der Tarifsätze zum ANGEZEIGTEN Lauf; `null` ohne Netzbetreiber-Auswahl. */
  tariffSource: TariffSourceRef | null
  originalTariff: TariffParams
  originalFinancial?: FinancialParams
  recomputing: boolean
  recomputeError: string | null
  isLive: boolean
  /**
   * Delta 17 Teil 2: der in Schritt 2 bestätigte Speicher des Kunden. `undefined` = keine Angabe,
   * dann verhält sich der Report Zeile für Zeile wie vorher.
   *
   * ⚠ Das GERECHNETE Ergebnis dazu steht im Contract (`result.existingBatteryAnalysis`) — hier
   * wird ausschliesslich gelesen, ob der Wirkungsgrad eine Annahme war. Diese eine Zahl stammt
   * nicht vom Kunden und darf im Report nicht als seine erscheinen.
   */
  existingBattery?: ExistingBatteryInput
  /**
   * B22b: die Zusammenfassung der GESCHÄTZTEN PV-Erzeugung, falls eine übernommen wurde.
   *
   * `undefined` heisst „nicht geschätzt" — dann erscheint der Hinweis gar nicht, und der Report
   * verhält sich Zeile für Zeile wie vor B22. Er wird ausdrücklich als eigene Prop gereicht und
   * nicht aus `loadProfile.pvSource` allein abgeleitet: das Feld sagt nur DASS geschätzt wurde,
   * der Hinweis nennt WOMIT (Standort, kWp, Wetterjahre, gemessene Streuung).
   */
  estimatedPv?: EstimatedPvSummary
  /**
   * Delta 18: die Eingangsgrössen GENAU des angezeigten Laufs (`displayInputs` aus `useAnalysis`).
   *
   * ── ⚠ WARUM DAS FREITEXTFELD DIESEN STAND BRAUCHT UND NICHT `originalTariff`/`originalFinancial`
   * Die beiden `original*` sind der Stand aus Schritt 2 und zugleich das Ziel von „Zurücksetzen".
   * Für eine VORSCHAU wären sie der falsche Bezugspunkt: sie zeigte dann Änderungen gegenüber
   * etwas, das der Nutzer gar nicht mehr vor sich hat. Schlimmer noch — hätte er zuvor im
   * Annahmen-Panel etwas eingestellt, baute eine daraus abgeleitete Neuberechnung genau diese
   * Einstellung still wieder ab. Dieselbe Klasse von stillem Verlust wie beim Batterie-Preset
   * (Nachtrag zu Delta 17 Teil 2).
   *
   * `null` nur theoretisch (der Hook füllt es im selben Schritt, in dem das Ergebnis entsteht) —
   * dann sind die Werte aus Schritt 2 die beste verfügbare Aussage.
   */
  effectiveInputs: AnalysisRunInputs | null
  onRecompute: (input: RecomputeInput) => void
  onResetAssumptions: () => void
  /** Land des Projekts — wählt Monatsnamen und Datumsformat der Charts; fehlt = Vorgabeland. */
  country?: Country
}) {
  const result = useMemo(
    // Erst die Speicher-Zahlen gegen den günstigsten Weg ohne Speicher, dann die Anzeigebasis.
    () =>
      analysisForDisplay(
        analysisWithOwnContract(analysisWithStorageEconomics(netResult)),
        priceDisplay,
      ),
    [netResult, priceDisplay],
  )
  // Batterie, deren Energiefluss-Chart + Annahmen-Panel-Felder (Wirkungsgrad/Preis) gerade
  // angezeigt werden (§6.2 „aktuell angezeigte Batterie") — unabhängig von der Empfehlung, per
  // Dropdown im Chart wählbar (auch eine `static`-Alternative, um den Fallback zu sehen).
  /*
   * ⚠ IMMER ein KATALOG-Kandidat, auch im Bestandsfall. Die Auswahl steuert das Annahmen-Panel
   * (Wirkungsgrad/Preis der angezeigten Batterie) und die Delta-18-Freitextanfrage — beide
   * arbeiten ausschliesslich auf Katalog-Geräten. Die bestehende Anlage des Kunden lässt sich dort
   * bewusst nicht bearbeiten: ihre Werte hat er in Schritt 2 angegeben, und sie sind keine
   * Annahme, an der man drehen könnte (s. Handover, offener Punkt).
   */
  const [selectedBatteryId, setSelectedBatteryId] = useState(result.recommendation?.batteryId ?? '')

  /** Delta 18: erzwingt einen Neuaufbau des Annahmen-Panels nach einer Änderung per Freitext. */
  const [assumptionsKey, setAssumptionsKey] = useState(0)

  /*
   * Die Grundlinie des Annahmen-Panels: Vorbelegung seiner Felder UND das Ziel von „Zurücksetzen".
   *
   * Seit dem 01.09.2026 ist das schlicht der unveränderte Katalog. Bis dahin wurde hier ein
   * bestätigtes Batterie-Preset eingerechnet, weil der Speicher des Kunden ein Override auf einen
   * Katalog-Kandidaten war — er ist es nicht mehr (er wird daneben simuliert), und der Katalog ist
   * damit wieder das, was er auch vor Delta 17 Teil 2 war.
   *
   * K3b: und es ist DERSELBE Stand, gegen den gerechnet wurde — hereingereicht statt aus einem
   * Modul gelesen. Ein hier gelesener Platzhalter-Katalog hätte das Annahmen-Panel auf Geräte
   * zurückgesetzt, die in der Rechnung gar nicht vorkamen.
   */
  const baselineCatalog = batteryCatalog

  /* K3b-2: ohne Empfehlung ist auch `perBattery` leer — `recommended` bleibt dann `undefined`,
     und jeder speicherbezogene Kasten darunter hängt bereits an genau dieser Bedingung. */
  const recommendedId = result.recommendation?.batteryId
  const recommended =
    (recommendedId === undefined
      ? undefined
      : result.perBattery.find((p) => p.battery.id === recommendedId)) ?? result.perBattery[0]
  // 2–3 Alternativen (Pflichtenheft §3.8/§6.2), nicht der komplette Katalog-Rest — `perBattery`
  // ist bereits vollständig nach `netSavingOverHorizon` sortiert (§3.8), also sind das die
  // nächstbesten Kandidaten direkt hinter der Empfehlung.
  // Heimspeicher ohne jede Ersparnis, weil kein Börsenpreis gerechnet ist: der Hinweis ersetzt die
  // ganze Speicher-Strecke (Karten, Alternativen, Kapp-Linie, Ladeverhalten, Grössen-Diagramm).
  const dynamicTariffHint = dynamicTariffHintKind(result)
  const alternatives = dynamicTariffHint
    ? []
    : result.perBattery.filter((p) => p !== recommended).slice(0, 3)
  const a = result.assumptions
  const ratesAsOfNotice = ratesAsOfNoticeText(result, loadProfile)
  const noRecommendation = result.noRecommendationReason && (
    <KeinSpeichervorschlag reason={result.noRecommendationReason} />
  )

  /*
   * ── DIE BESTANDSANLAGE DES KUNDEN ──────────────────────────────────────────────────────────────
   * Hat der Kunde in Schritt 2 seinen eigenen Speicher angegeben, ist ER der primäre Block dieses
   * Reports — nicht eine Empfehlung, die er nicht braucht. Für ihn weist der Report weder
   * Investition noch Amortisation aus: die Anschaffung ist bezahlt, und beide Zahlen beantworten
   * eine Kaufentscheidung, die längst gefallen ist.
   *
   * ⚠ SEIT DEM 01.09.2026 KOMMT DAS ERGEBNIS AUS DEM CONTRACT, NICHT AUS EINER ABLEITUNG. Bis
   * dahin wurde der Bestandseintrag über die Kennung eines Overrides in `perBattery` gesucht — er
   * WAR ein Katalog-Kandidat, und der Kunde bekam dessen Kapazität vorgerechnet statt seiner. Der
   * Worker simuliert die Anlage jetzt mit ihren exakten Werten ausserhalb des Rankings
   * (`existingBatteryAnalysis`); es gibt hier nichts mehr zu suchen und nichts zuzuordnen.
   *
   * ⚠ Der KATALOG-Lauf (`perBattery`/`recommendation`) bleibt davon unberührt und liefert
   * unverändert alle fünf Kandidaten — er ist die Grundlage der Zusatzspeicher-Szenarien darunter.
   */
  const existingAnalysis = result.existingBatteryAnalysis
  const isExisting = existingAnalysis != null
  /** Der Block, der oben steht: die Anlage des Kunden, sonst die Empfehlung. */
  const primaryEntry = existingAnalysis?.entry ?? (dynamicTariffHint ? undefined : recommended)
  /* §6.2-Vorbehalt an jeder Ersparnis-Aufschlüsselung — derselbe Wortlaut wie im Methodik-Kapitel, ohne die Obergrenzen-Zahl. */
  const dispatchNote = dispatchMethodText({
    analysis: result,
    isStandardProfile: loadProfile.source === 'standard_profile',
    withUpperBound: false,
  })
  /* Nach-Steuer-Richtwert an jeder Katalog-Karte — nur, wo die Engine ihn gerechnet hat. */
  const taxProp = result.assumptions.tax
    ? { assumptions: result.assumptions.tax, horizonYears: result.assumptions.horizonYears }
    : undefined

  // Teiljahres-Verzerrung der KERN-Kennzahl (§3.5): ein `monthly_*`-Modell mittelt/summiert über die
  // 12 Monate — bei < 12 belegten Monaten ist der abgerechnete Leistungswert oben nicht aussagekräftig
  // (leere Monate flossen früher als 0 in die Mittelung, verdünnten den realen Peak auf ~1/12; die
  // Engine nimmt sie jetzt aus der Mittelung, doch eine Mittelung über 1 von 12 Monaten bleibt fachlich
  // schwach). Wird PROMINENT oben neben der Kennzahl gezeigt (nicht nur in der Datenqualitäts-Box, die
  // beim Live-Test überscrollt wurde). Rein abgeleitet aus dem Contract (`coveredMonths` + `billingModel`)
  // — kein zweiter Zustand: verschwindet automatisch, sobald `billingModel` (via Shortcut ODER
  // Annahmen-Panel) auf `annual_max` wechselt.
  const showPartialYearWarning =
    a.billingModel !== null &&
    a.billingModel.startsWith('monthly') &&
    result.dataQuality.coveredMonths < 12

  /*
   * Grosse zusammenhängende Datenlücke (§3.3) — ein EIGENER Hinweis neben der Teiljahres-Warnung
   * darüber, und ausdrücklich nicht derselbe Satz.
   *
   * Die beiden sagen Verschiedenes: dort FEHLT ein Zeitraum (< 12 belegte Monate, das Modell kann
   * nicht mitteln, was es nicht hat), hier sieht der Zeitraum VOLLSTÄNDIG aus und hat trotzdem
   * keine Substanz — die Slots existieren, ihre Werte sind aber linear zwischen den Rändern
   * aufgefüllt. Genau das ist die gefährlichere Lage: eine Lastspitze innerhalb der Lücke kann in
   * keiner Zahl dieses Reports auftauchen, und nichts an der Kern-Kennzahl sieht danach aus.
   * Zusammengelegt bekäme der Nutzer für zwei verschiedene Datenmängel eine Meldung, aus der er
   * nicht ableiten kann, was er tun soll (anderer Zeitraum vs. vollständiger Lastgang).
   *
   * Rein aus dem Contract abgeleitet (`dataQuality.largestGapSlots`) — dieselbe Zahl, die der
   * Parser beim Interpolieren gemessen hat, keine zweite Rechnung. Die Schwelle ist VORLÄUFIG und
   * steht als einzelne Konstante (s. `LARGE_GAP_SLOTS_THRESHOLD`, Delta 14 Punkt 9). Ein älteres
   * Ergebnis ohne das Feld (`undefined`) fällt hier still durch — kein Hinweis statt eines Fehlers.
   */
  const largestGapSlots = result.dataQuality.largestGapSlots
  const showLargeGapWarning = largestGapSlots > LARGE_GAP_SLOTS_THRESHOLD
  const largestGapDays = Math.round(largestGapSlots / 96)

  /*
   * Delta 8 / 9b-1 — der Lastgang ist SYNTHETISCH (Standardprofil aus einer Verbrauchsangabe).
   *
   * Der Hinweis steht direkt unter der Kern-Kennzahl und nicht in der Datenqualitäts-Box weiter
   * unten, aus demselben Grund wie die Teiljahres-Warnung: er QUALIFIZIERT genau die Zahl darüber.
   * Der abgerechnete Leistungswert ist hier die Spitze einer Durchschnittskurve, also keine
   * gemessene Spitze — das muss neben ihr stehen, nicht drei Bildschirmhöhen darunter.
   *
   * Abgeleitet aus `loadProfile.source` und damit aus derselben Eigenschaft, an der die Engine die
   * Spitzenkappung abschaltet (`peakShavingBlockers`) — kein zweiter Zustand, der auseinanderlaufen
   * könnte. Sichtbar am Bildschirm UND im Druck: auf einem weitergereichten Blatt ist die Herkunft
   * der Zahlen die wichtigste Angabe überhaupt.
   */
  const isStandardProfile = loadProfile.source === 'standard_profile'

  /*
   * ── Delta 18: DER AKTUELL WIRKSAME STAND ────────────────────────────────────────────────────
   * Bezugspunkt der Vorschau UND Grundlage jeder daraus gebauten Neuberechnung. Er kommt aus dem
   * ANGEZEIGTEN Lauf, nicht aus Schritt 2 (s. `effectiveInputs`): `assumptions` sagt, womit der
   * Worker gerechnet hat, `perBattery[…].battery` ist der tatsächlich benutzte Katalog-Eintrag
   * (inklusive Preset und Panel-Änderung), und `financial` steht nur in den Eingaben.
   */
  const effectiveTariff = effectiveInputs?.tariff ?? originalTariff
  const effectiveFinancial = effectiveInputs?.financial ?? originalFinancial
  // ⚠ Aus dem NETTO-Ergebnis: Preis und Wirkungsgrad dieses Geräts gehen per Freitext-Änderung
  // zurück in die Rechnung (`requestCurrent`), und die rechnet netto.
  const netRecommended = netResult.perBattery.find((p) => p.battery.id === recommended?.battery.id)
  const selectedEntry =
    netResult.perBattery.find((p) => p.battery.id === selectedBatteryId) ?? netRecommended
  const selectedBattery =
    selectedEntry?.battery ??
    baselineCatalog.find((b) => b.id === selectedBatteryId) ??
    baselineCatalog[0]

  /* K3b-2: `null` ohne Katalog-Gerät — die beiden Grössen ganz unten sind BATTERIEwerte, und
     das Panel, das sie liest, entfällt dann ohnehin (s. unten). */
  const requestCurrent: ReportRequestCurrent | null = !selectedBattery ? null : {
    billingModel: a.billingModel,
    horizonYears: a.horizonYears,
    subsidyPercent: effectiveFinancial?.subsidyPercent ?? null,
    fixedSubsidyEur: effectiveFinancial?.fixedSubsidyEur ?? null,
    depreciationYears: effectiveFinancial?.depreciationYears ?? null,
    taxRatePercent: effectiveFinancial?.taxRatePercent ?? null,
    roundTripEfficiencyPercent: selectedBattery.roundTripEfficiency * 100,
    pricePerKwh: selectedBattery.pricePerKwh,
  }

  /*
   * ── Delta 18: DIE ÜBERSETZUNG IN EINE NEUBERECHNUNG ─────────────────────────────────────────
   * Es entsteht KEIN neuer Mechanismus: gebaut wird dasselbe `RecomputeInput`, das auch das
   * Annahmen-Panel liefert, und es geht durch denselben `onRecompute`. Alles, was der Satz nicht
   * erwähnt, reist unverändert mit — ein Feld wegzulassen hiesse, es still auf den Stand von
   * Schritt 2 zurückzusetzen.
   */
  function applyReportRequest(changes: ProposedChange[]) {
    const numberFor = (field: ReportRequestField): number | undefined => {
      const hit = changes.find((c) => c.field === field)
      return typeof hit?.to === 'number' ? hit.to : undefined
    }
    const billing = changes.find((c) => c.field === 'billingModel')?.to as BillingModel | undefined

    const subsidyPercent = numberFor('subsidyPercent')
    const fixedSubsidyEur = numberFor('fixedSubsidyEur')
    const depreciationYears = numberFor('depreciationYears')
    const taxRatePercent = numberFor('taxRatePercent')
    /*
     * Auf dem wirksamen Stand aufgesetzt, nicht auf `originalFinancial`. `investitionsfreibetrag-
     * Percent` und `note` reisen dadurch von selbst mit — sie sind in keinem der beiden Wege
     * editierbar und dürfen trotzdem nicht verschwinden.
     *
     * Eine erneute zod-Prüfung findet hier bewusst NICHT statt: die Grenzen (0–100 %, positiv)
     * stehen bereits in `parseReportRequestExtraction` und sind wortgleich die aus
     * `financialParamsSchema`; die unveränderten Felder stammen aus einem bereits geprüften Stand.
     * Eine zweite Prüfung mit stillem Rückfall fügte einen Pfad hinzu, auf dem eine Angabe des
     * Nutzers lautlos verschwände, ohne Sicherheit hinzuzufügen.
     */
    const touchesFinancial =
      subsidyPercent !== undefined ||
      fixedSubsidyEur !== undefined ||
      depreciationYears !== undefined ||
      taxRatePercent !== undefined
    const financial: FinancialParams | undefined =
      touchesFinancial || effectiveFinancial
        ? {
            // Die Förder-Modi schliessen einander aus: ein Prozent- oder Fixbetrag ersetzt die Programme.
            ...(subsidyPercent !== undefined || fixedSubsidyEur !== undefined
              ? { ...effectiveFinancial, subsidyPrograms: undefined }
              : effectiveFinancial),
            ...(subsidyPercent !== undefined ? { subsidyPercent } : {}),
            ...(fixedSubsidyEur !== undefined ? { fixedSubsidyEur } : {}),
            ...(depreciationYears !== undefined ? { depreciationYears } : {}),
            ...(taxRatePercent !== undefined ? { taxRatePercent } : {}),
          }
        : undefined

    /* Erreichbar nur über das Panel, und das steht nur mit Katalog-Gerät — die Prüfung ist der
       Typ-Abschluss, kein eintretender Zustand. */
    if (!selectedBattery || !requestCurrent) return
    const efficiencyPercent = numberFor('roundTripEfficiencyPercent')
    const pricePerKwh = numberFor('pricePerKwh')
    /*
     * ⚠ DIE EINZIGE STELLE, AN DER PROZENT ZU BRUCHTEIL WIRD — wie in `battery-text-panel.tsx`
     * und aus demselben Grund: zweimal umgerechnet wäre der Wirkungsgrad 0,9 %, eine Zahl, die
     * durch jede Schemaprüfung liefe und die Ersparnis lautlos vernichtete.
     *
     * Nennt der Satz keine der beiden Batteriegrössen, reist der WIRKSAME Override unverändert
     * mit — nicht `undefined`. Sonst verlöre dieser Weg ein bestätigtes Preset und eine
     * Panel-Änderung, also genau der Defekt, der im Nachtrag zu Delta 17 Teil 2 behoben wurde.
     */
    const batteryOverride =
      efficiencyPercent !== undefined || pricePerKwh !== undefined
        ? {
            batteryId: selectedBattery.id,
            roundTripEfficiency:
              (efficiencyPercent ?? requestCurrent.roundTripEfficiencyPercent) / 100,
            pricePerKwh: pricePerKwh ?? requestCurrent.pricePerKwh,
            /*
             * Ein Override betrifft ausschliesslich einen KATALOG-Kandidaten — die bestehende
             * Anlage des Kunden ist seit dem 01.09.2026 keiner mehr (sie wird ausserhalb von
             * `perBattery` simuliert und lässt sich hier gar nicht auswählen). `catalog_preset`
             * ist damit die einzige Herkunft, die noch entstehen kann; das Feld bleibt am Typ,
             * weil das Analyse-Bündel es seit Fassung 3 führt.
             */
            source: 'catalog_preset' as const,
          }
        : effectiveInputs?.batteryOverride

    onRecompute({
      tariff: billing ? { ...effectiveTariff, billingModel: billing } : effectiveTariff,
      financial,
      horizonYears: numberFor('horizonYears') ?? a.horizonYears,
      batteryOverride,
    })
    /*
     * Das Annahmen-Panel hält seine Felder in lokalem Zustand, der aus den Werten beim MOUNTEN
     * stammt. Nach einer Änderung von hier zeigte es sonst weiter die alten Zahlen — und der
     * nächste Klick dort schickte sie zurück und machte diese Änderung still rückgängig. Der
     * Schlüsselwechsel baut es neu auf, mit den jetzt wirksamen Werten als Vorbelegung; sein
     * Ziel für „Zurücksetzen" bleibt davon unberührt (`original*`).
     */
    setAssumptionsKey((n) => n + 1)
  }

  // Shortcut „Mit Jahreshöchstwert rechnen": GENAU derselbe Recompute-Pfad wie das Annahmen-Panel
  // (§6.2, Prompt C) — `onRecompute` → Worker `recompute`. KEIN zweiter Umschalt-Mechanismus: der
  // neue `billingModel` fließt über das Ergebnis zurück und das Panel spiegelt ihn (liveBillingModel).
  // Horizont bleibt der aktuell angezeigte; der Rest = Original-Annahmen (Fresh-Report-Fall).
  function handleSwitchToAnnualMax() {
    onRecompute({
      tariff: { ...originalTariff, billingModel: 'annual_max' },
      financial: originalFinancial,
      horizonYears: a.horizonYears,
    })
  }

  // [ABGELEITET, keine Contract-Zahl] Roher Leistungspreis-Satz (€/kW·a) direkt aus den Ist-Kosten,
  // über dieselbe Umrechnung, mit der die Engine sie bildet (`demandChargeKwPerYear`) → exakt der
  // €/kW·a-Satz, auch bei `monthly_max_sum` (dort ist `billedKw` eine Monatssumme). Basis für
  // die KONTRAFAKTISCHE Kostengröße je angeklickter Spitze in Chart 1 (was diese Spitze allein an
  // Leistungsentgelt trüge, wäre sie der abgerechnete Höchstwert ihrer Periode) — bewusst NICHT die
  // Ersparnis (die richtet sich je Periode nur nach der höchsten Spitze; s. LoadChart-Popover). Die
  // perioden-spezifische Umrechnung (monthly_* → ÷12) macht das Chart selbst am
  // `billingModel`. `null` bei billedKw = 0 (leeres/rein einspeisendes Profil) — dann keine Spitzen.
  const leistungspreisRatePerKwYear =
    result.current.billedKw > 0 && !result.current.networkTier
      ? result.current.leistungspreisCostPerYear /
        demandChargeKwPerYear(
          result.current.billedKw,
          result.assumptions.billingModel,
          result.dataQuality.coveredMonths,
        )
      : null

  /*
   * ── DREI KÄSTEN, DIE JE NACH FALL AN VERSCHIEDENEN STELLEN STEHEN ──────────────────────────────
   * Als Konstanten und nicht zweimal ausgeschrieben: die beiden Anordnungen unterscheiden sich in
   * der PLATZIERUNG, nicht im Inhalt — zwei Kopien liefen beim nächsten Umbau auseinander, und
   * dann sähe derselbe Kunde je nach Fall zwei verschiedene Charts.
   */

  /*
   * ⚠ DER KOSTENVERGLEICH ENTFÄLLT IM BESTANDSFALL ERSATZLOS.
   *
   * Er zeigt kumulierte Kosten mit/ohne Batterie samt Break-even — und die Linie MIT Batterie beginnt bei
   * `netInvestment` (s. `buildYearSeries` in `cost-chart.tsx`). Für ein Zusatzgerät wäre das die
   * falsche Kurvenform: verglichen würde dort nicht „mit gegen ohne Batterie", sondern „mit
   * gegen ohne ZUSATZgerät", also eine Differenz gegen eine Differenz. Diese Kurve gibt es nicht,
   * und eine mit der bestehenden Ersparnis vermischte wäre eine Kaufbegründung mit fremdem Geld.
   *
   * Eine Fassung „ohne Investitionsachse" wäre ebenfalls kein Ersatz: übrig blieben zwei Geraden
   * mit konstantem Abstand, also nichts, was die Jahresersparnis als Zahl nicht schon sagt. Der
   * Kasten bleibt deshalb an die Katalog-Empfehlung gebunden und erscheint nur dort, wo es diese
   * Empfehlung als primäre Aussage gibt — im Bestandsfall gar nicht.
   */
  /* ⚠ K3b-2: Die Bedingung steht am KASTEN und nicht mehr nur am Chart darin. Ohne Empfehlung
     blieben sonst Überschrift und Unterzeile stehen — „Kostenvergleich mit/ohne Batterie" über
     einer leeren Fläche, im echten Report gemessen. */
  const plannedPv = costsIncludePlannedPv({ loadProfile })
  const ratesAsOfDate = ratesAsOfDateText(result)
  const costed = { ...result, costsIncludePlannedPv: plannedPv }
  /** Läuft der empfohlene Speicher im Festpreis, entfallen Wert der Ladesteuerung und Ladepreis. */
  const fixedTariffName = fixedStorageTariffName(costed)
  /** Aufschlüsselung einer Katalog-Karte: worauf ihre Ersparnis sich bezieht und was der Tarif kostet. */
  const gapOf = (entry: BatteryRoiEntry) => {
    const { path, tariffGapEur } = storageEconomicsOf(result, entry)
    if (!path || isPlainDynamic(path)) return undefined
    return {
      against: againstBestText(costed, path),
      label: tariffGapLabel(costed, path),
      eur: tariffGapEur,
    }
  }
  const costChartBox = recommended && !dynamicTariffHint ? (
    <div className="rounded-lg border border-border bg-surface p-6 print:break-inside-avoid">
      <p className="mb-1 text-sm font-medium text-ink">Kostenvergleich mit/ohne Batterie</p>
      <p className="mb-3 text-xs text-text-muted">
        Nicht die ganzen Stromkosten, sondern nur was die Batterie daran ändert, über{' '}
        {a.horizonYears} Jahre aufsummiert; darunter die Ersparnis nach Kategorie
      </p>
      <CostChart
        entry={recommended}
        currentLeistungspreisCostPerYear={result.current.leistungspreisCostPerYear}
        horizonYears={a.horizonYears}
        tariffGap={gapOf(recommended)}
      />
    </div>
  ) : null

  /*
   * ── DER MONATSVERGLEICH „IST vs. aWATTar" (01.09.2026) ─────────────────────────────────────
   * Steht im Bestandsfall an der Stelle, die der Kostenvergleich dort freigemacht hat (s. oben):
   * Für einen Kunden mit Anlage ist die offene Frage nicht mehr „welche Batterie kaufe ich",
   * sondern „was zahle ich am Netz — heute und mit einem anderen Stromvertrag".
   *
   * ⚠ `null`, WENN DER HEBEL NICHT BERECHENBAR IST — und dann entfällt die Sektion ERSATZLOS,
   * nicht als leere Box mit Überschrift. Die Bedingung ist genau eine (`monthlyComparison`
   * vorhanden); eine hier nachgebaute Zweitprüfung an `status.computable` könnte davon abweichen,
   * und die Frage „darf ich diese Zahlen zeigen" hat einen Ort.
   *
   * ⚠ SEIT D7 STEHT DER KASTEN IN BEIDEN ZWEIGEN — und die Bedingung dafür bleibt die EINE oben.
   * Seit 25.09.2026 trägt die Speicherreihe ohne Bestandsanlage das bestgereihte Katalog-Gerät,
   * auch wenn es sich im Betrachtungszeitraum nicht rechnet (`compute-analysis.ts`).
   *
   * ⚠ Im Katalog-Zweig ERSETZT er den Kostenvergleich NICHT: dort ist die Kauffrage offen, und der
   * Kostenverlauf ist das Bild dazu. Er steht über beiden Kästen, weil er die volle Breite braucht
   * (s. unten) — dieselbe Stellung wie im Bestandsfall.
   */
  const tariffName = dynamicTariffOf(result).name
  // Geplante, abgezogene PV: heute fehlt keine Einspeisung (PDF: `dataQualityNoticeOf`).
  const dataQualityWarnings = result.dataQuality.warnings.filter(
    (w) => !(plannedPv && w === IMPORT_ONLY_WITHOUT_PV_WARNING),
  )
  const monthlyComparison =
    result.tariffOptimization?.computable === true
      ? result.tariffOptimization.monthlyComparison
      : undefined
  const contractWithoutPv = contractChangeWithoutPvOf(result)
  const contractNote =
    isOwnContract(result) && monthlyComparison?.currentTariffEur
      ? contractPriceNote(
          contractWithoutPv ??
            sumCovered(monthlyComparison.currentTariffEur) -
              sumCovered(monthlyComparison.comparisonTariffEur!),
          contractWithoutPv !== null
            ? 'pro Jahr'
            : `über die ${result.dataQuality.coveredDays} gemessenen Tage`,
          contractWithoutPv === null && plannedPv,
        )
      : null
  /*
   * ⚠ ÜBER BEIDE SPALTEN. Gemessen: in einer halben Spalte ist die Zeichenfläche rund 300 px
   * breit, und 12 Monate × 3 Reihen ergeben dort 2 px schmale Balken — eine Abbildung, die man
   * nicht mehr lesen kann. Der Kasten steht deshalb an der Stelle, die der Kostenvergleich im
   * Bestandsfall freigemacht hat (erster Eintrag dieses Rasters), nimmt aber die volle Breite.
   * Im Druck ist das Raster ohnehin einspaltig (`print:grid-cols-1`).
   *
   * ⚠ `print:col-span-1` IST NICHT REDUNDANT, SONDERN DER FIX EINES GEMESSENEN DRUCKFEHLERS
   * (02.09.2026, am echten PDF): A4 minus Rand sind rund 700 px — dort ist `sm:` (640 px) noch
   * AKTIV, `sm:col-span-2` galt also auch im Druck. Ein Element, das zwei Spalten überspannt,
   * erzeugt in einem einspaltigen Raster eine zweite, IMPLIZITE Spalte; das Raster wurde dadurch
   * breiter als das Blatt, und die beiden folgenden Kästen (Energiefluss, „Nächster Schritt")
   * rutschten übereinander und über den linken Blattrand hinaus — beide Textblöcke waren
   * übereinander lesbar. Die Spaltenzahl allein zu ändern genügt hier nicht; die Spanne muss mit.
   */
  const monthlyTariffBox = monthlyComparison ? (
    <div className="sm:col-span-2 print:col-span-1">
      <MonthlyTariffChart
        comparison={monthlyComparison}
        isExisting={isExisting}
        storageNote={catalogStorageNote(result)}
        country={country}
        levyComponents={result.assumptions.levyComponents}
        tariffName={tariffName}
        plannedPv={plannedPv}
        ratesAsOfDate={ratesAsOfDate}
      />
      {contractNote && <p className="mt-2 text-sm text-text">{contractNote}</p>}
    </div>
  ) : null

  /*
   * ⚠ IM BESTANDSFALL ZEIGT DER ENERGIEFLUSS DIE ANLAGE DES KUNDEN, NICHT DEN KATALOG.
   *
   * Der Chart illustriert den primären Block darüber — und das ist dort SEIN Speicher. Ein
   * Tagesverlauf eines Geräts, das er erst kaufen müsste, wäre in seiner eigenen Auswertung die
   * falsche Kurve (dieselbe Überlegung wie bei der Kapp-Linie im Lastgang-Chart).
   *
   * Die Auswahlliste entfällt dabei: es gibt genau einen Eintrag, und `selectedBatteryId` bleibt
   * ein Katalog-Kandidat für das Annahmen-Panel (s. dort). Ein Dropdown, das diese Kennung
   * überschreiben könnte, würde das Panel auf einen Eintrag zeigen lassen, den es nicht führt.
   */
  const measuredPeaks = result.assumptions.estimatedPvPeakMode === 'measured_peaks'
  const energyFlowBox = existingAnalysis ? (
    <EnergyFlowChart
      perBattery={[existingAnalysis.entry]}
      selectedBatteryId={existingAnalysis.entry.battery.id}
      onSelectBattery={setSelectedBatteryId}
      timeZone={loadProfile.timezoneMeta}
      country={country}
      measuredPeaks={measuredPeaks}
    />
  ) : result.perBattery.length > 0 && !dynamicTariffHint ? (
    <EnergyFlowChart
      perBattery={result.perBattery}
      selectedBatteryId={selectedBatteryId}
      onSelectBattery={setSelectedBatteryId}
      timeZone={loadProfile.timezoneMeta}
      country={country}
      measuredPeaks={measuredPeaks}
    />
  ) : null

  const nextStepBox = (
    <div className="flex flex-col justify-center gap-3 rounded-lg border border-border bg-surface p-6 print:break-inside-avoid">
      <p className="text-sm font-medium text-ink">Nächster Schritt</p>
      {/*
        `recommendation.rationale` beschreibt den empfohlenen KAUF („spart X, amortisiert in Y").
        Neben einer bestehenden Anlage wäre das die Antwort auf eine andere Frage: dort ist nicht
        der Kauf EINES Speichers offen, sondern der eines ZUSÄTZLICHEN — und den beantwortet der
        Abschnitt darunter mit den inkrementellen Zahlen, nicht mit dieser Zeile.
      */}
      <p className="text-sm text-text-muted">
        {isExisting
          ? 'Ihr Speicher ist oben mit Ihren exakten Angaben durchgerechnet. Ob sich daneben ein zusätzliches Gerät lohnt, steht im Abschnitt darunter.'
          : /* K3b-2: ohne Empfehlung gibt es keinen Kauf zu begründen — der Kasten nennt dann,
               was dieser Report beantwortet, und der Hinweis oben sagt warum. */
            (dynamicTariffHint
              ? `Dieser Report zeigt Ihren Lastgang und Ihre Stromkosten ${plannedPv ? 'mit der geplanten PV' : 'heute'}. Einen Speichervorschlag enthält er nicht — der Grund steht oben.`
              : result.recommendation && recommended
                ? recommendationRationaleText(
                    recommended.battery.name,
                    result.recommendation.rationale,
                    isAnnualized(recommended),
                    hasEnteredSubsidy(recommended),
                    againstBestText(costed, storageEconomicsOf(result, recommended).path),
                  )
                : `Dieser Report zeigt Ihren Lastgang, Ihre Stromkosten ${plannedPv ? 'mit der geplanten PV' : 'heute'} und den Vergleich mit den Börsenpreisen. Einen Speichervorschlag enthält er nicht — der Grund steht oben.`)}
      </p>
      <div className="print:hidden">
        <LeadDialog />
      </div>
    </div>
  )

  /*
   * ── WANN LÄDT DER SPEICHER, UND ZU WELCHEM PREIS? (02.09.2026) ─────────────────────────────
   * Beide Kästen lesen den Trace des PRIMÄREN Blocks — im Bestandsfall also die Anlage des Kunden,
   * sonst die Empfehlung. Dieselbe Wahl wie bei der Kapp-Linie im Lastgang-Chart: ein Fahrplan
   * eines Geräts, das der Kunde erst kaufen müsste, wäre in seiner eigenen Auswertung die falsche
   * Kurve.
   *
   * ⚠ EIN EIGENER, VOLLBREITER ABSCHNITT — NICHT IM INNEREN `sm:grid-cols-2`-RASTER. Dort ist die
   * Zeichenfläche rund 300 px breit; eine Heatmap mit 12 Spalten und ein Preis-Chart mit 12 Monaten
   * × 2 Balken sind darin nicht mehr lesbar (dieselbe Messung, die den Monatsvergleich über beide
   * Spalten gestellt hat).
   *
   * ⚠ DER LADEPREIS ERSCHEINT NUR, WENN DAS FELD DA IST — und die Engine setzt es ausschliesslich
   * bei einer echten Preiskurve (`trace.ts`). Keine zweite Prüfung an `tariffOptimization` hier:
   * die Frage „darf ich diese Zahlen zeigen" hat einen Ort. Fehlt es, entfällt der Kasten
   * ERSATZLOS — keine leere Box, und die Heatmap daneben bleibt stehen.
   */
  const primaryTrace = primaryEntry?.dispatchTrace
  const hourFlow = primaryTrace?.batteryFlowByHourMonth
  const chargePrice = fixedTariffName === null ? primaryTrace?.monthlyChargePrice : undefined
  const dispatchInsightSection =
    primaryEntry && (hourFlow || chargePrice) ? (
      <section
        /*
         * `print-compact` (globals.css): beide Kästen im Druck um 15 % verkleinert. Am Bildschirm
         * stehen sie nebeneinander, im Druck untereinander über die volle Blattbreite — in
         * Originalgrösse belegten sie dort je rund zwei Drittel einer Seite und schoben den Rest
         * des Reports über zwei fast leere Blätter. Der Massstab ist der einzige Hebel, der beide
         * gemeinsam trifft: die Heatmap ist ein CSS-Raster, der Preis-Chart ein Recharts-SVG.
         */
        className="print-compact grid gap-6 lg:grid-cols-2 print:grid-cols-1"
        data-testid="dispatch-einblick"
      >
        {hourFlow && (
          <BatteryFlowHeatmap
            grid={hourFlow}
            batteryName={primaryEntry.battery.name}
            country={country}
            fixedTariff={fixedTariffName !== null}
          />
        )}
        {chargePrice && <ChargePriceChart price={chargePrice} country={country} />}
      </section>
    ) : null

  const alternativesAccordion =
    alternatives.length > 0 ? (
      <Accordion
        type="single"
        collapsible
        className="rounded-lg border border-border bg-surface px-4 print:hidden"
      >
        <AccordionItem value="alternatives" className="border-b-0">
          <AccordionTrigger>{alternatives.length} Alternativen ansehen</AccordionTrigger>
          <AccordionContent>
            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              {alternatives.map((entry) => (
                <RecommendationCard
                  tariffName={tariffName}
                  plannedPv={plannedPv}
                  ratesAsOfDate={ratesAsOfDate}
                  key={entry.battery.id}
                  entry={entry}
                  catalogMeta={batteryCatalogMeta[entry.battery.id]}
                  tax={taxProp}
                  tariffGap={gapOf(entry)}
                  dispatchNote={dispatchNote}
                  subsidyPrograms={result.assumptions.subsidyPrograms}
                />
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    ) : null

  /*
   * Der Grenznutzen über den Katalog: was bleibt bei welcher Grösse netto übrig? Steht ÜBER der
   * Alternativen-Aufklappliste — die Karten darin beantworten „welches Gerät", die Kurve davor die
   * vorgelagerte Frage „welche Grösse überhaupt", und die ist ohne Aufklappen zu sehen.
   */
  const catalogMarginalBenefit =
    result.perBattery.length > 0 && !dynamicTariffHint ? (
      <MarginalBenefitChart points={result.perBattery} horizonYears={a.horizonYears} variant="catalog" />
    ) : null

  /*
   * ── LOHNT SICH EIN ZUSÄTZLICHER SPEICHER? (01.09.2026) ─────────────────────────────────────
   * Die Frage, die ein Bestandskunde tatsächlich hat — und die der Report bis heute nicht
   * beantwortet hat: er zeigte stattdessen eine Empfehlung für den Neukauf EINES Speichers, als
   * hätte der Kunde keinen.
   *
   * Gerechnet ist je Katalog-Kandidat ein KOMBINIERTER Speicher (Bestand + Gerät), ausgewiesen ist
   * die Differenz zum Bestand allein (s. Worker). Die Sortierung kommt aus dem Contract und folgt
   * derselben Regel wie das Katalog-Ranking.
   *
   * ⚠ GEZEIGT WIRD EIN KANDIDAT NUR, WENN ER SICH IM BETRACHTUNGSZEITRAUM RECHNET —
   * `netSavingOverHorizon > 0`, also `Jahresersparnis × Horizont − Nettoinvestition > 0`
   * (`calculateRoi`, §3.9). Bis zum 01.09.2026 stand hier `totalSavingPerYear > 0`, und diese
   * Bedingung war zu schwach: an einem realen Bestandsfall lieferten ALLE fünf Kandidaten eine
   * technisch positive, wirtschaftlich aber bedeutungslose Ersparnis (€ 22–32 im Jahr bei
   * € 6.750 Investition — Amortisation 250 bis 410 Jahre). Der Filter griff nicht, und der Report
   * legte einem Kunden fünf Kaufoptionen vor, von denen keine je zurückkommt.
   *
   * ⚠ Es ist bewusst KEINE neue Schwelle erfunden worden. `netSavingOverHorizon` steht bereits im
   * Contract, und der Betrachtungszeitraum ist eine Angabe des Nutzers (Annahmen-Panel, §6.2) —
   * eine gesetzte Mindest-Ersparnis oder eine maximale Amortisationsdauer wäre dagegen eine Zahl,
   * auf die sich niemand festgelegt hat (s. der offene Punkt (b) im Handover vom 01.09.2026).
   * Verlängert der Kunde den Horizont, verschiebt sich die Antwort mit — nachvollziehbar und aus
   * seiner eigenen Eingabe.
   *
   * SIND ALLE FÜNF ≤ 0, STEHT DORT EIN SATZ UND KEINE KARTEN. Fünf Karten mit „€ 22 zusätzlich"
   * und „312 Jahre" beantworten die Frage zwar formal richtig, verstecken die Antwort aber in
   * einer Tabelle, die aussieht, als sei etwas zu vergleichen. Der Satz sagt sie.
   */
  const positiveAddons = (existingAnalysis?.addonScenarios ?? []).filter(
    (scenario) => scenario.netSavingOverHorizon > 0,
  )

  const addonSection = existingAnalysis ? (
    <section className="flex flex-col gap-4" data-testid="zusatzspeicher-sektion">
      <div>
        <h2 className="text-lg font-semibold text-ink">Lohnt sich ein zusätzlicher Speicher?</h2>
        <p className="mt-1 text-sm text-text-muted">
          Gerechnet wird Ihre bestehende Anlage <strong>gemeinsam</strong> mit je einem Gerät aus
          unserem Katalog — Kapazität und Leistung addiert. Ausgewiesen ist davon nur, was{' '}
          <strong>über Ihre bestehende Anlage hinaus</strong> herauskommt; die Investition ist die
          des neuen Geräts allein.
        </p>
      </div>
      {/*
        ⚠ UNBEDINGT — ausdrücklich NICHT an `netSavingOverHorizon > 0` gekoppelt. Rechnet sich
        keines der Geräte, ist diese Grafik die BEGRÜNDUNG des Klarsatzes darunter: sie zeigt, dass
        alle Punkte unter der Nulllinie bleiben und keiner bloss knapp danebenliegt. Ein Klarsatz
        ohne Bild wäre eine Behauptung, die der Kunde nicht nachprüfen kann.
      */}
      <MarginalBenefitChart
        points={existingAnalysis.addonScenarios}
        horizonYears={a.horizonYears}
        variant="addon"
      />
      {positiveAddons.length > 0 ? (
        <Accordion
          type="single"
          collapsible
          className="rounded-lg border border-border bg-surface px-4 print:hidden"
        >
          <AccordionItem value="addons" className="border-b-0">
            <AccordionTrigger>
              {positiveAddons.length}{' '}
              {positiveAddons.length === 1 ? 'Zusatzspeicher' : 'Zusatzspeicher'} ansehen
            </AccordionTrigger>
            <AccordionContent>
              <div className="grid gap-4 pt-2 sm:grid-cols-2">
                {positiveAddons.map((scenario) => (
                  <RecommendationCard
                    tariffName={tariffName}
                    plannedPv={plannedPv}
                    ratesAsOfDate={ratesAsOfDate}
                    key={scenario.battery.id}
                    entry={scenario}
                    variant="addon"
                    dispatchNote={dispatchNote}
                    subsidyPrograms={result.assumptions.subsidyPrograms}
                  />
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      ) : (
        <Alert variant="default" data-testid="zusatzspeicher-lohnt-nicht">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Ein zusätzlicher Speicher lohnt sich derzeit nicht</AlertTitle>
          <AlertDescription>
            <p>
              Keines der Geräte aus unserem Katalog verdient neben Ihrer bestehenden Anlage seine
              Anschaffung innerhalb von {a.horizonYears} Jahren wieder ein. Eine zusätzliche
              Ersparnis kann dabei durchaus herauskommen — über den Betrachtungszeitraum gerechnet
              bleibt sie nur unter dem, was das Gerät kostet. Ihr Speicher deckt bei diesem
              Verbrauch bereits ab, was sich wirtschaftlich holen lässt; mehr Kapazität stünde
              einen grossen Teil der Zeit ungenutzt da.
            </p>
            <p className="mt-2 text-xs">
              Das ist eine Aussage über <strong>diesen</strong> Lastgang, diese Tarifangaben und
              einen Betrachtungszeitraum von {a.horizonYears} Jahren. Wächst Ihr Verbrauch, ändert
              sich Ihr Tarif, kommt PV dazu oder rechnen Sie über einen längeren Zeitraum, kann die
              Antwort eine andere sein.
            </p>
          </AlertDescription>
        </Alert>
      )}
    </section>
  ) : null

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div className="print:break-inside-avoid">
        <KeyMetric
          current={result.current}
          levyLocationAssumed={result.assumptions.levyLocationAssumed}
        />
      </div>

      {/* K3b-2: Ganz oben, weil er erklärt, warum unten ganze Kästen fehlen — weiter unten gelesen
          hätte der Leser die Lücke schon für einen Fehler gehalten. Der Tarifstand-Hinweis teilt
          sich diesen Slot: ein eigener verschöbe die useId-Kennungen aller Kästen darunter. */}
      {ratesAsOfNotice ? (
        <>
          <Alert className="print:break-inside-avoid" data-testid="tarifstand-hinweis">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Tarifstand dieser Auswertung</AlertTitle>
            <AlertDescription>
              <p className="text-text">{ratesAsOfNotice}</p>
            </AlertDescription>
          </Alert>
          {noRecommendation}
        </>
      ) : (
        noRecommendation
      )}

      {isStandardProfile && (
        <Alert className="print:break-inside-avoid">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Auf Basis eines Standardlastprofils — keine gemessenen Werte</AlertTitle>
          <AlertDescription>
            <p className="text-text">
              Diese Analyse rechnet mit einem <strong>synthetischen Durchschnittsprofil</strong>,
              das aus Ihrer Jahresverbrauchs-Angabe gebildet wurde. Für den Tarifvergleich reicht
              das: dafür zählt, wann im Tagesverlauf Strom verbraucht wird. Die oben gezeigten
              Leistungswerte sind dagegen die Spitzen dieser Durchschnittskurve und{' '}
              <strong>keine gemessene Lastspitze</strong> — eine Ersparnis beim Leistungspreis wird
              deshalb gar nicht erst ausgewiesen, statt sie zu schätzen.{' '}
              <strong>
                Für die Leistungspreis-Dimension: echten Lastgang hochladen (Viertelstundenwerte
                Ihres Netzbetreibers).
              </strong>
            </p>
          </AlertDescription>
        </Alert>
      )}

      {/*
        B22b — die Herkunft der Erzeugungskurve, direkt unter der Kern-Kennzahl und im Druck
        sichtbar. Steht NACH dem Standardprofil-Hinweis, weil beide zutreffen können: synthetischer
        Verbrauch MINUS geschätzter Erzeugung ist die schwächste Grundlage im ganzen Rechner (und
        zugleich der wichtigste Anwendungsfall). Zwei Sätze für zwei Sachverhalte, nicht einer für
        beide — dieselbe Regel wie bei den Blocker-Warnsätzen der Engine.
      */}
      {estimatedPv && <EstimatedPvNote summary={estimatedPv} />}

      {showPartialYearWarning && (
        <Alert variant="warning" className="print:break-inside-avoid">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            Nur <Num>{result.dataQuality.coveredMonths}</Num> von 12 Monaten mit Daten
          </AlertTitle>
          <AlertDescription>
            <p className="mb-3 text-text">
              Der abgerechnete Leistungswert oben unter dem Modell „Mittelwert der Monatsspitzen"
              ist damit nicht aussagekräftig — die{' '}
              <Num>{12 - result.dataQuality.coveredMonths}</Num> Monate ohne Daten kann das Modell
              nicht mitteln. „Jahreshöchstwert" als Abrechnungsmodell liefert für diesen Datensatz
              eine belastbarere Zahl.
            </p>
            <Button size="sm" onClick={handleSwitchToAnnualMax} disabled={recomputing}>
              {recomputing ? 'Rechnet neu …' : 'Mit Jahreshöchstwert rechnen'}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {showLargeGapWarning && (
        <Alert variant="warning" className="print:break-inside-avoid">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            Grosse Datenlücke: <Num>{largestGapDays}</Num> Tage am Stück ohne Messwerte
          </AlertTitle>
          <AlertDescription>
            <p className="text-text">
              Der Zeitraum ist zwar durchgehend abgedeckt, in diesem Abschnitt stammen die Werte
              aber <strong>nicht aus einer Messung</strong> — sie wurden linear zwischen dem letzten
              und dem nächsten bekannten Wert aufgefüllt. Eine Lastspitze, die in diesen{' '}
              <Num>{largestGapDays}</Num> Tagen aufgetreten ist, kann in keiner Zahl dieses Reports
              vorkommen: der abgerechnete Leistungswert oben und die daraus abgeleitete Ersparnis
              sind für diesen Datensatz eher zu niedrig als zu hoch.{' '}
              <strong>
                Bitte den vollständigen Lastgang beim Netzbetreiber anfordern (Viertelstundenwerte
                ohne Lücke).
              </strong>
            </p>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-1">
          {/*
            Der primäre Block: die bestehende Anlage des Kunden, sonst die Empfehlung.
            Ausgeschrieben in zwei Zweigen statt über eine berechnete `variant`-Prop, weil die
            beiden VERSCHIEDENE Eingangsdaten haben: die Anlage trägt keine Investition
            (`BatteryResultEntry`), der Katalog-Kandidat schon. Genau das setzt die diskriminierte
            Props-Union durch — eine Variable im `variant` würde sie umgehen.

            Ersparnis, Aufschlüsselung und Vorbehalte sind in beiden Fällen dieselben.
          */}
          {existingAnalysis ? (
            <RecommendationCard
              tariffName={tariffName}
              plannedPv={plannedPv}
              ratesAsOfDate={ratesAsOfDate}
              entry={existingAnalysis.entry}
              primary
              variant="existing"
              dispatchNote={dispatchNote}
              efficiencyAssumed={existingBattery?.efficiencyAssumed}
              /*
                ⚠ Liegt der Monatsvergleich vor, zeigt die Kopfkarte den REALEN Vorteil gegenüber
                dem heutigen Tarif statt der aWATTar-internen Attributionszahl (02.09.2026).
                Weitergereicht wird DASSELBE `monthlyComparison`, das der Chart darunter zeichnet —
                nicht eine zweite Ableitung aus `result.tariffOptimization`: sonst könnten Kopfkarte
                und Chart im selben Report an verschiedenen Bedingungen hängen. Fehlt es (Hebel
                nicht berechenbar oder keine Bestandsanlage), bleibt die bisherige Darstellung.
              */
              monthlyComparison={monthlyComparison}
            />
          ) : (
            recommended &&
            (dynamicTariffHint ? (
              <Alert variant="default" data-testid="speicher-nur-mit-dynamischem-tarif">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{dynamicTariffHintText(dynamicTariffHint)}</AlertDescription>
              </Alert>
            ) : (
              <RecommendationCard
                tariffName={tariffName}
                plannedPv={plannedPv}
                ratesAsOfDate={ratesAsOfDate}
                entry={recommended}
                primary
                dispatchNote={dispatchNote}
                /* K3b: Preisstand und Wirkungsgrad-Herkunft GENAU dieses Geräts. */
                catalogMeta={batteryCatalogMeta[recommended.battery.id]}
                tax={taxProp}
                tariffGap={gapOf(recommended)}
                subsidyPrograms={result.assumptions.subsidyPrograms}
                installationNote={installationPartialText(result)}
              />
            ))
          )}
          {/*
            Delta 9a — der Tarifoptimierungs-Hebel steht DANEBEN, nicht darin: er ist eine eigene
            Aussage über eine eigene Datengrundlage, und wenn er ausfällt, bleibt die
            Peak-Shaving-Karte darüber unverändert stehen und sichtbar. Ohne angeforderten Hebel
            rendert die Karte gar nichts.

            Er trägt die Zahl DESSELBEN Geräts wie der Block darüber: eine Lastverschiebungs-
            Ersparnis, die zu einer anderen Batterie gehört, stünde sonst unerklärt in derselben
            Spalte neben der des Kunden.
          */}
          <TariffOptimizationCard
            status={result.tariffOptimization}
            recommended={primaryEntry}
            timeZone={loadProfile.timezoneMeta}
            isExisting={isExisting}
            levyComponents={result.assumptions.levyComponents}
            tariffName={tariffName}
            plannedPv={plannedPv}
            ratesAsOfDate={ratesAsOfDate}
            fixedTariffName={fixedTariffName}
          />
        </div>
        <div className="flex flex-col gap-6 lg:col-span-2">
          <div className="rounded-lg border border-border bg-surface p-6 print:break-inside-avoid">
            <p className="mb-1 text-sm font-medium text-ink">Lastgang mit Kapp-Linie</p>
            {/*
              Die Kapp-Linie gehört zum primären Block darüber. Bei einem Bestandskunden ist das
              SEINE Anlage — eine Schwelle, die ein Gerät zöge, das er erst kaufen müsste, wäre im
              Hauptdiagramm seiner eigenen Auswertung die falsche Linie.
            */}
            <p className="mb-3 text-xs text-text-muted">
              {/* K3b-2: Ohne Speicher gibt es keine Kapp-Schwelle — der Halbsatz entfällt, statt
                  eine Linie anzukündigen, die im Diagramm fehlt. */}
              Jahresverlauf, teuerste abgefangene Spitzen markiert (anklickbar)
              {primaryEntry
                ? ` — Kapp-Schwelle ${isExisting ? 'Ihres Speichers' : 'der empfohlenen Batterie'} eingezeichnet`
                : ''}
            </p>
            <LoadChart
              loadProfile={loadProfile}
              dispatchTrace={primaryEntry?.dispatchTrace}
              billingModel={effectiveBillingModel(a.billingModel)}
              leistungspreisRatePerKwYear={leistungspreisRatePerKwYear}
              country={country}
            />
          </div>
          {/*
            Im DRUCK einspaltig: A4 minus Rand ergibt rund 700 px Inhaltsbreite — dort ist `sm:`
            noch aktiv, und Kostenvergleich und Energiefluss stünden zu zweit auf halber Breite.
            Ein Chart, das auf Papier auf 340 px gequetscht wird, ist keine Abbildung mehr.
            Betrifft ausschliesslich die Anordnung; die Charts selbst sind unverändert.
          */}
          <div className="grid gap-6 sm:grid-cols-2 print:grid-cols-1">
            {isExisting ? (
              /*
                Der Monatsvergleich zuerst über die volle Breite, darunter unverändert
                Energiefluss und „Nächster Schritt" nebeneinander. Ohne ihn (Hebel nicht
                berechenbar) rendert `monthlyTariffBox` `null`, und übrig bleibt Zeile für Zeile
                die bisherige Zweiteilung — keine leere Box, keine leere Spalte.
              */
              <>
                {monthlyTariffBox}
                {energyFlowBox}
                {nextStepBox}
              </>
            ) : (
              /*
                D7: derselbe Kasten über die volle Breite, DARÜBER statt anstelle — der
                Kostenvergleich bleibt, weil für diesen Leser die Kauffrage offen ist. Gibt es den
                Vergleich nicht (Hebel nicht berechenbar, oder die Empfehlung rechnet sich nicht),
                rendert `monthlyTariffBox` `null` und übrig bleibt Zeile für Zeile die bisherige
                Zweiteilung.
              */
              <>
                {monthlyTariffBox}
                {costChartBox}
                <div className="flex flex-col gap-6">
                  {energyFlowBox}
                  {nextStepBox}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/*
        Im Bestandsfall: die Zusatzspeicher-Frage statt der Neuanschaffungs-Empfehlung. Die
        Alternativen-Aufklappliste des Katalog-Laufs entfällt dort — sie beantwortete „welchen
        Speicher soll ich kaufen", und diese Frage stellt sich einem Kunden mit Anlage nicht.
      */}
      {dispatchInsightSection}

      {isExisting ? (
        addonSection
      ) : (
        <>
          {catalogMarginalBenefit}
          {alternativesAccordion}
        </>
      )}

      {/*
        ── Delta 18: die Report-Anfrage in eigenen Worten ────────────────────────────────────────
        Steht ABSICHTLICH hier: unmittelbar über „Annahmen & Rechenweise", weil es genau dessen
        acht Grössen bedient und nichts darüber hinaus — und AUSSERHALB der Accordion, weil eine
        Abkürzung, die man erst aufklappen muss, keine ist. `print:hidden` wie die beiden
        Accordions: ein Eingabefeld gehört nicht ins gedruckte Dokument.
      */}
      {/* K3b-2: Beide Bedienflächen bearbeiten GENAU EIN Katalog-Gerät (`selectedBattery`). Ohne
          Katalog gibt es keines — sie entfallen deshalb gemeinsam, statt mit leeren Feldern
          dazustehen. Die gedruckte Annahmen-Übersicht darunter bleibt. */}
      {selectedBattery && requestCurrent && (
        <ReportRequestPanel
          current={requestCurrent}
          batteryName={selectedBattery.name}
          recomputing={recomputing}
          onApply={applyReportRequest}
        />
      )}

      {selectedBattery && (
      <Accordion
        type="single"
        collapsible
        className="rounded-lg border border-border bg-surface px-4 print:hidden"
      >
        <AccordionItem value="assumptions" className="border-b-0">
          <AccordionTrigger>Annahmen &amp; Rechenweise</AccordionTrigger>
          <AccordionContent>
            <AssumptionsPanel
              key={assumptionsKey}
              netLabels={priceDisplay === 'gross'}
              originalTariff={originalTariff}
              originalFinancial={originalFinancial}
              originalHorizonYears={DEFAULT_HORIZON_YEARS}
              /*
               * Delta 18: die Felder starten auf dem WIRKSAMEN Stand, „Zurücksetzen" führt
               * weiterhin auf `original*`. Ohne diese Trennung zeigte das Panel nach einer
               * Änderung per Freitext die alten Zahlen — und machte sie beim nächsten Klick
               * still rückgängig.
               */
              effectiveFinancial={effectiveFinancial}
              effectiveHorizonYears={a.horizonYears}
              liveBillingModel={a.billingModel}
              originalBattery={
                baselineCatalog.find((b) => b.id === selectedBatteryId) ?? selectedBattery
              }
              selectedBatteryName={
                result.perBattery.find((p) => p.battery.id === selectedBatteryId)?.battery.name ??
                selectedBatteryId
              }
              // Im Panel ist ausschliesslich ein Katalog-Gerät bearbeitbar (s. `selectedBatteryId`).
              batterySource="catalog_preset"
              isEdited={isLive}
              recomputing={recomputing}
              recomputeError={recomputeError}
              onRecompute={onRecompute}
              onReset={onResetAssumptions}
            />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      )}

      {/* Druck-Pendant zur Accordion oben — Snapshot statt Eingabefelder (§6.2 Teil D). */}
      <PrintAssumptionsSnapshot
        assumptions={a}
        recommended={dynamicTariffHint ? undefined : recommended}
        catalogMeta={
          recommended && !dynamicTariffHint ? batteryCatalogMeta[recommended.battery.id] : undefined
        }
        noDeviceRecommended={hasNegativeAddonVerdict(result)}
      />

      {/*
        Delta 16a — Methodik & Vorbehalte, nur im Druck. Steht bewusst NACH den Zahlen und den
        Annahmen: wer das Blatt aufschlägt, soll zuerst sein Ergebnis sehen. Die Komponente setzt
        selbst einen Seitenumbruch davor, damit das Kapitel nicht als Rest einer Zahlenseite
        beginnt.
      */}
      <PrintMethodology
        analysis={result}
        isStandardProfile={loadProfile.source === 'standard_profile'}
      />

      {dataQualityWarnings.length > 0 && (
        <Alert className="print:break-inside-avoid">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Datenqualität</AlertTitle>
          <AlertDescription>
            <p className="mb-1">
              Abgedeckt: <Num>{result.dataQuality.coveredDays}</Num> Tage · interpolierte Lücken:{' '}
              <Num>{result.dataQuality.gapsInterpolated}</Num>
            </p>
            <ul className="list-disc space-y-1 pl-4">
              {dataQualityWarnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {/* B11: dauerhaft sichtbar, auch im Druck — ohne diese Angabe ist die Baseline später nicht
          einzuordnen (s. Kommentar in der Komponente). */}
      <TariffSourceNote source={tariffSource} ratesAsOfDate={ratesAsOfDateText(result)} />

      {/* Auf welchem Preisstand Arbeitspreis und Grundgebühr beruhen — erscheint nur, wenn der
          ausgewertete Zeitraum in ein noch laufendes Kalenderjahr reicht (s. Komponente). */}
      <TariffVintageNote loadProfile={loadProfile} tariff={originalTariff} />

      <DemoDisclaimer origin={origin} className="text-xs text-text-muted" />
    </div>
  )
}
