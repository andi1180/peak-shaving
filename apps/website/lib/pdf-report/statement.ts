/**
 * B23c-2 — die Darstellungsform einer Kernaussage, geteilt von allen Kapitel-Ableitungen.
 *
 * ── ⚠ WARUM DIESE DREI TYPEN AUS `summary.ts` HERAUSGEWANDERT SIND ─────────────────────────────
 * Bis B23c-1 gab es genau EINE Ableitung (die Executive Summary), und die Typen konnten dort
 * wohnen. Mit B23c-2 kommt eine zweite hinzu (`recommendation.ts`), und `document.tsx` rendert
 * beide durch DIESELBEN Bausteine. Zwei strukturgleiche Typdefinitionen wären die Sorte Doppelung,
 * die man erst bemerkt, wenn eine der beiden ein Feld bekommt und der Renderer es nur für die eine
 * Hälfte zeigt.
 *
 * Es ist ausdrücklich eine DARSTELLUNGS-Form und kein fachlicher Typ: was in einer Aussage steht,
 * entscheidet die jeweilige Ableitung; wie es aussieht, entscheidet `document.tsx`. Deshalb sind
 * alle Werte hier FERTIG formatierte Zeichenketten — die Rundung fällt in der Ableitung, an einer
 * Stelle, und nicht verstreut im JSX.
 */

import {
  resolveReportSegments,
  type ReportLayout,
  type ReportText,
  type ReportTextSegment,
} from './report-text'

/** Farbe ist Information, kein Dekor (DESIGN.md) — s. `PDF_COLORS` in `theme.ts`. */
export type ReportTone = 'positive' | 'warning' | 'neutral'

/**
 * Der Ton der EINEN grossen Zahl einer Aussage — B3-2a.
 *
 * ── ⚠ WARUM `negative` HIER STEHT UND NICHT IN `ReportTone` ───────────────────────────────────
 * Ein vierter Wert im Grundtyp wäre eine pauschale Freigabe: `ReportRow.tone` bekäme ihn
 * (`TONE_COLOR` färbt damit jeden Zeilenwert), und `ReportNotice.tone` ist `Exclude<…, 'positive'>`
 * — ein roter Hinweiskasten entstünde also allein daraus, dass jemand den Grundtyp erweitert hat.
 * Gebraucht wird er an GENAU EINER Stelle: dem Verdikt „Nein" des Zusatzspeicher-Klarsatzes
 * (`buildVerdict`, `comparison.ts`), wo die Zahl keine Zahl ist, sondern eine Absage.
 *
 * ⚠ `warning` taugt dafür nicht: es steht für einen Betrag, der in die falsche Richtung zeigt
 * (`theme.ts`), und ist Amber. Das Zielbild setzt das Verdikt in `#b91c1c` — dieselbe Farbe, mit
 * der der Report Kosten ausweist.
 */
export type ReportAmountTone = Exclude<ReportTone, 'neutral'> | 'negative'

/**
 * Was unter einem Bild steht: die Bildunterschrift und, wo es etwas zu sagen gibt, ein leiserer
 * Zusatz.
 *
 * ⚠ Steht seit B23c-3b-1 hier und nicht mehr in `detail.ts`: es gibt jetzt zwei Kapitel mit
 * Bildern (`detail.ts`, `insight.ts`), und `document.tsx` rendert beide durch DENSELBEN Baustein
 * (`ChartFigure`). Zwei strukturgleiche Typdefinitionen wären genau die Doppelung, die man erst
 * bemerkt, wenn eine der beiden ein Feld bekommt und der Renderer es nur für die eine Hälfte zeigt
 * — dieselbe Überlegung, aus der `ReportStatement` in B23c-2 hierher gewandert ist.
 */
export type ReportFigure = {
  caption: string
  /** Steht unter der Bildunterschrift, wo es etwas zu sagen gibt. */
  note: string | null
}

/** Eine Zeile einer Aufschlüsselung. */
export type ReportRow = {
  /**
   * Stufe D — die stabile Kennung dieser Zeile, über die ein FREMDER Baustein auf sie zeigt
   * (`ReportRefTarget`, `report-text.ts`).
   *
   * ⚠ Optional, weil die meisten Zeilen niemand adressiert. Sie ist ausdrücklich NICHT die
   * Beschriftung: zehn der 29 Querverweise nennen heute eine Zeile über ihren Text („die Zeile
   * „Wert der Ladesteuerung""), und eine Umformulierung der Beschriftung drehte den Verweis
   * still ins Leere.
   */
  key?: string
  label: string
  /** Zweite, kleinere Zeile unter der Beschriftung. Fehlt, wo die Beschriftung für sich steht. */
  hint?: string
  value: string
  tone: ReportTone
  /** `true` = Abschlusszeile der Aufschlüsselung (abgesetzt, halbfett). */
  total?: boolean
}

/**
 * Eine Kernaussage: Überschrift, optional die eine grosse Zahl, optional eine Aufschlüsselung,
 * und der Satz, ohne den ein Leser die Zahl falsch verwendet.
 *
 * ⚠ `amount` ist `null`-fähig, weil es Aussagen gibt, die KEINE Zahl tragen — der
 * Zusatzspeicher-Klarsatz („lohnt sich derzeit nicht") ist eine davon. Eine erfundene 0 an dieser
 * Stelle wäre eine Zahl, die etwas anderes behauptet als der Satz darunter.
 */
export type ReportStatement = {
  /** Stabil — zur Wiedererkennung in Prüfläufen, nicht im Dokument sichtbar. */
  id: string
  title: string
  /**
   * ⚠ `caption` ist die BEZUGSGRÖSSE der Zahl und darf nur dort leer bleiben, wo es keine gibt —
   * beim Verdikt „Nein", das für sich steht. Leer heisst „es gibt keine", nicht „wir zeigen sie
   * hier nicht": `layout.ts` behandelt sie dann als abwesend, damit kein Verweis auf „die Zahl
   * „"" auflösen kann.
   */
  amount: { value: string; caption: string; tone: ReportAmountTone } | null
  /** Zweite, kleinere Zeile unter der Kopfzahl samt erläuterndem Satz (Gesamtmaßnahme). */
  amountExtra?: { line: string; note: string } | null
  rows: ReportRow[]
  /** Stufe D — darf einen Querverweis tragen; aufgelöst wird in `document.tsx`. */
  body: ReportText
  /**
   * B3-2b — dieser Baustein ist ein ERLEDIGTER NEBENSTRANG und wird als teal Kasten gesetzt.
   *
   * ⚠ EINE EIGENSCHAFT DER AUSSAGE UND KEINE FARBE: was daraus wird, entscheidet `document.tsx`
   * (`accentSubtle` als Fläche, der Akzent als linke Kante) — dieselbe Trennung wie bei
   * `ReportAccent`. Gemessen trägt das Zielbild drei solcher Kästen, und keiner davon ist eine
   * gute Nachricht: teal markiert dort eine Bemerkung, die zum Kapitel gehört, aber nicht in
   * seiner Hauptlinie steht (s. `NOTICE_SURFACE` in `document.tsx`).
   *
   * ⚠ NICHT `ReportNotice`, obwohl es wie ein Hinweis aussieht: ein Hinweis stellt etwas über die
   * DATENGRUNDLAGE fest, sein Ton kennt kein Teal, und sein Körper ist `string` und könnte den
   * Verweis nicht tragen, der diesen Kasten überhaupt zum Zeiger macht.
   */
  aside?: boolean
  /**
   * Ein Hinweiskasten unter dem Fliesstext, gesetzt wie jeder `ReportNotice`.
   *
   * ⚠ Dafür da, dass die §3.8-WARNUNGEN eines Kandidaten (Betonsockel, separater Wechselrichter,
   * „Leistung reicht nicht für alle Spitzen") sichtbar bleiben statt in einem Absatz zu
   * verschwinden. Sie sind Kosten- und Eignungsaussagen und gehören neben die Investition, nicht
   * hinter sie. Fehlend heisst: es gibt keine — nicht „wir zeigen sie hier nicht".
   */
  notice?: ReportNotice | null
  /** Ein eigener Zeilenblock unter der Aufschlüsselung (heute: die steuerliche Wirkung als Richtwert). */
  subBlock?: ReportSubBlock | null
  /**
   * B3-3 (20a) — derselbe Fliesstext als NUMMERIERTE LISTE, ein Eintrag je Punkt. Ein Baustein
   * trägt das eine oder das andere; wo diese Liste steht, bleibt `body` leer.
   *
   * ⚠ DIE NUMMERN STEHEN NICHT HIER, UND SIE KÖNNEN ES NICHT: ein Punkt darf einen Querverweis
   * tragen (die Zusatzspeicher-Aussage der Empfehlung tut es), und ob dessen Ziel im Dokument
   * steht, weiss erst die Auflösung. Ein Punkt ohne Ziel entfällt GANZ — mit einer hier
   * vergebenen Nummer klaffte danach eine Lücke in der Zählung. S. `statementPoints`.
   */
  points?: ReportPoint[]
}

export type ReportSubBlock = { title: string; rows: ReportRow[]; note: string }

/**
 * B3-4 — ein Punkt trägt seinen Titel SELBST und nicht in einer zweiten Liste daneben.
 *
 * ⚠ Der Grund ist derselbe, aus dem die Nummern nicht in der Ableitung stehen: ein Punkt ohne
 * Verweisziel entfällt GANZ (`statementPoints`). Zwei parallele Listen liefen dabei auseinander,
 * und der übriggebliebene Titel stünde über dem Text des nächsten Punkts.
 */
export type ReportPoint = {
  /** Die fette Leadzeile über dem Fliesstext des Punkts. */
  title: string
  text: ReportText
}

/** Ein aufgelöster Punkt — Titel und Textstücke, in der Form, in der `document.tsx` ihn setzt. */
export type ResolvedReportPoint = {
  title: string
  segments: ReportTextSegment[]
}

/**
 * Die Punkte einer Aussage, aufgelöst und um die leeren gekürzt — die Zählung ist ihre
 * Reihenfolge und schliesst sich damit von selbst.
 */
export function statementPoints(
  statement: ReportStatement,
  layout: ReportLayout,
): ResolvedReportPoint[] {
  return (statement.points ?? [])
    .map((point) => ({
      title: point.title,
      segments: resolveReportSegments(point.text, layout, statement.id),
    }))
    .filter((point) => point.segments.length > 0)
}

/**
 * Der ganze Fliesstext einer Aussage in Leserichtung — Körper UND Listenpunkte, unaufgelöst.
 *
 * ⚠ Für alles, was „den Text des Reports" einsammelt (`existing-case.test.ts`). Ohne diese eine
 * Stelle verlöre ein solcher Durchlauf beim Wechsel eines Bausteins auf die Listenform still
 * dessen halben Text — und bliebe grün.
 */
export function statementTexts(statement: ReportStatement): ReportText[] {
  return [statement.body, ...(statement.points ?? []).map((point) => point.text)]
}

/**
 * B23c-3b-2 — eine kompakte Vergleichstabelle mehrerer Kandidaten.
 *
 * ── ⚠ WARUM EINE TABELLE UND NICHT DIE EMPFEHLUNGSKARTE JE KANDIDAT ───────────────────────────
 * Am Bildschirm zeigt die Alternativen-Aufklappliste je Gerät eine volle `RecommendationCard` —
 * mit Aufschlüsselung, Hindsight-Vorbehalt und Warnungen. Auf Papier wäre das für fünf Kandidaten
 * ein halbes Dutzend Seiten, auf denen sich derselbe Vorbehalt fünfmal wiederholt und die eine
 * Frage, um die es geht („welches Gerät ist besser?"), zwischen den Wiederholungen verschwindet.
 * Eine Tabelle beantwortet genau diese Frage: sechs Grössen nebeneinander, in einer Zeile je Gerät.
 *
 * ⚠ Es ist ausdrücklich eine DARSTELLUNGS-Form wie `ReportRow`: die Zellen sind FERTIG formatierte
 * Zeichenketten, die Rundung fällt in der Ableitung. `document.tsx` weiss deshalb nicht, welche
 * Tabelle es rendert — und es gibt nur EINE Rendering-Stelle für beide Konsumenten
 * (Zusatzgeräte im Bestandsfall, Katalog-Alternativen sonst).
 */
export type ReportTableColumn = {
  label: string
  /**
   * Relatives Breitengewicht (`flexGrow`), nicht pt.
   *
   * ⚠ Absolute Breiten stünden hier falsch: die Satzbreite ist eine Eigenschaft des Layouts
   * (`PDF_CONTENT_WIDTH_PT`), und eine zweite, hier abgeschriebene Aufteilung liefe beim nächsten
   * Randwechsel von ihr weg. Was die Ableitung weiss, ist das VERHÄLTNIS: ein Gerätename braucht
   * mehr Platz als eine Jahreszahl.
   */
  width: number
  /**
   * Stufe D — die stabile Kennung dieser Spalte, über die ein FREMDER Baustein auf sie zeigt
   * (`ReportRefTarget`). Optional, weil die meisten Spalten niemand adressiert.
   */
  key?: string
  /** Zahlen rechtsbündig — sonst stehen die Beträge einer Spalte nicht untereinander. */
  align?: 'right'
}

export type ReportTableRow = {
  /** Stabil (die Batterie-Kennung) — Reihenfolge und Wiedererkennung in Prüfläufen. */
  key: string
  /**
   * Genau so viele Einträge wie `columns`, in derselben Reihenfolge.
   *
   * ⚠ Stufe D: `ReportText` und nicht `string` — eine Zelle kann einen Querverweis tragen. Die
   * Datenquellen-Tabelle tut das („wie im Datenqualitäts-Hinweis oben", `basis.ts`), und sie ist
   * die EINZIGE Fundstelle ausserhalb eines `body`/`hints`/`caption`. Ein Mechanismus, der nur
   * `body` kennt, übersähe ausgerechnet die Stelle, die schon einmal ins Leere zeigte (PR #273).
   */
  cells: ReportText[]
  /**
   * D9 — eine ZWISCHENÜBERSCHRIFT statt einer Datenzeile (halbfett, ohne Trennlinie darunter).
   *
   * ⚠ Sie steht hier und nicht als zweiter Tabellentyp daneben: die Datenquellen-Tabelle zerfällt
   * in drei Gruppen (Lastgang, Tarif, Batterie), und ohne deren Namen läse sich eine Liste aus
   * neun Zeilen als eine einzige. Ein eigener Typ dafür wäre genau das „zweite Typsystem daneben",
   * das D10 ausschliesst — der Renderer ist derselbe, nur diese eine Zeile sieht anders aus.
   *
   * Fehlt das Feld, ist die Zeile eine gewöhnliche Datenzeile. Die übrigen Zellen bleiben leer;
   * gefüllt stünden sie unter einer Überschrift, die sie nicht beschreibt.
   */
  heading?: boolean
  /** Summenzeile — halbfett, sonst eine gewöhnliche Datenzeile. */
  total?: boolean
  /** Eine kurze Zusatzzeile in kleinerer Schrift unter der ersten Zelle (z. B. „Leistung begrenzt"). */
  note?: string
}

export type ReportTable = {
  columns: ReportTableColumn[]
  rows: ReportTableRow[]
}

/**
 * B23c-4 — ein Hinweis: eine Feststellung ÜBER die Zahlen, nicht eine von ihnen.
 *
 * ── ⚠ WARUM DAS KEIN `ReportStatement` IST ────────────────────────────────────────────────────
 * Eine Kernaussage trägt eine Zahl und schlüsselt sie auf; ein Hinweis sagt, was an der Grundlage
 * dieser Zahlen zu wissen ist — er hat keinen Betrag, und einen erfundenen zu ergänzen (etwa eine
 * 0) wäre genau die Zahl, gegen die er warnt. Am Bildschirm sind das `Alert`-Kästen und keine
 * Karten; die Trennung ist also nicht hier erfunden, sondern übernommen.
 *
 * ⚠ `tone` kennt bewusst kein `positive`: ein Hinweis meldet entweder einen Mangel an der
 * Datengrundlage (`warning`) oder eine Eigenschaft, die man kennen muss (`neutral`). „Positiv"
 * gibt es an dieser Stelle nicht — eine grüne Meldung neben der Kern-Kennzahl läse sich wie ein
 * Gütesiegel.
 */
export type ReportNotice = {
  /** Stabil — zur Wiedererkennung in Prüfläufen, nicht im Dokument sichtbar. */
  id: string
  tone: Exclude<ReportTone, 'positive'>
  title: string
  /** Der eine Absatz, der die Feststellung trägt. */
  body: string
  /**
   * Eine Aufzählung darunter (betroffene Zeitbereiche, Datenqualitäts-Warnungen der Engine).
   * `null` heisst: es gibt keine — nicht „wir zeigen sie hier nicht".
   */
  list: { label: string | null; items: string[] } | null
  /**
   * Was der Leser daraus machen kann, und was davon NICHT betroffen ist — je Eintrag ein Absatz.
   *
   * Leer heisst: die Feststellung steht für sich. Bewusst eine LISTE und kein einzelner Satz: der
   * Blocker-Befund trägt zwei Absätze, die Verschiedenes sagen (was zu tun ist, und was unberührt
   * bleibt), und sie in einen zu ziehen liesse den zweiten als Nachsatz des ersten lesen.
   */
  hints: string[]
}
