# CLAUDE.md — Peak Shaving Kalkulator

> Diese Datei wird bei jeder Session automatisch geladen. Sie ist bewusst kurz.
> **Maßgebliches Detaildokument: `./Pflichtenheft_Kalkulator_MVP.md`** — bei Widerspruch gilt das Pflichtenheft.
> Diese Datei enthält die Regeln und Leitplanken; das Pflichtenheft enthält die Details.
>
> Hinweis: Das Repo enthält zusätzlich `apps/web` (Website coolin.at) mit eigener `apps/web/CLAUDE.md` und `apps/web/Pflichtenheft_Website_Coolin.md` — für Website-Arbeit gelten diese, nicht diese Datei.
>
> **Übergeordnet: `./Fahrplan_2026.md`** — kanonische Quelle für Reihenfolge/Umfang aller Bauabschnitte seit 20.07.2026. Für den Kalkulator relevant: **B10** (Anbindung ans Entitlement-System — **gebaut, 22.07.2026**: Zugang zur Rechner-Route über Sitzung + `calculator_pro`-Entitlement, der DB-lose Zugangscode ist gelöscht statt umgangen, Vergabe über den bestehenden Gutscheincode-Mechanismus ohne Stripe-Preis; fachliche Tiefe in `Pflichtenheft_Kalkulator_MVP.md` §7a.3; **nachgezogen mit B10-5, 22.07.2026**: die Registrierung erfasst Firma + Vor-/Nachname als Pflichtfelder und schreibt darüber einen Lead — Herkunft aus dem Rücksprungziel abgeleitet (`kalkulator-registrierung` vs. `registrierung`), und das Ziel reist jetzt durch den gesamten Bestätigungs-Mail-Flow bis auf die Rechner-Route; Handover in `apps/web/CLAUDE.md`), **B11** (Tarifsätze auf konfigurierbare Verordnungssätze umstellbar machen — **gebaut, 21.07.2026**: getypte Datenschicht `packages/shared/src/tariff-catalog.ts` statt Datenbank, Netzebene 7 wird bis zur Tarifverordnung verweigert statt geschätzt; fachliche Tiefe in `Pflichtenheft_Kalkulator_MVP.md` §7a.2, Anleitung zum Nachtragen in `DEPLOYMENT.md` §3a) und **B14** (Analyse-Persistenz — **gebaut, 24.07.2026**: B14-1 Ablage, B14-2 Export/Upload/Ansicht; fachliche Tiefe in `Pflichtenheft_Kalkulator_MVP.md` §7a.1).

---

## Was wir bauen

Ein Kalkulator, der aus dem Viertelstunden-Lastgang eines Gewerbebetriebs die Bezugsspitzen erkennt, eine Batterie **physikalisch (SoC-basiert)** simuliert und eine belastbare Wirtschaftlichkeitsrechnung samt Speicherempfehlung erzeugt. Vertrieb über Installateure/Elektriker sowie Direktakquise. Erster Bauabschnitt: die Rechen-Engine (`/packages/engine`).


---

## Nicht verhandelbare Prinzipien

1. **Die Rechnung ist die Wahrheit.** Tarifsätze (Leistungspreis, Abrechnungsmodell, Mindestleistung) kommen aus der Netzrechnung des Kunden, nicht aus einer gepflegten Datenbank. Das *Wie* der Umrechnung Spitze→Kosten ist eine austauschbare Strategie (`TariffStrategy`), kein hartkodierter Jahreshöchstwert.
2. **Ein Dispatch, eine ehrliche Zahl.** Peak Shaving, Eigenverbrauch und tarifbewusstes Laden konkurrieren um dieselbe Batteriekapazität. Genau ein simulierter Fahrplan, Priorität Spitzenschutz. Ersparnisanteile transparent aufschlüsseln, **nie** unabhängig addieren.
3. **Physikalisch korrekte Simulation.** Batterie = Leistung (kW) **und** Energie (kWh). Chronologischer SoC-Durchlauf über alle Viertelstunden inkl. Wirkungsgrad. Kein „Peak-Zählen".
4. **Public/Portal-Grenze + RLS von Tag 1.** Öffentlicher Rechner: client-side, Verbrauchsdaten verlassen den Browser nicht. Persistenz erst bei bewusster Lead-Abgabe mit Einwilligung. Multi-Tenancy/RLS ist Architektur, nicht Nachrüstung.
5. **Transparenz statt Black Box.** Jede Kernzahl zur Rechenweise nachvollziehbar; zentrale Annahmen editierbar.
6. **Für Skalierung bauen, ohne Over-Engineering.** Entscheidungen so treffen, als ginge das System morgen in Produktion — aber schlank, sauber, testbar. Keine Demo-Abkürzungen im Fundament; keine spekulativen v2-Features vorbauen.

---

## Engine-Regeln (`/packages/engine`)

- **Rein & isomorph:** framework-frei, keine DOM-/Node-spezifischen Abhängigkeiten, kein I/O im Rechenkern. Läuft im Browser (öffentlich) und serverseitig (Portal).
- **Deterministisch:** gleiche Eingabe → gleiche Ausgabe, keine Seiteneffekte.
- **100 % unit-testbar.** Tests zuerst gegen synthetische Lastgänge (z. B. Bäckerei mit Morgenspitze), später gegen Martins echten Referenzfall. **Erst Logik + Tests, dann UI.**
- Fachliche Invarianten aus dem Pflichtenheft sind als Tests abzusichern (z. B. „abgerechneter kW-Wert nie unter Mindestleistung", „Ersparnisanteile werden nicht doppelt gezählt", „SoC nie < 0 oder > nutzbare Kapazität").

---

## Tech-Stack & Struktur

- **Sprache/Engine:** TypeScript, framework-freies Paket `/packages/engine`.
- **Frontend:** Next.js (App Router), Tailwind CSS.
- **Deployment:** vercel
- **Backend/DB:** Supabase (PostgreSQL, RLS, Storage, Auth), Vercel.
- **Geteiltes `platform`-Schema (produktübergreifend, NICHT Kalkulator-eigen):** Login/Rollen/Entitlements/Stripe-Spiegel für die ganze CoolIn-Plattform liegen in einem Postgres-Schema `platform`, gebaut im **Monitor-Bauabschnitt T4-1** — der künftige Kalkulator-Portalteil hängt daran (gemeinsames Konto über beide Produkte). Fundort: `supabase/migrations/` (`…_create_platform_schema.sql` + T4-2-Nachträge: Auth-RPC-Wrapper, Entitlement-Constraint + **T4-3-Nachtrag: Stripe-RPC-Wrapper** `…_create_stripe_rpc_wrappers.sql`), abgesichert per DB-Gate in `packages/db-tests`. **Der Stripe-Webhook (`apps/web/app/api/stripe/webhook`) schreibt `platform` NICHT direkt, sondern über SECURITY-DEFINER-`public`-Wrapper (service_role-only); die Entitlement-Zeile leitet der DB-Trigger ab.** Der künftige Kalkulator-Portalteil liest denselben `platform.entitlements`-Spiegel (`get_my_entitlement`, Produkt `calculator_pro`). **~~Änderungen an `platform` sind geteilte Infrastruktur und mit der Monitor-Doku synchron zu halten~~ (`Pflichtenheft_Monitor_MVP.md` §15, `packages/tariff-monitor/CLAUDE.md`) — DIESE PFLICHT IST SEIT B14-2 (24.07.2026) AUSSER KRAFT, nicht erfüllt.** Begründung: Die Regel entstand, als der Monitor das aktive Produkt war und `platform` dort gebaut wurde. Seit 20.07.2026 sind `Pflichtenheft_Monitor_MVP.md` und `packages/tariff-monitor/CLAUDE.md` **ruhend gestellt und ausdrücklich nur historisch zu lesen** (Banner in beiden Dateien, Fahrplan_2026.md). Neue Schema-Einträge dort nachzutragen machte genau diese Kennzeichnung falsch: die Dateien behaupteten damit einen aktuellen Stand, den sie ansonsten nicht mehr führen, und ein Leser könnte nicht mehr unterscheiden, was historisch und was gültig ist. **Maßgeblich für `platform` sind ab sofort diese Datei (Root-`CLAUDE.md`) und die Handover-Logs der AKTIVEN Apps** (`apps/web/CLAUDE.md`). Die Monitor-Dokumente bleiben unangetastet — sie beschreiben korrekt den Stand, den `platform` bei ihrer Ruhestellung hatte. **Seit B1-1 (21.07.2026) trägt `platform` zusätzlich das Lead- und Einwilligungsfundament** (`…_create_lead_consent_foundation.sql`: `leads`, `consents`, `consent_texts`, `lead_sources`, `email_suppressions` + `public.admin_list_leads`/`admin_get_lead`), erweitert um den Schreibpfad (B1-2, `…_create_lead_capture_wrappers.sql`, service_role-only) und **den Admin-Pfad (B1-3, `…_create_lead_admin_wrappers.sql`)** — Produkt der Website-Bauabschnitte B1–B3, Handover in `apps/web/CLAUDE.md`. **Mit B1-3 schreibt erstmals ein ANGEMELDETER Nutzer (`authenticated`, admin-geprüft) in `platform`-Daten** — bisher lief jeder Schreibzugriff über `service_role`. Zwei neue Trigger auf `platform.leads` (`sync_retention_basis_on_customer`, `guard_anonymized_lead`) machen „Kunde ⇒ 7 Jahre Aufbewahrung" und „anonymisiert ⇒ unveränderlich" zu DB-Invarianten, die auch für `service_role` und `postgres` gelten. Für den Kalkulator ohne unmittelbare Folge, aber beim Anfassen von `platform` mitzudenken — insbesondere: **BEFORE-ROW-Trigger auf `leads` feuern alphabetisch nach Triggernamen, die Namen sind dort Ablaufsteuerung** (Begründung im Kopf der B1-3-Migration). **Seit B3-1 (21.07.2026) trägt `platform.leads` zusätzlich sechs Segmentierungsspalten** (`…_create_lead_segmentation_columns.sql`: Enum `platform.industry`, `industry`/`postal_code`/`annual_consumption_kwh`/`metering_type`/`supplier`/`contract_end_date`, alle nullable, plus Teilindizes auf `anonymized_at is null`), einen dritten Trigger auf `platform.consents` (`clear_contract_data_on_withdrawal` — Zweckbindung: Widerruf der Vertragsablauf-Erinnerung nullt Versorger und Vertragsende) und ein erweitertes `public.capture_lead` (sechs angehängte Parameter mit COALESCE-Zusammenführung: ein übergebener Wert überschreibt, `null` lässt unberührt). `guard_anonymized_lead` und `platform.anonymize_lead` sind entsprechend nachgezogen. **Seit B3-2 (22.07.2026) ist `public.capture_lead` ein zweites Mal neu gefasst** (`…_lead_capture_single_opt_in.sql`, `create or replace` bei UNVERÄNDERTER Signatur — Grants bleiben): eine Einwilligung zu einem Zweck OHNE Bestätigungspflicht (`purpose_requires_double_opt_in = false`, konkret `result_delivery`) entsteht jetzt SOFORT mit `status='confirmed'` und `confirmed_at`, ein übergebener Token wird dabei NICHT gespeichert, und der Rückgabewert `outcome` trägt dafür den eigenen Wert `consent_confirmed` (statt `consent_created`). Ein idempotenter Backfill in derselben Migration hat bestehende `pending`-Zeilen solcher Zwecke auf `confirmed` mit `confirmed_at = granted_at` gestellt. **Für den Kalkulator-Portalteil relevant, sobald er selbst Einwilligungen erfasst:** an `outcome` verzweigen, nicht am Zweck — `consent_created` heisst Bestätigungsmail, `consent_confirmed` heisst sofortige Lieferung. **Seit B4-1 (22.07.2026) trägt `platform` zusätzlich die Scheduling-Infrastruktur** (`…_create_job_runs_and_lead_retention.sql`): Laufprotokoll `platform.job_runs` (RLS, keine Policy, für KEINE Rolle ein Grant — geschrieben nur aus `platform.run_lead_retention`, gelesen nur über `public.admin_list_job_runs`), die Auswahl-/Ausführungsfunktionen `leads_due_for_anonymization`/`run_lead_retention` sowie die Wrapper `public.run_lead_retention_job` (service_role-only, ausgelöst vom Vercel-Cron `apps/web/app/api/cron/lead-retention`, täglich 03:15 UTC) und `public.admin_list_job_runs` (authenticated-only). **Der erste zeitgesteuerte Job der Plattform — er versendet bewusst KEINE E-Mail.** Neue Spalte `platform.leads.anonymized_by_system` + CHECK macht die Urheberschaft eines unumkehrbaren Vorgangs eindeutig (System ODER Konto, nie beides); `anonymize_lead` hat dafür einen dritten Parameter `p_by_system` (DROP+CREATE, bestehende Zwei-Argument-Aufrufe unverändert), `guard_anonymized_lead` schützt die neue Spalte mit. **Für den Kalkulator ohne unmittelbare Folge, aber beim Anfassen von `platform` mitzudenken — insbesondere: die Mengenobergrenze (`p_refuse_above`, Vorgabe 1000) ist die EINZIGE Sicherung gegen einen fehlerhaft ausgelösten Massen-Anonymisierungslauf; oberhalb davon wird bewusst gar nichts abgearbeitet, nicht die erste Teilmenge.** **Seit B2-1 (23.07.2026) trägt `platform` zusätzlich den Korrektur- und Ausfuhrpfad** (`…_create_lead_editing_filters_export.sql`): Spalte `leads.last_edited_by` (ON DELETE SET NULL), `public.admin_update_lead` (GENAU neun bearbeitbare Felder — `email` hat bewusst KEINEN Parameter, `status`/`retention_basis`/`first_source_key`/`deletion_due_at` ebenso wenig), die geteilte Filterbedingung `platform.leads_matching` (benutzt von `admin_list_leads` UND `admin_export_leads` — eine Definition, zwei Konsumenten) samt `lead_filter_summary`/`marketing_consent_state`, sowie das Ausfuhrprotokoll `platform.admin_exports` + `public.admin_export_leads`/`admin_list_exports` (authenticated-only, RLS ohne Policy und ohne Grant wie `job_runs`). `admin_list_leads` wurde dafür per DROP+CREATE um sieben Filterparameter erweitert; ein bestehender Aufruf mit den bisherigen acht BENANNTEN Argumenten bleibt gültig. **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken: (a) `guard_anonymized_lead` schützt jetzt 15 Spalten, bei `last_edited_by` aber ASYMMETRISCH — nur das SETZEN ist gesperrt, das Nullen muss durchlaufen, sonst blockierte `ON DELETE SET NULL` das Löschen eines Kontos; (b) `admin_update_lead` deutet `null` als LÖSCHEN, `capture_lead` dagegen als „unberührt lassen“ — die beiden Regeln sind bewusst gegensätzlich und in der Migration nebeneinander begründet; (c) der Export schliesst gesperrte und anonymisierte Zeilen in der ABFRAGE aus, nicht über einen Filter.** **Seit B2-2 (23.07.2026) trägt `platform` zusätzlich den Zustellrand** (`…_create_email_events_ledger.sql`): den APPEND-ONLY-Ereignis-Ledger `platform.email_events` (PK = Ereigniskennung des Anbieters, Muster `stripe_events`; bewusst OHNE Rohnutzlast, weil die die Empfängeradresse im Klartext trüge und eine zweite, eigens zu löschende Kopie personenbezogener Daten wäre), die Helfer `strip_emails`/`is_permanent_bounce` sowie `public.record_email_event` (service_role-only, ausgelöst vom Resend-Webhook `apps/web/app/api/resend/webhook`) und `public.admin_list_email_events`/`admin_email_event_stats` (authenticated-only); `admin_get_lead` liefert zusätzlich `suppression_reason`. **Für den Kalkulator ohne unmittelbare Folge, aber beim Anfassen von `platform` mitzudenken: (a) `reject_email_event_mutation` hat GENAU EINE Ausnahme — das Nullen von `lead_id` bei sonst bit-identischer Zeile, weil die referentielle Aktion `ON DELETE SET NULL` selbst ein UPDATE ist und ein ausnahmsloser Trigger jeden Lead mit Zustellereignissen unlöschbar machte (dieselbe Asymmetrie wie bei `last_edited_by`, s. o.); (b) „dauerhafter Rückläufer" ist an EINER Stelle definiert (`platform.is_permanent_bounce`) und wird von Wirkung, Auswertung und Anzeige gemeinsam benutzt; (c) eine Beschwerde widerruft Einwilligungen, ein Rückläufer NICHT — die Unterscheidung Willenserklärung/technisches Ereignis ist die fachliche Achse dieses Abschnitts; (d) es gibt bewusst KEINEN Wrapper, der eine Sperre aufhebt.** **Seit dem 24.07.2026 ist der Kontaktname aufgetrennt** (`…_split_contact_name.sql`): `platform.leads.contact_name` ist DURCH `first_name`/`last_name` ERSETZT (Backfill + `drop column` in derselben Migration — der reale Bestand trug keine echten Leads mit diesem Feld, begründet im Kopf der Migration), damit künftige Korrespondenz eine korrekte Anrede bilden kann; nachträgliches Parsen eines zusammengesetzten Namens ist bei Doppelnamen/Titeln unzuverlässig. **Zwei Signaturen sind BRECHEND geändert** (`public.capture_lead` und `public.admin_update_lead`, je DROP+CREATE mit `p_first_name`/`p_last_name` an der Stelle des früheren `p_contact_name`, Grants danach erneut gesetzt) — **ein bestehender Aufruf mit `p_contact_name` bricht zur Laufzeit, nicht beim Anlegen der Migration.** `guard_anonymized_lead` (jetzt 16 Spalten, beide Namensfelder EINZELN), `platform.anonymize_lead`, `admin_list_leads`, `admin_export_leads` und `admin_get_lead` sind nachgezogen. **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken: `first_name`/`last_name` sind IDENTITÄTSfelder und folgen in `capture_lead` `coalesce(Bestand, neu)` wie `company`/`phone` — NICHT der B3-1-Segmentierungsregel; und sie werden einzeln zusammengeführt, nicht als Paar.** **Seit B14-1/B14-2 (24.07.2026) trägt `platform` zusätzlich das Analyse-Archiv — der erste `platform`-Bereich, der dem KALKULATOR gehört und nicht der Website** (`…_create_analysis_persistence.sql`): die append-only Tabelle `platform.analyses` (eingefrorene Auslegung: `inputs`/`result` als jsonb wortgleich wie berechnet, fünf typisierte Auszüge als eigene Spalten, `engine_version`/`engine_commit_sha`, die gzip-komprimierte Ursprungsdatei + SHA-256 über die UNKOMPRIMIERTE Fassung, `supersedes_id`) samt vier Wrappern `public.admin_create_analysis`/`admin_list_analyses`/`admin_get_analysis`/`admin_get_analysis_source` — **alle vier `authenticated`-only, ausdrücklich AUCH der schreibende** (eine Analyse entsteht durch einen Menschen, der sie verantwortet: `created_by = auth.uid()`; über `service_role` wäre die Spalte strukturell leer). Die isomorphen Archiv-Funktionen liegen in `packages/shared/src/archive.ts` (gzip/SHA-256, Web-Streams statt `node:zlib`, damit `shared` client-bündelbar bleibt), das Austauschformat in `packages/shared/src/analysis-bundle.ts`. **Bindende Regeln für alles, was `platform.analyses` künftig anfasst: (a) NIE nachrechnen** — eine 2027 neu gerechnete Baseline wäre eine Prognose, die 2026 niemand abgegeben hat; eine verbesserte Rechnung ist eine NEUE Zeile mit `supersedes_id`, und der Append-only-Trigger erzwingt das auch gegen `service_role` und `postgres`. **(b) KEINE Fremdschlüssel auf veränderliche Konfiguration** — Tarifsätze, Batteriepreise und Annahmen stehen als WERTE in `inputs`; das gilt ausdrücklich auch für B11, wenn die Tarifschicht konfigurierbar wird (ein Verweis änderte die eingefrorene Baseline still mit). **(c) Die Ausnahme vom Append-only ist eng** — nur das Nullen von `lead_id`/`created_by` bei sonst bit-identischer Zeile, weil `ON DELETE SET NULL` selbst ein UPDATE ist (zum dritten Mal derselbe Fall, s. `last_edited_by` und `email_events.lead_id` oben); Setzen und Umhängen bleiben gesperrt. **(d) `customer_label` steht DENORMALISIERT auf der Analyse** — der Lead wird nach 24 Monaten anonymisiert, die Analyse muss sieben Jahre zuordenbar bleiben; sie hängt deshalb bewusst NICHT am Kaskadenlöschen des Leads. **(e) KEIN `installer_id`** (§4 des Kalkulator-Pflichtenhefts stammt aus der Zeit vor der Plattform-Entscheidung und ist für diesen Bereich überholt) und **kein `tenant_id`** (B13, additiv später). Der Schreib- und Leseweg im Anwendungscode ist B14-2: Export im Rechner (`apps/website`), Upload/Ansicht im Admin-Bereich (`apps/web/app/admin/analysen/**`) — s. „Stand & offene Entscheidungen" und `apps/web/CLAUDE.md`. **Seit B16-1 (24.07.2026) trägt `platform` zusätzlich die Partner-Attribution** (`…_create_partner_attribution.sql`, Modell A: Fachbetriebe verweisen ihre Bestandskunden per personalisiertem Link, COOLiN führt Analyse und Kundenbeziehung): die Stammdatentabelle `platform.partners` (der `slug` IST der Primärschlüssel — struktureller Zwilling von `lead_sources.key`, **derselbe Format-CHECK `^[a-z0-9-]+$`**, nach dem Anlegen unveränderlich per Trigger `guard_partner_slug`, **kein `delete`-Grant für IRGENDEINE Rolle**, Stilllegung über `is_active`), zwei neue Spalten auf `platform.leads` (`partner_slug` FK **`on delete restrict`** + `referred_by_text`) und vier Wrapper `public.admin_create_partner`/`admin_update_partner`/`admin_set_partner_active`/`admin_list_partners` (alle `authenticated`-only, alle WERFEN 42501 statt leer zu antworten). `capture_lead` (zwei angehängte Parameter), `leads_matching`/`lead_filter_summary`, `admin_list_leads`, `admin_export_leads`, `admin_update_lead`, `admin_get_lead`, `guard_anonymized_lead` und `anonymize_lead` sind nachgezogen. **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken: (a) ZWEI Spalten sind Absicht** — `partner_slug` ist die bestätigte Zuordnung (URTEIL, nur über `admin_update_lead` änderbar), `referred_by_text` der Freitext des Interessenten (BEOBACHTUNG, bewusst OHNE Parameter in `admin_update_lead`); dieselbe Trennlinie wie in B7 zwischen Extraktion und Interpretation. **(b) Die Anonymisierung behandelt sie GEGENSÄTZLICH** — `referred_by_text` wird genullt und ist danach im Guard (jetzt 17 Spalten), `partner_slug` überlebt und steht ausdrücklich NICHT im Guard, damit die Partner-Statistik die 24-Monats-Frist überdauert; das ist die vierte Ausnahme dieser Art und die einzige, die NICHT der `ON DELETE SET NULL`-Asymmetrie entspringt. **(c) Beide neuen `capture_lead`-Parameter folgen `coalesce(Bestand, neu)`** (die ERSTE Nennung eines Partners gilt, wie `first_source_key`) — NICHT der B3-1-Segmentierungsregel. **(d) Ein unbekannter oder INAKTIVER Slug wird in `capture_lead` VERWORFEN** (ein Link mit Tippfehler darf keinen Lead kosten), in `admin_update_lead` dagegen mit 22023 ABGEWIESEN (eine still verworfene Zuordnung sähe aus wie eine erfolgte) — und ein inaktiver Partner ist dort ausdrücklich zulässig. **(e) Kein `tenant_id`, kein Partner-Login, kein neuer `consent_purpose`, und ausdrücklich kein Cookie/localStorage/sessionStorage** (§165 TKG — eine Speicherung auf dem Endgerät brächte einen Cookie-Banner für die gesamte Domain und beendete die cookielose Analytics-Architektur). **Seit B16-2 (25.07.2026) trägt `platform` dazu den öffentlichen Rand** (`…_create_partner_landing_source.sql`): eine `lead_sources`-Zeile (`partner-empfehlung` — die HERKUNFT eines Leads von der Landingpage, ausdrücklich nicht dasselbe wie die ZUORDNUNG in `partner_slug`) und den einzigen Lesezugriff, den die öffentliche Seite braucht: `public.get_active_partner(p_slug)`, **service_role-only**. **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken: (a) der Wrapper liefert AUSSCHLIESSLICH `slug` und `display_name`** — die Ansprechperson des Fachbetriebs, Zeitstempel und Status fahren bewusst nicht mit, und die Beschränkung steht in der DATENBANK, nicht im Anwendungscode: was eine Server Component liest, kann im ausgelieferten HTML landen, auch wenn niemand es rendert, und eine Auswahlliste im TypeScript-Leser nähme der nächste Umbau versehentlich zurück. **(b) Ein INAKTIVER Partner ist über den Wrapper nicht auffindbar** (gleiche Antwort wie ein unbekannter — dieselbe Lesart wie in `capture_lead`, damit die Anwendung den Zustand „gibt es, ist aber stillgelegt" gar nicht erst erfinden kann). **(c) Weiterhin kein `anon`-Grant** — die Seite rendert serverseitig; mit einem Browser-Grant wäre der Wrapper ein Verzeichnisdienst über alle aktiven Fachbetriebe. `capture_lead`, `anonymize_lead` und `guard_anonymized_lead` sind in B16-2 **unverändert** geblieben. **Seit B16-3 (25.07.2026) trägt `platform` zusätzlich die Partner-Bewerbungen** (`…_create_partner_applications.sql`): das Enum `platform.partner_application_status` (`pending`/`approved`/`rejected`), die Tabelle `platform.partner_applications` (Firma, Vor-/Nachname GETRENNT, E-Mail, optional Telefon/Website, **Pflicht-Freitext**, `user_id` → `auth.users` mit `on delete set null`, Status/`reviewed_by`/`reviewed_at`; RLS aktiv, **für KEINE Rolle irgendein Tabellenrecht**, kein `delete`-Grant) und vier Wrapper: `public.submit_partner_application` (**service_role-only**, der öffentliche Schreibweg) sowie `admin_list_partner_applications`/`admin_get_partner_application`/`admin_reject_partner_application` (alle `authenticated`-only, alle WERFEN 42501). **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken: (a) EIGENE Tabelle, ausdrücklich NICHT `platform.leads`** — anderer Lebenszyklus und andere Auswertung; in `leads` vermischt liesse sich „will Kunde werden" nicht mehr von „will Vertriebspartner werden" trennen, und die Zahl, an der die Marktnachfrage gemessen wird, wäre still verfälscht. **(b) KEIN UNIQUE auf E-Mail oder Firma, und das ist eine Sicherheitsentscheidung** — ein Constraint-Fehler wäre ein Enumerationsleck („diese Adresse hat sich schon beworben"); Mehrfachbewerbungen sind erlaubt. **(c) Die Kontoverknüpfung entsteht IM WRAPPER** (laufende Sitzung, sonst das GENAU EINE Konto zur Adresse; bei keinem oder mehreren Treffern bleibt `user_id` null), und die Rückgabe sagt darüber NICHTS — was der Anwendungscode nicht erfährt, kann er nicht weitergeben. **(d) Es gibt KEINEN Weg zu `approved`**: kein Wrapper, kein Tabellenrecht, und der Zielstatus des Ablehn-Wrappers ist ein Literal statt eines Parameters (Genehmigen erzeugt in B16-4 zusätzlich Partner, Slug und Freischaltung — ein Status ohne diese drei sähe aus wie Erfolg). **(e) Der CHECK verlangt `reviewed_at`, NICHT `reviewed_by`** — sonst machte `on delete set null` beim Löschen des Prüfer-Kontos die Zeile ungültig und das Konto unlöschbar (dieselbe Asymmetrie-Familie wie `leads.last_edited_by`, `email_events.lead_id`, `analyses.lead_id`). **(f) ⚠ Es gibt KEINE Aufbewahrungsfrist** — `platform.run_lead_retention` (B4-1) fasst diese Tabelle nicht an; die Frist ist eine offene juristische Frage (`DEPLOYMENT.md` §7). **(g) Kein Typfeld am Konto, kein `tenant_id`, kein neuer `consent_purpose`** (Rechtsgrundlage ist Vertragsanbahnung). **Seit B16-4a (26.07.2026) ist der Weg von der Bewerbung zum Fachbetrieb geschlossen** (`…_create_partner_approval.sql`): `platform.partners` trägt zwei Verweise (`user_id` → `auth.users`, nullable + **UNIQUE**, `on delete set null`; `application_id` → `platform.partner_applications`, `on delete restrict`), dazu die Wrapper `public.admin_approve_partner_application` und `public.admin_link_partner_account` (beide `authenticated`-only, beide WERFEN 42501); `admin_list_partners` und `admin_get_partner_application` sind per `create or replace` nachgezogen. **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken: (a) Genehmigen und Partner-Anlage sind EIN Aufruf und damit EINE Transaktion** — der Wrapper VERLANGT einen Slug, es gibt also keinen Weg zu `'approved'`, der keinen Fachbetrieb erzeugt; im Gate ist das gemessen, indem die Partner-Anlage künstlich zum Scheitern gebracht wurde (der Antrag bleibt `pending`). **(b) ⚠ DER STOLPERDRAHT WURDE GEMESSEN UND ENTSCHÄRFTE SICH SELBST:** `guard_partner_slug` (B16-1) vergleicht ausschliesslich `new.slug is distinct from old.slug` und blockiert ein referentielles `SET NULL` auf `user_id` NICHT (in einer zurückgerollten Transaktion mit echtem Konto-Löschen nachgewiesen, Gegenprobe „Slug umbenennen" weiterhin P0001). Eine asymmetrische Ausnahme wie bei `leads.last_edited_by`/`email_events.lead_id`/`analyses.lead_id` wurde deshalb bewusst NICHT gebaut — **wer den Trigger später um weitere Spalten erweitert, muss sie mitbauen**, sonst wird ein Konto unlöschbar. **(c) `application_id` ist ausdrücklich `restrict`, nicht `set null`** (ein Antrag, aus dem ein Partner wurde, soll sich nicht still entfernen lassen — dieselbe Überlegung wie bei `leads.partner_slug`). **(d) Die UNIQUE-Bedingung auf `user_id` ist ABSEHBAR TEMPORÄR:** mehrere Logins je Partnerbetrieb kommen später über eine Zwischentabelle, und dann ist die Bedingung zu ENTFERNEN, nicht die Struktur umzubauen. **(e) Ein Antrag mit `user_id is null` ist NICHT genehmigbar** (`no_account`) — der Fall entsteht real, wenn die Kontoanlage bei der Bewerbung am Rate-Limit scheitert; ein daraus genehmigter Partner hätte nie ein Login und der Slug wäre unwiderruflich verbraucht. **(f) Weiterhin kein `delete`-Grant, kein Typfeld, kein `tenant_id`, keine Genehmigungs-Mail und kein Partner-Portal** (B16-4b/B16-5). **Seit der B16-3-NACHBESSERUNG (26.07.2026) entsteht ein solcher Antrag gar nicht mehr** (`…_partner_application_requires_account.sql`, Korrektur eines in Produktion gemessenen Fehlers — kein neuer Funktionsumfang): `public.submit_partner_application` (per `create or replace`, **Signatur und Grants unverändert**) legt NICHTS mehr an, wenn sich kein Konto auflösen lässt, und antwortet `{status: no_account}`; der neue Trigger `partner_applications_require_account` setzt dieselbe Bedingung auf Speicherebene durch, auch gegen `service_role` und `postgres`. Der Abweisungsgrund in `admin_approve_partner_application` BLEIBT als Tiefenstaffelung stehen, obwohl er dadurch unerreichbar wird. **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken — und das ist der wichtigste Punkt dieses Nachtrags: (a) ⚠ ES IST BEWUSST KEIN `NOT NULL` AUF DER SPALTE, und der Grund ist GEMESSEN, nicht abgeleitet.** `user_id` trägt `on delete set null`, und diese referentielle Aktion IST SELBST EIN UPDATE — dieselbe Falle wie bei `leads.last_edited_by`, `email_events.lead_id` und `analyses.lead_id`/`created_by`, hier zum **fünften** Mal und in der schärfsten Form. In zurückgerollten Transaktionen gegen PostgreSQL 17.6 nachgewiesen: `NOT NULL` + `set null` → `delete from auth.users` scheitert mit **23502**, das Konto ist unlöschbar, sobald irgendein Antrag daran hängt; `NOT NULL` + `cascade` → das Löschen vernichtet den offenen Antrag UND scheitert mit **23503** an `partners_application_id_fkey`, sobald aus dem Antrag ein Partner wurde. Beide Wege brechen also entweder die Löschbarkeit eines Kontos oder die Aufbewahrung des Antrags. **(b) Die Invariante ist deshalb enger gefasst, als eine Spaltenbedingung sie ausdrücken kann: Ein Antrag darf nicht ohne Konto ENTSTEHEN.** Dass die Verknüpfung SPÄTER entfällt, weil jemand sein Konto löscht, ist kein illegitimer Antrag — genau dafür ist `on delete set null` da. Der Trigger erlaubt folglich AUSSCHLIESSLICH das Nullen bei sonst bit-identischer Zeile; Setzen und Umhängen sind gesperrt (an `user_id` entscheidet B16-4a, WER freigeschaltet wird). **(c) ⚠ OFFENGELEGTE GRENZE: der Wrapper unterscheidet ab jetzt bekannte von unbekannten Adressen** (`created` gegen `no_account`) — „kein Antrag ohne Konto" und „die Antwort verrät nichts über die Existenz einer Adresse" schliessen einander aus, sobald die Kontoanlage scheitert. Erreichbar ist der Unterschied nur in genau diesem Fehlerfall; der Wrapper bleibt service_role-only mit EINEM Aufrufer, und nach aussen führen beide Abbruchgründe (kein Konto / Datenbank weg) zu **derselben** neutralen Meldung. **(d) „Mehrere Konten zur Adresse" endet jetzt ebenfalls im Abbruch** und bewusst mit DEMSELBEN Status — ein eigener wäre eine Auskunft über den Kontobestand zu einer fremden Adresse. **Seit B16-4b (26.07.2026) trägt `platform` zusätzlich den Partner-Zugang und den Benachrichtigungsvermerk** (`…_create_partner_portal.sql`): die Spalte `platform.partners.notified_at` sowie `public.get_my_partner()` und `public.admin_mark_partner_notified` (beide `authenticated`-only, `service_role` bewusst ohne Grant); `admin_list_partners` und `admin_get_partner_application` sind per `create or replace` nachgezogen (Signaturen und Grants unverändert). **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken — hier entsteht die ERSTE Zugriffsebene, die weder Kunde noch Admin ist: (a) `get_my_partner` hat KEINEN Parameter**, struktureller Zwilling von `get_my_entitlement` (T4-2) — die Bindung entsteht im Rumpf über `auth.uid()`, es gibt nichts zu übergeben und damit keinen Weg, nach einer fremden Zeile zu fragen; zurück kommen ausschliesslich Slug und Anzeigename, wie beim öffentlichen `get_active_partner` und aus demselben Grund (was eine Server Component liest, landet im ausgelieferten HTML, auch wenn niemand es rendert). **(b) Ein INAKTIVER Partner ist darüber nicht auffindbar** und bekommt dieselbe Antwort wie ein Konto ohne Partnerzeile — dieselbe Lesart wie `get_active_partner` (B16-2) und `capture_lead` (B16-1); die Anwendung kann den dritten Zustand gar nicht erst erfinden. **(c) `notified_at` sagt die Wahrheit oder nichts**: kein Zeitstempel-Parameter (der Wrapper nimmt `now()`), kein Gegenstück zum Nullen, kein `update`-Grant auf `platform.partners` für irgendeine Rolle — und der Vermerk entsteht ausschliesslich NACH erfolgreicher Zustellung, denn vor dem Versand gesetzt stünde er ausgerechnet dann auf „benachrichtigt", wenn der Versand gleich darauf scheitert. **(d) Ohne verknüpftes Konto wird der Vermerk ABGEWIESEN** (`no_account`): die Nachricht verweist auf ein Portal mit Anmeldung, und ohne `user_id` gibt es die nicht (real: von Hand aufgenommene Betriebe, und `on delete set null` beim Löschen eines Kontos). **(e) `guard_partner_slug` steht dem NICHT im Weg** — er vergleicht weiterhin ausschliesslich den Slug (im Gate mit gesetztem `notified_at` und echtem Konto-Löschen gemessen; der Vermerk überlebt und macht das Konto nicht unlöschbar). **(f) Weiterhin kein `delete`-Grant, kein Typfeld am Konto, kein `tenant_id`, keine Partner-eigene Sicht auf Leads und keine Statistik** (B16-5/B16-6) — und die UNIQUE-Bedingung auf `partners.user_id` aus B16-4a bleibt unangetastet. **Seit Delta 16b (30.08.2026) trägt `platform` einen FÜNFTEN Einwilligungszweck und eine neue Herkunft** (`…_offer_contact_purpose.sql` + `…_create_report_download_source.sql`, zwei Dateien, weil `alter type … add value` in derselben Transaktion nicht benutzbar ist — 55P04, in B18-6 gemessen): der Enum-Wert `platform.consent_purpose.'offer_contact'` (Kontaktaufnahme zu einem Angebot, §5.1), die `lead_sources`-Zeile `rechner-report` und eine `consent_texts`-Fassung dazu. **Keine Tabelle, keine Spalte, keine Funktion, kein Grant, keine Änderung an `capture_lead`, `purpose_requires_double_opt_in`, `anonymize_lead` oder `guard_anonymized_lead`** — der neue Weg ist nichts als ein zweiter AUFRUFER mit anderem `p_source_key`/`p_purpose`. **Für den Kalkulator-Portalteil beim Anfassen von `platform` mitzudenken: (a) der neue Zweck ist NICHT bestätigungspflichtig** — `purpose_requires_double_opt_in` zählt weiterhin nur `marketing_email` und `contract_expiry_reminder` auf, ein neuer Wert fällt automatisch auf `false`, und genau das ist hier richtig: die Erfüllung (der Download) findet im selben Moment statt, und `apps/website` hat gar keinen Mailversand. **(b) Der Schreibpfad liegt zum ersten Mal AUSSERHALB von `apps/web`** (`apps/website/lib/report-gate/store.ts`, service_role, genau zwei Wrapper) — der service_role-Schlüssel existiert damit in ZWEI Vercel-Projekten und ist bei jeder Rotation in beiden zu erneuern (`DEPLOYMENT.md` §1a und §1-Website-b). **(c) Der Wortlaut in `consent_texts` ist ein als solcher GEKENNZEICHNETER Arbeitsstand** („[MARTIN: Copy / rechtlich …"); die geprüfte Fassung kommt als **version 2**, die bestehende wird nicht editiert (append-only). **Seit K1 (22.09.2026) trägt `platform` zusätzlich den Einkaufspreis des Batteriekatalogs** (`…_create_battery_catalog.sql`): `platform.battery_purchase_prices` (Primärschlüssel ist die Batterie — genau ein Preis je Gerät, kein Verlauf; FK auf `public.battery_catalog` mit `on delete cascade`; RLS aktiv, **keine Policy, für KEINE Rolle ein Tabellenrecht**, Muster `job_runs`/`admin_exports`), erreichbar ausschliesslich über `public.admin_set_battery_purchase_price` (Schreiben UND Entfernen) und die beiden Lesewege `admin_list_battery_catalog`/`admin_get_battery` — alle `authenticated`-only mit `platform.is_admin()` im Rumpf, **`service_role` bewusst ohne Grant** (ein Katalog-Eintrag ist die Entscheidung eines Menschen, und ein service_role-Client trägt kein JWT). Der KATALOG selbst liegt dagegen in `public` und ist per RLS öffentlich lesbar — aber **nur mit `active = true`**; die Freigabe hängt am CHECK `battery_catalog_active_complete`, der auch gegen `service_role` und `postgres` gilt. **Für den Kalkulator beim Anfassen von `platform` mitzudenken: (a) die Trennung der beiden Tabellen IST die Sicherung** — aus Listen- und Einkaufspreis ergibt sich die Marge, und der öffentliche Rechner liest den Katalog im Browser des Kunden; eine Spalte in `public.battery_catalog` führe über ein `select *` mit, auch wenn keine Oberfläche sie rendert. **(b) `on delete cascade` ist hier richtig und NICHT die `ON DELETE SET NULL`-Falle** — es hängt kein Unveränderlichkeits-Trigger an der Tabelle, und ein verwaister Einkaufspreis wäre ein Preis ohne Gegenstand. **(c) Keine Effektiv-Datierung, weder beim Listen- noch beim Einkaufspreis** — eine abgelegte Analyse trägt den Katalogstand bereits als Wertkopie (B14-1), eine zweite Historie beantwortete dieselbe Frage ein zweites Mal; `price_as_of` ist ein PREISSTAND, keine Gültigkeit. **(d) Kein `tenant_id`, kein Partner-Zugriff, und keinen Weg, eine Zeile beim Anlegen sofort zu aktivieren.** **Seit Leadgen 3b-2 (20.10.2026) können Einwilligungstexte an eine Herkunft gebunden sein** (`…_create_schnellreport_delivery.sql`): Spalte `platform.consent_texts.source_key` (nullable, FK `lead_sources`), Auswahlregel an EINER Stelle `platform.active_consent_text_id(purpose, locale, source_key)` — gebundene vor allgemeiner Fassung, je höchste Version; `capture_lead` (create or replace, Signatur unverändert) und `get_active_consent_text` (jetzt NUR allgemeine Fassungen) benutzen sie, neu `public.get_source_consent_text` (service_role-only). Dazu Herkunft `schnellreport`, Tabelle `platform.schnellreport_requests` (RLS ohne Policy, kein Tabellenrecht) und `public.record_schnellreport_request` (service_role-only, Doppelversand-Sperre per Advisory-Lock). **Für den Kalkulator mitzudenken: eine neue Fassung eines Zwecks, die nur für EINEN Einstiegspunkt gelten soll, bekommt `source_key` — sonst wird sie zur allgemeinen und verdrängt den Wortlaut aller anderen Wege (konkret: `offer_contact` im Report-Download von `apps/website`).**
- **Parser/Charts:** PapaParse (CSV), SheetJS/xlsx, Recharts.
- **UI/Design:** zwei Oberflächen mit **gegensätzlichem Charakter** — öffentlicher Rechner mobile-first & lebendig (darf animieren), Report/Portal desktop-first & ruhig (Tablet Pflicht). shadcn/ui, Inter, `tabular-nums` für Zahlen, **Akzent als CSS-Variable** (White-Label). Bindende Prinzipien: Pflichtenheft §6.1 · konkrete Tokens: `./DESIGN.md`. **Der Engine-unabhängige UI-Teil (Designsystem, Marketing, 4-Schritt-Gerüst, Formulare, Worker-Harness gegen gemockten Contract) läuft parallel zur Engine (§9).** Der Report mit echten Zahlen wird erst nach getestetem Engine-Kern (M1-Gate, §3.11) verdrahtet — nicht erst nach Martins Validierung.
- **Monorepo:**
  ```
  /packages/engine   ← reine Rechen-Bibliothek (zuerst)
  /packages/shared   ← Typen, Konstanten, Schemata
  /apps/website      ← öffentliche Seite + öffentlicher Rechner (client-side Engine)
  /apps/web          ← coolin.at: Marketing, Konto/Auth, Admin — UND der eingeloggte Portalteil
  /supabase          ← Schema, Migrations, RLS-Policies
  ./*.md             ← Pflichtenheft, DESIGN.md, Konzeptdokumente (im Root, kein /docs)
  ```
  **`/apps/portal` ist mit B10-3 (22.07.2026) GELÖSCHT** — ersatzlos, nicht verschoben. Der Ordner war seit dem ersten Prompt ein leeres Next-Gerüst („Grundgerüst — Auth & RLS folgen."), ohne Abhängigkeit auf `shared` oder `engine` und ohne Vercel-Projekt. Der eingeloggte Teil ist faktisch in **`apps/web`** entstanden: Auth (T4-2), Konto, Entitlements, Gutscheineinlösung und der Zugangsschutz des Kalkulators (B10) liegen dort bereits. Eine zweite App für denselben Zweck wäre eine zweite Auth-Domain und ein zweites Deployment für nichts.
- Paketspezifische Regeln können später als eigene `CLAUDE.md` je `/packages/*` bzw. `/apps/*` ergänzt werden (nächstgelegene Datei gilt).

---

## Arbeitsregeln — aus Fehlern entstanden, verbindlich

**Grundsatz (Andreas, 21.09.2026):** Abweichungen vom Pflichtenheft sind erlaubt, wenn sie fachlich Sinn machen — wir arbeiten agil, nicht starr.

> Der Grundsatz steht bewusst VOR den nummerierten Regeln und ist die einzige Zeile hier, die nicht
> aus einem Fehler entstanden ist. Er entbindet nicht von den Regeln darunter und nicht von der
> Pflicht, eine Abweichung im betroffenen Dokument als Revision zu vermerken (nicht zu löschen).

> Jede dieser Regeln steht hier, weil ihr Fehlen mindestens einmal einen Fehler erzeugt hat, den **kein Test und kein Build gefangen hat**. Sie gelten für jede Arbeit an `platform`, an den Wrappern und an den Deployments — Kalkulator wie Website.

1. **Vor jedem `DROP` oder `RENAME` einer Spalte im `platform`-Schema werden ALLE Funktionsrümpfe per `pg_get_functiondef` nach dem Spaltennamen durchsucht.** plpgsql prüft Funktionsrümpfe **nicht** beim Anlegen: Die Migration läuft sauber durch, und die Funktion bricht erst beim **ersten Aufruf** — also im Betrieb, nicht im CI. **Zweimal aufgetreten** (B3-4: ein fehlender Join in `admin_lead_source_stats`; Namens-Split: `admin_list_leads`/`admin_export_leads`/`admin_get_lead` lasen `ld.contact_name` und standen gar nicht in der Aufgabenstellung).
2. **Jeder neue oder geänderte `public`-Wrapper wird im DB-Gate mindestens einmal tatsächlich AUFGERUFEN.** Introspektion (`proargnames`, Grants, Existenz) beweist ausschließlich, dass eine Funktion da ist — nicht, dass sie läuft. Der Aufruf ist die einzige Prüfung, die Regel 1 überhaupt greifen lässt.
3. **Die Vorher-Baseline für einen Live-Nachweis wird VOR dem Merge gemessen.** Nach dem Merge steht das Production-Deployment binnen Minuten, und ältere Deployment-URLs sind durch Deployment Protection abgeschirmt — die Vorher-Zahl ist dann nicht mehr erhebbar, und der Nachweis reduziert sich auf „sieht richtig aus".
4. **Wird eine Änderung in `apps/website` (Kalkulator) wirksam, müssen ZWEI Vercel-Projekte für den Merge-Commit deployt haben:** `peak-shaving-web` **und** `peak-shaving-website`. Der Commit-Hash ist **je Projekt einzeln** abzugleichen — ein Projekt kann den Build überspringen (unveränderter Pfad, `ignoreCommand`), und ein grünes Deployment des einen sagt nichts über das andere.

5. **Eine SECURITY-DEFINER-Funktion wird NIE direkt als Rolle ohne EXECUTE-Grant aufgerufen, um fehlenden Zugriff zu beweisen.** Ein solcher Aufruf ist dafür bekannt, den Postgres-Prozess abzuschießen (**Signal 11**) statt sauber mit 42501 abzulehnen. Bisher wurde das nur als Konvention für Prüfungen gegen die **Cloud**-DB gelebt („kein Funktionsaufruf — Segfault-Vermeidung", seit B10-1); am **26.07.2026 ist es in B16-4a erstmals im CI-Image aufgeschlagen** — der Server nahm mitten im DB-Gate keine Verbindungen mehr an, die nachfolgende Testdatei scheiterte an der Erreichbarkeitsprüfung, und der Lauf sah aus wie ein Infrastrukturproblem. Stattdessen **`has_function_privilege`** verwenden. **Ein echter Aufruf ist nur sicher, wenn die aufrufende Rolle einen Grant BESITZT und die Ablehnung im Funktionsrumpf selbst erfolgt (`RAISE`), nicht auf Grant-Ebene** — der eingeloggte Nicht-Admin, der real 42501 bekommt, bleibt also der richtige Test; der anonyme Aufruf auf eine Funktion ohne Grant ist es nicht.

**Dazu eine wiederkehrende Schema-Eigenschaft, die dreimal zugeschlagen hat:** `ON DELETE SET NULL` **ist selbst ein UPDATE**. Jeder Append-only- oder Unveränderlichkeits-Trigger auf einer Tabelle mit einem solchen Fremdschlüssel braucht deshalb die **asymmetrische Ausnahme**: Das **Nullen** genau dieser Spalte ist erlaubt, sofern die Zeile sonst **bit-identisch** bleibt; **Setzen und Umhängen bleiben gesperrt**. Ohne die Ausnahme wird der referenzierte Datensatz (ein Konto, ein Lead) **unlöschbar** — ausgerechnet gegen ein Löschverlangen. Aufgetreten bei `leads.last_edited_by` (B2-1), `email_events.lead_id` (B2-2) und `analyses.lead_id`/`created_by` (B14-1).

**Und eine zweite Eigenschaft dieser Art, die NICHT im `platform`-Schema wohnt und deshalb leicht übersehen wird:** `storage.objects` ist **nur EINFACH gesichert**. In `platform` schützen zwei Schichten unabhängig voneinander — RLS ohne Policy UND fehlendes Tabellen-Grant; dort gibt es nur eine. Gemessen (B24, Migration `…_create_project_chat_state.sql` TEIL 7): RLS ist aktiv und es gibt **0 Policies**, aber `anon` UND `authenticated` haben auf `storage.objects` die **VOLLEN Tabellenrechte**, von Supabase selbst vergeben. **Die Abwesenheit einer Policy ist also das Einzige, was einen Bucket verschliesst.** Daraus folgt eine bindende Auflage: **jede künftige Policy auf `storage.objects` MUSS eine `bucket_id`-Bedingung tragen** — eine permissive Policy ohne sie öffnet mit demselben Federstrich JEDEN Bucket, auch die, die es beim Schreiben der Policy noch gar nicht gibt. Ein Test auf die Policy-ZAHL fängt das nicht (er bliebe grün); geprüft wird das VERHALTEN — beide Rollen versuchen echt zu lesen und zu schreiben, mit `service_role` als Positivkontrolle.

6. **Bei Aufträgen, die ein bestehendes Muster eng nachbauen sollen ("spiegle X exakt"), wird der Referenz-Ausschnitt möglichst WÖRTLICH im Auftrag mitgegeben, statt CC zum eigenständigen Lesen der Referenzdatei zu schicken.** In dieser Session ist der CC-Kontext mehrfach genau an diesem Muster zusammengebrochen (Autocompact-Thrashing) — grosse `sed -n`-Lesevorgänge über bestehende, sehr kommentarreiche Dateien, um ein Muster zu „verstehen", bevor es nachgebaut wurde.
7. **Keine Datei unter `apps/web/lib/admin/**` oder `apps/web/components/admin/**` soll über ~1000 Zeilen wachsen — rechtzeitig aufteilen, nicht erst wenn ein Absturz zwingt.** `data-entry-actions.ts` wuchs unbemerkt auf 3404 Zeilen (jede neue Stations-Action einfach angehängt) und hat dabei DREIMAL denselben Absturz ausgelöst, bis sie stationsweise aufgeteilt wurde (PR #212). Dasselbe traf zuvor `data-entry-battery.tsx` (PR #204).
8. **PRs werden STAND 13.09.2026 sofort gemergt, ohne vorheriges Klick-Testen auf einer Vorschau-URL — solange es keine Live-Kunden im Admin-Bereich gibt.** Sobald reale Kunden aktiv sind, gilt wieder: erst Andreas testet selbst (Vorschau-URL oder coolin.at, je nach Lage), dann mergen — Abschluss-Ketten dann wieder ohne `gh pr merge` enden lassen, bis er bestätigt hat.

### Regel 9 — Sparsam bauen und berichten (ab 15.09.2026, nach einem 2-Mio-Token-Vorfall an einer Zwei-Zeilen-Änderung)

Kommentare: ein Satz pro nicht offensichtlicher Entscheidung. Keine Historie, keine verworfenen Alternativen, keine Testzahlen-Erzählung im Code.

Tests: 1–3 pro Änderung — Erfolgsfall plus das, was wirklich brechen könnte. Keine Wächter-Proben (Code absichtlich kaputt machen und zurücksetzen), keine A/B-Läufe gegen `git stash`, ausser die Änderung selbst ist riskant oder schwer auf andere Weise zu verifizieren — dann kurz benennen, warum diese Ausnahme hier gilt.

Abschlussbericht an Andreas: was geändert wurde, in wenigen Zeilen. Keine Testzahlen-Choreografie, keine Schritt-für-Schritt-Erzählung des Prüflaufs. **Die Zahlen, die dabei vorkommen, nennen ihre Datenquelle — s. Regel 11.**

### Regel 10 — Vor jedem Merge-Versuch frisch mit main abgleichen

`git fetch && git rebase origin/main` unmittelbar vor jedem `gh pr merge`-Versuch, als fester
Schritt der Abschluss-Kette — nicht erst als Reaktion auf einen abgelehnten Merge. Grund: an einem
Tag mit vielen PRs wächst `main` auch NACH dem Abzweigen eines Branches weiter; „von frischem main
abzweigen" allein verhindert die Divergenz deshalb nicht zuverlässig (zweimal aufgetreten,
15.09.2026).

### Regel 11 — Jede berichtete Kennzahl nennt ihre Datenquelle, unaufgefordert

Jede Zahl, die CC in einem Bericht aus einer BERECHNUNG meldet, trägt die Herkunft ihrer Eingaben
direkt daneben — nicht erst auf Rückfrage. Zum Beispiel:

- „Cloud-Entwurf, `_provenance.source: measured` vom 19.09.2026" — echte Produktionsdaten,
- „Kalibrier-Fixture des öffentlichen Rechners (9,5 ct), nicht Cloud-Live" — von Hand gesetzt,
- „synthetischer Testlastgang" — gar keine Kundendaten.

Das gilt je Eingabeseite getrennt, sobald sie verschiedene Herkunft haben: „Lastgang und Preisdaten
live, Tarifparameter von Hand" ist eine andere Aussage als „live gemessen" und muss auch so
dastehen.

**Anlass:** #295 meldete eine Kalibrier-Fixture als „live gemessen, echte Cloud-Preisdaten". Der
Fehler überlebte mehrere Nachrichten, weil die Fixture-Zahl (843,00 €) durch **Zufall** nur 4 Cent
neben einem echten Bug-Wert lag (842,96 € aus einem bekannt falschen Tarifsatz) — die Verwechslung
sah dadurch aus wie eine Regression im Code. Aufgefallen ist sie erst, weil Andreas nachgefragt hat.

**⚠ Das steht NICHT im Widerspruch zu Regel 9** („keine Testzahlen-Choreografie"): Verlangt ist
eine kurze Klammer an der Zahl, kein Prüflauf-Protokoll. Wer die Herkunft weglässt, spart keine
Zeile, sondern verschiebt die Prüfung auf den Leser.

### Regel 12 — Geteilter Code heisst geteiltes Risiko: neue Fälle können bestehende leise verändern

Report- und Engine-Code ist bewusst geteilt (eine Rechnung, keine zwei Wahrheiten) — das heisst
aber auch: eine Änderung für einen NEUEN Fall (z. B. ein Kunde mit Kappungsbedarf, ohne PV, wo
bisher ein anderer Zweig lief) kann denselben Code treffen, den ein bereits abgeschlossener
Referenzfall benutzt. Ein grüner Testlauf beweist „die Logik tut, was sie soll" — **nicht** „die
Zahlen bestehender Fälle haben sich nicht verändert".

Nach JEDEM Änderungs-Batch, der Report- oder Engine-Code berührt, der von mehr als einem Fall
genutzt wird: mindestens einen bestehenden Referenzfall (aktuell **Markus Urbanz** über den
Wizard-Pfad `run-from-draft.ts` und die **Demo-Bäckerei** über den öffentlichen Rechner)
neu als Report ziehen und die Kopfzahlen gegen den letzten bekannten Stand prüfen — nicht nur die
neuen Tests grün sehen.

**⚠ Der zweite Fall ist seit K3b (23.09.2026) die Bäckerei und nicht mehr das Demo Hotel**, und der
Grund ist nicht Geschmack: die beiden Fälle sollen die ZWEI Analysepfade abdecken, die es gibt —
den Wizard (`apps/web` → `extractors`) und den öffentlichen Rechner (`apps/website`). Der
Bäckerei-Lastgang liegt als Fixture im Repo und läuft über die echte Oberfläche; das Demo Hotel
existiert nur als gerenderter Report in einem Kundenordner und lässt sich nicht nachziehen.
**⚠ Genommen wird `dev-fixtures/demo-baeckerei-lastgang-verschoben-2025.csv`, nicht der
2023er-Jahrgang** — dieselbe Wertereihe, nur um 735 Tage (wochentagserhaltend) verschoben: ein
Lastgang vor dem 1.1.2025 wird im Upload abgewiesen (Delta 15 Regel B, alle vier Einstiege).

**⚠ DIE PRÜFUNG HAT SEIT K3b-2 (23.09.2026) EINE SCHÄRFERE FORM — und die ist billiger, nicht
teurer:** statt „Kopfzahlen vergleichen" wird das **vollständige `AnalysisResult` als JSON** vorher
und nachher abgelegt und TIEF verglichen; jede Differenz ist ein Fehler, den man findet, statt ihn
zu erklären. Damit der Vergleich trägt, müssen die EINGABEN eingefroren sein: die Preisdaten einmal
aus der Cloud holen, als Datei wegschreiben und für beide Läufe wiederverwenden — sonst läuft der
Vorher-Lauf gegen einen anderen Cloud-Stand als der Nachher-Lauf, und die Differenz ist die
Datenbank, nicht der Code. **Referenzstand 23.09.2026 — Bäckerei aus dem Golden File (s. unten;
synthetischer Lastgang, Tarif von Hand: 9,5 ct / 50 €/kW·a / `monthly_max_sum` / Einspeisung 0,
Netzentgelte/Spotpreise/Katalog am 23.09.2026 per `anon` eingefroren, 2025er Netzverlust nach der
Tippfehler-Korrektur 0,7 ct):** `billedKw` **606,52** (bis zur chronologischen Monatszählung, 18.12.2026: 606,56),
31 Katalog-Kandidaten, Leistungspreis 2.527,17 €/Jahr, Empfehlung `f5d5344a…` (**Dyness Stack 100
40,96 kWh**, Pfad `fixed`/`own`, **945,35 €/Jahr gegen den besten Weg ohne Speicher (Ist-Tarif 18.573 €), Amortisation 7,62 Jahre,
netto 2.254 € über 10 Jahre** seit der Pfadwahl je Gerät, 21.12.2026 — davor `6845c64d…` (Kostal & Dyness Retrofit L),
gemessen am teureren Börsentarif (20.209 €): 2.164,74 €/5,06/10.697 € seit der
aWATTar-Beschaffungskomponente 1,5 ct (#473, 14.10.2026), davor 2.224 €/4,92/11.288 € seit PR 2a
(Tagesplanung respektiert die Spitzen-Reserve, 25.09.2026), davor 2.083 €/5,26/9.883 € seit der
Vorabend-Planung (§3.7-Revision PR 2, 25.09.2026), davor 2.114 €/5,18/10.193 € seit der
§3.7-Revision PR 1, davor 2.144 €/5,11/10.490 € seit Abgaben Phase 2a, davor 2.009 €/5,45/9.139 €; mit dem fehlerhaften Netzverlust 7 ct waren es
1.875 €/5,84/7.803 €). Die Bewegung kommt aus der Gebrauchsabgabe auf Energie (Lastverschiebung
891,66 → 959,93 €) und auf den Leistungspreis (1.117,08 → 1.184,11 €, × 1,06); der Abgabenplan des
Golden ist dafür mit `{ category: 'gewerbe', postalCode: null }` neu erzeugt · Urbanz
mit den Cloud-Entwurfs-Parametern (13,081 ct / 3,50 €/Monat / 4,56 ct) `billedKw` **69,132** (bis
zur Mindestleistung je Monat 60,212 — der Entwurf trägt `minBillableKw` 7, Leistungspreis 0, kein
Euro-Betrag hat sich dadurch bewegt). **Seit H2-B (24.09.2026) empfiehlt Urbanz (Segment privat):** Pylontech Force H3 10,24 kWh (9,69 kWh nutzbar, wirksam 8 kW über den 8-kW-Wechselrichter-Baustein), 3.318 € netto, 240,21 €/Jahr netto, Amortisation 13,8 Jahre (rät ab, netto −915 € über 10 Jahre) — 25 Heimgeräte, eingefrorene Preisdaten per `anon` vom 24.09.2026, synthetische PV-Ersatzreihe; alle übrigen Ergebnisteile tief gleich zu H2-A. **Seit Abgaben Phase 2a (24.09.2026, dieselben eingefrorenen Eingaben, Projekt-PLZ 1190):** dieselbe Empfehlung mit **257,24 €/Jahr, Amortisation 12,9 Jahre, netto −745 €**; „Ihr Tarif heute" 1.032,78 → 1.071,97 € (+39,18 € Gebrauchsabgabe auf Energie + Grundgebühr, tagesgenau nachgerechnet), aWATTar 974,23 → 1.009,48 €, mit Speicher 772,24 → 793,10 € — allein aus der Gebrauchsabgabe auf Energie; Elektrizitätsabgabe (Haushalt), Leistungspreis (0) und Standort (Wien) bewegen hier nichts. (H2-A, 12 Geräte: BYD Battery-Box HVB 5.9, 3.253 € netto, 169,21 €/Jahr, 19,2 Jahre.)
**⚠ KORREKTUR:** hier stand bis zum Golden File „Empfehlung `f5d5344a…` (Dyness Stack 100
40,96 kWh)". Die Zeile hat zwei Läufe vermischt — `billedKw` stammte aus der eingefrorenen
`monthly_max_sum`-Probe, die Empfehlung aus einem Lauf über die Oberfläche (Vorgabe
`monthly_max_average`, Tarifwerte nicht festgehalten). Mit den eingefrorenen Eingaben ist sie aus
KEINEM der beiden Modelle reproduzierbar (`monthly_max_average` ergibt „Kostal & Dyness Retrofit
L"); die K3d-Probe mit demselben Parametersatz nannte bereits Solinteg E2BR-S96K-C. ⚠ Die
Oberfläche des öffentlichen Rechners gibt `monthly_max_average` vor — wer dort misst und die
Baseline-Zahl erwartet, muss das Modell umstellen, sonst steht dort der ZWÖLFTE Teil des
`billedKw` (die Leistungskosten sind seit dem Faktor-12-Fix in beiden Modellen gleich). **⚠ Die
Empfehlung hat sich mit dem Faktor-12-Fix (23.09.2026) GEWOLLT geändert** — vorher Solinteg
E2BR-S96K-C (`ad294919…`, 0,84 Jahre Amortisation), weil das Zwölffach des Leistungspreises jede
Spitzenkappung überbewertete und das leistungsstärkste Gerät nach vorn schob. Je Gerät hat sich
dabei nur die Leistungspreis-Ersparnis (exakt ÷ 12) und was daraus folgt bewegt; Fahrplan und
`newBilledKw` sind unverändert.

**Anlass:** Dreimal in einer Session ist genau diese Fehlerklasse aufgetreten, nicht spekulativ:
`reduceAnalysis` liess `annualScenario` und `pvValue` aus seiner Pick-Liste aus (Feld existierte,
Typprüfung erlaubte es, Report zeigte trotzdem nichts — **#320**, **#321**); „Berechnungsmethodik je
Kennzahl" kannte Vergleichstarif und Kappung nicht, obwohl beide in anderen Fällen längst aktiv
waren (**#326**); das Inhaltsverzeichnis führte Unterpunkte für ein Kapitel, für ein gleichrangiges
anderes nicht (**#327**). Keiner dieser drei Fälle wurde von einem automatisierten Test gefangen —
sie fielen erst auf, weil der echte Report gegen den Produktionspfad gezogen und von Auge geprüft
wurde.

**Golden File Bäckerei — `[GEBAUT, 23.09.2026]`:** `packages/engine/test/golden/baeckerei.test.ts`
rechnet `computeAnalysis` mit eingefrorenen Eingaben (`test/golden/baeckerei/`: Lastgang,
Tarifwerte, Netzentgelte, Spotpreise, Abgaben, 31 Katalog-Geräte — Herkunft und Begründung in der
README dort) und verlangt das vollständige `AnalysisResult` EXAKT wie in `expected.json`, ohne
Toleranz; bei Abweichung listet er Pfad und alt → neu. Läuft in CI mit `pnpm --filter engine test`.
Er ersetzt die Regel für den Rechner-Pfad **auf Engine-Ebene**, nicht ganz: Report-Aufbau und der
Wizard-Pfad (Urbanz, echter Kunde, bleibt ausserhalb des Repos) sind weiterhin von Hand
nachzuziehen. **Pflege:** `pnpm golden:update` erzeugt `expected.json` neu — nur im PR der
bewussten Rechenänderung, und der PR-Bericht nennt, welche Zahlen sich bewegt haben und warum.
**Nie zum Grünmachen**, und die Eingaben werden nicht nachgeladen (ein neuer Cloud-Stand ist kein
Grund für ein Update).

**Zweiter Golden-Fall `privat-bestand-pv-wien` — `[GEBAUT, 25.09.2026]`:**
`packages/extractors/test/golden/privat-bestand-pv-wien.test.ts` deckt den **Wizard-Pfad** ab
(`runAnalysisFromMeteringPointDraft` mit eingefrorenen Ports, Uhr fest auf 24.09.2026 13:04:38 UTC).
Quelle ist der Urbanz-Lauf vom 24.09.2026, anonymisiert (Lastgang × 0,93, PLZ 1010). Eingefroren ist
der volle Lauf, einschliesslich der bekannt fehlerhaften Jahres-Hochrechnung und PV-Rekonstruktion;
Details in der README dort. Ab jetzt läuft auch der Wizard-Pfad auf Engine-Ebene automatisch, von
Hand bleibt nur der Report-Aufbau. `pnpm golden:update` erneuert alle Golden-Fälle.

**Dritter Golden-Fall `gewerbe-geplante-pv-kappung` — `[GEBAUT, 18.12.2026]`:** ebenfalls Wizard-Pfad
(`packages/extractors/test/golden/`), vollständig synthetisch: NE 6 in NÖ, geplante PV aus zwei Flächen,
je ein Ergebnis mit `estimatedPvPeakMode: 'measured_peaks'` und ohne den Schlüssel.

**Grundsatz: Jeder korrekt laufende Kundenfall kommt anonymisiert ins Golden File.**

### Regel 13 — Der Batteriekatalog wird nur mit einer Rolle gelesen, für die RLS gilt (ab 23.09.2026, K3c)

Rechenpfade (öffentlicher Rechner, Wizard, künftige) lesen `public.battery_catalog` ausschliesslich
als `anon` oder `authenticated` — **nie mit `service_role` und nie über die SECURITY-DEFINER-
Pflegewrapper** (`admin_list_battery_catalog`/`admin_get_battery`). Beide sehen inaktive Entwürfe;
ein Entwurf mit ungeprüften Kenndaten stünde dann als Empfehlung im Kundenreport. Das gilt auch für
Messungen. Festgehalten an beiden Abrufstellen (`apps/website/lib/battery-catalog/source.ts`,
`apps/web/lib/admin/battery-catalog-source.ts`).

---

## Offene Abhängigkeiten (blockieren Validierung, nicht den Bau)

Solange nicht von Martin geliefert: mit **synthetischen** Daten + **Dummy**-Batteriekatalog arbeiten. **Keine ROI-Zahl als „echt" ausgeben**, bevor gegen einen echten Lastgang + echte Netzrechnung validiert wurde.
- Echter 12-Monats-Lastgang + Netzrechnung eines Bestandskunden (Validierungs-Gate).
- Leistungspreis-Systematik der 3 Netzbetreiber (Wiener Netze, Netz NÖ, Salzburg) → `billingModel`-Default.
- Batteriekatalog, CSV-Musterexporte (Netzbetreiber + Wechselrichter).
- **Parser-Einschränkung (BEHOBEN mit OP#4-Teillösung):** ~~`parser/detect.ts` erkennt genau EINE Zeitstempel-Spalte pro Zeile — ein Datum/Uhrzeit-Spaltenpaar wird nicht unterstützt.~~ Split-Timestamp (getrennte Datums- + Zeitspalte, Intervall-START) ist jetzt gebaut (`detectDateOnlyFormat`/`looksLikeTimeColumn`/`parseSplitTimestamp`, generisch für „Datum"/„Zeit von"/„Uhrzeit"). Der Demo-Bäcker bleibt bewusst kombiniert (Regressions-Grundlage). Details: s. OP#4-Teillösungs-Absatz unter „Stand & offene Entscheidungen".
- **Contract-Lücke (keine Blockade): Finanzierungsmodelle-Vergleichsansicht** (§3.9, Kauf vs. Subscription/Contracting). `AnalysisResult.perBattery` (§3.10) hat dafür noch KEIN Feld — bewusst nicht mitgebaut in Prompt 3.9, um den Contract nicht ohne vorherige Entscheidung zu erweitern (was genau enthält so ein Feld: monatliche Rate? Vergleichs-Break-even? beides?). ROI-Rechnung (`packages/engine/src/roi`) deckt bislang nur das Kauf-Modell (Einmalinvestment) ab. Vor dem Bau klären, welche Kennzahlen die Contracting-Ansicht braucht, dann Contract + Engine gemeinsam erweitern.

Details und der vollständige Stand: siehe `./Pflichtenheft_Kalkulator_MVP.md`, §8.

---

## Stand & offene Entscheidungen

> Lebendiger Handover-Anker. Neueste offene Punkte, die den Bau der Engine/Simulation berühren. Erledigtes wandert raus.

### Detailbericht: Seite 2 ist die Ergebnisseite des Berichts (31.12.2026)

Seite 2 des Detailberichts ist für JEDEN Fall das Kapitel „Das Wichtigste auf einer Seite" des Berichts, aus demselben Code (`SummaryPage`,
`customer-report-document.tsx`; Texte `detailReportCopy`). Drei Unterschiede: Kopfzeile „Detailbericht für …", unter der Tabelle nur „Vor Förderung und
Steuer." (privat „Vor Förderung."), Seitenzahl des Detailberichts; `frontPageErrors` vergleicht den Rest Wort für Wort. **⚠** Wer dort etwas ändert,
ändert beide PDFs. `buildExecutiveSummary` liefert weiter die Zahlen (Zusammenfassung, Kurzfassung, Bericht), zeichnet aber keine Seite mehr. „Ihre
Stromkosten heute" auf Seite 4 = Startwert des Wasserfalls mit „mit Spitzengebühr (€ X)", nur mit Jahresbasis und Ergebnisseite (`withPeakFee`,
`summary.ts`). Fachliche Tiefe: `Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „Revision 31.12.2026: Ergebnisseite des Berichts".

### Bericht: drittes PDF (30.12.2026)

`renderCustomerReportPdf` (`apps/website/lib/pdf-report/customer-report*.ts(x)`), Knopf „Bericht (PDF)" zwischen „Kurzfassung (PDF)" und „Detailbericht (PDF)" (= voller
Report). Höchstens 10 Seiten: Deckblatt, „Das Wichtigste auf einer Seite", Stromkosten, PV-Anlage (auch ohne Preis), Speicher, Stromtarif, Gesamtrechnung, Ausblick (Baustein
`outlook`), „Annahmen und Grenzen" (immer), Schlussseite. Alle Zahlen aus `buildCustomerBrief`, `buildReportCosts` und `buildOutlookModel`, Bausteine geteilt mit der
Kurzfassung (`customer-brief-page.tsx`, `customer-brief-proposal.tsx`, `customer-brief-charts.tsx`) — wer dort etwas ändert, ändert beide PDFs. Ein Kapitel ist eine Seite:
Platz in `CHAPTER_ORDER`, Eintrag in `CHAPTERS`, Prüfung in `reportErrors` (`test/customer-report-checks.ts`). **⚠** Vor dem Rendern `prepareBaseLetters` (`fonts.ts`), sonst
fehlt ab dem zweiten PDF einer Sitzung ein Buchstabe („usammen"). **⚠** Feste Höhen in react-pdf brauchen 1 pt Luft, sonst verschwindet der Text der Zeile.
CI-Schritt „Test website" (`pnpm --filter website test`) läuft im Job `test`.
Fachliche Tiefe: `Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „Bericht (30.12.2026)".

### Lastgang über 365 Tage: gerechnet werden die letzten 365 Tage (30.12.2026)

EINE Regel, `lastYearPeriod` (`shared/analysis-window.ts`, halboffener Zeitraum + Zeitzone), gelesen von Rechnung und Admin; gekürzt wird mit
`loadOfLastYear`/`loadInPeriod` (`engine/src/savings/last-year.ts`), bis 365 Tage kommt dasselbe Objekt zurück. `ENGINE_VERSION` 1.9.22-mvp, kein
Bündel-Sprung. **Wizard:** in `run-from-draft.ts` nach `combineLoadWithExportReports`; die PV-Schätzreihe wird mit der ganzen Datei gekoppelt und danach mit
demselben Zeitraum gekürzt. **Rechner:** nur über `readUploadedLoadProfile`, vor `rejectIfBeforeAnchor`. **⚠** Wer im Analyse-Lauf einen Lastgang braucht, nimmt
`parsed`, nie `wholeLoad`. **⚠** Bewusst ganze Datei: Parser, Metadaten, `readDailyConsumption`, PVGIS-Zeitstempel und -Prüfung, `gridTariffReadOfPoint`.
Hinweistexte: Report über `dataQuality.warnings`, Lastgang-Station und `tariffStichtag` über `apps/web/lib/admin/evaluated-period.ts`. Fachliche Tiefe:
`Pflichtenheft_Kalkulator_MVP.md` §3.7.1.

### Kurzfassung: gemeinsames Kostenmodell und neuer Aufbau (29.12.2026)

`buildReportCosts` (`apps/website/lib/pdf-report/report-costs.ts`) liefert Wasserfall bzw. Balken, Zusammensetzung und den Vermerk zur Spitzengebühr;
später lesen es auch der volle Report und ein mittlerer Bericht. In der Kurzfassung stehen nur ganze Euro, jede Summe ist die der GEZEIGTEN Zahlen.
**⚠** Eine neue Zahl dort braucht `shownEur`, nicht den Rohwert; `test/customer-brief-checks.ts` prüft Invarianten und gleiche Beträge in Unit- und
Snapshot-Tests, `COST_CONTROLS` (Report-Snapshots) trägt die Kontrollwerte. Der volle Report ist unverändert. Fachliche Tiefe:
`Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „Revision Kostenmodell und neuer Aufbau".

### Kurzfassung: Gesamtrechnung Schritt für Schritt (23.12.2026)

Seite 1/2 der Kurzfassung rechnen vor Förderung und Steuer; danach eine Schritt-Tabelle (Anlage → Förderung → Steuer) und ein Endergebnis
= letzter gerechneter Schritt. Geplante PV mit Investition UND Speicher: genau 3 Seiten (Solaranlage, Speicher, Gesamtrechnung).
Die Gesamtanlage rechnet allein `combinedPayback` (`engine/src/roi`), mit einer Anlage exakt die bestehende Rechnung; Bausteine
`customer-brief-total.tsx`. **⚠** Der Tarifwechsel ist nie Teil der Gesamtanlage; Schritt 3 nur mit Steuerwirkung für ALLE Anlagen.
Fachliche Tiefe: `Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md` („Revision Gesamtrechnung"), MVP §3.9.

### Speicher-Steuer nur mit Abschreibungsdauer, Umbruch mit Steuerblock, Förderhinweis (23.12.2026)

`taxAssumptionsOf` rechnet nur mit Steuersatz UND Abschreibungsdauer (IFB optional, wie die PV); `ENGINE_VERSION` 1.9.21-mvp. Mit Steuerblock bleiben im
PDF Diagramm + „Einordnung" (PV-Kapitel) bzw. Festpreis-Satz + Gerätehinweis (Empfehlung) zusammen (`document.tsx`). Entwurfsschlüssel `subsidyNote`
(≤ 120 Zeichen, nur Formular, `set_draft_field` weist ihn ab) → `report_input_meta.subsidyNote` → nur Kurzfassung (`parseSubsidyNote`, `shared`).

### Kurzfassung für den Kunden — eigenes PDF, 1–2 Seiten (23.12.2026)

Zweiter Knopf auf `/report/[requestId]`, Datei `coolin-kurzfassung-JJJJ-MM-TT.pdf`. Modell `pdf-report/customer-brief.ts` (Fall PV/Speicher/Tarif/keine, Blöcke,
Zahlen), Texte `customer-brief-copy.ts`, Dokument und Seitenaufteilung `customer-brief-document.tsx`. **Keine zweite Rechnung:** alles aus
`buildExecutiveSummary`, der Steuerwirkung der Hauptmaßnahme und `buildOutlookModel`; neu nur `PlannedPvYear.rawValueEur` (ungerundeter Jahreswert).
**⚠** Wer an der Vorderseite eine Zahl ändert, ändert sie hier mit — `customer-brief.test.ts` prüft Gleichheit mit dem Report und die gerenderte
Seitenzahl je Fall. Fachliche Tiefe: `Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „Kurzfassung für den Kunden".

### Geplante PV: Förderung und Steuerwirkung (23.12.2026)

Entwurfsschlüssel `pvSubsidyEurNet` und `pvDepreciationYears` (nur Gewerbe), gepflegt im Investitionsformular der PV-Station, beide in
`PLANNED_PV_ONLY_DRAFT_KEYS`. `plannedPvValue.subsidyEur`/`.tax` (`readDraftPlannedPvTax`); Amortisation auf Investition − Förderung.
Report: `plannedPvYearOf` liefert Netto-Investition und Steuerwirkung (Engine `calculateTaxEffectForBasis`, keine zweite Formel), Steuersatz/IFB
aus `assumptions.tax`, wenn vorhanden. Eigener Vertrag: Kopfzahl des PV-Kapitels zum neuen Vertragspreis. Weg-Name „Ihr Vertrag, neuer Preis,
mit Speicher" (`comparisonStorageWayLabel`). Report-Schriften: Unterschneidung „7." auf 0 (`apps/website/scripts/fix-seven-kerning.py`).
**⚠** `apps/web/assets/schnellreport-fonts` trägt noch die alte Unterschneidung.

### Geplante PV als Hauptmaßnahme im PDF-Report (23.12.2026)

Nur mit geplanter PV in den Kosten UND Jahreswert > 0 (`plannedPvFirstOf`, `pdf-report/planned-pv.ts`), sonst bitgleich. PV-Wert und
Amortisation kommen aus EINER Quelle, `plannedPvYearOf` (beim eigenen Vertrag zum neuen Vertragspreis, sonst der Kapitelwert).
Vorderseite: Boxen „Geplante PV-Anlage" und „Speicher" (ohne Speicher die Tarifwechsel-Box bzw. PV über die volle Breite), Zeile
„Dazu der Tarifwechsel …", Ring „(ohne PV)"; Zusammenfassung mit Hinweiszeile zur PV; „Unser Vorschlag" mit PV-Punkt auch neben
dem Tarifvergleich. **Nie eine Summe aus PV, Speicher und Tarif.** Linke Kopfzahl der Zusammenfassung (29.12.2026): Start des Wasserfalls aus
`buildReportCosts` und darunter der Kostenstand nach jeder Stufe — Stände, keine Ersparnisse. Das Lastgang-Diagramm gibt genau die Höhe her, die darüber
dazukommt (Zusatzzeilen, zweizeilige Boxen); beim eigenen Vertrag gibt das Wege-Diagramm jede Zeile des Wege-Satzes über zwei her; die Achse lässt bei Platzmangel
den mittleren Wert weg, „kW" steht frei. Der Snapshot-Lauf prüft jetzt je Fall, dass die Vorderseite eine Seite belegt.
Kosten ohne Leistungsteil tragen im vollen Report den Zusatz aus `withoutPeakFeeSuffix` (`report-copy.ts`, 30.12.2026); wer dort eine solche Zahl neu
zeigt, nimmt ihn. Der Hinweiskasten der Empfehlung steht nie allein auf einer Seite (Prüfung `deviceNotesError`).
**⚠** Der Bildschirm-Report zeigt die geplante PV nicht in der Kernaussage (bewusst nicht umgebaut).

### Wählbarer Tarifstand für Netz und Abgaben — `ratesAsOfDate` (22.12.2026)

Entwurfsschlüssel `ratesAsOfDate` (`RATES_AS_OF_DRAFT_KEY`, ISO-Datum, `readDraftRatesAsOf` in `shared/metering-point-draft.ts`); fehlt er,
ist alles bitgleich. Gesetzt gilt die Netzentgelt-Zeile und der Abgabenzeitraum DIESES Tages über den ganzen Lauf — gemessen,
Jahres-Hochrechnung, PV-Wert, geplante PV —, immer über `pinRatesToDate`; Börsenpreise bleiben beim gemessenen Zeitraum. Der Port
bekommt `TariffPricingRequest.ratesAsOf` und liefert nur die Zeile und die Abgaben des Tages (`readTariffPricingForAnalysis`).
**Leistungspreis** kommt dann aus der Zeile (`eur_per_kw_year` = Betrag, sonst 0; Stufenzeilen wie bisher), alles andere aus dem Entwurf.
**Abbruch vor der Rechnung** (`MeteringPointAnalysisError`): `rates_as_of_invalid`, `rates_as_of_unavailable` (Zeile, Abgaben oder
Preis-Port fehlen, Meldung nennt Datum und Lücke), `rates_as_of_price_basis` (Zeile nicht netto). Ergebnis: `AnalysisResult.ratesAsOf`
(Datum, Leistungspreis gerechnet/Entwurf), Report-Sätze an EINER Stelle (`apps/website/lib/rates-as-of-copy.ts`). Gewählt wird nur im
Formular der Tarif-Station (`data-entry-rates-as-of.tsx`, Optionen = `valid_from` nach dem letzten Messtag, serverseitig geprüft);
`set_draft_field` weist den Schlüssel ab. **⚠** Abgabensätze 2027 sind nicht gepflegt — ein Stand 2027 bricht bis zur Jahrespflege ab.

### Baustein „Ausblick" im PDF-Report — Standard aus (22.12.2026)

Kennung `outlook` (`shared/report-sections.ts`, in `OFF_BY_DEFAULT`), Kapitel „Ausblick: Wenn sich die Preise ändern" direkt hinter
der Empfehlung. Rechnung `pdf-report/outlook-model.ts` auf dem Eingang NACH `reportInputForDisplay`: Jahr 1 = Report-Zahlen, ab Jahr 2
Energie × (1+e)^k, Netz × (1+n)^k, Abgaben fest, Einspeisung nur fallend; Speicher auf dem dynamischen Pfad mit positivem Energie-Teil
ohne Preissteigerung; Alterung nur auf PV und Speicher. Basis wie `headlineStorageOf` (Jahresfall komplett aus `annualScenario`).
`null` ohne `input.outlookAssumptions`, mit Bestandsspeicher, ohne `annualCosts`/Komponenten, bei geplanter PV unter 365 Tagen.
Texte/Tabelle `outlook.ts`, Diagramm nativ (`outlook-chart.tsx`); die Begründungen stehen immer auf der Folgeseite. Beim eigenen Vertrag
trägt „Ihre geplante PV-Anlage" zusätzlich den PV-Wert zum neuen Vertragspreis. Vor Steuern, kein Barwert, keine Engine-Änderung.
**⚠** Der Snapshot-Test prüft in jedem Fall mit Modell: Spalte „Preise unverändert" = Speicher- und PV-Zahlen des Reports.

### Outlook-Annahmen: Tabelle, Formular, Transport — noch ohne Anzeige (22.12.2026)

Tabelle `packages/shared/src/price-outlook.ts` (`PRICE_OUTLOOK_TABLE`): je Land und Zeitraum acht Werte (Energie und Netz je
Niedrig/Mittel/Hoch, Alterung PV und Speicher) in %/Jahr, jeder mit `basis`, Kundentext `reason` und interner Fundstelle `sourceNote`.
AT ab 22.12.2026; **DE bewusst ohne Eintrag** (keine belegte Netz-Herleitung) — dort nur mit vollständigen Projektwerten.
**Keine Zahl ohne Begründung:** ein neuer Wert braucht beides, der Test prüft es. **Pflege mit der Jahrespflege**: alten Eintrag
mit `validUntil` beenden, neuen anlegen, nicht editieren; das Formular warnt, wenn `statedOn` älter als 12 Monate ist.
Projektwerte: Entwurfsschlüssel `OUTLOOK_DRAFT_KEYS` + `outlookReason` (`metering-point-draft.ts`), eigenes Formular „Outlook:
Preisszenarien" in der Tarif-Station mit eigener Aktion (`data-entry-actions-outlook.ts`); `set_draft_field` weist sie ab.
Transport: `resolveOutlookAssumptions` am Tag der Übergabe → `report_input_meta.outlookAssumptions` (Werte, ohne `sourceNote`),
gelesen streng über `parseResolvedOutlookAssumptions` → `PdfReportInput.outlookAssumptions` (ungültig = `null`, kein Rückfall).
**⚠** `report_input_meta` wird nicht archiviert (Übergabe 24 h, `platform.analyses` trägt es nicht).

### Jahreskosten je Tarifweg und PV-Wert in Teilen — `annualCosts` (22.12.2026)

Additiv, noch keine Anzeige; `ENGINE_VERSION` 1.9.20-mvp, kein Bündel-Sprung. **`AnalysisResult.annualCosts`** (und
`AnnualScenario.annualCosts` aus dem Jahreslauf): `ways.{own,comparison,dynamic}` je mit `energyCostPerYear` (Energie samt
Aufschlag + Lieferanten-Grundgebühr), `gridCostPerYear` (Netz-Arbeitspreis, Netzverlust, Netz-Jahrespauschale, Messpreis),
`leviesCostPerYear` (Abgaben je kWh, EAG-Pauschale, EAG-Grundpreis €/Jahr; als REST), `feedInCostPerYear` (≤ 0) und
`totalCostPerYear` = Monatsreihe × `annualizationFactor`, exakt die Zahl der Pfadwahl (`bestWithoutStorage`,
`recommendedFixedPath.costWithoutStoragePerYearEur`); Energie und Netz je mit Gebrauchsabgabe, ohne Leistungspreis. Ein Weg fehlt
mit seiner Monatsreihe; ohne Preisreihe fehlt das Feld. `demand.gridCostPerYear` = `leistungspreisCostPerYear` × Gebrauchsabgabe-Faktor
(**anders als `current` MIT Gebrauchsabgabe**, wie die Speicher-Ersparnis), `demand.leviesCostPerYear` = EAG je kW. Die Teile entstehen in
`monthlyComparisonOf` (`…WithParts`), bewertet in `savings/annual-costs.ts`. Bei DE-Stufen trägt `gridCostPerYear` AP Stufe 1, die
Stufenkorrektur steht in `demand` — zusammen die Netzkosten der gewählten Stufe. **`plannedPvValue.annualValueComponents`** (Summe =
`annual.valueEur`) und **`annualAtContractPrice`** (nur `own_contract`, netto, Preis ohne heutigen Aufschlag über `fixedTariffParams`),
beide nur mit `annual`. `FIELD_KIND`: alle neuen Beträge `money`.

### Energie-Ersparnis in vier Teilen — `energySavingComponents` (22.12.2026)

Optionales Feld auf `BatteryResultEntry`, `RecommendedFixedPath`, `AnnualScenarioDevice` (und damit am Bestandsspeicher):
`energyPartPerYear` (Energiepreis samt Aufschlag × (1 + GA)), `gridPartPerYear` ((Netz + Netzverlust) × (1 + GA)),
`leviesPartPerYear` (Abgaben je kWh, als REST gebildet), `feedInPartPerYear` (Änderung des Einspeiseerlöses). Summe =
`energySavingPerYear`; die Gebrauchsabgabe bleibt bei ihrer Basis. Die Preisteile entstehen im selben Loop wie der Gesamtpreis
(`combinedIntervalPrices` → `IntervalTariffRates.priceParts`), bewertet in `savings/energy-components.ts`; `energySavingPerYear`
wird unverändert gerechnet. Ohne volle Preisreihe (`energy_price_only`) sind Netz und Abgaben exakt 0. `FIELD_KIND`: alle vier
`money`. Zusatzszenarien (`addonScenarios`) tragen das Feld nicht. Noch keine Anzeige. `ENGINE_VERSION` 1.9.19-mvp, kein Bündel-Sprung.

### Rechner-App nur mit Zugangstoken (03.11.2026)

`apps/website/middleware.ts` weist jede Anfrage (Seiten, RSC, Server Actions; ausgenommen `_next/static`, `_next/image`, `brand/`, `report-fonts/`) ohne gültiges Token im Query-Parameter `zugang` mit 401 ab; coolin.at stellt es nur nach der Admin-Prüfung aus (`shared/calculator-access.ts`, HMAC-SHA256, 12 h). Fail-closed: ohne `CALCULATOR_ACCESS_SECRET` (beide Vercel-Projekte, gleicher Wert) 401 für alle. Alle Antworten tragen `X-Robots-Tag: noindex, nofollow` (`next.config.mjs`), bewusst keine robots.txt.
**⚠** Eine neue Navigation innerhalb der Rechner-App muss den Parameter mitführen, sonst endet sie in 401; Messläufe gegen die Live-URL brauchen ein Token.

### Speicher je Gerät auf dem günstigsten Tarifpfad (21.12.2026)

Gilt nur mit rechenbarem dynamischem Tarif; sonst bitgleich ohne neue Felder. Je Katalog-Gerät laufen zwei Pfade (`recommendation/storage-path.ts`):
`dynamic` (wie bisher) und `fixed` (derselbe Lauf mit `dynamicTariff: null` am günstigeren Festpreis aus Ist- und Vergleichstarif). Es gilt der Pfad mit
den kleineren Jahreskosten mit Speicher, bei Gleichstand `dynamic`; die bestehenden Felder des Eintrags tragen dessen Werte (gegen DENSELBEN Tarif ohne
Speicher). Gereiht wird nach `netVsBestOverHorizon`: Ersparnis gegen den besten Weg OHNE Speicher (`bestWithoutStorage`) — auch im Jahreslauf.
`ENGINE_VERSION` 1.9.17-mvp, kein Bündel-Sprung.
**⚠ (a)** „aWATTar mit Ladesteuerung" ist immer der dynamic-Lauf des empfohlenen Geräts, auch bei `storagePath: 'fixed'`; der Festpreis-Weg steht in
`recommendedFixedPath`. **(b)** HT/NT-Tarife rechnen den Festpreis-Pfad flach, wie „Ihr Tarif heute". **(c)** Zusatzszenarien zum Bestandsspeicher
(`addonScenarios`) kennen nur den dynamic-Pfad.
**Jahreslauf:** `annualScenario.devices` trägt je Gerät dieselben Pfadfelder, dazu `annualScenario.recommendedFixedPath`.
**Report (PR 3):** EINE Auswahl, `storageEconomicsOf` (`apps/website/lib/storage-economics.ts`), im Jahresfall nur aus `annualScenario`, sonst nur aus dem
gemessenen Lauf. `analysisWithStorageEconomics` legt sie an den zwei Eingängen (`reportInputForDisplay`, `report.tsx`) in `totalSavingPerYear`,
`amortizationYears`, `netSavingOverHorizon`, `taxEffect`; danach ist `totalSavingPerYear` NICHT mehr Energie + Leistung, die Differenz ist `tariffGapEur`
(eigene Zeile). Gesamtzahl der Vorderseite = Tarifwahl + Energie-Anteil + Kappung auf dem Tarif des Speichers. „Gesamtmaßnahme" ist entfallen: gegen den
besten Weg ohne Speicher gerechnet wäre sie die Rückzahlzeit des Speichers. Bei `fixed` steht der Weg „… mit Speicher" (`fixedStorageWayOf`), Wert der
Ladesteuerung und Ladepreis entfallen. Snapshot `gewerbe-geplante-pv-kappung.festpreis-speicher`. **⚠** Die Archivspalte `annualSavingEur`
(`analysis-bundle.ts`) trägt weiter die Ersparnis gegen denselben Tarif.

### Vergleichstarif als künftiger Preis des eigenen Vertrags (21.12.2026)

Entwurfsschlüssel `tariffComparisonRelation` (`other_supplier` | `own_contract`, Tarif-Station); fehlend = `other_supplier`, dann alles bitgleich. Nur
`own_contract` reist in den Contract (`comparisonSupplier.relation` → `monthlyComparison.comparisonRelation`). **Engine:** der heutige Preis ist kein Weg mehr —
Festpreis-Pfad = Vergleichstarif, `bestWithoutStorage` = min(Vergleichstarif, Börse) (`storage-path.ts`). `ENGINE_VERSION` 1.9.18-mvp, kein Bündel-Sprung.
**Report:** Name („Ihr Vertrag, neuer Preis ab TT.MM.JJJJ", Datum nur bei genau einem „ab TT.MM.JJJJ" im eingetragenen Namen; das Original
reist als Marke `ownContractEnteredName` mit) und Wegfall der Wechselprüfung entstehen an EINER Stelle (`analysisWithOwnContract`,
`apps/website/lib/own-contract.ts`, an beiden Eingängen). Ersparnis zählt überall ab dem NEUEN Preis (`measureWaysOf`, `referenceEurOf`,
`annualScenarioSavingsOf`), die Preisänderung steht nur als Informationszeile — mit geplanter PV OHNE sie gerechnet
(`contractChangeWithoutPvOf` = Stufe „contract" im Kostenmodell); das Wege-Kapitel misst weiter am heutigen Preis, mit PV, und nennt beide Zahlen.
**⚠** Wer eine neue Ersparnis über die Tarifwege bildet, nimmt `measureWaysOf`, nicht `ways.ways`. **⚠** Ohne dynamischen Tarif gibt es keinen
Tarifvergleich — der Speicher rechnet dort weiter zum heutigen Preis, auch bei `own_contract`. **⚠** Ein Report-Kapitel nie allein proberendern: das verdirbt den Schrift-Cache (`fixed-storage-fit.ts`).
Snapshots `….festpreis-speicher-eigener-vertrag`, `….eigener-vertrag-datum-geraetehinweise`.

### Speicher im Fixpreis entlädt bei Gleichstand (21.12.2026)

`runSurplusOptimizedDispatch` läuft mit `tieBreak: 'discharge'`, sobald die Preisreihe keinen Börsenpreis enthält (`isDynamicPriceSeries`, `tou.ts`) —
in `simulate.ts` und `optimal-control.ts` gleich, sonst könnte die Rückblick-Obergrenze unter dem Wert liegen. Vorher blieb der Speicher bei konstantem
Preis voll stehen; die Energie-Ersparnis stimmt ohne Kappung jetzt mit `ownTariffStorage` überein. Mit dynamischem Tarif bitgleich. `ENGINE_VERSION`
1.9.16-mvp, kein Bündel-Sprung. **⚠** HT/NT-Tarife ohne dynamischen Tarif haben keine volle Preisreihe und erreichen diesen Planer nicht.

### Kappungs-Diagramm und Schwellenlinie ohne Wege-Kapitel (19.12.2026)

`peakShavingChartData` hängt an der gerechneten Kappung (`peakWayShown`), nicht mehr am Wege-Kapitel — damit steht auch die Linie im Lastgang-Block
der Vorderseite ohne Tarifvergleich. Wo das Diagramm steht, entscheidet allein `peakShavingChartPlacement`: bei Weg 5, sonst unter den Kapp-Zeilen in
„Empfehlung und Wirtschaftlichkeit". **⚠** Bestandsspeicher ohne Weg 5: kein Diagramm, weil die Empfehlung dort ein anderes Gerät beschreibt. Am
Bildschirm zeichnet `load-chart.tsx` die Schwelle ohnehin immer.

### Report-Texte ohne dynamischen Tarif und bei geplanter PV (19.12.2026)

Nur Text, keine Zahl. **(1)** „Unser Vorschlag" ohne Tarifvergleich (`ownTariffPoints`, `advice.ts`): geplante PV (aus `plannedPvValue`) und empfohlener
Speicher (`recommendationVerdictOf`, Hauptquelle der Ersparnis), der grössere Wert zuerst. Mit Tarifvergleich stehen beide Punkte NICHT da, dort nennt der
Maximum-Punkt den Speicher; rechnet sich kein Gerät, bleibt der Verweis. **(2)** Der Einspeise-Hinweis zu reinem Bezug entfällt bei geplanter,
geschätzt abgezogener PV im PDF (`dataQualityNoticeOf`) und am Bildschirm (`report.tsx`). **(3)** `NO_DYNAMIC_TARIFF_TERMS_NOTE` ist neutral; die Vorderseite nimmt nur dessen ersten Satz
(`NO_DYNAMIC_TARIFF_COMPARISON`), weil ihr Slot zwei Zeilen fasst. Snapshot `gewerbe-geplante-pv-ohne-dyn-tarif`.

### Monatszählung chronologisch (18.12.2026)

Abrechnung (`monthly_*`), Schwellensuche/Reserve und EAG-Förderbeitrag Leistung zählen Monate mit Jahr; einzige Quelle ist
`chronologicalMonths` (`engine/src/peaks/chronological-months.ts`). **Gewicht** eines Monats in der Jahressumme = 1/12 × eigene Tage im Fenster ÷
Tage aller Monate mit demselben Kalendermonat; ohne doppelten Kalendermonat genau 1/12 und das Ergebnis bitgleich. `billedKw` trägt die
Gewichtung schon (ein doppelter Monat geht einmal als tagesgewichtetes Mittel ein, Mindestleistung je Teil), `coveredMonths` zählt weiter
Kalendermonate, `demandChargeKwPerYear` ist unverändert. `current.monthlyPeaksChrono` steht nur bei doppeltem Monat im Ergebnis;
`monthlyPeaksKw` bleibt das Maximum je Kalendermonat. `annual_max` rechnet unverändert. `ENGINE_VERSION` 1.9.12-mvp, kein Bündel-Sprung.
**⚠** Gerechnet wird mit `capForInterval`, nie mit `capKwByPeriod` (12 Anzeige-Plätze, bei doppeltem Monat die höhere Schwelle). Der Jahreslauf der
Hochrechnung endet am letzten Messtag und trägt deshalb meist einen doppelten Monat.

### Baustein „Monatsspitzen" (Standard aus) und chronologische Schwellen (19.12.2026, Schritt 5)

**Ergebnis:** `dispatchTrace.monthlyCapsChrono` (Jahr + Monat, Tage, Gewicht, Schwelle je Gerät) steht GENAU DANN, wenn bei `monthly_*` eine Kappung gerechnet
ist; `capKwByPeriod` bleibt unverändert daneben. `ENGINE_VERSION` 1.9.15-mvp, kein Bündel-Sprung.
**Report:** eigenes Kapitel „Ihre Monatsspitzen" vor der Empfehlung (`pdf-report/monthly-peaks.ts`), nur wenn ausdrücklich gewählt, monatlich abgerechnet und mit
Leistungspreis. Spitzen aus `peakLoadProfileOf`, Geld = kW × Satz × Gewicht; bindet die Mindestleistung oder hält der Speicher die Schwelle nicht ganz, steht die
Differenz als eigene Zeile. Netzentgelt-Stufen: ohne Euro-Spalten. Schwellen liest der Report nur aus der Liste (`capPeriodsOf`, `lib/cap-periods.ts`, auch für
beide Diagramme und die Zeile „Kapp-Schwelle") — fehlt sie (ältere Ergebnisse), bleibt die Linie je Kalendermonat und die Tabelle ohne Speicher-Spalten.
**⚠** Eine fehlende Baustein-Liste heisst „alle ausser `OFF_BY_DEFAULT`" (`shared/report-sections.ts`); wer einen neuen Baustein standardmässig aus haben will,
trägt ihn dort ein, das Admin-Häkchen folgt (`reportSectionOnByDefault`). Snapshot `gewerbe-geplante-pv-kappung.measured-peaks-monatsspitzen`.

### Spitzenkappung mit geplanter PV — Modus `measured_peaks` (18.12.2026)

`computeAnalysis(…, { estimatedPvPeakMode: 'measured_peaks', measuredLoad })`; fehlt der Modus, gilt `'blocked'` (Blocker `estimated_pv`,
unverändert). **Pessimismus-Regel:** die PV darf eine abgerechnete Spitze nie senken — Spitzen heute, Schwelle, Reserve und abgerechnete
Spitze mit Speicher (= Monatsschwelle) kommen aus `measuredLoad` (vor dem PV-Abzug), Fahrplan und Energie laufen auf dem Netto-Lastgang, ein
Dispatch (`engine/src/simulation/peak-mode.ts`). Kennzeichnung `assumptions.estimatedPvPeakMode`, nur wenn aktiv. `ENGINE_VERSION` 1.9.11-mvp,
kein Bündel-Sprung.
**Entwurfsschlüssel `estimatedPvPeakMode`** (`'blocked'` | `'measured_peaks'`, optional; fehlend oder unbekannt = `'blocked'`): gelesen nur über
`readDraftEstimatedPvPeakMode` (`shared/metering-point-draft.ts`) in `run-from-draft.ts`, das den gemessenen Lastgang (nach den Anlagenberichten,
vor dem PV-Abzug) als `measuredLoad` mitgibt. Er wirkt nur, wenn die Schätzreihe abgezogen wird.
**Wizard (PV-Station, nur bei „geplant"):** Checkbox „Lastspitzen vorsichtig rechnen", eigene Action `saveMeteringPointPvPeakModeAction`. „Geplant" neu
gewählt setzt `measured_peaks`; ein Bestandsentwurf ohne Schlüssel bleibt ohne, bis jemand anhakt; Abhaken speichert `blocked`; „in Betrieb", „nein" und
Löschen entfernen den Schlüssel (`pvPeakModeChangeFor`, `pv-draft.ts`).
**Report:** die gemessene Reihe reist nur im Modus mit (`report_input_meta.measuredGridPowerKw` → `PdfReportInput.measuredLoadProfile`). Wer im Report
eine Spitze zeigt, nimmt `peakLoadProfileOf` (`pdf-report/peak-load.ts`), nie `input.loadProfile`; Texte hängen an `peaksAreMeasured`. Im Modus `blocked` mit
geplanter PV nennt „Voraussetzungen" die fehlende Kappung. Snapshot-Fälle `gewerbe-geplante-pv-kappung.*`. **Teiljahr-Hochrechnung:** rechnet weiter
`'blocked'` — ihr Kapitel entfällt bei PV.
**Bewusst akzeptiert (Wechselwirkung a):** Laden „im Schatten der PV" — ein reales EMS regelt am Zähler und nimmt die Ladeleistung zurück.
Das Nachladen bis zur Reserve ist pessimistisch begrenzt (gemessener Bezug + Ladeleistung ≤ Schwelle) und läuft im Modus auch im
PV-Überschuss aus dem Netz (`measuredDraws` in `runCombinedDispatch`); ohne den Modus lädt ein Überschuss-Intervall weiter nur aus der PV.
**Benutzungsdauer-Stufen:** die Stufe folgt aus Netto-Energie ÷ gemessener Spitze — mit PV sinkt die Benutzungsdauer, so wird es auch abgerechnet.
**Ladeplanung (Schritt 2b, `ENGINE_VERSION` 1.9.13-mvp, kein Bündel-Sprung):** im Modus plant auch bei aktiver Kappung die PV-Planung
(`runSurplusOptimizedDispatch`), sofern Einspeisung und Preisreihe da sind; Auswahl in `simulate.ts` an `measuredLoad`. Ladegrenze dort ist
Schwelle − Last (bei Überschuss also mehr als die Schwelle). Unter der Reserve gilt dieselbe Nachladegrenze (`IntervalState.measuredKw`).
**Rückblick-Obergrenze im Modus** = Optimum über den ganzen Zeitraum (`simulation/optimal-control.ts`, 400 SoC-Stufen, ~0,5 s je Analyse),
ausgewiesen wird max(Optimum, Wert der Ladesteuerung); der Report-Text hängt an `assumptions.estimatedPvPeakMode`. Ohne Modus ist sie
weiter der bisherige Planer mit echten Werten — kein Optimum, kann deshalb unter dem Wert liegen.
**Backlog:** bestehende PV mit Kappung auf dieselbe Planung und Obergrenze (eigener Folge-PR, ändert Zahlen bestehender Fälle; dort hält der
Fahrplan Schwelle und Reserve heute nicht immer) · E1f: über der Schwelle mehr entladen als zum Kappen nötig (ändert eine Dispatch-Regel).
Der Befund „Schwelle nicht haltbar bei doppeltem Kalendermonat" (Sungrow ST510) ist behoben, s. Abschnitt darüber.

### Wert der geplanten PV — `plannedPvValue` (19.12.2026, Schritt 3A/3B)

Bei abgezogener Schätzreihe und bekanntem Ist-Tarif trägt das Ergebnis `plannedPvValue` (`shared/planned-pv-value.ts`, gerechnet in
`extractors/src/analysis/planned-pv-value.ts`): „ohne PV" = GEMESSENER Lastgang, „mit PV" = Netto-Lastgang — umgekehrt zu `pvValue`
(bestehende PV). Beide Seiten sind „Ihr Tarif heute", OHNE Speicher; Leistungspreis, EAG je kW und Stufenkorrektur bleiben draussen.
Jahreswert nur ab 365 Messtagen, sonst `null`: die Wochenblock-Füllung des Jahreslaufs trüge die Erzeugung der gemessenen Jahreszeit in die
fehlende. Investition optional über `pvInvestmentEurNet` (`readDraftPvInvestmentEurNet`, nur bei geplanter PV). `ENGINE_VERSION` 1.9.14-mvp,
kein Bündel-Sprung.
**Schritt 3B (Anzeige):** Kapitel „Ihre geplante PV-Anlage" (`pdf-report/planned-pv.ts`, nach „Ihr Lastgang", vor den Wegen), nur mit
`plannedPvValue`; unabhängig von `SHOW_PV_VALUE_AMOUNTS`. `reduceAnalysis` lässt das Feld bei `pvStage: 'existing'` weg (Standardprofil minus
Schätzung trägt es auch dort). Investitionsfeld in der PV-Station; `PLANNED_PV_ONLY_DRAFT_KEYS` (`pv-draft.ts`) ist die eine Aufräum-Stelle für
alles, was nur bei geplanter PV gilt. Der Hinweiskasten „PV-Erzeugung geschätzt" liest `report_input_meta.estimatedPv` (`reportEstimatedPvMeta`).
**„heute" bei abgezogener geplanter PV:** die Kosten „Ihr Tarif heute" enthalten die PV schon. Jede Beschriftung hängt an
`costsIncludePlannedPv` (`report-copy.ts`; im PDF als Marke auf der Analyse, gesetzt allein in `reportInputForDisplay`); die echten Kosten ohne PV
stehen in `plannedPvValue.measured.withoutPvEur`. **⚠** Wer eine neue „heute"-Kostenstelle baut, nimmt `currentTariffLabel`. Lastspitzen „heute"
bleiben im Modus `measured_peaks` richtig (gemessen). Der Wert ist in der Ersparnis des Speichers NICHT enthalten (die rechnet schon mit PV).

### Aufschlag Lieferant ct/kWh (18.12.2026)

`TariffParams.supplierSurchargeCtPerKwh`/`supplierSurchargeLabel` (netto, nur bei `supplierTariff: 'known'`, Wizard-Handeingabe, nicht
im Scan) liegen auf jedem Energiepreis des IST-Tarifs: Arbeits-, Nacht- und Fensterpreis, immer über `withSupplierSurcharge` (`shared/tariff.ts`),
in Wien samt Gebrauchsabgabe. Nicht auf Börse, Vergleichstarif, Netz, Einspeisung. Leer oder 0 → Feld fehlt, Ergebnis bitgleich; im Formular
nimmt 0 einen Aufschlag zurück (leer lässt ihn stehen). Report: eigene Zeile „Aufschlag Lieferant" in „Tarifkomponenten", auch beim
Privatkunden netto genannt. `ENGINE_VERSION` 1.9.10-mvp, kein Bündel-Sprung. **⚠** Wer den Ist-Arbeitspreis neu liest, nimmt die Hilfsfunktion.

### Assistent: Verhalten am Werkzeuglimit und bei leerer Antwort (10.10.2026)

Gilt für Energieberater und Kunden-Chat (gemeinsame Schleife `apps/web/lib/project-chat/agent.ts`).
Bei `MAX_TOOL_CALLS_PER_TURN` (8, unverändert) folgt ein Schlussaufruf mit `tool_choice: none` und unveränderter
Werkzeugliste; die Anweisung `TOOL_LIMIT_FINAL_INSTRUCTION` steht nur im Request (hinter den tool_results) und nie im
Verlauf, die Antwort wird normal gespeichert → `ok` mit `limitReached: true` und Hinweis „Es gibt noch Offenes".
Endet ein Turn ohne sichtbaren Text, kommt `empty_reply` (statt `ok` mit leerem `reply`); `tool_limit` nur noch, wenn auch
der Schlussaufruf scheitert. Beide tragen `partialReply` (Zwischentexte früherer Durchläufe), die Dialoge zeigen sie.
Je Durchlauf wird `[project-chat] Durchlauf` mit `kind`, `round`, `stopReason`, `outputTokens`, `toolUses` geloggt — nur
Metadaten. **⚠** Ein `tool_use` im Schlussaufruf wird verworfen, nicht gespeichert (sonst Aufruf ohne Ergebnis im Verlauf).

### Markierung „Leistung begrenzt" je Gerät auf Seite 17 — PR G (08.10.2026)

In der Vergleichstabelle trägt jede Zeile eines Geräts mit Engine-Hinweis `power_limited` (`isPowerLimited`, `rank.ts`)
unter dem Gerätenamen „Leistung begrenzt" (7,6 pt, `ReportTableRow.note`); der Absatz darüber erklärt sie. Nur im
Jahresfall (`ComparisonSelection.markPowerLimited`) — linearer Altfall, Bestandsfall, Bildschirm (Karten tragen den
Hinweis schon je Gerät) und CSV unverändert. **Kein Filter:** Z1 ist bei allen 34 Geräten 100 %, Z2 bräuchte einen
Engine-Lauf je Gerät (neue `ENGINE_VERSION`). „Leistung begrenzt die Kappung" bricht in der 96-pt-Spalte um (112,5 pt).

### Eine Rechenbasis im Jahresfall — E2 (08.10.2026)

**Basisregel (bindend):** Steht das Jahreskapitel (`annualBasisApplies`, `shared/annual-scenario.ts` — EINE Bedingung
für Report und Wizard-Lauf, `SHOW_ANNUAL_SCENARIO_CHAPTER` liegt deshalb jetzt in `shared`), stehen Reihung, Empfehlung
und jede Zahl je Gerät auf „Speichergrösse und Gerätewahl" (Kurve, Tabelle, Abstand, Zählzeile, Nach-Steuer-Satz) auf
der Jahres-Ersparnis. **Empfehlung = Rang 1 des Jahreslaufs.** Ohne Jahreskapitel bleibt alles linear und bitgleich.
`buildAnnualScenario` rechnet dafür den ganzen Katalog auf dem gefüllten Jahr (Bestandsfall unverändert nur der
Bestandsspeicher) und VOR dem Messzeitraum-Lauf; der übernimmt nur die Reihung (`computeAnalysis(…, { ranking })`), so
dass Weg 4, Rückblick-Obergrenze und alle Messzeitraum-Zahlen zum empfohlenen Gerät gehören. Je Gerät:
`annualScenario.devices` (Energie- und Leistungs-Anteil), im Report `annualCatalogEntriesOf`/`annualRoiOf`
(`headline-storage.ts`), gerundet wie die Hauptzahl. Bündel-Fassung 17, `ENGINE_VERSION` 1.8.0-mvp. Fachliche Tiefe:
`Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „Speichergrösse und Gerätewahl (08.10.2026, E2)".

**⚠ Beim nächsten Umbau mitzudenken: (a)** Die Schwellensuche ist UNVERÄNDERT (niedrigste haltbare Schwelle) —
offener Engine-Befund: ein stärkeres Gerät gleicher Kapazität kappt tiefer und verliert mehr Energie-Anteil, als es an
Leistungs-Anteil gewinnt (Bestandsaufnahme Seite 17). **(b)** Gespeicherte Render-Anfragen vor Fassung 17 werden beim
Öffnen neu gerendert, nicht neu gerechnet: dort steht die Empfehlung linear gereiht, die Tabelle linear und die
Hinweiszeile „einheitlich linear hochgerechnet" bleibt. **(c)** Der Wizard-Lauf dauert länger (Jahreslauf über den
ganzen Katalog; im Harness 6,0 → 17,0 s am 34-Geräte-Fall, Render-Seite ohne eigenes `maxDuration`, Projekt-Vorgabe
300 s). **(d)** Liegt die Bedingung vor dem Lauf vor, fehlt aber der Monatsvergleich des Messzeitraums, rechnet der
Messzeitraum-Lauf ein zweites Mal linear (ohne Kapitel keine Jahresreihung).

### IFB-Verkürzung der Amortisation im Wert der IFB-Zeile (07.10.2026)

Steuerblock (PDF und Bildschirm, `taxEffectLines`, `report-copy.ts`): der Wert der Zeile „Investitionsfreibetrag, einmalig"
lautet bei IFB > 0 und Verkürzung ≥ 0,05 Jahre „€ {IFB} · Amortisation {x,y} Jahre kürzer" (gerundet 1,0 → „1 Jahr"); sonst
unverändert „€ {IFB}". Die Verkürzung kommt aus `ifbEffectOf` (`apps/website/lib/ifb-effect.ts`, zwei `calculateRoi`-Läufe mit/ohne
IFB-%). Eine eigene Zeile gibt es bewusst nicht: die Kapitelseite ist voll (24,7 pt Reserve, eine Zeile kippte sie auf die
nächste Seite), und der Netto-Gewinn des IFB ist exakt der IFB-Betrag, den die Zeile ohnehin nennt. Der Hinweistext unter
dem Block (`taxEffectNoteOf`) erklärt, wenn die Amortisation nach Steuern länger ist als vor Steuern: Fall A mit Halbsatz
„der Investitionsfreibetrag verkürzt sie um {x,y} Jahre", Fall B (Verkürzung < 0,05) ohne, Fall C (sonst) der bisherige Text.
Engine und Vorderseite unverändert.

### Steuer-Beschriftung, Hilfetexte, Hinweiszeile unter der Gerätetabelle (07.10.2026)

Nur Text, keine Zahl. **(1)** Label „Abschreibung über N Jahre" → „Steuerersparnis durch Abschreibung, über N Jahre"
(`taxEffectLines`, `report-copy.ts`, PDF und Bildschirm aus derselben Quelle) — der Wert ist die jährliche Steuerersparnis,
nicht die Abschreibung. **(2)** Hilfetexte unter „Steuersatz" (GmbH 23 % KöSt, sonst persönlicher Grenzsteuersatz) und
„Investitionsfreibetrag" (Öko-IFB 22 % bis 31.12.2026, danach 15 %, Stand WKO 01.2026) in `step-tariff.tsx` und
`assumptions-panel.tsx` über das neue Prop `help` von `NumberField`; im Admin-Wizard (`apps/web` `data-entry-assumptions.tsx`)
nachgezogen mit denselben Texten über das neutrale `hint` von `AdminField` (dort `muted`, nur ein Fehler ist rot).
**⚠ Die Vorgabewerte stehen unverändert; 2027 sinkt
der Öko-IFB — im Fahrplan zu vermerken.** **(3)** Unter „Speicher im Vergleich" steht EINE Zeile (`tableFootnote`), nur noch bei
einem Ergebnis vor Fassung 17 (Jahreskapitel ohne `annualScenario.devices`) — s. E2 oben.

### Steuerblock rechnet mit der Ersparnis der Überschrift (07.10.2026)

Im PDF-Kapitel „Empfehlung und Wirtschaftlichkeit" nahm der Block „Steuerliche Wirkung" `entry.taxEffect` (aus der
linearen `totalSavingPerYear`), während Ersparnis, Amortisation und Netto darüber die Jahres-Ersparnis des
Jahreskapitels trugen — zwei Ersparnisse in einem Kapitel (Müldür: 5,4 Jahre / € 9.055 statt 6,06 / 6.836).
Jetzt `taxEffectOf(analysis, entry, headline)` (`apps/website/lib/pdf-report/headline-storage.ts`): bei `basis: 'annual'`
läuft `calculateRoi` mit der Ersparnis der Überschrift (Förderung als Festbetrag, Steuerannahmen aus
`assumptions.tax`), sonst bleibt der Engine-Wert bitgleich. Engine unverändert.

**⚠ Noch linear:** CSV (`csv-export.ts`), Bildschirm-Karte (`recommendation-card.tsx`) und `perBattery`-Zahlen in
`summary.ts`/`report-copy.ts`. Der Gerätevergleich (`comparison.ts`) steht seit E2 auf Jahresbasis (s. oben).

### Rechnungs-Scan: leere/abgeschnittene Antwort, ein Wiederholversuch (29.09.2026)

Ursache (Müldür, 3 von 5 Rechnungen): `SyntaxError: Unexpected end of JSON input`. `claude-sonnet-5` denkt
ohne `thinking`-Parameter adaptiv, die Denk-Tokens zählen gegen `max_tokens` (war 4096), und `stop_reason`
wurde nie gelesen. Wirkung (`extractors/src/invoice-scan/extract.ts`): `max_tokens` 16000; GENAU EIN
Wiederholversuch je Rechnung bei leerem/nicht parsebarem Text oder `max_tokens` (dann 20000) und bei
429/5xx/Verbindungsfehler (nach 2 s); 400/4xx nie; `refusal` → `unreadable`. Der SDK wiederholt nicht
mehr selbst (`maxRetries: 0`). Log je Fehlschlag: `stopReason`, `outputTokens`, `textLength`, Modell,
Dateigrösse, Status — nie Inhalt (auch nicht die `SyntaxError`-Meldung, V8 zitiert darin den Text).
Wizard-Upload: höchstens 4 Scans gleichzeitig (`mapWithConcurrency`), Dateneingabe-Seite `maxDuration` 300.

**⚠ Offen:** der öffentliche Rechner (`apps/website/app/rechner/page.tsx`) steht weiter auf
`maxDuration` 60 — ein Scan samt Wiederholung kann dort knapp werden. **⚠ `max_tokens` über ~21.333**
verweigert der SDK ohne Streaming (10-Minuten-Regel) — wer höher will, muss auf `.stream()` umstellen.

### Rechnungs-Scan unter der Union-Grenze der API (29.09.2026)

Ursache: die API weist ein `output_config`-Schema mit mehr als 16 Union-Parametern (`type`-Array oder
`anyOf`) mit HTTP 400 ab; das Rechnungs-Schema hatte 18 → jeder Scan `api_error` (Wizard, Rechner,
Chat). Wirkung: 18 → 14 — gestrichen `netzbetreiber`, `billingModelBasis`, `rates.arbeitspreisNetzCtPerKwh`,
`billingPeriodAssumed` als schlichtes `boolean`. `parseInvoiceExtraction` ist unverändert und liest
gespeicherte Extraktionen weiter vollständig. `countUnionParameters` (`shared/src/json-schema-unions.ts`)
pinnt alle neun Schemas auf ≤ 16 (`json-schema-unions.test.ts`, Tarifblatt in `tariff-sheet-scan.test.ts`).

**⚠ Wer ein Scan-Schema um ein nullbares Feld erweitert, prüft die Zählung** — ein Stub der Messages-API
validiert das Schema nicht. Stand: Rechnung 14, Tarifblatt 13, Bericht 8, Batterie-Suche 7,
PV-Planung 7, Datenblatt 6, Batterie-Text 5, PV-Text 3, Upload-Klassifikation 0.
**billingModel (29.09.2026):** `annual_max` auf einer Rechnung ≤ 62 Tage wird `monthly_max_sum` (ausser `billingModelBasis: 'stated'`), ebenso im Merge bei abweichenden `billedKw` — `billingModelBasis`/`billedKwLines` sind dafür zurück im Schema, ohne Union (weiter 14).
**minBillableKw (29.09.2026):** nur bei ausdrücklichem Mindest-Wortlaut; liegt eine abgerechnete kW darunter, wird der Wert verworfen — je Rechnung und im Merge (`minBillableKwContradicted`).
**minBillableKw fehlt (30.09.2026):** mit Leistungsmessung und kW-Abrechnung rechnet `mapDraftToTariffParams` mit 0 statt abzubrechen (`draftMinBillableKwDefaults`, `shared`); der Report weist das in „Tarifkomponenten“ als Annahme aus (`report_input_meta.minBillableKwAssumed`). Ein vorhandener Wert bleibt.
**Leistungspreis (29.09.2026):** bei genau einer Leistungszeile rechnet der Parser tagesanteilig (Nettobetrag ÷ kW ÷ Tage × 365; 365/366 Tage = Betrag ÷ kW) statt des Modellwerts (`billedKwLines[].netAmountEur`, Zahl ohne Union); im Merge gilt ≤ 1 % Abweichung als Rundung (Mittelwert).
**meteringVariant (29.09.2026):** eine abgerechnete kW > 0 macht die Rechnung `mit_leistungsmessung` (ausser `unterbrechbar`); im Merge schlägt eine Rechnung mit kW ein `ohne_leistungsmessung` der übrigen — ohne kW-Beleg bleibt ein Widerspruch ein Konflikt.
**netzbetreiber (30.09.2026):** zurück im Scan-Schema als schlichtes Pflicht-Enum `INVOICE_SCAN_OPERATORS` + „unbekannt“ (keine Union, Zähler bleibt 14); der Parser liest „unbekannt“ als null, im Merge also nie ein Konfliktpartner. Gemeint ist der Verteilnetzbetreiber, nicht der Lieferant.
**Erneutes Lesen (30.09.2026):** der Upload ersetzt Felder mit `_provenance[feld].origin: 'invoice'` durch den Merge über alle gelesenen Rechnungen und entfernt, wozu keine mehr etwas sagt; Handeingaben und widersprüchliche Felder bleiben, Altwerte ohne Vermerk gelten vor `INVOICE_ORIGIN_LEGACY_BEFORE` als übernommen, wenn schon Rechnungen am Zählpunkt lagen (`apps/web/lib/admin/invoice-draft-fields.ts`).

### Parser: Netz-NÖ-Export als erste Anbieter-Vorgabe (18.12.2026)

`netz_noe` (`engine/src/parser/adapters.ts`) greift bei genau einer Spalte „Messzeitpunkt" und einer „Verbrauch (kWh)":
Zeitstempel = Intervall-ENDE (neues optionales `AdapterHints.timestampMarks`), Einheit kWh, übrige Spalten ignoriert; bei einer
Einspeisespalte greift sie nicht (generische Erkennung). „Messzeitpunkt" allein bleibt Intervallbeginn. **kvarh-Regel (alle
Formate):** Spalten mit kvarh/kvar/varh/var oder „Blind" im Kopf sind nie Wert-Spalten (`isReactiveHeader`, `detect.ts`).
**Herbststunde:** nur mit `interval_end` aus einer Vorgabe trennt `createRepeatedHourResolver` die doppelten Stempel nach
Dateireihenfolge (erst Sommer-, dann Winterzeit), alle 8 Werte bleiben; sonst wird weiter dedupliziert und interpoliert.
**⚠** Beide Leser (`parse.ts`, `metadata.ts`) müssen eine neue Vorgabe gleich anwenden. Fixture: `netzNoeLastgangCsv` (`shared/fixtures`).

### Parser: Einheit aus der Spalte „Einheit" (29.09.2026)

Ursache (Müldür, Wiener-Netze-Export): die Einheit steht je Zeile in einer eigenen Spalte „Einheit", nicht
im Kopf der Wert-Spalte → `unit: 'unknown'` → `needs_mapping` → „Zählpunkt rechnen" bricht mit
`load_profile_needs_mapping` ab (die Lastgang-Station fragt nie nach der Einheit). Wirkung:
`detectUnitFromUnitColumn` (`engine/src/parser/detect.ts`) läuft NUR, wenn der Kopf nichts hergibt: genau
eine Spalte „Einheit"/„Unit", alle belegten Nicht-Platzhalter-Zellen einheitlich „kwh" oder „kw" — sonst
bleibt es bei `unknown` und der Rückfrage. Die synthetische Wiener-Netze-Datei liegt seither in
`shared/fixtures` (`wienerNetzeLastgangCsv`), damit Engine- und Wizard-Pfad-Test dieselbe nutzen.

### Parser: Platzhalter „-" in Wert-Zellen zählt als leer (29.09.2026)

Ursache (Müldür, Wiener-Netze-Export, 35.135 Zeilen): die ersten 20.068 Wert-Zellen tragen „-"; die
Wert-Spalten-Erkennung zählte sie als nicht-numerisch → beide Stichproben < 0,6 → `no_value_column`.
Wirkung: `isPlaceholderCell` (`engine/src/parser/detect.ts`, getrimmt exakt „-", „–", „—") wird in
`numericFraction` wie eine leere Zelle übersprungen; beim Einlesen war das schon so (`parseNumber` → NaN,
gezählt als „ohne Messwert"). Schwelle, Stichproben und Kopf-/Rückfall-Logik unverändert.

**⚠ Vor und nach jeder Parser-Änderung:** `scripts/parser-regression-real-files.ts` (nur lokal,
service_role, Ausgabe nur unter /tmp) liest jede tabellarische Datei aus `project-documents` und schreibt
je Dokument-ID eine Signatur; Vorher/Nachher per `diff`. Der Vorher-Lauf gehört vor die Änderung (oder
aus einem Worktree auf `origin/main`).

### Lastgang-Upload direkt zu Storage — Vercels 4,5-MB-Grenze (29.09.2026)

Ursache (Müldür, Wiener-Netze-Jahresexport 5,28 MB): Vercel begrenzt den Rumpf jeder Function-Anfrage hart auf
4,5 MB (413 `FUNCTION_PAYLOAD_TOO_LARGE`, vor der Function, daher ohne Runtime-Log); `bodySizeLimit`/
`middlewareClientMaxBodySize` wirken dort nicht. Wirkung: der Lastgang geht per signierter Upload-URL vom
Browser direkt in `project-documents`; die zwei Actions (`requestLoadProfileUploadAction`,
`completeLoadProfileUploadAction`) tragen nur JSON. Wiederverwendbar: `lib/project-documents/direct-upload.ts`
(Server) + `direct-upload-client.ts` (Browser, ohne Supabase-Client).

**⚠ Beim nächsten Umbau mitzudenken: (a)** Den Pfad bildet immer der Server aus Projekt + Kennung; ein
bereits eingetragenes Dokument wird beim Abschluss weder gelesen noch entfernt. **(b)** Die signierte URL gilt
2 Stunden (Supabase-Vorgabe, nicht einstellbar), ist pfadgebunden und einmalig. **(c) Noch offen — schicken
die Datei weiter als FormData und enden live bei 4,5 MB:** `uploadMeteringPointInvoicesAction` (Rechnung),
`uploadMeteringPointPvProfileAction` + `scanPvDesignAction` (PV), `scanBatterySpecAction` (Batterie),
`uploadProjectDocumentAction` (`lib/project-documents/actions.ts`), `createAnalysisAction` (`analyses-actions.ts`).

### EAG-Förderbeitrag Leistung in der Spitzenkappungs-Ersparnis (29.09.2026)

Ursache (erster Kunde mit Leistungspreis, Müldür): die Kappung kreditierte nur Leistungspreis × Gebrauchsabgabe,
nicht den EAG-Förderbeitrag Leistung am selben `billedKw` (Wiener Netze NE 7 mit Leistungsmessung 2026: 5,619 €/kW·a).
Wirkung: `BatterySavings.eagDemandSavingPerYear` (alt − neu über `eagDemandChargePerYear`, ohne Gebrauchsabgabe,
0 bei Blockern und bei `undefined`), enthalten in `totalSavingPerYear` und damit in ROI/Reihung. `ENGINE_VERSION` 1.7.1-mvp;
Golden-Fälle unverändert (Leistungspreis 0 → Blocker bzw. EAG-Einheit `eur_per_year`).

**Seit 30.09.2026:** `BatteryResultEntry.eagDemandSavingPerYear` (optional, nur ≠ 0 gesetzt; `ENGINE_VERSION` 1.7.2-mvp,
Bündel-Fassung 16); Weg 5 im PDF zeigt Leistungspreis + Gebrauchsabgabe + EAG mit Aufschlüsselung (`peakShavingSavingOf`).
**⚠ Offen:** CSV und Bildschirm-Report weisen den EAG-Anteil nicht getrennt aus; `annualScenario.ways.peakShavingSavingEur`
(Kapitel ausgeblendet) trägt weiter nur den Leistungspreis.
**Fenster über zwei Jahressätze (18.12.2026):** bisher entfiel der Beitrag still aus Ist-Kosten und Ersparnis; jetzt gilt der nach
Kalendertagen gewichtete Satz (`eagDemandRateOf`, `engine/src/tariff/eag-demand-charge.ts`), ein einzelner Satz geht unverändert durch.
Gewichtet wurde GENAU DANN, wenn `assumptions.eagDemandRateParts` gesetzt ist (Report: Hinweis in „Bekannte Einschränkungen").
Tage ohne belegten Satz zählen nicht mit. `ENGINE_VERSION` 1.9.9-mvp, kein Bündel-Sprung.

### Förderung „€ pro kWh" je Gerät mit Programmdeckeln (27.09.2026)

Tarif-Station, dritter Förder-Modus neben % und Fixbetrag: 1–3 Programmzeilen (Bezeichnung, €/kWh, max. kWh,
max. %), flach im Entwurf (`subsidyProgram{1–3}…` + `subsidyProgramsPriceBasis`, Satz netto). Die Engine rechnet
je Gerät auf der NUTZBAREN Kapazität (`roi.ts`), die Reihung folgt der Nettoinvestition je Gerät. Contract:
`perBattery[].subsidyProgramAmounts`, `assumptions.subsidyPrograms`. Fachliche Tiefe: `Pflichtenheft_Kalkulator_MVP.md`
§3.9 (Revision Förderung pro kWh). Bündel-Fassung 15, `ENGINE_VERSION` 1.7.0-mvp.

**⚠ Beim nächsten Umbau mitzudenken: (a)** Angezeigte Investition, Förderung und Nettoinvestition kommen aus EINER
Funktion, `displayedInvestmentOf` (`apps/website/lib/report-copy.ts`): ganze Euro, Netto als Differenz der
angezeigten Zahlen. Wer eine dieser Zahlen neu zeigt, nimmt sie — `formatEur(entry.netInvestment)` rundet für sich
und bricht die Summe. Der Snapshot-Test prüft die Arithmetik jedes Förderblocks im PDF-Text. **(b)** Die Modi
schliessen einander aus, auch im Bildschirm-Report: ein Prozent-/Fixbetrag aus Panel oder Report-Anfrage ersetzt
die Programme (`assumptions-panel.tsx`, `report.tsx`). **(c)** Entwurfswerte sind Skalare (`DraftValue`) — deshalb
flache Schlüssel statt eines Arrays.

### Steuerwirkung als getrennter Nach-Steuer-Richtwert (27.09.2026)

Tarif-Station (nur Gewerbe): Investitionsfreibetrag %, Steuersatz %, Abschreibungsdauer 1–30 Jahre, Entwurfsschlüssel
wie `FinancialParams`. Gerechnet nur bei Steuersatz UND (IFB oder AfA); die Steuerwirkung wird NIE von der Investition
abgezogen — `perBattery[].taxEffect` + `assumptions.tax`, Basis ist die Investition nach Förderung. Fachliche Tiefe:
`Pflichtenheft_Kalkulator_MVP.md` §3.9 (Revision Steuerwirkung). Bündel-Fassung 14, `ENGINE_VERSION` 1.6.0-mvp.

**⚠ Beim nächsten Umbau mitzudenken: (a)** Den Privatpfad sperrt `readDraftFinancialParams(draft, category)` —
`run-from-draft.ts` braucht dafür `options.category` (Aufrufer `report-render-actions.ts`); ohne Kategorie werden
Steuerwerte NICHT gelesen. **(b)** Der öffentliche Rechner rechnet mit derselben Semantik: dort gesetzte Steuerwerte
senken Amortisation und Nettoinvestition nicht mehr. **(c)** Eine neunte Spalte „Amortisation nach Steuern" passt nicht
in die Gerätetabelle (gemessen am PDF) — die Werte stehen im Kapiteltext (`withTaxNote`, `comparison.ts`). **(d)** Die
Report-Snapshots laufen seit diesem PR in CI (`report-snapshots`-Job); der Worker muss zwischen langen Render-Strecken
die Event-Loop freigeben, sonst endet vitest mit `Timeout calling "onTaskUpdate"` (Exit 1 trotz grüner Vergleiche).

### Betrachtungshorizont und Förderung in der Tarif-Station (27.09.2026)

Wizard-Tarif-Station, Abschnitt „Annahmen für die Wirtschaftlichkeit": Horizont (1–30 Jahre, leer = 10) und
Förderung (% der Investition ODER Fixbetrag, leer = keine). Entwurfsschlüssel `horizonYears`/`subsidyPercent`/
`fixedSubsidyEur` (+ `fixedSubsidyPriceBasis`, netto gespeichert) in `packages/shared/src/metering-point-draft.ts`,
gelesen in `run-from-draft.ts`. Engine: Förderung auf die Investition begrenzt, `netInvestment` nie < 0. Fachliche
Tiefe: `Pflichtenheft_Kalkulator_MVP.md` §3.9 (Revision 27.09.2026).

**⚠ Beim nächsten Umbau mitzudenken: (a)** „Förderung eingetragen" heisst im Report `subsidyAmount > 0`
(`hasEnteredSubsidy`, `apps/website/lib/report-copy.ts`) — dieselbe Bedingung für Empfehlungs-, Wege-, Geräte-,
Annahmen-Kapitel, Zusammenfassung und Bildschirm-Karte. **(b)** Ohne Eintrag ist der Report bitgleich; geprüft
wird das mit den **Report-Snapshots** (`pnpm --filter website report:snapshots`, `apps/website/test/report-snapshots/`,
seit 27.09.2026 eigener Pflicht-Job `report-snapshots` in CI, installiert poppler): PDF-Text und Bildschirm-Markup der Referenzfälle Privat (Golden-Eingaben
Urbanz) und Gewerbe (anonymisiertes STCE, Eingaben dort eingefroren) plus zwei Förder-Varianten; seit 01.10.2026 dazu
`gewerbe-leistungspreis-teiljahr-wien` (anonymisierte Render-Anfrage: NE 7 mit Leistungsmessung, `monthly_max_sum`,
Teiljahr, Rechnungszeiträume, Kappung, keine PV — nur PDF-Text, eingefrorenes Ergebnis, prüft also nicht die Engine), seit
01.10.2026 dazu die Variante `gewerbe-leistungspreis-teiljahr-jahr-wien` mit Jahres-Hochrechnung. Nach jeder
Report-Änderung laufen lassen; neu schreiben nur bei gewollter Änderung. **(c)** ~~Steuerfelder (IFB, Steuersatz,
AfA) fehlen im Wizard bewusst — eigener Folge-PR.~~ Gebaut, s. Abschnitt darüber.

### Installationspauschale je Gerät — K4 (26.09.2026)

Alle 149 Katalog-Geräte tragen einen Installations-Baustein (Heim nach Kategorie, Gewerbe nach nutzbarer
Kapazität < 150 / ≤ 400 / > 400 kWh); ohne bepreiste Installation keine Freigabe (Trigger + Wrapper,
Migration `20260926120000_installation_component_required.sql`). Die Pauschale geht als
`BatteryCandidate.installationCost` in `totalInvestment`. Fachliche Tiefe: `Pflichtenheft_Kalkulator_MVP.md` §3.9 (Revision K4).

**⚠ Beim nächsten Umbau mitzudenken: (a)** Die Migration ordnet nach Bezeichnung zu („Heim", „Gewerbe 110",
„Gewerbe 190–260", „Gewerbe 500") — die Bausteine gibt es nur in der Cloud; auf einer frischen DB
unterbleibt die Zuordnung. **(b)** `AnalysisResult.installationCoverage` ist nur bei GEMISCHTEN Kandidaten
gesetzt (Golden-Kataloge tragen keine Pauschale → Feld fehlt, Golden unverändert). **(c)** Die
Nebenablage `installationCostNet` des Loaders ist entfallen; der Preisstand der Pauschale steht in
`BatteryCatalogMeta.installationPriceAsOf`.

**Spotpreise mit angebrochenen Randstunden (26.09.2026):** beide Leser (`apps/web/lib/admin/analysis-tariff-inputs.ts`, `apps/website/lib/tariff-data/spot-prices.ts`) holen jede Stunde mit `ts_end > Beginn` und `ts_start < Ende`, und `findMissingRanges` zählt nur überschneidende Einträge — vorher fehlte bei Lastgang-Beginn :15 die erste Stunde, und der Vergleich wurde verweigert.

### Report an die vorausschauende Rechnung angeglichen — §3.7-Revision PR 3 (25.09.2026)

Nur Report, Bildschirm, CSV; Engine und Golden-Fälle unverändert. Fachliche Tiefe: `Pflichtenheft_Kalkulator_MVP.md` §3.7 (Revision PR 3).

**Nachtrag 26.09.2026 (STCE-Report, nur PDF):** Gerätehinweise als Warnkasten (`ReportStatement.notice`), Streudiagramm mit Raute „Bestes Gerät" (`ComparisonChartPlan.highlight`), bei „Derzeit nicht" der Grund-Satz nur bei kein Leistungspreis + `hasPv === false` + voll bepreist (`noPayoffReasonOf`) und im Vorschlag ein Verweis statt des Speicher-Punkts mit Beträgen.
**Nachtrag 2 (26.09.2026):** Vorschlag und Gerätekapitel entscheiden über EINE Bedingung, `catalogVerdictIsNo` (`comparison.ts`) — #386 hatte den unbekannten Liefertarif ausgenommen, dort stand weiter die Kaufaussage.
**Nachtrag 3 (27.09.2026):** Auch der Zusammenfassungs-Fliesstext bei unbekanntem Tarif hängt an `catalogVerdictIsNo` — bei „Derzeit nicht“ ein Verweis aufs Gerätekapitel statt der Kaufaussage.

**⚠ Beim nächsten Umbau mitzudenken: (a)** Der „Wert der Ladesteuerung" hat EINE Quelle,
`loadControlValueOf` (`apps/website/lib/report-copy.ts`): Weg 3 − Weg 4 über die gemessenen Tage, bei
`annualizationFactor > 1` zusätzlich `energySavingPerYear` als gekennzeichneter Jahreswert. Wer ihn
anderswo zeigt, nimmt diese Funktion. **(b)** Der Fahrplan-Vorbehalt kommt aus `dispatchMethodText`
(Methodik PDF + Druck + Ersparnis-Aufschlüsselung); die Rückblick-Obergrenze als Zahl steht nur im
Methodik-Kapitel (`withUpperBound`). **(c)** „auf ein Jahr hochgerechnet" hängt an `isAnnualized`/
`perYearText` — eine neue Jahres-Ersparniszahl im Report bekommt sie von Anfang an. **(d)** Die
Engine-Warnungen (`entry.warnings`) sprechen noch von „Eigenverbrauch/Lastverschiebung" als
Verwendungszweck — Engine-Text, in PR 3 bewusst nicht angefasst.

### Ein vorausschauender Fahrplan — §3.7-Revision PR 2 (25.09.2026)

`simulateBattery` plant die Tages-Rangfolge mit der Vorabend-Prognose (`engine/src/simulation/planning.ts`,
einmal je Lauf in `computeAnalysis` gebildet und an Katalog, Bestand und Zusatzszenarien gereicht);
ausgeführt wird auf dem echten Lastgang. `spotWithBatteryEur` IST damit Weg 4;
`spotWithPredictiveControlEur`/`computePredictiveControlValue` sind entfallen, die Rückblick-Obergrenze
für das gezeigte Gerät steht in `spotWithBatteryHindsightEur`. Bündel-Fassung 13, `ENGINE_VERSION`
1.5.0-mvp. Fachliche Tiefe: `Pflichtenheft_Kalkulator_MVP.md` §3.7 (Revision PR 2).

**⚠ Beim nächsten Umbau mitzudenken: (a)** `controlVariant: 'predictive'` hängt jetzt an der
Obergrenze (`spotWithBatteryHindsightEur != null`), nicht mehr an einer eigenen Reihe — sie ist genau
dann gesetzt, wenn die Reihe vorausschauend geplant ist. **(b)** Wer `simulateBattery` ohne
`planning` aufruft, bekommt die Prognose je Aufruf neu gebildet — korrekt, aber teuer; Schleifen
über Geräte reichen sie herein. **(c) ~~Der Leistungspreis-Anteil ist NICHT mehr reiner Rückblick~~ —
behoben in PR 2a (25.09.2026, `ENGINE_VERSION` 1.5.1-mvp):** `chargeCeilingKwh` deckelt die Ladung in
Schritt 5(a) nur noch ÜBER der Spitzen-Reserve (`max(floorNext, …)` in `dispatch.ts`). Bäckerei-Golden:
30 von 31 Geräten halten jede Kappschwelle, `newBilledKw` = Summe der Kappschwellen. **⚠ Offen:** die
Sungrow ST510 bricht 84-mal auch OHNE Tagesplanung — ihre Reserve ist am 1.1. höher als der Start-SoC
und an der Kapazität geklemmt, die Kapp-Suche ist dort optimistischer als die Reserve (eigener Befund). **(d)** ~~Report-Texte und die
Darstellung der Obergrenze sind PR 3.~~ Gebaut in PR 3 (Abschnitt darüber).

### Energie-Ersparnis als volle Kostendifferenz der Reihen — §3.7-Revision (25.09.2026)

`computeBatterySavings` bewertet nicht mehr Einzel-kWh in zwei Töpfen, sondern rechnet
`energyCostEur(roher Netzbezug) − energyCostEur(gridAfterKw)` (`engine/src/simulation/energy-cost.ts`,
dieselbe Funktion wie der Monatsvergleich). Contract: `energySavingPerYear`/`…OverCoveredPeriod`/
`energySavingBasis` statt `selfConsumption…`/`loadShift…`; `total = leistungspreis + energy` exakt.
Bündel-Fassung 12, `ENGINE_VERSION` 1.4.0-mvp. Fachliche Tiefe: `Pflichtenheft_Kalkulator_MVP.md` §3.7.

**⚠ Beim nächsten Umbau mitzudenken: (a)** der Energie-Anteil kann NEGATIV sein (Ladeverluste der
Kapp-Ladungen, keine Untergrenze) — ein Kapp-Gerät verliert dadurch bis ~1.000 €/Jahr gegenüber der
alten Zahl. **(b)** Ohne rechenbare Preisdaten ist er nur mit Arbeitspreis/Nachttarif bewertet
(`energySavingBasis: 'energy_price_only'`); der Report weist das seit PR 3 aus. **(c)** Der
Fahrplan ist seit PR 2 vorausschauend (Abschnitt darüber). **(d)** ~~Report-Texte
(„Wert der Ladesteuerung unter aWATTar" zeigt jetzt den Energie-Anteil, doppelt zur Weg-4-Differenz)
sind bewusst erst PR 3.~~ Gebaut in PR 3.

### Eigener Tarif unbekannt — benannter Zustand statt Required-Abbruch (25.09.2026)

`TariffParams.supplierTariff: 'known' | 'unknown'` (fehlt = `'known'`); fachliche Tiefe:
`Pflichtenheft_Kalkulator_MVP.md` §3.1a. Im Wizard entsteht `'unknown'` nur aus „Ohne Rechnung
fortfahren" (`invoiceSkipped: true`) — **der echte Steinhauser-Entwurf trägt `invoiceSkipped: false`
und rechnet erst nach diesem Klick.** Golden `engine/test/golden/gewerbe-tarif-unbekannt/` (zwei
Varianten, mit/ohne Vergleichstarif).

**⚠ Beim nächsten Umbau mitzudenken: (a)** `TariffParams` ist ein TS-Union — wer den Arbeitspreis
liest, verzweigt an `supplierTariff`; `KnownSupplierTariffParams` für Wege, die nur den bekannten Fall
kennen. `tariffParamsSchema` ist ein `ZodEffects` mit angehängtem `.shape`. **(b)**
`monthlyComparison.currentTariffEur` und `TariffWayCosts.currentTariffEur` sind nullable; die
Bezugsgrösse liefert `savingsBaselineOf` und steht bewusst NICHT als Feld in `tariffWayCosts` (die
Ausgabe ist im Privat-Golden serialisiert). **(c)** Verweigerungen laufen als `AnalysisRefusedError`
(Engine) → `MeteringPointAnalysisError` mit gleichem `reason`; der Jahreslauf fängt sie und lässt
sein Kapitel entfallen. **(d)** `billingModel: null` wird über `effectiveBillingModel` aufgelöst —
nie direkt als Index in Label-Tabellen. **(e)** Seit 25.09.2026 bildet die Speicherreihe auch ein
Gerät, das sich nicht rechnet (`known` wie `unknown`) — „Reihe vorhanden" heisst NICHT mehr
„Gerät wirtschaftlich"; Weg 4 trägt dafür Investition und Urteil (`controlledDeviceOf`, `ways.ts`).

### Abgaben Phase 2a — laufende Abgabenfehler behoben (24.09.2026)

Grundlage: `Abgaben_Bestandsaufnahme_NOE_SBG_2027.md` (Primärquellen). Geändert in
`packages/shared/src/levies.ts` und am Rechenkern: **(1)** Elektrizitätsabgabe 2026 je Kategorie —
0,10 ct `heim`, 0,82 ct `gewerbe` (ElAbgG § 7 Abs. 16); `buildLevySchedule` verlangt dafür
`{ category, postalCode }`. **(2)** Die Wiener Gebrauchsabgabe bemisst sich an Netz **und**
Energie samt Grundgebühren (WGAG Tarif C Post 1 und 1a) — kombinierter Intervallpreis
`(Energie + Netz) × (1 + GA) + Abgaben`. **(3)** 6 % → 7 % am 01.03.2026 viertelstundengenau
(LGBl. 3/2026). **(4)** Die Leistungspreis-Ersparnis trägt die Gebrauchsabgabe
(`usageLevyFactor`); die Ist-Kosten des Leistungspreises bleiben wie auf der Netzrechnung.
**(5)** Die Wiener Abgabe nur bei Wiener PLZ (1010–1239); ohne PLZ angenommen und im PDF-Report
ausgewiesen (`assumptions.levyLocationAssumed`). **(6)** Netz NÖ und Wiener Netze mit NÖ-PLZ:
Gebrauchsabgabe 0, belegt ab 2025.

**⚠ Beim nächsten Umbau mitzudenken: (a)** PLZ kennt der Wizard (`projects.postal_code`), der
öffentliche Rechner nur aus der PV-Planung — fast jeder Wiener-Netze-Lauf dort trägt die Annahme.
**(b)** ~~Ohne Börsenvergleich bleibt die Leistungspreis-Ersparnis ohne Gebrauchsabgabe~~ —
behoben in Phase 2b (24.09.2026): der öffentliche Rechner baut den Abgabenplan immer
(`CalculatorPayload.levies`, reiner Code); der Plan des Tarifvergleichs hat Vorrang. Der Hinweis
„Gebrauchsabgabe Wien angenommen“ steht seither auch am Bildschirm (Kosten-Kachel). **(c)** Salzburg
(ct/kWh je Netzebene) und 2027 sind auf Andreas' Entscheidung vom 24.09.2026 zurückgestellt:
Netzgebiete ausser Wien mit dem ersten Kunden dort, 2027 nach der Veröffentlichung durch E-Control. **(d)** Die Cloud trägt keine Netzentgelt-Zeile für `netz_noe` — der NÖ-Vergleich
scheitert dort weiterhin, jetzt an der Netzentgelt-Seite statt an den Abgaben.

### Netztarif-Zeilen bearbeitbar, mit Änderungsprotokoll (23.09.2026)

`public.update_grid_tariff` (Migration `20260923230000_create_grid_tariff_update_path.sql`) ändert eine
`grid_tariffs`-Zeile samt Zeitfenstern; alt/neu landen mit Grund in `platform.grid_tariff_changes`.
Anders als `create_grid_tariff`/`delete_grid_tariff` (INVOKER, service_role, Prüfung im Anwendungscode)
ist dieser Weg SECURITY DEFINER mit `platform.is_admin()`, nur `authenticated`; die Server Action nutzt
den Sitzungs-Client. **⚠ Beim nächsten Umbau mitzudenken: (a)** die B21-1-Regel „nie in-place
überschreiben" gilt nicht mehr — was sie schützte, tragen die Wertkopie in `platform.analyses` und das
Protokoll (`old_row` = voller Stand samt `rate_windows`). **(b)** Die Kombination ist nicht editierbar;
eine falsch zugeordnete Zeile ist Löschen + Neuanlegen. **(c)** Das Protokoll hat keinen FK auf
`grid_tariffs` (überlebt das Löschen) und `changed_by` ist Text — keine `ON DELETE SET NULL`-Falle.

### Leistungspreis bei `monthly_max_sum`: Jahressatz ÷ 12 je Monat (23.09.2026)

Der Leistungspreis-Satz ist in ALLEN Abrechnungsmodellen ein Jahressatz (€/kW·a). Die Umrechnung
steht an einer Stelle, `packages/shared/src/demand-charge.ts` (`demandChargeKwPerYear`); Ist-Kosten,
Ersparnis und EAG-Grundpreis rechnen darüber, der Report rechnet den Satz darüber zurück
(`billedKwPerYear`, `apps/website/lib/pdf-report/basis.ts`). Befund und Belege:
`Leistungspreis_Einheiten_Bestandsaufnahme.md`.

**⚠ Beim nächsten Umbau mitzudenken: (a)** `billedKw` bleibt bei `monthly_max_sum` die SUMME;
wer `Kosten ÷ billedKw` rechnet, bekommt ein Zwölftel des Satzes. **(b)** Ein Teiljahr wird mit
12/beobachtete Monate hochgerechnet (sonst stünde ein 7-Monats-Betrag in einer `…PerYear`-Grösse
neben hochgerechneten Energie-Töpfen); ohne Mindestleistung sind die Leistungskosten von Summe
und Mittel damit gleich. Der D6-Jahreslauf deckt 12 Monate ab, dort ist der Faktor 1 — keine zweite
Hochrechnung (Test: `packages/engine/src/tariff/demand-charge.test.ts`). **(c) Mindestleistung
beim Summenmodell JE MONAT (23.09.2026):** abgerechnet wird Σ max(Monatsspitze, `minBillableKw`)
(`strategy.ts`). **⚠ Das Mittel-Modell legt den Sockel weiterhin an den MITTELWERT** — liegt die
Mindestleistung zwischen den Monatsspitzen, rechnen die beiden Modelle deshalb verschieden
(gemessen: Spitzen 11 × 20 + 200 kW, Sockel 30 → Summe 530/12 = 44,17 kW·a, Mittel 35 kW·a; Test
in `strategy.test.ts`). Liegt er über oder unter allen Spitzen, sind sie gleich. Ob das
Mittel-Modell ebenfalls je Monat greifen muss, hängt an der Netzbetreiber-Systematik (OP#3).

### Analyse ohne Speicherkandidaten ist ein gültiger Zustand — K3b-2 (23.09.2026)

`AnalysisResult.recommendation` ist **nullable**, daneben steht `noRecommendationReason`
(`'no_candidates'`). `recommendBattery` wirft auf leerem Katalog nicht mehr; Ist-Kosten, Spitzen und
der Tarifvergleich werden unverändert gerechnet. Fachliche Tiefe und die Messwerte:
`apps/web/CLAUDE.md`, Absatz `[GEBAUT: K3b-2 …]`.

**⚠ Was beim nächsten Umbau mitzudenken ist:**

**(a) `recommendation === null` heisst „leerer Katalog", NICHT „es rechnet sich keiner".** Der
zweite Fall ist der ältere: voller Katalog, `perBattery` gefüllt, eine Empfehlung, von der der
Report abrät. Beide Zweige stehen nebeneinander und sind am Contract unterscheidbar
(`perBattery.length`); der zweite ist in K3b-2 **nicht** angefasst worden.

**(b) Der Monatsvergleich kann jetzt ZWEI Reihen haben** (`spotWithBatteryEur` ist optional). Die
Bedingung dafür ist `perBattery.length === 0` und ausdrücklich nicht „kein Dispatch" — ein
Bestandsspeicher trägt die dritte Reihe auch bei leerem Katalog, und „es rechnet sich keiner"
erzeugt weiterhin gar keinen Vergleich. `tariffWayCosts` liefert `controlledEur`/`controlVariant`
gemeinsam als `null`; wer eine der beiden Grössen liest, prüft die andere mit.

**(c) Die Kapitelwahl des Reports hat jetzt `hasDetail`.** „Kostenverlauf und ein Tag im Detail"
war bis hierher das EINZIGE Kapitel ohne Prädikat. Ein künftiges Kapitel bekommt seines von Anfang
an — sonst steht es mit seinen Ersatzsätzen da, und einer davon war hier zugleich grammatisch
kaputt und sachlich falsch.

**(d) Der Speicherkatalog-Abruf hat als EINZIGER eine Frist** (`BATTERY_CATALOG_TIMEOUT_MS`, 3 s,
plus `retry(false)`). Grund: `postgrest-js` wiederholt einen gescheiterten GET dreimal mit 1/2/4 s
Backoff, und ein HÄNGENDER Abruf lief unbegrenzt. **Diese Frist gehört nicht auf `tariff-data/**`**
— dort werden bis zu 35.040 Preiszeilen seitenweise geholt.

### Zwei stille Mängel aus #295 behoben — CI wieder grün (23.09.2026)

Beide standen seit dem 21.09.2026 im roten DB-Gate, beide auch in Produktion gemessen
(Management-API), Korrektur in `20260923190000_fix_grid_tariff_messpreis_check_and_note.sql`:

**(a) `grid_tariffs_messpreis_check` liess einen Betrag OHNE Einheit durch.** Nicht vergessen,
sondern dreiwertige Logik: `messpreis_unit in (…)` ergibt bei `null` NULL statt FALSE, und ein CHECK
gilt als erfüllt, sobald sein Ausdruck NULL ist. Die Gegenrichtung (Einheit ohne Betrag) war nie
betroffen — diese Asymmetrie hat den Mangel unauffällig gemacht. **⚠ Wer künftig einen Paar-CHECK
schreibt, prüft BEIDE Richtungen echt gegen die DB; die Introspektion des Constraint-Texts sieht
richtig aus.** Vorher gegen Produktion gemessen: 9 Zeilen, 0 verletzende.

**(b) `create_grid_tariff` verlor die Notiz am Zeitfenster.** #295 hat die Funktion per DROP+CREATE
neu angelegt und dafür die Fassung aus **B21-2b** als Vorlage genommen — also die vor B21-2d, die
`note` noch nicht kannte. Die Messpreis-Parameter kamen dazu, `note` fiel dabei still heraus; der
INSERT lief weiter, die Notiz landete nur nirgends (in Produktion bestätigt). Der Zwilling
`backfill_grid_tariff` in derselben Migration war korrekt. **⚠ Eine per DROP+CREATE erneuerte
Funktion wird gegen die JÜNGSTE Fassung abgeglichen, nicht gegen die, aus der die Aufgabe stammt.**

Dazu vier Typfehler in Testdateien, die nie getypt wurden, weil der erste Fehler den Lauf abbrach
(`pnpm -r` hält an): `CalculatorPayload` aus `'shared'` statt `'engine'` importiert, fehlendes
`pv: null` im Payload-Fixture, unvollständige `PdfReportInput`/`PvOutageMonth`-Fixturen. Kein
Produktionscode beteiligt.

### Vorausschauende Ladesteuerung — „Zahl 2" gebaut, aber nur intern (21.09.2026)

**⚠ Überholt seit 25.09.2026 (§3.7-Revision PR 2):** die Vorabend-Prognose ist jetzt die Planung JEDES
Fahrplans, `computePredictiveControlValue` ist entfallen. Der Abschnitt bleibt als Messgeschichte stehen.

`packages/engine/src/foresight/` rechnet den **vorausschauenden `controlValueEur`**: denselben
Fahrplan, aber die Tages-Rangfolge (`daily-price-order.ts`) sieht statt des gemessenen Netzbezugs
eine **Leave-one-out-Prognose aus der eigenen Historie des Kunden**. Ausgeführt wird weiterhin auf
dem echten Lastgang — eine Steuerung plant mit ihrer Erwartung und bezahlt die Wirklichkeit. Kein
zweiter Planer, kein zweiter Dispatch-Pfad; **kein Rendering, keine Oberfläche, kein
Analyse-Bündel.** Der Marker `basis: 'foresight_unvalidated'` reist mit der Zahl (Muster
`energyPriceBasis`). Fachliche Tiefe: `Pflichtenheft_Vorausschauende_Ladesteuerung.md`,
Messgrundlage `Vorausschauende_Ladesteuerung_Bestandsaufnahme.md`.

**~~Nur Weg c, nur ohne Leistungspreis~~ — seit 21.09.2026 WEG a, für alle Kunden:** `cap` und
`socFloor` kommen aus einem Rückblick-Lauf desselben Kunden und Zeitraums
(`simulation/peak-constraints.ts`, dieselbe Funktion wie `simulateBattery`); der Blocker
`demand_charge` ist entfallen. Getauscht bleibt allein die Verbrauchserwartung — **der Lauf ist
damit nur zur Hälfte vorausschauend, die Spitzenschutz-Seite ist perfektes Wissen**, und genau das
steht im Modulkopf. Verweigert werden weiterhin `standard_profile` (Muster und Wahrheit wären
dieselbe Formel) und eine fehlende echte Preiskurve; Weg b bleibt offen `[ANDREAS]`.

**⚠ Beim Lesen der Zahl mitzudenken (an einer synthetischen Leistungspreis-Last gemessen):**
`searchCaps` liefert die niedrigste tragbare Schwelle — bindet die daraus folgende Reserve fast die
ganze Batterie (Plateau-Last, `socFloor` max 25,8 von 30 kWh), wird die Zahl gegenüber der Prognose
unempfindlich: `realizationRatio` exakt 1,000, obwohl sich die Preis-Untergrenze in 420 von 480
Intervallen unterscheidet. Bei kurzer Spitze (`socFloor` max 8,0 kWh) schlägt dieselbe Prognose
durch (0,955). **Eine 1,000 ist hier zuerst ein Hinweis auf eine gebundene Batterie, nicht auf eine
perfekte Prognose.**

**⚠ Die Eimer-Einteilung `month` ist `[ANNAHME, vorläufig]` und revisionspflichtig**
(`DEFAULT_CONSUMPTION_PATTERN_SCHEME`); alle drei zulässigen Schemata sind als Parameter rechenbar,
`weekday_month` ist ausgeschlossen. Die Wahl wartet auf einen **gewerblichen** Lastgang `[MARTIN]` —
gemessen ist sie an einem Haushalt, bei dem die Wochentagsachse nichts trägt.

**Am echten Urbanz-Fall gemessen** (Cloud-Entwurf 13,081 ct / 3,50 €/Monat / 4,56 ct, echte
`grid_tariffs`/`spot_prices`, 209 Tage, Bestandsspeicher 19,2 kWh): Zahl 1 **201,99 €**, Zahl 2
(`month`) **200,86 €**, `realizationRatio` **0,994**. **⚠ Das belegt die Prognosegüte NICHT.**
Derselbe Lauf mit dem trivialen Vorhersager ergibt 200,62 €, mit einer Null-Prognose 200,15 € — die
ganze Spanne zwischen vollem Rückblick und gar keiner Prognose ist **1,84 €**. Ohne Tages-Rangfolge
fällt derselbe Posten dagegen auf **77,60 €**. Der Fahrplan hängt hier also fast nur am PREIS; der
Speicher ist gegenüber 20,5 kWh Tagesmittel (Sommer 2–7 kWh) so gross, dass die beiden Schranken
selten binden. **Eine aussagekräftige Zahl braucht einen Kunden mit knappem Speicher.**

### B24 Teil 1 — Dateneingabe-Wizard (aktueller Stand, 15.09.2026, Live-geprüft)

Admin-geführter Wizard unter `/admin/kalkulator-projekte/[id]/dateneingabe`: Segment (Privat/Betrieb) → Anzahl Zählpunkte → je Zählpunkt fünf Stationen. Alle fünf vollständig, in allen Wegen:

- **Lastgang**: Datei hochladen ODER Standardprofil aus Jahresverbrauch; entfernen/neu hochladen.
- **Rechnung**: mehrere Rechnungen lesen/zusammenführen (Widerspruch bleibt leer, wird benannt)/einzeln zurücknehmen, manuelle Eingabe mit Netzbetreiber-Preisblatt-Vorschlag, oder ausdrücklich ohne Rechnungsdaten fortfahren (`invoiceSkipped`). **⚠ Die Handeingabe hat bis zum 22.09.2026 nur GESCHRIEBEN, nie zurückgelesen** — wer Werte eintrug und die Station verliess, stand bei der Rückkehr vor einem leeren Formular, obwohl der Entwurf alles trug (die Zusammenfassung darüber hängt an den gelesenen RECHNUNGEN, nicht am Entwurf, und zeigte es deshalb auch nicht). Gegenrichtung ist jetzt `readManualTariffDraft`; der Block klappt bei erfasstem Stand offen auf.
  - **Netzanschluss als eigener Block (25.09.2026):** Netzbetreiber/Netzebene/Messvariante (`data-entry-grid-connection.tsx`) stehen in der Handeingabe als erster, allein speicherbarer Teil (`saveMeteringPointGridConnectionAction`, schreibt bewusst KEIN Abrechnungsmodell), danach Wahl „Tarifwerte eintragen“ oder „Weiter“; „Ohne Rechnung fortfahren“ öffnet denselben Block inline statt `window.confirm`, die Skip-Action nimmt den Anschluss optional mit.
  - **Abrechnungsmodell nur mit Leistungsmessung (25.09.2026):** Auf NE 7 ohne Leistungsmessung entfällt das Select (Wizard-Handeingabe UND öffentlicher Rechner), und `dropInapplicableBillingModel` (`lib/project-chat/draft.ts`) entfernt ein Modell vor jedem Schreiben des Entwurfs (Rechnung-Station + Chat); der öffentliche Rechner sendet mangels Contract-Feld weiter den Vorgabewert, kostenneutral bei Leistungspreis 0.
- **Batterie**: Freitext, Datenblatt-Scan, Marke/Typ-Websuche mit Quellenbeleg-Pflicht; löschbar, Frage erscheint danach neu. **⚠ „Ja" OHNE Kenndaten ist ein gewollter Zustand** (`{hasBattery: true}` allein) — bis zum 22.09.2026 blendete die Sichtbarkeitsbedingung dabei aber die vier Kenndatenfelder aus, weil `batteryDraftIsEmpty` schon durch `hasBattery` falsch wird; das von der Station selbst gegebene Versprechen „lassen sich hier jederzeit nachtragen" war nur über den Umweg „Batterie-Angaben löschen" einlösbar. Das Formular folgt jetzt `showValueForm` statt der Ja/Nein-Weiche.
- **PV**: Erzeugungsprofil hochladen, Anlagendaten (Freitext/Datenblatt, mehrflächig) oder PVGIS-Generator aus Standort+Anlagendaten; einzelne Modulfläche UND die ganze PV-Angabe löschbar.
- **Tarif**: kein "Tarif behalten" mehr — der Vergleich mit aWATTar läuft immer automatisch; optional ein selbst gefundener zweiter Vergleichstarif, löschbar.

Nach der Tarif-Station des letzten Zählpunkts: ein "Fertig"-Abschluss mit Hinweis auf die KI-Energieprüfung + Link zurück zur Projektseite — die früheren Platzhalter "KI-Check"/"Abbruchprüfung" sind vollständig entfernt.

`retail_tariffs` (Lieferanten-Tarifkatalog, Betrieb+Privat, Admin-Pflege unter `/admin/lieferanten-tarife`) existiert als Schema+UI, wird von der Tarif-Station aber NICHT gelesen — bewusste Entscheidung gegen einen Katalog-Vergleich, nur der eine selbst gefundene Tarif zählt.

**Der Energieberater** (Kachel "KI-Prüfung" auf der Projekt-Übersichtsseite, Popup): eigenständiges Gespräch (`kind: 'ki_check'`, getrennt vom Kunden-Chat, eigener System-Prompt über `/admin/ki-prompts` admin-pflegbar). Startet automatisch beim ersten Öffnen. Prüft `check_data_consistency` (Zeitraum-Abgleich, interne Lücken) plus eigene fachliche Einschätzung der Plausibilität (Batterie-/PV-Grösse, Tarifwerte, Auffälligkeiten). Spricht in Sie-Form, nennt keine internen Bezeichner und keine Personennamen. Bestätigungen ohne Datenänderung werden genauso festgehalten wie Annahmen (über `flag_open_question`) — ein späterer Lauf fragt nicht erneut nach bereits geklärten Punkten.

**Projekte sind vom Admin löschbar** (Papierkorb auf der Projektkarte, `admin_delete_project` — kaskadiert auf Nachrichten/Dokumente/Rückfragen/Zählpunkte, Storage-Bytes werden vorher einzeln entfernt).

⚠ **Ein loser Faden:** die Migration zu `admin_delete_project` wurde mangels funktionierendem CLI-Zugang direkt über den Supabase-SQL-Editor in der Cloud angelegt, NICHT über `supabase db push`. Sie fehlt deshalb in Supabase's eigener Migrations-Historie. Der nächste `supabase db push` könnte auf dieser einen Datei mit "existiert bereits" scheitern — dann die Datei einmalig überspringen oder die Historie von Hand nachtragen, nicht neu anlegen.

### Jahres-Hochrechnung als eigenes Kapitel — geschätzt ist der LASTGANG (22.09.2026)

**⚠ VORLÄUFIG AUSGEBLENDET (24.09.2026, `SHOW_ANNUAL_SCENARIO_CHAPTER` in `apps/website/lib/pdf-report/report-flags.ts`):** die Hochrechnung überhöht das Ergebnis, weil sie jeden fehlenden Tag mit der stärksten Woche füllt — Kapitel bleibt vollständig gebaut, nur die Anzeige ist aus, bis die Engine das behebt.

Neues, bedingtes Report-Kapitel **„Was wäre, wenn wir ein ganzes Jahr hätten?"** direkt hinter den
fünf Wegen, bei `coveredDays < 365` für jeden Kunden. Der Weg dorthin ist bewusst nicht die
naheliegende Streckung der Ersparnis-Zahlen: aus der **verbrauchsstärksten zusammenhängenden Woche**
des echten Lastgangs (`findReferenceWeek`) wird ein vollständiger 365-Tage-Lastgang gefüllt
(`buildSyntheticYearProfile`, jeder fehlende Tag bekommt den ECHTEN Viertelstundenverlauf desselben
WOCHENTAGS), und darauf läuft ein **zweiter, unveränderter `computeAnalysis`-Lauf** — Dispatch,
Ladesteuerung und Spitzenkappung eingeschlossen. Fachliche Tiefe:
`Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „D6 Teil 3 umgesetzt".

**⚠ Was beim nächsten Umbau mitzudenken ist:**

**(a) Die Referenzwoche ist NICHT die kälteste, sondern die stärkste** — und das ist eine bewusste
Abweichung von der ursprünglichen D6-Fassung: eine Auswahl nach Kalendermonat unterstellt einen
heizlastgetriebenen Kunden und wählte für einen Kühlhaus-Betrieb die schwächste Zeit. Keine
Wetterannahme, keine Verbrauchertyp-Kategorie.

**(b) Die gefüllten Tage tragen ECHTE Messwerte, nicht skalierte.** Daraus folgt, dass die PV-Wirkung
mitreist (bei bestehender Anlage steckt sie im Netzbezug) — es braucht **keine** zweite
PVGIS-Schätzung, und es darf auch keine geben. Eine mitgelieferte Brutto-PV-Reihe wird nach
DEMSELBEN Plan verlängert; getrennte Zuordnungen brächten Netzbezug und Erzeugung aus verschiedenen
Tagen zusammen.

**(c) Das Fenster hängt an Grenzen, die die ENGINE nicht kennen darf.** 365 Tage innerhalb
`[Preisanker 01.01.2025, gestern]`, gewählt wird das spätestmögliche. Die Grenzen kommen als
`SyntheticYearBounds` herein; die Uhr liest `run-from-draft.ts`, nicht der Rechenkern. Passt kein
Fenster, kommt `no_window` zurück — es wird **nichts zurechtgeschnitten**.
**Seit 01.10.2026 endet das Fenster am LETZTEN MESSTAG statt gestern** (obere Grenze in
`extractors/src/analysis/annual-scenario.ts`, keine Uhr mehr): gefüllt wird nur davor.
**Seit 01.10.2026 (PR 2) rechnet der Jahreslauf mit dem Satzstand am letzten Messtag** (`pinRatesToDate`,
`shared/src/rates-as-of.ts`): Netzentgelt-Zeile und Abgaben dieses Tages über das ganze Fenster, Spotpreise zum
echten Datum; ohne Zeile am Stichtag `not_computable`. Contract: `AnnualScenario.ratesAsOf`.
**Seit 01.10.2026 (PR 3) füllt der Jahreslauf aus dem gemessenen Wochenblock statt aus der stärksten Woche**
(`synthetic-year.ts`): Block = längste lückenlose Folge voller Mo–So-Wochen (Gleichstand: jüngste), fehlender
Tag d ← d + 7·W·k im Block, nach lokaler Uhrzeit; unter 4 Wochen `insufficient_data`. Contract: `AnnualScenario.fill`
statt `reference`; `reference-week.ts` ist gelöscht. Die Punkte (a) und (f) oben beschreiben die alte Regel.
**Seit 01.10.2026 (PR 4) rechnet der Jahreslauf nur das Gerät des Hauptreports** (`primaryBatteryEntry` des gemessenen
Ergebnisses, Bestandsspeicher über den Payload) und Weg 5 inkl. EAG-Förderbeitrag Leistung über `peakShavingSavingPerYearOf`
(`shared/battery-entry.ts`, dieselbe Funktion wie der Hauptreport). Ohne Gerät kein Jahreslauf (`no_device`). Contract:
`AnnualScenario.device`, `ways.peakShavingEagEur`.
**Seit 01.10.2026 (PR 5) ist das Kapitel wieder an** („Hochrechnung auf ein ganzes Jahr", `SHOW_ANNUAL_SCENARIO_CHAPTER = true`):
Übersicht Tarifwechsel / Ladesteuerung / Spitzenkappung (Obergrenze) / Summe aus gerundeten Zeilen, als „Annahme" gekennzeichnet;
es entfällt bei PV (`hasPv`, `estimatedPv`, `pvSource`, Einspeisung im Lastgang) und ohne Gerät. Referenzfall:
Report-Snapshot `gewerbe-leistungspreis-teiljahr-jahr-wien` (Render-Anfrage + `analysis-result.json`, seit E2 mit Jahresreihung).
**Seit 01.10.2026 (PR 6) zeigt das Kapitel unter „Woher die Ersparnis kommt“ das Ringdiagramm „So setzt sich Ihre Ersparnis zusammen“** (`pdf-report/savings-donut.ts`, `components/report/savings-donut-chart.tsx`): nur die gerundeten Tabellenzeilen, ganze Prozent per Largest-Remainder, kein Ring bei einem Anteil ≤ 0 €; Legende und Bildunterschrift sind PDF-Text, der Annahme-Kasten steht seither darunter statt am Statement.

**(d) Es wird NICHTS genähert.** Deckt der Preisbestand das Jahresfenster nicht, entfällt das Kapitel
(`not_computable`). Das Nachladen/Nähern gibt es weiterhin nur im parallelen Weg
`projectAnnualTariffComparison` (D6 Teil 2b, `annualProjection`) — die beiden Contract-Felder
beantworten verschiedene Fragen und sind **nicht** gegeneinander austauschbar.

**(e) Weg 5 steht im Ersparnis-Kasten, nicht in der Kostentabelle**, und Weg 5 (Spitzenkappung bzw.
Netzentgelt aus Leistung/Stufe) wird **nur im Ersparnis-Kasten des Jahreskapitels, auf der Vorderseite
(„Auf einen Blick") und in der Zusammenfassung (wenn eine Vorderseite vorhanden ist) addiert, sonst
nirgends** (dort sind alle Zahlen Jahresgrössen — im Kapitel davor ausdrücklich nicht). **Zusammenfassung (D8/D6 e revidiert 16.10.2026):** gibt es
eine Vorderseite, zeigt „Mögliche Ersparnis" deren Gesamtzahl (`header.savingPerYearEur`) mit
Aufschlüsselung Tarifwechsel / Ladesteuerung / Netzentgelt (Leistung/Stufe); ohne Vorderseite oder
bei Ersparnis vorne ≤ 0 bleibt die Spanne über den gemessenen Zeitraum. Ein Test pinnt die
Gleichheit mit der Kopfzahl. Die Trennung Messzeitraum/Jahr steht nur in der Methodik.

**(f) Kein Chart** — eine zyklisch wiederholte Woche als Heatmap sähe aus wie ein gemessener
Jahresgang.

**(g) Neu geteilt: `tariffWayCosts` (`shared`)** entscheidet jetzt für BEIDE Läufe, welche Reihe des
Monatsvergleichs welcher Weg ist; `primaryBatteryEntry` (`shared`) ebenso für „wessen Speicher".
`summaryWaysOf`/`primaryEntryOf` delegieren dorthin — Verhalten unverändert, die bestehenden
Wege-Tests sind unberührt grün.

**Noch nicht gemessen:** das Kapitel ist gegen synthetische Lastgänge und ein gerendertes PDF
geprüft (18 statt 17 Seiten, Text und Tabelle gelesen), **nicht gegen den Urbanz-Fall über den
Produktionspfad** — s. Regel 11.

### Inhaltsverzeichnis mit Unterpunkten, „Unser Vorschlag" vorgezogen, Lastgang-Kennzahlen (22.09.2026)

Drei unabhängige Änderungen am PDF-Report; fachliche Tiefe:
`Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „D9 Nachtrag umgesetzt".

**(1)** „Unser Vorschlag" steht jetzt VOR „Methodik & Vorbehalte". **(2)** „Ihr Lastgang" trägt
unter dem Diagramm drei Kennzahlen (`apps/website/lib/pdf-report/load.ts`): Gesamtverbrauch,
Ø Tagesverbrauch, Lastfaktor — keine neue Datenquelle, und die Spitzenleistung ist
`current.annualPeakKw`, WIEDERVERWENDET von der Voraussetzungs-Seite. **(3)** Die TOC-Unterpunkte
kommen aus einer gemeinsamen Struktur (`ChapterSubsections`, `content.ts`): ein Kapitel MELDET seine
Unterabschnitte, und zwar aus derselben Liste, aus der es sie rendert. Gilt für beide heutigen
Kapitel mit Unterabschnitten und für jedes künftige, ohne dass `buildReportAgenda` es kennt.

**⚠ Beim nächsten Umbau mitzudenken: (a)** ein bedingter Abschnitt steht im Verzeichnis genau dann,
wenn er gerendert wird — die Bedingung wird am GEBAUTEN Kapitel abgelesen, nicht zweitformuliert.
**(b)** Das Schlusskapitel wird seither EINMAL je Durchlauf gebaut und an Agenda und Kapitel
gereicht; `selectedNotice` ist entfallen, weil die Baukasten-C-Auswahl schon im Kontext greift.
**(c)** Ein Agenda-Unterpunkt verlangt eine Überschrift im Kapitel — die Herkunft der Tarifsätze
hat dafür eine bekommen, und ihre Sätze beginnen nicht mehr mit „Tarifsätze:" (der Bildschirmweg
behält sein Präfix). **(d)** Gemessen am erzeugten PDF (18 Seiten, beide Durchläufe gleich), der
Lastfaktor zusätzlich gegen eine Handrechnung — **nicht** gegen den Urbanz-Fall über den
Produktionspfad (s. Regel 11).

### Kapitel „Ihre PV-Anlage" — rekonstruiert, nicht gemessen (22.09.2026)

**⚠ €-BLÖCKE VORLÄUFIG AUSGEBLENDET (24.09.2026, `SHOW_PV_VALUE_AMOUNTS` in `apps/website/lib/pdf-report/report-flags.ts`):** sowohl der Zeitraum- als auch der Jahreswert, bis die Hochrechnung (s. o.) geprüft ist. Befund und „Einordnung" bleiben stehen, sie behaupten keinen Betrag.

Neues, bedingtes Report-Kapitel hinter der Jahres-Hochrechnung: **was die BESTEHENDE PV-Anlage über
den Zeitraum wert war**. Der Lastgang eines Netzbetreiber-Exports beantwortet die Frage „was wäre
ohne die Anlage gewesen?" strukturell nicht — die Eigenversorgung steht dort nur als gesenkter
Bezug. Gerechnet wird deshalb ein zweiter Lastgang (`Netzbezug + geschätzte Erzeugung`), und
**beide Seiten gehen durch dieselbe Tarifkosten-Funktion**, aus der auch „Ihr Tarif heute" entsteht.
Contract `AnalysisResult.pvValue`; fachliche Tiefe:
`Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`, „D5 Teil 2 umgesetzt".

**⚠ Was beim nächsten Umbau mitzudenken ist:**

**(a) Es ist die GEGENRICHTUNG zu `pv_already_in_grid_profile` und kein Widerspruch dazu.** Dort
wird die PVGIS-Schätzung NICHT abgezogen (sie steckt im Bezug bereits); hier wird sie addiert. Der
gerechnete Lastgang aller übrigen Zahlen bleibt unberührt — die Rekonstruktion verlässt das
Contract-Feld nicht, und ein Test pinnt das mit. **`run-from-draft.ts` liest die abgelegte
Erzeugungsreihe seither AUCH im abgelehnten Fall** — genau in diesem einen, nicht bei
`measured_feed_in`.

**(b) Die Bedingung wird am bereits gefallenen Urteil abgelesen**, nicht neu formuliert: kein
zweites `hasPv && source === 'import_only'`. Bei GEPLANTER Anlage und bei gemessener Einspeisung
entfällt das Kapitel von selbst; der Einspeise-Fall (direkter, gemessener Wert möglich) ist ein
bewusst offener Sonderfall.

**(c) Ausfallmonate (`detectPvOutageMonths`) bekommen 0 Erzeugung — EINMAL gesetzt**, bevor addiert,
summiert oder ins Jahr verlängert wird. In den Monatsbalken tragen sie `null` statt eines
Nullbalkens.

**(d) Die Jahreszahl läuft über EINEN `buildSyntheticYearProfile`-Aufruf**, nicht zwei: der Baustein
wählt die Referenzwoche nach dem höchsten Verbrauch, und zwei Läufe könnten verschiedene Wochen
wählen — die Differenz enthielte dann einen Anteil aus der Auswahl statt aus der Anlage. Das Fenster
kommt aus dem Kapitel davor (`annualScenario`); ohne das gibt es keine Jahreszahl und **es wird
nichts genähert**.

**(e) Der PV-Wert gehört in KEINE Ersparnis-Spanne (D8)** — er ist bereits gehoben und steckt in den
Ist-Kosten.

**(e2) Der Befund steht GENAU EINMAL ausführlich, und wo, hängt am Kapitel (Nachtrag 22.09.2026).**
Gibt es das PV-Kapitel, zeigt der Satz der Zusammenfassung dorthin und der Hinweis in „Annahmen und
Datengrundlage" kürzt sich auf die betroffenen Monate plus einen Zeiger; sonst bleibt beides
wortgleich wie zuvor. **Dafür ist der Absatz `pv_value_finding` als 26. Baustein in die Registry
gewandert** — ohne einen Katalog-Eintrag kann ein Verweis auf ein Kapitel gar nicht auflösen
(`WAYS_SECTION` benennt genau diese Bedingung). Der Halbsatz hängt weiterhin am BEFUND und nicht am
Kapitel: ohne auffälligen Monat gibt es das Kapitel sehr wohl, den Satz aber nicht.

**(f) `pvValue` steht von Anfang an in `reduceAnalysis`** und in dessen Prüfung — der Fehler aus
#320 (ein optionales Feld fällt in der Verengung still weg) ist diesmal vorweggenommen, nicht
repariert.

**Noch nicht gemessen:** geprüft gegen synthetische Lastgänge und ein gerendertes PDF (16 statt 15
Seiten), Chart über einen esbuild+jsdom-Harness — **nicht gegen den Urbanz-Fall über den
Produktionspfad** (s. Regel 11).

### Report-Baukasten — das Wege-Kapitel führt FÜNF Wege (21.09.2026)

D7 ist auf die Revision vom 21.09.2026 umgestellt (`Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md`
D7, Abschnitt „D7 umgesetzt"): 1) Ihr Tarif heute · 2) der selbst gefundene Vergleichstarif · 3)
aWATTar ohne Steuerung · 4) aWATTar mit **vorausschauender** Ladesteuerung · 5) Lastspitzenkappung.
**Jeder Weg steht nur da, wenn er zutrifft**; der Kapiteltitel zählt sie (`waysSectionTitle`), Agenda
und Überschrift aus derselben Zahl.

Neu in der Engine: `TariffParams.comparisonSupplier` (der Vergleichstarif aus der Wizard-Station
reist jetzt bis in den Rechenkern, `draft-mapping.ts`) und zwei Reihen auf
`MonthlyTariffComparison` — `comparisonTariffEur` (Weg 2) und `spotWithPredictiveControlEur`
(Weg 4, aus `computePredictiveControlValue`). **Bündel-Fassung 8.**

**⚠ Drei Dinge, die beim nächsten Umbau mitzudenken sind: (a) Weg 5 ist KEIN Balken und steht
NICHT in der D8-Spanne** — Jahres-Ersparnis gegen Zeitraum-Kosten, zwei Einheiten auf einer Achse;
der Absatz sagt das selbst. **(b) Ein BRUTTO eingetragener Vergleichstarif lässt Weg 2 entfallen**
statt durch einen geratenen Steuersatz zu teilen (Muster `tou.ts`, `kind: 'price_basis'`).
**(c) Weg 4 macht die Kopfzahl der Zusammenfassung konservativer**, weil die vorausschauende Zahl
die Bestmarke nicht übertreffen kann; `realizationRatio` steht bewusst nicht im Kundenreport, der
Hinweistext dazu ist ein `[ENTWURF]` (`PREDICTIVE_NOTE`, `ways.ts`) und wartet auf Andreas.

**Beschriftung und Chart-Optik des Wege-Kapitels (21.09.2026, Nachtrag):** Die gesteuerte Reihe
heisst jetzt ÜBERALL `CONTROLLED_WAY_LABEL` = „aWATTar mit Ladesteuerung" (`lib/report-copy.ts`,
Wortlaut aus dem Urbanz-Zielbild) — Wege-Kapitel, Monatsvergleich-Legende, Detail-Tabelle und die
Bildschirm-Karte. Vorher hing sie am Fall („aWATTar mit" + Possessivum) und trug im Monatsvergleich
zusätzlich „(Ladung optimiert)": **derselbe Gegenstand mit drei Beschriftungen in einem Dokument.**
`monthlyBatteryRef` bleibt für den FLIESSTEXT, wo ein Satz den Dativ auch tragen kann;
`buildMonthly` hat seinen `isExisting`-Parameter dadurch verloren.

Das Balkendiagramm (`tariff-ways-chart.tsx`) hat drei Angleichungen ans Zielbild bekommen:
Wertelabels fett über den Balken, rotierter Achsentitel „Kosten über N Tage (netto, EUR)" (N kommt
aus `WaysChapter.coveredDays`, nicht neu gebildet) und mehrzeilige, zentrierte Kategorielabels.
**⚠ Umbrochen wird an der BALKENbreite, nicht an der Spaltenbreite** — die Zeichenbreite ist im SVG
erst nach dem Satz bekannt, die Komponente muss davor entscheiden, und 6 px/Zeichen bei Inter 11 px
ist die Schätzung dafür. **⚠ Die Wertelabels tragen `formatEur` („€ 1.061") und nicht die
Schreibweise des Zielbilds („€1.061")** — zwei Euro-Schreibweisen in einem Dokument wären schlimmer
als eine Abweichung um ein Leerzeichen vom Referenzbild; wer das ändern will, ändert `formatEur`
für den ganzen Report.

**⚠ Der Wege-Chart hängt heute NUR am PDF-Pfad.** `TariffWaysChart` hat genau einen Aufrufer
(`charts.tsx`); der Bildschirm-Report zeigt das Wege-Kapitel nicht. D2 ist damit strukturell
erfüllt (eine Zeichenimplementierung), aber ein Bildschirm-Gegencheck ist heute nicht möglich —
gemessen wird die Komponente über einen esbuild+jsdom-Harness im Scratchpad.

**⚠ Kein `⚠` in Kundentext des PDF-Reports** — die Report-Schrift trägt das Zeichen nicht, es
verschwindet beim Rendern spurlos (am erzeugten PDF gemessen, 21.09.2026). Und `monthlyBatteryRef`
liefert eine DATIV-Fügung („der empfohlenen Batterie"): sie trägt nur nach „mit", nicht als
Satzsubjekt.

### Report-Baukasten — Kapitel 1 ist die „Zusammenfassung" (19.09.2026)

Das erste inhaltliche Kapitel des PDF-Reports heisst nicht mehr „Kernergebnisse" und trägt die Form von Seite 2 des Urbanz-Zielbildes: **zwei Kopfzahlen** (Ihre Stromkosten heute · Mögliche Ersparnis als Spanne), ein **Fliesstext** (was der Kunde hat, wie viele Wege es gibt), ein **PV-Satz** nur bei angegebener Anlage, und der teal Kasten **„Ausserdem schon geklärt"**. Fachliche Tiefe: `Pflichtenheft_Kalkulator_Delta_Report-Baukasten.md` D8.

**⚠ Drei Bausteine sind ersatzlos entfallen** (`savings`, `peak_shaving`, `load_shift`) — der Katalog hat 25 statt 28 Kennungen. Das ist die Ein-Spanne-Regel: vier Euro-Grössen nebeneinander, von denen drei nicht addiert werden durften. **Benannte Folge: der Spitzenkappungs-BETRAG steht danach in keinem Kapitel mehr** (die Kapp-Aussage unter dem Lastgang-Diagramm bleibt, sie beziffert nichts). Der Ladesteuerungs-Betrag ist erhalten — `load_control` hat seine Kopfzahl zurück, weil der Abschnitt sonst die Herkunft einer Zahl erklärte, die es nicht mehr gibt.

**Was daraus für jeden Umbau am Report folgt:** die Kopfzahlen und die zwei Textblöcke stehen bewusst NICHT in der Registry — sie sind keine der vier Formen, die `document.tsx` rendert. Ihre Querverweise lösen über einen unbekannten Ursprung auf und nennen deshalb das Zielkapitel beim Namen statt einer Richtung. Wer einen davon zum Baustein machen will, braucht zuerst eine fünfte Form.

**Neu in der Übergabe:** `report_input_meta.pvPeakPowerKwp` (Summe über die erfassten Modulflächen, `null` sobald einer Fläche die Nennleistung fehlt) — eine ANGABE für einen Halbsatz, keine Rechengrösse.

**Am Urbanz-Fall über den PRODUKTIONSPFAD gemessen** (`run-from-draft.ts`, 209 Tage, Cloud-Entwurf `_provenance.source: measured` vom 19.09.2026, echte `grid_tariffs`/`spot_prices`): Kapitel 1 zeigt **€ 1.022 Ist-Kosten** (gerechnet 1.021,89) und eine **Ersparnis-Spanne € 59 – € 261** — **zwei tragende Wege**, weil der reine Tarifwechsel mit **+58,55 €** positiv ist und die Ladesteuerung ihn auf 260,54 € hebt. `formatEur` rundet auf ganze Euro; die Spanne entsteht aus `positiveWays` (summary.ts), das beide Wege behält, sobald beide über null liegen. Die Zahlen des Zielbildes (€1.061, €53–€207) stammen aus einer Handrechnung und sind weiterhin nicht reproduziert — sie liegen dem gemessenen Stand seither aber nahe.

**⚠ KORREKTUR 21.09.2026 — hier stand „€ 770 Ist-Kosten, € 84 mögliche Ersparnis, eine Zahl statt einer Spanne, weil der reine Tarifwechsel bei diesem Kunden negativ ist".** Diese Aussage beschrieb einen Stand vor **#293** (PV-Kopplung), **#295** (fünf Abgabenposten) und **#296**, und sie war mit der **Kalibrier-Fixture des öffentlichen Rechners** (9,5 ct/kWh, keine Lieferanten-Grundgebühr, Einspeisung 0) gerechnet statt mit dem Cloud-Entwurf (13,081 ct) — s. Regel 11. Mit dem echten Arbeitspreis **kehrt sich das Vorzeichen des Tarifwechsels um**, und aus dem Einzelwert wird eine Spanne. Wer die alte Aussage irgendwo zitiert findet, prüft zuerst den Parametersatz.

### Fünf fehlende Kostenposten im Tarifvergleich (21.09.2026)

Der Vergleich rechnete bis hierher nur Arbeitspreis, Netz-Arbeitspreis, Netzverlust,
Netz-Grundpreis und die beiden Lieferanten-Grundgebühren. Neu dazu, alle in der **gemeinsamen,
tarifübergreifenden Schicht** und damit in allen drei Reihen gleich: **Messpreis** (neue,
nullable Spalte `grid_tariffs.messpreis_amount`/`_unit`, Migration
`20260921120000_add_grid_tariff_messpreis.sql`), **Elektrizitätsabgabe**, **EAG-Förderbeitrag**,
**EAG-Pauschale** und **Gebrauchsabgabe** (6 % → 7 % ab 01.03.2026, **nur auf den Netzpreis** —
⚠ überholt seit 24.09.2026, s. „Abgaben Phase 2a“:
Netznutzung + Netzverlust + Netz-Grundpreis + Messpreis, ausdrücklich nicht auf Arbeitspreis,
Lieferanten-Grundgebühr oder die übrigen Abgaben).

Die vier Verordnungssätze liegen als versionierte Code-Konstanten in
`packages/shared/src/levies.ts` (Muster `supplier-tariffs.ts`), aufgelöst an den Rändern
(`apps/website/lib/tariff-pricing.ts`, `apps/web/lib/admin/analysis-tariff-inputs.ts`) und als
Pflichtfeld `TariffPricingInputs.levies` in den Rechenkern gereicht. Anleitung und Stichtage:
`DEPLOYMENT.md` §3a-bis.

**⚠ Was daraus für jeden Umbau folgt:** (a) **Was nicht belegt ist, wird nicht gerechnet, sondern
verweigert** — fehlt für eine Kombination aus Netzbetreiber/Netzebene/Zeitraum ein Satz, entsteht
kein Abgabenzeitraum und der ganze Börsenpreis-Vergleich fällt mit benannter Lücke aus (neue
Blocker-Seite `side: 'levy'`). Konkret (Stand 21.09.; NE 3–6 und Netz NÖ rechnen inzwischen): **NE 3–6, Netz NÖ, Salzburg Netz und ab 01.01.2027 ALLE**
rechnen den Vergleich heute nicht. (b) Die Posten dürfen **nie** an `currentTariffEur` hängen —
sonst stünde die spätere „Drei Wege"-Gegenüberstellung auf zwei Massstäben. (c) `LEVIES_NONE` ist
ein Test-Hilfsmittel; ein Wächter in `packages/shared/src/levies.test.ts` hält es aus jedem
Rechenweg heraus.

**Am echten Urbanz-Fall über den PRODUKTIONSPFAD gemessen** (`run-from-draft.ts`, 209 Tage,
Cloud-Entwurf `_provenance.source: measured` vom 19.09.2026, echte `grid_tariffs`/`spot_prices`):
Ihr Tarif heute **948,62 € → 1.021,89 €**, aWATTar ungesteuert **890,07 € → 963,34 €** (beide
+73,27 €, identischer Massstab), aWATTar mit Speicher **685,85 € → 761,35 €** (+75,50 € — die
Ladeverluste erhöhen die bezogene Energiemenge, an der die ct/kWh-Abgaben hängen). Der
Netto-Disclaimer in `basis.ts` benennt jetzt die Umsatzsteuer statt der behobenen Posten und hängt
an derselben Bedingung wie die Monatszahlen selbst.

**⚠ KORREKTUR 21.09.2026 — hier standen 769,73 € → 843,00 €, und das war NICHT der Urbanz-Live-Wert.**
Die Zahlen stammten aus der **Kalibrier-Fixture des öffentlichen Rechners** (9,5 ct/kWh, keine
Lieferanten-Grundgebühr, Einspeisevergütung 0) — dem Parametersatz, der den Report-Screenshot
reproduziert, nicht dem Cloud-Entwurf (13,081 ct, 3,50 €/Monat, 4,56 ct). Nur Lastgang und
Preisdaten waren live; die Tarifseite war von Hand gesetzt, und der Bericht nannte das nicht.
**Der Fehler blieb über mehrere Nachrichten unentdeckt, weil die beiden Parametersätze im selben
Rechenweg auf 4 Cent zusammenfallen** (gemessen: 8,94 ct + Entwurfsgebühren = 842,96 € gegen
9,5 ct ohne Gebühren = 843,00 €; 24,20 € Energiedifferenz gegen 24,16 € anteilige Grundgebühr über
209 Tage). Die Fixture-Zahl sah dadurch aus wie ein bekannter Bug-Wert. Daraus folgt **Regel 11**.

⚠ Die beiden aWATTar-Reihen sind in BEIDEN Parametersätzen identisch und deshalb unverändert
geblieben: sie hängen an keinem Lieferantenpreis, und der Urbanz-Lastgang trägt keine Einspeisung.

### PV-Kopplung: kein Abzug mehr, wo die Anlage schon im Bezug steckt (19.09.2026)

Für `source: 'import_only'` bei einem Kunden mit vorhandener PV-Anlage (`hasPv === true`) wird die geschätzte PVGIS-Erzeugung **nicht mehr vom Lastgang abgezogen** (`pvGeneratorEligibility`, dritte Prüfung, Grund `pv_already_in_grid_profile`). Ein Netzbetreiber-Export misst am Anschlusspunkt — die Eigenversorgung ist dort als gesenkter Bezug bereits enthalten. Am echten Urbanz-Fall: 5.212,67 kWh abgezogene Erzeugung gegen 4.321,17 kWh gemessenen Netzbezug über 209 Tage (das 1,21-fache); der gekoppelte Lastgang ersetzte dabei den echten für **alle** Rechnungen, weshalb schon Kapitel 1 falsche Kopfzahlen trug.

**Was bleibt:** die Reihe wird weiter erzeugt und abgelegt (sie ist die Eingabe der künftigen „ohne PV"-Vergleichsrechnung des PV-Kapitels, die **addiert** statt abzuziehen); `standard_profile` ist ausdrücklich unberührt; der öffentliche Rechner (`apps/website`) erhebt die Frage „haben Sie schon PV?" gar nicht und verhält sich deshalb unverändert — **offener Punkt**, s. `Pflichtenheft_PV_Zeitreihengenerator.md` §2.4.

**Nächster grosser Schritt: der übrige Report-Baukasten (Teil 3)** — die weiteren Zielseiten (Voraussetzungs-Seite, Drei-Wege-Seite, PV-Kapitel, Jahres-Hochrechnung) sind unangetastet.

**Weiterhin nicht gebaut:** Engine-Anbindung des Wizard-Entwurfs (rechnet nichts), Rollup-Schicht über mehrere Zählpunkte, Fragenkatalog-Inhalte, eigene Kostenbremse für den Energieberater-Endpunkt (teilt sich die des Kunden-Chats), ein Erzeugungsprofil zu ersetzen/entfernen (nur einzelne Fläche geht), echter PVGIS-Aufruf nur gemockt verifiziert, echter Batteriekatalog (**seit K3b, 23.09.2026, rechnet der ÖFFENTLICHE Rechner gegen `public.battery_catalog` — 31 freigegebene Gewerbe-Geräte; für `heim` sind seit H2-B (24.09.2026) 25 Geräte freigegeben (H2-A: Fronius Reserva, SMA Home Storage, BYD HVB, KOSTAL HELIVOR · H2-B: Sungrow SBR, GoodWe Lynx D 5 kWh, Fox EQ3300, Pylontech Force H3, E3/DC one, SolarEdge Home HV; GoodWe Lynx D 10/15 kWh bleiben Entwurf); ohne Kandidaten bekäme ein Haushalt seit K3b-2 eine Analyse OHNE Speichervorschlag statt gar keiner. seit K3c rechnet auch der Wizard-Pfad (`apps/web`/`extractors`) gegen den echten Katalog, `DEMO_BATTERY_CATALOG` liegt nur noch als Prüf-Fixture unter `shared/fixtures`**), ein Lauf über die echte Oberfläche für die meisten B24-Schritte (durchgängig nur Typen/Logik/Wächter bzw. jsdom-Harness geprüft — **Ausnahmen seit 22.09.2026: Rechnung- und Batterie-Station**, `apps/web/e2e/{rechnung,batterie}-station.mjs`).
