// Domain-Contract (§3.1 Eingaben, §3.10 Ausgabe) — geteilt zwischen Engine und beiden UIs.
// Feldnamen sind VERBATIM aus dem Pflichtenheft (inkl. Einheiten-Suffixe) und die
// gemeinsame Übereinkunft; Umbenennen bricht Engine/UI-Verträge und jedes Handover.
export * from './load-profile'
export * from './upload-interval'
export * from './tariff'
export * from './tariff-switch-plan'
export * from './tariff-param-problems'
export * from './demand-charge'
export * from './battery'
export * from './financial'
export * from './simulation'
export * from './analysis-result'
// K3c (23.09.2026): `DEMO_BATTERY_CATALOG` ist KEIN Produktions-Export mehr — er liegt als Prüf- und
// Test-Fixture unter `shared/fixtures` (Prüfroute `/pdf-report-probe` und Tests), damit kein
// Produktionspfad auf erfundene Geräte zurückfallen kann.
// K3a (23.09.2026): die Übersetzung einer `public.battery_catalog`-Zeile in genau diesen
// Engine-Typ — dasselbe Muster wie `grid-tariff-prefill` für die Netzentgelte. Noch NICHT
// verdrahtet; gerechnet wird weiterhin gegen den Platzhalter-Katalog darüber (K3b).
export * from './battery-catalog-loader'
// B14-1: Archivierung der Quelldatei (gzip + SHA-256). Kein Contract-Typ, aber isomorph und von
// Schreibweg (B14-2) wie DB-Gate gebraucht — deshalb hier und nicht in `engine` (Rechenkern).
export * from './archive'
// B14-2: das Analyse-Bündel — EIN Austauschformat für Rechner (Export) und Admin (Upload). Steht
// bewusst neben `archive.ts`: beide Seiten importieren dieselbe Definition, es gibt keine zweite
// Beschreibung desselben Formats.
export * from './analysis-bundle'
// B11: die Tarifsatz-Datenschicht (Vorgabewerte je Netzbetreiber/Netzebene). Liegt hier und nicht
// in `engine`, weil der Rechenkern sie NICHT lesen darf — Konfiguration an den Rändern,
// Determinismus im Kern. Dieselbe Aufteilung wie beim `DEMO_BATTERY_CATALOG`: ein Katalog, den die
// App der Engine als Parameter hineinreicht. Abgesichert durch
// `packages/engine/src/tariff/no-catalog-dependency.test.ts`.
export * from './tariff-catalog'
// Delta 15 (Regeln A und B): das Zeitfenster einer Analyse und seine Untergrenze. Steht hier und
// nicht in `engine`, weil der Rechenkern mit dem Profil rechnet, das er bekommt — WELCHES Profil er
// bekommen darf, entscheiden die Ränder (Upload-Schritt). Dieselbe Aufteilung wie bei `tariff-catalog`.
export * from './analysis-window'
// Delta 4 (B21-3b): die Eingaben des kombinierten Intervallpreises — Netzbetreiber-Tarifzeilen und
// Marktpreis-Reihe. Aus demselben Grund hier wie `tariff-catalog`: der Rechenkern bekommt sie als
// PARAMETER und darf die Datenschicht nicht kennen (Wächter in `engine/src/tariff/`).
export * from './tariff-pricing'
// D6 (17.09.2026): die Jahres-Hochrechnung als Contract — Herkunft der Referenzrate (Teil 1),
// Herkunft der Marktpreise (Teil 2a) und die daraus gebildeten Jahres-Kostenzeilen (Teil 2b).
// Hier und nicht in `engine`/`extractors`, weil `AnalysisResult.annualProjection` sie trägt und
// `shared` die unterste Schicht ist; gerechnet wird unverändert dort, wo es bisher gerechnet wurde.
export * from './annual-projection'
// D6 Teil 3 (22.09.2026): die Wege-Auswahl des Monatsvergleichs (eine Definition, zwei Konsumenten)
// und der Contract des Jahres-Szenarios. Hier aus demselben Grund wie `annual-projection`:
// `AnalysisResult.annualScenario` trägt ihn, und `shared` ist die unterste Schicht.
export * from './tariff-ways'
export * from './annual-scenario'
// „Ihre PV-Anlage" (22.09.2026): der rekonstruierte „ohne PV"-Vergleich. Hier aus demselben Grund
// wie `annual-scenario`: `AnalysisResult.pvValue` trägt ihn, und `shared` ist die unterste Schicht.
export * from './pv-value'
export * from './planned-pv-value'
export * from './battery-entry'
// Delta 16b: das Name/Firma-Gate vor dem Report-Download — Herkunftsschlüssel, Einwilligungszweck
// und die EINE Prüfregel für Formular (Rückmeldung), Server Action (Wahrheit) und DB-Gate
// (Abgleich mit `platform.lead_sources`). Bewusst importfrei; Begründung im Kopf der Datei.
export * from './report-gate'
// Delta 9b-2a: der Rechnungs-Scan — Zielschema und Auswertung der Modellantwort. Hier und nicht in
// `apps/website`, weil die App keinen eigenen Testlauf hat; Begründung im Kopf der Datei.
export * from './invoice-scan'
// Delta 17: die Dokument-Zuordnung des vierten Einstiegs — Zielarten, Ja/Nein-Aussage je Kandidat
// und die Regel, die daraus genau eine Art macht. Hier aus demselben Grund wie `invoice-scan`.
export * from './upload-classification'
// Delta 17: mehrere gelesene Rechnungen zu EINEM Satz Vorbelegungen — Einigkeit übernimmt,
// Widerspruch bleibt leer und wird benannt. Begründung im Kopf der Datei.
export * from './invoice-merge'
// Delta 17 Teil 2: die Batterie-Freitexterfassung — Zielschema und Auswertung einer freien Angabe
// über den eigenen Speicher.
export * from './battery-text'
// B24, Teil 1: derselbe Gegenstand aus einem DATENBLATT statt aus einem Satz. Die vier Zahlenfelder
// heissen dort namensgleich und sind per `satisfies` daran gebunden — der zweite Weg speist in
// dieselben Formularfelder und denselben Entwurf, statt einen eigenen Mechanismus zu erfinden.
export * from './battery-spec-scan'
export * from './battery-lookup'
// Der Speicher des Kunden mit seinen EXAKTEN Werten (kein Katalog-Ersatz) und der virtuelle
// Speicher „Bestand + ein Zusatzgerät". Begründung im Kopf der Datei.
export * from './battery-combination'
// Delta 18: die Report-Anfrage-Übersetzung — ein Satz wird zu einem VORSCHLAG für genau die acht
// Grössen, die eine Neuberechnung entgegennimmt; alles andere wird als solches abgelehnt.
export * from './report-request'
// Delta 19: Grundgebühren von Stromlieferanten (heute: aWATTar). Code-Konstante statt
// Datenbankzeile — sie hat keine Netz-Dimension; Begründung im Kopf der Datei.
export * from './supplier-tariffs'
// Die gesetzlichen Abgaben auf den Bezug (Elektrizitätsabgabe, EAG, Gebrauchsabgabe). Aus
// demselben Grund hier wie `supplier-tariffs`: Verordnungssätze ohne Kundendimension, im Code
// versioniert. Aufgelöst wird an den Rändern, gerechnet im Kern.
export * from './levies'
// Outlook-Annahmen (Preissteigerung, Alterung) je Land, versioniert mit Begründung und Fundstelle.
export * from './price-outlook'
// Delta 5 (02.09.2026): die Auswahlregel der Netzentgelt-Zeitfenster — welches Fenster einer
// Tarifzeile gilt zu einem Zeitpunkt. Hier und nicht in `engine`, weil sie ZWEI Konsumenten in
// verschiedenen Paketen hat: den Rechenkern (Intervallpreis, Delta 4) und den Admin-Pflegeweg in
// `apps/web`, der `engine` nicht kennt. Eine Definition, zwei Konsumenten.
export * from './tariff-window-rules'
export * from './grid-tariff-row'
// Benutzungsdauer-Stufen (DE): günstigere Stufe je Abrechnungsjahr, tagesanteilig über die Zeilen.
export * from './network-tier'
export * from './rates-as-of'
// Der Kollisions-Wächter darüber: welches bestehende Fenster würde ein NEUES in welchem
// Teilzeitraum verdrängen, mit welcher Preisänderung? Reine Berechnung, kein Anzeigetext.
export * from './tariff-window-collision'
// B21-3d (07.09.2026): die Vorbelegung des Tarifformulars aus einer GEPFLEGTEN Tarifzeile. Sie
// löst für die Netzebenen 3–6 die Katalog-Vorbelegung ab — der statische Katalog kennt die über
// `/admin/netzbetreiber-tarife` eingetragenen Preisblätter nicht. Hier und nicht in `apps/website`,
// weil diese App keinen Testlauf hat und die Übersetzung Grundpreis → Leistungspreis fachliche
// Wirkung trägt (Delta 3: nur `eur_per_kw_year` IST ein Leistungspreis).
export * from './grid-tariff-prefill'
// B22b: PLZ → Koordinate als statisches Codemodul (Pflichtenheft §2.3). Hier und nicht in
// `engine`, aus demselben Grund wie `tariff-catalog`: der Rechenkern bekommt die Koordinate als
// PARAMETER und darf die Datenschicht nicht kennen. Quelle und Lizenz stehen im Kopf der Datei —
// die Namensnennung ist eine Lizenzbedingung und zusätzlich in der Oberfläche zu rendern.
export * from './plz-centroids'
// Land am Projekt (AT/DE) und die PLZ-Regel je Land.
export * from './country'
// Netzbetreiber-Katalog und Netzebenen-Beschriftung je Land.
export * from './grid-operators'
// B22b: die PV-Auslegung, wie ein Mensch sie eingibt — und die EINE Stelle, an der Kompass in die
// PVGIS-Azimut-Konvention umgerechnet wird. Die Verwechslung kostet gemessen 56 % der Ersparnis;
// sie gehört deshalb dorthin, wo sie geprüft werden kann (`apps/website` hat keinen Testlauf).
export * from './pv-design'
// B22c: der Vertrag des PV-Auslegungs-Scans (die sechste KI-Anbindung) — Wire-Schema, Auswertung
// und die Regel, wie aus einer gelesenen Auslegung eine Formular-Vorbelegung wird. Hier aus
// demselben Grund wie `invoice-scan`: die App hat keinen Testlauf, und der Fang der
// Azimut-Konventions-Falle ist die Zusage, die geprüft sein muss.
export * from './pv-design-scan'
// B24, Teil 1: derselbe Gegenstand aus einem SATZ in eigenen Worten statt aus einem Dokument. Die
// drei Felder heissen dort namensgleich (`peakPowerKwp`, `direction`, `slopeDeg`) und speisen in
// dieselbe Formular-Vorbelegung — der zweite Weg erfindet keinen eigenen Mechanismus. Ohne
// Gradzahl und ohne Zählweise: die gibt es nur auf gedrucktem Papier, s. Kopf der Datei.
export * from './pv-array-text'
// 02.09.2026: der reale Vorteil eines aWATTar-Wechsels, aufgeteilt in „reiner Tarifwechsel" und
// „Wert der Ladesteuerung". Hier und nicht in `apps/website`, weil die App keinen Testlauf hat und
// die Zusage „die beiden Teile ergeben bit-genau die Kopfzahl" nur als Test etwas wert ist.
export * from './real-saving'

// B24: Bucket-Name, Grössengrenze und Pfadschema der Projekt-Dokumente. In `shared`, weil sie von
// `apps/web` (heute) und `apps/website` (mit dem Chat-Schritt) gemeinsam gebraucht werden.
export * from './project-documents'

// D3 (16.09.2026): die zwei Entwurfs-Angaben des Wizards, die der Contract nicht kennt (der
// Netzbetreiber, der Horizont des Laufs) und die Sperre gegen einen Entwurf, den der heutige
// Analyse-Weg nur zur Hälfte verarbeiten könnte. Hier, weil `apps/web` sie SCHREIBT und
// `packages/extractors` sie LIEST — s. Kopf der Datei.
export * from './metering-point-draft'
// Bytec S9-3: stündliche Anlagenberichte am Zählpunkt — `apps/web` schreibt, `extractors` liest.
export * from './export-reports-draft'

// Report-Baukasten C (17.09.2026): die vier Bausteine, die ein Admin vor dem Renderlauf abwählen
// kann. Hier, weil `apps/web` die Auswahl SCHREIBT und `apps/website` sie LIEST — s. Kopf der Datei.
export * from './report-sections'

// H3 (23.09.2026): USt-Satz, Anzeigebasis je Kundenkategorie und die Umrechnung einer brutto
// eingegebenen Zahl auf die Rechenbasis netto.
export * from './display-price-basis'
export * from './json-schema-unions'
