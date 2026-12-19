'use client'

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import { countryDisplay, type Country, type PlannedPvMonth } from 'shared'

import { formatKwh } from '@/lib/format'
import { CHART_COLORS } from '@/lib/pdf-report/theme'

/**
 * Erzeugung der geplanten PV gegen den selbst verbrauchten Teil, je Monat in zeitlicher Folge. Nur im
 * PDF; die Legende steht als Text in der Bildunterschrift, weil nur die Zeichenfläche gerastert wird.
 */
export function PlannedPvChart({
  months,
  country,
}: {
  months: readonly PlannedPvMonth[]
  /** Wählt die Monatsnamen; fehlt = Vorgabeland. */
  country?: Country
}) {
  const names = countryDisplay(country).monthsShort
  const rows = months.map((m) => ({
    label: `${names[m.month - 1] ?? String(m.month)} ${String(m.year).slice(2)}`,
    generationKwh: m.generationKwh,
    selfConsumptionKwh: m.selfConsumptionKwh,
  }))

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} barGap={2} margin={{ top: 12, right: 8, bottom: 8, left: 0 }}>
          <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            stroke="var(--color-text-muted)"
            interval={0}
            tick={{ fontSize: 11 }}
          />
          <YAxis
            tickFormatter={(v: number) => formatKwh(v)}
            stroke="var(--color-text-muted)"
            tick={{ fontSize: 11 }}
            width={84}
          />
          <Bar dataKey="generationKwh" isAnimationActive={false} fill={CHART_COLORS.seriesSoft} />
          <Bar dataKey="selfConsumptionKwh" isAnimationActive={false} fill={CHART_COLORS.series} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
