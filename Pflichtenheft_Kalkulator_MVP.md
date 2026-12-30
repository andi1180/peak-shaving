# Pflichtenheft — Kalkulator MVP

> **Plattform-Kontext:** Peak-Shaving- & Eigenverbrauchs-Plattform (Arbeitstitel; produkt­neutrale Marke, COOLiN GmbH als erster Mandant/Referenz).
> **Dokumenttyp:** Technisches Pflichtenheft für den ersten Bauabschnitt (Kalkulator).
> **Bezug:** Ergänzt und konkretisiert `CLAUDE_PEAKSHAVING.md`. Bei Widerspruch gilt dieses Dokument für den Kalkulator.
> **Stand:** Juli 2026 · Finale Fassung — vollwertiges Produkt, Engine + UI parallel auf voller Infrastruktur (§9) · Sprache: Deutsch (Projektsprache)
>
> **Legende:** `[ANNAHME]` = getroffene Annahme, vor Auslieferung zu bestätigen · `[MARTIN]` = Domänen-Input erforderlich · `[v2]` = bewusst nicht im MVP, aber architektonisch vorzusehen · `[MN]` = neu/geändert aus Martins Review (2.7.).

---

## 0. Zweck & Scope-Grenze

**Zweck des Kalkulators** (Produktname: *Peak Shaving Kalkulator* `[MN]`)**:** Aus einem Lastgang (+ optionalen Zusatzdaten) automatisch berechnen, welche Batterie einem KMU wie viel spart — durch Lastspitzen-Kappung (Leistungspreis), Eigenverbrauchssteigerung **und** tarifbewusstes Laden (günstig laden, später nutzen) `[MN]` — und daraus eine belastbare, transparente Empfehlung + ROI erzeugen. Der Kalkulator ist zugleich Verkaufswerkzeug und produktisierte Potenzialanalyse.

**Vertriebs-/Nutzungskanäle** `[MN]`**:** (a) Installateure und Elektrofachbetriebe als Reseller/White-Label; (b) direkte Kaltakquise bei Endkunden (Tischler, Bäcker, Hotels, Gastro, Handel, Landwirtschaft, Kühlhäuser, EV-Ladeinfrastruktur); (c) Multiplikatoren wie die WKO. Konsequenz für den Kalkulator: Der öffentliche Rechner muss **für Endkunden selbsterklärend** sein (Kanal b/c), nicht nur für Fachpartner — das bestätigt die bestehende Public/Portal-Trennung. Leads aus Direktakquise gehen an COOLiN, Leads über Fachpartner an den jeweiligen Partner (siehe §5.1).

**Zwei Oberflächen, eine Engine.** Die Rechenlogik ist eine reine, deterministische TypeScript-Bibliothek. Sie wird von zwei UIs aufgerufen:
- **Öffentlicher Rechner** (Marketing-Website): läuft **client-side** im Browser, kein Login; die **Verbrauchsdaten verlassen den Browser nicht**. Persistiert wird erst bei bewusster Lead-Abgabe (Kontaktdaten + Einwilligung, §5.1). Top-of-Funnel + Vertrauensvorteil.
- **Portal-Rechner** (eingeloggt): identische Engine, aber persistiert Daten (konsentiert), reicher, mandantenfähig.

**Nicht-Ziele des MVP** (siehe §7 für die vollständige Liste): keine Live-Zähler-Anbindung, kein Rechnungs-OCR, kein Monitoring, kein ML/Predictive, keine Energiegemeinschaften, kein übergreifender Handel, kein VPP-Dispatch, keine Batterie-Steuerung, keine preisgetriebene Entlade-Arbitrage, keine Mehrsprachigkeit.

**Leitprinzip gegen Scope-Creep:** Der MVP rechnet **einen** ehrlichen Business Case für **eine** Batterie-Investition an **einem** Standort. Alles andere ist v2.

---

## 1. Grundprinzipien (nicht verhandelbar)

Diese fünf Prinzipien sind die Konsequenz der bisherigen Analyse und bestimmen jede Detailentscheidung:

1. **Die Rechnung ist die Wahrheit.** Tarifsätze (Leistungspreis €/kW, Netzebene, Arbeitspreise, Abrechnungsmodell) kommen aus der Netzrechnung des Kunden, nicht aus einer gepflegten Tarif-Datenbank. Das macht die Berechnung robust, länderskalierbar und liefert nebenbei Trainingsdaten. Die *Sätze* kommen vom Kunden; das *Wie der Umrechnung* (Spitze → Kosten) ist eine konfigurierbare Strategie in der Engine (§3.5).

2. **Ein Dispatch, eine ehrliche Zahl.** Peak Shaving, Eigenverbrauch und tarifbewusstes Laden `[MN]` konkurrieren um dieselbe Batteriekapazität. Ihre Ersparnisse werden **niemals unabhängig gerechnet und addiert.** Es gibt genau einen simulierten Batterie-Fahrplan; der Report darf die Gesamtersparnis transparent nach Anteilen aufschlüsseln (§3.7), aber nicht doppelt zählen.

3. **Physikalisch korrekte Simulation.** Eine Batterie hat eine Leistungsgrenze (kW) *und* eine Energiegrenze (kWh). Die Simulation ist ein chronologischer Durchlauf über alle Viertelstundenwerte mit mitgeführtem Ladezustand (State of Charge), inkl. Wirkungsgrad und nachlade-induzierter Spitzen. Kein „Peak-Zählen" (§3.6).

4. **Public/Portal-Grenze von Tag 1.** Öffentlicher Funnel dataless & client-side; Datensammlung erst konsentiert im Portal. Multi-Tenancy und Row-Level-Security sind Architektur, nicht Nachrüstung (§2, §4, §5.1).

5. **Transparenz als Verkaufsargument.** Jede Kernzahl ist zur Rechenweise aufklappbar; Annahmen sind editierbar. Keine Black Box (§6.2).

---

## 2. Systemarchitektur & Domain-Struktur

### 2.1 Deployables

| Deployable | Zweck | Charakter | Domain (Vorschlag) |
|---|---|---|---|
| **Website** | Marketing, SEO-Content, öffentlicher Rechner | statisch/SSG-lastig, öffentlich | `www.<produktmarke>` (+ ggf. `coolin-energy.at`) |
| **Portal** | Eingeloggte App: Installateure & Kunden, gespeicherte Analysen, Leads | dynamisch, authentifiziert, Multi-Tenant | `portal.<produktmarke>` |
| **API** | Server-Logik, Persistenz, Auth-Backing | intern | `api.<produktmarke>` *(MVP: Next.js API-Routes; eigene Subdomain optional)* |

`coolin.at` bleibt COOLiNs Beratungs-/Vitrinen-Seite (kann auf die Plattform verlinken). Die Produktmarke ist installateur-neutral (White-Label-fähig).

### 2.2 Skalierungs-Vorgaben (nach oben offen)

- **Subdomain-basierte Mandantenauflösung** vorgesehen: `*.<produktmarke>` für White-Label-Installateure `[v2]`, Custom-Domains pro Mandant `[v2]`. Der Auflösungs-Layer (Subdomain → `tenant_id`) wird von Anfang an so gekapselt, dass das Hinzufügen keine Kern-Änderung erfordert.
- **Engine ist isomorph:** dieselbe TS-Bibliothek läuft im Browser (öffentlich) und auf dem Server (Portal, spätere Batch-Jobs). Keine DOM- oder Node-spezifischen Abhängigkeiten im Engine-Paket.
- **Schwere Berechnungen** laufen im **Web Worker** (öffentlich, kein Tab-Freeze) bzw. asynchron server-seitig (Portal). Uploads gehen über Storage, nicht durch die API (Portal).

### 2.3 Tech-Stack (bestätigt aus `CLAUDE_PEAKSHAVING.md`)

```
Frontend:    Next.js (App Router), TypeScript, Tailwind CSS
Engine:      Reines TS-Paket (framework-frei, isomorph, 100% unit-testbar)
Backend:     Next.js API-Routes (Portal)
DB:          Supabase (PostgreSQL, RLS, Realtime für v2)
Auth:        Supabase Auth (Portal)
Storage:     Supabase Storage (Lastgang-Uploads, Portal)
Charts:      Recharts (Report) / leichtgewichtige SVG-Animation (Marketing-Flows)
Parser:      PapaParse (CSV) + SheetJS/xlsx (XLSX/XLS)
PDF:         Report-Export (Bibliothek in Bauphase festzulegen)
Deployment:  Vercel
```

### 2.4 Repo-Struktur (Vorschlag, Monorepo)

```
/packages/engine        ← reine Rechen-Bibliothek (Herzstück, zuerst gebaut)
/packages/shared        ← Typen, Konstanten, Batterie-/Tarif-Schemata (von beiden UIs genutzt)
/apps/website           ← öffentliche Seite + öffentlicher Rechner (client-side Engine)
/apps/web               ← coolin.at: Marketing, Konto/Auth, Admin — UND der eingeloggte Portalteil
/supabase               ← Schema, Migrations, RLS-Policies
```

> **`/apps/portal` existiert nicht mehr** (gelöscht mit B10-3, 22.07.2026). Der Ordner blieb bis zuletzt ein leeres Gerüst; der eingeloggte Teil ist in `apps/web` entstanden (Auth, Konto, Entitlements, Zugangsschutz des Kalkulators). Wo dieses Dokument weiter unten „Portal" sagt, ist damit der eingeloggte Bereich von `apps/web` gemeint, nicht eine eigene App — s. §7a.3.

---

## 3. Die Rechen-Engine (Herzstück)

> Reihenfolge **innerhalb der Engine**: Logik + Tests zuerst (§3.11), bevor einzelne Bausteine ans UI verdrahtet werden. Das öffentliche UI (M2) läuft als eigener, paralleler Track — siehe §9.

### 3.1 Eingabe-Datenmodell

Alle Eingaben sind explizite, typisierte Objekte (keine impliziten Defaults im Rechenkern; Defaults liegen im UI-Layer).

```ts
// --- Lastgang (PFLICHT) ---
// Netz-Lastgang am Anschlusspunkt. Signiert: + = Netzbezug, − = Einspeisung.
// Enthält bereits den Effekt vorhandener PV (Eigenverbrauch ist schon "drin").
type LoadProfile = {
  readings: Array<{ ts: string /* ISO, UTC */; gridPowerKw: number }>;
  intervalMinutes: 15;            // validiert; andere Intervalle → Fehler oder Resampling [ANNAHME: nur 15-min im MVP]
  timezoneMeta: string;          // z.B. "Europe/Vienna" (nur Metadatum; Speicherung in UTC)
  source: 'net_signed' | 'import_export_split' | 'import_only';
};
// Klärung `source: 'import_only'`: Ohne Einspeisedaten ist „kein PV" nicht von „PV vorhanden,
// aber nicht separat erfasst" unterscheidbar — die Eigenverbrauchs-Ersparnis fällt im zweiten
// Fall unbemerkt auf ~0. PFLICHT: liegt `source === 'import_only'` UND kein `PvProfile` vor,
// MUSS `dataQuality.warnings` (§3.10) einen expliziten Hinweis enthalten, dass die
// Eigenverbrauchs-/Lastverschiebungs-Ersparnis nicht beurteilbar ist bzw. unterschätzt sein kann.

// --- PV-Erzeugungsprofil (OPTIONAL) ---
// Brutto-PV-Erzeugung vom Wechselrichter. Verbessert Genauigkeit der
// Eigenverbrauchs-Aussage, ist aber NICHT zwingend: Der Netz-Lastgang enthält
// die Einspeisung (negative Werte) bereits als kappbaren Überschuss.
type PvProfile = {
  readings: Array<{ ts: string; pvGenerationKw: number }>;
};

// --- Tarifparameter (aus der Netzrechnung — "Rechnung ist Wahrheit") ---
type TariffParams = {
  leistungspreisEurPerKwYear: number;   // Leistungspreis €/kW/Jahr
  billingModel: BillingModel;           // Strategie, siehe §3.5
  minBillableKw: number;                // Mindestleistung (Sockel, nie unterschreitbar)
  arbeitspreisNetzCtPerKwh?: number;    // Kontext / Energiekostenanteil
  energyPriceCtPerKwh: number;          // Bezugs-Arbeitspreis (für Eigenverbrauchswert)
  energyPriceNightCtPerKwh?: number;    // [MN] optional: Nacht-/Niedertarif → tarifbewusstes Laden (MVP, §3.6/§3.7)
  timeOfUseWindows?: Array<{ from: string; to: string; ctPerKwh: number }>; // [MN] optional, einfache HT/NT-Fenster (MVP)
  dynamicPriceProfile?: unknown;        // [v2] Spot-/dynamische Preise für preisgetriebenes Entladen (Arbitrage)
  einspeiseverguetungCtPerKwh: number;  // Vergütung für ins Netz gespeisten Überschuss (Baseline)
  netzebene?: string;                   // Metadatum
  benutzungsdauerModel?: BenutzungsdauerModel; // §3.5, optional im MVP vereinfachbar
};

// --- Batterie-Kandidat (aus Martins Katalog) ---
type BatteryCandidate = {
  id: string;
  name: string;
  manufacturer: string;
  class: 'residential' | 'commercial';
  usableCapacityKwh: number;      // nutzbare Kapazität (DoD bereits berücksichtigt)
  maxPowerKw: number;             // max. Lade-/Entladeleistung (~ C-Rate × Kapazität)
  roundTripEfficiency: number;    // z.B. 0.88
  pricePerKwh: number;            // residential ~500, commercial ~250 €/kWh [MARTIN]
  inverterIncluded: boolean;      // commercial i.d.R. true, residential i.d.R. false
  extraInverterCost?: number;     // falls separater WR nötig (residential)
  requiresFoundation: boolean;    // commercial i.d.R. true (Betonsockel)
  foundationCost?: number;
  controlType: 'static' | 'dynamic'; // residential oft static, commercial dynamic
};

// --- Förder- & Steuerparameter (alle optional; wirken auf die Amortisation) [MN] ---
// Hinweis: vereinfachte Rechnung, KEINE Steuerberatung. Der Steuereffekt hängt vom
// individuellen Grenzsteuersatz/KöSt des Betriebs ab und wird als solcher gekennzeichnet.
type FinancialParams = {
  fixedSubsidyEur?: number;                // pauschale Zuschüsse / Direktförderung
  subsidyPercent?: number;                 // prozentuale Förderung auf die Investition
  investitionsfreibetragPercent?: number;  // steuerlicher Investitionsfreibetrag (IFB)
  depreciationYears?: number;              // Abschreibungsdauer (AfA)
  taxRatePercent?: number;                 // Grenzsteuersatz / KöSt für den Steuereffekt
  note?: string;
};

// --- Simulations-Konfiguration ---
type SimulationConfig = {
  horizonYears: number;           // Default 10
  dispatchPriority: 'peak_first'; // MVP-Default; 'co_optimized' ist [v2]
};
```

#### 3.1a Eigener Tarif unbekannt (25.09.2026)

Ein Kunde ohne Stromrechnung ist ein **benannter, gültiger Zustand**: `TariffParams.supplierTariff: 'unknown'`
(fehlt das Feld, gilt `'known'`; nicht aus leeren Feldern abgeleitet). Im Wizard entsteht er
ausschliesslich aus „Ohne Rechnung fortfahren" (`invoiceSkipped: true`).

- **Pflicht/verboten:** Bei `'unknown'` gibt es keinen Arbeitspreis, keine Lieferanten-Grundgebühr,
  kein HT/NT-Fenster (das Schema weist sie ab). Bei `'known'` bleibt der Arbeitspreis Pflicht.
- **Baseline:** „Ihr Tarif heute" wird nicht gerechnet — `monthlyComparison.currentTariffEur` ist
  `null`, nicht 0. Netzentgelte und Abgaben laufen normal (der Netzanschluss ist bekannt).
- **Tarifwege:** aWATTar ohne Steuerung immer, aWATTar mit Ladesteuerung sobald ein Speicher-Dispatch
  existiert — der Monatsvergleich entsteht bei `'unknown'` immer, notfalls ohne Speicherreihe.
  **Revision 25.09.2026 (gilt auch für `'known'`):** ohne Bestandsspeicher trägt die Reihe das
  bestgereihte Katalog-Gerät, auch wenn es sich im Betrachtungszeitraum nicht rechnet; der Report
  stellt im Weg „aWATTar mit Ladesteuerung" Investition, Netto über den Horizont und das
  Speicher-Urteil daneben (`ways.ts`). Vorher entfiel die Reihe bei `netSavingOverHorizon ≤ 0`.
  Regel dazu: **kein Betrag „mit Speicher" ohne Investition und Urteil** — Spanne der
  Zusammenfassung ohne unwirtschaftlichen Speicherweg (Satz darunter), Zeile unter der Kopfzahl bei
  `'unknown'`, Gerät/Investition/Urteil in Bildunterschrift bzw. Legende der Monatsdiagramme
  (`catalogStorageNote`, `lib/report-copy.ts`).
  Ein Vergleichstarif ist eigener Weg UND Bezugsgrösse der Ersparnis (`savingsBaselineOf`, `shared`);
  ohne ihn gibt es keine Ersparnis-Grösse, nur absolute Kosten. Bei `'known'` unverändert.
- **Speicherbewertung:** läuft über die kombinierte aWATTar-Reihe; der Einstand der Start-SoC-Schicht
  ist deren Mittelwert (bei `'known'` weiterhin der Arbeitspreis).
- **Verweigerung statt Schätzung** (`AnalysisRefusedError`, Muster NE-7-Verweigerung): `'unknown'`
  ohne rechenbaren aWATTar-Vergleich wird beim „Zählpunkt rechnen" mit der fehlenden Grundlage
  (Netzentgelt / Abgaben / Spotpreise) abgewiesen — kein Report ohne Zahlen.
- **Einspeisevergütung:** nur Pflicht bei Einspeisung im Lastgang oder erfasster PV; fehlt sie dann,
  benannter Abbruch (`feed_in_tariff_missing`). Sonst optional und nicht gelesen.
- **Mindestleistung** ohne Leistungspreis implizit 0 (Entwurfs-Abbildung). **`billingModel`** ist
  `null`, wenn kein Leistungspreis anfällt; gerechnet wird dann mit `NO_DEMAND_CHARGE_BILLING_MODEL`
  (auf keinen Euro wirksam). Der öffentliche Rechner schickt `null` ohne Leistungsmessung.

Report (nachgezogen 25.09.2026, `unknownTariffWaysOf` in `apps/website/lib/pdf-report/summary.ts`): Kopfzahlen = aWATTar-Kosten ohne/mit Ladesteuerung, Wege ohne „Ihr Tarif heute" (Ersparnis nur gegen einen Vergleichstarif), Monatskapitel aus den gezeigten Reihen, „Unser Vorschlag" = Speicher-Urteil + Rechnung nachreichen.

### 3.2 CSV/XLSX-Parsing & Format-Erkennung

Netzbetreiber und Wechselrichter liefern uneinheitliche Formate. Der Parser muss robust und erweiterbar sein.

- **Formate:** CSV, XLSX, XLS. Trennzeichen (`;` vs `,`), Dezimaltrenner (`,` vs `.`), Datums-/Zeitformate automatisch erkennen.
- **Spaltenerkennung:** Zeitstempel + Wert(e). Drei Fälle abbilden: (a) *signed net* (eine Spalte Bezug/Einspeisung), (b) *import/export split* (zwei Spalten), (c) *import only*. Aus (b)/(c) intern nach `gridPowerKw` (signiert) normalisieren.
- **Einheiten:** kW vs kWh unterscheiden. Bei kWh-Viertelstundenwerten Umrechnung `kW = kWh × 4`. Einheit erkennen oder erfragen.
- **Robustheit:** Header-Zeilen, Leerzeilen, BOM, Tausendertrennzeichen tolerieren. Bei Uneindeutigkeit: dem Nutzer die erkannte Struktur **zeigen** und bestätigen/korrigieren lassen (Mapping-Schritt).
- **`sep=`-Vorzeile (14.10.2026, deutsches Messstellenbetreiber-Format):** Ist die erste nicht-leere Zeile (auch nach BOM) genau `sep=<ein Zeichen>` (Gross-/Kleinschreibung egal), wird sie vor Kopf- und Trennzeichenerkennung entfernt und das Zeichen gilt als Trennzeichen (ein ausdrücklich übergebenes `delimiter` hat Vorrang). Ohne diese Zeile läuft der bisherige Pfad unverändert. Das Format liefert kW-Mittelwerte je Viertelstunde (`DatumUhrzeit,kW`, Dezimalkomma in Anführungszeichen); die Winterzeit-Doppelstunde steht dort nur einmal, die vier fehlenden Werte füllt die bestehende Lückenbehandlung (§3.3). Fixtures: `dev-fixtures/de-lastgang-sep-{herbst,fruehling}.csv`.
- **Mindest-Abdeckung MVP:** Wiener Netze, Netz NÖ, Salzburg Netz `[MARTIN: Musterexporte besorgen]` + gängige Wechselrichter-Exporte (Fronius, SMA, Sungrow) `[MARTIN: was liefern diese als CSV?]`.
- **Sicherheit:** Datei-Größenlimit, Zeilen-Limit, Typ-Validierung. Öffentlich läuft alles client-side (kein Upload); im Portal Upload über Storage + Validierung.

### 3.3 Lastgang-Aufbereitung

- Zeitstempel → UTC normalisieren, lokale Zeitzone als Metadatum halten.
- Viertelstunden-Granularität beibehalten (nicht aggregieren).
- Fehlende Werte erkennen; kleine Lücken interpolieren, große Lücken markieren und im Report als Datenqualitäts-Hinweis ausweisen.
- Plausibilitätsprüfung: Ausreißer, negative Bezugswerte dort wo unerwartet, Zeitstempel-Duplikate/Sprünge.
- Ergebnis: sauberer, lückenloser 15-min-Vektor über den abgedeckten Zeitraum (idealerweise 12 Monate = 35.040 Werte).

### 3.4 Spitzenerkennung & Ist-Kosten

- **Bezugsspitzen** aus dem positiven Anteil von `gridPowerKw`.
- Kennzahlen: Jahreshöchstwert, Monatshöchstwerte (12), Top-N Spitzen mit Zeitstempel, Verteilung (Wochentag/Uhrzeit/Monat).
- **Ist-Kosten Leistungspreis** = `leistungspreisEurPerKwYear × abgerechneter kW-Wert`, wobei „abgerechneter Wert" **vom `billingModel` abhängt** (§3.5), nicht pauschal der Jahreshöchstwert ist.

### 3.5 Tarif-Strategy-Interface (der Kern von Prinzip 1)

Das Abrechnungsmodell ist austauschbar. **Kein hartkodierter „Jahreshöchstwert".**

```ts
type BillingModel =
  | 'annual_max'            // ein Jahreshöchstwert bestimmt alles
  | 'monthly_max_average'   // Mittelwert der 12 Monatshöchstwerte  ← [ANNAHME] AT-Default (Wiener-Netze-Definition)
  | 'monthly_max_sum';      // Summe der 12 Monatshöchstwerte

interface TariffStrategy {
  // liefert den ABGERECHNETEN kW-Wert aus einem (ggf. batterie-modifizierten) Lastgang
  billedKw(loadProfile: LoadProfile, params: TariffParams): number;
}
```

- **`annual_max`:** billedKw = max(Bezug über das Jahr).
- **`monthly_max_average`:** je Monat den Höchstwert bilden, dann die 12 mitteln.
- **`monthly_max_sum`:** je Monat den Höchstwert bilden, dann summieren.
- **Mindestleistung immer zuletzt:** `billedKw = max(computed, minBillableKw)`. Eine perfekte Batterie kann den Sockel nicht unterschreiten.

**Benutzungsdauer-Effekt** `[ANNAHME, im MVP optional aktivierbar]`: Sinkt die Spitze, steigt die Benutzungsdauer (`Jahresarbeit ÷ Jahreshöchstleistung`); überschreitet sie eine Schwelle (z.B. 2.500 h), gilt ggf. eine andere Preisspalte (höherer €/kW, niedrigerer Arbeitspreis). Wenn `benutzungsdauerModel` gesetzt ist, muss die ROI-Rechnung den korrekten €/kW-Satz **nach** der Kappung verwenden. Ist es nicht gesetzt, wird konstanter Satz angenommen und im Report als Vereinfachung gekennzeichnet.

> **Warum das zentral ist:** Bei `monthly_max_average` senkt das Kappen einer einzigen Spitze den abgerechneten Wert nur um ~1/12. Wer hier `annual_max` annimmt, verspricht ein Vielfaches der realen Ersparnis. Der Default und die exakte Umrechnung sind **vor Auslieferung an echten Rechnungen zu validieren** `[MARTIN]`.

### 3.6 Batterie-Simulation (State of Charge)

Chronologischer Durchlauf über alle 15-min-Intervalle mit mitgeführtem Ladezustand `soc ∈ [0, usableCapacityKwh]`.

**Pro Intervall (Dauer Δ = 0,25 h):**
1. Ausgangslast `gridPowerKw` lesen (signiert).
2. **Entladen (Spitzenkappung, Priorität):** Liegt der Bezug über der Kapp-Schwelle `cap` (siehe §3.6.1), entlade so viel wie nötig, begrenzt durch `maxPowerKw` und durch verfügbare Energie `soc`. Reduziert den Netzbezug in diesem Intervall.
3. **Laden aus PV-Überschuss (Eigenverbrauch):** Ist `gridPowerKw < 0` (Einspeisung), lade den Überschuss in die Batterie, begrenzt durch `maxPowerKw` und freien Speicherplatz; Wirkungsgrad `roundTripEfficiency` auf die Ladung anwenden. Verringert die (schlecht vergütete) Einspeisung und erhöht später nutzbare Eigenenergie.
4. **Entladen (Eigenverbrauch, Restkapazität):** In sonnenlosen Bezugsphasen ohne akute Spitze mit **verbleibender** Kapazität Bezug substituieren → spart `energyPrice − einspeisevergütung` je verschobene kWh. „Verbleibend" ist exakt durch die **Spitzen-Reserve** definiert (siehe Kasten unten) — diese Entladung darf `soc` nie unter die Reserve senken. Bei einer echten Preiskurve kommt die **Preis-Untergrenze** aus §3.6.2 hinzu; beide werden über `max()` verrechnet.
5. **Laden aus Netz (tarifbewusst):** `[MN]` In Niedriglastfenstern und **nur** wenn die Ladeleistung keinen neuen Bezugspeak über `cap` erzeugt. Sind Niedertarif-/HT-NT-Fenster gesetzt (`energyPriceNightCtPerKwh` / `timeOfUseWindows`), wird **bevorzugt in günstigen Fenstern** geladen. Das dient gleichzeitig der Spitzenbereitschaft (kein Zielkonflikt mit Prio 2) und senkt die Energiekosten (günstig laden → später nutzen). ~~**Preisgetriebenes Entladen** (Spot-Arbitrage) ist bewusst **[v2]**, weil es mit dem Spitzenschutz um Kapazität konkurriert.~~ **Diese Zurückstellung ist am 02.09.2026 AUFGEHOBEN — s. §3.6.2.**
6. Ladezustand fortschreiben.

**Constraints (hart):** Entlade-/Ladeleistung ≤ `maxPowerKw`; Energie ≤ `soc` bzw. freier Platz; `soc` stets in `[0, usableCapacityKwh]`; Wirkungsgrad-Verluste beim Laden.

> **Revision 25.09.2026 (PR 2a) — die Tagesplanung respektiert die Spitzen-Reserve (`ENGINE_VERSION` 1.5.1-mvp).** Benannte Ursache: *Die Ladegrenze der Tagesplanung im günstigen Fenster missachtet die Spitzen-Reserve.* Schritt 5(a) lädt seither mindestens bis `socFloor(t+1)` — die Ladeobergrenze aus §3.6.2 kann die Ladung nur noch **über** der Reserve deckeln, nie darunter. Damit lädt ein günstiges Fenster nie weniger nach als Schritt 5(b) in einem teuren. Kappschwelle und Reserve selbst sind unverändert (Rückblick). Bäckerei-Golden: 30 von 31 Geräten halten jede Kappschwelle (SMA Sunny Island X 30: 346,23 → 246,56 kW = Summe der Kappschwellen); Empfehlung unverändert. **Offen, nicht Teil dieser Korrektur:** wo die Reserve selbst unerfüllbar ist (Sungrow ST510: Reserve am 1.1. 337,5 kWh über dem Start-SoC 257 kWh, an der vollen Kapazität geklemmt), bricht die Kappschwelle auch ganz ohne Tagesplanung — die Kapp-Suche (§3.6.1) ist dort optimistischer als die Reserve.

> **Definition „Spitzen-Reserve" (Klärung):** Vor dem kombinierten Dispatch-Lauf wird **einmal pro Abrechnungsperiode** ein reiner Peak-Protection-Lauf simuliert — identisch zu Schritt 2 und der Kapp-Suche (§3.6.1), aber **ohne** Eigenverbrauchs- oder Lastverschiebungs-Entladung. Dessen SoC-Trajektorie `socFloor(t)` ist die Reserve: die minimale Energie, die zu jedem Zeitpunkt `t` im Speicher bleiben muss, damit **alle noch ausstehenden Kappungen der restlichen Periode** garantiert erreichbar sind. Schritt 4 darf `soc(t)` nie unter `socFloor(t)` senken.
>
> `socFloor(t)` ist **kein zweiter Dispatch, der Ersparnis erzeugt** — Prinzip 2 bleibt gewahrt: Es ist ein interner Hilfslauf, der ausschließlich die Untergrenze für Schritt 4 liefert und selbst nicht in `totalSavingPerYear` einfließt.
>
> **Methodische Konsequenz:** `socFloor(t)` wird aus dem **vollständigen** Periodenprofil berechnet (bekannte zukünftige Spitzen im historischen Datensatz). Die daraus resultierende Eigenverbrauchs-/Lastverschiebungs-Ersparnis ist folglich eine **Bestmarke mit vollem Rückblick**, kein Versprechen für eine reale, rein reaktive Steuerung ohne Prognose ([v2] Predictive Dispatch). Der Leistungspreis-/Spitzenschutz-Anteil ist davon **nicht** betroffen — er ist durch eine einfache Schwellenwert-Regel (Schritt 2) auch reaktiv erreichbar. **Pflicht:** Report weist diesen Unterschied aus (§6.2).
>
> **Revision 25.09.2026 (§3.7 PR 2/PR 3):** Die Aussage oben ist in beiden Hälften umgekehrt. Der Energie-Anteil plant seit PR 2 mit der Vorabend-Prognose und ist damit keine Bestmarke mehr; Kappschwelle und Reserve kommen dagegen weiter aus dem ganzen Zeitraum — der **Leistungspreis-Anteil** ist deshalb die Obergrenze. Der Report sagt das seit PR 3 so (§3.7, Revision PR 3).

#### 3.6.1 Kapp-Schwellen-Suche (das eigentlich schwierige Teilproblem)

Für eine gegebene Batterie ist die interessante Frage: **Wie tief kann die Kapp-Schwelle `cap` gesenkt werden, ohne dass die Batterie an irgendeiner Spitze leerläuft?**

- **Verfahren:** Binäre Suche über `cap` je Abrechnungs-Bezugsperiode (bei `monthly_*` je Monat, bei `annual_max` über das Jahr). Für einen Kandidatenwert `cap` die Simulation (§3.6) durchlaufen und prüfen: Musste die Batterie je über `cap` hinaus Bezug zulassen, weil `soc` erschöpft oder `maxPowerKw` überschritten war? Wenn nein → `cap` machbar, tiefer suchen; wenn ja → höher.
- Ergebnis: niedrigste machbare `cap` je Periode → daraus der **neue abgerechnete kW-Wert** via `TariffStrategy` (§3.5), inkl. Mindestleistung.
- Bei `monthly_max_average`: die 12 machbaren Monats-Caps mitteln.
- **Periodengrenzen (Klärung):** Die Suche läuft in **einem durchgehenden chronologischen Lauf über das ganze Jahr**, nicht als 12 unabhängige Simulationen mit zurückgesetztem Ladezustand — das wäre inkonsistent mit Prinzip 3 (die Batterie „vergisst" ihren Zustand nicht am Monatsersten um 00:00). Die Monats-Caps werden daher **sequenziell** bestimmt: Cap für Monat 1 per Binärsuche fixieren (Start-SoC siehe unten), den daraus resultierenden **echten** End-SoC nach Monat 1 übernehmen, damit Cap für Monat 2 suchen, usw. Gilt analog für `monthly_max_sum`; bei `annual_max` entfällt die Frage, da nur eine Periode existiert.
- **Start-SoC 1.1. `[ANNAHME]`:** 50 % der nutzbaren Kapazität (neutrale Konvention, kein Bias Richtung „voll"/„leer"). Die Auswirkung dämpft sich durch laufendes Zyklieren selbst und bleibt auf die ersten Tage begrenzt — bei einem ungewöhnlich hohen Peak in den ersten Januar-Tagen kann sie bei `monthly_max_average` bis zu 1/12 des Jahres-Caps verzerren; vor Auslieferung gegen Martins echtes Profil gegenprüfen.

> Dies ist der Teil, der über Glaubwürdigkeit entscheidet, und der **zuerst gegen Martins echten Lastgang validiert wird** (OP #1/#3 in §8, Gate in §9, Akzeptanzkriterien §10).


#### 3.6.2 Tages-Rangfolge für Laden und Entladen `[Entscheidung Andreas, 02.09.2026]`

**Preisgetriebenes Entladen ist nicht mehr `[v2]`, sondern Teil des MVP.** Begründung: aWATTar veröffentlicht den vollen Folgetag gegen 14 Uhr vorab. Eine Lade-/Entladeentscheidung **innerhalb eines Kalendertags** ist damit einer realen Steuerung tatsächlich bekannt und keine Hellsichtigkeit — anders als eine Entscheidung, die über die Tagesgrenze hinausblickt. **Der Horizont ist deshalb exakt ein Kalendertag** (lokale Wanduhr, dieselbe Gruppierung wie die Preisschwelle aus Delta 4 und wie `coveredMonthlyPeaksKw` in §3.4/§3.5).

**Die Regel, in einem Satz.** Gib eine Ressource — freie Kapazität beim Laden, gespeicherte Energie beim Entladen — nicht zu einem schlechteren Preis her, wenn heute noch ein besserer kommt **und** die Ressource bis dahin nicht wieder beschafft werden kann.

**Der zweite Halbsatz trägt den ganzen Abschnitt.** Eine reine Rangfolge ohne ihn („was später besser ist, gewinnt") ist **nachweislich schlechter** als der Stand davor: eine reale Spotkurve hat mehrere Täler und Spitzen pro Tag, und ein Speicher schafft darin mehr als einen Zyklus. Wer morgens bei 41 ct nicht entlädt, weil abends 60 ct kommen, verschenkt die 41 ct — obwohl er mittags zu 30 ct hätte nachladen können und am Abend trotzdem voll gewesen wäre. Aus demselben Grund wird auch **keine feste Zahl der „K günstigsten Stunden"** gebildet: sie deckelte den Durchsatz auf einen Zyklus je Tag.

**Umsetzung — zwei Schranken auf denselben EINEN Fahrplan.** Es entsteht kein zweiter Dispatch und keine zweite Zahl (Prinzip 2); die sechs Schritte oben bleiben unverändert:

- **Ladeobergrenze** (wirkt in Schritt 5): Kapazität, die eine strikt **günstigere** Stunde desselben Kalendertags später noch braucht und die bis dahin nicht anderweitig frei wird, bleibt frei. Sie liegt nie unter der Spitzen-Reserve `socFloor(t)` (Revision 25.09.2026, §3.6).
- **Preis-Untergrenze** (wirkt in Schritt 4): Energie, die eine strikt **teurere** Stunde desselben Kalendertags später noch nutzt und die bis dahin nicht nachgeladen werden kann, bleibt liegen. Sie wird mit der Spitzen-Reserve `socFloor(t)` über `max()` verrechnet und ist **nicht** deren Ersatz.

**Was ausdrücklich unberührt bleibt.** Die **Spitzenkappung** (Schritt 2) kennt keine der beiden Schranken — sie entlädt unbedingt, sobald `draw > cap`; ebenso wenig die **Spitzenbereitschaft** (Schritt 5b), die weiterhin ohne Preisrücksicht bis zur Reserve nachlädt. Priorität `peak_first` (§3.7) gilt unverändert: ein Speicher, der wegen einer Preisregel eine Spitze verpasst, verlöre eine ganze Abrechnungsperiode für ein paar Cent. Ebenso unberührt: die Zuordnungsregel der drei disjunkten Töpfe (§3.7), die Jahres-Hochrechnung (§3.7.1) und die Ladeverlust-Bewertung (§3.7.2) — die Rangfolge verschiebt, WOHIN der Durchsatz fliesst, nicht wie er bewertet wird.

**Geltungsbereich.** Die Rangfolge gilt nur, wo es eine **echte Preiskurve** gibt (Delta-4-Hebel angefordert und berechenbar). Beim statischen Wanduhr-Fenster (HT/NT) gibt es innerhalb eines Tages gar keine Rangfolge — alle Nachtstunden kosten exakt dasselbe, und eine Reihenfolge unter Gleichen wäre erfunden; preisgleiche Intervalle zählen deshalb auch innerhalb der echten Kurve ausdrücklich nicht füreinander.

**Bekanntes Randartefakt.** Der SoC-Übertrag über die Tagesgrenze bleibt physikalisch (Prinzip 3); nur die **Bewertung** endet am Tag. Eine sehr teure Stunde kurz nach Mitternacht wird von der Untergrenze des Vortags also nicht mehr geschützt — dieselbe Art bekannter Vereinfachung wie der Perioden-Übertrag der Kapp-Suche bei `monthly_*` (§3.6.1). **Die LP-Lücke bleibt offen:** dies ist weiterhin eine Greedy-Heuristik und kein Optimierer (Delta 14 Punkt 1).

**Nachtrag Spotpreise nach Land `[Länderschritt 2, 14.10.2026]`.** Die Preiskurve kommt je Projektland aus der passenden aWATTar-Instanz: AT → `awattar_at` (api.awattar.at), DE → `awattar_de` (api.awattar.de, Zone DE-LU); gleiches Format, gleiche Umrechnung (Eur/MWh ÷ 10 = ct/kWh). Der tägliche Sync holt beide Anbieter unabhängig voneinander, der Admin-Leser filtert nach `spotPriceProviderFor(project.country)`. Engine und Rechenregeln dieses Abschnitts bleiben unverändert; der öffentliche Rechner (`apps/website`) liest weiter nur `awattar_at`.

### 3.7 Kombinierter Dispatch → eine Zahl

Aus dem einen Simulationslauf (§3.6) ergeben sich alle Effekte gleichzeitig:
- `leistungspreisSavingPerYear` = (alter abgerechneter kW − neuer abgerechneter kW) × `leistungspreisEurPerKwYear`.
- ~~`selfConsumptionSavingPerYear` = Σ (durch Batterie verschobene kWh von Einspeisung→Eigenverbrauch) × (`Preis des Entlade-Intervalls − einspeisevergütung ÷ η`), s. §3.7.2. Der Entladepreis kommt aus derselben Intervallreihe wie bei der Lastverschiebung — nicht aus dem Fixtarif des Kunden.~~
- ~~`loadShiftSavingPerYear` `[MN]` = Σ (aus günstigem Tarif-Fenster geladene und in teurem Fenster genutzte kWh) × (`teurer − günstiger ÷ η` Tarif), s. §3.7.2. Nur wenn Tarif-Fenster gesetzt sind; sonst 0.~~
- `energySavingPerYear` = (Energiekosten der Netzreihe **ohne** Speicher − **mit** Speicher) × `annualizationFactor` — s. Revision 25.09.2026 unten.
- `totalSavingPerYear` = `leistungspreisSavingPerYear + energySavingPerYear` **aus demselben Fahrplan**, exakt.

> **Revision 25.09.2026 — Energie-Ersparnis als volle Kostendifferenz der Reihen (Bündel-Fassung 12, `ENGINE_VERSION` 1.4.0-mvp).**
> Die Einzel-kWh-Bewertung in zwei Töpfe (Eigenverbrauch / Lastverschiebung, FIFO nach Herkunft) ist ersetzt durch **eine** Grösse: `energyCostEur(Netzreihe, Preise)` über den rohen Netzbezug minus dieselbe Funktion über `gridAfterKw` — dieselbe Funktion, aus der der Monatsvergleich (§3.7.3) seine Reihen bildet. Preise: mit rechenbaren Preisdaten der volle Intervallpreis (Energie, Netz, Abgaben); ohne sie Arbeitspreis/Nachttarif und Einspeisevergütung — dann trägt der Eintrag `energySavingBasis: 'energy_price_only'` (Einschränkung, im Bündel festgehalten).
> **Warum:** die alte Buchhaltung liess vier Dinge aus — Energie und Ladeverluste der **Kapp-Entladungen** (sie legten keine kWh in einen Topf), die **Untergrenze 0** je Intervall, und den **Ladestand an Anfang und Ende**. Bei Kapp-starken Geräten war der Fehler vierstellig (Bäckerei, Solinteg E2BR-S96K-C: +122,66 € Einzel-kWh gegen −853,47 € Reihendifferenz).
> **Entscheidung (Andreas):** die Euro-Aufteilung in Eigenverbrauch und Lastverschiebung **entfällt**; es bleiben zwei exakte Teile, Leistungspreis-Anteil und Energie-Anteil. Hochgerechnet wird nur der Energie-Anteil (`× annualizationFactor`), der Leistungspreis behält seine Monatsregel (§3.7.1 gilt sinngemäss für den einen Energie-Anteil). Der Fahrplan (`simulateBattery`) ist unverändert; die Tarifwege-Reihen sind in allen drei Golden-Fällen bitgleich geblieben.
> §3.7.2 beschreibt die alte Buchhaltung und ist damit überholt; der Ladeverlust ist in der Reihendifferenz physikalisch enthalten.

> **Revision 25.09.2026 (PR 2) — ein vorausschauender Fahrplan (Bündel-Fassung 13, `ENGINE_VERSION` 1.5.0-mvp).**
> `simulateBattery` bildet die Tages-Rangfolge (§3.6 Schritt 5) aus der **Verbrauchserwartung vom Vorabend** (Leave-one-out aus der eigenen Historie, `simulation/planning.ts`) statt aus dem gemessenen Tag; ausgeführt wird weiter auf dem echten Lastgang. Die Prognose entsteht einmal je Lauf. Tage ohne Muster planen gar nicht; das Standardprofil plant mit sich selbst (es ist seine eigene Erwartung). Damit sind Ersparnis, Reihung, Amortisation, Zusatzspeicher, Trace und `spotWithBatteryEur` vorausschauend; `spotWithPredictiveControlEur` und `computePredictiveControlValue` sind entfallen. Der Rückblick bleibt nur als **Obergrenze** für das gezeigte Gerät (`spotWithBatteryHindsightEur`, ein zusätzlicher Lauf).
> **Bewusst nicht geändert:** Kappschwelle und Spitzen-Reserve kommen weiter aus dem ganzen Zeitraum (`peakConstraints`).
> **⚠ Gemessene Folge — ~~offen~~ BEHOBEN am 25.09.2026 (PR 2a, Revisionsvermerk in §3.6):** Der Leistungspreis-Anteil ist dadurch **nicht mehr reiner Rückblick**. Im günstigen Ladefenster deckelt die Tages-Rangfolge die Ladung (`chargeCeilingKwh`), ohne die Spitzen-Reserve zu beachten; plant die Prognose Spielraum in einer späteren Stunde, den es real nicht gibt, fehlt die Reserve an der Spitze und die Kappschwelle bricht. Bäckerei-Golden: `newBilledKw` bewegt sich bei 27 von 31 Geräten (SMA Sunny Island X 30: 273,06 → 346,23 kW), nicht beim empfohlenen. Das widerspricht dem Satz unten („dürfen die Spitzen-Reserve nie gefährden") und besteht in kleinerem Umfang schon im Rückblick. Behebung ist eine eigene Entscheidung mit eigenem Golden-Update.

> **Revision 25.09.2026 (PR 3) — Report, Bildschirm und CSV an die Rechnung angeglichen `[GEBAUT]`.** Keine Engine-Änderung, Golden-Fälle bitgleich.
> - **Ein Wert der Ladesteuerung:** Empfehlungskapitel (PDF) und Bildschirmkarte zeigen die Differenz „aWATTar ohne Steuerung" − „aWATTar mit Ladesteuerung" (`loadControlValueOf`, `apps/website/lib/report-copy.ts`); das Wege-Kapitel nennt denselben Betrag. Bei ≥ 365 Tagen ist das exakt `energySavingPerYear`; darunter steht der Jahreswert als „auf ein Jahr hochgerechnet", die Wege-Differenz „über die N gemessenen Tage" daneben.
> - **„Auf ein Jahr hochgerechnet"** an jeder Jahresersparnis mit `annualizationFactor > 1` (Empfehlung, Kopfzahlen-Satz, Zusatzspeicher, Empfehlungssatz, Gerätetabelle, Grenznutzen-Kurve, Bildschirmkarten); Amortisation und Netto tragen den Hinweis über einen Punkt bzw. eine Zeile.
> - **Methodik** „Wie der Fahrplan entsteht" statt „Bestmarke, nicht Alltagsbetrieb" (`dispatchMethodText`, eine Quelle für PDF, Druck und Ersparnis-Aufschlüsselung): Vorabend-Planung (bzw. Standardprofil / kein Tagesplan ohne Börsenpreise), Kappschwelle und Reserve aus dem Rückblick ⇒ Leistungspreis-Anteil ist Obergrenze. Die Rückblick-Obergrenze der Ladesteuerung (`spotWithBatteryHindsightEur`) steht **nur dort**, als ein Satz mit Zahl.
> - Aufteilung überall **Leistungspreis-Anteil + Energie-Anteil**; der Contract trägt keine kWh-Mengen nach Herkunft (PV/Netz) je Gerät, es wird also auch keine gezeigt. `energy_price_only` bekommt einen sichtbaren Hinweis (PDF-Empfehlung, Bildschirm-Aufschlüsselung). „Unser Vorschlag" nennt den Speicherweg ohne „bis zu" und mit Investition und Urteil (#378). CSV-Spalten heissen wie im Report.

Der Report weist die Anteile getrennt aus (Transparenz), betont aber die **eine** Gesamtzahl. Priorität `peak_first`: Spitzenschutz hat Vorrang, weil eine verpasste Spitze eine ganze Periode kostet; Eigenverbrauch und Lastverschiebung nutzen nur die verbleibende Kapazität und dürfen die Spitzen-Reserve nie gefährden.

#### 3.7.1 Jahres-Hochrechnung der Energie-Anteile (Teilzeitraum-Lastgänge)

Die drei Anteile sind **nicht von gleicher Art**, und das muss die Rechnung berücksichtigen:

- `leistungspreisSavingPerYear` ist **ratenbasiert** (kW × €/kW·Jahr) und damit konstruktionsbedingt bereits eine Jahresgrösse — unabhängig davon, ob der Lastgang 7 Tage oder 12 Monate abdeckt.
- `selfConsumptionSaving` und `loadShiftSaving` entstehen als **Summe über die vorhandenen Intervalle**. Bei einem Lastgang über 209 Tage ist das die Ersparnis *über 209 Tage*.

**Regel.** Bei einem echten Lastgang (`source ≠ standard_profile`) mit `coveredDays < 365` werden **ausschliesslich die beiden Energie-Anteile** mit `365 / coveredDays` auf ein Jahr hochgerechnet; der Leistungspreis-Anteil bleibt unangetastet. `coveredDays ≥ 365` und ein synthetisches Standardlastprofil ergeben den Faktor **1** — es wird nie nach unten skaliert.

**Warum überhaupt.** Ohne die Hochrechnung addiert `totalSavingPerYear` eine Jahresgrösse und eine Teilzeitraumgrösse und trägt trotzdem das Etikett „pro Jahr"; über `amortizationYears` und `netSavingOverHorizon` (§3.9) geht dieser Fehler in jede ausgewiesene Wirtschaftlichkeitszahl ein — umso stärker, je kürzer der Lastgang ist. Ein Fehler, der wie ein Ergebnis aussieht.

**Die Annahme, und ihre Sichtbarkeit.** Hochgerechnet wird unter der Annahme eines **homogenen Jahres**: die nicht abgedeckten Tage verhalten sich im Mittel wie die abgedeckten. Bei einem reinen Sommer- oder Winterzeitraum ist das nachweislich zu optimistisch bzw. zu vorsichtig. Der hochgerechnete Wert darf den gemessenen deshalb **nicht verdrängen**: `selfConsumptionSavingOverCoveredPeriod`, `loadShiftSavingOverCoveredPeriod`, `annualizationFactor` und `coveredDays` stehen als eigene Felder im Contract (§3.10), der Report weist den gemessenen Rohwert samt Annahme unmittelbar bei den beiden betroffenen Zeilen aus (nicht als Fussnote), und der CSV-Export führt beide Paare in eigenen Spalten.

**Abgrenzung zur Teiljahres-Warnung (§3.5).** Die beiden sagen Verschiedenes und haben verschiedene Bedingungen: die Teiljahres-Warnung betrifft den **abgerechneten Leistungswert** unter einem `monthly_*`-Modell (`coveredMonths < 12`), diese Regel betrifft die **Energie-Anteile** und gilt unabhängig vom Abrechnungsmodell.

> **Nachtrag 30.12.2026 — mehr als 365 Tage.** `coveredDays > 365` kommt in der Rechnung nicht mehr vor: Ein Lastgang, der gerundet mehr als 365 Tage abdeckt, wird **vor** dem Rechnen auf die letzten 365 Tage gekürzt (vorher zählten 13 Monate als ein Jahr, und mit geplanter PV gingen die Summen nicht auf). Neuer Beginn ist die späteste lokale Mitternacht, ab der bis zum Ende gerundet noch 365 Tage bleiben; das Ende bleibt. Einzige Ausnahme: Fällt der Beginn auf den 25-Stunden-Tag der Herbstumstellung und endet die Datei zwischen etwa 11 und 12 Uhr, ergibt keine Mitternacht 365 Tage, dann beginnt das Jahr um 01:00.
> - **Wo:** im Analyse-Lauf nach den Anlagenberichten (es zählt der gemeinsame Zeitraum) und nach der Kopplung der PV-Schätzreihe (sie trägt die Zeitstempel der ganzen Datei); im öffentlichen Rechner direkt nach dem Lesen, vor der Untergrenze 01.01.2025. **Nicht im Parser:** Rechnungsabgleich, Metadaten und PVGIS lesen die ganze Datei. Ein Standardprofil wird nie gekürzt.
> - **Was der Kunde sieht:** einen Hinweis unter den Warnungen zur Datenqualität mit beiden Zeiträumen. `coveredDays`/`coveredMonths` beschreiben den gekürzten Zeitraum, Lückenangaben und übrige Warnungen die ganze Datei.
> - `annualizationFactor` und die Hochrechnung unter 365 Tagen sind unverändert.

#### 3.7.2 Ladeverluste sind eine Koste, nicht nur ein SoC-Effekt

> ⚠ **Überholt durch die §3.7-Revision vom 25.09.2026** (Energie-Ersparnis als Reihendifferenz). Historisch stehen gelassen.

**Die Regel.** Eine im Speicher liegende Kilowattstunde wird mit dem Preis der **tatsächlich dafür bezogenen** Menge bewertet — also mit `1/η` kWh, nicht mit einer. Der Ladeverlust steht damit auf der **Kosten**-Seite beider Energie-Anteile:

- Eigenverbrauch: Wert einer PV-kWh = `max(0, Preis des Entlade-Intervalls − einspeisevergütung ÷ η)` (statt `energyPrice − einspeisevergütung`). Entgangen ist der Einspeiseerlös der `1/η` kWh, die für sie ins Gerät mussten. Zum Entladepreis s. den Nachtrag unten — bis 02.09.2026 stand hier der Fixtarif `energyPrice`.
- Lastverschiebung: Aufschlag je kWh = `max(0, teuer − günstig ÷ η)` (statt `max(0, teuer − günstig)`).

**Was sich ausdrücklich NICHT ändert.** Die eingespeicherte (`soc += P·Δ·η`) und die entnommene Menge (`soc -= P·Δ`) sind Physik und bleiben unangetastet; der Nutzen einer entnommenen kWh bleibt der volle Bezugspreis (sie ersetzt genau eine bezogene kWh). Der **Leistungspreis-Anteil** ist ratenbasiert, kennt keine kWh und ist unberührt — ebenso `newBilledKw` und alles in §3.9, das daraus folgt. Auch der **Netzbezug selbst** war nie falsch: der Dispatch zieht seit jeher die volle Ladeleistung aus dem Netz, der Mehrbezug steckt also bereits in `gridAfterKw` und damit im Monatsvergleich (§3.7.3). Falsch war allein die **Bewertung**.

**Warum überhaupt.** Bis zu dieser Änderung war jede gespeicherte kWh bezahlt, als hätte sie keine Verluste verursacht. Beide Energie-Anteile — und über `totalSavingPerYear` auch `amortizationYears` und `netSavingOverHorizon` — waren dadurch **systematisch zu hoch**, und zwar umso stärker, je schlechter der Wirkungsgrad und je kleiner der Preisabstand zwischen Laden und Entladen ist. Wieder ein Fehler, der wie ein Ergebnis aussieht.

**Die Kippgrenze.** Bei einem Ladepreis von `η × Entladepreis` ist die Verschiebung nach Abzug der Verluste exakt wertlos; darüber ist sie ein Verlustgeschäft. Bei η = 0,9 lohnt sie sich gegen einen 25-ct-Tagespreis erst unterhalb von 22,5 ct. Der Dispatch entscheidet weiterhin an einer Preis-Schwelle und nicht an der Wirtschaftlichkeit (§3.6 Schritt 5) — er lädt also auch dort, wo nichts zu verdienen ist; die Bewertung weist den Ertrag dann korrekt mit 0 aus.

**Bewusst offen geblieben.** Die für die **Spitzenkappung** geladene Energie bleibt unbepreist: sie legt keine kWh in einen Topf, weder auf der Nutzen- noch auf der Kostenseite (§3.7, Zuordnungsregel). Der Wert der Spitzenkappung ist der Leistungspreis, nicht eine Preisdifferenz; ein Kostenposten allein auf dieser Seite ergäbe einen vierten, negativen Topf, den dieser Abschnitt nicht kennt.

**Fassungsbruch.** Die Änderung verschiebt die Bedeutung bestehender Contract-Felder für **jeden** Kunden — Analyse-Bündel **Fassung 5**, `ENGINE_VERSION` 1.2.0-mvp. Eine 2026 archivierte Baseline der Fassung ≤ 4 und eine der Fassung 5 sind an dieser Stelle **zwei Definitionen**, nicht zwei Messungen.

---

**Nachtrag 02.09.2026 — EINE Preisbasis für beide Energie-Töpfe.**

**Der Befund.** Der Nutzen einer entnommenen kWh ist der Preis des Intervalls, in dem sie entnommen wird. Für die **Lastverschiebung** war das seit Delta 4 so gerechnet (kombinierter Intervallpreis aus Marktpreis + Netzentgelt); der **Eigenverbrauch** dagegen lief über eine profilweite Konstante auf Basis von `energyPriceCtPerKwh` — dem heutigen Fixtarif des Kunden. Bei aktivem Tarifoptimierungs-Hebel addierte `totalSavingPerYear` damit zwei Töpfe aus **zwei verschiedenen Tarifwelten** und trug das über §3.9 in Amortisation und Netto-Ersparnis weiter.

**Die Regel.** Beide Töpfe lesen dieselbe Intervallreihe, **bedingungslos** — ohne Hebel sind das die Fenster-/Standardpreise (dann ist die Bewertung wertgleich zu vorher), mit Hebel die kombinierten Marktpreise. Die Herkunft einer Schicht entscheidet nur noch über den **Einstandspreis** (PV: entgangene Einspeisevergütung · Netz: Ladepreis) und über den Topf, nicht mehr über die Preiswelt. Beide Töpfe tragen denselben Ausdruck `max(0, Entladepreis − Einstandspreis)`; der Clamp greift dadurch **je Intervall** statt einmal profilweit.

**Gemessen** (echter Kundenfall, 209 Tage, 19,2 kWh/10,6 kW/η 0,9, Arbeitspreis 9,5 ct, 10,2 kWp geschätzte PV): 881,3 kWh PV-Entladung, in der Attribution mit **9,50 ct/kWh** bewertet, in der Kassen-Rechnung des Monatsvergleichs (§3.7.3) mit **21,69 ct/kWh** — rund **107 €** zu niedrig über den Zeitraum. Der Defekt ist ausdrücklich **nicht** an geschätzte PV gebunden: die `'pv'`-Schicht entsteht allein aus dem Vorzeichen der Netzlast, also aus Einspeisung am Zähler. Jeder Kunde mit gemessener Einspeisung und aktivem Hebel war betroffen; ohne Einspeisung lag der Defekt schlafend (`selfConsumptionSaving = 0`).

**Die eine Ausnahme, entschieden.** Der Start-SoC (§3.6.1, 50 % `[ANNAHME]`) behält als Einstandspreis `energyPriceCtPerKwh` — auch bei aktivem Hebel. Diese Energie stammt aus der Zeit **vor** dem Beobachtungsfenster; es gibt keinen beobachteten Ladezeitpunkt, dem sich ein Slot-Preis zuordnen liesse, und der Marktpreis der ersten Viertelstunde des Lastgangs wäre eine ebenso geratene Zahl mit falscher Präzision. `std` ist dabei die konservative Wahl (ein hoch angesetzter Einstand lässt die Lastverschiebung dieser einen Schicht eher zu klein ausfallen). Restposten am gemessenen Fall: rund 1 € über den Zeitraum.

**Was sich ausdrücklich NICHT ändert.** Der Absatz oben gilt unverändert: Physik, Leistungspreis-Anteil, `newBilledKw`, der Netzbezug und der Monatsvergleich sind unberührt. Es ist erneut eine reine **Bewertungs**-Änderung; an denselben Fahrplan gehalten sind `loadShiftSaving`, `leistungspreisSaving` und `newBilledKw` bit-identisch.

**Fassungsbruch.** Wieder verschiebt sich die Bedeutung eines bestehenden Contract-Feldes — Analyse-Bündel **Fassung 7**, `ENGINE_VERSION` 1.3.0-mvp. Betroffen ist jede Baseline mit Einspeisung **und** aktivem Hebel; eine der Fassung ≤ 6 und eine der Fassung 7 sind dort zwei Definitionen, nicht zwei Messungen.

#### 3.7.3 Grundgebühren im Tarifvergleich (nicht in der Batterie-Ersparnis)

Eine Grundgebühr ist verbrauchs**unabhängig**: sie fällt mit und ohne Speicher in derselben Höhe an und kürzt sich aus jeder Ersparnis-Differenz heraus. Sie gehört deshalb **nicht** in `totalSavingPerYear` — dort veränderte sie eine Zahl, an der sich nichts ändert. Ihr Ort ist der **Monatsvergleich Ist-Tarif vs. aWATTar** (§6.2): dort tauscht der Kunde beim Wechsel die eine Gebühr gegen die andere, und ohne sie vergleicht der Report zwei unvollständige Rechnungen — asymmetrisch, weil die beiden Gebühren verschieden hoch sind.

Drei Posten, drei Zuordnungen:

| Posten | Quelle | Reihen |
|---|---|---|
| Netz-Grundpreis, **nur** als Jahrespauschale (`grundpreis_unit = 'eur_per_year'`) | `public.grid_tariffs` (B21) | **alle drei**, gleich hoch |
| Grundgebühr des heutigen Lieferanten | `TariffParams.supplierBaseFeeEurPerMonth`, optionale Eingabe in Schritt 2, ohne Angabe **0**; seit 02.09.2026 zusätzlich vom **Rechnungs-Scan** vorbelegt (Delta 8 / 9b-2) | nur „Ihr Tarif heute" |
| Grundgebühr von aWATTar | Code-Konstante `AWATTAR_BASE_FEE` (netto, versionskontrolliert) | nur die beiden aWATTar-Reihen |

**`eur_per_kw_year` wird ausdrücklich NICHT eingerechnet** — das ist der Leistungspreis, er steht bereits als Jahreszahl im Report, und seine Verteilung auf Monate bräuchte eine Aufteilungsregel, die weder Preisblatt noch Pflichtenheft hergeben (§3.5). Ihn hier als Pauschale zu lesen wäre doppelt gezählt und falsch dimensioniert.

**Anteilig nach abgedeckten Kalendertagen**, nie als voller Monatsbetrag: gerechnet wird tagweise über die tatsächlich belegten Kalendertage in Ortszeit (Monatsgebühren ÷ Tage ihres Monats, Netz-Jahrespauschale ÷ Tage ihres Jahres). Ein Lastgang, der am 20. beginnt, trägt elf Dreissigstel — der volle Betrag stünde sonst neben Arbeitskosten aus elf Tagen. Der Report weist die Bestandteile einzeln aus (Prinzip 5), einschliesslich dessen, was **nicht** drin ist (Leistungspreis, Umsatzsteuer, Wechselkosten).

**⚠ Der Rechnungs-Scan darf sie nicht mit dem Netz-Grundpreis verwechseln.** Beide stehen auf derselben Rechnung, beide heissen oft wörtlich „Grundpreis" — und sie haben in der Tabelle oben verschiedene Zeilen: der Netz-Posten liegt auf **allen drei** Reihen und kürzt sich aus jeder Differenz heraus, diese Gebühr nur auf „Ihr Tarif heute". Ein hier eingetragener Netz-Grundpreis verschöbe also genau die ausgewiesene Differenz, und zwar zugunsten des Wechsels; er stünde ausserdem doppelt, weil er ohnehin aus `public.grid_tariffs` kommt. Entschieden wird deshalb am **Rechnungsabschnitt** (Energielieferung gegen Netznutzung), nicht am Wort — und wo sich das nicht sicher zuordnen lässt, bleibt das Feld leer.

**Ohne Angabe wird mit 0 gerechnet, nicht geschätzt.** Das ist die konservative Richtung: 0 lässt den heutigen Tarif billiger aussehen als er ist und den aWATTar-Vorteil damit kleiner, nicht grösser. Eine geschätzte Gebühr wäre die gefährliche.

### 3.8 Batterie-Empfehlung

- Simulation für **alle** Kandidaten aus dem Katalog (nicht nur kWh-Stufen, sondern konkrete Modelle inkl. Klasse).
- Ranking nach bestem Kosten-Nutzen (z.B. Amortisation / Netto-Ersparnis über Horizont).
- **Empfehlung = ein prominenter Kandidat + 2–3 aufklappbare Alternativen** (gibt dem Installateur Verhandlungsspielraum, ohne die Hauptaussage zu verwässern).
- **Warnhinweise** offen mitführen, z.B.: „statische Steuerung — kappt Spitzen nur eingeschränkt" `[MARTIN: bestätigen, ob rein statische Residential-Batterie überhaupt sinnvoll Spitzen kappt — Kernannahme des Algorithmus]`; „Betonsockel nötig (+€X)"; „separater Wechselrichter nötig (+€X)"; „Leistung des Kandidaten reicht nicht für alle Spitzen".

### 3.9 ROI & Förderung

- `totalInvestment` = `usableCapacityKwh × pricePerKwh` + ggf. `foundationCost` + ggf. `extraInverterCost` + ggf. `installationCost`.
- **Revision K4 (26.09.2026) — Installationspauschale als Kostenbaustein.** Jedes Katalog-Gerät trägt einen Installations-Baustein (`battery_cost_components`, Art `installation`: Heim · Gewerbe bis ~110 kWh · ~190–260 kWh · ≥ 500 kWh; Zuordnung Heim → Heim, Gewerbe nach nutzbarer Kapazität < 150 / ≤ 400 / > 400 kWh). Der Loader reicht den Preis als `BatteryCandidate.installationCost` in die Investition. **Freigabe nur mit bepreister Installation** (Trigger `battery_catalog_guard_components`, gilt auch gegen `service_role`/`postgres`; der Preis-Trigger verhindert das nachträgliche Leeren). Tragen nur manche Kandidaten einer Analyse eine Pauschale, weist `AnalysisResult.installationCoverage` (`installation_partial` + Geräte ohne) das als benannte Einschränkung aus — keine stille Mischung. Report: eigene Zeile „Installationspauschale (Richtwert)" mit Preisstand; „exkl. Installation" steht nur noch an einem Gerät ohne Pauschale. Die Pauschale ist ein Richtwert, kein Angebot.
- **Revision Horizont & Förderung im Wizard (27.09.2026).** Die Tarif-Station trägt einen Abschnitt „Annahmen für die Wirtschaftlichkeit" mit zwei optionalen Feldern je Zählpunkt: **Betrachtungshorizont** (ganzzahlig 1–30 Jahre, leer = 10) und **Förderung** als Prozent der Investition ODER Fixbetrag in € (nie beides; leer = keine Förderung). Gespeichert im Zählpunkt-Entwurf unter den Feldnamen des Contracts (`horizonYears`, `subsidyPercent`, `fixedSubsidyEur` + `fixedSubsidyPriceBasis`, Fixbetrag netto wie H3); `run-from-draft.ts` reicht sie als `horizonYears` bzw. `FinancialParams` in die Engine. Die %-Basis ist die im Report gezeigte Investition (Privat brutto, Gewerbe netto — beim Prozentsatz gleichwertig, beim Fixbetrag über die Basis umgerechnet). **Die Förderung ist auf die Investition begrenzt, `netInvestment` nie < 0** (vorher additiv ohne Obergrenze, `netInvestment` konnte negativ werden). Report: bei eingetragener Förderung die Zeilen „Förderung (von Ihnen eingetragen)" und „Nettoinvestition nach Förderung" in Empfehlungs- und Wege-Kapitel, Spalte „Nach Förderung" in der Gerätetabelle, jeweils mit dem Satz „Nettoinvestition nach einer von Ihnen eingetragenen Förderung — keine geprüfte Zusage."; Amortisation und „Netto über N Jahre" rechnen überall auf dieser Nettoinvestition. Ohne Eintrag ist der Report bitgleich zum Stand davor. ~~Steuerfelder (IFB, Steuersatz, AfA) bleiben im Wizard ausgespart (Folge-PR).~~ Gebaut, s. Revision Steuerwirkung. Die Engine kennt keine Gerätelebensdauer/Degradation — ein Horizont > 10 Jahre rechnet die Jahresersparnis unverändert weiter, ohne Ersatzinvestition.
- **Revision Gesamtanlage nach Steuer (23.12.2026).** Mehrere Anlagen (geplante PV und Speicher) zusammen: `combinedPayback(plants, H)` (`engine/src/roi`), je Anlage Basis B_k (Investition nach Förderung bzw. vor Förderung für Schritt 1), Ersparnis S_k und Steuerangaben oder keine. Cashflow im Jahr j = Σ_k (mit Steuer: `afterTaxCashflow(j, B_k, S_k, tax_k)`, jede Anlage mit ihrer eigenen Abschreibungsdauer; ohne: S_k); Rückzahlzeit, wo Σ Cashflows Σ B_k erreichen (im Jahr linear, nach der längsten Abschreibung konstant), ohne jede Steuerangabe Σ B_k ÷ Σ S_k; Netto über H = Σ der Einzelwerte. Mit einer Anlage exakt `calculateRoi` bzw. die Steuerwirkung (Test). Kontrollwerte (H 10, 23 %, IFB 15 %; 173.500 € / 27.137,50 € / 20 Jahre und 26.590 € / 3.117,70 € / 10 Jahre): vor Steuer 6,613 Jahre / 102.462 €, nach Steuer 7,458 / 65.846 €, mit Förderung 20.000 + 2.000 nach Steuer 6,709 / 84.327 €. Benutzt nur die Kurzfassung (Gesamtrechnung); bestehende Funktionen und `ENGINE_VERSION` unverändert. Richtwert, keine Steuerberatung, gilt bei Gewinn.
- **Revision Steuerwirkung nur mit Abschreibungsdauer (23.12.2026).** Der Nach-Steuer-Richtwert des Speichers wird nur noch bei Steuersatz UND Abschreibungsdauer gerechnet; der IFB bleibt optional (`taxAssumptionsOf`, dieselbe Regel wie bei der geplanten PV, `readDraftPlannedPvTax`). Grund: mit Steuersatz und IFB, aber ohne Dauer war die Ersparnis voll versteuert, die Abschreibung aber nicht gegengerechnet — der Speicher sah nach Steuern zu schlecht aus. Fehlt nur die Dauer, entfallen `perBattery[].taxEffect` und `assumptions.tax`; die Vor-Steuer-Zahlen, Reihung und Empfehlung sind unverändert, ebenso die PV-Steuer. Gespeicherte Ergebnisse werden nicht umgerechnet. Formular: Hinweis „Ohne Abschreibungsdauer rechnet der Report für den Speicher keine Steuerwirkung.", keine vorbelegte Dauer. `ENGINE_VERSION` 1.9.21-mvp, kein Bündel-Sprung.
- **Revision Steuerwirkung (27.09.2026) — ersetzt die Zeilen `taxBenefit` und `netInvestment` darunter.** Die Steuerwirkung wird **nie** von der Investition abgezogen; Amortisation und „Netto über N Jahre" bleiben vor Steuern (nach Förderung). Daneben steht ein eigener **Nach-Steuer-Richtwert** (`perBattery[].taxEffect`, Angaben in `assumptions.tax`), gerechnet nur bei Steuersatz UND (IFB oder Abschreibungsdauer) — **⚠ revidiert 23.12.2026, s. Revision Steuerwirkung nur mit Abschreibungsdauer**. Mit Basis B = Investition nach Förderung, t = Steuersatz, S = Einsparung/Jahr vor Steuern, n = Abschreibungsdauer, H = Horizont: IFB-Wirkung = IFB % × B × t, einmalig im Jahr 1; Cashflow nach Steuern im Jahr j = S × (1 − t) + (j ≤ n ? B/n × t : 0) + (j = 1 ? IFB-Wirkung : 0); daraus „Amortisation nach Steuern" (kumuliert ≥ B, im Jahr linear) und „Netto nach Steuern über H Jahre" (Σ Cashflows − B). Vorher: `taxBenefit` auf die Investition VOR Förderung, volle AfA über den Horizont von der Investition abgezogen, Einsparung unversteuert. Wizard: drei optionale Felder (IFB %, Steuersatz %, Abschreibungsdauer 1–30 Jahre) nur im Gewerbepfad; im Privatpfad liest `run-from-draft.ts` sie nicht (`category`). Report: Block „Steuerliche Wirkung (Richtwert)" im Empfehlungskapitel getrennt von der Förderzeile, Gerätekapitel nennt die Amortisation nach Steuern der Tabellengeräte im Text (eine neunte Tabellenspalte passt nicht in die Seitenbreite), Annahmen-Tabelle mit eigenen Steuerzeilen und dem Label „Nettoinvestition nach Förderung". Bündel-Fassung 14, `ENGINE_VERSION` 1.6.0-mvp.
- **Revision Förderung pro kWh (27.09.2026) — dritter Förder-Modus neben % und Fixbetrag.** Wizard: „€ pro kWh" mit 1 bis 3 Programmzeilen (Bezeichnung optional ≤ 60 Zeichen, € pro kWh Pflicht, max. kWh und max. % der Investition optional); die drei Modi schliessen einander aus. Entwurf: flache Schlüssel `subsidyProgram{1–3}Label/EurPerKwh/MaxKwh/MaxPercent` + `subsidyProgramsPriceBasis` (Satz netto gespeichert wie der Fixbetrag). Engine, je Gerät i mit kWh_i = nutzbare Kapazität (der Katalog führt nur diese) und I_i = Investition: Programm p F_p,i = min(Satz_p × min(kWh_i, maxKwh_p ?? ∞), maxPct_p × I_i ?? ∞); F_i = min(Σ_p F_p,i, I_i); `netInvestment` = I_i − F_i. Amortisation, „Netto über H Jahre", Steuerbasis und Reihung/Empfehlung laufen damit je Gerät auf dessen eigener Nettoinvestition. Contract: `perBattery[].subsidyProgramAmounts` (F_p,i vor dem Deckel) und `assumptions.subsidyPrograms`. Report: je Programm eine Zeile mit Parametern und Betrag, bei Überdeckung eine Zeile „Begrenzt auf die Investition", ergänzter Hinweis „Voraussetzungen und Kombinierbarkeit der Programme bitte beim Fördergeber prüfen."; Annahmen-Tabelle mit den Programmen. **Rundung, in allen Modi:** angezeigte Nettoinvestition = angezeigte Investition − angezeigte Förderung auf den ganzen Euro (vorher je Zahl für sich gerundet, z. B. € 7.691 / −€ 3.846 / € 3.846). Keine Förderdatenbank, keine vorbelegten Programme, keine Prüfung von Voraussetzungen. Bündel-Fassung 15, `ENGINE_VERSION` 1.7.0-mvp.
- **Nachtrag Geplante PV: Förderung und Steuerwirkung (23.12.2026).** PV-Station (nur bei geplanter PV), im Formular der Investition: „Förderung PV-Anlage" (`pvSubsidyEurNet`, netto, > 0 und höchstens die Investition, nur bei zugesagter oder sicherer Förderung) und — nur Gewerbe — „Abschreibungsdauer PV-Anlage" (`pvDepreciationYears`, ganzzahlig 1–30). Keine Vorgabe; ohne Investition werden beide abgewiesen. `plannedPvValue` trägt `subsidyEur` und `tax` (Steuersatz und IFB der Tarif-Station, Abschreibungsdauer der PV; nur Gewerbe mit Steuersatz UND PV-Dauer); `amortizationYears` = (Investition − Förderung) ÷ Jahreswert. Die Steuerwirkung rechnet dieselbe Engine-Formel wie beim Speicher (`calculateTaxEffectForBasis`), im Report auf den Jahreswert, den Vorderseite und Vorschlag nennen (beim eigenen Vertrag zum neuen Vertragspreis). Zeigt der Report Steuerangaben des Speichers, gelten deren Steuersatz und IFB auch für die PV. Keine Förderdatenbank, kein vorbelegter Satz; `ENGINE_VERSION` unverändert (keine bestehende Zahl bewegt).
- **Förder- & Steuereffekte** aus `FinancialParams` `[MN]` (alle optional, transparent ausgewiesen):
  - `subsidyAmount` = `fixedSubsidyEur` bzw. `subsidyPercent × totalInvestment` (direkte Förderung, mindert die Investition).
  - ~~`taxBenefit` = Steuereffekt aus **Investitionsfreibetrag** (IFB) und **Abschreibung** (AfA) — vereinfacht: `(investitionsfreibetragPercent × totalInvestment + jährliche AfA) × taxRatePercent`, über den Betrachtungszeitraum. **Kennzeichnung als vereinfachte Rechnung, keine Steuerberatung**; hängt vom `taxRatePercent` des Betriebs ab (`[MARTIN]`/`[ANNAHME]` sinnvolle Defaults + Quelle).~~ Überholt durch die Revision Steuerwirkung: `taxBenefit` ist heute die IFB- plus AfA-Wirkung im Horizont auf die Investition nach Förderung, rein informativ.
  - **Ohne Angabe (Klärung):** Sind `FinancialParams`-Felder nicht gesetzt, wird `subsidyAmount`/`taxBenefit` intern als `0` berechnet — **aber** im Ergebnis über das Flag `taxEffectsIncluded` (§3.10) von „geprüft und Null" unterschieden. Report/UI zeigen dann **keine** Zeile „steuerlicher Vorteil: €0" (suggeriert eine Prüfung, die nicht stattfand), sondern lassen den Posten aus bzw. kennzeichnen „keine Angabe". Verhindert, dass eine synthetische oder unvollständige Eingabe einen nicht validierten Steuervorteil vorgaukelt.
- ~~`netInvestment` = `max(0, totalInvestment − subsidyAmount − taxBenefit)`~~ `netInvestment` = `max(0, totalInvestment − subsidyAmount)` (Revision Steuerwirkung), `subsidyAmount` höchstens `totalInvestment` (Revision 27.09.2026).
- `amortizationYears` = `netInvestment ÷ totalSavingPerYear`.
- `netSavingOverHorizon` = `totalSavingPerYear × horizonYears − netInvestment`.
- **Finanzierungsmodelle:** Kauf (Einmalinvestment) im MVP; **Subscription/Contracting als Vergleichsansicht** vorsehen (monatliche Rate statt CAPEX) `[ANNAHME: einfache Gegenüberstellung im MVP, detaillierte Contracting-Modelle v2]`.

### 3.10 Engine-Ausgabe-Contract

```ts
type AnalysisResult = {
  current: {
    annualPeakKw: number;
    monthlyPeaksKw: number[];      // 12
    billedKw: number;              // gem. billingModel
    leistungspreisCostPerYear: number;
  };
  peaks: { top: Array<{ ts: string; kw: number }>; distribution: /* … */ };
  perBattery: Array<{
    battery: BatteryCandidate;
    newBilledKw: number;
    leistungspreisSavingPerYear: number;
    // selfConsumptionSavingPerYear / loadShiftSavingPerYear: entfallen mit der §3.7-Revision 25.09.2026
    energySavingPerYear: number;        // volle Kostendifferenz der Netzreihen, hochgerechnet
    energySavingOverCoveredPeriod: number;
    energySavingBasis: 'full_price' | 'energy_price_only';
    totalSavingPerYear: number;
    totalInvestment: number;
    subsidyAmount: number;
    taxBenefit: number;                 // [MN] Effekt aus IFB + AfA (vereinfacht)
    taxEffectsIncluded: boolean;        // false = FinancialParams nicht gesetzt → taxBenefit=0 bedeutet "keine Angabe", nicht "geprüft"
    netInvestment: number;              // Revision Steuerwirkung: nach Förderung, ohne Steuerwirkung
    taxEffect?: { ifbEffect: number; annualDepreciationEffect: number; amortizationYearsAfterTax: number; netSavingOverHorizonAfterTax: number };
    amortizationYears: number;
    netSavingOverHorizon: number;
    warnings: string[];
    dispatchTrace?: /* aggregierte Zeitreihe für Charts */;
  }>;
  recommendation: { batteryId: string; rationale: string };
  assumptions: {                    // für Transparenz-Panel & Editierbarkeit
    roundTripEfficiency: number;
    horizonYears: number;
    energyPriceCtPerKwh: number;
    einspeiseverguetungCtPerKwh: number;
    billingModel: BillingModel;
    tax?: { taxRatePercent: number; investitionsfreibetragPercent: number | null; depreciationYears: number | null };
    // …
  };
  dataQuality: { coveredDays: number; gapsInterpolated: number; warnings: string[] };
};
```

Die Engine ist **rein**: gleiche Eingabe → gleiche Ausgabe, keine Seiteneffekte, kein I/O. 100% unit-testbar mit synthetischen und echten Lastgängen.

### 3.11 Test-Strategie (Fixtures) — Voraussetzung für das M1-Gate

Ein einzelnes synthetisches Profil reicht **nicht**: Es testet nur Spitzenkappung (Schritt 2) und lässt zwei der drei Ersparnis-Komponenten aus Prinzip 2 (Eigenverbrauch, tarifbewusstes Laden) bei jedem Testlauf unbemerkt auf 0 stehen — das fiele frühestens bei Martins realen (meist PV-haltigen) Daten auf, also **nach** dem M1-Gate statt davor.

**Mindestens drei synthetische Lastprofile** (z. B. Bäckerei mit Morgen-Ramp):
1. **Basis** — kein PV, flacher Tarif. Testet ausschließlich Spitzenkappung (Schritt 1–2, §3.6.1).
2. **Basis + PV-Profil** — testet den Eigenverbrauchs-Pfad inkl. Spitzen-Reserve (Schritt 3–4).
3. **Basis + HT/NT-Tarif-Fenster** — testet tarifbewusstes Laden (Schritt 5, `loadShiftSavingPerYear`).

**Zusätzlich (Regressionstest Tarif-Strategie, §3.5):** dieselben Profile einmal mit `billingModel: 'annual_max'` und einmal mit `'monthly_max_average'` rechnen. Erwartung: Die Ersparnis unter `monthly_max_average` liegt spürbar unter der unter `annual_max` (Kappung eines einzelnen Peaks senkt den Mittelwert nur um ~1/12) — bestätigt die zentrale Tarif-Korrektheits-These aus §3.5 im Code, nicht nur auf dem Papier.

Erst wenn alle vier Kombinationen grün sind, gilt M1 als „getestet" im Sinne von §9/§10 — unabhängig davon, ob Martins echter Datensatz schon vorliegt.

---

## 4. Datenmodell / Supabase-Schema

**Grundsatz:** Öffentlicher Funnel schreibt nichts (client-side). Erst bei Lead-Abgabe entsteht ein Datensatz. Im Portal gilt RLS, Mandant = Installateur.

### 4.1 Öffentliches Lead-Schema (nicht mandantiert)

```sql
-- Kalkulator-Nutzung persistiert NUR bei bewusster Lead-Abgabe mit Einwilligung.
-- Kein Tenant, restriktiver Insert-Only-Zugriff, Rate-Limit auf API-Ebene.
leads (
  id                uuid pk,
  created_at        timestamptz,
  contact_name      text,               -- Pflichtfeld [MN]
  contact_email     text,               -- Pflichtfeld [MN]
  contact_phone     text,
  contact_function  text,               -- [MN] Funktion/Rolle im Unternehmen (Pflichtfeld)
  company           text,               -- [MN] Unternehmen
  site_type         text,               -- 'bakery' | 'restaurant' | 'carpenter' | 'hotel' | 'retail' | …
  region            text,
  consent_dsgvo     boolean,            -- [MN] explizite Einwilligung (nicht vorausgewählt), Pflicht
  consent_at        timestamptz,        -- [MN] Zeitpunkt der Einwilligung
  consent_version   text,               -- [MN] Version der Datenschutzerklärung/Einwilligungstext
  lead_channel      text,               -- [MN] 'direct' (→ COOLiN) | 'partner' (→ installer)
  analysis_snapshot jsonb,              -- AnalysisResult zum Zeitpunkt der Abgabe (mit Consent)
  raw_load_data_ref text,               -- optionaler Storage-Verweis, NUR bei separater Consent
  status            text,               -- 'new' | 'assigned' | 'contacted' | 'closed'
  assigned_installer_id uuid null       -- Promotion ins Mandanten-Schema
)
```

### 4.2 Mandanten-Schema (RLS, Tenant = `installer_id`)

```sql
installers (
  id uuid pk, name text, company text, region text,
  white_label_config jsonb,            -- Branding, Subdomain/Domain [v2]
  created_at timestamptz
)

sites (
  id uuid pk,
  installer_id uuid fk → installers,   -- Tenant-Schlüssel (RLS)
  name text, type text,                -- Site-Typ von Anfang an taggen (ML-Fundament)
  netzbetreiber text,
  tariff_params jsonb,                 -- aus der Rechnung
  created_at timestamptz
)

load_data (                            -- kritisch: von Tag 1 persistieren (konsentiert)
  id uuid pk,
  site_id uuid fk → sites,
  ts timestamptz,                      -- IMMER UTC
  grid_power_kw numeric,
  source text                          -- 'csv_upload' | 'live_meter'[v2] | 'api'[v2]
)

pv_data (                              -- optional
  id uuid pk, site_id uuid fk, ts timestamptz, pv_generation_kw numeric
)

analyses (                             -- gecachte Ergebnisse
  id uuid pk, site_id uuid fk,
  calculated_at timestamptz,
  result jsonb                         -- AnalysisResult
)
```

### 4.3 Referenzdaten (plattform-eigen, read-mostly)

```sql
battery_catalog (                      -- Martins Katalog; später pro Mandant überschreibbar [v2]
  id uuid pk, name text, manufacturer text, class text,
  usable_capacity_kwh numeric, max_power_kw numeric,
  round_trip_efficiency numeric, price_per_kwh numeric,
  inverter_included bool, extra_inverter_cost numeric,
  requires_foundation bool, foundation_cost numeric,
  control_type text, active bool
)

-- Optional: bekannte Tarif-Profile als Vorbelegung (die WAHRHEIT bleibt die Rechnung).
tariff_profiles (
  id uuid pk, netzbetreiber text, netzebene text,
  billing_model text, min_billable_kw numeric,
  default_leistungspreis_eur_kw_year numeric, valid_from date, source_note text
)
```

**RLS-Policies:** Für alle Mandanten-Tabellen `installer_id`-Isolation (direkt oder via Join auf `sites`). Referenzdaten öffentlich lesbar, schreibend nur Admin. `leads` insert-only für den öffentlichen Client, lesend nur Admin/zugeordneter Installateur.

---

## 5. Kalkulator-Flow (öffentliche Oberfläche)

Vier Schritte, intuitiv, mobil-/tablet-tauglich:

1. **Lastgang hochladen** — CSV/XLSX. Auto-Erkennung von Format & Struktur; bei Uneindeutigkeit Mapping-Bestätigung. Client-side, kein Upload ans Backend.
2. **Tarif & Ziel** — Werte aus der Netzrechnung eintragen (Leistungspreis, Netzebene, Abrechnungsmodell-Auswahl, Arbeitspreis, Einspeisevergütung, optional Niedertarif-/HT-NT-Fenster `[MN]`). PV-Profil optional hochladen. Optional: Förderung, Investitionsfreibetrag, Abschreibung `[MN]`. Sinnvolle Defaults, alle editierbar.
3. **Analyse läuft** — Web Worker, ohne Tab-Freeze, kurzer Fortschritt.
4. **Ergebnis** — Report (§6). CTA: „Kostenloses Angebot anfordern" → Lead-Erfassung (§5.1). Nur hier entsteht ein persistenter Datensatz, mit Einwilligung.

### 5.1 Lead-Erfassung, Einwilligung & Datenschutz `[MN]`

Ausgelöst durch Martins Review. **Pflichtfelder** bei Lead-Abgabe: Name, E-Mail, **Funktion/Rolle im Unternehmen**, Unternehmen; optional Telefon. Ohne explizite **DSGVO-Einwilligung** (Checkbox, *nicht* vorausgewählt, mit Link zur Datenschutzerklärung) kann kein Lead abgesendet werden.

**Präzise Datentrennung** (löst den scheinbaren Widerspruch „Kontaktdaten erfassen" vs. „nur anonym verarbeiten" auf):
- **Verbrauchsdaten (Lastgang/PV):** werden im öffentlichen Rechner **client-side** verarbeitet und **nicht an den Server übertragen**. Das ist die ehrliche, kommunizierbare Aussage — kein pauschales „anonym".
- **Kontaktdaten:** sind personenbezogen; sobald Name/Funktion/Firma erfasst werden, ist die Person **nicht anonym**. Erfassung nur mit expliziter Einwilligung und klarer Zweckbindung (Kontaktaufnahme durch COOLiN bzw. den Fachpartner).
- **Optionaler Analyse-Snapshot / Rohdaten-Upload:** nur mit **separater, zusätzlicher** Einwilligung (z. B. „Analyse für ein Angebot speichern"). Für spätere Modell-/Auswertungszwecke werden diese Daten pseudonymisiert bzw. aggregiert.

**Kommunizierte Formulierung (Vorschlag, rechtlich final zu prüfen):** „Ihre Verbrauchsdaten werden ausschließlich in Ihrem Browser zur Berechnung verwendet und nicht übertragen. Ihre Kontaktdaten speichern wir nur mit Ihrer Einwilligung, um Sie zu einem Angebot zu kontaktieren."

`[MARTIN/rechtlich]` Datenschutzerklärung + finaler Einwilligungstext (Versionierung via `consent_version`) sind vor Livegang zu erstellen — siehe §8.

---

## 6. UI, Design & Report-Spezifikation

### 6.1 Design-Prinzipien (bindend, beide Oberflächen)

**Zwei Oberflächen, gegensätzlicher Charakter — bewusst nicht identisch gestalten:**
- **Öffentlicher Rechner (§5):** darf glänzen und animieren (Energiefluss-Visualisierung); Ziel ist Konversion + Vertrauen. **Mobile-first** — ein Endkunde stößt oft auf dem Handy darauf.
- **Report (§6.2) + Portal:** ruhig, datendicht, seriös; kein verspieltes Dashboard bei einer Investitionsentscheidung über fünfstellige Beträge. **Desktop-first, Tablet Pflicht** (Installateur zeigt den Report am Tablet beim Kunden vor Ort); Mobile nur als reduzierte Read-Only-Ansicht.

**Weitere bindende Regeln:**
- **Akzentfarbe als CSS-Variable** — White-Label: Fachpartner setzen ihre Markenfarbe. Nie hartkodiert.
- **Farbe im Report ist Information, kein Dekor:** semantische Farben (Ersparnis grün, Kosten/Warnung rot/bernstein) sparsam einsetzen, damit die Signalwirkung erhalten bleibt.
- **Tabellarische Ziffern** (`font-variant-numeric: tabular-nums`) für alle Finanz-/Lastwerte — Pflicht, sonst springen Beträge in Spalten und lassen sich nicht vergleichen.
- **Komponenten:** anpassbare Primitives, deren Code im Repo liegt (kein Fremd-Look, barrierefrei) — Voraussetzung für White-Label.
- Animation nur auf der Marketing-Seite, sparsam; der Report bleibt statisch-ruhig.

**Konkrete Tokens (Farben, Fonts, Bibliotheken, Referenz-Tools): siehe `DESIGN.md`.** Bewusst ausgelagert, weil sie sich schneller ändern als die Fachlogik und pro White-Label-Partner variieren.

### 6.2 Report-Spezifikation

**Charakter:** ruhig, datendicht, seriös (Investitionsentscheidung, kein verspieltes Dashboard). Verspielte/animierte Energieflüsse gehören auf die **Marketing-Seite**, nicht in den Ergebnis-Report.

**Kern-Kennzahl (oben, „die weh tut"):**
> „Ihre teuerste Lastspitze: X kW — Mehrkosten: €Y/Jahr."

**Empfehlungs-Karte:** Modell + Klasse, Kosten (inkl. Sockel/Wechselrichter), jährliche Ersparnis (aufgeschlüsselt Spitze/Eigenverbrauch), Amortisation, offene Warnhinweise.

**Charts (nach Wichtigkeit):**
1. **Lastgang mit Kapp-Linie** — Kurve, teuerste Spitzen markiert, Kapp-Schwelle eingezeichnet. **Anklickbar:** Klick auf Spitze → Detail (Zeitpunkt, kW, Kosten, ob abgefangen).
2. **Kostenvergleich mit/ohne Batterie** über Horizont — Leistungspreis- und Eigenverbrauchsanteil getrennt sichtbar.
3. **Tages-Energiefluss** (Netz/PV/Batterie/Verbrauch über 24 h) — hier ist eine leichte Interaktion/Animation sinnvoll.

**Transparenz & Interaktivität (Abhebung von Batterierechner):**
- **Jede Kernzahl aufklappbar zur Rechenweise** (Annahmen + Formel).
- **Editierbares Annahmen-Panel** (Wirkungsgrad, Entladetiefe, Batteriepreis, Abschreibung, Förderung, Abrechnungsmodell) → Ergebnis rechnet live neu.
- **2–3 Alternativen** zur Empfehlung aufklappbar.
  - *Revision 26.09.2026 (PDF-Report):* die Gerätetabelle zeigt auch im PDF höchstens 3 Alternativen samt Abstand zur Empfehlung, darüber „N Geräte geprüft, davon M im Betrachtungszeitraum wirtschaftlich." (vorher alle Geräte — 34 überlagerten Kurve und Text); rechnet sich keines: „Lohnt sich ein Speicher? — Derzeit nicht", „Bestes Gerät im Katalog", Vorschlagspunkt „Mit Speicher und Ladesteuerung" ohne Einladung.
- **Hindsight-Hinweis (Pflicht, §3.6):** Beim Eigenverbrauchs-/Lastverschiebungs-Anteil ein unaufdringlicher Hinweis, dass dieser Wert mit vollem Rückblick auf das Jahresprofil berechnet ist (Bestmarke) und eine reale, rein reaktive Steuerung ohne Prognose ([v2] Predictive Dispatch) davon abweichen kann. Der Leistungspreis-/Spitzenschutz-Anteil ist davon **nicht** betroffen. **⚠ Revision 25.09.2026 (§3.7 PR 3):** ersetzt durch den Fahrplan-Hinweis an der Aufschlüsselung (Vorabend-Planung; Leistungspreis-Anteil als Obergrenze), s. §3.7.

**Export:** PDF-Report (Installateur nimmt etwas zum Dalassen mit) + CSV-Export der Ergebnistabelle. **Responsive** (Tablet beim Kunden vor Ort).

---

## 7. Was NICHT im MVP ist (bewusst)

`[v2]`-Aufsätze, architektonisch vorzusehen, aber jetzt nicht gebaut und **nicht** entscheidungsleitend:

- Live-Anbindung Zähler/Wechselrichter (Modbus/REST), Echtzeit-Monitoring, regelbasiertes/ML-Dispatch, Batterie-Steuerung.
- Rechnungs-Upload mit OCR (MVP: Werte manuell eintippen).
- Mathematische Ko-Optimierung von Peak/Eigenverbrauch/Lastverschiebung (MVP: priorisierte Heuristik).
- Preisgetriebenes **Entladen** / Spot- bzw. dynamische Preis-Arbitrage `[MN]` (tarifbewusstes **Laden** ist im MVP, §3.6/§3.7).
- Energiegemeinschaften, umspannwerkübergreifender Handel, VPP-Dispatch-Signal (nur **ein** Architektur-Haken: der spätere Controller kann ein externes Dispatch-Signal empfangen).
- White-Label-Subdomains/Custom-Domains, mandanten-eigene Batteriekataloge/Tarife.
- ESG/CSRD-Export der Report-Zahlen.
- Mobile Upload-Alternativen (Foto der Rechnung / OCR, „Analyse auf Desktop fortsetzen"-Link) — der Datei-Upload im MVP ist Desktop-orientiert.
- Mehrsprachigkeit / DE-/CH-Tarifpakete (Engine ist vorbereitet, Daten kommen später).

---

## 7a. Anstehende Bauabschnitte aus `Fahrplan_2026.md`

Seit 20.07.2026 ist `Fahrplan_2026.md` (Repo-Root) kanonisch für Reihenfolge/Umfang aller Bauabschnitte. Drei davon betreffen den Kalkulator direkt:

- **B10 — Kalkulator ans Entitlement-System. ✅ GEBAUT (22.07.2026), B10-1 + B10-2.** Der separate, DB-lose Zugangscode ist abgelöst; der Kalkulator hängt an derselben `platform.entitlements`-Infrastruktur wie der Monitor. Fachliche Tiefe unten.
- **B11 — Kalkulator auf Verordnungssätze umstellbar machen. ✅ GEBAUT (21.07.2026).** Tarifsätze als getypte, versionierte Datenschicht statt hartkodierter Annahmen, damit eine Sätze-Änderung (Nov/Dez 2026) eine Konfigurationsänderung ist, kein Umbau unter Zeitdruck. Fachliche Tiefe unten.
- **B14 — Analyse-Persistenz. ✅ GEBAUT (24.07.2026), B14-1 + B14-2.** Auslegung und Prognose-Baseline werden serverseitig eingefroren. Fachliche Tiefe unten.

### §7a.3 B10 — Zugang über das Entitlement-System (gebaut)

**Fundorte:** `apps/web/lib/kalkulator/access.ts` (+ `access.test.ts`, die Zugangsentscheidung) · `apps/web/app/(site)/[locale]/peak-shaving/kalkulator/rechner/page.tsx` (der Routenschutz) · `apps/web/components/peak-shaving/calculator-access-request.tsx` (der Anfrage-Zustand) · `apps/web/lib/auth/{config,actions,server-helpers}.ts` + `components/auth/login-form.tsx` + `app/(site)/[locale]/anmelden/page.tsx` (das Rücksprungziel) · `apps/web/lib/admin/config.ts` (`CODE_PRODUCT_KEYS`) · `apps/web/app/(site)/[locale]/konto/page.tsx` (Produktanzeige + Einlöseweg) · `packages/db-tests/src/calculator-pro-entitlement.test.ts` (Produkt-Isolation). **GELÖSCHT:** `apps/web/lib/kalkulator-access.ts` und `apps/web/components/peak-shaving/calculator-gate.tsx`. **Keine Migration, kein Schema** — `apps/website` (der Rechner selbst) ist unangetastet.

**(a) Der Produktschlüssel wurde nicht angelegt, sondern erstmals benutzt.** `platform.product_key` führt `calculator_pro` seit T4-1: `platform` wurde von Anfang an für beide Produkte gebaut. Ein `ALTER TYPE … ADD VALUE` wäre deshalb entweder ein Fehler oder ein Nichts gewesen — und stünde 2027 als Beleg für eine Änderung da, die nie stattgefunden hat. Was tatsächlich fehlte, war der **Aufruf**: bis dahin war jede Entitlement-Invariante ausschliesslich mit `monitor` geprüft. „Der Parameter trägt den zweiten Wert schon mit" ist eine Behauptung über eine Funktion, die nie mit ihm aufgerufen wurde.

**(b) Die neue Gefahr ab dem zweiten Produkt ist die Produkt-Isolation.** Solange nur `monitor` existierte, konnte eine vergessene `product`-Bedingung nirgends auffallen — jede Zeile gehörte demselben Produkt. Ab zwei Produkten ist dieselbe Lücke ein **stilles Verschenken**: ein Monitor-Abonnent bekäme den Kalkulator gratis, und niemand bemerkte es, weil beide Zugänge „funktionieren". Deshalb ist die Isolation in beide Richtungen als **Verhalten** abgesichert und nicht als Schema-Eigenschaft, und der Wächter wurde gemessen — die Bedingung testweise entfernt, genau vier Tests rot, danach wortgleich wiederhergestellt.

**(c) Der Zugang verlangt Sitzung UND Entitlement, gelesen über EINEN Wrapper.** `public.get_my_entitlement(p_product)` — derselbe, den die Kontoseite für den Monitor benutzt; das Produkt ist ein Parameter. Es gibt bewusst keinen zweiten Lesepfad und keine zweite Definition von „hat Zugang" (Invariante I1). Die Entscheidung fällt **server-seitig vor dem Rendern**; kein Browser-Client, keine `NEXT_PUBLIC_*`-Supabase-Env (Invariante J1).

**(d) Drei Zustände, und der dritte ist der eigentliche Entwurf.** *Nicht angemeldet* → Umleitung auf `/anmelden?next=<Zielroute>`. *Angemeldet ohne Freischaltung* → **eine eigene Seite, keine Umleitung**: wer angemeldet ist und trotzdem weggeschickt würde, liefe im Kreis; ein Fehler wäre es auch nicht, denn der Zustand ist normal. Sie erklärt, dass der Zugang auf Anfrage vergeben wird, führt auf `/kontakt?thema=peakShaving` und nennt die angemeldete Adresse — ein Grant hängt an genau einem Konto, und wer mit dem falschen von zweien angemeldet ist, sucht den Fehler sonst beim Zugang statt bei der Anmeldung. *Freigeschaltet* → der Rechner. **Im Anfrage-Zustand wird der iframe nicht gerendert** — er steht nicht hinter etwas, es gibt ihn im Markup nicht. Genau darin unterscheidet sich der Schutz vom abgelösten Gate, dessen Dialog eine Präsentationsschicht über einem ohnehin ausgelieferten Rechner war.

**(e) Fail closed.** Kann das Entitlement nicht gelesen werden, gilt „kein Zugang" — ein Lesefehler ist keine Zusage. Die Abwägung ist asymmetrisch: ein zu Unrecht Ausgesperrter sieht einen Kontaktweg und meldet sich, ein zu Unrecht Freigeschalteter meldet sich nie. Aus demselben Grund wird auf `=== true` verglichen und nicht auf „wahrheitswertig".

**(f) Der alte Code ist entfernt, nicht umgangen.** Die Datei mit dem Vergleich, der Dialog und die Textschlüssel sind gelöscht; es gibt keine Stelle mehr, an der ein Code eingegeben werden könnte. **Beim Nachprüfen zu wissen:** dieselbe Zeichenfolge existiert seit T4-3 zusätzlich als **Gutscheincode für `monitor`** in `platform.redemption_codes`. Der wirkt weiter — aber woanders: eingelöst auf `/konto`, schaltet er den Monitor frei und den Kalkulator nachweislich nicht. Ein zweiter Code gleichen Namens für `calculator_pro` ist nicht anlegbar (Codes sind produktübergreifend eindeutig).

**(g) Der Vergabeweg ist der bestehende Gutscheincode-Mechanismus.** `CODE_PRODUCT_KEYS` führt beide Produkte; `public.redeem_code` liest das Produkt aus der Code-Zeile, die entstehende Entitlement-Zeile trägt `source='manual'` und `valid_until=null`. Kein neuer Mechanismus, kein zweiter Einlösepfad. Als Folge steht der Einlöseweg auf `/konto` jetzt als eigener Abschnitt: im vorherigen „kein Monitor-Abo"-Zweig wäre er ausgerechnet für Monitor-Kunden unerreichbar gewesen — der Zustand des einen Produkts darf nicht darüber entscheiden, ob ein anderes freigeschaltet werden kann.

**(h) NICHT gebaut — und warum nicht.** **Kein Preis, kein Stripe-Checkout, kein Rabatt-/Promotionscode für `calculator_pro`:** ob der Kalkulator kostenlos bleibt oder verkauft wird, ist unverändert offen (§8, OP#1). Ein Platzhalterpreis wäre hier derselbe Fehler wie ein geschätzter Tarifsatz in §7a.2 — lieber fehlend als erfunden. **Kein Mandanten- oder Gruppenzugriff:** ein Grant hängt an genau einem Konto; `tenant_id` ist B13 und additiv, bewusst zurückgestellt. **Keine neue Registrierungs-UI:** die bestehende wird verlinkt. Offen bleibt dort ein Detail ohne Bruch — der Bestätigungsmail-Flow trägt kein Rücksprungziel, ein neu registrierter Nutzer landet auf `/konto` und geht von dort weiter; für den Normalfall (bestehendes Konto, abgelaufene Sitzung) führt `?next=` bereits zurück auf die Zielroute.

**(i) `apps/portal` wurde nicht reaktiviert, sondern gelöscht.** Der Ordner war seit dem ersten Prompt ein leeres Next-Gerüst ohne Abhängigkeit auf `shared` oder `engine` und ohne Vercel-Projekt. Der eingeloggte Teil ist faktisch in `apps/web` entstanden — Auth, Konto, Entitlements, Gutscheineinlösung und der Zugangsschutz liegen dort bereits. Eine zweite App für denselben Zweck wäre eine zweite Auth-Domain und ein zweites Deployment für nichts. Wo dieses Dokument „Portal" sagt, ist der eingeloggte Bereich von `apps/web` gemeint (s. §2 und §8, M4).

### §7a.2 B11 — Tarifsätze als Datenschicht (gebaut)

**Fundorte:** `packages/shared/src/tariff-catalog.ts` (die Datenschicht) · `apps/website/components/flow/{step-tariff,tarif-nicht-verfuegbar}.tsx` (Auswahl, Vorbelegung, Verweigerung) · `apps/website/components/report/tariff-source-note.tsx` (dauerhafter Herkunftsvermerk) · `packages/engine/src/tariff/no-catalog-dependency.test.ts` (der Wächter) · Anleitung zum Nachtragen: `DEPLOYMENT.md` §3a. **Keine Migration, kein Schema.**

**(a) Die Sätze liegen im Code, nicht in der Datenbank.** Was eine Datenbanklösung hier leisten müsste — Versionierung, Entwurf und Veröffentlichung, Unveränderlichkeit nach der ersten Verwendung, Nachvollziehbarkeit der Quelle, Prüfung durch eine zweite Person — leistet die Versionsverwaltung bereits vollständig. Hinzu kommt eine Bedingung, die eine Datenbank hier nicht erfüllen kann: die Engine bleibt nur rein, wenn die Sätze **ausserhalb** von ihr geladen werden, und der öffentliche Rechner rechnet vollständig im Browser. Ein Laufzeitabruf machte ihn entweder von einem Netzaufruf abhängig oder gäbe `anon` erstmals Zugriff auf `platform`. Eine Satzänderung ist dadurch **ein PR mit einer Datei** — genau das, was B11 bezweckt.

**(b) Ein fehlender Satz fällt LAUT aus, nicht still.** `TariffProfile` ist eine diskriminierte Union: ein Profil ist entweder `available` mit **allen** Preisfeldern oder `pending_regulation` mit **keinem** (typseitig erzwungen über `?: never`, abgesichert durch einen Compile-Time-Wächter im Modul). Eine Null an dieser Stelle rechnete still eine Ersparnis von null, statt zu sagen, dass nicht gerechnet werden kann. Die Datei prüft sich zusätzlich selbst (`validateTariffSets`: eindeutige Kennungen, überschneidungsfreie Gültigkeiten, vollständige bzw. leere Preisfelder) — das ist der eigentliche Schutz beim Nachtragen unter Zeitdruck.

**(c) Der Vorgabewert schlägt nie die echte Netzrechnung.** Prinzip 1 bleibt unangetastet. Die Auswahl von Netzbetreiber und Netzebene **belegt vor**; jedes Feld bleibt editierbar, das Annahmen-Panel (§6.2) wird nicht beschnitten. Woher ein Vorgabewert stammt, steht sichtbar daneben, und eine deutliche Abweichung des eingetragenen Werts erzeugt einen **neutralen Hinweis, keinen Fehler und keine Sperre** — ein Sondervertrag ist ein legitimer Grund. Im Ergebnis steht dauerhaft (auch im Druck), welcher Stand zugrunde lag und welche Felder selbst eingetragen wurden; ohne diese Angabe ist eine später archivierte Baseline nicht einzuordnen.

**(d) Netzebene 7 wird verweigert, nicht geschätzt.** Für NE 7 gibt es bis zur Tarifverordnung (SNE-T-V) keine Leistungspreise. Der Rechner **rechnet dort nicht** und sagt das im Klartext — ohne Zahl, ohne Betrag, ohne Grössenordnung, ohne „bis zu" —, mit einem Verweis auf `/warteliste`. Das ist der einzige ehrliche Weg aus dem Rechner in den Bestand: eine geschätzte Zahl wäre bequemer und würde genau das Vertrauen kosten, auf dem das Produkt aufbaut (dieselbe Zusage wie im Flaggschiff-Artikel und in den Artikel-Grafiken). Der Verweis ist ein **Angebot, keine Hürde** — der Rechner bleibt für jede andere Kombination vollständig benutzbar, und wer den Leistungspreis auf seiner Rechnung stehen hat, wählt „Netzbetreiber nicht angeben" und rechnet normal weiter. **Bewusst NICHT als NE-7-Vorgabewert geführt:** der heute geltende Satz für NE 7 *mit* Leistungsmessung — er gilt der Minderheit der bereits lastprofilgemessenen Anschlüsse, und ihn einem bisher pauschal abgerechneten Betrieb unterzuschieben wäre genau die Zahl, die aussieht wie eine Angabe und keine ist.

**(e) Wo keine belegbaren Sätze vorliegen, stehen keine.** Im ausgelieferten Stand `at-2026` ist genau **eine** Kombination belegt (Wiener Netze NE 3, aus dem Preisblatt WN-EX0105 Vers. 1/2026); alle übrigen — Wiener Netze NE 4–6 sowie Netz NÖ und Salzburg Netz vollständig — stehen als `not_yet_recorded` aus, weil kein Preisblatt vorliegt. Das ist kein Mangel des Bauabschnitts, sondern sein Ergebnis: die **Struktur** ist die Lieferung, die Zahlen kommen mit den Preisblättern und der Verordnung. Ein erfundener Vorgabewert wäre schlimmer als ein fehlender. Die Oberfläche unterscheidet die beiden Gründe (Verordnung fehlt vs. bei uns noch nicht hinterlegt) im Text: den einen mit Warteliste, den anderen mit dem Hinweis auf die eigene Netzrechnung.

**(f) Konfiguration an den Rändern, Determinismus im Kern.** `packages/engine` liest die Datenschicht **nicht** und bekommt keine Abhängigkeit darauf; Werte reisen als Parameter hinein. Das Gegenstück zur Regel „KI an den Rändern": eine Engine, die ihre eigenen Sätze holt, ist nicht mehr allein aus ihren Eingaben nachvollziehbar — und diese Nachvollziehbarkeit ist die Voraussetzung dafür, dass eine eingefrorene Baseline (§7a.1) 2027 überhaupt etwas belegt. Abgesichert durch einen Test, der die **tatsächlichen Importe** aller Engine-Dateien prüft (Modulpfad UND jeden exportierten Bezeichner, denn über den `shared`-Barrel wären sie sonst erreichbar) — nicht durch eine Paketgrenze, die ein relativer Pfad umginge.

**(g) Bündelformat Fassung 2.** `inputs` trägt zusätzlich `tariffSetId`, `tariffSetLabel`, `tariffSetValidFrom`, `tariffProfileKey` und `tariffOverriddenFields`. Die Preiswerte stehen weiterhin **denormalisiert** daneben — Regel (b) aus §7a.1 gilt wörtlich und war ausdrücklich auf diesen Abschnitt gemünzt; die Kennung ist Herkunftsangabe, kein Ersatz. Ein leeres `tariffOverriddenFields` heisst „Vorgabewerte unverändert übernommen", ein **fehlendes** Feld „kein Netzbetreiber gewählt" — zwei verschiedene Aussagen. Der Upload nimmt Fassung 1 **und** 2 an: ein bereits exportiertes Bündel darf nicht unbrauchbar werden.

### §7a.1 B14 — Analyse-Persistenz (gebaut)

**Fundorte:** `supabase/migrations/20260724150000_create_analysis_persistence.sql` (B14-1, die Ablage) · `packages/shared/src/{archive,analysis-bundle}.ts` (Archivierung + Austauschformat) · `apps/website/lib/bundle-export.ts` (Export) · `apps/web/app/admin/analysen/**` + `apps/web/lib/admin/{analyses,analysis-upload,analyses-actions}.ts` (Upload und Ansicht) · DB-Gate `packages/db-tests/src/analysis-persistence.test.ts`.

**(a) Einfrieren — die tragende Entscheidung.** `inputs` und `result` werden NIE nachgerechnet. Die Engine ändert sich (der Rechenkern ist seit M1 mehrfach korrigiert worden, zuletzt an der Kern-Kennzahl `billedKw`), und die Tarifsätze ändern sich spätestens mit der Tarifverordnung (B11) sowie der SNE-GV-Reform ab 1.1.2027 — die INNERHALB des Zehnjahreshorizonts jeder heute erzeugten Analyse liegt. Eine 2027 neu berechnete Baseline wäre eine Prognose, die 2026 niemand abgegeben hat; der Wirkungsnachweis vergliche dann die Messung eines Jahres gegen eine Erwartung, die im Licht desselben Jahres entstanden ist. Das ist kein Nachweis, sondern ein Zirkelschluss — und von aussen nicht zu erkennen. Eine verbesserte Rechnung ist deshalb eine **neue** Analyse mit `supersedes_id`, nie eine Änderung der bestehenden; ein Append-only-Trigger macht daraus eine DB-Invariante, die auch für `service_role` und `postgres` gilt.

**(b) Keine Verweise auf veränderliche Konfiguration.** Alle Tarifsätze, Batteriepreise und Annahmen liegen als WERTE in `inputs`, niemals als Fremdschlüssel auf eine Tarif- oder Katalogzeile. Ein solcher Verweis änderte die eingefrorene Baseline STILL mit, sobald jemand die Konfiguration pflegt: die Zeile sähe unverändert aus, ihre Bedeutung wäre eine andere. **Diese Regel gilt ausdrücklich auch für B11** — die Analyse kopiert die Sätze, sie verlinkt sie nicht; dasselbe für den Batteriekatalog (§8 OP#2) und jede künftige Annahmen-Verwaltung.

**(c) Export/Upload statt „Speichern" im Rechner.** Es gibt bewusst KEINEN „Analyse speichern"-Knopf im Rechner und KEINEN zweiten Rechner im Admin-Bereich. Der Rechner (`apps/website`) exportiert im Ergebnisbereich (§6.2) ein getyptes **Analyse-Bündel** (JSON, rein clientseitig erzeugt), ein Mensch lädt es im Admin-Bereich zusammen mit der Ursprungsdatei hoch. Zwei Gründe: Kalkulator und Admin-Bereich sind getrennte Anwendungen mit getrennten Sitzungen — ein Speichern aus dem Rechner heraus verlangte Auth in der zweiten Anwendung (das ist B10) oder eine zweite Rechner-Oberfläche; und die Archivierung einer betreuten Analyse ist eine **bewusste Handlung**, die kein Nebeneffekt jedes Rechenlaufs sein soll (der öffentliche Rechner läuft täglich mit Probedaten, und `analysis_kind` könnte die später nicht mehr von echten Auslegungen trennen). **Prinzip 4 bleibt damit unangetastet:** die Verbrauchsdaten verlassen den Browser nicht, das Bündel entsteht lokal.

**(d) Die Prüfsumme ist die einzige Bindung.** Das Bündel enthält die Ursprungsdatei NICHT — sie wird getrennt hochgeladen. Was beide aneinanderbindet, ist `sourceFileSha256` (SHA-256 über die UNKOMPRIMIERTE Datei). Der Upload lehnt eine nicht passende Datei ab und legt nichts an; die Datenbank RECHNET die Prüfsumme zusätzlich selbst nach. Ohne diese Bindung liesse sich eine Analyse mit einem fremden Lastgang archivieren, und der Fehler fiele frühestens 2027 auf.

**(e) Belegbare Engine-Fassung.** `engine_version` und `engine_commit_sha` sind Pflicht; der Commit kommt beim Bauen des Rechners aus `VERCEL_GIT_COMMIT_SHA`. Ein lokaler Lauf schreibt einen **erkennbaren Platzhalter** (nicht einen leeren String), und der Upload weist ihn ab: eine Baseline ohne belegbare Engine-Fassung ist 2027 nicht verwendbar, und der Fehler fiele beim Speichern niemandem auf.

**(f) §4 ist für diesen Bereich überholt.** Das Datenmodell in §4 stammt aus der Zeit vor der Plattform-Entscheidung. `platform.analyses` trägt deshalb **kein `installer_id`** — die Isolation läuft über das `platform`-Schema und `platform.is_admin()`, nicht über eine Spalte; ein `tenant_id` kommt additiv mit B13. Ebenfalls überholt: die dort skizzierte Ablage im Portal-Schema. Der Rest von §4 (Lead-Pfad) ist durch das Lead- und Einwilligungsfundament der Website-Bauabschnitte B1–B3 ersetzt.

**(g) Rechtlicher Vermerk, bindend.** Der archivierte Lastgang ist Vertragsdurchführungsdatum eines Geschäftskunden: er wurde überlassen, damit genau diese eine Auslegung entsteht. Eine Verwendung für einen **Branchen-Benchmark** ist ein EIGENER Zweck und muss ab dem ersten Fall in AGB und Auftragsverarbeitungsvereinbarung abgedeckt sein. B14 baut dafür bewusst **kein Kennzeichen** und **keine Auswertung** — eine vorhandene Schaltfläche lädt dazu ein, sie zu benutzen, bevor die Grundlage steht; und ein Kennzeichen, das niemand gesetzt hat, sieht später aus wie eine Einwilligung, die niemand erteilt hat.

---

## 8. Offene Punkte & Martin-Abhängigkeiten

| # | Punkt | Owner | Blockiert |
|---|---|---|---|
| 1 | **Ein echter Kunde:** Lastgang + echte Netzrechnung (+ idealerweise Batterie-Angebot) | Martin | Validierung der Engine, glaubwürdige Demo |
| 2 | Starter-Batteriekatalog (Felder gem. §3.1 `BatteryCandidate`), einige Residential + Commercial | Martin | Empfehlungslogik |
| 3 | Exakte Leistungspreis-Umrechnung Spitze→Kosten je Netzbetreiber (Wiener Netze, Netz NÖ, Salzburg): Modell + Mindestleistung + Benutzungsdauer | Martin | ROI-Korrektheit, `billingModel`-Default |
| 4 | CSV-Musterexporte der 3 Netzbetreiber **und** gängiger Wechselrichter (Fronius/SMA/Sungrow) | Martin | Parser-Abdeckung, Eigenverbrauchs-Genauigkeit |
| 5 | ~~Bestätigung: Kappt eine rein **statische** Residential-Batterie sinnvoll Spitzen?~~ **ERLEDIGT (OP#5).** Martin: nein — `static` ist eine Steuerungs-Konfiguration ohne Spitzenkappung (nur Eigenverbrauch/Lastverschiebung), Nachrüstung auf Peak-Shaving via Smartfox/iHome Manager möglich. Umgesetzt: `static` simuliert seit der Antwort reserve-frei (`cap=∞`/`socFloor≡0`), eigene Warnung, eigene Tests in `savings/attribute.test.ts`. Details: `CLAUDE.md` (Repo-Root), Abschnitt „Static-Control-Simulationssemantik". | Martin | ~~Kernannahme Empfehlungs-Algorithmus~~ |
| 6 | Produktmarke/Domain final (mit Martin querchecken) | Beide | nur Domain-Konfiguration, nicht die Engine |
| 7 | ~~`[MN]` Bestätigung Arbitrage-Staffelung: tarifbewusstes **Laden** im MVP, preisgetriebenes **Entladen** erst v2~~ **⚠ ÜBERHOLT am 02.09.2026: die Zurückstellung ist aufgehoben, preisgetriebenes Entladen ist Teil des MVP — s. §3.6.2. Der Befund darunter beschreibt korrekt den Stand bis dahin.** ~~**ERLEDIGT, gegen den Code verifiziert (30.07.2026).**~~ §0 (Zeile 22/233) behandelt es bereits als feststehend; der Dispatch (`packages/engine/src/simulation/dispatch.ts`, Schritt 5) lädt tarifbewusst in günstigen Fenstern (`preferChargeInterval`, aus `simulation/tou.ts`), entlädt aber an KEINER Stelle preisgetrieben — Entladung ist ausschließlich Spitzenkappung (Schritt 2) oder Eigenverbrauch begrenzt auf `draw` (Schritt 4, kein Verkauf ins Netz). Kein Code-Pfad für `dynamicPriceProfile`/Spot-Preise (0 Treffer im Engine-Quellcode außerhalb der `[v2]`-Contract-Notiz). | Beide | ~~Dispatch-Scope §3.6/§3.7~~ |
| 8 | `[MN]` Datenschutzerklärung + finaler Einwilligungstext (DSGVO), Versionierung; präzise Datentrennung statt „alles anonym" | Beide/rechtlich | Livegang öffentlicher Rechner + Lead-Erfassung |
| 9 | `[MN]` Steuer-/Abschreibungslogik: sinnvolle Default-Werte und Quelle für `taxRatePercent`/AfA (keine Steuerberatung) | Martin | Belastbarkeit der Amortisation |
| 10 | `[MN]` Lead-Routing Direktakquise (→ COOLiN) vs. Fachpartner (→ Installateur): Zuordnungsregel bei mehreren Kanälen | Beide | Lead-Zuweisung §4.1/§5.1 |

---

## 9. Baureihenfolge / Meilensteine

**Wir bauen ein vollwertiges Produkt — Engine und UI vollständig, in Produktionsqualität, auf echter Infrastruktur (eigene Domain, Supabase, Next.js, Vercel) von Anfang an.** `[Entscheidung Andreas, 2.7.]` Kein Debug- oder Zwischenschritt, kein gestuftes Rollout. Umfang bleibt der bereits spezifizierte MVP-Scope (§0–§6); die `[v2]`-Liste in §7 bleibt bewusst draußen.

1. **M1 — Engine-Kern** (`/packages/engine`): Typen, Parser (Grundfälle), Aufbereitung, `TariffStrategy`, SoC-Simulation + Kapp-Suche + Spitzen-Reserve, ROI. Rein & getestet gegen die synthetischen Fixtures aus §3.11 (nicht nur ein Profil).
2. **M2 — Öffentlicher Rechner** (`/apps/website`) inkl. Report (§6.2): **läuft parallel zu M1**, volles UI nach DESIGN.md/§6.1, gegen den spezifizierten Engine-Contract (§3.10). Wächst inhaltlich mit der Engine mit (erst Spitzenerkennung, dann Eigenverbrauch, dann ROI), bleibt dabei UI-seitig vollständig.
3. **M3 — Lead-Pfad**: `leads`-Tabelle, Consent, CTA → Installateur.
4. **M4 — Portal-Grundgerüst** (~~`/apps/portal`~~ → **`/apps/web`**, s. §7a.3(i)): Supabase Auth, RLS-Schema, gespeicherte Analysen, Batteriekatalog aus DB. **Grossteils erledigt, verteilt über andere Bauabschnitte:** Auth und RLS-Schema mit T4-1/T4-2, gespeicherte Analysen mit B14, der Zugang mit B10. Offen bleibt der Batteriekatalog aus der Datenbank (hängt an OP#2, Martins echtem Katalog).

Reihenfolge innerhalb der Engine (M1): Logik zuerst, testbar (§3.11), dann UI-Verdrahtung. M1–M4 sonst parallele Tracks, kein Nacheinander.

**Einzige verbleibende Bedingung, unverändert seit §1 Prinzip 1/5 — Umsetzung liegt bei Andreas, nicht in dieser Spec vorgeschrieben:** Solange die Engine nicht gegen Martins echten Referenzfall validiert ist (§8 OP#1/#3), sind berechnete Ersparniszahlen nicht belastbar. Das blockiert **nicht** den Bau, nur Aussagen gegenüber echten Kunden.

---

## 10. Akzeptanzkriterien (Definition of Done, MVP)

Der Kalkulator-MVP ist fertig **und glaubwürdig**, wenn:

- Die Engine für Martins **echten** Lastgang eine Leistungspreis-Ist-Kostenzahl liefert, die zur **echten Netzrechnung passt** (Abweichung erklärbar).
- Die simulierte Batterie-Ersparnis nach `[MARTIN]`-Einschätzung **realistisch** (nicht zu optimistisch) ist — Peak- und Eigenverbrauchsanteil aus **einem** Dispatch, nicht addiert.
- Der Parser mindestens die drei Ziel-Netzbetreiber-Formate + gängige Wechselrichter-Exporte verarbeitet.
- Der Report die Kern-Zahl, die klassenbasierte Empfehlung inkl. Warnhinweise, die drei Charts (Lastgang-Chart anklickbar), das editierbare Annahmen-Panel und PDF-Export enthält.
- Der öffentliche Rechner ohne Login, ohne Upload, ohne Tab-Freeze läuft und nur bei bewusster Lead-Abgabe Daten speichert.
- Das Schema RLS-mandantenfähig und subdomain-auflösungs-bereit ist, ohne dass v2-Features gebaut sind.
- Alle vier Fixture-Kombinationen aus §3.11 grün sind (nicht nur ein einzelnes Testprofil).
- `dataQuality.warnings` bei `source: 'import_only'` ohne PV-Profil den vorgeschriebenen Hinweis enthält (§3.1), und der Report den Hindsight-Hinweis (§6.2) beim Eigenverbrauchs-/Lastverschiebungs-Anteil zeigt.

---

*Änderungen an diesem Pflichtenheft werden versioniert. Diese Fassung integriert Martins Review vom 2.7. (`[MN]`) sowie die Klärung zweier struktureller Konzeptlücken (SoC-Periodengrenzen §3.6.1, Definition „Spitzen-Reserve" §3.6) plus Test-Strategie (§3.11), ausgelöst durch Rückfragen der Entwicklungs-Session. Getroffene Annahmen (`[ANNAHME]`) sind vor Auslieferung an echten Daten zu bestätigen; offene Punkte (§8) sind die realen Blocker — nicht der Code.*
