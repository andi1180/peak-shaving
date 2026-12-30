'use client'

import { useId, useMemo, useState } from 'react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { BatteryResultEntry, Country } from 'shared'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatKw, formatKwh } from '@/lib/format'
import { formatDayLabel, formatTimeLabel } from '@/lib/local-time'
import { Num } from './num'
import { CHART_COLORS } from '@/lib/pdf-report/theme'

/**
 * Absichtlich `BatteryResultEntry` und nicht `AnalysisResult['perBattery'][number]`: dieser Chart
 * liest ausschliesslich `battery` und `dispatchTrace`, keine Investition. Damit kann auch die
 * bestehende Anlage des Kunden (die keine ROI-Felder trägt) hier gezeigt werden — sie ist im
 * Bestandsfall der einzige sinnvolle Energiefluss, weil sie der primäre Block des Reports ist.
 */
type Entry = BatteryResultEntry
type RepresentativeDay = NonNullable<Entry['dispatchTrace']>['representativeDays'][number]
type DayLabel = RepresentativeDay['label']

type FlowPoint = {
  x: number
  netz: number
  pv: number
  batterie: number
  verbrauch: number
  soc: number
}

/**
 * Mit `measuredPeaks` wählt die Engine den Tag aus dem Lastgang nach PV-Abzug, die Spitzengebühr rechnet
 * aber ohne PV — der Tag muss dann nicht der mit der teuersten Spitze sein.
 */
export function flowDayName(label: DayLabel, measuredPeaks: boolean): string {
  if (label === 'pv_strong') return 'Starke PV-Einspeisung'
  return measuredPeaks ? 'Beispiel für eine abgefangene Spitze' : 'Teuerste abgefangene Spitze'
}

/** Messpunkte zu 00:00, 03:00, … 21:00 Ortszeit — aus den Punkten selbst, damit Zeitumstellungstage stimmen. */
export function threeHourTicks(points: readonly { x: number }[], timeZone: string): number[] {
  return points
    .map((point) => point.x)
    .filter((ms) => {
      const [hour, minute] = formatTimeLabel(ms, timeZone).split(':').map(Number)
      return minute === 0 && hour! % 3 === 0
    })
}

function buildPoints(day: RepresentativeDay): FlowPoint[] {
  return day.intervals.map((iv) => ({
    x: Date.parse(iv.ts),
    netz: iv.gridPowerKw,
    pv: iv.pvGenerationKw,
    batterie: iv.batteryPowerKw,
    // §6.2/trace.ts: Verbrauch = Netzbezug − Batterieleistung + Brutto-PV (der „4. Strom").
    verbrauch: iv.gridPowerKw - iv.batteryPowerKw + iv.pvGenerationKw,
    soc: iv.socKwh,
  }))
}

function FlowTooltip({
  active,
  payload,
  label,
  timeZone,
}: {
  active?: boolean
  payload?: Array<{ dataKey?: string; value?: number }>
  label?: number
  timeZone: string
}) {
  if (!active || !payload || payload.length === 0 || label == null) return null
  const get = (key: string) => payload.find((p) => p.dataKey === key)?.value
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-sm">
      <p className="mb-1 font-medium text-ink">{formatTimeLabel(label, timeZone)}</p>
      <p className="text-text-muted">
        Verbrauch: <Num className="font-medium text-ink">{formatKw(get('verbrauch') ?? 0)}</Num>
      </p>
      <p className="text-text-muted">
        Netzbezug: <Num className="font-medium text-ink">{formatKw(get('netz') ?? 0)}</Num>
      </p>
      <p className="text-text-muted">
        PV-Erzeugung: <Num className="font-medium text-ink">{formatKw(get('pv') ?? 0)}</Num>
      </p>
      <p className="text-text-muted">
        Batterie: <Num className="font-medium text-ink">{formatKw(get('batterie') ?? 0)}</Num> (
        {(get('batterie') ?? 0) >= 0 ? 'lädt' : 'entlädt'})
      </p>
      <p className="mt-1 text-text-muted">
        Ladezustand: <Num className="font-medium text-ink">{formatKwh(get('soc') ?? 0)}</Num>
      </p>
    </div>
  )
}

const LEGEND = [
  { key: 'verbrauch', label: 'Verbrauch', color: 'var(--color-ink)' },
  { key: 'netz', label: 'Netzbezug', color: 'var(--color-text-muted)' },
  { key: 'pv', label: 'PV-Erzeugung', color: 'var(--color-accent)' },
  {
    key: 'batterie',
    label: 'Batterie (+laden/−entladen)',
    color: CHART_COLORS.chargeEnd,
    /* Zweite Farbe in der Legende: die Reihe wechselt an der Nulllinie, s. `batteryGradientId`. */
    colorBelow: CHART_COLORS.dischargeEnd,
  },
] as const

/**
 * Chart 3 — Tages-Energiefluss (§6.2): vier Ströme über 24h in 15-min-Schritten, direkt aus
 * `representativeDays` der GERADE ausgewählten Batterie (kein zweiter Dispatch, Prinzip 2/3 —
 * reine Darstellung des bereits im Trace stehenden Tages, s. packages/engine/src/simulation/trace.ts).
 *
 * Default-Tag: `worst_caught_peak`. Kappt die gewählte Batterie nie (static, §3.6/OP#5) oder war
 * die Kappung zu schwach, um einen Top-Peak zu senken, fehlt dieser Tag sauber — dann Fallback auf
 * `pv_strong`, sonst ein erkennbarer, erklärter Leerzustand (KEIN Crash, keine stille leere Fläche).
 * Existieren beide Tage, ist `pv_strong` als sekundäre Ansicht per Toggle erreichbar.
 *
 * EXPLIZITE AUSNAHME vom sonstigen Report-Ruhe-Prinzip (§6.1/DESIGN.md, hier bewusst NICHT
 * `isAnimationActive={false}`): dieser eine Chart darf "leichte Interaktion/Animation" haben (§6.2)
 * — anders als Chart 1/2. Der Tages-Wechsel remounted den Chart (key=Datum) und animiert erneut.
 *
 * ── ⚠ `disableAnimation` — AUSSCHLIESSLICH für den Off-Screen-Rasterungspfad (D20) ─────────────
 * D19 hat gemessen, dass GENAU DIESE Animation drei Viertel der gesamten Rasterungszeit eines
 * PDF-Reports ausmacht: 1578 von 2078 ms, und sie wächst unter vierfacher CPU-Drosselung nur um
 * 6 % (jedes andere Bild um den Faktor 2,3 bis 3,8). Es ist also WARTEzeit, keine Rechenzeit —
 * `waitForStableRender` (chart-capture.ts) wartet die Einblendung ab, weil ein früher gerastertes
 * Bild alle vier Datenreihen unsichtbar trüge.
 *
 * Auf einem Blatt Papier gibt es keine Animation; sie abseits des Sichtfelds abzuwarten ist reine
 * Wartezeit ohne jede Wirkung auf das Ergebnis. Der Prop schaltet sie deshalb NUR dort ab.
 *
 * ⚠ Er wird ausschliesslich von `lib/pdf-report/charts.tsx` gesetzt. Der Bildschirm-Aufruf
 * (`report.tsx`) setzt ihn NICHT und reicht auch kein `isAnimationActive` durch — dort bleibt
 * §6.2 unverändert in Kraft. Umgesetzt als Spread eines LEEREN Objekts im Bildschirmfall, damit
 * die Charts dort bit-identisch dieselben Props bekommen wie zuvor; ein explizites
 * `isAnimationActive={true}` wäre zwar heute gleichwertig, hinge aber am Standardwert von
 * recharts und wäre damit eine Aussage, die diese Datei nicht treffen muss.
 */
export function EnergyFlowChart({
  perBattery,
  selectedBatteryId,
  onSelectBattery,
  timeZone,
  disableAnimation = false,
  country,
  measuredPeaks = false,
}: {
  perBattery: Entry[]
  selectedBatteryId: string
  onSelectBattery: (id: string) => void
  /** `loadProfile.timezoneMeta` (DST-bewusst, s. LoadChart) — ein einzelner Kalendertag hängt
   * ebenso an der lokalen Wanduhr wie die Jahresübersicht. */
  timeZone: string
  /** Nur für die Off-Screen-Rasterung (PDF). Standard `false` = Bildschirmverhalten, unverändert. */
  disableAnimation?: boolean
  /** Wählt den Monatsnamen der Tagesangabe; fehlt = Vorgabeland. */
  country?: Country
  /** Modus `measured_peaks` (`assumptions.estimatedPvPeakMode`), s. `flowDayName`. */
  measuredPeaks?: boolean
}) {
  const [preferredTab, setPreferredTab] = useState<DayLabel | null>(null)

  const entry = perBattery.find((p) => p.battery.id === selectedBatteryId) ?? perBattery[0]!

  const days = entry.dispatchTrace?.representativeDays ?? []
  const worstDay = days.find((d) => d.label === 'worst_caught_peak')
  const pvDay = days.find((d) => d.label === 'pv_strong')

  const activeLabel: DayLabel | null =
    preferredTab === 'worst_caught_peak' && worstDay
      ? 'worst_caught_peak'
      : preferredTab === 'pv_strong' && pvDay
        ? 'pv_strong'
        : worstDay
          ? 'worst_caught_peak'
          : pvDay
            ? 'pv_strong'
            : null

  const activeDay =
    activeLabel === 'worst_caught_peak' ? worstDay : activeLabel === 'pv_strong' ? pvDay : undefined

  const points = useMemo(() => (activeDay ? buildPoints(activeDay) : []), [activeDay])
  const [minMs, maxMs] = useMemo(() => {
    if (points.length === 0) return [0, 1]
    return [points[0]!.x, points[points.length - 1]!.x]
  }, [points])
  const ticks = useMemo(() => threeHourTicks(points, timeZone), [points, timeZone])

  /* Leeres Objekt im Bildschirmfall: dort wird nachweislich kein zusätzlicher Prop gereicht. */
  const animationProps = disableAnimation ? ({ isAnimationActive: false } as const) : {}

  /*
   * D15 Block 2, Punkt 13 — die Batteriereihe wird nach RICHTUNG eingefärbt: über der Nulllinie
   * Akzent (lädt), darunter Bernstein (entlädt). Bis hierher trug sie eine einzige Farbe für
   * beide Richtungen, und der Leser musste am Vorzeichen der Achse ablesen, was gerade passiert —
   * genau die Unterscheidung, um die es in diesem Chart geht.
   *
   * ⚠ Gerechnet wird der Nullpunkt aus den TATSÄCHLICH gezeichneten Werten und nicht aus der
   * Achse: recharts wählt sein Y-Domain selbst, und ein fest angenommener Nullpunkt läge an einem
   * Tag ohne Entladung an der falschen Stelle. Fehlt eine der beiden Richtungen, liegt der Stopp
   * am Rand und die Reihe ist durchgehend einfarbig — richtig, denn dann gibt es nur eine.
   *
   * ⚠ NICHT gebaut ist der zweite Teil von Punkt 13, die Preislinie auf einer zweiten Achse:
   * `DispatchTrace.representativeDays[].intervals` führt keinen Preis (nur `gridPowerKw`,
   * `pvGenerationKw`, `batteryPowerKw`, `socKwh`). Das wäre eine Contract-Erweiterung und damit
   * ein eigener Bauabschnitt, kein Optik-Schritt.
   */
  const batteryGradientId = useId()
  const batteryZeroOffset = useMemo(() => {
    const values = points.map((point) => point.batterie).filter((v): v is number => v != null)
    if (values.length === 0) return 1
    const max = Math.max(0, ...values)
    const min = Math.min(0, ...values)
    return max - min === 0 ? 1 : max / (max - min)
  }, [points])

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-6 print:break-inside-avoid">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-ink">Tages-Energiefluss</p>
          <p className="text-xs text-text-muted">
            Netz / PV / Batterie / Verbrauch über 24 h
            {/* Druck-Ersatz für den unten ausgeblendeten Batterie-Select (§6.2 Teil D: kein
                interaktives Chrome im Druck) — sonst geht im PDF verloren, welche Batterie hier
                gezeigt wird. */}
            {/*
              Bei genau EINEM Eintrag (Bestandsfall: die Anlage des Kunden) gibt es keine Auswahl —
              dann muss der Name dauerhaft dastehen, nicht nur im Druck.
            */}
            <span className={perBattery.length > 1 ? 'hidden print:inline' : undefined}>
              {' '}
              — {entry.battery.name}
            </span>
          </p>
        </div>
        {/*
          Interaktive Batterie-Auswahl: im Druck ohne Wirkung, deshalb ausgeblendet — und bei einem
          einzigen Eintrag gar nicht erst gerendert (nichts zu wählen; der Name steht oben).
        */}
        {perBattery.length > 1 && (
        <div className="print:hidden">
          <Select value={selectedBatteryId} onValueChange={onSelectBattery}>
            <SelectTrigger className="w-56" aria-label="Batterie für Energiefluss-Chart">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {perBattery.map((p) => (
                <SelectItem key={p.battery.id} value={p.battery.id}>
                  {p.battery.name} ({p.battery.controlType === 'static' ? 'statisch' : 'dynamisch'})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        )}
      </div>

      {activeDay && worstDay && pvDay && (
        <div className="flex gap-1.5 text-xs print:hidden">
          {(['worst_caught_peak', 'pv_strong'] as const).map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => setPreferredTab(label)}
              className={
                activeLabel === label
                  ? 'rounded-full bg-accent px-3 py-1 font-medium text-accent-foreground transition-colors'
                  : 'rounded-full border border-border px-3 py-1 text-text-muted transition-colors hover:text-ink'
              }
            >
              {flowDayName(label, measuredPeaks)}
            </button>
          ))}
        </div>
      )}

      {activeDay ? (
        <>
          <p className="text-xs text-text-muted">
            {formatDayLabel(minMs, timeZone, country)}
            {activeLabel && <span className="hidden print:inline"> ({flowDayName(activeLabel, measuredPeaks)})</span>}
          </p>
          <div key={activeDay.date} className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id={batteryGradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset={batteryZeroOffset} stopColor={CHART_COLORS.chargeEnd} />
                    <stop offset={batteryZeroOffset} stopColor={CHART_COLORS.dischargeEnd} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="var(--color-border)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="x"
                  type="number"
                  domain={[minMs, maxMs]}
                  ticks={ticks}
                  tickFormatter={(ms: number) => formatTimeLabel(ms, timeZone)}
                  stroke="var(--color-text-muted)"
                  tick={{ fontSize: 11 }}
                  interval="equidistantPreserveStart"
                  minTickGap={8}
                />
                <YAxis
                  tickFormatter={(kw: number) => formatKw(kw)}
                  stroke="var(--color-text-muted)"
                  tick={{ fontSize: 11 }}
                  width={64}
                />
                <Tooltip content={<FlowTooltip timeZone={timeZone} />} />
                <ReferenceLine y={0} stroke="var(--color-border)" />
                <Area
                  {...animationProps}
                  dataKey="verbrauch"
                  name="Verbrauch"
                  type="monotone"
                  dot={false}
                  stroke="var(--color-ink)"
                  strokeWidth={1.5}
                  fill="var(--color-ink)"
                  fillOpacity={0.06}
                />
                <Area
                  {...animationProps}
                  dataKey="pv"
                  name="PV-Erzeugung"
                  type="monotone"
                  dot={false}
                  stroke="var(--color-accent)"
                  strokeWidth={1.5}
                  fill="var(--color-accent)"
                  fillOpacity={0.15}
                />
                <Line
                  {...animationProps}
                  dataKey="netz"
                  name="Netzbezug"
                  type="monotone"
                  dot={false}
                  stroke="var(--color-text-muted)"
                  strokeWidth={1.5}
                />
                <Line
                  {...animationProps}
                  dataKey="batterie"
                  name="Batterie"
                  type="monotone"
                  dot={false}
                  stroke={`url(#${batteryGradientId})`}
                  strokeWidth={2}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
            {LEGEND.map((l) => (
              <span key={l.key} className="flex items-center gap-1.5">
                {/* Die Batteriereihe wechselt an der Nulllinie die Farbe — die Legende zeigt
                    deshalb beide Hälften nebeneinander statt einer, die nur halb stimmt. */}
                <span
                  className="inline-block h-0.5 w-4"
                  aria-hidden
                  style={
                    'colorBelow' in l
                      ? { backgroundImage: `linear-gradient(90deg, ${l.color} 0 50%, ${l.colorBelow} 50% 100%)` }
                      : { backgroundColor: l.color }
                  }
                />
                {l.label}
              </span>
            ))}
          </div>
        </>
      ) : (
        <div className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface-alt p-6 text-center">
          <span className="text-xs font-medium text-text-muted">
            Kein Energiefluss-Tag verfügbar
          </span>
          <span className="max-w-sm text-xs text-text-muted">
            {entry.battery.controlType === 'static'
              ? `${entry.battery.name} ist statisch gesteuert — sie kappt keine Spitzen (nur Eigenverbrauch/Lastverschiebung), daher gibt es keinen Tag mit einer abgefangenen Spitze.`
              : `Für ${entry.battery.name} wurde im Betrachtungszeitraum keine Spitze abgefangen.`}{' '}
            Zusätzlich liegt kein PV-Erzeugungsprofil vor, das einen alternativen Tag liefern
            könnte.
          </span>
        </div>
      )}
    </div>
  )
}
