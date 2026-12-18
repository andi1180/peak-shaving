# Golden File — Gewerbe, geplante PV mit Spitzenkappung (synthetisch)

Deckt den **Wizard-Pfad** für `estimatedPvPeakMode: 'measured_peaks'` ab:
`runAnalysisFromMeteringPointDraft` mit eingefrorenen Ports, kein Netz- und kein DB-Abruf. Derselbe
Entwurf läuft zweimal, beide Ergebnisse müssen **exakt** stimmen:

| Datei | Lauf |
|---|---|
| `expected-measured-peaks.json` | Entwurf mit `estimatedPvPeakMode: 'measured_peaks'` |
| `expected-blocked.json` | derselbe Entwurf ohne den Schlüssel (= `'blocked'`, keine Spitzenkappung) |

Der Test prüft zusätzlich gegen einen dritten Lauf ohne PV: Leistungspreis- und
EAG-Leistungs-Ersparnis je Gerät sind mit geplanter PV dieselben (Pessimismus-Regel).

## Eingaben — alles synthetisch, keine Kundendaten

- **Lastgang** (`fixture.ts`): 01.12.2025–30.11.2026, 12 verschiedene Monate, 311.049 kWh, Layout wie
  ein Netz-NÖ-Export (Stempel = Intervallende, beide Zeitumstellungen). Grundlast, Arbeitstag,
  Mittagsspitzen und vier einzelne Spitzen-Viertelstunden, eine davon vor Sonnenaufgang.
- **Geplante PV**: zwei Flächen, 110 kWp Süd 15° und 35 kWp Ost 10°, als Formel (zusammen
  150.055 kWh/Jahr), abgelegt über den echten Schreibweg `buildGeneratedPvSeriesFile`.
- **Tarif, von Hand gesetzt**: NE 6, `monthly_max_sum`, 66 €/kW·a, Arbeitspreis 11,5 ct + Aufschlag
  Lieferant 2,48 ct, Einspeisung 5 ct. Netzentgelt-Zeile und Spotpreise stehen in `fixture.ts`.
- **Abgaben** (`levies.json`): `buildLevySchedule('netz_noe', 6, …)` vom 18.12.2026 eingefroren —
  Gebrauchsabgabe 0, EAG-Förderbeitrag Leistung 2025 und 2026.
- **Speicher**: vier erfundene Geräte (30/15, 60/30, 100/50, 200/100 kWh/kW).

## Pflege

`pnpm golden:update` — nur im PR einer bewussten Rechenänderung, mit benannten Zahlen und Ursache.
