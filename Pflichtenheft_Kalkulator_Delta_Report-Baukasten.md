# Pflichtenheft-Delta: Report-Baukasten (B24 Teil 3)

> **Delta zu:** `Pflichtenheft_Kalkulator_Delta_PDF-Report.md` (B23, bleibt unverändert in Kraft —
> dieses Dokument erweitert seinen Inhalt, ersetzt ihn nicht) und
> `Pflichtenheft_Kalkulator_Delta_KI-Interface.md` §5 (das Report-Freiheitsmodell — dieses Dokument
> **konkretisiert** §5, ändert seine drei Stufen nicht). **Grundlage:**
> `Report_Baukasten_Bestandsaufnahme.md` (16.09.2026, Stand `4dc3231`) — jede technische Aussage
> unten mit Fundstelle dort ist referenziert, nicht neu behauptet.
>
> **Referenzbild:** `Urbanz_Wirtschaftlichkeitsanalyse_V2.pdf` — zeigt, wozu der Baukasten fähig sein
> soll, ist aber **kein Bauplan**: die Zahlen darin entstanden grösstenteils als Handarbeit einer
> Advisor-Sitzung, nicht aus wiederverwendbarem Code (Bestandsaufnahme Q2, Q3). Wo dieses Dokument
> vom Urbanz-Bild abweicht, steht der Grund dabei.
>
> **Legende:** `[ANNAHME]` = Empfehlung dieses Dokuments, vor Bau zu bestätigen · `[MARTIN]` =
> Domänen-Input nötig · `[OFFEN]` = echte Entscheidungslücke, hier nicht geschlossen.

---

## D1 — Scope

**In diesem Delta:**
1. Der fehlende Engine-Einstiegspunkt vom Wizard-Entwurf aus (Voraussetzung für alles Weitere).
2. Die Konditional-Matrix — was der Report zeigt, je nachdem was die fünf Wizard-Stationen liefern.
3. Zwei neue Engine-Bausteine, die die Matrix braucht: PV-Anomalie-Erkennung, Jahres-Hochrechnung
   als wiederverwendbare Funktion.
4. Eine bindende Contract-Regel gegen den Q6-Befund (zwei unklar zugeordnete Ersparnis-Zahlen).
5. Der Ausbau von „Annahmen und Datengrundlage" zu dem, was der Urbanz-Anhang zeigt.
6. Die Konkretisierung des Baukastens selbst (Delta-KI §5.1) — welche Bausteine, wie geprüft.
7. Die Archivierungs-Anforderung aus Delta-KI §5.2 gegen `platform.analyses`.
8. Der fehlende Weg vom Wizard (`apps/web`) zum Report (`apps/website`).
9. Eine MVP-Scope-Entscheidung zur Rollup-Frage (mehrere Zählpunkte je Betrieb).

**Ausdrücklich NICHT in diesem Delta:**
- Der echte Batteriekatalog — unabhängig, kann parallel oder danach laufen (Engine rechnet mit
  `DEMO_BATTERY_CATALOG` genauso wie mit dem echten Katalog; kein Code-Unterschied).
- Die McKinsey-Optik/Design-Sprache — orthogonal zum Contract, eigener, späterer Baustein (D15).
- Die Finanzierungsmodelle-Lücke (§3.9, Kauf vs. Contracting) — bestehende, nicht blockierende
  Contract-Lücke, von keiner der sieben Bestandsaufnahme-Fragen berührt.
- Der Cutover-Zeitpunkt selbst (`REACT_PDF_REPORT_ENABLED` an) — Empfehlung in D14, keine
  Bauentscheidung hier.

---

## D2 — Was unverändert gilt: das Freiheitsmodell

`Pflichtenheft_Kalkulator_Delta_KI-Interface.md:179-181` legt bereits fest, und dieses Delta rührt
daran nicht:

> **Zahlen/Berechnung — fest**, unverändert aus `AnalysisResult`. **Auswahl & Struktur — frei** aus
> einem typisierten, geprüften Baukasten. **Formulierung — frei.**

Dazu zwei bereits bindende Nebenbedingungen (`…:183`, `:186`, `:189`):
- Freiheit nur als Auswahl/Kombination aus einem **geprüften** Baukasten — **nicht** freie Erfindung
  neuer Grafik-Arten.
- Der ausgelieferte Report wird **vollständig archiviert** (Struktur und Text, nicht nur Zahlen).
- Komposition ausschliesslich aus **vorqualifizierten Aussage-Bausteinen**, die ihre
  Annahme/Messwert-Kennzeichnung bereits eingebaut tragen.

**Was fehlt, ist ausschliesslich der Inhalt des Baukastens** — Bestandsaufnahme §9.4: „Die Stufen
sind entschieden, offen ist ausschliesslich der Inhalt." Dieses Delta liefert diesen Inhalt (D10).

---

## D3 — Baustein 1: Engine-Einstiegspunkt vom Wizard-Entwurf

**Der härteste Befund der Bestandsaufnahme (Q1, §3.8): es gibt keine Stelle im Repo, die aus dem
Wizard-Entwurf einen Engine-Lauf startet.** `computeAnalysis` liegt app-lokal in `apps/website`;
`apps/web` führt weder `engine` noch `@react-pdf/renderer` als direkte Abhängigkeit.

**Zwei Hindernisse, konkret:**

1. **`loadProfile.readings` — die eigentlichen Viertelstundenwerte — stehen in keiner Datenbank­
   spalte.** Nur Metadaten sind abgelegt (`intervalMinutes`, `coveredFrom/To`, `gaps`, `rowCount`,
   `coveredMonths`); die Rohdatei liegt unverarbeitet in `platform.project_documents` (Storage).
   Ein Engine-Lauf muss die Datei zur Laufzeit **erneut lesen und parsen** — nicht nur DB-Felder
   zusammenstellen.
2. **`billingModel` ist das einzige Pflichtfeld, das von keiner Wizard-Station geschrieben wird**
   (nur über den freien `set_draft_field`-Weg erreichbar, §3.5). Ohne verlässlichen Wert dafür
   schlägt jeder Analyse-Lauf fehl oder rät.

**Empfehlung `[ANNAHME]`:** eine neue Funktion in `packages/engine` (Arbeitstitel
`runAnalysisFromMeteringPointDraft`), die (a) den Entwurf eines Zählpunkts, (b) eine Referenz auf
die gespeicherte Lastgang-Datei entgegennimmt, daraus über den **bestehenden** Parser
(`packages/extractors`/`packages/engine/parser`) ein vollständiges `LoadProfile` erzeugt, die
Contract-Lücken aus §3.6 auffüllt (siehe Tabelle unten) und danach das **bestehende, unveränderte**
`computeAnalysis` aufruft — keine zweite Rechenlogik, nur ein neuer Eingang zur selben Engine. Die
Storage-Lesefunktion wird injiziert (Parameter, kein harter Import), damit `packages/engine` frei
von App-spezifischem I/O bleibt — dem bestehenden Muster des Pakets entsprechend.

**Contract-Lücken, die diese Funktion schliessen oder explizit auffangen muss** (Bestandsaufnahme
§3.6, Tabelle):

| Feld | Zustand laut Bestandsaufnahme | Vorschlag |
|---|---|---|
| `title` | fehlt im Entwurf | wird wie heute im Gate-Dialog erhoben, nicht aus dem Entwurf |
| `customer.address` | keine Spalte irgendwo | `[OFFEN]` — neues Feld nötig, falls Adresse gewünscht (D9) |
| `printedAt` | fehlt (Klickzeitpunkt) | zur Laufzeit gesetzt, keine Entwurfs-Abhängigkeit |
| `tariffSource` (7 Felder) | Netzbetreiber jetzt im Entwurf gespeichert (PR #249) | **gelöst** — kein Contract-Feld, aber für D9-Zitate verfügbar. Restliche 6 Felder weiterhin nicht erfasst, ausserhalb des Rechenbedarfs |
| `billingModel` | Pflichtfeld, von keiner Station geschrieben | **gelöst** — Standard `monthly_max_sum` (E-Control-SNE-V-Regelfall, Martin 16.09.2026), Admin-Override statt Pflichtfrage. NICHT `monthly_max_average` (das war nur der Default des alten, abgeschalteten Rechners) |
| `loadProfile.readings` | fehlt komplett in der DB | **gelöst** — wird zur Laufzeit aus Storage nachgeladen und geparst |

**Stand nach PR #248–#258:** `computeAnalysis` liegt in `packages/engine` (PR #248, bit-identisch
verschoben). `runAnalysisFromMeteringPointDraft` (`packages/extractors`) rechnet vollständig für
Tarif+Lastgang, Bestandsbatterie, PV-Upload UND PV-generated (PR #249–#258) — die geschätzte
Erzeugungsreihe wird beim Generieren jetzt als eigenes Dokument abgelegt (nicht mehr zur Laufzeit neu
bei PVGIS geholt, Entscheidung revidiert gegenüber der ursprünglichen Annahme) und beim Analyse-Lauf
mit dem Lastgang gekoppelt (`pvSource: 'estimated'`, löst den `estimated_pv`-Blocker korrekt aus).
Metadaten (`smoothingOptimismPercent`, `weatherYears`) reisen als Geschwister von `AnalysisResult`
mit, nicht darin — vorgesehen für D9. Ältere, vor PR #256 generierte PV-Entwürfe (ohne Dokument-
Kennung, darunter der bestehende Urbanz-Testfall) bleiben bewusst gesperrt. Offen bleiben
ausschliesslich D5 (PV-Ausfall-Erkennung) und D6 (Jahres-Hochrechnung) als eigene Bausteine. Bei
`hasBattery: true` ohne Kerndaten: sichtbare Warnung in `dataQuality.warnings` (PR #251).

**NICHT-TUN:** `computeAnalysis` selbst wird nicht verändert oder verdoppelt. Die zwei Felder mit
direkter Namensgleichheit (`energyPriceCtPerKwh`, `einspeiseverguetungCtPerKwh`) werden 1:1
durchgereicht, nicht neu berechnet.

---

## D4 — Baustein 2: Konditional-Matrix je Wizard-Station

Kern von Teil 3, und die direkte Antwort auf deine Anforderung „wenn User keine PV hat, gibt's auch
keine PV-Analyse". Die Matrix macht explizit, was heute nur mit **zwei** Schaltern (`insight`,
`comparison`, §2.4) angedeutet ist:

| Station | Zustand | Report-Konsequenz | Baustand laut Bestandsaufnahme |
|---|---|---|---|
| PV | keine PV eingetragen | keine PV-Sektion, kein PV-Chart | teilweise vorhanden (`comparisonVariant`, `costKind`) |
| PV | PV vorhanden, Ausfall-Muster im Lastgang | Anomalie-Sektion wie im Urbanz-Fall | **fehlt komplett** (D5) |
| Batterie | keine bestehende Batterie | keine Ladesteuerungs-Sektion; ggf. „Lohnt sich eine neue Batterie" (Empfehlungslogik bereits vorhanden — `perBattery`/`recommendation`) | Empfehlungsteil vorhanden, Bedingung dafür ist der bestehende `comparison`-Schalter |
| Tarif | ein oder zwei Vergleichstarife gefunden | entsprechend viele Wege im Kostenvergleich | `[OFFEN]`, s. D7 — die Wege selbst sind grösstenteils nicht gebaut |
| Lastgang | vollständiges Jahr vs. Teiljahr | Hochrechnungs-Sektion nur bei Lücke | nur der einfache Faktor existiert (D6) |

**Bauform:** jede Zeile der Matrix wird ein **Baustein** im erweiterten `statement.ts`-Katalog
(D10), nicht eine Ad-hoc-Bedingung in `document.tsx`. Das ist die Erweiterung des bestehenden
Zwei-Schalter-Systems (`ReportChapterPresence`, `content.ts:292-301`) auf so viele Bausteine, wie die
Matrix Zeilen hat — der Mechanismus (bedingte `<Page>`, `buildReportAgenda`) bleibt, nur die Zahl der
Bedingungen wächst.

---

## D5 — Baustein 3: PV-Anomalie-Erkennung (neu)

Bestandsaufnahme Q2: **kein** Code erkennt lange Nahe-Null-Strecken im Lastgang. Der einzige Treffer
im Repo ist ein Satz in einem System-Prompt (`system-prompt.ts:223`), der die Prüfung dem
Sprachmodell zuweist — und die Zeitreihe, an der das Modell das prüfen müsste, erreicht es über
keinen seiner Werkzeug-Kanäle.

**Zu bauen:** eine deterministische Engine-Funktion (kein KI-Aufruf — Prinzip 5,
Nachvollziehbarkeit), die auf dem vollen `LoadProfile.readings` nach zusammenhängenden Strecken mit
Werten nahe null sucht, lang genug um kein Rauschen zu sein, und daraus einen
`ReportNotice`-Baustein erzeugt (nach demselben Muster wie `buildBlocker`, `basis.ts:240-263`, das
laut Bestandsaufnahme W.2 bereits existiert und nur der Code-Kommentar es fälschlich als offen
führt).

**`[OFFEN]`:** die genaue Schwelle (wie lang, wie nahe null) — braucht `[MARTIN]`, Fachwissen zu
typischen PV-Ausfallmustern gegen normales Nachtverhalten.

### D5 Nachtrag (13.10.2026) — Kontinuitätsregel gegen Winter-Treffer

`detectPvOutageMonths` (`engine/src/pv-anomaly/outage-months.ts`) meldet eine Folge aufeinanderfolgender Treffer-Monate nur noch, wenn der Monat direkt davor ODER direkt danach „stark" ist: beurteilt (≥ 20 Tage im Fenster) und an mindestens `PV_STRONG_MONTH_MIN_DAYS` = 10 Tagen mit einem Tagesminimum unter 0,1 kW. Ein fehlender oder unbeurteilter Nachbar ist nie stark; der Jahreswechsel ist eine Nachbarschaft. Schwelle, Fenster und Mindesttage sind unverändert. Anlass: ein Winter-Monat (Dezember) ohne Einbruch, dessen Nachbarmonate nur an je 3 Tagen unter die Schwelle kamen, wurde als „ohne erkennbaren PV-Beitrag" gemeldet. Die 10 Tage sind aus wenigen Beobachtungen gewählt (Nov/Jan je 3, Okt 12, Mai 28; jeder Wert von 4 bis 27 trennt sie gleich) und an mehr Lastgängen zu prüfen. Preis: ein Ausfall, der erst im letzten oder ersten Datenmonat beginnt, wird nicht gemeldet.

### D5 Teil 2 umgesetzt (22.09.2026) — Kapitel „Ihre PV-Anlage"

Der Befund aus D5 bekommt ein eigenes Kapitel, und es beantwortet die Frage, die der Lastgang
strukturell nicht beantwortet: **was hätte es OHNE die Anlage gekostet?** Ein
Netzbetreiber-Export misst am Anschlusspunkt; der selbst verbrauchte PV-Strom steht dort nur als
gesenkter Bezug. Gerechnet wird deshalb ein zweiter, rekonstruierter Lastgang —
`Netzbezug(t) + geschätzte Erzeugung(t)` — und **beide Seiten gehen durch dieselbe
Tarifkosten-Funktion**, aus der auch „Ihr Tarif heute" entsteht (`buildMonthlyTariffComparison`,
Reihe `currentTariffEur`). Contract: `AnalysisResult.pvValue` (`packages/shared/src/pv-value.ts`),
gerechnet in `packages/extractors/src/analysis/pv-value.ts`, Kapitel in
`apps/website/lib/pdf-report/pv-value.ts`.

**Es erscheint genau in einer Lage** — bestehende Anlage (`pvStage: 'existing'`) in einem reinen
Bezugslastgang (`source: 'import_only'`), mit abgelegter PVGIS-Reihe und Preisseiten. Die
Bedingung wird **nicht neu formuliert**, sondern am bereits gefallenen Urteil abgelesen
(`pvGeneratorEligibility(...).reason === 'pv_already_in_grid_profile'`). Bei einer GEPLANTEN
Anlage gibt es nichts zu rekonstruieren (die Schätzung ist bereits abgezogen, der Ist-Zustand IST
„ohne PV"); bei GEMESSENER Einspeisung wäre ein direkter Wert möglich — **`[OFFEN]`, bewusst
ausgeklammert**: eine Rekonstruktion neben einer Messung wäre ein Rückschritt gegenüber ihr
(Prinzip 1).

**⚠ Vier Dinge, die beim nächsten Umbau mitzudenken sind:**

**(a) Die Vereinfachung ist bewusst und steht im Kundentext:** die gesamte geschätzte Erzeugung
gilt als Eigenverbrauch, eine Netzeinspeisung wird nicht gegengerechnet (ohne Exportdaten wäre ein
`min(Erzeugung, Last)` eine zweite Schätzung über der ersten). Die Richtung des Fehlers ist
benannt — tatsächlicher Export machte die Differenz kleiner.

**(b) Ausfallmonate bekommen 0 Erzeugung, und das geschieht EINMAL** (`zeroPvOutageMonths`), bevor
addiert, summiert oder ins Jahr verlängert wird. In den Monatsbalken tragen sie `null` und keinen
Nullbalken — dieselbe Unterscheidung „keine Angabe vs. gemessene Null" wie im Monatsvergleich.

**(c) Die Jahres-Hochrechnung läuft über EINEN `buildSyntheticYearProfile`-Aufruf, nicht zwei.**
Der Baustein wählt seine Referenzwoche nach dem höchsten Verbrauch, und der rekonstruierte
Lastgang ist im Sommer stärker angehoben als im Winter — zwei Läufe könnten verschiedene Wochen
und damit verschiedene Füllpläne wählen, und die ausgewiesene Differenz enthielte einen Anteil aus
der Auswahl statt aus der Anlage. Der Baustein verlängert eine mitgegebene Erzeugungsreihe nach
DEMSELBEN Plan (`extendPv`); die „ohne PV"-Seite entsteht daraus durch dieselbe Addition wie im
gemessenen Zeitraum. **Das Fenster wird aus dem Kapitel davor übernommen** (`annualScenario`) und
nicht zweitausgerechnet; ohne Jahres-Szenario entfällt die Hochrechnung, es wird nichts genähert.

**(d) Die Zahl steht NICHT in der Ersparnis-Spanne der Zusammenfassung (D8):** sie ist bereits
gehoben und steckt in den Ist-Kosten. In der Spanne stünde sie als etwas, das man noch bekommt.
`summary.ts` liest `pvValue` nirgends.

**Nachtrag (22.09.2026) — der Befund steht genau einmal ausführlich.** Solange beide Stellen die
volle Erklärung trugen, stand derselbe Befund in zwei Ausführlichkeiten und der Leser musste raten,
welche gilt. Mit dem Kapitel zeigt der Satz der Zusammenfassung jetzt dorthin, und der Hinweis in
„Annahmen und Datengrundlage" kürzt sich auf das, wofür jenes Kapitel da ist: WELCHE Monate
betroffen sind, plus einen Zeiger. **Ohne das PV-Kapitel bleibt beides wortgleich wie zuvor** — dort
ist der Hinweis weiterhin die einzige Stelle. Der Methodik-Absatz `method_pv_outage` ist unberührt:
er erklärt, WIE gemessen wird, und das gehört in beiden Fällen ins Methodik-Kapitel.

⚠ Dafür ist `pv_value_finding` als **26.** Baustein in die Registry gewandert. Ein Verweis kann nur
auf einen Katalog-Eintrag auflösen; ohne ihn fiele der Satz stillschweigend auf seine leere Fassung
(`WAYS_SECTION` benennt genau diese Bedingung). Die übrigen Absätze des Kapitels bleiben draussen —
sie werden von nirgends adressiert. ⚠ Und der Halbsatz hängt weiterhin am BEFUND und nicht am
Kapitel: ohne auffälligen Monat gibt es das Kapitel sehr wohl, den Satz aber nicht.

**Gemessen:** gegen synthetische Lastgänge (Engine- und Extractor-Tests, absolute Kostenwerte von
Hand nachgerechnet) und an einem gerenderten PDF (16 statt 15 Seiten, Kapitel gelesen, beide
Verweis-Fassungen nebeneinander); die Chart-Komponente über einen esbuild+jsdom-Harness im
Scratchpad. **Nicht gegen den Urbanz-Fall über den Produktionspfad** — s. Regel 11.

---

## D6 — Baustein 4: Jahres-Hochrechnung als wiederverwendbare Funktion

Bestandsaufnahme Q3: `annualizationFactor` (`packages/engine/src/savings/annualization.ts:71`)
existiert, rechnet aber nur mit einem einzigen Faktor `365 / coveredDays` auf zwei Energie-Töpfe,
ist nicht aus `packages/engine/src/index.ts` exportiert, und hat **keine** der beiden Zutaten, die
der Urbanz-Report zeigt: keine Referenzperiode nach der kältesten verfügbaren Zeit, keine
Marktpreis-Nachladung für den Lückenzeitraum (der Rechner bricht heute bei einer Preislücke ab,
statt nachzuladen — §5.6).

**Zu bauen (Erweiterung, nicht Neubau):**
- Export der bestehenden Funktion aus dem Paket-Index.
- Referenzraten-Logik: aus der kältesten verfügbaren echten Periode ableiten, mit Rückfallregel,
  wenn keine Kälteperiode in den Daten liegt `[ANNAHME — Vorbild Urbanz-Methodik, s. dort „Wie diese
  Zahlen entstanden sind"]`.
- Marktpreis-Nachladung: für den Lückenzeitraum echte historische aWATTar-Preise statt Abbruch.

**Bewusst nicht Teil dieses Bausteins:** die Referenzraten-Logik bleibt eine **Schätzung, sichtbar
gekennzeichnet** — keine zweite, unabhängig validierte Zahl. Das ist bereits Prinzip im bestehenden
Code (§5.3) und wird hier nicht aufgeweicht.

### D6 Teil 3 umgesetzt (22.09.2026, Andreas) — Kapitel „Was wäre, wenn wir ein ganzes Jahr hätten?"

Teil 1 und Teil 2b bleiben unverändert stehen; Teil 3 ist ein **zweiter, anderer Weg daneben** und
kein Ersatz für sie. Der Unterschied ist die Stelle, an der geschätzt wird:

| | D6 Teil 2b (`annualProjection`) | D6 Teil 3 (`annualScenario`) |
|---|---|---|
| Referenzperiode | kälteste Monate, sonst stärkster Monat | **verbrauchsstärkste 7 zusammenhängende Tage** |
| Lückentag | flache Tagesform aus der Rate | **echter Viertelstundenverlauf** desselben Wochentags |
| Gerechnet wird | zwei Kostenzeilen (`buildMonthlyTariffComparison`) | **die ganze Kette** (`computeAnalysis`), Dispatch und Spitzenkappung eingeschlossen |
| Marktpreise der Lücke | nachgeladen und genähert | **aus dem gepflegten Bestand; fehlt etwas, entfällt das Kapitel** |
| Geschätzt ist | das Ergebnis der beiden Zeilen | **die Eingabe (der Lastgang), nicht das Ergebnis** |

**Die Referenzwoche statt der kältesten Periode** (Abweichung von der ursprünglichen D6-Fassung,
zulässig nach dem Grundsatz vom 21.09.2026): eine Auswahl nach Kalendermonat setzt voraus, dass der
Kunde heizlastgetrieben ist. Ein Betrieb mit Kühlhaus hat seine Spitzenwoche im August, und für ihn
wählte die Winterregel die schwächste Zeit als Referenz. Das Maximum über alle Wochen trifft beide
Fälle ohne Wetterannahme und ohne Verbrauchertyp-Kategorie.

**Das Fenster ist begrenzt, nicht fest:** 365 Kalendertage, die alle Messwerte enthalten müssen,
innerhalb von `[Preisanker, gestern]`. Gewählt wird das **spätestmögliche** — solange es geht,
beginnt das Jahr am ersten Messtag und die Lücke liegt dahinter. Die Grenzen kommen als Parameter
in die Engine (`SyntheticYearBounds`); der Rechenkern kennt weder den Preisanker noch die Uhr.

**Im Report:** eigenes Kapitel direkt hinter den Wegen, ohne Chart (eine zyklisch wiederholte Woche
als Heatmap sähe aus wie ein gemessener Jahresgang). Tabelle mit **einer Zeile je Balken des
Wege-Kapitels**, Kasten „Gesamtersparnis im Jahresvergleich". **Weg 5 steht im Kasten und nicht in
der Tabelle** — Kosten und Ersparnis gehören nicht in dieselbe Spalte, dieselbe Trennung wie bei
den Balken in D7. Der Kasten ist zugleich **die einzige Stelle im Report, an der Weg 5 addiert
werden darf**: dort sind alle Zahlen Jahresgrössen.

**Die Ein-Spanne-Regel (D8) bleibt unberührt:** `summary.ts` liest `annualScenario` nirgends, und
ein Test pinnt, dass die Kopfzahlen mit und ohne Szenario bit-gleich bleiben.
**16.10.2026, revidiert: eine Gesamtzahl, Zeitraum-Trennung nur in der Methodik** — mit Vorderseite
zeigt die Zusammenfassung deren Kopfzahl; der Test pinnt jetzt diese Gleichheit (s. D8).

**Fundstellen:** `packages/engine/src/savings/reference-week.ts` · `…/synthetic-year.ts` ·
`packages/shared/src/annual-scenario.ts` · `packages/shared/src/tariff-ways.ts` (die Wege-Auswahl,
eine Definition für gemessenen und hochgerechneten Lauf) · `packages/extractors/src/analysis/annual-scenario.ts` ·
`apps/website/lib/pdf-report/annual-scenario.ts`.

---

## D7 — Baustein 5: Der Kostenvergleich — Scope-Entscheidung nötig `[OFFEN]`

Der Urbanz-Report zeigt fünf Balken. Bestandsaufnahme Q5 zeigt: **zwei davon existieren im
Kalkulator-Pfad nicht.**

| Weg | Baustand |
|---|---|
| Ihr Tarif heute | gerechnet |
| Einfacher Tarifwechsel (z. B. ENSTROGA) | **erfasst, aber nicht gerechnet** — die fertige Rechnung liegt im **Monitor-Produkt**, einem anderen Teil des Repos, nicht im Kalkulator |
| aWATTar, ungesteuert | gerechnet |
| aWATTar, einfache Steuerung | gerechnet |
| aWATTar, optimal (LP) | an drei Stellen **ausdrücklich als nicht gerechnet dokumentiert** im Kalkulator-Pfad |

**⚠ Eine zusätzliche Spannung, unabhängig vom Baustand:** die LP-optimale Zahl ist laut den
bestehenden Engine-Prinzipien eine **Hindsight-Bestmarke, „nie unvalidiert in Kundenmaterial"**. Der
Urbanz-PDF zeigt sie mit einem erklärenden Sternchen-Absatz — das ist die Advisor-Sitzung, die das
selbst abfedert, nicht ein im Code durchgesetztes Prinzip. Ein Report-Baukasten, der diesen Balken
automatisch für jeden Kunden zeigt, bräuchte entweder dieselbe Validierung, die das Prinzip verlangt,
oder eine bewusste Ausnahme davon.

**Zwei Wege, ursprünglich hier nicht entschieden:**
1. **MVP-Scope: drei Balken** (heute, aWATTar ungesteuert, aWATTar einfach gesteuert) — keine
   Prinzip-5-Spannung.
2. **Fünf Balken wie Urbanz** — braucht (a) den einfachen Tarifwechsel-Vergleich in den
   Kalkulator-Pfad geholt oder dupliziert (Verhältnis zum Monitor-Produkt zu klären, `[MARTIN]`),
   (b) eine Entscheidung zur LP-Optimum-Validierungsfrage.

**~~Entschieden (Andreas, 16.09.2026, nach dem ersten Live-Test): Variante 1, drei Balken.~~
⚠ ÜBERHOLT durch die Revision vom 21.09.2026 unmittelbar darunter — steht als Beleg der
Entscheidungsgeschichte da, ist aber nicht mehr maßgeblich.**

**Revidiert (Andreas, 21.09.2026):** Scope ist FÜNF Wege. 1) aktueller Tarif, 2) alternativer Tarif (nur wenn vom Kunden angegeben), 3) aWATTar ohne Ladesteuerung, 4) aWATTar mit vorausschauender Ladesteuerung — gilt für ALLE Kunden, nicht nur Weg-c-Fälle, 5) Lastspitzenkappung als eigener Weg, wenn der Speicher den abgerechneten Leistungswert senkt. Vorhandene Batterie wird für alle fünf Wege herangezogen UND zusätzlich unter „Zahlt sich ein weiterer Speicher aus" geprüft; ohne vorhandene Batterie wird eine Erstanschaffung empfohlen.

**Korrektur nach dem Live-Test:** „sofort baubar, keine neue Engine-Arbeit" war zu optimistisch.
`runAnalysisFromMeteringPointDraft` (D3) setzt `payload.tariffPricing` nirgends — ohne dieses Feld
bleibt `tariffOptimization` in jedem Wizard-Lauf `undefined` („nicht angefordert"), unabhängig vom
Tarif des Kunden. Der erste End-zu-Ende-Report (Zählpunkt Urbanz, 16.09.2026) zeigt entsprechend
keinen Tarifvergleich. Zu bauen, bevor die drei Balken erscheinen können: `TariffPricingInputs`
(Netzbetreiber-Tarifzeilen + aWATTar-Marktpreisreihe für den Lastgang-Zeitraum) im neuen
Engine-Einstiegspunkt zusammenstellen — eigener Baustein, eigene Bestandsaufnahme vor dem Bau
(`grid-tariff-lookup.ts`, `TariffPricingInputs`, B21-3b-Kommentare zur Herkunft).

~~`[MARTIN]` `[OFFEN]` — bitte vor dem CC-Prompt zu diesem Baustein entscheiden.~~

### D7 umgesetzt (21.09.2026) — fünf Wege, jeder nur wenn er zutrifft

Gebaut ist die Revision oben. Das Kapitel heisst nicht mehr „Zwei Wege zu weniger Stromkosten",
sondern zählt (`waysSectionTitle`, `content.ts`) — Agenda und Überschrift aus **derselben** Zahl
(`context.waysCount`).

| Weg | Bedingung | Herkunft der Zahl |
|---|---|---|
| 1 Ihr Tarif heute | immer (wenn es das Kapitel gibt) | `currentTariffEur` — jetzt eigener Absatz, nicht nur Kopfzahl |
| 2 Vergleichstarif | **nur** wenn in der Tarif-Station eingetragen UND netto | neue Reihe `comparisonTariffEur` |
| 3 aWATTar ohne Steuerung | immer | `spotWithoutControlEur`, unverändert |
| 4 aWATTar mit Steuerung | immer — **vorausschauend**, sonst einfach | `spotWithPredictiveControlEur`, sonst `spotWithBatteryEur` |
| 5 Lastspitzenkappung | **nur** `leistungspreisSavingPerYear > 0` | die bestehende §3.7-Zuschreibung |

**⚠ Drei Entscheidungen, die der Auftrag offen liess und die hier fielen:**

1. **Weg 5 ist kein Balken.** Die Balken sind Zeitraum-KOSTEN, Weg 5 ist eine Jahres-ERSPARNIS aus
   dem Leistungspreis, den der Monatsvergleich ausdrücklich nicht führt. Als fünfter Balken stünden
   zwei Einheiten über zwei Zeiträumen auf einer Achse. Er ist ein Absatz mit eigener Bezugsangabe
   und bleibt aus demselben Grund **ausserhalb der D8-Spanne** — wie bisher; der Absatz sagt das
   selbst.
2. **Ein brutto eingetragener Vergleichstarif lässt Weg 2 ENTFALLEN**, statt durch einen geratenen
   Steuersatz zu teilen — dieselbe Haltung wie bei Netzentgelt-Zeilen und Börsenpreisen
   (`tou.ts`, `kind: 'price_basis'`).
3. **Weg 4 verschiebt die D8-Spanne.** Mit der vorausschauenden Reihe ist die Ersparnis kleiner als
   mit der Bestmarke (`realizationRatio ≤ 1`) — die Kopfzahl der Zusammenfassung wird dadurch
   konservativer. `realizationRatio` selbst steht **nicht** im Kundenreport.

**Der Hinweistext zu Weg 4 ist ein `[ENTWURF]`** (`PREDICTIVE_NOTE`, `ways.ts`) und von Andreas beim
Testgate zu prüfen. Der interne Marker `basis: 'foresight_unvalidated'` bleibt unverändert.

**Am erzeugten PDF gemessen** (Prüffall `optional-sections.test.ts` + von Hand gesetzte Weg-2-/
Weg-4-Reihen — **synthetische Fixture, keine Kundendaten**): Titel „Fünf Wege zu weniger
Stromkosten" in Agenda **und** Überschrift, alle fünf Absätze, Spanne **€ 36 – € 231**, und
`pdftotext | grep -c "Mögliche Ersparnis"` = **1**.

---

## D8 — Baustein 6: Ein-Spanne-Regel (bindend)

> **16.10.2026, revidiert: eine Gesamtzahl, Zeitraum-Trennung nur in der Methodik** (Andi). Gibt es
> die Vorderseite „Auf einen Blick", zeigt „Mögliche Ersparnis" deren Jahreszahl (gleiche Quelle,
> `summaryAnnualTotalOf`, `summary.ts`) mit Aufschlüsselung Tarifwechsel / Ladesteuerung /
> Netzentgelt (Leistung/Stufe); ohne Vorderseite bleibt die Spanne über den gemessenen Zeitraum.
> Der Satz „ist in dieser Spanne nicht enthalten" entfällt in diesem Pfad, die Methodik nennt die
> Trennung. Gilt für alle Länder, an der Rechnung ändert sich nichts.

Direkte Antwort auf „zwei verwirrende Zahlen darf nicht passieren". Bestandsaufnahme Q6 bestätigt
das Risiko als **heute real, an fünf Orten**, nicht als Theorie.

**Bindende Contract-Regel, ab sofort für jeden neuen und geänderten Report-Baustein:**

> Der Report führt **genau eine** Kern-Ersparnis-Aussage je Analyse, als **Spanne**, mit expliziter
> Zuordnung zu benannten Wegen (Vorbild: „€53–207, je nach gewähltem Weg"). Jede weitere Euro-Grösse
> im Contract (elf insgesamt, §8.1) erscheint nur innerhalb der Erklärung eines einzelnen, benannten
> Weges — nie zwei davon ohne Zuordnung nebeneinander.

**NICHT-TUN:** die bestehenden vier rechnerisch abgesicherten Zuordnungsstellen (§8.7) werden nicht
angetastet — die Regel gilt für alle **neuen** Bausteine aus diesem Delta, nicht rückwirkend als
eigener Umbauauftrag am Bestand (das wäre ein eigenes Ticket, hier nicht beauftragt).

### D8 umgesetzt (19.09.2026) — „Kernergebnisse" ist „Zusammenfassung"

Das erste inhaltliche Kapitel trägt jetzt die Form von Seite 2 des Zielbildes und erfüllt damit die
Regel oben. **Nur Struktur und Optik sind übernommen, keine Zahl** — alles kommt aus dem
Live-Engine-Output des jeweiligen Falls.

| Was | Woher |
|---|---|
| Kopfzahl „Ihre Stromkosten heute" (`ink`) | `sumCovered(tariffOptimization.monthlyComparison.currentTariffEur)`, Bezugszeile aus `dataQuality.coveredDays` |
| Kopfzahl „Mögliche Ersparnis" (`accent`) | `buildRealSavingBreakdown` — min/max über die Wege mit POSITIVER Ersparnis; eine Zahl statt einer Spanne, wo nur einer trägt |
| Fliesstext | Bestandsbatterie (`existingBatteryAnalysis.entry.battery`), PV-Angabe + kWp aus dem Entwurf, Zahl der tragenden Wege |
| PV-Satz | nur bei `hasPv === true`; der Befund-Halbsatz nur, wenn `pv_outage` im Dokument steht |
| „Ausserdem schon geklärt" | unverändert `buildAddon` (B3-2b) |

**Vier Entscheidungen, die den Abschnitt tragen:**

1. **`savings`, `peak_shaving` und `load_shift` sind ersatzlos entfallen** (Katalog 28 → 25
   Kennungen). Sie waren vier Euro-Grössen nebeneinander, von denen drei nicht addiert werden
   durften — genau der Zustand, gegen den D8 geschrieben ist. **⚠ Benannte Folge: der
   Spitzenkappungs-BETRAG steht damit in keinem Kapitel mehr.** Der Ladesteuerungs-Betrag dagegen
   ist erhalten geblieben — `load_control` trägt wieder eine Kopfzahl, weil der Abschnitt sonst die
   Herkunft einer Zahl erklärte, die im Dokument nicht vorkommt.
2. **Die Spanne führt nur die TARIF-Wege.** Die Spitzenkappung ist eine Jahresgrösse aus dem
   Leistungspreis, die zwei Wege sind Summen über den gemessenen Zeitraum — in einer Spanne
   vereint stünden zwei Bezugszeiträume unter einer Zahl. Dass es sie gibt, sagt stattdessen der
   Fliesstext, und die Bezugszeile der Ist-Kosten nennt ihre eigene Grenze („ohne Leistungspreis").
3. **Die vier Hinweiskästen bleiben, ihre Ortsangaben nicht.** Drei verwiesen auf „den
   abgerechneten Leistungswert oben" — die Kopfzahl, auf die sie zeigten, gibt es nicht mehr.
4. **Die zwei Textblöcke stehen NICHT im Katalog** (`ReportBaukastenId`), wie die Kopfzahlen auch:
   sie tragen weder Titel noch Betrag noch Zeilen und sind damit keine der vier Formen, die
   `document.tsx` rendert. Ihre Querverweise lösen über einen unbekannten Ursprung auf und nennen
   deshalb das Zielkapitel beim Namen statt einer Richtung — gemessen in `registry.test.ts`.

**Am echten Urbanz-Lastgang gemessen** (209 Tage, 8 Monate, Bestandsspeicher 19,2 kWh, NE 7 ohne
Leistungsmessung, echte Cloud-Preisdaten): `€ 770` Ist-Kosten, `€ 84` mögliche Ersparnis — **eine
Zahl, keine Spanne**, weil der reine Tarifwechsel bei diesem Kunden negativ ist. Die Spannen-Form
des Zielbildes entsteht am selben Lastgang mit einem üblichen Fixpreis-Vertrag (`€ 574 – € 778`).
Die Zahlen des Zielbildes (`€1.061`, `€53 – €207`) stammen aus einer Handrechnung und sind
ausdrücklich nicht reproduziert worden.

**Positiv-Kontrolle:** derselbe Fall mit `hasPv: false` — der PV-Satz fehlt vollständig, der Absatz
sagt „aber noch keine PV-Anlage", und die Seite schliesst ohne Lücke.

**Nachgezogen am 19.09.2026:** die Netto-Angabe steht jetzt wie im Zielbild („€1.061 (netto)",
S. 3) an der Kopfzahl selbst — als zweiter Teil der Bezugszeile von „Ihre Stromkosten heute"
(„über 209 gemessene Tage, netto" bzw. „…, netto, ohne Leistungspreis"). Die Fussnote am Seitenende
bleibt bestehen, trägt aber nur noch den Methodik-Zeiger. Dass durchgängig netto gerechnet wird,
sagt weiterhin `limitations` im Schlusskapitel für den ganzen Report.

**Offen geblieben:** der Zeilenabstand im teal Kasten weicht vom Zielbild ab (er ist der geteilte
`statement`-Abstand).

### D8 Nachtrag (04.10.2026) — eine Quelle für die Speicher-Hauptzahl (bindend)

Ersparnis pro Jahr, Amortisation und Netto über den Horizont des gezeigten Speichers kommen
ausschliesslich aus `headlineStorageOf` (`apps/website/lib/pdf-report/headline-storage.ts`). Steht
das Kapitel „Hochrechnung auf ein ganzes Jahr" im Report (Bedingung `annualScenarioSavingsOf`, dieselbe
wie das Kapitel) und rechnet es mit demselben Gerät, gilt die **Jahreszahl** (Speicher-Anteil =
„Davon durch den Speicher", Amortisation = Nettoinvestition ÷ diese Zahl, Netto wie `roi.ts`), sonst die
**lineare** Hochrechnung der Engine. Verbraucher: Speicher-Kasten der Zusammenfassung, Weg 4 samt
`storageJudgementText`, „Empfehlung und Wirtschaftlichkeit", Ladesteuerungs-Kopfzahl
(`headlineLoadControlEur`), Kostenverlauf samt Schnittpunkt-Satz (`detailChartPlan`), „Unser
Vorschlag". Im Jahr-Fall entfallen im Jahreskapitel der Absatz „Warum weicht die Speicher-Ersparnis
hier ab?" und der Satz „die Jahreszahlen stehen nur in diesem Kapitel". Die Zeitraum-Kopfzahlen der
Zusammenfassung (Ein-Spanne-Regel oben) sind davon nicht berührt.

**Noch linear (offen):**
- Gerätetabelle im Jahr-Fall: Alternativen haben keine Jahreszahl; Folge-PR (Engine) nötig. Bis
  dahin bleibt „Abstand zur Empfehlung" linear gegen linear — gegen die Jahreszahl der Empfehlung
  ergäbe er bei besseren linearen Alternativen einen negativen „weniger"-Wert.
- Die „rechnet sich nicht"-Notiz an den Kopfzahlen (`buildSummaryKpis`) urteilt über die lineare
  Netto-Ersparnis; sie fehlt bzw. steht falsch, sobald die Jahreszahl das Vorzeichen anders setzt.
- Der Bildschirm-Report (`components/report`) kennt kein Jahresszenario (es entsteht nur im
  Wizard-Lauf, dessen Report nur als PDF existiert) und bleibt linear.

### Vorderseite „Auf einen Blick" (04.10.2026)

> **Revision 31.12.2026: Ergebnisseite des Berichts.** Die hier beschriebene Seite gibt es nicht mehr. Seite 2
> des Detailberichts ist jetzt für jeden Fall (auch privat, Bestandsspeicher, unbekannter Tarif) das Kapitel „Das
> Wichtigste auf einer Seite" des Berichts, aus demselben Code. Unterschiede: Kopfzeile „Detailbericht für …",
> unter der Kennzahlentabelle nur „Vor Förderung und Steuer." (privat „Vor Förderung."), Seitenzahl des
> Detailberichts. Texte, Diagramme und Masse der alten Seite sind entfallen (`executive-summary-*.ts(x)`, `break-even-band.ts`),
> das Modell `buildExecutiveSummary` mit seinen Zahlen und Stufenregeln bleibt. **Seite 4:** „Ihre Stromkosten heute" ist der Startwert des Wasserfalls
> („Heute" auf Seite 2) mit dem Zusatz „mit Spitzengebühr (€ X)", sobald es die Kopfzahl der Ergebnisseite, eine
> Jahresbasis und eine Spitzengebühr gibt; sonst bleibt der Wert des gemessenen Zeitraums. **Bericht:** Herkunft der
> Einspeisevergütung „Ihre Angabe" nur bei bestehender PV-Anlage, sonst „Angabe im Projekt"; die Bezeichnung des
> Aufschlags folgt nach einem Komma; die Achse des Ausblicks reicht genau vom kleinsten bis zum grössten Wert der
> Linien. Alles darunter ist der Stand davor.

**Modell:** `buildExecutiveSummary` (`apps/website/lib/pdf-report/executive-summary.ts`) beschreibt die
Seite als Daten, `executiveSummaryCopy` (`executive-summary-copy.ts`) liefert ihre Kundentexte. Es wird
nichts neu gerechnet: Jahreskosten je Weg aus dem Jahresszenario (`annualScenarioSavingsOf`) oder aus
einem ganzen gemessenen Jahr (≥ 365 Tage, wie `annualizationFactor`), Speicherzahlen aus
`headlineStorageOf`, Break-even aus derselben Reihe wie der Kostenverlauf (`buildYearSeries`).

**Aufbau (seit PR 5b, 04.10.2026):** eigene `<Page>` direkt hinter dem Deckblatt, vor der Agenda;
normale Kopf- und Fusszeile, Seitenanker `executive_summary`, **kein** Agenda-Eintrag (alle folgenden
Seitenzahlen +1). Vier Blöcke, jeder über die volle Breite (481,6 pt):
1. **Ersparnis (seit PR 7a: zwei Boxen):** Kunde · Zeitraum · Datum (klein), „Auf einen Blick", darunter
   zwei Boxen nebeneinander (je 234,8 pt, Abstand 12 pt, feste Höhe 76 pt seit PR 7c, vorher 85, Hintergrund `surfaceAlt`,
   Akzentbalken links wie die Notice). Links „Ersparnis pro Jahr": Zeile 11 pt „bis zu"/„rund", Zahl
   „€ X" 26 pt fett Akzent (seit PR 7c, vorher 32; feste Zeilen „bis zu" 13 pt und Zahl 32 pt, damit die
   Zahlen beider Boxen auf einer Höhe stehen; ⚠ die Zahlenzeile nicht unter die Glyphenhöhe ≈ 1,21 × Grad
   kürzen — bei 30 pt ragte die Zahl in die Unterzeile, und poppler 24.02 (CI) setzte die rechte Box
   im Snapshot-Text unter die linke, poppler 26.09 nicht), Unterzeile „davon € T ohne Investition (Tarifwechsel)" (mit Speicherblock, seit
   05.10.2026; vorher „Tarifwechsel plus Speicher") | „durch den Wechsel zu
   aWATTar|<Lieferant>, ohne Anschaffung" (ohne Speicherblock) | „durch einen Speicher gegenüber aWATTar
   ohne Speicher" (`tarif-unbekannt`). Rechts (nur mit Speicherblock) „Rückzahlzeit des Speichers":
   „frühestens" (nur mit Höchstwert), „ca. N Jahre", darunter neben einer Hero-Zahl mit Tarifwechsel-Anteil
   „€ X Investition, spart bis zu|rund € Y/Jahr" (seit 05.10.2026), sonst (`tarif-unbekannt`) „bei € X
   Investition [nach Förderung]". X ist immer die Investition, auf der die Rückzahlzeit beruht (nach
   Förderung, keine Bruttosumme; die Förderung nennen Speicher-Satz und Band), Y die Speicher-Ersparnis
   aus `headlineStorageOf` wie im Kasten „Ihr Speicher"; X ÷ Y ergibt die gezeigte Rückzahlzeit (Test).
   **Regel: Eine Hero-Zahl mit Tarifwechsel-Anteil steht nie neben einer Rückzahlzeit, ohne dass beide
   Boxen ihren Bezug nennen** — sonst teilt der Leser die Investition durch die Gesamtersparnis (Anlass:
   „€ 8.550 ÷ € 10.150 = 16 Monate" statt 4 Jahre). Die Unterzeilen bleiben bei 9 pt einzeilig und
   ungekürzt, auch mit sechsstelligen Beträgen; „nach Förderung" und „Speicher" sind dafür entfallen
   (9,5 pt ist mit der 76-pt-Box nicht erreichbar: Innenhöhe 66,4 statt 66 pt). Ohne Speicherblock steht die linke Box über die volle Breite. Darunter die Basis
   (9 pt), bei Hochrechnung seit PR 7c mit Monatsbereich: „geschätzt, hochgerechnet aus N gemessenen
   Tagen (März bis August)" — erster und letzter Monat aus dem ersten und letzten Tag der Tagesspitzen
   (`summary.load.dailyPeaks`, dieselbe Quelle wie die Monatskürzel des Lastgang-Diagramms), ausgeschrieben
   (Jänner … Dezember), über den Jahreswechsel gleich („November bis Februar"), ohne Tagesspitzen keine
   Klammer; „gerechnet mit Ihren Messwerten von N Tagen" unverändert ohne Klammer. Bei `tarif-unbekannt`
   mit „ · Ihren aktuellen Tarif kennen wir nicht; …". **Zahl und Unterzeile
   werden auf die Boxbreite verkleinert, wo sie sonst nicht passen** (`fitFontSize`, höchstens 26 bzw.
   9 pt): ⚠ Passt der Inhalt nicht in die feste Boxhöhe, lässt react-pdf Text **ohne Warnung weg** — so
   fehlte im ersten Entwurf die Zahl, weil die Unterzeile umbrach; ein Test misst jede Boxzeile mit den
   echten Schriftmetriken (fontkit). Die Teilzahlen (Stufe 1/2) sind entfallen; die Modellfelder bleiben.
2. **Ihr Lastgang:** Lastgang-Diagramm + ein Satz; ohne Tagesspitzen entfällt der ganze Block (Überschrift,
   Diagramm, Satz). Einen leeren Diagramm-Rahmen gibt es seit PR 5c nirgends mehr.
3. **Ihre Stromkosten pro Jahr:** Wege-Balken + ein Satz.
4. **Ihr Speicher (seit PR 7b: Boxen):** nur mit Speicherempfehlung. **Mit Ring** zwei Boxen (je 234,8 pt,
   Abstand 12, feste Höhe 151 pt, Stil der Boxen oben): links Titel „Ihr Speicher" (12 pt fett Akzent),
   „Ersparnis durch den Speicher: bis zu|rund € X pro Jahr." (10 pt, bis zu zwei Zeilen) und das
   Break-even-Band; rechts „Woher die Ersparnis kommt" mit Ring und Legende. **Ohne Ring** eine Box über
   die volle Breite (Titel, Ersparnis-Zeile ausser bei `tarif-unbekannt`, Band). Ring, wenn Speicherblock
   und Tarifwechsel-Anteil > 0 und `buildSavingsDonut` eine Aufteilung liefert (verlangt günstiges Laden
   > 0) — also nicht bei `tarif-unbekannt`. Unter den Boxen höchstens drei Sätze (10,5 pt, je ≤ 2 Zeilen):
   „<Gerät>, <kWh> kWh nutzbar, Investition rund € X netto[, nach Förderung rund € Y]." „Nach N Jahren
   bleiben unterm Strich bis zu|rund € Z." und nur bei `paybackWithoutPeaksBeyondHorizon` „Allein durch
   günstiges Laden rechnet sich der Speicher innerhalb von N Jahren nicht." — die Rückzahlzeit tragen Box
   oben und Band. Bei „speicher-lohnt-nicht" Überschrift + Urteilssatz ohne Boxen; bei „nur-tarif"
   entfällt der Block.
**Gesamt-Amortisation (07.10.2026):** rechte Hero-Box zweispaltig: links „Speicher allein" (Zahl wie bisher,
26 pt, an die Restbreite angepasst), rechts „Gesamtmaßnahme" (14 pt, „ca. X,Y Jahre", eine Nachkommastelle)
mit Sublabel „alle Maßnahmen zusammen" (6,5 pt, bis zu zwei Zeilen, in derselben Zeilenhöhe wie
die grosse Zahl); die Unterzeile bleibt über die volle Breite. Formel: Investition nach Förderung ÷ Gesamtersparnis
pro Jahr (`header.savingPerYearEur`), Bedingungen: Variante `tarif-und-speicher`, Tarifwechsel-Anteil > 0 — sonst
entfällt die Kachel und das Label bleibt „Rückzahlzeit des Speichers". **Ein Satz unter dem Hero wurde verworfen**
(+~23 pt gegen 8,7 pt Reserve; selbst mit Hero-Zahlen 18 pt blieb −3,6 pt); er steht im Kapitel. Reserve
unverändert 8,7 pt. Kapitel „Empfehlung und Wirtschaftlichkeit": unter der Rückzahlzeit-Zahl „Gesamtmaßnahme:
[frühestens] ca. X,Y Jahre" (11 pt) und der Satz „Mit Tarifwechsel, Ladesteuerung und Spitzenkappung zusammen ist die
Investition [frühestens] nach {X} amortisiert. Der Tarifwechsel selbst erfordert keine Investition; der Speicher allein
amortisiert sich [frühestens] in {Y}." (Dativ). Zusätzlich eine Zeile „Amortisation Gesamtmaßnahme (Tarifwechsel,
Ladesteuerung, Spitzenkappung)" unter „Amortisation" in „Was der empfohlene Speicher zusätzlich bringt".

**Trennung der Bereiche (PR 7c, 05.10.2026):** zwischen den Bereichen Hero (mit Basiszeile) | Lastgang
(mit Satz) | Stromkosten (mit Satz) | Speicher je eine Fuge von 16 pt mit einer Linie über die volle Breite
in der Mitte (0,5 pt, `PDF_COLORS.border`, je 7,75 pt darüber und darunter, `EXEC_DIVIDER_GAP_PT`),
gemessen von der Textunterkante bis zur nächsten Überschrift bzw. Box. Vorher 9 / 10 / 7 pt (Speicher mit
Boxen) bzw. 10 pt (Urteil) ohne Linie, also +6 bis +9 pt; das Ziel +10 pt passte nicht ins Höhenbudget.
Die Sätze unter Lastgang und Stromkosten stehen seither in natürlicher Höhe statt in einem festen
Zwei-Zeilen-Platz, damit die Linie auch unter einem einzeiligen Satz mittig sitzt. Fehlt ein Bereich
(ohne Tagesspitzen; „nur-tarif" ohne Speicher), entfällt seine Fuge mit.
Darunter die Fusszeile (8 pt, eine Konstante `EXECUTIVE_SUMMARY_FOOTER`, ohne Seitenverweis). Entfallen
sind der Kasten „Wie sicher ist das?", der Absatz zum empfohlenen Weg, die Fussnote zur Spitzengebühr und
die Zeile „Ersparnis bis zu … davon rund …". Genau eine Seite in jeder Variante, gemessen über die
Seitenanker (`executive-summary-page.test.ts`, mit Worst-Case und Positivkontrolle).

**Diagramm-Plätze** (`EXEC_SLOTS`, `executive-summary-layout.ts`, Breite × Höhe in pt, seit PR 7c):
Lastgang 481,6 × 90 · Wege 481,6 × 90 (PR 7c, vorher je 95, für die Fugen) · Break-even volle Box 459 × 90 · Break-even halbe Box 212,2 × 85 ·
Ring 212,2 × 85 (Breiten = Innenbreite der Box). Gekürzt in der Reihenfolge des Auftrags: Band/Ring
90 → 85, Lastgang 105 → 95. **Reserve** im Worst-Case je Layout seit PR 7c: mit Ring 8,6 pt, ohne Ring
20,3 pt (PR 7b: 11,7 bzw. 23,4; gemessen als grösste zusätzliche Diagrammhöhe, bei der alle Fälle noch auf eine Seite passen). Feste Höhen, damit der Umbruch nicht vom Raster abhängt.
Schrift: Fliesstext 10,5 pt (`EXEC_TEXT_PT`), Abschnittsüberschriften 12 pt fett in der Akzentfarbe,
Diagramm-Beschriftungen 8 pt.

**Lastgang-Diagramm (PR 5c, 04.10.2026)** — `executive-summary-load-chart.tsx`, Daten nur aus `summary.load`:
- Ein Balken je Messtag (Tagesspitze in kW, grau Slate 400) über die Kalendertage vom ersten bis zum
  letzten Messtag; Tage ohne Messung bleiben leer. Ab 2 pt je Tag dünne Balken mit Abstand, darunter
  lückenlos (leicht überlappend, gegen Haarlinien).
- Mit Speicher-Begrenzung (`capSegments` gesetzt): Treppenlinie je Zeitraum, gestrichelt in der
  Akzentfarbe mit weissem Saum (sie liegt genau auf der Balkengrenze und wäre sonst unsichtbar); seit
  PR 7a der Teil jedes Balkens über der Linie hellrot (#fca5a5) und an seiner Spitze ein roter Punkt
  (#dc2626, Radius 1,2 pt, weisser Rand) — genau die Tage mit `splitAtCap(…).above > 0`. Im Müldür-Fall
  liegen 156 von 157 Tagen darüber; mit 1,6 pt wirkte es überladen. Ein Tag gehört zu dem Zeitraum, der
  seine Tagesmitte enthält.
- Achsen: y mit 0, Mitte und runder Obergrenze („… kW"), x mit Monatskürzeln an der Mitte der sichtbaren
  Tage des Monats (nur, wo sie frei stehen). Legende in einer Zeile über dem Plot („Höchste Leistung pro
  Tag", mit Begrenzung zusätzlich „Spitzen, die der Speicher abfängt" mit rotem Punkt als Marker und
  „Begrenzung mit Speicher (Höchstwert)"), sonst zweizeilig.

**Ring „Woher die Ersparnis kommt" (PR 7b, 05.10.2026)** — `executive-summary-donut.tsx`: Beträge aus
`buildSavingsDonut` (Tarifwechsel = Stufe 1, günstig laden = `loadShiftEur`, Spitzen = `peakEur`; ein
Segment mit 0 entfällt), Labels „Wechsel zu aWATTar", „Speicher lädt günstig", „Weniger Spitzen
(Höchstwert)" (die Labels von `buildSavingsDonut` tragen gesperrte Begriffe und werden nicht benutzt).
Ring 88 pt, Strich 15 pt, ab 12 Uhr im Uhrzeigersinn, Winkel proportional; Mitte „bis zu"/„rund" und die
Summe (= grosse Zahl oben). Farben: aWATTar-Balken (`seriesSoft`), empfohlener Balken (`series`),
Lastgang-Punkte (#dc2626). Legende rechts: Punkt, Label (bis zu zwei Zeilen), Betrag fett.
**Band in halber Breite:** Legende zweizeilig; findet eine Beschriftung keine freie Position, wird sie
ohne Überdeckung einer anderen Beschriftung gesetzt und hinterlegt (sie liegt dann auf einer Linie).

**Diagramme Wege und Break-even (PR 5a, 04.10.2026)** — `executive-summary-charts.tsx`:
- **Technik:** native react-pdf-Zeichnung in den festen Massen aus `EXEC_SLOTS` (Vektor, kein Raster):
  Balken als `View`, Linien/Fläche/Marker als `Svg`, alle Beschriftungen als gewöhnlicher `Text` darüber
  (Report-Schrift Inter, € und Umlaute wie im Fliesstext; Svg-Text bewusst nicht). Die Beschriftungen
  stehen deshalb im PDF-Text und im Snapshot. Die Platzierung schätzt Zeichenbreiten mit fontkit-gemessenen
  Werten (Inter: Ziffern 0,6 em, sonst 0,5 em, fett × 1,05).
- **Wege-Balken:** Daten `summary.ways`, Labels `copy.wayLabels`, nichts neu gerechnet. Waagrecht, Achse
  ab 0, je Weg Label über dem Balken und Betrag am Balkenende (8 pt, Label einzeilig, zu lang → „…"); „Ihr Tarif heute" grau
  (`textMuted`), empfohlener Weg Akzent mit fettem Label und Betrag, übrige `seriesSoft`. Zeilenhöhe =
  Platzhöhe ÷ Balkenzahl (höchstens 4, Balken 11 pt).
- **Break-even-Band:** `breakEvenBandOf(storage)` (`break-even-band.ts`), ausdrücklich NICHT
  `storage.breakEven` (dessen Grundlinie enthält den Leistungspreis). Geraden kumulierte Ersparnis
  `savingPerYearEur × t` („Mit Stromspitzen (Höchstwert)", ohne Spitzenersparnis „Ihre Ersparnis") und,
  nur mit `paybackWithoutPeaksYears`, `loadShiftEur × t` („Nur günstiges Laden"), Fläche dazwischen;
  gestrichelt die Investition nach Förderung (`investment.netEur`, Label „Investition € …", mit
  eingetragener Förderung „Investition nach Förderung € …"). Schnittpunkte
  = Investition ÷ Ersparnis je Jahr, beschriftet „ca. … Jahre" wie die Rückzahlzeit im Text (Test:
  gleiche Zahl nach gleicher Rundung, mit Positivkontrolle); jenseits des Horizonts kein Marker. x 0 bis
  Horizont (0, Mitte, „… Jahre"), y 0 bis max(Investition, Ersparnis am Horizont) × 1,05, ohne y-Zahlen.
  Beschriftungen werden an der ersten kollisionsfreien von vier Positionen gesetzt (Linien, Marker,
  andere Labels).

**Schalter** `SHOW_EXECUTIVE_SUMMARY` (`report-flags.ts`): an. Aus ist der Report byte-identisch zum
Stand ohne Vorderseite.

**Es gibt sie nur** für Betriebe (Anzeige netto), mit Jahresbasis und ohne Bestandsspeicher — und
entweder mit bekanntem Liefertarif oder in der Variante `tarif-unbekannt` — sonst `null` und der Report
bleibt unverändert. Kein Prozentwert: „Ihr Tarif heute" enthält den Leistungspreis nicht.

**Variante `tarif-unbekannt` (PR 6, 05.10.2026):** Liefertarif unbekannt (`unknownTariffWaysOf`, also
keine Reihe „Ihr Tarif heute") UND mindestens 365 Messtage (Basis `annual`; die Wege sind die Summen über
die gemessenen Tage) UND ein Speicher, der sich rechnet (`storagePaysOff`, Speicherreihe vorhanden).
- Grosse Zahl = Speicher-Ersparnis gegenüber aWATTar ohne Speicher (`headlineStorageOf`: günstiges Laden
  + Stromspitzen; „bis zu" mit Stromspitzen, sonst „rund"). Darunter „Ersparnis durch einen Speicher
  gegenüber aWATTar ohne Speicher", „Ihren aktuellen Tarif kennen wir nicht; ein Tarifwechsel ist
  deshalb nicht bewertet." und die Basis-Zeile; keine Teilzahlen (Modell: nur Stufe `mit-speicher`).
- Wege: genau zwei Balken, aWATTar (Börsenpreis) und aWATTar mit Speicher (empfohlen);
  `todayCostPerYearEur` ist `null`. Satz: „Mit einem Speicher, der günstig lädt, sinken Ihre Kosten bei
  aWATTar von rund € A auf rund € B" + Spitzengebühr-Zusätze wie sonst.
- Lastgang, Speicherblock und Fusszeile unverändert.
- Referenzfälle: `gewerbe-ohne-rechnung-wien.foerderung-50-horizont-15` (+ `-steuer`) — die einzigen
  Wizard-Snapshots mit Vorderseite (`SnapshotCase.executiveSummary`). Ohne Förderung bzw. mit Förderung pro
  kWh rechnet sich der Speicher dort nicht („Derzeit nicht") → keine Vorderseite.

**Stufenregel:** Stufe 1 = Ersparnis ohne neue Anschaffung (Tarifwechsel). Stufe 2 = nur bei
empfohlenem neuem Speicher, gleich der Speicher-Hauptzahl (günstig laden + vermiedene Stromspitzen).
Gesamt = Summe der Stufen. Mit neuem Speicher ist Stufe 1 der Wechsel zu aWATTar, weil der Speicher
darauf aufbaut; sonst der günstigere von aWATTar und selbst gefundenem Tarif. Spitzenersparnis ist
eine Obergrenze → „bis zu", Rückzahlzeit „frühestens".

**Texte (Stand PR 5b, 04.10.2026; Lastgang-Satz PR 7c):** **Lastgang-Satz** — ohne Spitzengebühr „Die
Balken zeigen Ihre höchste Leistung pro Tag."; mit Spitzengebühr zusätzlich „Der höchste Balken im Monat
bestimmt die Spitzengebühr" (seit PR 7c; vorher „Sie bestimmen die Spitzengebühr (für die höchste Spitze
im Monat)", was alle Balken meinte) — hier wird der Begriff eingeführt; mit Spitzenersparnis weiter „; ein Speicher
kann Spitzen über der Linie abfangen (Höchstwert)". **Wege-Satz** — „Mit aWATTar und einem Speicher, der
günstig lädt," bzw. „Mit dem Wechsel zu aWATTar|<Lieferant>" + „sinken Ihre Kosten von rund € A auf rund
€ B", mit Spitzengebühr „ — ohne Spitzengebühr", mit Spitzenersparnis „; deren Einsparung (bis zu € P)
kommt hinzu". Beide Sätze **höchstens zwei Zeilen** bei 10,5 pt (Test misst mit fontkit); gegenüber dem
Auftragswortlaut gekürzt („Gebühr für Ihre höchste Leistungsspitze" → „für die höchste Spitze im Monat",
„Stromkosten … pro Jahr" → „Kosten", Block-Überschrift trägt „pro Jahr"), weil sie sonst drei Zeilen
brauchten. **Speicher-Sätze** — „<Gerät>, <kWh> kWh nutzbar, Investition rund **€ X** netto[, nach
Förderung rund **€ Y**]. Rückzahlzeit: [frühestens ]nach **ca. N Jahren**[; allein durch günstiges Laden
nach **ca. M Jahren** | … rechnet sich der Speicher innerhalb von H Jahren nicht]. Nach H Jahren bleiben
unterm Strich bis zu|rund **€ Z**." (Zahlen fett). **Formulierungsregel:** ein Höchstwert heisst „bis zu
€", ein geschätzter Wert „rund €", nie beides.

**Modellfeld** `storage.paybackWithoutPeaksYears` (+ `paybackWithoutPeaksBeyondHorizon`):
Nettoinvestition ÷ Ersparnis allein aus günstigem Laden, mit derselben Funktion wie die Rückzahlzeit
der Hauptzahl (`amortizationYearsOf`); nur gesetzt, wenn die Spitzenersparnis enthalten ist und das
Laden etwas bringt.

**Offen:** Bestandsspeicher (wohin dessen Spitzenersparnis gehört);
Privat; Liefertarif unbekannt im Teiljahr (keine Jahresbasis) und Liefertarif unbekannt ohne Speicher,
der sich rechnet (keine Ersparnis, die als grosse Zahl taugt); Teiljahr ohne Jahresszenario (keine
Jahreskosten je Weg vorhanden).

---

## D9 — Baustein 7: „Annahmen und Datengrundlage" ausbauen

Bestandsaufnahme Q4: das bestehende Kapitel hat 168 Code-Zeilen, eine zweispaltige Tabelle mit 4–8
gesetzten Feldern — **keine** der drei Strukturen, die der Urbanz-Anhang zeigt.

**Zu ergänzen, alle drei aus dem Urbanz-Anhang „Methodik im Detail" übernommen:**
1. **Datenquellen-Tabelle** — Quelle, was daraus verwendet wurde, Zeitraum/Stand. Braucht
   `LoadProfile.source` tatsächlich zu lesen (heute laut Bestandsaufnahme nicht einmal angefasst).
2. **Tarifkomponenten-Tabelle** — heute 3 von 13 Tarifgrössen mit Wert; auf alle erfassten
   auszuweiten.
3. **Berechnungsmethodik je Kennzahl** — ein Satz pro Kennzahl, welche Formel/Annahme dahintersteht.

**`customer.address`** — falls das Deckblatt eine Anschrift tragen soll (wie im Urbanz-PDF), fehlt
dafür heute jedes Feld (§3.6). `[OFFEN]`, ob das für den Kalkulator-Report gewünscht ist oder eine
B23-D4-artige reine Druckfeld-Lösung analog übernommen wird.

### D9 Nachtrag umgesetzt (22.09.2026) — das Inhaltsverzeichnis führt Unterpunkte für JEDES Kapitel, das welche hat

Drei Dinge, unabhängig voneinander:

**1 — „Unser Vorschlag" steht jetzt VOR „Methodik & Vorbehalte".** Ein Vorschlag ist eine Aussage an
den Kunden; Methodik und Schlusskapitel sind der Apparat dahinter. Agenda und Seitenzahlen ergeben
sich aus der Reihenfolge selbst — es ist keine Zahl von Hand gesetzt.

**2 — „Ihr Lastgang" trägt unter dem Diagramm drei Kennzahlen** (`load.ts`): Gesamtverbrauch über
den Zeitraum, Ø Tagesverbrauch, Lastfaktor. Alle drei aus Zahlen, die das Dokument ohnehin führt —
**keine neue Datenquelle**. ⚠ Die Spitzenleistung wird aus `current.annualPeakKw` WIEDERVERWENDET,
derselben Zahl, die das Kapitel „Voraussetzungen" als „Höchste gemessene Verbrauchsspitze" ausweist;
zwei getrennt gebildete Maxima derselben Kurve könnten im selben Dokument auseinanderlaufen, und
eine davon trägt den Leistungspreis. ⚠ Gezählt wird NUR der Bezug (`gridPowerKw > 0`) — netto
gerechnet stünde eine Netto-Menge neben einer Bezugs-Spitze. ⚠ Der Erklärsatz gibt die DEFINITION
des Lastfaktors (spitzig vs. gleichmässig) und ordnet den konkreten Kunden ausdrücklich nicht ein.

**3 — die Unterpunkte des Inhaltsverzeichnisses kommen aus einer gemeinsamen Struktur**
(`ChapterSubsections`, `content.ts`). `buildReportAgenda` kennt keinen Kapitelnamen mehr: ein
Kapitel MELDET seine Unterabschnitte, und die Liste ist dieselbe, aus der das Kapitel sie rendert —
`METHODOLOGY_ITEMS` für die Methodik, `basisSubsections(chapter)` fürs Schlusskapitel. Damit ist die
Fehlerklasse geschlossen, an der die Berechnungsmethodik schon einmal auseinandergelaufen ist: zwei
Orte, die synchron bleiben mussten.

⚠ Was daraus für jeden Umbau folgt:

**(a) Ein bedingter Abschnitt taucht im Verzeichnis genau dann auf, wenn er gerendert wird** — die
Bedingung wird nicht zweitformuliert, sondern am gebauten Kapitel abgelesen (`chapter.pvOutage`,
`chapter.methodPerMetric.length`). Betroffen sind vier: Datenqualität, Blocker-Befund, PV-Befund und
die Berechnungsmethodik.

**(b) Das Schlusskapitel wird seit diesem Schritt EINMAL je Durchlauf gebaut** (`ReportDocument`)
und an Agenda UND Kapitel gereicht. `selectedNotice` ist damit entfallen: die Auswahl (Baukasten C)
greift bereits im Kontext, ein zweiter Weg über die Registry wäre eine zweite Antwort auf dieselbe
Frage gewesen — und nur einer der beiden hätte das Verzeichnis gespeist.

**(c) Ein Agenda-Unterpunkt verlangt eine Überschrift im Kapitel.** Für die Herkunft der Tarifsätze
gab es keine; sie hat deshalb eine bekommen (`BASIS_HEADING.tariffSource`), und die Sätze darunter
beginnen dafür nicht mehr mit „Tarifsätze:". Der Bildschirmweg (`tariff-source-note.tsx`) behält
sein Präfix — er hat keine Überschrift.

**(d) Unterpunkte tragen weiterhin KEINE Seitenzahl** (`level: 2`, `page-numbers.ts` Aufbau C). Die
Agenda passt mit acht weiteren Einträgen weiter auf eine Seite; am erzeugten PDF gemessen (18
Seiten, beide Durchläufe messen dasselbe).

**Demo-Vorbehalt (24.09.2026):** Bildschirm-Report und Druck-Deckblatt zeigen „Demo-Berechnung mit Beispieldaten …" nur noch bei `origin === 'demo'` (`components/report/demo-disclaimer.tsx`, dieselbe Bedingung wie `reportDisclaimer` im PDF); der öffentliche Rechner reicht `'client'` durch und zeigt ihn deshalb nie.

---

## D10 — Baustein 8: Der Baukasten selbst

Das bestehende Substrat dafür ist bereits da und richtig gewählt: `apps/website/lib/pdf-report/
statement.ts` trennt bereits sauber **was** eine Aussage sagt (fachlicher Inhalt) von **wie** sie
aussieht (`document.tsx`-Renderer) — genau die Trennung, die „vorqualifizierte Aussage-Bausteine"
(Delta-KI §5.3) braucht. Heute: acht Typen, sieben Kapitel-Module, zwei Schalter.

**Der Ausbau, den dieses Delta beauftragt:** jede Zeile der Konditional-Matrix (D4) plus die drei
neuen Kapitel-Ergänzungen (D9) werden als eigene, typisierte Bausteine in diesem bestehenden System
angelegt — kein neues Typsystem daneben. Die Auswahl/Reihenfolge-Freiheit aus Delta-KI §5.1 (durch
eine KI-Schicht) baut auf diesem erweiterten Katalog auf; **dieses Delta liefert den Katalog, nicht
die Auswahl-Schicht selbst** — das ist ein eigener, nachgelagerter Baustein, sobald der Katalog
ausreichend gross ist, um eine Auswahl überhaupt sinnvoll zu machen.

**NICHT-TUN:** keine freie Erfindung neuer Grafik-Arten durch die KI (Delta-KI §5.1, ausdrücklich
ausgeschlossen) — jeder Baustein ist vorab von einem Menschen definiert und geprüft.

---

## D11 — Baustein 9: Archivierung

Delta-KI §5.2 verlangt bereits: der ausgelieferte Report wird **vollständig** archiviert (Struktur
und Text, nicht nur Zahlen). Bestandsaufnahme §10.7: `platform.analyses` hat dafür **keine Spalte**.

**Zu bauen:** eine neue Spalte (z. B. `rendered_report jsonb` oder vergleichbar) an
`platform.analyses`, die den tatsächlich zusammengesetzten Baukasten-Output hält — **kopiert, nicht
verlinkt**, denselben bestehenden Regeln folgend, die für diese Tabelle bereits gelten (nie
nachrechnen, keine Fremdschlüssel auf veränderliche Konfiguration, enge Append-only-Ausnahme,
`CLAUDE.md`).

**Neue Abhängigkeit aus D12, `[OFFEN]`:** Das Rendering läuft laut D12 im Browser des Admins über
`apps/website` — einer App ganz ohne Anmeldung. Die eigentliche Archiv-Schreibung nach
`platform.analyses` (verlangt `is_admin()`, §10.7) kann dort also nicht direkt passieren. Zwei Wege,
hier nicht entschieden: (a) `apps/website` reicht den fertigen Output an eine `apps/web`-Aktion
zurück, die schreibt, oder (b) die Archivierung bleibt vorerst aus, bis dieser Rückweg feststeht.
Bei D11 selbst zu klären, nicht vorab.

---

## D12 — Baustein 10: Der Weg vom Wizard zum Report

**Korrigiert gegenüber der ersten Fassung dieses Abschnitts** (die (a) serverseitig in `apps/web`
empfahl — das war zu kurz gedacht, s. u.).

Bestandsaufnahme §10.4: **keiner** der gebauten Report-Bausteine ist von der Wizard-Seite aus
erreichbar. Zusätzlich geprüft (16.09.2026): `chart-capture.ts`/`chart-raster.ts` brauchen
strukturell einen echten Browser — echtes Layout (`getBoundingClientRect`), `ResizeObserver`, Canvas,
echte CSS-Auflösung, ein Frame-Takt. jsdom scheidet aus (5 unabhängige Fehlerstellen, teils still —
unbemaltes Bild statt Fehler). Ein Headless-Browser (Playwright/Puppeteer) ist **nirgends im Repo**
vorhanden. **Beide** serverseitigen Optionen — (a) direkt in `apps/web`, (b) HTTP-Aufruf an eine neue
`apps/website`-Route — bräuchten denselben Headless-Browser als neue Abhängigkeit; (b) zusätzlich den
**ersten** Programm-Aufrufweg zwischen den Apps überhaupt (heute: 0 — bewusst so, `next.config.mjs`:
„die zwei Apps einander nie importieren") und eine neue Vertrauensgrenze ohne bestehendes
Auth-Muster.

**Entscheidung `[ANNAHME]`, ersetzt die vorige Empfehlung:** die PDF-Erzeugung bleibt, wo sie heute
schon funktioniert — im Browser. Nicht im Kunden-, sondern im **Admin**-Browser: `apps/web` bindet
`apps/website` bereits produktiv per `<iframe>` ein (drei Stellen). Neue Infrastruktur, minimal:

1. **Neue, kurzlebige Tabelle** (Arbeitstitel `platform.report_render_requests`) — nicht
   `platform.analyses` (das ist bewusst ein Archiv betreuter, dauerhafter Analysen, B14-1; ein
   Zwischenspeicher für jeden Rechnerlauf unterliefe genau den Zweck, für den es gebaut wurde, s. auch
   D11). Zufalls-`id`, `created_by`, `expires_at` (Stunden, nicht dauerhaft), Referenz auf das bereits
   berechnete `AnalysisResult` + die Ursprungsdatei-Referenz (für `loadProfile`).
2. **Geschrieben von `apps/web`** (authentifiziert, admin-seitige Aktion), sobald
   `runAnalysisFromMeteringPointDraft` (D3) gelaufen ist.
3. **Gelesen von `apps/website`** über eine neue, bewusst schmale SECURITY-DEFINER-Funktion — nur
   nicht abgelaufene, exakt passende IDs, kein allgemeiner `anon`-Zugriff auf `platform`.
4. **Neue Route in `apps/website`** (`apps/website` hat heute 0 Route-Dateien, nur vier Seiten) —
   nimmt die Request-ID, baut `PdfReportInput` über die bereits produktiven, vom Prüfstand
   verwendeten Ableitungsfunktionen (`derive.ts`), ruft die **bestehende, unveränderte**
   `downloadReportPdf`-Kette auf.

**Bewusste Einschränkung dieses Bausteins:** trägt nur, was D3 heute rechnen kann — Tarif+Lastgang,
Bestandsbatterie, PV-Upload. Bei PVGIS-geschätzter PV ist der Lastgang aus der Ursprungsdatei allein
nicht rekonstruierbar (dieselbe Grenze wie in D3, hier nur an einer zweiten Stelle sichtbar) — dieser
Fall bleibt gesperrt, bis PVGIS-zur-Rechenzeit (D3, vertagt) steht.

---

## D13 — Rollup: MVP-Scope-Entscheidung `[ANNAHME]`

Die Rollup-Frage (mehrere Zählpunkte → ein Report, Fahrplan §2.4) ist strukturell offen und wird von
keiner der sieben Bestandsaufnahme-Fragen berührt — sie würde diesen Baukasten aber erheblich
verkomplizieren, wenn sie mitgelöst werden müsste.

**Empfehlung:** dieses Delta baut den Report-Baukasten für den **Ein-Zählpunkt-Fall**. Ein Projekt
mit mehreren Zählpunkten bekommt vorerst **keinen** zusammengeführten Report (expliziter Blocker/
Hinweis im Admin-Bereich), bis die Rollup-Schicht ein eigenes, separates Thema wird. Das entspricht
dem Urbanz-Fall (ein Zählpunkt) und verhindert, dass der Report-Baukasten an einer Frage hängt, die
nichts mit ihm selbst zu tun hat.

---

## D14 — Cutover: Zeitpunkt `[ANNAHME]`

`REACT_PDF_REPORT_ENABLED` bleibt AUS, bis mindestens D4–D8 gebaut sind. Der heute abschaltbare Weg
ist inhaltlich dünner als das Urbanz-Referenzbild (§2.3: das produktive Artefakt hat nicht einmal
Inhaltsverzeichnis oder „Seite X von Y") — ihn jetzt einzuschalten hiesse, Kunden ein Dokument zu
zeigen, das die in diesem Gespräch festgelegten Anforderungen (Konditionalität, Ein-Spanne-Regel)
noch nicht erfüllt.

**Zusätzliches Risiko, zu berücksichtigen, nicht in diesem Delta zu lösen:** `apps/website` hat
**0 Testdateien und kein `test`-Skript** (§10.5). Neue Engine-Bausteine (D5, D6) entstehen in
`packages/engine` und bekommen dort reguläre Tests; für die **Rendering**-Seite in `apps/website`
bleibt das Testfundament schwach — bei den CC-Prompts zu D4/D8 mindestens die neu entstehenden
Bausteine mit dem esbuild+react-dom/server-Harness (bereits als zulässiger Weg etabliert) abdecken.

---

## D15 — Design/McKinsey-Optik

Eigener, späterer Baustein — orthogonal zu diesem Delta. Sobald der Contract/Baukasten (D3–D10)
steht, ist eine reine Layout-/Farb-/Typografie-Iteration auf dem bestehenden react-pdf-Dokument
möglich, ohne dass dieses Delta dafür etwas vorwegnehmen müsste. Referenz für den späteren
CC-Prompt: `Urbanz_Wirtschaftlichkeitsanalyse_V2.pdf` als Zielbild für Blockstruktur, Farbgebung,
Kopf-/Fusszeilen.

---

## Baureihenfolge, empfohlen

1. **D3 — Engine-Einstiegspunkt.** Alles andere braucht ihn.
2. **D12 — Weg Wizard → Report** (neue kurzlebige Tabelle + schmaler Lesezugriff + neue
   `apps/website`-Route; Rendering bleibt im Admin-Browser — s. korrigierte Fassung).
3. **D8 — Ein-Spanne-Regel** als Contract-Konvention, bevor neue Bausteine entstehen, die sie sonst
   erneut verletzen könnten.
4. **D4 + D10 — Konditional-Matrix und Baukasten-Ausbau**, die eigentliche Arbeit von Teil 3.
5. **D5, D6 — die zwei neuen Engine-Bausteine** (PV-Anomalie, Jahres-Hochrechnung), parallel zu 4
   möglich, da sie eigenständige Engine-Funktionen sind.
6. **D9 — Annahmen-Kapitel ausbauen.**
7. **D11 — Archivierung.**
8. **D7 — Kostenvergleich-Scope**, erst nachdem die Entscheidung `[MARTIN]`/`[OFFEN]` gefallen ist.
9. **D14 — Cutover**, D15 — Design: danach, nicht Teil des Kern-Baus.

---

## Gesammelt: `[MARTIN]` / `[OFFEN]` / `[ANNAHME]`

| # | Punkt | Baustein | Typ |
|---|---|---|---|
| 1 | ~~Erfasst die Rechnung-Station künftig `netzbetreiber`?~~ | D3 | **gelöst** (PR #249) |
| 2 | ~~Wer setzt `billingModel`?~~ | D3 | **gelöst** — Standard `monthly_max_sum` + Override |
| 3 | Schwelle für „lange Nahe-Null-Strecke" (PV-Ausfall) | D5 | `[MARTIN]` |
| 4 | Drei-Balken- vs. Fünf-Balken-Kostenvergleich; Verhältnis zum Monitor-Produkt; LP-Optimum-Validierung | D7 | `[MARTIN]` `[OFFEN]` |
| 5 | Rückweg für die Archivierung (`apps/website` → `platform.analyses` ohne eigene Anmeldung) | D11/D12 | `[OFFEN]` |
| 6 | Anschrift auf dem Deckblatt — gewünscht? | D9 | `[OFFEN]` |
| 7 | Rollup-Scope: MVP nur Ein-Zählpunkt-Report | D13 | `[ANNAHME]`, zu bestätigen |
| 8 | Cutover-Zeitpunkt: nach D4–D8 | D14 | `[ANNAHME]`, zu bestätigen |

### Nachtrag Wirtschaftlichkeit (07.10.2026) — Steuerblock mit der Ersparnis der Überschrift

Im Kapitel „Empfehlung und Wirtschaftlichkeit" rechnet der Block „Steuerliche Wirkung" mit derselben Jahres-Ersparnis wie die Zeilen darüber (`headlineStorageOf`); steht das Jahreskapitel im Report, läuft dafür `calculateRoi` der Engine mit dieser Ersparnis (`taxEffectOf`, `headline-storage.ts`), sonst bleibt `entry.taxEffect` unverändert. Vorher stand dort die lineare Ersparnis und damit eine Amortisation nach Steuern, die besser war als die Zahl der Überschrift.

### Nachtrag Wirtschaftlichkeit (07.10.2026) — Beschriftung Steuerersparnis, Hinweiszeile unter der Gerätetabelle

Die Zeile „Abschreibung über N Jahre" heisst „Steuerersparnis durch Abschreibung, über N Jahre". Keine Zahl geändert. Die Hinweiszeile unter der Gerätetabelle gilt seit E2 nur noch für Ergebnisse vor Fassung 17 — s. „Speichergrösse und Gerätewahl" unten.

### Nachtrag Gesamtmaßnahme (07.10.2026) — gleiche Schriftgrösse

„Speicher allein“ und „Gesamtmaßnahme“ erscheinen auf der Vorderseite (eine gemeinsame, in die Box passende Grösse) und im Kapitel „Empfehlung und Wirtschaftlichkeit“ (15 pt fett, untereinander) gleich gross; reines Layout, keine Zahl und kein Text geändert.

### Nachtrag IFB-Wirkung (07.10.2026)

Im Steuerblock nennt der Wert der Zeile „Investitionsfreibetrag, einmalig" zusätzlich, um wie viele Jahre der IFB die Amortisation nach Steuern verkürzt („€ 1.016 · Amortisation 0,6 Jahre kürzer"); ist die Nach-Steuer-Amortisation länger als die vor Steuern, erklärt der Hinweistext darunter den Grund samt Verkürzung. Reine Darstellung auf Basis eines zweiten `calculateRoi`-Laufs ohne IFB, keine Engine-Änderung.

### Nachtrag Gesamtmaßnahme (07.10.2026) — immer in Jahren

Die Amortisation der Gesamtmaßnahme steht an allen drei Orten (Vorderseite, Kapitel „Empfehlung und Wirtschaftlichkeit", Zeile in „Was der empfohlene Speicher zusätzlich bringt") immer in Jahren mit einer Nachkommastelle („ca. 1,1 Jahre"; „ca. 1 Jahr"; „ca. 2 Jahre"; Untergrenze „ca. 0,1 Jahre"), damit sie mit „Speicher allein" vergleichbar ist; Berechnung und Anzeigebedingungen wie im Nachtrag „Gesamt-Amortisation".

### „Speichergrösse und Gerätewahl" (08.10.2026, E2) — eine Jahresbasis für Empfehlung und Gerätevergleich

**Regel (bindend):** Steht das Jahreskapitel (`annualBasisApplies`, `shared/annual-scenario.ts` — dieselbe Bedingung im Report und im Wizard-Lauf), stehen Reihung, Empfehlung und jede Zahl je Gerät auf dieser Seite auf der Jahres-Ersparnis des Jahreslaufs: Kurve (Punkte und Raute „Bestes Gerät"), Tabelle samt „Abstand zur Empfehlung", Zählzeile „davon N wirtschaftlich" und der Satz „Amortisation nach Steuern". Ohne Jahreskapitel bleibt alles linear wie zuvor.

**Rechnung:** Der Jahreslauf (`buildAnnualScenario`) rechnet den ganzen freigegebenen Katalog auf dem gefüllten Jahr; sein Rang 1 (Regel `netSavingOverHorizon`, unverändert) ist die Empfehlung. Der Messzeitraum-Lauf rechnet dieselben Geräte und übernimmt nur diese Reihung (`computeAnalysis(…, { ranking })`) — Weg 4, Rückblick-Obergrenze, Tag im Detail und alle Messzeitraum-Zahlen gehören damit zum empfohlenen Gerät, ohne zweiten Lauf. Je Gerät: Jahres-Ersparnis = gerundeter Energie- plus gerundeter Leistungs-Anteil (`annualScenario.devices`, wie `controlEur + peakEur` der Hauptzahl); Investition und Förderung aus dem Messzeitraum-Eintrag, Amortisation, Netto und Steuerwirkung über `calculateRoi` (`annualRoiOf`, `headline-storage.ts`). Die Tabelle folgt der Reihung des Jahreslaufs (ungerundete Netto-Werte); bei Geräten, die weniger als ~10 € auseinanderliegen, kann die gerundete Anzeige davon abweichen.

**Hinweiszeile „einheitlich linear hochgerechnet" (#445):** entfällt mit Jahresreihung. Sie steht nur noch bei einem Ergebnis vor Fassung 17 (Jahreskapitel ohne `devices`) — eine gespeicherte Render-Anfrage wird beim Öffnen neu gerendert, nicht neu gerechnet.

**Markierung je Gerät (PR G, 08.10.2026):** Im Jahresfall trägt jede Tabellenzeile eines Geräts, dessen Leistung die Kappung begrenzt (Engine-Hinweis `power_limited`), unter dem Namen „Leistung begrenzt"; der Absatz über der Tabelle erklärt: das Gerät hält die für es berechnete Schwelle, könnte mit mehr Leistung aber tiefer kappen. Kein Filter — die Empfehlung bleibt Rang 1 nach Netto.

**Nicht geändert:** die Schwellensuche (niedrigste haltbare Kappschwelle je Periode). Offener Engine-Befund aus der Bestandsaufnahme: ein leistungsstärkeres Gerät gleicher Kapazität kappt dadurch tiefer und verliert mehr Energie-Anteil, als es an Leistungs-Anteil gewinnt.

### Nachtrag Bestands-PV nur im Netzbezug (13.10.2026) — Texte hinter `gridProfileContainsPv`

`gridProfileContainsPv` (`shared/metering-point-draft.ts`) ist genau dann `true`, wenn die PV-Anlage als bestehend erfasst ist, der Lastgang hochgeladen ist und nur Bezug trägt (`pv_already_in_grid_profile`) und weder gemessene Einspeisung noch eine Erzeugungsreihe (geschätzt oder hochgeladen) vorliegt. Gesetzt im Wizard-Lauf, über `report_input_meta` an den Report gereicht. Nur dann gilt: „Ihr Netzbezug heute" / „Höchste gemessene Bezugsspitze", „Ihr Netzbezug in Zahlen" (Lastfaktor auf den Netzbezug), Zeile „Ihre PV-Anlage" mit „bestehend; Leistung und Einspeisung nicht erfasst" (bzw. „{kWp} kWp, bestehend; Einspeisung nicht erfasst") — bewusst kurz, damit Beschriftung und Wert je einzeilig bleiben; die Erklärung „nur über den geringeren Netzbezug enthalten" steht in Zusammenfassung und Datenqualität, Kopfzahl „Ihre Stromkosten heute (Netzbezug)", ein eigener PV-Satz der Zusammenfassung ohne Aussage zum Tarifwechsel, Einspeisevergütung „nicht verwendet (keine Einspeisedaten)" und ein ausgetauschter Einspeisungs-Satz in der Methodik. Keine Zahl ändert sich; ohne den Schalter bleibt jeder Report bitgleich. Snapshot: `gewerbe-bestand-pv-nur-bezug-wien`.

### Nachtrag Kapitel „Ihre geplante PV-Anlage": Förderung, Steuer, eigener Vertrag (23.12.2026)

Mit eingetragener PV-Förderung stehen unter „Investition PV-Anlage" die Zeilen „Förderung PV-Anlage" und „Investition nach Förderung" (ganze Euro, Netto = gezeigte Investition − gezeigte Förderung, `shownPvInvestmentOf`); die Amortisation heisst dann „… nach Förderung", auf der Vorderseite „Investition nach Förderung" und im Vorschlag „amortisiert sie sich nach Förderung nach …". Mit PV-Steuerangaben folgt der Block „Steuerliche Wirkung der PV-Anlage (Richtwert)" — Zeilen und Hinweis aus `taxEffectLines`/`taxEffectNoteOf` wie beim Speicher; die Steuer steht nie auf Vorderseite, Zusammenfassung oder Vorschlag. Annahmen-Tabelle: „Förderung PV-Anlage", „Abschreibungsdauer PV-Anlage" (und dann „Abschreibungsdauer Speicher"). Ist nur für die PV eine Steuerwirkung gerechnet, heisst der Punkt im Empfehlungskapitel „Speicher ohne Steuervorteil gerechnet". **Eigener Vertrag:** die grosse Zahl ist der Wert zum neuen Vertragspreis (Summenzeile darunter), die heutigen Werte stehen als Zeilen „… zum heutigen Preis". Der Weg „Speicher im Festpreis" heisst dort „Ihr eigener Vertrag zum neuen Preis, mit Speicher" (`comparisonStorageWayLabel`, Vorderseite, Wege-Kapitel, Jahreskapitel).


**Seitenumbruch mit Steuerblock (Revision 23.12.2026, `document.tsx`):** Trägt „Ihre geplante PV-Anlage" einen Steuerblock, stehen Monatsdiagramm, Bildunterschrift und „Einordnung" als ein Block — passt er nicht mehr, beginnt die zweite Seite beim Diagramm statt beim Kasten allein. Trägt „Empfehlung und Wirtschaftlichkeit" einen Steuerblock und besteht die Ladesteuerungs-Aussage nur aus Titel und Satz (Festpreis-Fall), steht sie als Absatz vor dem Kasten „Hinweis zu diesem Gerät" und bricht mit ihm gemeinsam um. Ohne Steuerblock ist der Umbruch unverändert. Fehlt dem Speicher nur die Abschreibungsdauer, sagt der Punkt „Speicher ohne Steuervorteil gerechnet" das (bei PV-Steuer erkennbar); sonst sagt „Ohne Steuervorteil gerechnet" im Gewerbe neutral, dass kein Steuervorteil enthalten ist (nicht mehr „nicht angegeben" — das Ergebnis unterscheidet „nichts eingetragen" nicht von „nur die Dauer fehlt").

### Kurzfassung für den Kunden (23.12.2026)

Eigenes PDF neben dem vollen Report, 1–2 Seiten A4, für einen Leser ohne Fachwissen. Knopf „Kurzfassung für den Kunden (PDF)" auf der Report-Seite (`/report/[requestId]`), Datei `coolin-kurzfassung-JJJJ-MM-TT.pdf`; läuft auch für gespeicherte Übergaben. Der volle Report ist unverändert.

**Keine zweite Rechnung.** Modell `pdf-report/customer-brief.ts` liest auf dem Eingang nach `reportInputForDisplay` nur `buildExecutiveSummary` (geplante PV, Speicher, Stufen, Wege, Tagesspitzen), die Steuerwirkung der Hauptmaßnahme (PV: `plannedPvYearOf`, Speicher: `taxEffectOf`) und `buildOutlookModel`. Fehlt eine Zahl, fällt ihr Block weg. Texte: `customer-brief-copy.ts`; Dokument und Seitenaufteilung: `customer-brief-document.tsx`; Erzeugung: `customer-brief-render.tsx` (nur dynamisch importiert, `download.ts`).

**Genau eine Hauptaussage**, in dieser Reihenfolge: (1) geplante PV als Hauptmaßnahme — mit Investition die Rückzahlzeit, sonst der Jahreswert; (2) Speicher — Rückzahlzeit, „frühestens" bei Spitzenersparnis (Höchstwert); bringt der Tarifwechsel (Stufe „ohne Anschaffung" als Jahreswert, also nicht in der einfacheren Fassung) mindestens so viel wie der Speicher, ist der Kasten geteilt: links die Gesamtersparnis der Vorderseite (`header.savingPerYearEur`) mit „davon rund … ohne Investition, nur durch den Tarif", rechts die Rückzahlzeit des Speichers, beide Zahlen in derselben Grösse (höchstens 58 pt, einzeilig); die Kacheln heissen dann „Der Speicher kostet einmalig"/„Der Speicher spart davon …", der Rückfluss „So kommt das Geld für den Speicher zurück"; (3) Tarif ohne Anschaffung mit positiver Ersparnis — Betrag „ohne Investition" und „Sie wechseln nur den Tarif." (Bestandsspeicher: „… und nutzen Ihren Speicher besser."), über N Tage bei Basis `measured`, keine Kacheln; (4) keine Ersparnis — ohne Zahl, bei unbekanntem Tarif mit diesem Grund.

**Seite 1:** Hauptaussage, Kacheln Investition/Ersparnis (der Gerätename steht vollständig unter „Speicher mit … kWh", beide Kacheln gleich hoch), „So kommt Ihr Geld zurück" (kumuliert −Investition + Jahr × Ersparnis bis zum Horizont, bei längerer Rückzahlzeit bis aufgerundete Jahre + 2, über 20 Jahre kein Diagramm; der Endwert am Horizont ist das Netto des Reports), „Ihre Stromkosten pro Jahr" (PV; Tarif; Speicher mit Tarifwechsel als Jahreswert: „Heute" bzw. „Neuer Vertragspreis" und „Mit passendem Tarif" = der Weg ohne Speicher, auf den sich die Stufe bezieht — die Differenz ist auf 1 € der Tarifanteil im Ring, sonst entfällt der Block), die Zeile „Dazu der Tarifwechsel …" — als grüne Kachel, wenn der Tarifwechsel mindestens so viel bringt wie die Hauptmaßnahme (Beträge über N Tage und pro Jahr nie addiert); sie entfällt im geteilten Kasten. **Seite 2:** Stromspitzen (Pflicht; mit Kappschwelle rot über der Linie), im Fall Speicher der Ring „Woher Ihre Ersparnis kommt" in einem Kasten über die volle Breite, „Und ein Batteriespeicher?" (Fall PV, mit Ring „Wer spart wie viel?"; rechnet sich kein Speicher, ein Satz), Preisszenarien (nur gewählt und rechenbar), Förderung und Steuer (nur mit Investition; Privat ohne Steuer; ist weder Förderung noch Steuerwirkung eingetragen, ein schmaler Kasten „Förderung und Steuer" bzw. bei Privat „Förderung" mit einem Satz; eine einzelne Karte steht über die volle Breite). Passt alles auf eine Seite — immer, wenn für Seite 2 nur die Stromspitzen blieben —, hat das PDF eine Seite; reicht der Platz nicht, werden Abstände und Diagramme kleiner (Stromspitzen nie unter 105 pt, Schrift nie unter 9 pt). Bleibt ausser im Fall PV Platz frei, wachsen der Rückfluss (bis 190 pt), die Stromspitzen (bis 180 pt), die Zeilen der Stromkosten und zuletzt die Abstände; bei zwei Seiten endet keine unter zwei Dritteln (geschätzt, im Test geprüft).

**Ring im Fall PV:** Solaranlage, Speicher und Tarif überschneiden sich nicht — der PV-Wert ist „heute" ohne gegen mit PV (ohne Speicher), Tarif und Speicher sind auf dem Lastgang nach der PV gerechnet. Steht der PV-Wert nicht zum selben Preis wie der Bezug der Tarifersparnis (eigener Vertrag ohne Wert zum Vertragspreis), entfällt der Ring. Die Summe in der Ringmitte ist die einzige Summe der Kurzfassung und nie die Hauptaussage.

**Zahlen:** ab 1.000 € auf Hunderter, darunter auf Zehner, mit „rund"/„bis zu"; Investition und Förderung auf den Euro; Jahre mit einer Nachkommastelle („1 Jahr"). In Diagrammen (Balken, Ringlegende, Rückfluss) stehen gerundete Beträge ohne „rund" — die Fussnote nennt „gerundet". Die Fussnote nennt die Anzeigebasis aus `displayedPriceLabel`; bei Privat ohne „vor Steuern".

**Förderhinweis (Revision 23.12.2026):** optionales Feld „Hinweis zur Förderung für den Kunden" in „Annahmen für die Wirtschaftlichkeit" (Gewerbe und Privat, höchstens 120 Zeichen, einzeilig, Entwurfsschlüssel `subsidyNote`, nur der Mensch setzt ihn). Er reist als Wert in `report_input_meta.subsidyNote` und steht NUR in der Kurzfassung, wörtlich, ein fehlender Schlusspunkt wird ergänzt: Förderkarte „noch offen" → Hinweis + „Noch nicht eingerechnet."; mit eingetragener Förderung → „Ist schon eingerechnet." + Hinweis; schmaler Kasten → Hinweis vor dem Standardtext. Ungültig oder fehlend (ältere Übergaben) = kein Hinweis.

**Revision Gesamtrechnung (23.12.2026) — ersetzt bei einer Anschaffung die Seitenaufteilung oben, den Block „Förderung und Steuer" und den Kasten „Und ein Batteriespeicher?" im Fall PV mit Investition.** Gilt für alle Reports; ohne Anschaffung (Tarif, keine Ersparnis, PV ohne Investition) unverändert.
- **Seite 1 und 2 rechnen VOR Förderung und Steuer** (Schritt 1: Investition vor Förderung ÷ Ersparnis), auch Kachel (ohne „nach Förderung"), Rückfluss und Hauptzahl; die Fussnote sagt „vor Förderung und Steuer" (Privat „vor Förderung").
- **Fall beide** (geplante PV mit Investition UND ein Speicher, der sich rechnet): genau drei Seiten. Seite 1 „Zwei Wege, wie Sie Stromkosten sparen", geteilter Kasten (Solaranlage / Batteriespeicher „frühestens", darunter „Zusammen: bis zu … pro Jahr, bezahlt nach …"), Kapitel 1 „Ihre Solaranlage" (Kacheln, Rückfluss, Stromkosten, Tarifzeile bzw. -kachel wie bisher). Seite 2 Kapitel 2 „Ihr Batteriespeicher" (Untertitel nach den Anteilen, ab 70 % „überwiegend"), Kacheln, Stromspitzen, Rückfluss, „Unser Rat" (Speicher braucht länger: „Zuerst die Solaranlage bauen, sie bringt rund neunmal so viel. Den Speicher danach mit echten Messwerten neu prüfen." — Faktor der Ersparnisse als Zahlwort zwei bis zwölf, darüber „ein Vielfaches", unter 1,5 ohne Halbsatz; rechnet er sich ohne Spitzen nicht: „Er rechnet sich nur, wenn er die Spitzen wirklich rechtzeitig abfängt."). Seite 3 Kapitel 3 „Die Gesamtrechnung": Ring (nur Solaranlage und Speicher — der Tarifwechsel ist nie Teil der Gesamtanlage) mit der Tabelle „Bezahlt nach, je nach Strompreis" (nur mit gewähltem Ausblick, sonst Ring über die volle Breite), Schritt-Tabelle, Endergebnis.
- **Schritt-Tabelle** (Spalten je Anlage, bei zwei Anlagen „Gesamtanlage" = Summe der gezeigten, auf den Euro gerundeten Werte): Schritt 1 „Was die Anlage selbst verdient" (Investition vor Förderung, Ersparnis, Speicher „bis zu", Bezahlt nach); Schritt 2 „Danach kommt die Förderung" (eingetragene Beträge mit Minus, „noch offen" ohne Eintrag, Ergebniszeile nur mit Eintrag = Rückzahlzeit des Reports; ohne jeden Eintrag eine Zeile „Förderung, noch nicht eingerechnet"; Förderhinweis `subsidyNote` als Zeile darunter); Schritt 3 „Danach kommt die Steuer" nur, wenn die Steuerwirkung für ALLE Anlagen gerechnet ist (Steuerbonus im 1. Jahr, „Weniger Steuer durch Abschreibung", „Mehr Steuer durch höheren Gewinn" = −Ersparnis × Steuersatz, „Bezahlt nach, mit Steuer" = Report), Basis die Investition nach Förderung; darunter „Stromkosten sind eine Betriebsausgabe. …" und, wenn es länger dauert, „Deshalb dauert es nach Steuer etwas länger.". Sonst im Gewerbe „Die Steuer ist hier nicht eingerechnet.", Privat ohne Schritt 3 und ohne das Wort „Steuer". „pro Jahr" rückt bei Platzmangel klein und grau unter die Beschriftung.
- **Gesamtanlage: eine Quelle**, `combinedPayback` (Engine, §3.9) — die Kurzfassung rechnet nichts selbst. **Endergebnis** = der letzte gerechnete Schritt: „bezahlt nach (frühestens)" bzw. „rechnet sich nicht", „das bleibt Ihnen nach N Jahren(, bis zu)" bzw. „nach N Jahren fehlen noch", Unterzeile „nach Förderung und Steuer" / „nach Steuer, noch ohne Förderung" / „nach Förderung, Steuer nicht eingerechnet" / „vor Förderung und Steuer", „Danach sparen Sie Jahr für Jahr weiter." nur bei Rückzahlung im Zeitraum.
- **Nur Solaranlage** (Speicher fehlt oder rechnet sich nicht): zwei Seiten — Seite 1 Hauptzahl und Kapitel 1, Seite 2 Stromspitzen (der Satz zum Speicher hängt am Text der Stromspitzen), Kapitel 2 „Die Rechnung für Ihre Solaranlage" mit Strompreis, Tabelle mit einer Spalte und Endergebnis. **Nur Speicher:** Aufbau wie bisher, der Förder-/Steuerblock ist durch Tabelle (eine Spalte) und Endergebnis „für Ihren Speicher" ersetzt; zwei Seiten, sonst höchstens drei, keine unter zwei Dritteln.
- **Fussnote der Rechnung:** „Speicher: Höchstwert." (steht auf derselben Seite schon „Rote Spitzen …", entfällt er), Preisfälle „mit Alterung der Anlage, vor Förderung und Steuer" bzw. „mit eingetragener Förderung, vor Steuer" (der Ausblick rechnet nach Förderung), Steuersatz, Freibetrag, Abschreibung je Anlage, „keine Steuerberatung. Gilt, wenn der Betrieb Gewinn macht.".
- **Seitenaufteilung:** Stufen NORMAL → TIGHT → DENSE und 2 pt Sicherheitsabstand nur mit Rechnung; ohne Anschaffung bitgleich. Code: Bausteine `customer-brief-total.tsx`.

**Revision Kostenmodell und neuer Aufbau (29.12.2026) — ersetzt Seitenaufteilung, Kacheln, Kostenbalken, Tarifzeile/-kachel, den Ring „Woher Ihre Ersparnis kommt", „Unser Rat" und den Absatz „Zahlen" oben.** Gilt für alle Reports; der volle Report ist unverändert. Schritt-Tabelle, Endergebnis, `combinedPayback` und Förderhinweis bleiben.
- **Kostenmodell** `pdf-report/report-costs.ts` (`buildReportCosts`, ohne react-pdf, Eingang nach `reportInputForDisplay`): setzt nur zusammen, was im Ergebnis steht. Spitzengebühr P = `annualCosts.demand` (Netz + Abgaben; Quelle wie `buildBase`; ohne `annualCosts` Leistungspreis + EAG aus `current`). **Jahresbasis:** Wasserfall „Heute" (samt P, bei geplanter PV ohne sie) → Neuer Vertragspreis (nur eigener Vertrag, ab 1 €, auch nach oben) → PV-Anlage (auch ohne Preis) → Tarifwechsel → Speicher (nur als Anschaffung; „bis zu", dann heisst der Endwert „bestenfalls") → „Künftig". **Basis `measured`:** Balken über die gemessenen Tage statt Wasserfall, ohne P. **Tarif unbekannt:** keins von beiden, kein Ring. Stammt P aus dem Lastgang NACH der geplanten PV (`peaksAreMeasured` falsch) oder ist sie negativ (Netzentgelt-Stufen), bleibt sie draussen und der Titel sagt „ohne Gebühr für Stromspitzen".
- **Zusammensetzung „heute"** aus `annualCosts.ways.own`, bei geplanter PV plus `plannedPvValue.annualValueComponents`: Energie, Netz, Stromspitzen, Abgaben; Einspeisung als eigene Zeile, nie in einem Teil. Ohne `annualCosts` kein Ring.
- **Invarianten (Test über alle Fälle, 1,50 €):** Stand nach der PV = Bezugsweg + P; Stand nach dem Tarif = günstigster Weg ohne Speicher + P (beim Bestandsspeicher mit ihm); Teile samt Einspeisung = Start.
- **Zahlen:** überall ganze Euro, jede Summe ist die der GEZEIGTEN Zahlen, der Rundungsrest der Zusammensetzung liegt im grössten Teil; Rückzahlzeiten aus ungerundeten Werten. Der Zeitraum ist immer `assumptions.horizonYears`.
- **Seite 1:** Titel, blauer Kasten, Kostenblock, Ring „Ihre Stromkosten heute", „Unser Vorschlag" (höchstens drei Punkte, keine nächsten Schritte). **PV und Speicher:** 3 Seiten (beide Kapitel mit Rückfluss und Stromspitzen; Gesamtrechnung mit Kontakt, bei zu wenig Inhalt mit Rückfluss beider Anlagen auf der Basis des Endergebnisses). **Eine Anschaffung:** 3 Seiten, ohne Steuer, Förderung und Ausblick 2; bliebe eine Seite unter zwei Dritteln, rücken Blöcke in fester Reihenfolge vor. **PV ohne Preis:** 2 Seiten mit „Und ein Speicher?" und „Was noch fehlt". **Nur Tarif, Bestandsspeicher, keine Ersparnis:** 1 Seite. „Ihr Tarif ist schon günstig" steht nur, wenn ein Tarifvergleich gerechnet ist; sonst der Grund.
- **Stromspitzen:** ein Balken je Monat (`monthlyPeaksOf`, aus `peakLoadProfileOf`), Schwelle je Monat aus `monthlyCapsChrono`; ohne Schwelle keine rote Farbe und keine Fussnote dazu, ohne Leistungspreis entfällt der Block.
- **Strompreis-Tabelle** rechnet VOR Förderung und Steuer (`amortizationYearsBeforeSubsidy` im Ausblick-Modell, zusätzliches Feld; der volle Report liest es nicht).
- **Texte:** immer „PV-Anlage", nie „Solaranlage"; Förderung nur für eine von zwei Anlagen steht im Endergebnis („mit Förderung für die PV-Anlage, für den Speicher noch offen, …").

**Prüfung:** `customer-brief.test.ts` über alle Fälle der Vorderseite (eine Hauptaussage, Stromspitzen, 1–2 Seiten = gerendert, Seitenfüllung, Zahlen gleich den ungerundeten des Reports mit Positivkontrolle, kein Fachbegriff, keine überdeckten Beschriftungen im Rückfluss, geteilter Kasten knapp unter/über der Schwelle, Gesamtersparnis und Ringsumme = Vorderseite, Stromkosten-Differenz = Tarifanteil, Tarifbetrag auf Seite 1 nie doppelt, Gerätename vollständig, Privat ohne „Steuer"); Text-Snapshots `*.kurzfassung.txt` in den Report-Snapshots. Code: Modell `customer-brief.ts`, Texte `customer-brief-copy.ts`, Seitenaufteilung `customer-brief-document.tsx`, Diagramme `customer-brief-charts.tsx`, gemeinsame Masse `customer-brief-style.tsx`.

### Nachtrag voller Report: Kostenstände aus dem Kostenmodell, Namen des eigenen Vertrags (29.12.2026)

Gilt für alle Reports. Kein neues Kapitel, keine neue Rechnung: Kostenstände liest der volle Report jetzt aus `buildReportCosts` (`ReportBuildContext.costs`). Ersparnis, Rückzahlzeit, Netto und Steuer sind unverändert.
- **„Kosten mit Speicher pro Jahr" (Wege-Kapitel, Speicher im Festpreis):** Mit Wasserfall samt Spitzengebühr und der Stufe „storage" heissen beide Kostenzeilen „…, mit Spitzengebühr"; die letzte ist der Endstand des Wasserfalls, die erste ergibt sich aus ihr und den zwei gezeigten Teilen (höchstens 1 € neben Kosten ohne Speicher + Gebühr). Sonst heissen sie „…, ohne Spitzengebühr", und die Kappung steht NACH der Summe, ohne abgezogen zu werden. Ein Kunde ganz ohne Leistungspreis bekommt keinen Zusatz.
- **Neuer Vertragspreis:** `contractChangeWithoutPvOf` (`lib/own-contract.ts`) liefert die Änderung OHNE geplante PV, auf den Euro gleich der Stufe „contract". Vorderseite, Zusammenfassung, „Unser Vorschlag" und Bildschirm lesen sie, Bezug „pro Jahr". Fehlt der PV-Wert zu einem der beiden Preise, steht die bisherige Zahl mit „mit der geplanten PV". Das Wege-Kapitel rechnet weiter mit PV und nennt beide Zahlen.
- **Zusammenfassung, linke Kopfzahl** (nur mit geplanter PV in den Kosten und Wasserfall): Start des Wasserfalls, darunter der STAND nach jeder Stufe („Mit …", dann „Dazu …"). Das sind Kostenstände; „Nie eine Summe aus PV, Speicher und Tarif" gilt weiter.
- **Tarifnamen beim eigenen Vertrag** (ersetzt „Ihr eigener Vertrag zum neuen Preis" und den Zusatz „, Ihr eigener Vertrag"): „Ihr Vertrag, heutiger Preis", „Ihr Vertrag, neuer Preis ab TT.MM.JJJJ", „Ihr Vertrag, neuer Preis, mit Speicher"; im Fliesstext „Ihr Vertrag zum neuen Preis". Das Datum kommt aus dem eingetragenen Namen, nur bei genau einem „ab TT.MM.JJJJ". Der Name steht im Original in Zusammenfassung, Wege-Kapitel, „Unser Vorschlag" und Annahmen. Dass die Beträge mit der geplanten PV gerechnet sind, sagt die Überschrift oder der Text der Abbildung. Die Kurzfassung zeigt unter „Neuer Vertragspreis" das Datum statt „kommt von selbst".
- **Speicher im Festpreis (Empfehlung):** Der Satz „Im Festpreis lohnt Laden nach Börsenpreis nicht; …" steht am Ende von „Gegen den günstigsten Weg ohne Speicher gerechnet" statt als eigene Aussage; ersetzt insoweit „Seitenumbruch mit Steuerblock". **Platzregel** (`measureReport`, `fixed-storage-fit.ts`): braucht das Kapitel damit eine Seite mehr und zeigt das Wege-Kapitel den Satz schon, entfällt er hier. **Gemessen wird nur am vollen Dokument** — ein allein gerendertes Kapitel verdarb den gemeinsamen Schrift-Cache (Buchstabe „U", Umbruch mitten im Wort).
- **Prüfung:** `test/report-cost-checks.ts` (Kostenstände gegen das Kostenmodell, Kurzfassung und Ausblick, mit Positivkontrolle), Kontrollwerte `SUMMARY_CONTROLS` und Snapshot `gewerbe-geplante-pv-kappung.eigener-vertrag-datum-geraetehinweise`.

### Nachtrag voller Report: Hinweiskasten, Kosten ohne Spitzengebühr, Diagrammtexte (30.12.2026)

Gilt für alle Reports. Nur Text und Umbruch, keine Zahl ändert sich; Vorderseite, Zusammenfassung und Kurzfassung bleiben.
- **Hinweiskasten der Empfehlung (nur PDF):** Betonsockel und separater Wechselrichter entfallen im Kasten, wenn sie darüber als Kostenzeile stehen; Leistungshinweis und Warnungen bleiben, ohne Rest kein Kasten. Steuerblock, Punkte, Festpreis-Satz und Kasten brechen gemeinsam um, der Kasten steht nie allein. Bildschirm und CSV zeigen weiter alle Hinweise.
- **Kosten ohne Leistungsteil** tragen den Zusatz aus `withoutPeakFeeSuffix` (`report-copy.ts`): „, ohne Spitzengebühr", mit Netzentgelt-Stufen „, ohne Netzentgelt aus Leistung und Stufe", ohne Leistungsteil nichts. Er steht in „Voraussetzungen", im PV-Kapitel, bei Weg 1 und unter dem Wege-Diagramm. Mit geplanter PV nennt Weg 1 „Ohne PV, so wie heute, sind es …" statt „Tatsächlich gezahlt …" und, wenn der Wasserfall die Spitzengebühr enthält, dessen Startwert.
- **Kostenverlauf:** Die Unterschrift sagt, dass nur steht, was der Speicher ändert — gestrichelt der Leistungspreis, durchgezogen ab der Investition (mit Förderung „nach Förderung").
- **Tagesbild:** Im Modus `measured_peaks` heisst der Tag „Beispiel für eine abgefangene Spitze", weil die Engine ihn aus dem Lastgang nach PV-Abzug wählt. Achse alle drei vollen Stunden Ortszeit, auf schmalem Bildschirm alle sechs.
- **Prüfung:** `deviceNotesError` und `PEAK_FEE_SENTENCES` in den Report-Snapshots; Diagrammtexte in `detail.test.ts`, `ways.test.ts`, `energy-flow-day.test.ts` (die Snapshots rendern ohne Diagramme).

### Bericht (30.12.2026)

Drittes PDF neben Kurzfassung und vollem Report, für alle Reports, höchstens 10 Seiten. **Seit PR 3c vollständig.** Auf `/report/[requestId]` stehen drei Knöpfe: „Kurzfassung (PDF)", „Bericht (PDF)" (`coolin-bericht-JJJJ-MM-TT.pdf`) und „Detailbericht (PDF)" (der volle Report, unverändert). Seitenfolge: Deckblatt, Das Wichtigste, Stromkosten, PV-Anlage, Speicher, Stromtarif, Gesamtrechnung, Ausblick, Annahmen und Grenzen, Schluss.
- **Keine zweite Rechnung:** `customer-report.ts` liest `buildCustomerBrief` und das Kostenmodell auf dem Eingang nach `reportInputForDisplay`. Derselbe Betrag sieht in Kurzfassung und Bericht gleich aus, Summen sind die der gezeigten Zahlen.
- **Aufbau:** Jedes Kapitel ist genau eine Seite. Die Seitenliste (`report.pages`) steht vor dem Rendern fest, das Inhaltsverzeichnis liest sie. Ein neues Kapitel ist ein Eintrag in der Seitenliste und einer in `CHAPTERS` (`customer-report-document.tsx`). Abstände und Diagramme wachsen in Stufen, bis die Seite gefüllt ist (`customerReportPageFill`).
- **„Das Wichtigste auf einer Seite" (immer):** ein Satz, Wasserfall oder Balken der Kurzfassung, die Tabelle „Was Sie zahlen und was Sie bekommen" (nur mit Anschaffung, vor Förderung und Steuer), „Unser Vorschlag"; ohne eigene Kostenseite auch der Ring.
- **„Ihre Stromkosten heute"** (geplante PV oder Speicher, und Kostenteile oder Stromspitzen): Ring, Cent je Kilowattstunde, Tabelle „was Sie damit bezahlen / das senkt", Stromspitzen. Ohne Kostenteile heisst die Seite „Ihre Stromspitzen". Der Verbrauch ist Netzbezug plus Eigenverbrauch der geplanten PV; bei hochgerechnetem Jahr entfällt der Satz, weil der Verbrauch der ergänzten Monate nicht im Ergebnis steht.
- **„Ihre PV-Anlage"** (geplante PV mit Jahreswert): Kacheln der Kurzfassung, eigener PV-Strom und Netzbezug je Monat (höchstens zwölf Säulen, ein doppelter Kalendermonat zählt zusammen), Ersparnis in vier Teilen, Cent je selbst verbrauchter Kilowattstunde, Rückfluss, Kasten zur Schätzung. Beim eigenen Vertrag gilt der Wert zum neuen Vertragspreis.
- **„Ihr Batteriespeicher"** (nur als Anschaffung): Kosten, Ersparnis (Spitzen, Laden, Mehrkosten des Börsenpreis-Tarifs), Rückfluss, Vergleich mit höchstens drei anderen Geräten **vor Förderung**, gereiht nach dem Betrag, der bleibt. Der Vergleich entfällt, wenn die Empfehlung auf Jahreszahlen steht und die Geräte keine tragen (Ergebnisse vor Bündel-Fassung 17).
- **„Ihr Stromtarif"** (ab zwei Wegen ohne Speicher): Balken je Weg, ein Betrag bis 2 € neben einem Stand des Wasserfalls nimmt dessen Wert; Unterschied des Börsenpreises je Monat; „Unser Rat". Bei hochgerechnetem Jahr ist der Unterschied die Summe der gemessenen Monate, nicht der Abstand der Balken.
- **Speicher nur am Börsenpreis** (ohne Speicher wäre ein Festpreis günstiger): Kurzfassung und Bericht sagen „Diese Rechnung gilt nur mit einem Börsenpreis-Tarif.", „Beim Stromvertrag bleiben." entfällt (`needsSpotTariff`, `customer-brief.ts`).
- **„Die Gesamtrechnung"** (eine Anlage: „Die Rechnung"; mit zwei Anlagen, Steuer, Förderung oder Förderhinweis): Schritt-Tabelle und Endergebnis der Kurzfassung, darunter der Rückfluss auf der Basis des Endergebnisses, auch bei einer Anlage.
- **PV-Anlage ohne Preis:** Statt Rückfluss steht „Was darf die Anlage kosten?", der höchste Preis für 6, 8 und 10 Jahre (Ersparnis mal Jahre, vor Förderung und Steuer) und je kWp. Ist daneben ein Speicher angeboten, bekommt auch er sein Kapitel.
- **„Ihr Stromverbrauch"** (Seite 2, wenn weder Kostenteile noch Stromspitzen gezeigt werden): kWh und Säulen je Kalendermonat; bei Standardprofil entfällt der Abschnitt.
- **„Ausblick"** (nur mit dem Baustein `outlook` und einem Modell): die Szenarien aus `outlook-model.ts`, eine Linie je Szenario für alle Anlagen zusammen, Jahre bis zur Rückzahlung je Anlage, Begründungen. Die Spalte „bleibt gleich" nimmt die Zahlen von Seite 2. Tarifwechsel und Förderung sind nicht enthalten. Neues Feld `plantYears` am Modell, keine zweite Rechnung.
- **„Annahmen und Grenzen"** (in jedem Bericht): Tabelle Wert, Größe, Herkunft aus denselben Quellen wie „Tarifkomponenten" des vollen Reports, dazu „Nicht eingerechnet" und „Was Sie dazu wissen sollten". Eine Zeile ohne Wert entfällt.
- **Speicher am Festpreis, Börsenpreis ohne Speicher billiger** (Pfad `fixed`, Kurzfassung und Bericht): Der Tarifwechsel gilt nur ohne Speicher. Wasserfall, Balken und Vorschlag zeigen deshalb Speicher und Festpreis als einen Weg.
- **Gesamtrechnung:** Vor Förderung und Steuer ist der Betrag, der bleibt, die Summe der gezeigten Beträge je Anlage.
- **Wortschatz** wie in der Kurzfassung; Ausnahmen sind „Leistungspreis" in der Tabelle der Kostenteile und der Tarifname unter einem Balken.
- **Prüfung:** `customer-report.test.ts`, `test/customer-report-checks.ts` und die Report-Snapshots (`*.bericht.txt`, Kontrollwerte in `customer-report-controls.ts`).
