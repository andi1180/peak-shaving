import { Fragment, type ReactNode } from 'react'
import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { countryDisplay, reportSectionEnabled, type ReportOptionalSection } from 'shared'

import { PRINT_COMPANY, REPORT_CONTACT } from '@/lib/company'
import type { ReportChartRasters } from './charts'
import { fitRasterToWidth, type ChartRaster } from './chart-raster'
import {
  ADVICE_INTRO,
  ADVICE_SECTION,
  BASIS_INTRO,
  BASIS_SECTION,
  BASIS_TARIFF_VINTAGE_FOOTNOTE,
  buildReportAgenda,
  COMPARISON_INTRO,
  COMPARISON_SECTION,
  DETAIL_INTRO,
  DETAIL_SECTION,
  INSIGHT_INTRO,
  INSIGHT_SECTION,
  LOAD_INTRO,
  LOAD_INTRO_MEASURED_PEAKS,
  LOAD_INTRO_PLANNED_PV,
  LOAD_SECTION,
  METHODOLOGY_INTRO,
  methodologyItemsFor,
  METHODOLOGY_SECTION,
  MONTHLY_INTRO,
  MONTHLY_SECTION,
  PREREQUISITES_INTRO,
  PREREQUISITES_SECTION,
  PLANNED_PV_INTRO,
  PLANNED_PV_SECTION,
  MONTHLY_PEAKS_INTRO,
  MONTHLY_PEAKS_SECTION,
  OUTLOOK_INTRO,
  OUTLOOK_SECTION,
  PV_VALUE_INTRO,
  PV_VALUE_SECTION,
  RECOMMENDATION_INTRO,
  RECOMMENDATION_SECTION,
  RESULTS_FOOTNOTE,
  RESULTS_INTRO,
  RESULTS_SECTION,
  WAYS_INTRO,
  WAYS_SECTION,
  waysSectionTitle,
  SECTION_ID,
  ANNUAL_SCENARIO_INTRO,
  ANNUAL_SCENARIO_SECTION,
  type ReportSection,
} from './content'
import { buildAdviceChapter } from './advice'
import {
  BASIS_HEADING,
  basisSubsections,
  buildBasisChapter,
  DATA_SOURCES_TABLE_ID,
  TARIFF_COMPONENTS_TABLE_ID,
  type BasisChapter as BasisChapterData,
} from './basis'
import { buildComparisonChapter, CANDIDATE_TABLE_ID } from './comparison'
import type { ReportBuildContext } from './context'
import { buildDetailChapter, buildMonthlyChapter } from './detail'
import { loadChartCaption } from './derive'
import { buildLoadMetrics } from './load'
import { buildInsightChapter } from './insight'
import { buildPrerequisitesChapter } from './prerequisites'
import { buildRecommendationChapter } from './recommendation'
import type { ReportBaukastenId, ReportBaukastenRegistry } from './registry'
import { peakLoadProfileOf, peaksAreMeasured } from './peak-load'
import {
  peakShavingChartCaption,
  peakShavingChartData,
  peakShavingChartPlacement,
} from './peak-shaving-chart'
import { buildStorageSummary } from './storage-summary'
import { buildWaysChapter } from './ways'
import { ANNUAL_SAVINGS_STATEMENT_ID, buildAnnualScenarioChapter } from './annual-scenario'
import {
  SAVINGS_DONUT_COLORS,
  savingsDonutLegendText,
  savingsDonutNegativeText,
  type SavingsDonut,
} from './savings-donut'
import { buildMonthlyPeaksChapter, MONTHLY_PEAKS_TABLE_ID } from './monthly-peaks'
import { buildOutlookChapter, OUTLOOK_TABLE_ID } from './outlook'
import { OutlookChart } from './outlook-chart'
import { buildPlannedPvChapter } from './planned-pv'
import { buildPvValueChapter } from './pv-value'
import { breakEvenBandOf } from './break-even-band'
import type { ExecutiveSummary } from './executive-summary'
import { EXECUTIVE_SUMMARY_FOOTER, executiveSummaryCopy } from './executive-summary-copy'
import {
  ExecBreakEvenChart,
  ExecWaysChart,
  fitFontSize,
  textWidthAt,
  waysMinHeightPt,
} from './executive-summary-charts'
import { ExecSavingsDonut, ExecSavingsDonutNotes, execDonutOf } from './executive-summary-donut'
import { ExecLoadChart } from './executive-summary-load-chart'
import {
  EXEC_DIVIDER_GAP_PT,
  EXEC_HERO,
  EXEC_SLOTS,
  EXEC_SWITCH_REVIEW_PT,
  EXEC_SWITCH_REVIEW_TEXT_PT,
  EXEC_STORAGE,
  EXEC_TEXT_PT,
  EXECUTIVE_SUMMARY_SECTION_ID,
} from './executive-summary-layout'
import { SHOW_PV_VALUE_AMOUNTS } from './report-flags'
import {
  resolveReportSegments,
  resolveReportText,
  type ReportLayout,
  type ReportTextSegment,
} from './report-text'
import {
  recordSectionPage,
  recordTotalPages,
  sectionHasPageNumber,
  type AgendaPageNumbers,
  type PageNumberSink,
} from './page-numbers'
import {
  statementPoints,
  type ReportAmountTone,
  type ReportNotice,
  type ReportRow,
  type ReportStatement,
  type ReportTable,
  type ReportTone,
} from './statement'
import { ADDON_ID, buildReportSummary, summaryAnnualTotalOf } from './summary'
import { chartCellColor, PDF_COLORS, PDF_CONTENT_WIDTH_PT, PDF_LAYOUT, PDF_TYPE } from './theme'
import type { PdfReportInput } from './types'

/**
 * B23a — das Dokumentgerüst des neuen PDF-Reports: Deckblatt, Kopf-/Fusszeile mit Seitenzahl,
 * Agenda mit Seitenverweisen, Methodik-Kapitel.
 *
 * ── ⚠ DIESER WEG IST NICHT LIVE, UND DAS IST DER ZUSTAND, DEN DIESE PR HERSTELLT ───────────────
 * Der einzige Export, den ein Kunde erreicht, ist unverändert `window.print()` gegen das
 * Print-Stylesheet (`step-result.tsx`, `print-cover.tsx`, `print-frame.tsx`,
 * `print-methodology.tsx`, Delta 16a/16b). Diese Datei hat dort keinen Aufrufer; erreichbar ist sie
 * ausschliesslich über die unverlinkte Prüfroute `/pdf-report-probe`. Umgeschaltet wird erst, wenn
 * der neue Weg inhaltlich vollständig ist (B23c) — vorher wäre der Report ein Rückschritt: Deckblatt
 * und Methodik ohne Kennzahlen, Grafiken und Empfehlung.
 *
 * ── ⚠ EINE `<Page>` JE KAPITEL — DAS IST KEINE GESTALTUNG, SONDERN DIE BEDINGUNG DER AGENDA ────
 * Gemessen (`page-numbers.ts`, Kopf): Kapitel per Seitenumbruch INNERHALB einer Seite melden alle
 * die Seitenzahl, auf der jene Seite begann. Wer hier ein Kapitel als `<View break>` ergänzt,
 * bekommt in der Agenda eine plausibel aussehende, falsche Zahl — ohne Fehlermeldung.
 *
 * ── DER TEXT IST DERSELBE WIE IM CSS-WEG, ABSICHTLICH DOPPELT ──────────────────────────────────
 * Die Methodik-Punkte stehen als DATEN in `content.ts` und sind von `print-methodology.tsx` wörtlich
 * übernommen; der Hindsight-Hinweis (§6.2, Pflicht) wird aus `lib/report-copy.ts` IMPORTIERT und
 * nicht abgeschrieben. Solange beide Wege nebeneinander stehen, ist die Doppelung des übrigen Textes
 * bewusst — beim Cutover fällt der CSS-Weg samt Doppelung weg.
 *
 * ── DIE FARBEN SIND HEX, UND ES GIBT DAFÜR KEINE WAHL ──────────────────────────────────────────
 * react-pdf kennt weder CSS-Variablen noch `color-mix()` (Spike §2.1, „Falle 1": ein
 * `var(--color-accent)` löst hier nicht auf, und zwar ohne Fehlermeldung). Alle Werte stehen an
 * genau einer Stelle in `theme.ts`, je als wörtliche Abschrift des gleichnamigen Tokens aus
 * `app/globals.css`.
 */

/**
 * ⚠ DER ZEILENABSTAND MUSS AN JEDER TEXTFORM EINZELN STEHEN — gemessen am 06.09.2026, und der
 * Befund erklärt, warum der Fliesstext bis hierher doppelt gesetzt aussah.
 *
 * `@react-pdf/renderer` 4.9.0 vererbt `lineHeight` NICHT von einem `<View>` an ein `<Text>` darin.
 * `fontSize`, `color` und `fontFamily` erbt es sehr wohl — genau deshalb sah der bisherige
 * `body: { lineHeight: 1.45 }` auf dem Kapitel-Wrapper aus, als täte er etwas. Er tat NICHTS: am
 * gerenderten PDF nachgemessen lagen die Zeilen eines Absatzes **22,2 pt** auseinander, bei 9,5 pt
 * Schrift also beim Faktor **2,34** — das ist der Vorgabewert aus den Metriken der eingebetteten
 * Inter-WOFF, nicht 1,45. Die Gegenprobe steht daneben: `coverTitle` (`lineHeight: 1.18`, direkt am
 * `<Text>`) misst 1,18, `outroLead` (1,35) misst 1,33.
 *
 * ⚠ UND ER DARF TROTZDEM NICHT AUF DIE `<Page>` — dort würde er zwar vererbt, löscht aber die
 * fixierte Fusszeile (s. die Warnung an `styles.page`). Zwischen „vererbt nicht" und „löscht die
 * Fusszeile" bleibt genau ein Weg: jede Textform trägt ihn selbst.
 *
 * ⚠ UND ER WIRKT NUR ZUSAMMEN MIT EINEM `fontSize` IM SELBEN STYLE-OBJEKT — zweiter gemessener
 * Befund desselben Tages, und er hat den ersten Anlauf zur Hälfte wirkungslos gemacht. `footnote`
 * (eigenes `fontSize: small`) sprang sofort auf 1,25; `statementBody` (Schriftgrad von der `<Page>`
 * geerbt) blieb bei **2,37** — mit identischem `lineHeight` im selben Stylesheet. react-pdf
 * multipliziert den Faktor offenbar gegen den Schriftgrad, den es im aufgelösten Style FINDET, und
 * ein bloss geerbter zählt dafür nicht.
 *
 * Deshalb trägt diese Konstante BEIDES. Sie steht als erste Eigenschaft jeder Textform; wo ein
 * anderer Grad gilt, überschreibt ihn das `fontSize` DANACH im selben Objekt.
 *
 * ⚠ AUSGENOMMEN SIND KOPF- UND FUSSZEILE. Sie sind einzeilig, und ein `lineHeight` im Teilbaum
 * eines `fixed`-Elements mit `render`-Prop ist die Falle von oben.
 */
const LEADING = { fontSize: PDF_TYPE.body, lineHeight: PDF_TYPE.lineHeight } as const

const styles = StyleSheet.create({
  /*
   * ⚠ HIER STEHT BEWUSST KEIN `lineHeight` — und das ist der teuerste gemessene Befund dieses
   * Abschnitts. `@react-pdf/renderer` 4.9.0 (03.09.2026, `renderToBuffer`, Textextraktion über
   * pdfjs): erbt ein Element mit `render`-Prop einen `lineHeight`, verschwindet das GESAMTE
   * `fixed`-Element, zu dem es gehört, spurlos aus dem Dokument — ohne Fehler, ohne Warnung, und
   * der Rückruf läuft trotzdem (die Gesamtseitenzahl kam im Sink an, während im PDF weder
   * Fusszeile noch Seitenzähler standen).
   *
   * Gemessene Matrix: `lineHeight` auf der Page + statischer Text → rendert · `lineHeight` auf der
   * Page + `render`-Text → Fusszeile WEG · `lineHeight` nur auf der Fusszeile → WEG · gar kein
   * `lineHeight` → rendert. Der Zeilenabstand liegt deshalb auf den INHALTS-Wrappern
   * (`styles.body`, `styles.coverBody`); Kopf- und Fusszeile sind deren Geschwister und erben ihn
   * nicht.
   *
   * ⚠ WER HIER EIN `lineHeight` ERGÄNZT, LÖSCHT DIE FUSSZEILE — auf jeder Seite, unbemerkt.
   */
  page: {
    fontFamily: PDF_TYPE.family,
    fontSize: PDF_TYPE.body,
    color: PDF_COLORS.text,
    paddingTop: PDF_LAYOUT.pageTop,
    paddingBottom: PDF_LAYOUT.pageBottom,
    paddingLeft: PDF_LAYOUT.pageHorizontal,
    paddingRight: PDF_LAYOUT.pageHorizontal,
  },

  /* Kopfzeile — im oberen Seitenrand, absolut positioniert, auf JEDER Seite (`fixed`). */
  header: {
    position: 'absolute',
    top: PDF_LAYOUT.headerTop,
    left: PDF_LAYOUT.pageHorizontal,
    right: PDF_LAYOUT.pageHorizontal,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  headerMarkSpacer: { width: 5 },
  /* Die zweite Hälfte der Wortmarke. Ein eigener `Text`, weil react-pdf keine Teilfärbung
     innerhalb eines Knotens kennt — der Zeilenfluss trägt die beiden trotzdem zusammen. */
  headerWordmarkAccent: {
    fontSize: PDF_TYPE.small,
    fontWeight: 600,
    color: PDF_COLORS.accent,
    letterSpacing: 0.6,
  },
  /* Dokumenttitel am rechten Kopfzeilenrand — was der Leser in der Hand hält, auf jedem Blatt.
     `marginLeft` statt allein auf `flexGrow` zu vertrauen: sonst rückt der Kundenname direkt an
     die Wortmarke heran, sobald die Zeile eng ist ("COOLiNENERGYMarkus Urbanz"). */
  headerDoc: {
    ...LEADING,
    flexGrow: 1,
    marginLeft: 10,
    textAlign: 'right',
    fontSize: PDF_TYPE.small,
    color: PDF_COLORS.textMuted,
  },
  headerMark: { width: 13, height: 13 },
  /* `marginRight` schliesst die Lücke, die `.split(' ')` beim Trennen der Wortmarke verschluckt
     — sonst rendern die beiden Text-Knoten flächenbündig als "COOLiNENERGY". */
  headerWordmark: {
    fontSize: PDF_TYPE.small,
    fontWeight: 600,
    color: PDF_COLORS.navy,
    letterSpacing: 0.6,
    marginRight: 3,
  },
  /**
   * ⚠ D15 Block 1, Punkt 7: 2 pt Navy → 1,6 pt Akzent. Der Navy-Balken war so schwer wie die
   * Wortmarke darüber und las sich als Rahmen des Blattes statt als deren Unterkante.
   */
  headerBar: { marginTop: 4, height: 1.6, backgroundColor: PDF_COLORS.accent },

  /* Fusszeile — im unteren Seitenrand, auf JEDER Seite. */
  footer: {
    position: 'absolute',
    bottom: PDF_LAYOUT.footerBottom,
    left: PDF_LAYOUT.pageHorizontal,
    right: PDF_LAYOUT.pageHorizontal,
    borderTopWidth: 0.7,
    borderTopColor: PDF_COLORS.border,
    paddingTop: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: PDF_TYPE.footer,
    color: PDF_COLORS.textMuted,
  },
  footerRight: { flexDirection: 'row', gap: 4 },

  /*
   * Der Kapitel-Wrapper. Er trägt bewusst KEINEN `lineHeight` mehr — er würde nicht vererbt
   * (s. `LEADING` oben) und stünde hier als Zeile, die etwas zu tun scheint und nichts tut.
   */
  body: {},

  h2: { ...LEADING, fontSize: PDF_TYPE.h2, fontWeight: 700, color: PDF_COLORS.ink },
  lead: { ...LEADING, marginTop: 3, fontSize: PDF_TYPE.body, color: PDF_COLORS.textMuted },

  /*
   * ── Deck- und Abschlussseite: vollflächig Navy ────────────────────────────────────────────────
   *
   * ⚠ AUCH HIER KEIN `lineHeight` — dieselbe Falle wie an `styles.page`. Diese zwei Seiten tragen
   * zwar keine `fixed`-Elemente mehr (s. `Cover`/`Outro`), aber die Regel gilt für JEDE `<Page>`:
   * wer hier später eine Fusszeile ergänzt und den Zeilenabstand oben stehen lässt, löscht sie
   * wieder — spurlos und ohne Fehlermeldung.
   *
   * `backgroundColor` auf der `<Page>` färbt die volle Seite einschliesslich der Ränder; ein
   * eingelegter View könnte das nicht (er säße im Satzspiegel und liesse einen weissen Rahmen).
   */
  navyPage: {
    fontFamily: PDF_TYPE.family,
    fontSize: PDF_TYPE.body,
    color: PDF_COLORS.onNavy,
    backgroundColor: PDF_COLORS.navy,
    paddingTop: 52,
    paddingBottom: 52,
    paddingLeft: PDF_LAYOUT.pageHorizontal,
    paddingRight: PDF_LAYOUT.pageHorizontal,
  },

  /*
   * Die Wortmarke oben auf Navy — das Gegenstück zur Kopfzeile der Inhaltsseiten, nur grösser.
   *
   * ⚠ DAS EMBLEM SITZT AUF EINER WEISSEN KACHEL, und das ist kein Dekor: seine eigene Fläche ist
   * gemessen `#112555` und damit fast dieselbe Farbe wie `navy` (#18336f). Direkt aufgelegt löste
   * sich seine Kontur auf, und übrig blieben schwebende weisse Striche. Die Kachel macht daraus
   * eine Bildmarke mit Rand.
   */
  navyLockup: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  navyTile: {
    width: 64,
    height: 64,
    backgroundColor: PDF_COLORS.onNavy,
    borderRadius: 12,
    padding: 7,
  },
  navyMark: { width: '100%', height: '100%' },
  navyWordmark: {
    ...LEADING,
    fontSize: 17,
    fontWeight: 700,
    color: PDF_COLORS.onNavy,
    letterSpacing: 1.6,
  },
  navyWordmarkSub: {
    ...LEADING,
    marginTop: 3,
    fontSize: PDF_TYPE.small,
    color: PDF_COLORS.onNavyMuted,
    letterSpacing: 0.6,
  },

  /* Deckblatt */
  coverBody: { flexGrow: 1, justifyContent: 'center' },
  /** Der schmale Akzentstrich über dem Titel — die einzige Farbe neben Weiss auf dieser Seite. */
  coverRule: { width: 54, height: 3, backgroundColor: PDF_COLORS.accentOnNavy, marginBottom: 18 },
  coverTitle: {
    fontSize: PDF_TYPE.cover,
    fontWeight: 700,
    color: PDF_COLORS.onNavy,
    lineHeight: 1.18,
  },
  coverSubtitle: {
    marginTop: 10,
    fontSize: PDF_TYPE.coverSub,
    color: PDF_COLORS.onNavyMuted,
    lineHeight: 1.35,
  },
  coverCustomer: {
    marginTop: 34,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: PDF_COLORS.accentOnNavy,
  },
  coverCustomerLabel: {
    ...LEADING,
    fontSize: PDF_TYPE.small,
    fontWeight: 600,
    color: PDF_COLORS.accentOnNavy,
    letterSpacing: 1.2,
  },
  coverCompany: {
    ...LEADING,
    marginTop: 5,
    fontSize: 13,
    fontWeight: 600,
    color: PDF_COLORS.onNavy,
  },
  coverName: { ...LEADING, marginTop: 2, fontSize: PDF_TYPE.body, color: PDF_COLORS.onNavy },
  /** Der Adressblock als GANZES bekommt den Abstand — die Zeilen darin stehen zusammen. */
  coverAddressBlock: { marginTop: 7 },
  coverAddress: { ...LEADING, fontSize: PDF_TYPE.body, color: PDF_COLORS.onNavyMuted },
  /**
   * ⚠ D15 Block 1, Punkt 2: die Trennlinie der navyfarbenen Seiten ist `navyRule` und nicht mehr
   * `onNavyMuted`. Sie hatte damit exakt die Farbe des Textes, den sie trennt — eine Linie, die so
   * laut ist wie ihr Inhalt, trennt nichts, sie kommt dazu. `navyRule` ist aufgehelltes Navy und
   * bleibt hinter beiden Textfarben zurück.
   *
   * Gilt für BEIDE navyfarbenen Seiten (hier und `outroFoot`): es ist dasselbe Element an
   * derselben Stelle, und zwei Fassungen davon wären der Unterschied, den niemand beabsichtigt
   * und jeder sieht (s. `NavyLockup`).
   */
  coverMeta: {
    marginTop: 34,
    paddingTop: 14,
    borderTopWidth: 0.5,
    borderTopColor: PDF_COLORS.navyRule,
  },
  coverMetaRow: { flexDirection: 'row', marginBottom: 4 },
  coverMetaLabel: { ...LEADING, width: 150, color: PDF_COLORS.onNavyMuted },
  coverMetaValue: { ...LEADING, fontWeight: 600, color: PDF_COLORS.onNavy },

  /* Abschlussseite (Outro) */
  outroBody: { flexGrow: 1, justifyContent: 'center' },
  outroHeadline: { fontSize: 20, fontWeight: 700, color: PDF_COLORS.onNavy, lineHeight: 1.25 },
  outroLead: {
    marginTop: 10,
    fontSize: PDF_TYPE.coverSub,
    color: PDF_COLORS.onNavyMuted,
    lineHeight: 1.35,
  },
  outroContact: {
    marginTop: 30,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: PDF_COLORS.accentOnNavy,
  },
  outroLabel: {
    ...LEADING,
    fontSize: PDF_TYPE.small,
    fontWeight: 600,
    color: PDF_COLORS.accentOnNavy,
    letterSpacing: 1.2,
  },
  outroPerson: {
    ...LEADING,
    marginTop: 5,
    fontSize: 13,
    fontWeight: 600,
    color: PDF_COLORS.onNavy,
  },
  outroRole: { ...LEADING, fontSize: PDF_TYPE.body, color: PDF_COLORS.onNavyMuted },
  /** Telefon und E-Mail stehen als BLOCK unter Name und Rolle — s. `coverAddressBlock`. */
  outroLines: { marginTop: 7 },
  outroLine: { ...LEADING, color: PDF_COLORS.onNavy },
  /* Dieselbe Trennlinie wie `coverMeta` — s. die Begründung dort. */
  outroFoot: {
    marginTop: 34,
    paddingTop: 14,
    borderTopWidth: 0.5,
    borderTopColor: PDF_COLORS.navyRule,
  },
  outroFootLine: { ...LEADING, fontSize: PDF_TYPE.small, color: PDF_COLORS.onNavyMuted },

  /* Agenda */
  agendaList: { marginTop: 16 },
  agendaChapter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: 12,
    paddingBottom: 3,
    borderBottomWidth: 0.5,
    borderBottomColor: PDF_COLORS.border,
  },
  agendaChapterLabel: { ...LEADING, flexGrow: 1, fontWeight: 600, color: PDF_COLORS.ink },
  /* ⚠ FESTE BREITE, EINZEILIG — s. `measurementsAgree` in `page-numbers.ts`. */
  agendaPageCell: { ...LEADING, width: 28, textAlign: 'right', color: PDF_COLORS.textMuted },
  agendaItem: { ...LEADING, marginTop: 4, marginLeft: 14, color: PDF_COLORS.textMuted },
  agendaHint: { ...LEADING, marginTop: 20, fontSize: PDF_TYPE.small, color: PDF_COLORS.textMuted },

  /* Kapitel-Inhalte */
  itemList: { marginTop: 14 },
  item: { marginBottom: 11 },
  /* D9 — dieselben Bausteine eine Ebene tiefer: die Liste steht INNERHALB eines Blocks mit
     eigener Überschrift und braucht deshalb weniger Luft nach oben als ein Kapitel-Aufmacher. */
  methodList: { marginTop: 6 },
  methodItem: { marginBottom: 8 },
  /*
   * Eine Zeile der Wege-Aufzählung: Titel und Differenz in EINEM Absatz, eng gesetzt. Sie ist
   * bewusst keine `methodItem`-Karte — die Wege sind Varianten einer Rechnung, die darüber einmal
   * ausgeschrieben steht, und als Folge eigener Überschriften läsen sie sich wie eigene Verfahren.
   */
  methodWay: { ...LEADING, marginBottom: 4, color: PDF_COLORS.text },
  methodWayTitle: { fontWeight: 600, color: PDF_COLORS.ink },
  itemTitle: { ...LEADING, fontSize: PDF_TYPE.h3, fontWeight: 600, color: PDF_COLORS.ink },
  itemBody: { ...LEADING, marginTop: 1, color: PDF_COLORS.text },
  /**
   * Die zwei Kopfzahlen der Zusammenfassung.
   *
   * ⚠ D15 Block 1, Punkt 6: Kasten und Rahmen sind weg, die Zahl steht frei und trägt statt
   * dessen eine Hairline unter sich. Ein Kasten um die wichtigste Zahl des Dokuments macht sie
   * zu einer Notiz am Rand; die grösste Zahl auf dem Blatt braucht keine Umrandung, um gefunden
   * zu werden.
   *
   * ⚠ ZWEI ZELLEN AUCH BEI EINER ZAHL: die zweite bleibt leer, statt die erste über die ganze
   * Breite zu ziehen. Ein Betrag in 27 pt über 500 pt Satzbreite sieht aus wie eine Überschrift,
   * und die Seite verlöre die Form, an der man sie wiedererkennt.
   */
  headline: {
    marginTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 0.8,
    borderBottomColor: PDF_COLORS.border,
    flexDirection: 'row',
    gap: 24,
  },
  headlineCell: { flexGrow: 1, flexBasis: 0 },
  headlineValue: { ...LEADING, fontSize: 27, fontWeight: 700, color: PDF_COLORS.ink },
  /**
   * Die Ersparnis-Spanne im Akzent.
   *
   * ⚠ FARBE IST HIER INFORMATION (DESIGN.md): `ink` steht für das, was heute gezahlt wird, der
   * Akzent für das, was sich sparen liesse. Ausdrücklich NICHT `positive` — die drei semantischen
   * Töne gehören zu Beträgen INNERHALB einer Aufschlüsselung (`TONE_COLOR`); hier stehen zwei
   * Grössen nebeneinander, von denen keine „richtig" oder „falsch" ist.
   */
  headlineValueAccent: { ...LEADING, fontSize: 27, fontWeight: 700, color: PDF_COLORS.accent },
  headlineCaption: {
    ...LEADING,
    marginTop: 2,
    fontSize: PDF_TYPE.small,
    color: PDF_COLORS.textMuted,
  },
  headlineBreakdown: { marginTop: 4, width: 180 },
  headlineBreakdownRow: { flexDirection: 'row', justifyContent: 'space-between' },
  headlineBreakdownText: { ...LEADING, fontSize: PDF_TYPE.small, color: PDF_COLORS.ink },
  headlineNote: {
    ...LEADING,
    marginTop: 4,
    paddingRight: 8,
    fontSize: PDF_TYPE.small,
    color: PDF_COLORS.ink,
  },
  /**
   * Der Fliesstext der Zusammenfassung.
   *
   * ⚠ KEIN `statementBody`: der trägt den Abstand einer Aussage zu IHRER Kopfzahl (6 pt) und stünde
   * hier zu eng unter der Hairline. Und ausdrücklich kein Titel darüber — der Absatz IST die Seite
   * und nicht ein Baustein darauf.
   */
  summaryProse: { ...LEADING, marginTop: 14, color: PDF_COLORS.text },

  statement: { marginTop: 14 },
  /**
   * Der erledigte Nebenstrang (B3-2b) — dieselbe Kastenform wie `notice`, in Teal.
   *
   * ⚠ ES IST DIE FORM DES HINWEISKASTENS UND KEINE ZWEITE DANEBEN: Fläche plus 2,6 pt Kante
   * links, gemessen am Zielbild (S. 2/6/8: `#f0fdfa`, Kante `#0f766e`). Eine eigene Kastenform
   * für dieselbe Rolle liesse den Leser einen Unterschied vermuten, den es nicht gibt — dieselbe
   * Überlegung, aus der `figureMissing` und `notice` sich die Form teilen.
   *
   * ⚠ `marginTop` bleibt das der Aussage (14): der Kasten steht in der Reihe der Kernaussagen und
   * nicht als Anhang darunter.
   */
  statementAside: {
    padding: 10,
    borderLeftWidth: 2.6,
    borderLeftColor: PDF_COLORS.accent,
    backgroundColor: PDF_COLORS.accentSubtle,
  },
  statementTitle: { ...LEADING, fontSize: PDF_TYPE.h3, fontWeight: 600, color: PDF_COLORS.ink },
  /**
   * Das Verdikt (B3-2a) — Frage und Antwort, beide einen Grad über ihrer sonstigen Form.
   *
   * ⚠ Die ÜBERSCHRIFT steht auf `h2` und nicht auf `h3`: sie ist die FRAGE, auf die das Wort
   * darunter antwortet, und auf Bausteingrösse gesetzt läse sie sich als eine Zwischenüberschrift
   * von acht. Das Zielbild setzt sie mit 14 pt fett (S. 10, gemessen).
   *
   * ⚠ Das WORT nimmt den Grad der Kopfzahlen (27 pt, wie `headlineValue`) und ihre Kostenfarbe.
   * Es ist kein zweiter Grad daneben — die Antwort auf die Kernfrage eines Kapitels wiegt so viel
   * wie eine Kernzahl, und genau das sagt der gemeinsame Grad.
   */
  verdictTitle: { ...LEADING, fontSize: PDF_TYPE.h2, fontWeight: 700, color: PDF_COLORS.ink },
  verdictWord: {
    ...LEADING,
    marginTop: 6,
    fontSize: 27,
    fontWeight: 700,
    color: PDF_COLORS.negative,
  },
  statementAmountRow: { marginTop: 3, flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  statementAmount: { ...LEADING, fontSize: 15, fontWeight: 700 },
  statementAmountCaption: { ...LEADING, fontSize: PDF_TYPE.small, color: PDF_COLORS.textMuted },
  statementBody: { ...LEADING, marginTop: 6, color: PDF_COLORS.text },

  rowList: { marginTop: 5 },
  /**
   * Eine Zeile der Aufschlüsselung.
   *
   * ⚠ D15 Block 1, Punkt 5: Zebra und eine Mindesthöhe. Ohne beides zerfiel ein Streifen aus
   * fünf Zeilen optisch in fünf einzelne Absätze — die Hairline allein bindet sie nicht. Die
   * Mindesthöhe ist bewusst eine UNTERgrenze und keine feste Höhe: eine Zeile mit
   * Hinweis-Unterzeile muss weiterhin wachsen dürfen.
   */
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 18,
    paddingTop: 3.5,
    paddingBottom: 3.5,
    paddingLeft: 6,
    paddingRight: 6,
    borderTopWidth: 0.5,
    borderTopColor: PDF_COLORS.border,
  },
  /* Jede zweite Zeile. Derselbe Ton wie bei den Tabellen — ein Streifenmuster im Blatt. */
  rowZebra: { backgroundColor: PDF_COLORS.surfaceAlt },
  rowTotal: { borderTopWidth: 1, borderTopColor: PDF_COLORS.border },
  rowLabelCell: { flexGrow: 1, flexBasis: 0 },
  rowLabel: { ...LEADING, color: PDF_COLORS.text },
  rowLabelTotal: { ...LEADING, fontWeight: 600, color: PDF_COLORS.ink },
  rowHint: { ...LEADING, fontSize: PDF_TYPE.small, color: PDF_COLORS.textMuted },
  rowValue: { ...LEADING, fontWeight: 600 },


  /*
   * B3-3 (20a) — die nummerierte Liste. Am Zielbild gemessen (S. 11): Ziffer in `accent` und fett
   * am linken Satzrand, der Text 25,5 pt weiter rechts, zwischen zwei Punkten 11,9 pt Luft. Die
   * 13 pt der Ziffer sind ihr eigener Grad und keiner der Textstufen — sie ist eine Marke am Rand
   * und keine Überschrift.
   */
  pointList: { marginTop: 6 },
  point: { flexDirection: 'row' },
  /*
   * Der Abstand zum Punkt davor. Das Zielbild setzt 11,9 pt auf einen Durchschuss von 14,4 pt
   * (0,83 Zeilen); bei unseren engeren 11,9 pt Zeilenhöhe sind das 9,9.
   */
  pointGap: { marginTop: 10 },
  pointNumber: {
    width: 25.5,
    fontSize: 13,
    /* Der Durchschuss des Fliesstexts statt des eigenen: sonst steht die Ziffer in einer 16,3 pt
       hohen Zeile und ihre Grundlinie 3 pt unter der ersten Textzeile daneben. */
    lineHeight: (PDF_TYPE.body * PDF_TYPE.lineHeight) / 13,
    fontWeight: 700,
    color: PDF_COLORS.accent,
  },
  pointBody: { flexGrow: 1, flexBasis: 0 },
  /*
   * B3-4 — die Leadzeile eines Punkts. Sie nimmt `PDF_TYPE.h3` und ist damit grad- und
   * gewichtsgleich mit `statementTitle`: ein Punkt ist eine Gliederungsstufe des Bausteins, und
   * ein eigener Grad daneben wäre eine vierte Stufe für dieselbe Aufgabe. Ein neuer Token ist
   * deshalb nicht angelegt.
   */
  pointTitle: { ...LEADING, fontSize: PDF_TYPE.h3, fontWeight: 600, color: PDF_COLORS.ink },
  pointText: { ...LEADING, color: PDF_COLORS.text },

  /*
   * Vergleichstabelle (B23c-3b-2).
   *
   * ⚠ EINE Stufe kleiner als der Fliesstext (`small`, 8,5 pt): sechs Spalten in 499 pt Satzbreite
   * tragen bei 9,5 pt nicht ohne Umbruch, und eine Tabelle, in der die Hälfte der Zellen zweizeilig
   * wird, ist keine Tabelle mehr. Der Fliesstext daneben bleibt unverändert.
   */
  table: { marginTop: 8 },
  /**
   * ⚠ D15 Block 1, Punkt 4: der Kopf ist eine gefüllte Navy-Fläche mit weisser Schrift statt
   * einer Zeile mit Unterstrich. Bei acht Zeilen und drei Spalten war vorher nicht auf einen
   * Blick zu sehen, wo die Tabelle anfängt — die Kopfzeile sah aus wie ihre erste Datenzeile.
   */
  tableHeader: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: PDF_COLORS.ink,
    paddingTop: 3.5,
    paddingBottom: 3.5,
    paddingLeft: 6,
    paddingRight: 6,
  },
  tableRow: {
    flexDirection: 'row',
    gap: 6,
    paddingTop: 3,
    paddingBottom: 3,
    paddingLeft: 6,
    paddingRight: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: PDF_COLORS.border,
  },
  /* Jede zweite DATENzeile — Gruppenzeilen zählen nicht mit, s. `StatementTable`. */
  tableRowZebra: { backgroundColor: PDF_COLORS.surfaceAlt },
  tableHeaderCell: {
    ...LEADING,
    fontSize: PDF_TYPE.small,
    fontWeight: 600,
    color: PDF_COLORS.onNavy,
  },
  tableCell: { ...LEADING, fontSize: PDF_TYPE.small, color: PDF_COLORS.text },
  tableCellNote: { fontSize: PDF_TYPE.footer, lineHeight: PDF_TYPE.lineHeight, color: PDF_COLORS.textMuted },
  /* D9 — Gruppenüberschrift in der Datenquellen-Tabelle: abgesetzt, ohne Zeilentrenner darunter. */
  tableGroupRow: { paddingTop: 6, paddingBottom: 2, paddingLeft: 6, paddingRight: 6 },
  tableGroupLabel: {
    ...LEADING,
    fontSize: PDF_TYPE.small,
    fontWeight: 600,
    color: PDF_COLORS.ink,
  },

  /* Chart im Fluss (B23c-2) — bewusst KEIN Rahmen und KEIN Kasten, s. `ChartFigure`. */
  figure: { marginTop: 14 },
  /*
   * Legende eines Bildes (B23c-3b-1) — NATIV, nicht als Teil des Rasters.
   *
   * ⚠ Die Farben kommen aus `PDF_COLORS` und sind damit dieselben, die im Bild stehen: die
   * Heatmap zeichnet mit `var(--color-accent)`/`var(--color-ink)`, und `theme.ts` führt beide als
   * wörtliche Abschrift derselben Tokens. Eine hier neu gewählte Farbe wäre eine Legende, die eine
   * andere Grafik beschreibt als die daneben.
   */
  legend: { marginTop: 5, flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendSwatch: { width: 8, height: 8, borderRadius: 1.5 },
  /* Die Farbleiste der Heatmap — eine Zeile, Enden beschriftet, Null in der Mitte. */
  scale: { flexDirection: 'row', alignItems: 'center', gap: 5, width: '100%' },
  scaleEnd: { ...LEADING, fontSize: PDF_TYPE.small, color: PDF_COLORS.textMuted },
  scaleBar: { flexDirection: 'row', flexGrow: 1, height: 6 },
  scaleStep: { flexGrow: 1, flexBasis: 0, height: 6 },
  legendLabel: { ...LEADING, fontSize: PDF_TYPE.small, color: PDF_COLORS.textMuted },
  figureCaption: {
    ...LEADING,
    marginTop: 4,
    fontSize: PDF_TYPE.small,
    color: PDF_COLORS.textMuted,
  },
  figureStatement: { ...LEADING, marginTop: 4, color: PDF_COLORS.text },
  /* Die Zählzeile über der Kandidatentabelle („N Geräte geprüft, davon M …"). */
  countLine: { ...LEADING, marginTop: 12, fontWeight: 600, color: PDF_COLORS.ink },
  tableFootnote: { ...LEADING, marginTop: 6, fontSize: PDF_TYPE.small, color: PDF_COLORS.textMuted },
  figureMissing: {
    ...LEADING,
    marginTop: 14,
    padding: 10,
    borderLeftWidth: 2,
    borderLeftColor: PDF_COLORS.warning,
    backgroundColor: PDF_COLORS.surfaceAlt,
    fontSize: PDF_TYPE.small,
    color: PDF_COLORS.textMuted,
  },

  /*
   * Ein Hinweis (B23c-4) — ein Kasten mit farbiger Kante links.
   *
   * ⚠ DIESELBE FORM WIE `figureMissing`, und das ist Absicht: beides sind Aussagen ÜBER die
   * Zahlen und nicht welche von ihnen. Eine zweite Kastenform für dieselbe Rolle liesse den Leser
   * einen Unterschied vermuten, den es nicht gibt. Die Kantenfarbe trägt den Ton (`warning` =
   * Mangel an der Datengrundlage, `neutral` = eine Eigenschaft, die man kennen muss) — Farbe ist
   * Information, kein Dekor (DESIGN.md).
   */
  /**
   * Der Hinweiskasten.
   *
   * ⚠ D15 Block 1, Punkt 3: die Fläche hängt jetzt am Ton (`NOTICE_SURFACE`) und ist nicht mehr
   * für alle gleich, die Kante ist von 2 auf 2,6 pt gewachsen. Vorher trugen Warnung und
   * Feststellung dieselbe graue Fläche und unterschieden sich allein in einer 2 pt breiten
   * Kante — auf einem Blatt mit vier Kästen war der warnende nicht als solcher zu finden.
   * `backgroundColor` steht deshalb NICHT mehr hier, sondern wird je Kasten gesetzt.
   */
  notice: {
    marginTop: 12,
    padding: 10,
    borderLeftWidth: 2.6,
  },
  noticeTitle: {
    ...LEADING,
    fontSize: PDF_TYPE.noticeTitle,
    fontWeight: 600,
    color: PDF_COLORS.ink,
  },
  noticeBody: { ...LEADING, marginTop: 5, color: PDF_COLORS.text },
  noticeListLabel: {
    ...LEADING,
    marginTop: 5,
    fontSize: PDF_TYPE.small,
    fontWeight: 600,
    color: PDF_COLORS.ink,
  },
  noticeListItem: { ...LEADING, marginTop: 1, color: PDF_COLORS.text },
  noticeHint: { ...LEADING, marginTop: 5, color: PDF_COLORS.text },

  /*
   * Die zwei Schlussabsätze des Reports (Tarifherkunft, Preisstand) und der Vorbehalt.
   *
   * ⚠ Kleiner und leiser als der Fliesstext — wortgleich zur Rolle am Bildschirm
   * (`text-xs text-text-muted`): es sind Herkunftsangaben, keine Aussagen über das Ergebnis. Sie
   * stehen trotzdem im Dokument und nicht in einer Fussnote: ohne sie ist eine später archivierte
   * Baseline nicht mehr einzuordnen.
   */
  provenance: { ...LEADING, marginTop: 10, fontSize: PDF_TYPE.small, color: PDF_COLORS.textMuted },

  footnote: {
    ...LEADING,
    marginTop: 16,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: PDF_COLORS.border,
    fontSize: PDF_TYPE.small,
    color: PDF_COLORS.textMuted,
  },

  anchor: { height: 0 },

  /* Vorderseite „Auf einen Blick" — Abstände knapp, die Seite muss in jeder Variante auf ein Blatt. */
  execMeta: { fontSize: PDF_TYPE.small, lineHeight: PDF_TYPE.lineHeight, color: PDF_COLORS.textMuted },
  execBoxes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  execBox: {
    paddingVertical: EXEC_HERO.paddingVertical,
    paddingHorizontal: EXEC_HERO.padding,
    borderLeftWidth: EXEC_HERO.edge,
    borderLeftColor: PDF_COLORS.accent,
    backgroundColor: PDF_COLORS.surfaceAlt,
  },
  execBoxLabel: { fontSize: 9.5, lineHeight: 1.1, color: PDF_COLORS.textMuted },
  /*
   * Feste Zeilen: über der Zahl („bis zu", „frühestens") auch leer, damit die Zahlen beider Boxen auf
   * einer Höhe stehen. ⚠ Passt der Inhalt nicht in die feste Boxhöhe, lässt react-pdf Text stumm weg.
   */
  execBoxPrefixRow: { height: EXEC_HERO.prefixRowPt, justifyContent: 'flex-end' },
  execBoxPrefix: { fontSize: 11, lineHeight: 1.15, color: PDF_COLORS.text },
  execBoxValueRow: { height: EXEC_HERO.valueRowPt },
  execBoxValue: { lineHeight: 1.15, fontWeight: 700, color: PDF_COLORS.accent },
  execBoxSub: { lineHeight: 1.15, color: PDF_COLORS.text },
  /** Box im Speicherblock: Stil der Boxen oben, Innenabstand rundum gleich. */
  execPanel: {
    padding: EXEC_HERO.padding,
    borderLeftWidth: EXEC_HERO.edge,
    borderLeftColor: PDF_COLORS.accent,
    backgroundColor: PDF_COLORS.surfaceAlt,
  },
  execPanelTitle: {
    fontSize: EXEC_STORAGE.titlePt,
    lineHeight: PDF_TYPE.lineHeight,
    fontWeight: 700,
    color: PDF_COLORS.accent,
  },
  execPanelLine: {
    marginTop: 3,
    fontSize: EXEC_STORAGE.linePt,
    lineHeight: PDF_TYPE.lineHeight,
    color: PDF_COLORS.text,
  },
  execBasis: {
    marginTop: 4,
    fontSize: 9,
    lineHeight: PDF_TYPE.lineHeight,
    color: PDF_COLORS.textMuted,
  },
  execSection: {
    marginTop: 9,
    marginBottom: 4,
    fontSize: 12,
    lineHeight: PDF_TYPE.lineHeight,
    fontWeight: 700,
    color: PDF_COLORS.accent,
  },
  execText: {
    marginTop: 5,
    fontSize: EXEC_TEXT_PT,
    lineHeight: PDF_TYPE.lineHeight,
    color: PDF_COLORS.text,
  },
  execReview: {
    marginTop: 4,
    fontSize: EXEC_SWITCH_REVIEW_TEXT_PT,
    lineHeight: PDF_TYPE.lineHeight,
    color: PDF_COLORS.text,
  },
  /** Trennlinie mittig in der Fuge zwischen zwei Bereichen; die Überschrift danach ohne eigenen Abstand. */
  execDivider: {
    marginVertical: EXEC_DIVIDER_GAP_PT,
    borderTopWidth: 0.5,
    borderTopColor: PDF_COLORS.border,
  },
  execFooter: {
    marginTop: 6,
    fontSize: 8,
    lineHeight: PDF_TYPE.lineHeight,
    color: PDF_COLORS.textMuted,
  },
})

/**
 * Vorderseite „Auf einen Blick" (`executive-summary.ts`): genau eine Seite, ohne Agenda-Eintrag.
 * Die Diagramm-Plätze haben feste Masse (`EXEC_SLOTS`), damit der Umbruch nicht vom Raster abhängt.
 */
/** Eine Box oben auf der Vorderseite: Label, Zusatz, grosse Zahl (an die Breite angepasst), Unterzeile. */
function HeroBox({
  width,
  height,
  label,
  prefix,
  value,
  sub,
}: {
  width: number
  height: number
  label: string
  prefix: string | null
  value: string | null
  sub: string
}) {
  const inner = width - 2 * EXEC_HERO.padding - EXEC_HERO.edge
  const valuePt = value ? fitFontSize(value, inner, EXEC_HERO.valueMaxPt, true) : 0
  // Eine zweizeilige Unterzeile (`\n`) bekommt EINE Grösse, passend für die längere Zeile.
  const subPt = Math.min(...sub.split('\n').map((line) => fitFontSize(line, inner, EXEC_HERO.subMaxPt)))
  return (
    <View style={[styles.execBox, { width, height }]}>
      {value ? (
        <>
          <Text style={styles.execBoxLabel}>{label}</Text>
          <View style={styles.execBoxPrefixRow}>
            {prefix && <Text style={styles.execBoxPrefix}>{prefix}</Text>}
          </View>
          <View style={styles.execBoxValueRow}>
            <Text style={[styles.execBoxValue, { fontSize: valuePt }]}>{value}</Text>
          </View>
          <Text style={[styles.execBoxSub, { fontSize: subPt }]}>{sub}</Text>
        </>
      ) : (
        <>
          <Text style={styles.execBoxLabel}>{label}</Text>
          <Text style={[styles.execText, { marginTop: 13 }]}>{sub}</Text>
        </>
      )}
    </View>
  )
}

const execLines = (text: string, fontPt: number): number =>
  Math.max(1, Math.ceil(textWidthAt(text, fontPt) / EXEC_SLOTS.load.width))

/** Höhe einer Zusatzzeile unter den Boxen (Abstand 4 pt + Zeilen), damit das Lastgang-Diagramm genau so viel abgibt. */
function execInfoLinePt(text: string, fontPt: number): number {
  return 4 + execLines(text, fontPt) * fontPt * PDF_TYPE.lineHeight
}

/**
 * Mit eigenem Vertrag: die Höhe jeder Zeile des Wege-Satzes über zwei (der Satz zum neuen Preis
 * kommt dazu) — das Wege-Diagramm darüber gibt sie her. Sonst 0, die übrigen Seiten bleiben unverändert.
 */
function execWaysExtraPt(summary: ExecutiveSummary, waysSentence: string): number {
  if (!summary.ownContract) return 0
  return Math.max(0, execLines(waysSentence, EXEC_TEXT_PT) - 2) * EXEC_TEXT_PT * PDF_TYPE.lineHeight
}

function ExecutiveSummaryPage({ summary }: { summary: ExecutiveSummary }) {
  const copy = executiveSummaryCopy(summary)
  const { customerName, period, printedAt } = summary.header
  const meta = [customerName, period && `Zeitraum ${period}`, `Erstellt am ${printedAt}`]
    .filter(Boolean)
    .join(' · ')
  const band = breakEvenBandOf(summary.storage)
  const donut = execDonutOf(summary)
  // Beim eigenen Vertrag längerer Wege-Satz: erst das Wege-Diagramm bis zu seiner Mindesthöhe, den Rest das Lastgang-Diagramm.
  const waysExtra = execWaysExtraPt(summary, copy.waysSentence)
  const waysCut = Math.min(
    waysExtra,
    Math.max(0, EXEC_SLOTS.ways.height - waysMinHeightPt(summary.ways.length)),
  )
  const heroHeight = [copy.savingBox.sub, copy.paybackBox?.sub ?? ''].some((sub) => sub.includes('\n'))
    ? EXEC_HERO.height + EXEC_HERO.subLinePt
    : EXEC_HERO.height

  return (
    <View style={styles.body}>
      <Text style={styles.execMeta}>{meta}</Text>
      <Text style={[styles.h2, { marginTop: 4 }]}>Auf einen Blick</Text>
      <View style={styles.execBoxes}>
        <HeroBox
          width={copy.paybackBox ? EXEC_HERO.boxWidth : EXEC_SLOTS.load.width}
          height={heroHeight}
          label={copy.savingBox.label}
          prefix={copy.savingBox.qualifier}
          value={copy.savingBox.amount}
          sub={copy.savingBox.sub}
        />
        {copy.paybackBox && (
          <HeroBox
            width={EXEC_HERO.boxWidth}
            height={heroHeight}
            label={copy.paybackBox.label}
            prefix={copy.paybackBox.prefix}
            value={copy.paybackBox.value}
            sub={copy.paybackBox.sub}
          />
        )}
      </View>
      {copy.switchLine && <Text style={styles.execBasis}>{copy.switchLine}</Text>}
      <Text style={styles.execBasis}>{copy.basisLine}</Text>
      {copy.contractNote && <Text style={styles.execReview}>{copy.contractNote}</Text>}

      {summary.load.dailyPeaks.length > 0 && (
        <>
          <View style={styles.execDivider} />
          <Text style={[styles.execSection, { marginTop: 0 }]}>Ihr Lastgang</Text>
          <ExecLoadChart
            load={summary.load}
            slot={{
              ...EXEC_SLOTS.load,
              // Was über dem Diagramm hinzukommt, gibt es her: Rückblick-, Vertrags- und Tarifwechsel-Zeile, höhere Boxen.
              height:
                EXEC_SLOTS.load.height -
                (summary.switchReview ? EXEC_SWITCH_REVIEW_PT : 0) -
                (copy.contractNote ? execInfoLinePt(copy.contractNote, EXEC_SWITCH_REVIEW_TEXT_PT) : 0) -
                (copy.switchLine ? execInfoLinePt(copy.switchLine, 9) : 0) -
                (waysExtra - waysCut) -
                (heroHeight - EXEC_HERO.height),
            }}
          />
          <Text style={styles.execText}>{copy.loadSentence}</Text>
        </>
      )}

      {summary.ways.length > 0 && (
        <>
          <View style={styles.execDivider} />
          <Text style={[styles.execSection, { marginTop: 0 }]}>
            {copy.waysTitle ?? 'Ihre Stromkosten pro Jahr'}
          </Text>
          <ExecWaysChart
            ways={summary.ways}
            labels={copy.wayLabels}
            slot={{
              ...EXEC_SLOTS.ways,
              height: EXEC_SLOTS.ways.height - waysCut,
            }}
          />
          <Text style={styles.execText}>{copy.waysSentence}</Text>
        </>
      )}
      {summary.switchReview && <Text style={styles.execReview}>{summary.switchReview}</Text>}

      {(copy.storageVerdict || band) && <View style={styles.execDivider} />}
      {copy.storageVerdict && (
        <Text style={[styles.execSection, { marginTop: 0 }]}>Ihr Speicher</Text>
      )}
      {band && (
        <View style={[styles.execBoxes, copy.storageVerdict ? {} : { marginTop: 0 }]}>
          <View
            style={[
              styles.execPanel,
              donut
                ? { width: EXEC_HERO.boxWidth, height: EXEC_STORAGE.height }
                : { width: EXEC_SLOTS.load.width },
            ]}
          >
            <Text style={styles.execPanelTitle}>Ihr Speicher</Text>
            {copy.storageSaving && <Text style={styles.execPanelLine}>{copy.storageSaving}</Text>}
            <View style={{ marginTop: 3 }}>
              <ExecBreakEvenChart
                band={band}
                slot={donut ? EXEC_SLOTS.breakEvenHalf : EXEC_SLOTS.breakEven}
              />
            </View>
          </View>
          {donut && (
            <View style={[styles.execPanel, { width: EXEC_HERO.boxWidth, height: EXEC_STORAGE.height }]}>
              <Text
                style={[
                  styles.execPanelTitle,
                  { fontSize: fitFontSize(copy.donutTitle, EXEC_SLOTS.donut.width, EXEC_STORAGE.titlePt, true) },
                ]}
              >
                {copy.donutTitle}
              </Text>
              <View style={{ marginTop: 3 }}>
                <ExecSavingsDonut donut={donut} slot={EXEC_SLOTS.donut} />
              </View>
              <ExecSavingsDonutNotes notes={donut.negativeNotes} width={EXEC_SLOTS.donut.width} />
            </View>
          )}
        </View>
      )}
      {copy.storage && (
        <Text style={styles.execText}>
          {copy.storage.map((run, i) =>
            run.bold ? (
              <Text key={i} style={{ fontWeight: 700 }}>
                {run.text}
              </Text>
            ) : (
              run.text
            ),
          )}
        </Text>
      )}
      {copy.storageVerdict && <Text style={styles.execText}>{copy.storageVerdict}</Text>}

      <Text style={styles.execFooter}>{EXECUTIVE_SUMMARY_FOOTER}</Text>
    </View>
  )
}

/**
 * Der Sentinel, mit dem der erste Durchlauf misst, auf welcher Seite ein Kapitel beginnt.
 *
 * Er rendert NICHTS (`render` gibt `null` zurück, Höhe 0) und ist ausdrücklich NICHT `fixed` — ein
 * fixiertes Element wiederholt sich auf jeder Seite und meldete dann zuletzt die letzte statt der
 * ersten. Position innerhalb der Seite ist gleichgültig: gemessen meldet jedes nicht-fixierte
 * Element die Seite, auf der SEINE `<Page>` begann (`page-numbers.ts`, Aufbau C) — genau die
 * Grösse, die die Agenda braucht.
 */
function SectionAnchor({ id, sink }: { id: string; sink: PageNumberSink }) {
  return (
    <Text
      style={styles.anchor}
      render={({ pageNumber }) => {
        recordSectionPage(sink, id, pageNumber)
        return null
      }}
    />
  )
}

/** Kopf- und Fusszeile. Auf JEDER Seite, das Deckblatt eingeschlossen. */
function PageFurniture({ sink, docLabel }: { sink: PageNumberSink; docLabel: string | null }) {
  return (
    <>
      <View style={styles.header} fixed>
        <View style={styles.headerRow}>
          {/*
            Die BESTEHENDE Emblem-Datei aus `public/brand/` — dieselbe, die der CSS-Druck benutzt,
            kein zweites Bild. react-pdf holt sie beim ersten Erzeugen per `fetch` von der EIGENEN
            Herkunft; danach liegt sie im Cache (gemessen, s. Handover).
          */}
          <Image src="/brand/coolin-emblem.png" style={styles.headerMark} />
          <View style={styles.headerMarkSpacer} />
          {/*
            ⚠ D15 Block 1, Punkt 7: die Wortmarke ist zweifarbig. `PRINT_COMPANY.name` bleibt die
            EINE Quelle des Wortlauts und wird hier nur an seinem Leerzeichen geteilt — ein zweites
            Mal ausgeschrieben liefen die beiden Hälften beim nächsten Umbenennen auseinander, und
            der Drift-Test in `apps/web` prüft den Wortlaut, nicht seine Darstellung.
          */}
          <Text style={styles.headerWordmark}>{PRINT_COMPANY.name.split(' ')[0]}</Text>
          <Text style={styles.headerWordmarkAccent}>
            {PRINT_COMPANY.name.split(' ').slice(1).join(' ')}
          </Text>
          {/*
            Wessen Report das ist — auf jedem Blatt. Der TITEL steht bewusst nicht hier: er ist
            editierbar und im Realfall zu lang für eine Kopfzeile (der Urbanz-Titel misst 54
            Zeichen), und er steht ohnehin gross auf dem Deckblatt. Was ein weitergereichtes Blatt
            nicht mehr hergibt, ist die Zuordnung zum Kunden.
          */}
          {docLabel && <Text style={styles.headerDoc}>{docLabel}</Text>}
        </View>
        <View style={styles.headerBar} />
      </View>

      <View style={styles.footer} fixed>
        <Text>
          {PRINT_COMPANY.name} · {PRINT_COMPANY.street} · {PRINT_COMPANY.city}
        </Text>
        <View style={styles.footerRight}>
          <Text>{PRINT_COMPANY.web}</Text>
          <Text>·</Text>
          {/*
            Der Seitenzähler.

            Er steht in der Fusszeilen-Zeile und nicht frei darüber, damit er seine Breite aus dem
            Flex-Layout bekommt statt aus einer absoluten Positionierung.

            ⚠ DASS ER ÜBERHAUPT ERSCHEINT, HÄNGT AM FEHLENDEN `lineHeight` AUF DER SEITE — s. die
            Warnung an `styles.page`. Der erste Anlauf dieses Abschnitts lieferte ein PDF ganz OHNE
            Fusszeile; die naheliegende Erklärung (Breite 0 wegen fehlendem `left`) war die
            falsche — nachgemessen war es der geerbte Zeilenabstand.

            ⚠ KONVENTION: das DECKBLATT ZÄHLT MIT — es ist „Seite 1 von N". Die Alternative
            (Deckblatt ungezählt) verlangte eine zweite Zählung neben `pageNumber`, und die stünde
            dann neben der Wahrheit des Seitenbaums. Die Agenda verweist deshalb ebenfalls auf
            gezählte Seiten.

            Derselbe Rückruf nimmt die Gesamtseitenzahl auf — sie ist der Wächter dafür, dass beide
            Durchläufe dasselbe Dokument ergeben (`measurementsAgree`).
          */}
          <Text
            render={({ pageNumber, totalPages }) => {
              recordTotalPages(sink, totalPages)
              return `Seite ${pageNumber} von ${totalPages}`
            }}
          />
        </View>
      </View>
    </>
  )
}

/**
 * Die Wortmarke auf den zwei navyfarbenen Seiten — Emblem auf weisser Kachel plus Schriftzug.
 *
 * EIN Baustein für Deck- UND Abschlussseite: zwei Fassungen derselben Marke auf zwei Seiten
 * desselben Dokuments wären der Unterschied, den niemand beabsichtigt und jeder sieht.
 */
function NavyLockup() {
  return (
    <View style={styles.navyLockup}>
      {/*
        Die BESTEHENDE Emblem-Datei aus `public/brand/` — dieselbe, die Kopfzeile und CSS-Druck
        benutzen, kein zweites Bild.
      */}
      <View style={styles.navyTile}>
        <Image src="/brand/coolin-emblem.png" style={styles.navyMark} />
      </View>
      <View>
        <Text style={styles.navyWordmark}>{PRINT_COMPANY.name}</Text>
        <Text style={styles.navyWordmarkSub}>Peak Shaving &amp; Speicher-Wirtschaftlichkeit</Text>
      </View>
    </View>
  )
}

/**
 * Das Deckblatt — vollflächig Navy, weisse Typografie.
 *
 * ── ⚠ WARUM HIER KEINE KOPF-/FUSSZEILE STEHT ───────────────────────────────────────────────────
 * `PageFurniture` zeichnet eine navyfarbene Wortmarke und eine graue Fusszeile auf weissem Grund;
 * auf einer navyfarbenen Fläche wäre die Wortmarke unsichtbar und die Fusszeile ein grauer Streifen
 * ohne Bezug. Die Seite trägt ihre eigene, grössere Marke oben.
 *
 * ⚠ DIE SEITENZÄHLUNG BLEIBT UNVERÄNDERT: `pageNumber` kommt von react-pdf und nicht von der
 * Fusszeile — das Deckblatt zählt weiterhin mit („Seite 2 von N" auf der Agenda, D5-Konvention),
 * es zeigt seine Zahl nur nicht an. `recordTotalPages` läuft über die Fusszeilen aller übrigen
 * Seiten und ist damit unberührt.
 *
 * ── DER DEMODATEN-VORBEHALT STEHT HIER NICHT MEHR ──────────────────────────────────────────────
 * Er ist nicht entfallen, sondern steht ab jetzt nur noch im Schlusskapitel „Annahmen und
 * Datengrundlage" (`BasisChapter.disclaimer`, `reportDisclaimer` in `content.ts`). Er gehört
 * inhaltlich dorthin, wo das Dokument seine Grenzen benennt; auf dem Deckblatt stand er als
 * einzige Kleinschrift unter einer sonst repräsentativen Seite. Seit `PdfReportOrigin` steht er
 * dort nur noch bei `origin === 'demo'` (Prüfstand) — ein Lauf über echte Kundendaten ist keine
 * Demo-Berechnung, auch solange die ROI-Validierung gegen Martins Referenzfall (§8) noch aussteht.
 */
function Cover({ input }: { input: PdfReportInput }) {
  const customer = input.customer
  const hasCustomer = Boolean(customer?.company || customer?.name || customer?.address)
  const countryLabel = countryDisplay(input.country).reportLabel

  return (
    <>
      <NavyLockup />
      <View style={styles.coverBody}>
        <View style={styles.coverRule} />
        <Text style={styles.coverTitle}>{input.title}</Text>
        <Text style={styles.coverSubtitle}>{input.subtitle}</Text>

        {/*
        Jedes Feld nur, wenn es einen Wert hat — dasselbe Muster wie `print-cover.tsx`: ein sichtbar
        leeres Feld oder ein Platzhalterstrich auf einem Deckblatt sieht aus wie ein Fehler beim
        Ausdrucken, nicht wie eine nicht gestellte Frage.
      */}
        {hasCustomer && (
          <View style={styles.coverCustomer}>
            <Text style={styles.coverCustomerLabel}>ERSTELLT FÜR</Text>
            {customer?.company && <Text style={styles.coverCompany}>{customer.company}</Text>}
            {customer?.name && <Text style={styles.coverName}>{customer.name}</Text>}
            {/*
              Mehrzeilig: die Adresse kommt als Freitext, und Zeilenumbrüche sind darin die
              Gliederung. `\n` bricht in react-pdf um; ein einzelner Text-Knoten mit dem Rohwert
              zeigte die Zeilen sonst hintereinander.
            */}
            {customer?.address && (
              <View style={styles.coverAddressBlock}>
                {customer.address
                  .split('\n')
                  .map((line) => line.trim())
                  .filter((line) => line !== '')
                  .map((line, index) => (
                    <Text key={`${index}-${line}`} style={styles.coverAddress}>
                      {line}
                    </Text>
                  ))}
              </View>
            )}
          </View>
        )}

        <View style={styles.coverMeta}>
          {input.period && (
            <View style={styles.coverMetaRow}>
              <Text style={styles.coverMetaLabel}>Ausgewerteter Zeitraum</Text>
              <Text style={styles.coverMetaValue}>{input.period}</Text>
            </View>
          )}
          <View style={styles.coverMetaRow}>
            <Text style={styles.coverMetaLabel}>Erstellt am</Text>
            <Text style={styles.coverMetaValue}>{input.printedAt}</Text>
          </View>
          {countryLabel && (
            <View style={styles.coverMetaRow}>
              <Text style={styles.coverMetaLabel}>Land</Text>
              <Text style={styles.coverMetaValue}>{countryLabel}</Text>
            </View>
          )}
        </View>
      </View>
    </>
  )
}

/**
 * Die Abschlussseite — dieselbe navyfarbene Fläche wie das Deckblatt, als Klammer um das Dokument.
 *
 * ── WAS HIER STEHT, UND WARUM GENAU DAS ───────────────────────────────────────────────────────
 * Ein Analyse-Report wird weitergereicht, ausgedruckt und auf einen Tisch gelegt. Die Rückseite
 * beantwortet deshalb die eine Frage, die dann offen ist: **wen rufe ich an?** Sie trägt
 * Ansprechperson mit Rolle, Telefonnummer, E-Mail-Adresse, Web und die Anschrift.
 *
 * Dazu — und das ist die zweite Aufgabe der Seite — die **Wiedererkennung des Dokuments**: Titel
 * und ausgewerteter Zeitraum stehen unten noch einmal. Ein Blatt, das sich vom Stapel löst, ist
 * sonst nicht mehr zuzuordnen; auf dem Deckblatt steht es, aber das liegt dann woanders.
 *
 * ⚠ AUSDRÜCKLICH KEINE ZAHL UND KEINE AUSSAGE ÜBER DAS ERGEBNIS. Eine Rückseite, die eine
 * Ersparnis wiederholt, wäre ein Werbeblatt — und die Zahl stünde ohne die Vorbehalte, unter denen
 * sie im Dokument gilt. Der Vorbehalt selbst steht im Schlusskapitel davor.
 *
 * ⚠ UND KEINE ECG-PFLICHTANGABEN (Firmenbuch, UID, Rechtsträger). Sie gehören ins Impressum; eine
 * Kontaktseite ist eine Absenderangabe, und eine halbe Pflichtangabe wäre schlechter als keine —
 * dieselbe Begründung wie im Kopf von `lib/company.ts`.
 */
function Outro({ input }: { input: PdfReportInput }) {
  return (
    <>
      <NavyLockup />
      <View style={styles.outroBody}>
        <View style={styles.coverRule} />
        <Text style={styles.outroHeadline}>Sprechen wir über Ihre Zahlen.</Text>
        <Text style={styles.outroLead}>
          Diese Auswertung ist der Ausgangspunkt, nicht das Angebot. Wir gehen sie mit Ihnen durch,
          prüfen die Annahmen gegen Ihre Netzrechnung und rechnen die Auslegung auf Ihren Betrieb.
        </Text>

        <View style={styles.outroContact}>
          <Text style={styles.outroLabel}>IHR ANSPRECHPARTNER</Text>
          <Text style={styles.outroPerson}>{REPORT_CONTACT.name}</Text>
          <Text style={styles.outroRole}>{REPORT_CONTACT.role}</Text>
          <View style={styles.outroLines}>
            <Text style={styles.outroLine}>{REPORT_CONTACT.phone}</Text>
            <Text style={styles.outroLine}>{REPORT_CONTACT.email}</Text>
          </View>
        </View>

        <View style={styles.outroFoot}>
          <Text style={styles.outroFootLine}>
            {PRINT_COMPANY.name} · {PRINT_COMPANY.street} · {PRINT_COMPANY.city} ·{' '}
            {PRINT_COMPANY.web}
          </Text>
          {/*
            Die Wiedererkennung des Blattes — kein Ergebnis, nur die Kennzeichnung des Dokuments.
            `period` fehlt bei einem leeren Lastgang; dann steht die Zeile ohne Zeitraum da, statt
            einen Gedankenstrich zu drucken (dasselbe Muster wie auf dem Deckblatt).
          */}
          <Text style={styles.outroFootLine}>
            {input.title}
            {input.period ? ` · Zeitraum ${input.period}` : ''} · Erstellt am {input.printedAt}
          </Text>
        </View>
      </View>
    </>
  )
}

function AgendaRow({ section, pages }: { section: ReportSection; pages: AgendaPageNumbers }) {
  if (!sectionHasPageNumber(section)) {
    return <Text style={styles.agendaItem}>{section.title}</Text>
  }
  const page = pages?.[section.id]
  return (
    <View style={styles.agendaChapter}>
      <Text style={styles.agendaChapterLabel}>{section.title}</Text>
      <Text style={styles.agendaPageCell}>{page === undefined ? '' : String(page)}</Text>
    </View>
  )
}

function Agenda({
  sections,
  pages,
}: {
  /**
   * ⚠ HEREINGEREICHT UND NICHT HIER GEBILDET (B23c-3b-1). Seit dem „Ladeverhalten"-Kapitel gibt es
   * ein Kapitel, das nicht in jedem Dokument entsteht — und die Agenda darf genau dann keinen
   * Eintrag dafür tragen. Die Entscheidung fällt EINMAL in `ReportDocument` und speist Agenda UND
   * Seitenbaum; zwei getrennte Auswertungen ergäben einen Eintrag ohne Kapitel (Zahlenspalte bleibt
   * leer, weil kein Sentinel meldet) oder ein Kapitel ohne Eintrag.
   */
  sections: readonly ReportSection[]
  pages: AgendaPageNumbers
}) {
  return (
    <View style={styles.body}>
      <Text style={styles.h2}>Inhalt</Text>
      <Text style={styles.lead}>
        Was in diesem Dokument steht — und auf welcher Seite es beginnt.
      </Text>
      <View style={styles.agendaList}>
        {sections.map((section) => (
          <AgendaRow key={section.id} section={section} pages={pages} />
        ))}
      </View>
      {/*
        ⚠ DIE EINRÜCKUNG IST DIE AUSSAGE, NICHT EINE FEHLENDE ZAHL. Unterpunkte tragen bewusst keine
        eigene Seitenzahl: gemessen liefert react-pdf für ein Element innerhalb einer umbrechenden
        Seite die Zahl des SEITENANFANGS, nicht die tatsächliche (`page-numbers.ts`, Aufbau C). Die
        Zahl des Kapitels für sie zu wiederholen wäre für jeden Unterpunkt falsch, der eine Seite
        weiter beginnt — und das ist bei sechs Absätzen der Regelfall.
      */}
      <Text style={styles.agendaHint}>
        Unterpunkte sind eingerückt und beginnen im Kapitel darüber.
      </Text>
    </View>
  )
}

/** Die semantischen Töne in Farbe — an EINER Stelle, nicht an jeder Zeile. */
const TONE_COLOR: Record<ReportTone, string> = {
  positive: PDF_COLORS.positive,
  warning: PDF_COLORS.warning,
  neutral: PDF_COLORS.text,
}

/**
 * Die Farbe der EINEN grossen Zahl einer Aussage — B3-2a.
 *
 * ⚠ SIE STEHT NEBEN `TONE_COLOR` UND ERWEITERT ES NICHT, aus demselben Grund wie
 * `NOTICE_SURFACE` darunter: `TONE_COLOR` färbt auch jeden ZEILENWERT einer Aufschlüsselung, und
 * dort gibt es `negative` nicht (eine Kostenzeile ist `warning`). Ein gemeinsames Objekt hätte den
 * vierten Wert an beide Stellen gegeben — s. `ReportAmountTone` in `statement.ts`.
 */
const AMOUNT_COLOR: Record<ReportAmountTone, string> = {
  positive: PDF_COLORS.positive,
  warning: PDF_COLORS.warning,
  negative: PDF_COLORS.negative,
}

/**
 * Fläche und Kante eines HINWEISKASTENS je Ton (D15 Block 1, Punkt 3).
 *
 * ── ⚠ WARUM DAS NICHT `TONE_COLOR` ERWEITERT, SONDERN DANEBEN STEHT ────────────────────────────
 * `TONE_COLOR` färbt drei verschiedene Dinge: den Wert einer Zeile, den Betrag einer Aussage und
 * bisher auch die Kante eines Kastens. Für die ersten beiden ist `neutral` = `text` richtig — ein
 * Betrag ohne Wertung ist schwarz. Für eine 2,6 pt breite Kante ist derselbe Wert zu laut: sie
 * behauptete dann Dringlichkeit, wo nichts Dringendes steht. Ein gemeinsames Objekt hätte diesen
 * Unterschied nur um den Preis verstecken können, dass eine Änderung an einer Stelle zwei andere
 * mitnimmt.
 *
 * ── ⚠ WARUM `neutral` KEINE TEAL FLÄCHE BEKOMMT ──────────────────────────────────
 * Das Zielbild kennt nur teal und amber (Bestandsaufnahme §4.4).
 *
 * ⚠ BERICHTIGT MIT B3-2a: hier stand, teal bedeute dort eine GUTE Nachricht. Nachgemessen stimmt
 * das nicht — alle drei teal Kästen des Zielbildes tragen einen Vorbehalt, und einer TRÄGT DIE
 * ABSAGE SELBST („Ausserdem schon geklärt": „Ein zusätzlicher Batteriespeicher lohnt sich für Sie
 * derzeit nicht", S. 2). Teal markiert dort einen ERLEDIGTEN NEBENSTRANG — eine Bemerkung, die zum
 * Kapitel gehört, aber nicht in seiner Hauptlinie steht — und keine Wertung.
 *
 * ⚠ DIE ENTSCHEIDUNG BLEIBT TROTZDEM, mit dem richtigen Grund: ein `ReportNotice` ist kein
 * Nebenstrang, sondern eine Feststellung ÜBER DIE DATENGRUNDLAGE der Zahlen daneben
 * (`statement.ts`). „PV-Erzeugung geschätzt" oder „Datenqualität" als erledigt zu markieren wäre
 * dieselbe Verwechslung in der anderen Richtung. `neutral` bleibt deshalb auf `surfaceAlt`; die
 * teal Kästen des Zielbildes sind `ReportStatement`s, und dort gehört `accentSubtle` hin (B3-2b).
 */
const NOTICE_SURFACE: Record<ReportNotice['tone'], string> = {
  warning: PDF_COLORS.warningSubtle,
  neutral: PDF_COLORS.surfaceAlt,
}
const NOTICE_EDGE: Record<ReportNotice['tone'], string> = {
  warning: PDF_COLORS.warning,
  neutral: PDF_COLORS.textMuted,
}

function StatementRow({ row, zebra }: { row: ReportRow; zebra: boolean }) {
  return (
    <View
      wrap={false}
      style={[styles.row, zebra ? styles.rowZebra : {}, row.total ? styles.rowTotal : {}]}
    >
      <View style={styles.rowLabelCell}>
        <Text style={row.total ? styles.rowLabelTotal : styles.rowLabel}>{row.label}</Text>
        {/* Der Hinweis steht NUR, wo es einen gibt — eine leere zweite Zeile wäre ein Loch. */}
        {row.hint && <Text style={styles.rowHint}>{row.hint}</Text>}
      </View>
      <Text style={[styles.rowValue, { color: TONE_COLOR[row.tone] }]}>{row.value}</Text>
    </View>
  )
}

/**
 * Ein Hinweis (B23c-4) — eine Feststellung ÜBER die Zahlen.
 *
 * ── ⚠ EIN BAUSTEIN FÜR VIER STELLEN ───────────────────────────────────────────────────────────
 * Die drei Hinweise bei der Kern-Kennzahl (`summary.ts`) und die zwei Kästen des Schlusskapitels
 * (`basis.ts`: Datenqualität, Blocker-Befund) rendern hier durch. Vier eigene Formen für dieselbe
 * Rolle wären genau die Doppelung, die man erst bemerkt, wenn eine davon ein Feld bekommt und der
 * Leser den Unterschied für eine Bedeutung hält.
 *
 * ── ⚠ HIER STEHT BEWUSST KEIN `wrap={false}` — ANDERS ALS BEI `Statement` ─────────────────────
 * Eine Kernaussage trägt eine feste Zahl von Zeilen und ist damit nachweislich kleiner als der
 * Satzspiegel; ein Hinweis nicht: die Aufzählung des Blocker-Befunds führt die betroffenen
 * ZEITBEREICHE, und wie viele es sind, entscheidet die Datenlage. Ein `wrap={false}`-Block, der
 * die Seite sprengt, wird von react-pdf ABGESCHNITTEN statt umgebrochen — bei einem Befund über
 * fehlende Preise wäre das ein stiller Inhaltsverlust an genau der Stelle, die sagt, was fehlt.
 *
 * Der Preis dafür ist ein Hinweis, der im Ungünstigsten über einen Seitenwechsel läuft. Dieselbe
 * Abwägung steht bereits an `ResultsChapter`: eine unschöne Seite ist besser als ein Block, den
 * niemand mehr ganz sieht.
 *
 * ⚠ Fehlt eine Aufzählung oder ein Zusatzabsatz, wird NICHTS gerendert — keine leere Zeile, keine
 * Beschriftung ohne Inhalt. Dasselbe Muster wie beim `hint` einer Zeile und beim leeren
 * Adressfeld des Deckblatts.
 */
/** `keepTogether`: der Kasten wird nie geteilt — nur für Kästen, deren Ableitung ihn deutlich unter einer Seite hält. */
function Notice({ notice, keepTogether = false }: { notice: ReportNotice; keepTogether?: boolean }) {
  return (
    <View
      wrap={!keepTogether}
      style={[
        styles.notice,
        { backgroundColor: NOTICE_SURFACE[notice.tone], borderLeftColor: NOTICE_EDGE[notice.tone] },
      ]}
    >
      <Text style={styles.noticeTitle}>{notice.title}</Text>
      <Text style={styles.noticeBody}>{notice.body}</Text>
      {notice.list && (
        <View>
          {notice.list.label && <Text style={styles.noticeListLabel}>{notice.list.label}</Text>}
          {notice.list.items.map((item) => (
            <Text key={item} style={styles.noticeListItem}>
              · {item}
            </Text>
          ))}
        </View>
      )}
      {notice.hints.map((hint) => (
        <Text key={hint} style={styles.noticeHint}>
          {hint}
        </Text>
      ))}
    </View>
  )
}

/**
 * Eine Kernaussage.
 *
 * ⚠ `wrap={false}`: eine Aussage, deren Kopfzahl auf der einen und deren Aufschlüsselung auf der
 * nächsten Seite steht, ist genau die Trennung, die einen Betrag ohne seinen Vorbehalt dastehen
 * lässt. Umbrechen darf das Kapitel zwischen den Aussagen, nicht innerhalb einer.
 *
 * ⚠ GEMESSEN UND VERWORFEN: `minPresenceAhead` (react-pdfs Waisenschutz) bewegt hier NICHTS — mit
 * 46 pt und mit 56 pt, am `wrap={false}`-Element wie an einem umschliessenden `View`, blieb der
 * Umbruch in allen drei Prüfläufen unverändert. Es steht deshalb nicht im Code: eine Zeile, die
 * einen Schutz behauptet, den sie nicht leistet, ist schlimmer als kein Schutz. Die Folge ist als
 * offener Punkt benannt (s. `ResultsChapter`).
 */
/**
 * Stufe D — der Körper wird HIER aufgelöst und nicht in der Ableitung.
 *
 * ⚠ `statement.id` ist der Ursprung des Verweises, und ohne ihn gibt es kein „oben": eine
 * Ortsangabe ist eine Aussage über ZWEI Bausteine. Deshalb reicht es nicht, den Text zu ersetzen —
 * der Resolver muss wissen, wer spricht.
 */
function Statement({
  statement,
  layout,
  breakBetweenParts = false,
  figure,
  tail,
}: {
  statement: ReportStatement
  layout: ReportLayout
  /**
   * Die Aussage darf an zwei Stellen umbrechen: nach Kopfzahl und Zeilen und vor dem Hinweiskasten
   * — jeder der drei Teile bleibt für sich `wrap={false}`. Für Aussagen, die als Ganzes fast eine
   * Seite füllen (Kaufaussage), sonst schiebt ein Überhang von wenigen pt alles auf die Folgeseite.
   */
  breakBetweenParts?: boolean
  /** Ein Bild direkt unter den Zeilen — nur zusammen mit `breakBetweenParts`. */
  figure?: ReactNode
  /** Ein Absatz vor dem Hinweiskasten, der mit ihm zusammen umbricht — nur mit `breakBetweenParts`. */
  tail?: ReactNode
}) {
  /*
   * B3-2a — das VERDIKT ist die einzige Aussage, deren Kopfzahl ein Wort ist: die Antwort auf
   * eine Frage als Überschrift, im Kostenton (`ReportAmountTone`, `statement.ts`). Es steht am
   * Ton und nicht an einer Kennung — was diese Form bekommt, entscheidet die Ableitung.
   */
  const verdict = statement.amount?.tone === 'negative' ? statement.amount : null

  /*
   * B3-2b — der erledigte Nebenstrang steht im teal Kasten, und sein Titel eine Stufe kleiner:
   * er ist eine Bemerkung zum Kapitel und kein neunter Abschnitt darin (`PDF_TYPE.noticeTitle`
   * ist aus genau diesem Grund schon da). Auch das entscheidet die Ableitung, nicht eine Kennung.
   */
  const aside = statement.aside === true

  const body = resolveReportSegments(statement.body, layout, statement.id)
  /* B3-3 — aufgelöst und nicht in der Ableitung gezählt: s. `statementPoints`. */
  const points = statementPoints(statement, layout)
  /* Ein einzelner Punkt ist keine Liste — s. unten. */
  const lonePoint = points.length === 1 ? points[0] : undefined

  /* Ein ausgezeichnetes Stück trägt den Ton der Kopfzahl — ohne Kopfzahl läuft es im Text mit. */
  const marked = (segments: ReportTextSegment[]) =>
    segments.map((segment, index) =>
      segment.accent && statement.amount ? (
        <Text key={index} style={{ color: AMOUNT_COLOR[statement.amount.tone] }}>
          {segment.text}
        </Text>
      ) : (
        segment.text
      ),
    )

  const headPart = (
    <>
      <Text
        style={verdict ? styles.verdictTitle : aside ? styles.noticeTitle : styles.statementTitle}
      >
        {statement.title}
      </Text>
      {/* Keine Kopfzahl, wo es keine gibt (der Zusatzspeicher-Klarsatz) — s. `summary.ts`. */}
      {verdict ? (
        /* Ohne Bezugsgrösse: sie steht als Satz im Fliesstext darunter (s. `buildVerdict`). */
        <Text style={styles.verdictWord}>{verdict.value}</Text>
      ) : (
        statement.amount && (
          <View style={styles.statementAmountRow}>
            <Text style={[styles.statementAmount, { color: AMOUNT_COLOR[statement.amount.tone] }]}>
              {statement.amount.value}
            </Text>
            <Text style={styles.statementAmountCaption}>{statement.amount.caption}</Text>
          </View>
        )
      )}
      {statement.rows.length > 0 && (
        <View style={styles.rowList}>
          {statement.rows.map((row, index) => (
            <StatementRow key={row.label} row={row} zebra={index % 2 === 1} />
          ))}
        </View>
      )}
    </>
  )
  const detailPart = (
    <>
      {statement.subBlock && (
        <View style={styles.pointList}>
          <Text style={styles.pointTitle}>{statement.subBlock.title}</Text>
          <View style={styles.rowList}>
            {statement.subBlock.rows.map((row, index) => (
              <StatementRow key={row.label} row={row} zebra={index % 2 === 1} />
            ))}
          </View>
          <Text style={[styles.pointText, { marginTop: 4 }]}>{statement.subBlock.note}</Text>
        </View>
      )}
      {/*
        B3-2a — der Körper kommt in STÜCKEN und nicht als eine Zeichenkette: eines davon darf
        AUSGEZEICHNET sein (`ReportAccent`, `report-text.ts`). Die Farbe dazu ist die der Kopfzahl
        — ein Betrag, der die Aussage belegt, trägt ihren Ton; ohne Kopfzahl gibt es keinen, und
        das Stück läuft im Fliesstext mit.

        ⚠ Nur, wo es einen gibt: eine Aussage in Listenform (B3-3) lässt `body` leer, und ein
        leerer Absatz stünde dort als Loch zwischen Aufschlüsselung und Liste.
      */}
      {body.length > 0 && <Text style={styles.statementBody}>{marked(body)}</Text>}
      {/*
        B3-3 (20a) — die nummerierte Liste. Ein einzelner Punkt bekommt KEINE Ziffer: eine „1"
        ohne „2" behauptet eine Aufzählung, von der etwas fehlt.
      */}
      {lonePoint && (
        <View style={styles.pointList}>
          <Text style={styles.pointTitle}>{lonePoint.title}</Text>
          <Text style={styles.pointText}>{marked(lonePoint.segments)}</Text>
        </View>
      )}
      {points.length > 1 && (
        <View style={styles.pointList}>
          {points.map((point, index) => (
            <View key={index} style={index === 0 ? styles.point : [styles.point, styles.pointGap]}>
              <Text style={styles.pointNumber}>{index + 1}</Text>
              <View style={styles.pointBody}>
                <Text style={styles.pointTitle}>{point.title}</Text>
                <Text style={styles.pointText}>{marked(point.segments)}</Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </>
  )
  /*
    Die §3.8-Warnungen als Hinweiskasten. Sie stehen NEBEN der Investition und nicht in ihr:
    „Betonsockel nötig (+€1800)" ist bereits in der Gesamtsumme enthalten — wer den Satz
    überliest, hält die Summe für zu hoch. Fehlt der Kasten, gibt es keine Warnung.
  */
  const noticePart = statement.notice && <Notice notice={statement.notice} />
  const style = aside ? [styles.statement, styles.statementAside] : styles.statement

  if (breakBetweenParts) {
    const hasDetail = Boolean(statement.subBlock) || body.length > 0 || points.length > 0
    return (
      <View style={style}>
        <View wrap={false}>{headPart}</View>
        {figure}
        {hasDetail && <View wrap={false}>{detailPart}</View>}
        {(tail || noticePart) && (
          <View wrap={false}>
            {tail}
            {noticePart}
          </View>
        )}
      </View>
    )
  }
  return (
    <View style={style} wrap={false}>
      {headPart}
      {detailPart}
      {noticePart}
    </View>
  )
}

/**
 * Eine Vergleichstabelle (B23c-3b-2).
 *
 * ── ⚠ RELATIVE BREITEN, KEINE PT-ANGABEN ──────────────────────────────────────────────────────
 * Die Spaltengewichte kommen als `flexGrow` aus der Ableitung; die tatsächliche Breite ergibt sich
 * aus dem Satzspiegel. Eine hier abgeschriebene pt-Aufteilung liefe beim nächsten Randwechsel von
 * `PDF_LAYOUT` weg, und die Tabelle stünde entweder über den Rand hinaus oder als Streifen in der
 * Seitenmitte.
 *
 * ⚠ `flexBasis: 0` neben `flexGrow`: ohne das verteilt Flex den RESTPLATZ nach dem Inhalt, und
 * eine Zeile mit einem langen Gerätenamen bekäme andere Spaltenbreiten als die Zeile darunter —
 * die Zahlen einer Spalte stünden dann nicht mehr untereinander.
 *
 * ⚠ `wrap={false}`: eine Tabelle, deren Kopfzeile auf der einen und deren Zeilen auf der nächsten
 * Seite stehen, ist eine Zahlenkolonne ohne Beschriftung. Sie ist mit höchstens drei Zeilen weit
 * kleiner als der Satzspiegel — die Gefahr eines abgeschnittenen `wrap={false}`-Blocks besteht
 * hier nicht.
 */
function StatementTable({
  table,
  from,
  layout,
  allowPageBreak = false,
  title,
}: {
  table: ReportTable
  /**
   * Stufe D — die Kennung DIESER Tabelle. Sie steht nicht im `ReportTable` (die drei Tabellen
   * tragen ihre Überschrift ebenfalls im JSX, s. `ReportTable`), wird aber gebraucht: eine Zelle
   * kann auf einen anderen Baustein zeigen, und „oben" ist eine Aussage über zwei.
   */
  from: ReportBaukastenId
  layout: ReportLayout
  /**
   * D9 — DIESE EINE TABELLE DARF UMBRECHEN.
   *
   * Die Vergleichstabelle trägt höchstens drei Zeilen (`MAX_TABLE_ROWS`) und ist damit nachweislich kleiner
   * als der Satzspiegel; die Datenquellen-Tabelle trägt bis zu neun Zeilen mit ganzen Sätzen darin,
   * und wie hoch sie wird, entscheidet die Länge einer Fundstelle. Ein `wrap={false}`-Block, der die
   * Seite sprengt, wird von react-pdf ABGESCHNITTEN statt umgebrochen — ausgerechnet in der Tabelle,
   * die sagt, worauf die Zahlen beruhen, wäre das ein stiller Inhaltsverlust. Dieselbe Abwägung wie
   * bei `Notice`: eine unschöne Seite ist besser als ein Block, den niemand mehr ganz sieht.
   *
   * ⚠ Der Preis ist eine Kopfzeile, die nach einem Umbruch nicht wiederkehrt. `fixed` wäre der
   * naheliegende Griff und hier der falsche: es wiederholte die Zeile auf JEDER Folgeseite des
   * Dokuments, nicht nur auf denen der Tabelle.
   */
  allowPageBreak?: boolean
  /**
   * Überschrift über der Tabelle — steht in der ersten Einheit, damit sie nie allein am Seitenende
   * bleibt; die Tabelle bringt dann ihren Aussage-Container (`styles.statement`) selbst mit.
   */
  title?: string
}) {
  /*
    ⚠ `wrap={false}` — seit die Kopfzeile eine gefüllte Fläche trägt (D15 Block 1, Punkt 4),
    darf sie nicht mehr über einen Seitenumbruch laufen. Gemessen in D15 Block 2: die schmalere
    Textspalte (Punkt 9) schob den Umbruch mitten in den Kopf, und auf der Folgeseite stand ein
    3,5 pt hoher navyfarbener Streifen ohne Text — der Rest seines Innenabstands. Vorher fiel
    das nicht auf, weil eine Kopfzeile ohne Fläche beim Brechen nichts hinterlässt.
  */
  const header = (
    <View key="header" style={styles.tableHeader} wrap={false}>
      {table.columns.map((column) => (
        <Text
          key={column.label}
          style={[
            styles.tableHeaderCell,
            { flexGrow: column.width, flexBasis: 0 },
            column.align === 'right' ? { textAlign: 'right' } : {},
          ]}
        >
          {column.label}
        </Text>
      ))}
    </View>
  )

  /*
    ⚠ Der Zebra-Zähler läuft über die DATENzeilen und nicht über den Index der Schleife:
    eine Gruppenzeile (D9, `heading`) trägt keine Fläche und darf deshalb auch keinen Streifen
    verbrauchen — sonst kippte das Muster hinter jeder Gruppe, und die Tabelle sähe aus, als
    fehlte dort eine Zeile.
  */
  let dataRow = -1
  const renderRow = (row: ReportTable['rows'][number]) =>
    /* D9 — eine Gruppenüberschrift ist EINE Zelle über die volle Breite: die leeren Zellen
     daneben mitzurendern ergäbe Spaltenlinien unter einer Überschrift, die sie nicht führt. */
    row.heading ? (
      <View key={row.key} style={styles.tableGroupRow}>
        <Text style={styles.tableGroupLabel}>
          {resolveReportText(row.cells[0] ?? '', layout, from)}
        </Text>
      </View>
    ) : (
      <View
        key={row.key}
        /* Dieselbe Überlegung wie am Kopf: eine gebrochene Zeile hinterlässt ihren Zebra-Ton
         als Streifen auf der Folgeseite. Eine Tabellenzeile gehört ohnehin auf ein Blatt. */
        wrap={false}
        style={[styles.tableRow, (dataRow += 1) % 2 === 1 ? styles.tableRowZebra : {}]}
      >
        {row.cells.map((cell, index) => {
          const column = table.columns[index]
          return (
            <Text
              key={column?.label ?? String(index)}
              style={[
                styles.tableCell,
                row.total ? { fontWeight: 600 } : {},
                { flexGrow: column?.width ?? 1, flexBasis: 0 },
                column?.align === 'right' ? { textAlign: 'right' } : {},
              ]}
            >
              {resolveReportText(cell, layout, from)}
              {index === 0 && row.note ? (
                <Text style={styles.tableCellNote}>{`\n${row.note}`}</Text>
              ) : null}
            </Text>
          )
        })}
      </View>
    )

  /*
    Kopf und Gruppenzeilen haben keine Bedeutung ohne die Zeile darunter: sie bilden mit der
    nächsten Datenzeile eine unbrechbare Einheit, sonst stehen sie allein am Seitenende.
  */
  const units: ReactNode[][] = []
  /* Der Abstand der Tabelle zur Überschrift wandert mit in die Einheit (`marginBottom` statt `marginTop`). */
  let pending: ReactNode[] = title
    ? [
        <Text key="title" style={[styles.statementTitle, { marginBottom: styles.table.marginTop }]}>
          {title}
        </Text>,
        header,
      ]
    : [header]
  for (const row of table.rows) {
    pending.push(renderRow(row))
    if (!row.heading) {
      units.push(pending)
      pending = []
    }
  }
  if (pending.length > 0) units.push(pending)

  /*
    Mit Überschrift stehen die Einheiten direkt im Aussage-Container: liegt eine unbrechbare erste
    Einheit eine Ebene tiefer, lässt react-pdf den ganzen Container auf der Seite und staucht ihn,
    statt ihn umzubrechen (`splitNodes`, „current page is empty").
  */
  return (
    <View style={title ? styles.statement : styles.table} wrap={allowPageBreak}>
      {units.map((unit, index) =>
        unit.length === 1 ? (
          unit[0]
        ) : (
          <View key={`unit-${index}`} wrap={false}>
            {unit}
          </View>
        ),
      )}
    </View>
  )
}

/**
 * Die Zusammenfassung — das erste inhaltliche Kapitel.
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `summary.ts` UND NICHT DIESE DATEI ───────────────
 * Hier wird ausschliesslich gerendert, was die Ableitung geliefert hat. Es gibt bewusst KEINE
 * Verzweigung an einem Contract-Feld in diesem JSX: die Frage „darf diese Zahl im Dokument
 * stehen" ist fachlich (Delta 15 Regel C, Delta 3, Prinzip 2) und hätte an zwei Orten zwei
 * Antworten.
 *
 * ── DIE REIHENFOLGE IST EINE AUSSAGE ──────────────────────────────────────────────────────────
 * Zwei Kopfzahlen → Hinweise zu ihrer Grundlage → der Absatz, der sie erklärt → der Satz zur
 * PV-Anlage → der teal Kasten mit dem, was schon geklärt ist. Wer nur diese eine Seite liest,
 * bekommt die Zahl, ihre Grenzen und den Weg dorthin in genau dieser Folge.
 *
 * ⚠ KEIN CHART. Die Rasterbild-Pipeline (B23b) hängt sich erst ab dem Empfehlungs-Kapitel in den
 * Fluss ein; ein Chart hier hiesse, `rasterizeChart` in den Renderpfad zu ziehen — und der ist
 * synchron und kennt kein DOM.
 */
function ResultsChapter({
  input,
  context,
  layout,
}: {
  input: PdfReportInput
  context: ReportBuildContext
  layout: ReportLayout
}) {
  const summary = buildReportSummary(input, context)
  const storage = buildStorageSummary(input.analysis, input)
  const overview = resolveReportSegments(summary.overview, layout, 'overview')
  const pvPointer = summary.pvPointer
    ? resolveReportSegments(summary.pvPointer, layout, 'pv_pointer')
    : []

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{RESULTS_SECTION.title}</Text>
      <Text style={styles.lead}>{RESULTS_INTRO}</Text>

      {/* ⚠ Leer = der Tarifvergleich war nicht rechenbar; dann gibt es BEIDE Zahlen nicht, und der
          Absatz darunter sagt warum (s. `summaryWaysOf`). */}
      {summary.kpis.length > 0 && (
        <View style={styles.headline}>
          {summary.kpis.map((kpi) => (
            <View key={kpi.id} style={styles.headlineCell}>
              <Text
                style={kpi.tone === 'accent' ? styles.headlineValueAccent : styles.headlineValue}
              >
                {kpi.value}
              </Text>
              {kpi.caption.map((line) => (
                <Text key={line} style={styles.headlineCaption}>
                  {line}
                </Text>
              ))}
              {kpi.breakdown && (
                <View style={styles.headlineBreakdown}>
                  {kpi.breakdown.map((row) => (
                    <View key={row.label} style={styles.headlineBreakdownRow}>
                      <Text style={styles.headlineBreakdownText}>{row.label}</Text>
                      <Text style={[styles.headlineBreakdownText, { fontWeight: 700 }]}>
                        {row.value}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
              {kpi.note && <Text style={styles.headlineNote}>{kpi.note}</Text>}
            </View>
          ))}
          {/* Die leere zweite Zelle — s. `styles.headline`. */}
          {summary.kpis.length === 1 && <View style={styles.headlineCell} />}
        </View>
      )}

      {/*
        ⚠ ZWISCHEN Kopfzahlen und Fliesstext, nicht im Schlusskapitel: sie schränken GENAU die
        Grundlage ein, auf der die zwei Zahlen darüber beruhen. Dieselbe Stellung wie am
        Bildschirm, wo sie unmittelbar unter der Kern-Kennzahl stehen und ausdrücklich NICHT in der
        Datenqualitäts-Box weiter unten — die wurde beim Live-Test überscrollt.

        ⚠ Ihre REIHENFOLGE ist die des Bildschirms (`buildNotices`) — sie entsteht in der Ableitung
        und nicht hier. Hier durchsortiert stünde dieselbe Entscheidung an zwei Orten.
      */}
      {summary.notices.map((notice) => (
        <Notice key={notice.id} notice={notice} />
      ))}

      {/*
        ⚠ DER ABSATZ IST KEIN `Statement`: er trägt keinen Titel, keine Kopfzahl und keine
        Aufschlüsselung, und ein `Statement` mit leerem Titel setzte eine leere Zeile über ihn.
        Aufgelöst wird er trotzdem über dieselbe Stufe-D-Auflösung wie jeder Baustein — er zeigt je
        nach Fall auf den Blocker-Befund bzw. auf das Empfehlungs-Kapitel, und beide können fehlen.
      */}
      <Text style={styles.summaryProse}>{overview.map((segment) => segment.text)}</Text>

      {/* Nur mit angegebener PV-Anlage — s. `buildPvPointer`. */}
      {pvPointer.length > 0 && (
        <Text style={styles.summaryProse}>{pvPointer.map((segment) => segment.text)}</Text>
      )}

      {/* Eigener Absatz: ein Rückblick, keine der Empfehlungen im Fliesstext darüber. */}
      {summary.switchReview && <Text style={styles.summaryProse}>{summary.switchReview}</Text>}

      {/* Nur mit Weg 5 — s. `buildStorageSummary`. */}
      {storage && <Statement statement={storage} layout={layout} />}

      {/*
        Report-Baukasten C (B3-2b) — `addon` ist abwählbar, und die Auswahl greift HIER und nicht in
        der Ableitung: `buildReportLayout` bildet seine Beschreibung aus derselben Bedingung, und
        die zwei Wege müssen dieselbe Antwort geben (s. `reportBlockSelected`). Fällt der Zeiger,
        fällt mit ihm der Satz im Empfehlungs-Kapitel, der auf ihn zeigt — er trägt dafür seine
        leere Ersatzfassung (`recommendation.ts`, Kante E).
      */}
      {summary.statements
        .filter((s) => s.id !== ADDON_ID || reportSectionEnabled(input.optionalSections, ADDON_ID))
        .map((statement) => (
          <Statement key={statement.id} statement={statement} layout={layout} />
        ))}

      <Text style={styles.footnote}>{RESULTS_FOOTNOTE}</Text>
    </View>
  )
}

/**
 * „Voraussetzungen" — zwischen Zusammenfassung und Empfehlung.
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `prerequisites.ts` UND NICHT DIESE DATEI ─────────
 * Dieselbe Regel wie bei `ResultsChapter`: hier wird ausschliesslich gerendert, was die Ableitung
 * geliefert hat.
 *
 * ⚠ Unbedingtes Kapitel: die Übersichts-Aussage, der Rahmen-Hinweis und der Verbrauchs-Block
 * stehen immer; nur einzelne ZEILEN der Übersicht (Batterie/PV) und der Preisgrundlage-Hinweis
 * entfallen fallweise — s. `prerequisites.ts`.
 */
function PrerequisitesChapter({ input, layout }: { input: PdfReportInput; layout: ReportLayout }) {
  const chapter = buildPrerequisitesChapter(input)

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{PREREQUISITES_SECTION.title}</Text>
      <Text style={styles.lead}>{PREREQUISITES_INTRO}</Text>

      <Statement statement={chapter.overview} layout={layout} />
      {chapter.ratesAsOf && <Notice notice={chapter.ratesAsOf} />}
      <Notice notice={chapter.framing} />
      <Statement statement={chapter.consumption} layout={layout} />
      {chapter.priceBasis && <Notice notice={chapter.priceBasis} />}
    </View>
  )
}

/**
 * Ein Diagramm im Fluss — Bild, Bildunterschrift und die Sätze, die dazugehören.
 *
 * ── ⚠ KEIN KASTEN, KEIN RAHMEN — und das ist eine Entscheidung, keine Auslassung ───────────────
 * Am Bildschirm steht ein Chart in einer umrahmten Karte, weil er dort neben anderen Karten liegt
 * und sich von ihnen abgrenzen muss. Auf einem Blatt gibt es diese Nachbarn nicht: ein Rahmen um
 * ein Diagramm, das ohnehin allein zwischen zwei Absätzen steht, ist ein Strich ohne Aufgabe. Das
 * Bild läuft deshalb frei im Satzspiegel, mit der Bildunterschrift direkt darunter.
 *
 * ── ⚠ DIE HÖHE KOMMT AUS `fitRasterToWidth` UND NIRGENDS SONST ────────────────────────────────
 * Falle 3 des Spikes (§2.4): eine von Hand gesetzte Höhe streckt oder staucht das Bild, ohne dass
 * irgendetwas kaputt aussieht — gemessen 13,6 % vertikale Streckung, am Bildschirm unsichtbar und
 * erst im 300-dpi-Vergleich aufgefallen.
 *
 * ⚠ `wrap={false}` um Bild UND Unterschrift: eine Bildunterschrift auf der Folgeseite gehört zu
 * einem Bild, das der Leser nicht mehr sieht. Die Blöcke sind mit rund 160–180 pt Bildhöhe
 * deutlich kleiner als der Satzspiegel — ein `wrap={false}`-Block, der die Seite sprengt, würde
 * abgeschnitten statt umzubrechen.
 *
 * ⚠ B23c-3a: EIN Baustein für alle drei Bilder. Vorher war er auf den Lastgang zugeschnitten; mit
 * dem zweiten und dritten Bild wären daraus drei strukturgleiche Bausteine geworden, von denen der
 * nächste Umbau zwei anfasst und einen vergisst. `statement` und `note` bilden dabei genau die
 * beiden Textsorten ab, die es unter einem Bild gibt: eine Aussage in Fliesstextfarbe und ein
 * Hinweis in der Farbe der Bildunterschrift.
 */
function ChartFigure({
  raster,
  caption,
  legend,
  statement,
  note,
  missing,
}: {
  raster: ChartRaster | null
  caption: string
  /**
   * B23c-3b-1 — die Legende, NATIV und unmittelbar unter dem Bild.
   *
   * ⚠ Sie steht hier und nicht im Bild, weil sie im gerasterten Ausschnitt gar nicht vorkommt: die
   * Heatmap wird auf ihr blosses Raster zugeschnitten (`selectHeatmapGrid`), ihre Legende liegt
   * darunter in der Karte. Ohne sie stünde ein Farbraster ohne Schlüssel im Dokument. Sie erscheint
   * ausschliesslich MIT Bild — unter einer Fehlmeldung wäre sie ein Schlüssel zu nichts.
   */
  legend?: ReactNode
  /** Die fachliche Aussage zum Bild — steht in Fliesstextfarbe. */
  statement?: string | null
  /** Der leisere Zusatz — steht in der Farbe der Bildunterschrift. */
  note?: string | null
  /** Was an der Stelle des Bildes steht, wenn keines entstanden ist. */
  missing: string
}) {
  if (!raster) {
    /*
     * Ein fehlgeschlagenes oder für diesen Fall gar nicht vorgesehenes Bild kostet nicht das
     * Dokument (s. `charts.tsx`) — aber es wird BENANNT. Still weggelassen suchte der Leser nach
     * einem Absatz, der nie kam; und die Zahlen um diese Stelle herum sind davon nachweislich
     * unberührt, weil sie aus dem Ergebnis stammen und nicht aus dem Bild.
     */
    /*
     * ⚠ `wrap={false}`: gemessen bricht dieser Absatz sonst mitten im Satz auf die Folgeseite um
     * und lässt dort seine zweite Hälfte ohne die Aussage stehen, zu der sie gehört. Er ist mit
     * rund fünf Zeilen weit kleiner als der Satzspiegel — die Gefahr eines abgeschnittenen
     * `wrap={false}`-Blocks besteht hier nicht.
     */
    return (
      <Text style={styles.figureMissing} wrap={false}>
        {missing}
      </Text>
    )
  }

  const box = fitRasterToWidth(raster, PDF_CONTENT_WIDTH_PT)
  return (
    <View style={styles.figure} wrap={false}>
      <Image src={raster.dataUrl} style={{ width: box.width, height: box.height }} />
      {legend}
      <Text style={styles.figureCaption}>{caption}</Text>
      {/*
        Beide sind optional; welche steht, entscheidet die jeweilige Ableitung und nicht dieses
        JSX — die Frage „darf diese Aussage im Dokument stehen" ist fachlich und hätte an zwei
        Orten zwei Antworten. Das Lastgang-Kapitel übergibt keine von beiden: unter einer reinen
        Messung steht die Bildunterschrift und sonst nichts.
      */}
      {statement && <Text style={styles.figureStatement}>{statement}</Text>}
      {note && <Text style={styles.figureCaption}>{note}</Text>}
    </View>
  )
}

/** Was an der Stelle eines fehlgeschlagenen Bildes steht. */
function figureMissingText(what: string): string {
  return (
    `${what} konnte auf diesem Gerät nicht erzeugt werden. Die Zahlen in diesem Dokument sind ` +
    'davon nicht betroffen — sie stammen aus der Berechnung, nicht aus der Abbildung.'
  )
}

/**
 * Das Lastgang-Kapitel — Überschrift, ein fallunabhängiger Satz, das Bild, der Zeitraum.
 *
 * ── ⚠ ES LEITET NICHTS AB, UND DAS IST DER PUNKT ──────────────────────────────────────────────
 * Es gibt keine `buildLoadChapter`-Ableitung neben den sieben anderen: auf dieser Seite hängt
 * nichts an der Datenlage. Der Vorspann ist eine Konstante (`LOAD_INTRO`), die Bildunterschrift
 * formatiert den bereits abgeleiteten Zeitraum (`loadChartCaption`) — es gibt keine Entscheidung
 * „welche Aussage bleibt bei welchem fehlenden Wert aus", die eine eigene Datei lesbar machen
 * müsste.
 *
 * ⚠ KEIN `statement`, KEIN `note` an `ChartFigure`: unter diesem Bild steht die Bildunterschrift
 * und sonst nichts. Eine Kapp-Schwelle, eine markierte Spitze oder ein gedeuteter Verlauf wären
 * eine Bewertung über einer Messung — und für den gedeuteten Verlauf gibt es überdies keine
 * Rechnung (s. `loadChartCaption`).
 */
function LoadChapter({
  input,
  charts,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  layout: ReportLayout
}) {
  /* ⚠ Seit dem Kennzahlenblock hängt auf dieser Seite doch etwas an der Datenlage — und es steht
     deshalb in einer Ableitung und nicht in diesem JSX (`load.ts`). Der Block entfällt ganz, wenn
     es keine gemessenen Tage gibt. */
  const metrics = buildLoadMetrics(
    input.loadProfile,
    input.analysis,
    input.gridProfileContainsPv === true,
    input.measuredLoadProfile,
  )

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{LOAD_SECTION.title}</Text>
      <Text style={styles.lead}>
        {peaksAreMeasured(input.analysis)
          ? LOAD_INTRO_MEASURED_PEAKS
          : input.analysis.costsIncludePlannedPv
            ? LOAD_INTRO_PLANNED_PV
            : LOAD_INTRO}
      </Text>

      <ChartFigure
        raster={charts.load}
        caption={loadChartCaption(input.period)}
        missing={figureMissingText('Das Lastgang-Diagramm')}
      />

      {metrics && <Statement statement={metrics} layout={layout} />}
    </View>
  )
}

/** Das Kappungs-Diagramm samt Unterschrift; wo es steht, entscheidet `peakShavingChartPlacement`. */
function PeakShavingFigure({ input, charts }: { input: PdfReportInput; charts: ReportChartRasters }) {
  const data = peakShavingChartData(input.analysis, peakLoadProfileOf(input))
  return (
    data && (
      <ChartFigure
        raster={charts.peakShaving}
        caption={peakShavingChartCaption(data, peaksAreMeasured(input.analysis))}
        missing={figureMissingText('Das Kappungs-Diagramm')}
      />
    )
  )
}

/**
 * D7 — das Kapitel „… Wege zu weniger Stromkosten": drei bis vier Balken, drei bis fünf Absätze.
 *
 * ── ⚠ DIE ÜBERSCHRIFT ZÄHLT, UND ZWAR AUS DEMSELBEN WERT WIE DIE AGENDA ───────────────────────
 * `context.waysCount` entsteht EINMAL je Dokument; Agenda (`buildReportAgenda`) und diese
 * Überschrift bilden ihren Titel beide daraus (`waysSectionTitle`). Zwei getrennte Zählungen
 * ergäben eine Agenda, die ein anderes Kapitel ankündigt, als danach dasteht — und das sähe man
 * dem Blatt nicht an.
 *
 * ── ⚠ ES GIBT DIESES KAPITEL NICHT IN JEDEM DOKUMENT ──────────────────────────────────────────
 * Nur mit berechenbarem Monatsvergleich (`hasWaysChapter`). Dieselbe Mechanik wie beim
 * „Ladeverhalten"- und „Monatsvergleich"-Kapitel: der Aufrufer entscheidet EINMAL
 * (`context.hasWays`) und lässt die `<Page>` sonst ganz weg, samt Agenda-Eintrag.
 *
 * ⚠ Welche Absätze entstehen, entscheidet `ways.ts`. Keine Verzweigung an einem Contract-Feld in
 * diesem JSX — dieselbe Regel wie bei der Zusammenfassung: fehlt ein Weg, fehlt er schlicht.
 */
function WaysChapter({
  input,
  charts,
  context,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  context: ReportBuildContext
  layout: ReportLayout
}) {
  const chapter = buildWaysChapter(
    input.analysis,
    input,
    summaryAnnualTotalOf(input.analysis, context.executiveSummary) !== null,
    context.costs,
  )

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{waysSectionTitle(context.waysCount)}</Text>
      <Text style={styles.lead}>{chapter?.intro ?? WAYS_INTRO}</Text>

      <ChartFigure
        raster={charts.ways}
        caption={chapter?.figure.caption ?? ''}
        note={chapter?.figure.note}
        missing={figureMissingText('Das Balkendiagramm')}
      />
      {chapter?.statements.map((statement) => (
        <Fragment key={statement.id}>
          <Statement statement={statement} layout={layout} />
          {statement.id === 'ways_peak_shaving' && (
            <PeakShavingFigure input={input} charts={charts} />
          )}
        </Fragment>
      ))}
    </View>
  )
}

/**
 * D6 Teil 3 — das Kapitel „Hochrechnung auf ein ganzes Jahr".
 *
 * ── ⚠ KEIN ZEITVERLAUF, NUR DIE ZUSAMMENSETZUNG ───────────────────────────────────────────────
 * Die gefüllten Tage sind der zyklisch wiederholte Wochenblock. Als Heatmap oder Jahreskurve
 * gezeichnet sähen sie aus wie ein gemessener Jahresgang — ein Muster, das der Lastgang gar nicht
 * hergibt, und ein Leser könnte an der Zeichnung nicht erkennen, dass er siebenmal dieselbe Woche
 * sieht. Das einzige Bild ist deshalb das Ringdiagramm der Ersparnis-Anteile (`savings-donut.ts`).
 *
 * ⚠ OB ES DIE SEITE GIBT, entscheidet `hasAnnualScenarioChapter` (`context.hasAnnualScenario`) —
 * dieselbe Mechanik wie beim Wege-Kapitel davor: der Aufrufer liest die Antwort einmal und gibt
 * sie an Agenda UND Seitenbaum.
 */
function AnnualScenarioChapter({
  input,
  charts,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  layout: ReportLayout
}) {
  const chapter = buildAnnualScenarioChapter(input)

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{ANNUAL_SCENARIO_SECTION.title}</Text>
      <Text style={styles.lead}>{ANNUAL_SCENARIO_INTRO}</Text>

      {chapter?.statements.map((statement) => (
        <Fragment key={statement.id}>
          <Statement statement={statement} layout={layout} />
          {statement.id === ANNUAL_SAVINGS_STATEMENT_ID && (
            <>
              {chapter.donut && (
                <SavingsDonutFigure donut={chapter.donut} raster={charts.savingsDonut} />
              )}
              <Notice notice={chapter.assumption} keepTogether />
            </>
          )}
        </Fragment>
      ))}
    </View>
  )
}

/**
 * Titel, Bild, Legende und Bildunterschrift als EIN Block (`wrap={false}`). Legende und
 * Bildunterschrift tragen die Zahlen als Text und stehen deshalb auch ohne Bild.
 */
function SavingsDonutFigure({ donut, raster }: { donut: SavingsDonut; raster: ChartRaster | null }) {
  const box = raster ? fitRasterToWidth(raster, PDF_CONTENT_WIDTH_PT) : null
  return (
    <View style={styles.figure} wrap={false}>
      <Text style={styles.statementTitle}>{donut.title}</Text>
      {raster && box ? (
        <Image src={raster.dataUrl} style={{ width: box.width, height: box.height }} />
      ) : (
        <Text style={styles.figureMissing}>{figureMissingText('Das Ersparnis-Diagramm')}</Text>
      )}
      <View style={styles.legend}>
        {donut.segments.map((segment) => (
          <View key={segment.key} style={styles.legendItem}>
            {raster && (
              <View
                style={[styles.legendSwatch, { backgroundColor: SAVINGS_DONUT_COLORS[segment.key] }]}
              />
            )}
            <Text style={styles.legendLabel}>{savingsDonutLegendText(segment)}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.figureCaption}>{donut.caption}</Text>
      {donut.negatives.map((n) => (
        <Text key={n.key} style={styles.figureCaption}>
          {savingsDonutNegativeText(n.label, n.eur)}
        </Text>
      ))}
    </View>
  )
}

/**
 * Das Kapitel „Ihre PV-Anlage" — was die BESTEHENDE Anlage über den Zeitraum wert war.
 *
 * ── ⚠ HIER GIBT ES EIN BILD, UND ZWAR EIN ANDERES ALS IM KAPITEL DAVOR ────────────────────────
 * Die Monatsbalken zeigen GESCHÄTZTE Mengen über echte Kalendermonate — jeder Balken gehört zu
 * einem Monat, den der Lastgang tatsächlich abdeckt. Das unterscheidet sie von der
 * Jahres-Hochrechnung, deren gefüllte Tage siebenmal dieselbe Woche sind und als Kurve deshalb
 * bewusst nicht gezeichnet werden.
 *
 * ⚠ OB ES DIE SEITE GIBT, entscheidet `hasPvValueChapter` (`context.hasPvValue`) — dieselbe
 * Mechanik wie bei den beiden Kapiteln davor: der Aufrufer liest die Antwort einmal und gibt sie
 * an Agenda UND Seitenbaum.
 */
function PvValueChapter({
  input,
  charts,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  layout: ReportLayout
}) {
  const chapter = buildPvValueChapter(input.analysis)

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{PV_VALUE_SECTION.title}</Text>
      <Text style={styles.lead}>{PV_VALUE_INTRO}</Text>

      {/* ⚠ Hinter `SHOW_PV_VALUE_AMOUNTS` — s. `report-flags.ts`. Der Monatsbalken behauptet Beträge. */}
      {SHOW_PV_VALUE_AMOUNTS && (
        <ChartFigure
          raster={charts.pvSelfConsumption}
          caption={chapter?.figure.caption ?? ''}
          note={chapter?.figure.note}
          missing={figureMissingText('Das Monatsdiagramm')}
        />
      )}
      {chapter?.statements.map((statement) => (
        <Statement key={statement.id} statement={statement} layout={layout} />
      ))}
    </View>
  )
}

/** Das Kapitel „Ihre geplante PV-Anlage" (`planned-pv.ts`): Kennzahlen, Monatsdiagramm, Einordnung. */
function PlannedPvChapter({
  input,
  charts,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  layout: ReportLayout
}) {
  const chapter = buildPlannedPvChapter(input)
  if (!chapter) return null

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{PLANNED_PV_SECTION.title}</Text>
      <Text style={styles.lead}>{PLANNED_PV_INTRO}</Text>
      <Statement statement={chapter.figures} layout={layout} />
      {/* Mit Steuerblock stehen Diagramm und „Einordnung" zusammen — sonst bliebe der Kasten allein auf der Folgeseite. */}
      <View wrap={!chapter.figures.subBlock}>
        <ChartFigure
          raster={charts.plannedPv}
          caption={chapter.figure.caption}
          note={chapter.figure.note}
          missing={figureMissingText('Das Monatsdiagramm')}
        />
        <Statement statement={chapter.basis} layout={layout} />
      </View>
    </View>
  )
}

/** Der Baustein „Monatsspitzen" (`monthly-peaks.ts`): Tabelle, ein Satz, Rechenweg. */
function MonthlyPeaksChapter({ input, layout }: { input: PdfReportInput; layout: ReportLayout }) {
  const chapter = buildMonthlyPeaksChapter(input)
  if (!chapter) return null

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{MONTHLY_PEAKS_SECTION.title}</Text>
      <Text style={styles.lead}>{MONTHLY_PEAKS_INTRO}</Text>
      <StatementTable
        table={chapter.table}
        from={MONTHLY_PEAKS_TABLE_ID}
        layout={layout}
        allowPageBreak
      />
      <Text style={[styles.statementBody, { marginTop: 10 }]}>{chapter.body}</Text>
      <Text style={styles.footnote}>{chapter.notes.join(' ')}</Text>
    </View>
  )
}

/** Baustein „Ausblick" (`outlook.ts`): Satz, drei Felder, Szenario-Tabelle, Begründungen, Hinweise. */
function OutlookChapter({ input, layout }: { input: PdfReportInput; layout: ReportLayout }) {
  const chapter = buildOutlookChapter(input)
  if (!chapter) return null

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{OUTLOOK_SECTION.title}</Text>
      <Text style={styles.lead}>{OUTLOOK_INTRO}</Text>
      <Text style={[styles.statementBody, { marginBottom: 10 }]}>{chapter.summary}</Text>
      <OutlookChart panels={chapter.panels} />
      <Text style={styles.figureCaption}>{chapter.chartCaption}</Text>
      <View style={{ marginTop: 10 }}>
        <StatementTable table={chapter.table} from={OUTLOOK_TABLE_ID} layout={layout} />
      </View>
      <Text style={[styles.footnote, { marginTop: 8 }]}>{chapter.notes}</Text>
      {/* Die Begründungen passen nicht mehr auf die erste Seite und beginnen geschlossen auf der zweiten. */}
      <View break>
        <Text style={[styles.statementTitle, { marginBottom: 2 }]}>Warum diese Werte</Text>
        <StatementTable table={chapter.reasons} from={OUTLOOK_TABLE_ID} layout={layout} allowPageBreak />
        {chapter.reasonsNote && <Text style={styles.footnote}>{chapter.reasonsNote}</Text>}
      </View>
    </View>
  )
}

/**
 * B23c-2 — Empfehlung und Ladesteuerung.
 *
 * ⚠ DAS LASTGANG-BILD IST HIER RAUS und steht als eigenes Kapitel davor (`LoadChapter`). Der Rest
 * der Seite — Kaufaussage und Ladesteuerung — ist unverändert.
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `recommendation.ts` ─────────────────────────────
 * Hier wird gerendert, was die Ableitung liefert. Keine Verzweigung an einem Contract-Feld in
 * diesem JSX — dieselbe Regel wie bei der Zusammenfassung: fehlt eine Aussage, fehlt sie schlicht.
 *
 * ⚠ OB ES DIE SEITE GIBT, entscheidet `hasRecommendationChapter` (`context.hasRecommendation`) —
 * dieselbe Mechanik wie beim Ladeverhalten: der Aufrufer liest die Antwort einmal und gibt sie an
 * Agenda UND Seitenbaum.
 */
function RecommendationChapter({
  input,
  charts,
  context,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  context: ReportBuildContext
  layout: ReportLayout
}) {
  const chapter = buildRecommendationChapter(
    input.analysis,
    input.loadProfile,
    context,
    input.batteryCatalogMeta,
    input,
  )
  const showsPeakFigure =
    peakShavingChartPlacement(input.analysis, buildWaysChapter(input.analysis, input)) ===
    'recommendation'
  // Mit Steuerblock rückt ein Festpreis-Satz in den Fliesstext der Empfehlung, sonst stünde er allein auf einer Seite.
  const inlineLoadControl =
    chapter.recommendation?.subBlock && chapter.loadControl && isTitleAndSentence(chapter.loadControl)
      ? chapter.loadControl
      : null

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{RECOMMENDATION_SECTION.title}</Text>
      <Text style={styles.lead}>{RECOMMENDATION_INTRO}</Text>

      {chapter.recommendation && (
        <Statement
          statement={chapter.recommendation}
          layout={layout}
          breakBetweenParts
          figure={showsPeakFigure ? <PeakShavingFigure input={input} charts={charts} /> : undefined}
          tail={
            inlineLoadControl ? (
              <InlineStatement statement={inlineLoadControl} layout={layout} />
            ) : undefined
          }
        />
      )}
      {chapter.loadControl && !inlineLoadControl && (
        <Statement statement={chapter.loadControl} layout={layout} />
      )}
    </View>
  )
}

/** Eine Aussage aus Titel und Satz, als Absatz im Fliesstext statt als eigener Block. */
function InlineStatement({ statement, layout }: { statement: ReportStatement; layout: ReportLayout }) {
  const body = resolveReportSegments(statement.body, layout, statement.id)
  return (
    <View style={styles.pointGap}>
      <Text style={styles.pointTitle}>{statement.title}</Text>
      <Text style={styles.pointText}>{body.map((segment) => segment.text).join('')}</Text>
    </View>
  )
}

/** Titel plus Satz, nichts sonst — der Festpreis-Fall der Ladesteuerung. */
function isTitleAndSentence(statement: ReportStatement): boolean {
  return (
    statement.amount === null &&
    statement.rows.length === 0 &&
    !statement.subBlock &&
    !statement.notice &&
    !statement.points?.length &&
    typeof statement.body === 'string' &&
    statement.body !== ''
  )
}

/**
 * B23c-3a — Kostenverlauf und Tages-Energiefluss.
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `detail.ts` ─────────────────────────────────────
 * Hier wird gerendert, was die Ableitung liefert — keine Verzweigung an einem Contract-Feld in
 * diesem JSX. Insbesondere WELCHER Kostenvergleich steht (Monatsvergleich oder kumulierte Kosten)
 * ist dort entschieden, und `charts.tsx` hat das Bild aus DERSELBEN Entscheidung gerastert. Zwei
 * getrennte Verzweigungen ergäben eine Bildunterschrift, die ein anderes Bild beschreibt als das
 * darüber, und man sähe es der Seite nicht an.
 *
 * ── ⚠ EIN FEHLENDER TAGES-ENERGIEFLUSS IST HIER EIN REGELFALL, KEIN FEHLER ────────────────────
 * Er entsteht nur, wenn die Simulation überhaupt einen Tag hergibt (keine abgefangene Spitze UND
 * keine PV-Einspeisung ⇒ keiner) — bei einer statisch gesteuerten Anlage etwa der Normalfall.
 * Dafür steht an seiner Stelle KEIN Kasten: die Erklärung „warum kein Bild" liest sich an dieser
 * Stelle wie eine Fehlermeldung zu etwas, das der Kunde nie erwartet hat. Nur ein tatsächlicher
 * Rasterungs-Fehlschlag (ein Tag liegt vor, das Bild aber nicht) bekommt weiterhin die
 * Fehlschlag-Meldung.
 */
function DetailChapter({
  input,
  charts,
  context,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  context: ReportBuildContext
  layout: ReportLayout
}) {
  /* ⚠ `flowDay` kommt weiterhin aus der RASTERUNG und nicht aus dem Kontext — s. `context.ts`. */
  const chapter = buildDetailChapter(input.analysis, { flowDay: charts.flowDay }, context)

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{DETAIL_SECTION.title}</Text>
      <Text style={styles.lead}>{DETAIL_INTRO}</Text>

      <ChartFigure
        raster={charts.cost}
        caption={chapter.cost?.figure.caption ?? ''}
        note={chapter.cost?.figure.note}
        /* `costMissing` steht, wenn es gar nichts zu vergleichen gab; sonst ist ein fehlendes
           Bild ein Fehlschlag der Rasterung, und der bekommt den Fehlschlag-Satz. */
        missing={chapter.costMissing ?? figureMissingText('Der Kostenvergleich')}
      />
      {chapter.cost?.statement && <Statement statement={chapter.cost.statement} layout={layout} />}

      {chapter.flow && (
        <ChartFigure
          raster={charts.flow}
          caption={chapter.flow.caption}
          note={chapter.flow.note}
          missing={figureMissingText('Der Tages-Energiefluss')}
        />
      )}
    </View>
  )
}

/**
 * D7 — der Monatsvergleich als eigenes Kapitel.
 *
 * ── ⚠ ES GIBT DIESES KAPITEL NICHT IN JEDEM DOKUMENT ──────────────────────────────────────────
 * Nur ohne Bestandsanlage (`hasMonthlyChapter`); mit einer steht derselbe Vergleich im
 * Detail-Kapitel an der Stelle des Kostenverlaufs. Der Aufrufer entscheidet das EINMAL und lässt
 * die `<Page>` sonst ganz weg — samt Agenda-Eintrag, wie beim „Ladeverhalten".
 *
 * ⚠ Bildunterschrift und Zeilen kommen aus DERSELBEN Ableitung wie im Bestandsfall
 * (`buildMonthly`), nur mit dem anderen Wortlaut für die dritte Reihe. Zwei Fassungen liefen beim
 * nächsten Umformulieren auseinander.
 */
function MonthlyChapter({
  input,
  charts,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  layout: ReportLayout
}) {
  const chapter = buildMonthlyChapter(input.analysis)

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{MONTHLY_SECTION.title}</Text>
      <Text style={styles.lead}>{chapter?.intro ?? MONTHLY_INTRO}</Text>

      <ChartFigure
        raster={charts.monthly}
        caption={chapter?.figure.caption ?? ''}
        note={chapter?.figure.note}
        missing={figureMissingText('Der Monatsvergleich')}
      />
      {chapter && <Statement statement={chapter.statement} layout={layout} />}
    </View>
  )
}

/**
 * Die Legende der Stunden-Heatmap — drei Farbmuster, nativ.
 *
 * ── ⚠ SIE IST NICHT TEIL DES BILDES, UND DAS IST DER PUNKT DIESES SCHRITTS ────────────────────
 * Gerastert wird ausschliesslich das Raster (D11: Text gehört nativ neben das Bild). Die Legende
 * der Komponente liegt darunter in der Karte und käme deshalb im PDF gar nicht vor — ein
 * Farbraster ohne Schlüssel. Sie wird hier aus DENSELBEN Tokens gebaut, mit denen die Komponente
 * zeichnet (`PDF_COLORS.accent`/`ink`/`border` sind die wörtliche Abschrift von
 * `--color-accent`/`--color-ink`/`--color-border`, s. `theme.ts`).
 *
 * ⚠ Das dritte Muster ist LEER mit gestricheltem Rand — genau wie eine Zelle ohne Messwert. Der
 * Unterschied zu einer gemessenen Null (hellste Stufe der Skala) ist bei einem Teiljahres-Lastgang
 * die halbe Grafik; eine Legende, die ihn nicht führt, liesse den Leser beides für dasselbe halten.
 */
/**
 * Die Farbleiste der Heatmap (D15 Block 2, Punkt 12).
 *
 * ── ⚠ WARUM SIE HIER STEHT UND NICHT IM BILD (Punkt 17 ausdrücklich NICHT umgesetzt) ───────────
 * Die Bestandsaufnahme notiert unter Punkt 17 „Legende ins Bild statt als react-pdf-Block
 * darunter", weil das Zielbild sie im Bild führt. Das wäre hier ein RÜCKSCHRITT: der Rasteranker
 * `stunden-heatmap-raster` schneidet Titel, Beschreibung und Legende bewusst AUS dem Bild heraus
 * (B23c-3b-1, D11), damit dieser Text im PDF durchsuchbar und kopierbar bleibt statt als
 * Bildpunkte dazuliegen. Das Zielbild ist ein von Hand gesetztes PDF und kannte diese Trennung
 * nicht. Was Punkt 12 wirklich verlangt — eine BESCHRIFTETE Skala statt zweier Farbtupfer —
 * lässt sich nativ genauso haben, und genau das steht hier.
 */
function HeatmapScale() {
  /* Sieben Stufen: die beiden Enden, die Null in der Mitte, dazwischen je zwei Zwischenstufen. */
  const steps = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1]
  return (
    <View style={styles.scale}>
      <Text style={styles.scaleEnd}>mehr entladen</Text>
      <View style={styles.scaleBar}>
        {steps.map((step) => (
          <View
            key={step}
            style={[styles.scaleStep, { backgroundColor: chartCellColor(step, 1) }]}
          />
        ))}
      </View>
      <Text style={styles.scaleEnd}>mehr geladen</Text>
    </View>
  )
}

function HeatmapLegend() {
  return (
    <View style={styles.legend}>
      <HeatmapScale />
      <View style={styles.legendItem}>
        <View
          style={[
            styles.legendSwatch,
            {
              borderWidth: 0.75,
              borderColor: PDF_COLORS.border,
              borderStyle: 'dashed',
            },
          ]}
        />
        <Text style={styles.legendLabel}>keine Messwerte</Text>
      </View>
    </View>
  )
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * Report-Baukasten C — die abwählbaren Bausteine
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Ein Baustein aus dem KATALOG, sofern die Admin-Auswahl ihn zeigt.
 *
 * ── ⚠ DIE EINZIGEN STELLEN, AN DENEN DAS DOKUMENT ÜBER DIE REGISTRY GEHT ──────────────────────
 * Die übrigen Bausteine kommen weiterhin aus ihrer Kapitel-Fassade. Das ist kein halber Umbau,
 * sondern der Zuschnitt dieses Schritts: `document.tsx` ganz auf den Katalog umzustellen ist ein
 * eigener Weg mit eigenem Nachweis (`registry.ts`: „Die Umstellung des Renderers ist ein eigener
 * Schritt"), und er hat mit der Auswahl nichts zu tun.
 *
 * ── ⚠ WARUM DER `form`-VERGLEICH DASTEHT ──────────────────────────────────────────────────────
 * Er verengt den Rückgabetyp von `build()` — ohne ihn liefert der Eintrag die Union aller vier
 * Formen, und `<Statement>` bekäme womöglich eine Tabelle. Träte der Fall je ein (eine Kennung
 * wechselt die Form), fällt der Baustein hier still weg statt das Dokument zu kosten; gemessen
 * wird die Zuordnung in `registry.test.ts`.
 */
function selectedStatement(
  registry: ReportBaukastenRegistry,
  input: PdfReportInput,
  id: ReportOptionalSection,
): ReportStatement | null {
  if (!reportSectionEnabled(input.optionalSections, id)) return null
  const entry = registry.get(id)
  return entry.form === 'statement' ? entry.build() : null
}

/*
 * ⚠ HIER STAND `selectedNotice` FÜR DIE ZWEI HINWEISE DES SCHLUSSKAPITELS. Seit die Agenda ihre
 * Unterpunkte aus dem gebauten Kapitel zieht (22.09.2026), liest `BasisChapter` beide direkt von
 * dort — und dort haben sie die Auswahl bereits hinter sich (`context.ts` →
 * `dataQualityNoticeOf`/`pvOutageNoticeOf`). Ein zweiter Weg über die Registry daneben wäre eine
 * zweite Antwort auf dieselbe Frage, und nur einer der beiden speiste das Inhaltsverzeichnis.
 */

/**
 * Wie `selectedStatement`, für die Kandidatentabelle (B3-1).
 *
 * ⚠ ÜBER DIE REGISTRY UND NICHT ÜBER `chapter.table`: `layout.ts` bildet die Beschreibung aus
 * derselben Registry, und die zwei Wege müssen dieselbe Antwort geben — sonst löst ein Satz
 * seinen Verweis gegen eine Tabelle auf, die das Blatt nicht zeigt. Dass beide Wege denselben
 * Wert liefern, misst `registry.test.ts`.
 */
function selectedTable(
  registry: ReportBaukastenRegistry,
  input: PdfReportInput,
  id: ReportOptionalSection,
): ReportTable | null {
  if (!reportSectionEnabled(input.optionalSections, id)) return null
  const entry = registry.get(id)
  return entry.form === 'table' ? entry.build() : null
}

/**
 * B23c-3b-1 — das Ladeverhalten: Stunden-Heatmap und Ø-Ladepreis.
 *
 * ── ⚠ DIESES KAPITEL GIBT ES NICHT IN JEDEM DOKUMENT ──────────────────────────────────────────
 * Es entsteht nur, wenn wenigstens eines der beiden Bilder entsteht (`hasInsightChapter`). Der
 * Aufrufer entscheidet das EINMAL und lässt die `<Page>` sonst ganz weg — samt Agenda-Eintrag. Ein
 * Kapitel, das nur sagt, dass es leer ist, wäre ein Agenda-Eintrag auf eine leere Seite (D14).
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `insight.ts` ────────────────────────────────────
 * Hier wird gerendert, was die Ableitung liefert — keine Verzweigung an einem Contract-Feld in
 * diesem JSX, und insbesondere keine Zweitprüfung an `tariffOptimization`. `charts.tsx` hat die
 * Bilder aus DERSELBEN Ableitung gerastert; zwei getrennte Entscheidungen ergäben eine Legende und
 * Kennzahlen, die zu einem anderen Bild gehören als dem darüber.
 */
function InsightChapter({
  input,
  charts,
  context,
  registry,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  context: ReportBuildContext
  registry: ReportBaukastenRegistry
  layout: ReportLayout
}) {
  const chapter = buildInsightChapter(input.analysis, context, input.hasPv)

  /*
   * ⚠ Report-Baukasten C: BILD UND AUSSAGE FALLEN GEMEINSAM. Nur den `<Statement>` abzuschalten
   * liesse die `<ChartFigure>` stehen — und die rendert ohne Raster ihren `missing`-Satz, der den
   * fachlichen Grund für ein fehlendes Bild nennt. Bei einer ABGEWÄHLTEN Grafik gibt es keinen
   * fachlichen Grund; der Satz behauptete dann etwas über die Daten, das nicht stimmt. Gerastert
   * wird sie deshalb auch gar nicht erst (`charts.tsx`).
   */
  const showHourFlow = reportSectionEnabled(input.optionalSections, 'hour_flow')
  const showChargePrice = reportSectionEnabled(input.optionalSections, 'charge_price')
  const hourFlow = selectedStatement(registry, input, 'hour_flow')
  const chargePrice = selectedStatement(registry, input, 'charge_price')

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{INSIGHT_SECTION.title}</Text>
      <Text style={styles.lead}>{INSIGHT_INTRO}</Text>

      {showHourFlow && (
        <ChartFigure
          raster={charts.hourFlow}
          caption={chapter.hourFlow?.figure.caption ?? ''}
          legend={<HeatmapLegend />}
          /* `hourFlowMissing` steht, wenn es für diesen Fall gar kein Raster gibt; sonst ist ein
             fehlendes Bild ein Fehlschlag der Rasterung und bekommt den Fehlschlag-Satz. */
          missing={chapter.hourFlowMissing ?? figureMissingText('Die Stunden-Heatmap')}
        />
      )}
      {hourFlow && <Statement statement={hourFlow} layout={layout} />}

      {showChargePrice && (
        <ChartFigure
          raster={charts.chargePrice}
          caption={chapter.chargePrice?.figure.caption ?? ''}
          note={chapter.chargePrice?.figure.note}
          missing={chapter.chargePriceMissing ?? figureMissingText('Der Ø-Ladepreis')}
        />
      )}
      {chargePrice && <Statement statement={chargePrice} layout={layout} />}
    </View>
  )
}

/**
 * B23c-3b-2 — Speichergrösse und Gerätewahl: die Grenznutzen-Kurve und die Vergleichstabelle.
 *
 * ── ⚠ DIESES KAPITEL GIBT ES NICHT IN JEDEM DOKUMENT ──────────────────────────────────────────
 * Es ist das zweite bedingte Kapitel (nach dem Ladeverhalten): ohne Zusatzszenario und ohne
 * Alternative zur Empfehlung entfällt es samt Agenda-Eintrag. Der Aufrufer entscheidet das EINMAL
 * und lässt die `<Page>` sonst ganz weg.
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `comparison.ts` ─────────────────────────────────
 * Hier wird gerendert, was die Ableitung liefert — keine Verzweigung an einem Contract-Feld in
 * diesem JSX. Insbesondere ob unter der Kurve eine TABELLE oder der KLARSATZ steht, ist dort
 * entschieden; `charts.tsx` hat das Bild aus DERSELBEN Ableitung gerastert.
 *
 * ⚠ Die Kurve steht ÜBER der Aussage — ausser im Klarsatz-Fall, wo sie darunter rückt (B3-2a).
 * Die Einleitung einer Tabelle nach der Tabelle zu lesen wäre ein Nachtrag; das VERDIKT dagegen
 * ist die Antwort auf die Kapitelfrage, und eine Antwort gehört vor ihren Beleg. Die Kurve bleibt
 * genau deshalb stehen: sie zeigt, dass die Linie über alle Grössen unter der Nulllinie bleibt
 * (`comparison.ts`) — das Zielbild lässt sie auf seiner Verdikt-Seite weg und hat den Beleg dann
 * nirgends.
 */
function ComparisonChapter({
  input,
  charts,
  context,
  registry,
  layout,
}: {
  input: PdfReportInput
  charts: ReportChartRasters
  context: ReportBuildContext
  registry: ReportBaukastenRegistry
  layout: ReportLayout
}) {
  const chapter = buildComparisonChapter(input.analysis, context, input.hasPv, input)
  /* Report-Baukasten C: abgewählt fällt mit der Tabelle auch die Navy-Kopfzeile und das Zebra weg
     — beides lebt in `StatementTable` und nicht daneben. Die Klarsätze darüber bleiben und nennen
     sie dann nicht mehr (`comparison.ts`, `tableRef`). */
  const table = selectedTable(registry, input, CANDIDATE_TABLE_ID)
  /* B3-2a — das Verdikt führt die Seite an, die Einleitung einer Tabelle nicht. Die Bedingung ist
     die dokumentierte Invariante aus `comparison.ts`: `table === null` GENAU DANN, wenn die Aussage
     der Klarsatz ist — und ausdrücklich NICHT `selectedTable` daneben, die auch die ABWAHL der
     Tabelle trifft (dann bleibt die Einleitung eine Einleitung und steht weiter unter der Kurve). */
  const verdictLeads = chapter.table === null

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{COMPARISON_SECTION.title}</Text>
      <Text style={styles.lead}>{COMPARISON_INTRO}</Text>

      {verdictLeads && <Statement statement={chapter.statement} layout={layout} />}

      <ChartFigure
        raster={charts.comparison}
        caption={chapter.figure?.caption ?? ''}
        note={chapter.figure?.note}
        /* `figureMissing` steht, wenn es für diesen Fall gar keine Kurve gibt; sonst ist ein
           fehlendes Bild ein Fehlschlag der Rasterung und bekommt den Fehlschlag-Satz. */
        missing={chapter.figureMissing ?? figureMissingText('Die Grenznutzen-Kurve')}
      />

      {!verdictLeads && <Statement statement={chapter.statement} layout={layout} />}
      {/* Zählzeile und Tabelle auf einem Blatt — beide sind mit höchstens drei Zeilen klein. */}
      <View wrap={false}>
        {chapter.countLine && <Text style={styles.countLine}>{chapter.countLine}</Text>}
        {table && <StatementTable table={table} from={CANDIDATE_TABLE_ID} layout={layout} />}
        {table && chapter.tableFootnote && <Text style={styles.tableFootnote}>{chapter.tableFootnote}</Text>}
      </View>
    </View>
  )
}

function MethodologyChapter({ input, outlook }: { input: PdfReportInput; outlook: boolean }) {
  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{METHODOLOGY_SECTION.title}</Text>
      <Text style={styles.lead}>{METHODOLOGY_INTRO}</Text>
      <View style={styles.itemList}>
        {methodologyItemsFor(input, { outlook }).map((item) => (
          <View key={item.id} style={styles.item} wrap={false}>
            <Text style={styles.itemTitle}>{item.title}</Text>
            <Text style={styles.itemBody}>{item.body}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

/**
 * Das Kapitel „Unser Vorschlag" — was wir dem Kunden raten, und woher die Zahlen stammen.
 *
 * ── ⚠ ES GIBT DIESE SEITE NICHT IN JEDEM DOKUMENT ─────────────────────────────────────────────
 * Ohne zutreffenden Vorschlag und ohne belegte Herkunftsangabe entfällt sie samt Agenda-Eintrag.
 * Der Aufrufer entscheidet das EINMAL (`context.hasAdvice`) und lässt die `<Page>` sonst ganz weg
 * — dieselbe Mechanik wie bei den bedingten Kapiteln davor.
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `advice.ts` ─────────────────────────────────────
 * Hier wird gerendert, was die Ableitung liefert — keine Verzweigung an einem Contract-Feld in
 * diesem JSX, und insbesondere keine Zählung der Punkte: die Nummern entstehen beim Auflösen aus
 * der Reihenfolge der übriggebliebenen (`Statement` → `statementPoints`).
 */
function AdviceChapter({ input, layout }: { input: PdfReportInput; layout: ReportLayout }) {
  const chapter = buildAdviceChapter(input)

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{ADVICE_SECTION.title}</Text>
      <Text style={styles.lead}>{ADVICE_INTRO}</Text>

      {chapter.proposal && <Statement statement={chapter.proposal} layout={layout} />}
      {chapter.provenance && <Statement statement={chapter.provenance} layout={layout} />}
    </View>
  )
}

/**
 * B23c-4 — Annahmen und Datengrundlage: das Schlusskapitel.
 *
 * ── ⚠ WAS AUF DIESER SEITE STEHT, ENTSCHEIDET `basis.ts` ──────────────────────────────────────
 * Hier wird gerendert, was die Ableitung liefert — keine Verzweigung an einem Contract-Feld in
 * diesem JSX. Ob es einen Datenqualitäts-Kasten gibt, ob ein Blocker-Befund dasteht und ob der
 * Preisstand-Hinweis erscheint, ist dort (bzw. in `derive.ts`) entschieden. Fehlt einer, fehlt er
 * hier schlicht in der Liste.
 *
 * ── DIE REIHENFOLGE IST DIE DES BILDSCHIRMS ───────────────────────────────────────────────────
 * Erst womit gerechnet wurde (Annahmen), dann was an den Daten war (Qualität), dann was NICHT
 * gerechnet werden konnte (Blocker), dann die Herkunft der Tarifwerte und ihr Preisstand, zuletzt
 * der Vorbehalt. Vom Bekannten zum Fehlenden — wer bis hierher liest, sucht die Grenzen.
 *
 * ⚠ D9 SETZT ZWEI ABSCHNITTE ANS ENDE DIESER FOLGE, NICHT DAZWISCHEN: erst die Methodik je
 * Kennzahl (wie die Zahlen davor entstanden sind), dann die bekannten Einschränkungen (was in
 * ihnen nicht steckt), dann der Vorbehalt. Vor die Tabellen gezogen stünden beide vor den Werten,
 * über die sie sprechen.
 *
 * ⚠ Das Kapitel ist eine eigene `<Page>` (D5, Regel 1) und ausdrücklich KEIN drittes bedingtes
 * Kapitel: Annahmen, Tarifherkunft und Vorbehalt gibt es in jedem Report.
 */
function BasisChapter({
  chapter,
  layout,
}: {
  /**
   * ⚠ HEREINGEREICHT UND NICHT HIER GEBAUT (22.09.2026): die Agenda bildet ihre Unterpunkte aus
   * DEMSELBEN Objekt (`basisSubsections`). Hier ein zweites Mal gebaut könnten Inhaltsverzeichnis
   * und Blatt auseinanderlaufen, sobald eine der Bedingungen nicht mehr allein am Eingang hängt.
   */
  chapter: BasisChapterData
  layout: ReportLayout
}) {
  /*
   * ⚠ Report-Baukasten C: DIE AUSWAHL HAT SCHON GEGRIFFEN, BEVOR SIE HIER GELESEN WIRD. Beide
   * Hinweise entstehen im Kontext (`context.ts` → `dataQualityNoticeOf`/`pvOutageNoticeOf`) und
   * kommen von dort über `buildBasisChapter` als `null` herein, wenn sie abgewählt sind — samt
   * ihrer zwei Abhängigen, die im JSX gar nicht vorkommen: der Verweis „wie im
   * Datenqualitäts-Hinweis oben" in der Datenquellen-Tabelle und der Methodik-Absatz
   * `method_pv_outage`. Erst hier abgeschaltet blieben beide stehen und verwiesen auf einen
   * Hinweis, den dieses Dokument nicht zeigt.
   */
  const { dataQuality, pvOutage } = chapter

  return (
    <View style={styles.body}>
      <Text style={styles.h2}>{BASIS_SECTION.title}</Text>
      <Text style={styles.lead}>{BASIS_INTRO}</Text>

      <Statement statement={chapter.assumptions} layout={layout} />
      {dataQuality && <Notice notice={dataQuality} />}
      {chapter.blocker && <Notice notice={chapter.blocker} />}
      {/* D5 — was die PV-Anlage im Lastgang gezeigt hat. Auch das eine Feststellung ÜBER die
          Datengrundlage und keine Zahl: sie steht deshalb bei den anderen beiden und nicht in
          einem eigenen Kapitel. Ob sie erscheint, entscheidet `basis.ts`. */}
      {pvOutage && <Notice notice={pvOutage} />}

      {/* ⚠ Die Überschrift ist NEU (22.09.2026) und die Folge des Agenda-Unterpunkts: ein Eintrag
          im Inhaltsverzeichnis, dem im Kapitel keine Überschrift entspricht, zeigt auf etwas, das
          der Leser nicht wiederfindet. Wortlaut aus `BASIS_HEADING` — dieselbe Konstante, aus der
          `basisSubsections` den Eintrag bildet. */}
      <View style={styles.statement}>
        <Text style={styles.statementTitle}>{BASIS_HEADING.tariffSource}</Text>
        <Text style={styles.provenance}>{chapter.tariffSource}</Text>
      {/*
        ⚠ NICHT `chapter.tariffVintage` selbst — der volle Satz steht seit PR #298 bereits als
        eigener Hinweiskasten im Kapitel „Voraussetzungen" (`prerequisites.ts`,
        `buildPriceBasisNotice`). Die BEDINGUNG bleibt dieselbe (ein Treffer heisst: der
        ausgewertete Zeitraum reicht in ein laufendes Kalenderjahr); nur der TEXT ist jetzt ein
        Zeiger dorthin, wortgleiches Muster zu `RESULTS_FOOTNOTE`.
      */}
        {chapter.tariffVintage && (
          <Text style={styles.provenance}>{BASIS_TARIFF_VINTAGE_FOOTNOTE}</Text>
        )}
      </View>

      {/* D9 — die Tarifgrössen im Einzelnen. Sie steht direkt unter den beiden Herkunftssätzen,
          weil ihre Status-Spalte genau deren Aussage Feld für Feld wiederholt: erst der Satz über
          den Stand, dann die Zeilen, für die er gilt. */}
      <StatementTable
        table={chapter.tariffComponents}
        from={TARIFF_COMPONENTS_TABLE_ID}
        layout={layout}
        allowPageBreak
        title={BASIS_HEADING.tariffComponents}
      />

      {/* D9 — woher die Angaben stammen, Zeile für Zeile. Sie steht NACH den beiden
          Herkunftssätzen und vor dem Vorbehalt: die Sätze sagen, welcher Tarifstand gerechnet
          wurde, die Tabelle belegt ihn und alles daneben. */}
      <StatementTable
        table={chapter.dataSources}
        from={DATA_SOURCES_TABLE_ID}
        layout={layout}
        allowPageBreak
        title={BASIS_HEADING.dataSources}
      />

      {/* D9 — wie die einzelnen Zahlen zustande kamen. Die Überschrift hängt an der Liste und nicht
          daneben: ohne einen einzigen erreichbaren Absatz stünde sie über einer Leerstelle. Welche
          Kennzahl einen Absatz bekommt, entscheidet `basis.ts`. */}
      {chapter.methodPerMetric.length > 0 && (
        <View style={styles.statement}>
          <Text style={styles.statementTitle}>{BASIS_HEADING.methodPerMetric}</Text>
          <View style={styles.methodList}>
            {chapter.methodPerMetric.map((item) =>
              /*
               * ⚠ ZWEI FORMEN, UND WELCHE, ENTSCHEIDET `basis.ts` — nicht dieses JSX. Ein Eintrag
               * der Form `way` ist eine ZEILE der Aufzählung unter dem gemeinsamen Absatz; alles
               * andere ist ein eigener Absatz mit Überschrift. Die Spitzenkappung ist deshalb
               * `text`: sie ist keine Viertelstunden-Grösse und gehört nicht in dieselbe Liste
               * (`WayMethodNote.aside`, `ways.ts`).
               */
              item.kind === 'way' ? (
                <Text key={item.id} style={styles.methodWay}>
                  <Text style={styles.methodWayTitle}>{item.title}</Text>
                  {` — ${item.body}`}
                </Text>
              ) : (
                <View key={item.id} style={styles.methodItem} wrap={false}>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.itemBody}>{item.body}</Text>
                </View>
              ),
            )}
          </View>
        </View>
      )}

      {/* D9 — was die Rechnung selbst nicht enthält. UNBEDINGT und als letzter der vier Hinweise
          dieses Kapitels: die drei darüber melden Eigenschaften DIESES Datensatzes und schweigen
          ohne Befund, dieser gilt für jeden Report. Er steht hinter der Methodik, weil er die
          Grenzen genau der Rechnung benennt, die eine Zeile davor erklärt wurde. */}
      {/* Ungeteilt: `buildLimitations` trägt höchstens vier feste Sätze, weit unter einer Seite. */}
      <Notice notice={chapter.limitations} keepTogether />

      {/*
        ⚠ `chapter.disclaimer` ist `null` ausser bei `origin === 'demo'` (Prüfstand) —
        `reportDisclaimer` in `content.ts`. Nur die Demo-Fusszeile hängt an der Konstante
        `REPORT_DISCLAIMER`; ein Lauf über echte Kundendaten trägt sie nicht.
      */}
      {chapter.disclaimer && <Text style={styles.footnote}>{chapter.disclaimer}</Text>}
    </View>
  )
}

/**
 * Das Dokument.
 *
 * `agenda` trägt die im ERSTEN Durchlauf gemessenen Seitenzahlen; `null` heisst „noch nicht
 * gemessen" (erster Durchlauf) oder „bewusst ohne Zahlen" (der dokumentierte Rückfall). In beiden
 * Fällen bleibt die Zahlenspalte an ihrem Platz und leer — der Umbruch ist dadurch in beiden
 * Durchläufen derselbe, und genau darauf beruht die Richtigkeit der gedruckten Zahlen.
 */
export function ReportDocument({
  input,
  charts,
  context,
  registry,
  layout,
  agenda,
  sink,
}: {
  input: PdfReportInput
  /**
   * Die fertigen Chart-Bilder — EINMAL je Dokument erzeugt (`render.tsx` → `charts.ts`), nicht je
   * Durchlauf. Bit-identisch über alle Durchläufe und damit derselbe Umbruch; s. `ChartFigure`.
   */
  charts: ReportChartRasters
  /**
   * Report-Baukasten B1 — die Zwischenwerte, EINMAL je Dokument gebildet (`render.tsx` →
   * `context.ts`), nicht je Durchlauf. Dieselbe Zusage und derselbe Zeitpunkt wie bei `charts`:
   * alle Durchläufe rechnen mit bit-identischen Werten.
   */
  context: ReportBuildContext
  /**
   * Report-Baukasten B2/C — der Katalog, EINMAL je Dokument gebildet (`render.tsx` →
   * `registry.ts`). Gelesen werden daraus genau die vier abwählbaren Bausteine; die übrigen 24
   * kommen weiterhin aus ihrer Kapitel-Fassade (s. `selectedStatement`).
   */
  registry: ReportBaukastenRegistry
  /**
   * Stufe D — die Beschreibung des zusammengestellten Dokuments, EINMAL je Erzeugung gebildet
   * (`render.tsx` → `layout.ts`). Gegen sie lösen `Statement` und `StatementTable` ihre
   * Querverweise auf; dieselbe Zusage und derselbe Zeitpunkt wie bei `context` und `registry`.
   */
  layout: ReportLayout
  agenda: AgendaPageNumbers
  sink: PageNumberSink
}) {
  /*
   * ⚠ EINMAL ENTSCHIEDEN, ZWEIMAL GELESEN (B23c-3b-1): die Agenda führt den Eintrag genau dann,
   * wenn die `<Page>` darunter entsteht. Zwei getrennte Auswertungen ergäben entweder einen
   * Eintrag mit dauerhaft leerer Zahlenspalte (kein Sentinel meldet je) oder ein Kapitel, das die
   * Agenda verschweigt — beides sähe man dem Dokument nicht an.
   *
   * ⚠ B1: entschieden wird jetzt im KONTEXT, einmal je Dokument statt einmal je Durchlauf. Diese
   * Funktion läuft zwei- bis dreimal (`render.tsx`) — sie LIEST die Antwort nur noch.
   */
  const {
    executiveSummary,
    hasWays,
    hasAnnualScenario,
    hasPvValue,
    hasPlannedPv,
    hasMonthlyPeaks,
    hasDetail,
    hasMonthly,
    hasComparison,
    hasRecommendation,
    hasOutlook,
    hasAdvice,
  } = context

  /*
   * ⚠ Report-Baukasten C: KAPITEL 5 FÄLLT MIT SEINEN BEIDEN BAUSTEINEN. Sind beide abgewählt,
   * bliebe sonst eine Seite mit Überschrift, Vorspann und nichts darunter — samt Agenda-Eintrag,
   * der genau dorthin verweist (D14: „Ein Kapitel, das nur sagt, dass es leer ist"). Die Grösse
   * wird weiterhin GENAU EINMAL gebildet und von Agenda und Seitenbaum gemeinsam gelesen.
   */
  const hasInsight =
    context.hasInsight &&
    (reportSectionEnabled(input.optionalSections, 'hour_flow') ||
      reportSectionEnabled(input.optionalSections, 'charge_price'))

  /*
   * Die Zuordnung in der Kopfzeile (D15 Block 1, Punkt 7). `null`, wenn kein Kunde erfasst ist —
   * ein Platzhalterstrich auf jedem Blatt sähe aus wie ein Fehler beim Erzeugen, dieselbe
   * Überlegung wie auf dem Deckblatt.
   */
  const docLabel = input.customer?.company || input.customer?.name || null

  /*
   * ⚠ EINMAL GEBAUT, ZWEIMAL GELESEN: die Agenda zieht ihre Unterpunkte aus DIESEM Objekt, und
   * `BasisChapter` rendert daraus. Zwei getrennte Aufbauten ergäben ein Inhaltsverzeichnis, das
   * einen Abschnitt nennt, den das Blatt nicht zeigt — dieselbe Überlegung wie bei `context`.
   */
  const basis = buildBasisChapter(input, context)

  return (
    <Document
      title={input.title}
      subject={input.subtitle}
      author={PRINT_COMPANY.name}
      creator={PRINT_COMPANY.name}
      producer={PRINT_COMPANY.name}
      language={countryDisplay(input.country).locale}
    >
      {/*
        ⚠ `navyPage` statt `page`, und OHNE `PageFurniture` — s. den Kopf von `Cover`. Die
        Seitenzählung bleibt davon unberührt: sie kommt aus react-pdf, nicht aus der Fusszeile.
      */}
      <Page size="A4" style={styles.navyPage}>
        <Cover input={input} />
      </Page>

      {executiveSummary && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={EXECUTIVE_SUMMARY_SECTION_ID} sink={sink} />
          <ExecutiveSummaryPage summary={executiveSummary} />
        </Page>
      )}

      <Page size="A4" style={styles.page}>
        <PageFurniture sink={sink} docLabel={docLabel} />
        <SectionAnchor id="agenda" sink={sink} />
        <Agenda
          sections={buildReportAgenda(
            {
              plannedPv: hasPlannedPv,
              ways: hasWays,
              waysCount: context.waysCount,
              annualScenario: hasAnnualScenario,
              pvValue: hasPvValue,
              monthlyPeaks: hasMonthlyPeaks,
              recommendation: hasRecommendation,
              outlook: hasOutlook,
              detail: hasDetail,
              monthly: hasMonthly,
              insight: hasInsight,
              comparison: hasComparison,
              advice: hasAdvice,
            },
            /*
             * ⚠ DIESELBEN LISTEN, AUS DENEN DIE KAPITEL RENDERN — nicht zwei gepflegte
             * Aufzählungen. `methodologyItemsFor(input)` ist die Quelle der Methodik-Absätze
             * (gekürzt um den Datenschutz-Punkt ausserhalb des Client-Laufs, s. `content.ts`),
             * `basisSubsections(basis)` liest das EINMAL gebaute Schlusskapitel, das eine Seite
             * weiter unten gerendert wird. Ein drittes Kapitel mit Unterabschnitten kommt hier
             * als weiterer Eintrag dazu; `buildReportAgenda` bleibt unberührt.
             */
            {
              [SECTION_ID.methodology]: methodologyItemsFor(input, { outlook: hasOutlook }),
              [SECTION_ID.basis]: basisSubsections(basis),
            },
          )}
          pages={agenda}
        />
      </Page>

      <Page size="A4" style={styles.page}>
        <PageFurniture sink={sink} docLabel={docLabel} />
        <SectionAnchor id={RESULTS_SECTION.id} sink={sink} />
        <ResultsChapter input={input} context={context} layout={layout} />
      </Page>

      <Page size="A4" style={styles.page}>
        <PageFurniture sink={sink} docLabel={docLabel} />
        <SectionAnchor id={PREREQUISITES_SECTION.id} sink={sink} />
        <PrerequisitesChapter input={input} layout={layout} />
      </Page>

      <Page size="A4" style={styles.page}>
        <PageFurniture sink={sink} docLabel={docLabel} />
        <SectionAnchor id={LOAD_SECTION.id} sink={sink} />
        <LoadChapter input={input} charts={charts} layout={layout} />
      </Page>

      {hasPlannedPv && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={PLANNED_PV_SECTION.id} sink={sink} />
          <PlannedPvChapter input={input} charts={charts} layout={layout} />
        </Page>
      )}

      {hasWays && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={WAYS_SECTION.id} sink={sink} />
          <WaysChapter input={input} charts={charts} context={context} layout={layout} />
        </Page>
      )}

      {hasAnnualScenario && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={ANNUAL_SCENARIO_SECTION.id} sink={sink} />
          <AnnualScenarioChapter input={input} charts={charts} layout={layout} />
        </Page>
      )}

      {hasPvValue && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={PV_VALUE_SECTION.id} sink={sink} />
          <PvValueChapter input={input} charts={charts} layout={layout} />
        </Page>
      )}

      {hasMonthlyPeaks && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={MONTHLY_PEAKS_SECTION.id} sink={sink} />
          <MonthlyPeaksChapter input={input} layout={layout} />
        </Page>
      )}

      {hasRecommendation && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={RECOMMENDATION_SECTION.id} sink={sink} />
          <RecommendationChapter input={input} charts={charts} context={context} layout={layout} />
        </Page>
      )}

      {hasOutlook && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={OUTLOOK_SECTION.id} sink={sink} />
          <OutlookChapter input={input} layout={layout} />
        </Page>
      )}

      {hasDetail && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={DETAIL_SECTION.id} sink={sink} />
          <DetailChapter input={input} charts={charts} context={context} layout={layout} />
        </Page>
      )}

      {hasMonthly && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={MONTHLY_SECTION.id} sink={sink} />
          <MonthlyChapter input={input} charts={charts} layout={layout} />
        </Page>
      )}

      {hasInsight && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={INSIGHT_SECTION.id} sink={sink} />
          <InsightChapter
            input={input}
            charts={charts}
            context={context}
            registry={registry}
            layout={layout}
          />
        </Page>
      )}

      {hasComparison && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={COMPARISON_SECTION.id} sink={sink} />
          <ComparisonChapter
            input={input}
            charts={charts}
            context={context}
            registry={registry}
            layout={layout}
          />
        </Page>
      )}

      {hasAdvice && (
        <Page size="A4" style={styles.page}>
          <PageFurniture sink={sink} docLabel={docLabel} />
          <SectionAnchor id={ADVICE_SECTION.id} sink={sink} />
          <AdviceChapter input={input} layout={layout} />
        </Page>
      )}

      <Page size="A4" style={styles.page}>
        <PageFurniture sink={sink} docLabel={docLabel} />
        <SectionAnchor id={METHODOLOGY_SECTION.id} sink={sink} />
        <MethodologyChapter input={input} outlook={hasOutlook} />
      </Page>

      <Page size="A4" style={styles.page}>
        <PageFurniture sink={sink} docLabel={docLabel} />
        <SectionAnchor id={BASIS_SECTION.id} sink={sink} />
        <BasisChapter chapter={basis} layout={layout} />
      </Page>

      {/*
        Die Abschlussseite — bewusst OHNE `SectionAnchor` und ohne Eintrag in der Agenda: sie ist
        kein Kapitel, sondern die Rückseite des Dokuments. Ein Agenda-Eintrag „Kontakt" verspräche
        einen Inhalt, den man nachschlägt; diese Seite findet man, indem man das Blatt umdreht.
      */}
      <Page size="A4" style={styles.navyPage}>
        <Outro input={input} />
      </Page>
    </Document>
  )
}
