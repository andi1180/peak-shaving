import { Line, Polyline, Rect, Svg, Text, View } from '@react-pdf/renderer'

import { formatEur } from '@/lib/format'
import { label, LINE_PT } from './executive-summary-charts'
import type { OutlookChartPanel } from './outlook'
import { CHART_COLORS, PDF_COLORS, PDF_CONTENT_WIDTH_PT } from './theme'

/**
 * Das Diagramm des Ausblicks: drei Felder (niedrig, mittel, hoch) mit derselben y-Achse ab 0, je zwei
 * Linien. Native react-pdf-Zeichnung; „ohne" grau gestrichelt, „mit" in der Akzentfarbe durchgezogen —
 * auch in Graustufen über Strich und Helligkeit unterscheidbar.
 */
const GAP_PT = 10
const Y_GUTTER_PT = 46
const HEIGHT_PT = 150
const TITLE_PT = 24
const PLOT_PAD_PT = 6
const X_LABEL_PT = 12
const LEGEND_PT = 14

const WITHOUT_COLOR = '#94a3b8'
const WITH_COLOR = CHART_COLORS.series

/** 1, 2, 2,5, 5 × 10^k — die nächste runde Schrittweite für etwa vier Teilungen. */
export function outlookAxis(maxEur: number): { max: number; step: number } {
  const raw = Math.max(maxEur, 1) / 4
  const exp = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find((m) => m * exp >= raw)! * exp
  return { max: Math.ceil(maxEur / step) * step || step, step }
}

const muted = { ...label(false), color: PDF_COLORS.textMuted }

export function OutlookChart({ panels }: { panels: OutlookChartPanel[] }) {
  const values = panels.flatMap((p) => [...p.withoutEur, ...p.withEur])
  const axis = outlookAxis(Math.max(...values, 0))
  const panelWidth =
    (PDF_CONTENT_WIDTH_PT - Y_GUTTER_PT - GAP_PT * (panels.length - 1)) / panels.length
  const top = TITLE_PT + PLOT_PAD_PT
  const bottom = HEIGHT_PT - X_LABEL_PT
  const y = (eur: number) => bottom - (Math.max(eur, 0) / axis.max) * (bottom - top)
  const ticks = Array.from(
    { length: Math.round(axis.max / axis.step) + 1 },
    (_, i) => i * axis.step,
  )
  const years = panels[0]?.withoutEur.length ?? 0
  const left = (i: number) => Y_GUTTER_PT + i * (panelWidth + GAP_PT)
  const x = (i: number, year: number) =>
    left(i) + PLOT_PAD_PT + (years <= 1 ? 0 : (year / (years - 1)) * (panelWidth - 2 * PLOT_PAD_PT))
  const points = (i: number, series: number[]) =>
    series.map((v, year) => `${x(i, year)},${y(v)}`).join(' ')

  return (
    <View wrap={false} style={{ width: PDF_CONTENT_WIDTH_PT }}>
      <View style={{ width: PDF_CONTENT_WIDTH_PT, height: HEIGHT_PT, position: 'relative' }}>
        <Svg
          width={PDF_CONTENT_WIDTH_PT}
          height={HEIGHT_PT}
          style={{ position: 'absolute', top: 0, left: 0 }}
        >
          {panels.map((panel, i) =>
            panel.highlighted ? (
              <Rect
                key={`bg-${panel.key}`}
                x={left(i)}
                y={0}
                width={panelWidth}
                height={bottom}
                fill={PDF_COLORS.accentSubtle}
                stroke={CHART_COLORS.seriesSoft}
                strokeWidth={0.6}
              />
            ) : null,
          )}
          {panels.map((panel, i) =>
            ticks.map((tick) => (
              <Line
                key={`grid-${panel.key}-${tick}`}
                x1={left(i)}
                y1={y(tick)}
                x2={left(i) + panelWidth}
                y2={y(tick)}
                stroke={tick === 0 ? PDF_COLORS.textMuted : PDF_COLORS.border}
                strokeWidth={0.5}
              />
            )),
          )}
          {panels.map((panel, i) => (
            <Polyline
              key={`without-${panel.key}`}
              points={points(i, panel.withoutEur)}
              stroke={WITHOUT_COLOR}
              strokeWidth={1.4}
              strokeDasharray="4 2"
              fill="none"
            />
          ))}
          {panels.map((panel, i) => (
            <Polyline
              key={`with-${panel.key}`}
              points={points(i, panel.withEur)}
              stroke={WITH_COLOR}
              strokeWidth={panel.highlighted ? 2 : 1.6}
              fill="none"
            />
          ))}
        </Svg>
        {ticks.map((tick) => (
          <Text
            key={`tick-${tick}`}
            style={[
              muted,
              {
                position: 'absolute',
                top: y(tick) - LINE_PT / 2,
                left: 0,
                width: Y_GUTTER_PT - 4,
                textAlign: 'right',
              },
            ]}
          >
            {formatEur(tick)}
          </Text>
        ))}
        {panels.map((panel, i) => (
          <View
            key={`title-${panel.key}`}
            style={{ position: 'absolute', top: 3, left: left(i) + PLOT_PAD_PT }}
          >
            <Text
              style={{
                ...label(true),
                color: panel.highlighted ? PDF_COLORS.accent : PDF_COLORS.ink,
              }}
            >
              {panel.title}
            </Text>
            <Text style={muted}>{panel.subtitle}</Text>
          </View>
        ))}
        {panels.map((panel, i) => (
          <View
            key={`years-${panel.key}`}
            style={{
              position: 'absolute',
              top: bottom + 2,
              left: left(i),
              width: panelWidth,
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}
          >
            <Text style={muted}>Jahr 1</Text>
            <Text style={muted}>Jahr {years}</Text>
          </View>
        ))}
      </View>
      <View
        style={{ flexDirection: 'row', height: LEGEND_PT, marginTop: 4, marginLeft: Y_GUTTER_PT }}
      >
        <Svg width={18} height={LEGEND_PT}>
          <Line
            x1={0}
            y1={LEGEND_PT / 2}
            x2={18}
            y2={LEGEND_PT / 2}
            stroke={WITHOUT_COLOR}
            strokeWidth={1.4}
            strokeDasharray="4 2"
          />
        </Svg>
        <Text style={[muted, { marginLeft: 4, marginRight: 14 }]}>Ohne Maßnahmen</Text>
        <Svg width={18} height={LEGEND_PT}>
          <Line
            x1={0}
            y1={LEGEND_PT / 2}
            x2={18}
            y2={LEGEND_PT / 2}
            stroke={WITH_COLOR}
            strokeWidth={1.8}
          />
        </Svg>
        <Text style={[muted, { marginLeft: 4 }]}>Mit Maßnahmen</Text>
      </View>
    </View>
  )
}
