// Zahlformatierung, de-AT. tabular-nums wird beim Rendern per Klasse gesetzt (siehe <Num>).
const de = (opts?: Intl.NumberFormatOptions) => new Intl.NumberFormat('de-AT', opts)

export function formatKw(value: number): string {
  return `${de({ maximumFractionDigits: 1 }).format(value)} kW`
}

export function formatKwh(value: number): string {
  return `${de({ maximumFractionDigits: 0 }).format(value)} kWh`
}

/**
 * kWh mit bis zu einer Nachkommastelle — für Angaben, die NICHT gerundet werden dürfen.
 *
 * ⚠ Nötig geworden mit dem Bestandsspeicher (01.09.2026): der Kunde nennt „19,2 kWh", und beides
 * wäre falsch — `formatKwh` machte daraus „19 kWh" (gerundet, obwohl mit 19,2 gerechnet wurde),
 * eine rohe Zahl im JSX „19.2 kWh" (englischer Dezimalpunkt mitten im deutschen Report). Im
 * Live-Lauf gemessen, bevor diese Funktion stand.
 */
export function formatKwh1(value: number): string {
  return `${de({ maximumFractionDigits: 1 }).format(value)} kWh`
}

/**
 * kWh mit GENAU einer Nachkommastelle — für zwei Mengen, die untereinander stehen und verglichen
 * werden (geladen/entladen im Ladepreis-Kapitel).
 *
 * ⚠ DER UNTERSCHIED ZU `formatKwh1` IST DIE ERZWUNGENE NULL. Dort fällt die Nachkommastelle weg,
 * sobald der Wert zufällig glatt ist — untereinander gesetzt lasen sich „2.679,6 kWh" und
 * „2.402 kWh" dann wie zwei verschieden genaue Messungen. Für eine EINZELNE Angabe (Kapazität
 * eines Speichers) ist die weggelassene Null dagegen richtig; deshalb zwei Funktionen und nicht
 * eine geänderte.
 */
export function formatKwh1Fixed(value: number): string {
  return `${de({ minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)} kWh`
}

/**
 * kWp mit bis zu einer Nachkommastelle — die Nennleistung einer PV-Anlage (B22b).
 *
 * ⚠ Eine Nachkommastelle ist Pflicht und keine Feinheit: eine Anlage heisst „10,2 kWp", und auf
 * „10 kWp" gerundet stünde im Report eine andere Anlage, als der Kunde eingegeben hat. Dieselbe
 * Lehre wie bei `formatKwh1` (Bestandsspeicher, 01.09.2026).
 */
export function formatKwp(value: number): string {
  return `${de({ maximumFractionDigits: 1 }).format(value)} kWp`
}

/**
 * Winkelangabe in Grad, de-AT (B22b).
 *
 * ⚠ Sie MUSS durch einen Formatierer laufen: ein negativer PVGIS-Azimut („-47") und eine
 * Nachkommastelle („22.5") kämen als rohe Zahl im englischen Format in einen deutschen Report.
 */
export function formatDeg(value: number): string {
  return `${de({ maximumFractionDigits: 1 }).format(value)}°`
}

/** Euro, ohne Nachkommastellen (Report-Übersichtszahlen). */
export function formatEur(value: number): string {
  return de({ style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value)
}

/** Preis je kWh, Eingabe in ct: immer zwei Nachkommastellen, kaufmännisch gerundet — „14,01 ct/kWh". */
export function formatCtPerKwh(ctPerKwh: number): string {
  return `${de({ minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(ctPerKwh)} ct/kWh`
}

/** Euro mit zwei Nachkommastellen (Detailwerte). */
export function formatEur2(value: number): string {
  return de({ style: 'currency', currency: 'EUR', minimumFractionDigits: 2 }).format(value)
}

/** Jahressatz je Kilowatt mit drei Nachkommastellen, wie im Preisblatt — „7,358 €/kW·a". */
export function formatEurPerKwYear(value: number): string {
  return `${de({ minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value)} €/kW·a`
}

/** Ganze Stunden, z. B. Benutzungsdauer. */
export function formatHours(value: number): string {
  return de({ maximumFractionDigits: 0 }).format(value)
}

export function formatYears(value: number): string {
  return `${de({ maximumFractionDigits: 1 }).format(value)} Jahre`
}

/** Dieselbe Zahl im Dativ: „bei 8,5 Jahren", „bei 1 Jahr". */
export function formatYearsDative(value: number): string {
  const years = de({ maximumFractionDigits: 1 }).format(value)
  return years === '1' ? '1 Jahr' : `${years} Jahren`
}

export function formatPercent(value: number): string {
  return `${de({ maximumFractionDigits: 1 }).format(value)} %`
}

/**
 * Ein reines DATUM (`YYYY-MM-DD`) als `TT.MM.JJJJ` — K3b, für den Preisstand des Katalogs.
 *
 * ⚠ Bewusst per Zerlegung und NICHT über `new Date(...)` + `Intl`: ein Datum ohne Uhrzeit wird von
 * JavaScript als UTC-Mitternacht gelesen, und in einer Zeitzone westlich davon zeigte die Anzeige
 * dann den VORTAG. Ein Preisstand hat keine Zeitzone, also darf ihn auch keine umrechnen.
 */
export function formatDateOnly(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return value
  return `${match[3]}.${match[2]}.${match[1]}`
}
