import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import {
  normalizeChartSeries,
  type NativeChartPoint,
  type NativeChartProps,
} from '@/ui/native-chart-types'
import { SurfaceCard } from '@/ui/surface-card'

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const AXIS_TICK_COUNT = 4

function formatAxisLabel(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return value
  const month = Number(match[2])
  const day = Number(match[3])
  const monthLabel = MONTHS_SHORT[month - 1]
  if (!monthLabel || !Number.isFinite(day)) return value
  return `${monthLabel} ${day}`
}

function axisTicks<T>(series: T[]): T[] {
  if (series.length <= AXIS_TICK_COUNT) return series
  return Array.from({ length: AXIS_TICK_COUNT }, (_, index) =>
    series[Math.round((index * (series.length - 1)) / (AXIS_TICK_COUNT - 1))],
  ).filter((point): point is T => point !== undefined)
}

const CHART_WIDTH = 320
const PLOT_LEFT = 36
const PLOT_RIGHT = 8
const PLOT_TOP = 12
const PLOT_BOTTOM = 24

interface ChartScale {
  min: number
  max: number
}

function buildScale(points: NativeChartPoint[], referenceLines: NativeChartProps['referenceLines']): ChartScale {
  const values = points.map((point) => point.y)
  for (const line of referenceLines ?? []) values.push(line.value)
  if (values.length === 0) return { min: 0, max: 1 }
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (min === max) {
    min = min === 0 ? 0 : min - 1
    max = max + 1
  }
  const padding = (max - min) * 0.08
  min -= padding
  max += padding
  if (min > 0 && min < (max - min) * 0.5) min = 0
  return { min, max }
}

function xFor(index: number, count: number, plotWidth: number): number {
  if (count <= 1) return PLOT_LEFT + plotWidth / 2
  return PLOT_LEFT + (index / (count - 1)) * plotWidth
}

function yFor(value: number, min: number, max: number, plotHeight: number): number {
  const ratio = (value - min) / (max - min)
  return PLOT_TOP + (1 - ratio) * plotHeight
}

function formatTick(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1000) return `${Math.round(value)}`
  if (abs >= 100) return value.toFixed(0)
  if (abs >= 10) return value.toFixed(1)
  return value.toFixed(2)
}

function linePath(points: NativeChartPoint[], min: number, max: number, plotWidth: number, plotHeight: number): string {
  return points
    .map((point, index) => {
      const x = xFor(index, points.length, plotWidth)
      const y = yFor(point.y, min, max, plotHeight)
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`
    })
    .join(' ')
}

function linePathFor(points: NativeChartPoint[], count: number, min: number, max: number, plotWidth: number, plotHeight: number): string {
  return points
    .map((point, index) => {
      const x = xFor(index, count, plotWidth)
      const y = yFor(point.y, min, max, plotHeight)
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`
    })
    .join(' ')
}

interface LegendEntry {
  label: string
  color: string
}

function Legend({ entries, colors }: { entries: LegendEntry[]; colors: ReturnType<typeof useThemeColors> }) {
  if (entries.length < 2) return null
  return (
    <View style={styles.legend}>
      {entries.map((entry, index) => (
        <View key={`${entry.color}-${index}`} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: entry.color }]} />
          {entry.label ? (
            <Text style={[styles.legendText, { color: colors.textMuted }]} numberOfLines={1}>
              {entry.label}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  )
}

export function NativeChart({
  type = 'line',
  data,
  referenceLines,
  height = 180,
  color,
  title,
  testID,
  showLegend = false,
  showGrid = true,
  innerRadius,
  pointStyle = 'circle',
  series: seriesGroups,
}: NativeChartProps) {
  const colors = useThemeColors()
  const series = normalizeChartSeries(data)
  const seriesColor = color ?? colors.accent
  const plotHeight = Math.max(60, height - PLOT_TOP - PLOT_BOTTOM - 8)
  const multiSeries = (seriesGroups ?? []).filter(group => group.points.length > 0)
  const multiScale = multiSeries.length > 0
    ? (() => {
        const values = multiSeries.flatMap(group => group.points.map(point => point.y)).filter(value => Number.isFinite(value))
        if (values.length === 0) return { min: 0, max: 1 }
        const rawMin = Math.min(...values)
        const rawMax = Math.max(...values)
        const span = rawMax - rawMin
        const pad = span === 0 ? Math.max(1, Math.abs(rawMax) * 0.1) : span * 0.1
        return { min: rawMin - pad, max: rawMax + pad }
      })()
    : null
  const scale = buildScale(series, referenceLines)
  const { min, max } = scale
  const axisMin = multiScale ? multiScale.min : min
  const axisMax = multiScale ? multiScale.max : max
  const plotWidth = CHART_WIDTH - PLOT_LEFT - PLOT_RIGHT
  const bodyHeight = PLOT_TOP + plotHeight + PLOT_BOTTOM
  const baselineY = yFor(Math.max(axisMin, 0), axisMin, axisMax, plotHeight)
  const piePalette = [seriesColor, '#f59e0b', '#6366f1', '#3b82f6', '#f97316', '#ef4444', '#22c55e', '#94a3b8']

  const renderMultiSeries = () => {
    if (!multiScale || multiSeries.length === 0) return null
    const firstPoints = multiSeries[0].points
    return (
      <>
        {multiSeries.map(group => {
          const path = linePathFor(group.points, firstPoints.length, multiScale.min, multiScale.max, plotWidth, plotHeight)
          return (
            <Path
              key={`ms-${group.color}-${group.label ?? ''}`}
              d={path}
              stroke={group.color}
              strokeWidth={2}
              fill='none'
              strokeLinejoin='round'
              strokeLinecap='round'
            />
          )
        })}
      </>
    )
  }

  const legendEntries: LegendEntry[] = (() => {
    if (multiSeries.length > 0) {
      return multiSeries.map(group => ({ label: group.label ?? '', color: group.color }))
    }
    if (type === 'pie') {
      return series.map((point, index) => ({
        label: String(point.x),
        color: point.color ?? piePalette[index % piePalette.length],
      }))
    }
    const seen = new Map<string, string>()
    for (const point of series) {
      const entryColor = point.color ?? seriesColor
      if (!seen.has(entryColor)) seen.set(entryColor, String(point.x))
    }
    const entries = [...seen.entries()].map(([entryColor, label]) => ({ label, color: entryColor }))
    const distinctLabels = new Set(entries.map((entry) => entry.label)).size === entries.length
    return distinctLabels ? entries : entries.map((entry) => ({ ...entry, label: '' }))
  })()

  const renderPlot = () => {
    if (multiScale) return renderMultiSeries()

    if (series.length === 0) return null
    if (type === 'bar') {
      const slot = plotWidth / Math.max(series.length, 1)
      const barWidth = Math.min(26, slot * 0.62)
      return series.map((point, index) => {
        const centerX = PLOT_LEFT + slot * index + slot / 2
        const topY = yFor(point.y, min, max, plotHeight)
        const barHeight = Math.max(2, baselineY - topY)
        return (
          <Rect
            key={`bar-${index}`}
            x={centerX - barWidth / 2}
            y={topY}
            width={barWidth}
            height={barHeight}
            rx={4}
            fill={point.color ?? seriesColor}
          />
        )
      })
    }
    if (type === 'pie') {
      const total = series.reduce((sum, point) => sum + Math.max(point.y, 0), 0)
      if (total <= 0) return null
      const cx = CHART_WIDTH / 2
      const cy = bodyHeight / 2
      const outer = Math.min(CHART_WIDTH, bodyHeight) / 2 - 8
      const inner = outer * (innerRadius ?? 0.55)
      let angle = -Math.PI / 2
      return series.map((point, index) => {
        const sweep = (Math.max(point.y, 0) / total) * Math.PI * 2
        const start = angle
        const end = angle + sweep
        angle = end
        const largeArc = sweep > Math.PI ? 1 : 0
        const x1 = cx + outer * Math.cos(start)
        const y1 = cy + outer * Math.sin(start)
        const x2 = cx + outer * Math.cos(end)
        const y2 = cy + outer * Math.sin(end)
        const x3 = cx + inner * Math.cos(end)
        const y3 = cy + inner * Math.sin(end)
        const x4 = cx + inner * Math.cos(start)
        const y4 = cy + inner * Math.sin(start)
        return (
          <Path
            key={`slice-${index}`}
            d={`M ${x1} ${y1} A ${outer} ${outer} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 ${largeArc} 0 ${x4} ${y4} Z`}
            fill={point.color ?? piePalette[index % piePalette.length]}
            stroke={colors.bgSurface}
            strokeWidth={1}
          />
        )
      })
    }
    if (type === 'point') {
      const size = 4
      return series.map((point, index) => {
        const cx = xFor(index, series.length, plotWidth)
        const cy = yFor(point.y, min, max, plotHeight)
        const fill = point.color ?? seriesColor
        if (pointStyle === 'square') {
          return <Rect key={`pt-${index}`} x={cx - size} y={cy - size} width={size * 2} height={size * 2} fill={fill} />
        }
        if (pointStyle === 'diamond') {
          return (
            <Path
              key={`pt-${index}`}
              d={`M ${cx} ${cy - size - 1} L ${cx + size + 1} ${cy} L ${cx} ${cy + size + 1} L ${cx - size - 1} ${cy} Z`}
              fill={fill}
            />
          )
        }
        return <Circle key={`pt-${index}`} cx={cx} cy={cy} r={size} fill={fill} />
      })
    }
    const path = linePath(series, min, max, plotWidth, plotHeight)
    const areaPath =
      series.length > 1
        ? `${path} L ${xFor(series.length - 1, series.length, plotWidth).toFixed(2)} ${baselineY.toFixed(2)} L ${xFor(0, series.length, plotWidth).toFixed(2)} ${baselineY.toFixed(2)} Z`
        : ''
    return (
      <>
        {type === 'area' && areaPath ? <Path d={areaPath} fill={seriesColor} opacity={0.18} /> : null}
        <Path d={path} stroke={seriesColor} strokeWidth={2} fill='none' strokeLinejoin='round' strokeLinecap='round' />
        {type === 'line'
          ? series.map((point, index) => {
              const cx = xFor(index, series.length, plotWidth)
              const cy = yFor(point.y, min, max, plotHeight)
              return <Circle key={`lp-${index}`} cx={cx} cy={cy} r={3} fill={seriesColor} />
            })
          : null}
      </>
    )
  }

  const isCartesian = type !== 'pie'
  const ticks: number[] = [axisMax, (axisMax + axisMin) / 2, axisMin]
  const gridRatios = [0, 0.25, 0.5, 0.75, 1]

  const chartBody =
    series.length === 0 && !multiScale ? (
      <View style={[styles.frame, styles.emptyFrame, { height }]}>
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('common.empty')}</Text>
      </View>
    ) : (
      <View testID={testID} style={styles.frame}>
        <Svg width='100%' height={bodyHeight} viewBox={`0 0 ${CHART_WIDTH} ${bodyHeight}`}>
          {isCartesian && showGrid
            ? gridRatios.map((ratio) => {
                const y = PLOT_TOP + ratio * plotHeight
                return (
                  <Line
                    key={`grid-${ratio}`}
                    x1={PLOT_LEFT}
                    y1={y}
                    x2={CHART_WIDTH - PLOT_RIGHT}
                    y2={y}
                    stroke={colors.borderSubtle}
                    strokeWidth={1}
                    strokeDasharray='3 4'
                  />
                )
              })
            : null}
          {isCartesian ? (
            <>
              <Line
                x1={PLOT_LEFT}
                y1={baselineY}
                x2={CHART_WIDTH - PLOT_RIGHT}
                y2={baselineY}
                stroke={colors.borderSubtle}
                strokeWidth={1}
              />
              <Line
                x1={PLOT_LEFT}
                y1={PLOT_TOP}
                x2={PLOT_LEFT}
                y2={bodyHeight - PLOT_BOTTOM}
                stroke={colors.borderSubtle}
                strokeWidth={1}
              />
              {ticks.map((tick, index) => (
                <SvgText
                  key={`tick-${index}`}
                  x={PLOT_LEFT - 6}
                  y={yFor(tick, axisMin, axisMax, plotHeight) + 3}
                  fill={colors.textMuted}
                  fontSize={9}
                  textAnchor='end'
                >
                  {formatTick(tick)}
                </SvgText>
              ))}
              {(referenceLines ?? []).map((line, index) => {
                const y = yFor(line.value, min, max, plotHeight)
                return (
                  <Line
                    key={`ref-${index}`}
                    x1={PLOT_LEFT}
                    y1={y}
                    x2={CHART_WIDTH - PLOT_RIGHT}
                    y2={y}
                    stroke={line.color ?? colors.textMuted}
                    strokeWidth={1.5}
                    strokeDasharray={line.dashed ? '5 5' : undefined}
                  />
                )
              })}
            </>
          ) : null}
          {renderPlot()}
        </Svg>
        {isCartesian ? (
          <View style={styles.xLabels}>
            {axisTicks(multiSeries.length > 0 ? multiSeries[0].points : series).map((point, index) => (
              <Text key={`xl-${index}`} style={[styles.xLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {formatAxisLabel(String(point.x))}
              </Text>
            ))}
          </View>
        ) : null}
        {showLegend ? <Legend entries={legendEntries} colors={colors} /> : null}
      </View>
    )

  if (!title) return chartBody
  return (
    <SurfaceCard testID={testID ? `${testID}-card` : undefined}>
      <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
        {title}
      </Text>
      {chartBody}
    </SurfaceCard>
  )
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
  },
  emptyFrame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 13,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 10,
  },
  xLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: PLOT_LEFT,
    marginTop: 2,
  },
  xLabel: {
    fontSize: 9,
    flexShrink: 1,
    textAlign: 'center',
  },
  legend: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
    flexWrap: 'wrap',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
  },
})
