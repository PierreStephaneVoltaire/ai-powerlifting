import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg'
import { useThemeColors } from '@/theme/colors'
import { SurfaceCard } from '@/ui/surface-card'
import type { NativeChartProps, NativeChartPoint } from '@/ui/native-chart-types'

const CHART_WIDTH = 320
const PLOT_LEFT = 36
const PLOT_RIGHT = 8
const PLOT_TOP = 12
const PLOT_BOTTOM = 24

function buildScale(points: NativeChartPoint[], referenceLines: NativeChartProps['referenceLines']) {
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

function Legend({ points, showLegend, colors }: { points: NativeChartPoint[]; showLegend: boolean; colors: ReturnType<typeof useThemeColors> }) {
  const series = useMemo(() => {
    const seen = new Map<string, string>()
    for (const point of points) {
      const key = point.color ?? 'default'
      if (!seen.has(key)) seen.set(key, point.color ?? '')
    }
    return [...seen.entries()]
  }, [points])
  if (!showLegend || series.length < 2) return null
  return (
    <View style={styles.legend}>
      {series.map(([key, color]) => (
        <View key={key} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: color || colors.accent }]} />
          <Text style={{ color: colors.textMuted, fontSize: 11 }}>{key === 'default' ? '' : key}</Text>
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
}: NativeChartProps) {
  const colors = useThemeColors()
  const seriesColor = color ?? colors.accent
  const plotHeight = Math.max(60, height - PLOT_TOP - PLOT_BOTTOM - 8)
  const scale = useMemo(() => buildScale(data, referenceLines), [data, referenceLines])
  const { min, max } = scale
  const plotWidth = CHART_WIDTH - PLOT_LEFT - PLOT_RIGHT
  const bodyHeight = PLOT_TOP + plotHeight + PLOT_BOTTOM

  const renderPlot = () => {
    if (data.length === 0) {
      return (
        <SvgText x={CHART_WIDTH / 2} y={bodyHeight / 2} fill={colors.textMuted} fontSize={12} textAnchor="middle">
          {'—'}
        </SvgText>
      )
    }
    if (type === 'bar') {
      const slot = plotWidth / Math.max(data.length, 1)
      const barWidth = Math.min(26, slot * 0.62)
      const baseline = yFor(Math.max(min, 0), min, max, plotHeight)
      return data.map((point, index) => {
        const centerX = PLOT_LEFT + slot * index + slot / 2
        const topY = yFor(point.y, min, max, plotHeight)
        const barHeight = Math.max(2, baseline - topY)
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
      const total = data.reduce((sum, point) => sum + Math.max(point.y, 0), 0)
      if (total <= 0) return null
      const cx = CHART_WIDTH / 2
      const cy = bodyHeight / 2
      const outer = Math.min(CHART_WIDTH, bodyHeight) / 2 - 8
      const inner = outer * (innerRadius ?? 0.55)
      let angle = -Math.PI / 2
      const palette = [seriesColor, '#f59e0b', '#6366f1', '#3b82f6', '#f97316', '#ef4444', '#22c55e', '#94a3b8']
      return data.map((point, index) => {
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
            fill={point.color ?? palette[index % palette.length]}
            stroke={colors.bgSurface}
            strokeWidth={1}
          />
        )
      })
    }
    if (type === 'point') {
      return data.map((point, index) => {
        const cx = xFor(index, data.length, plotWidth)
        const cy = yFor(point.y, min, max, plotHeight)
        const size = 4
        if (pointStyle === 'square') {
          return <Rect key={`pt-${index}`} x={cx - size} y={cy - size} width={size * 2} height={size * 2} fill={point.color ?? seriesColor} />
        }
        if (pointStyle === 'diamond') {
          return (
            <Path
              key={`pt-${index}`}
              d={`M ${cx} ${cy - size - 1} L ${cx + size + 1} ${cy} L ${cx} ${cy + size + 1} L ${cx - size - 1} ${cy} Z`}
              fill={point.color ?? seriesColor}
            />
          )
        }
        return <Circle key={`pt-${index}`} cx={cx} cy={cy} r={size} fill={point.color ?? seriesColor} />
      })
    }
    const path = linePath(data, min, max, plotWidth, plotHeight)
    const baselineY = yFor(Math.max(min, 0), min, max, plotHeight)
    const areaPath = data.length > 1
      ? `${path} L ${xFor(data.length - 1, data.length, plotWidth).toFixed(2)} ${baselineY.toFixed(2)} L ${xFor(0, data.length, plotWidth).toFixed(2)} ${baselineY.toFixed(2)} Z`
      : ''
    return (
      <>
        {type === 'area' && areaPath ? <Path d={areaPath} fill={seriesColor} opacity={0.18} /> : null}
        <Path d={path} stroke={seriesColor} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        {type === 'line'
          ? data.map((point, index) => {
              const cx = xFor(index, data.length, plotWidth)
              const cy = yFor(point.y, min, max, plotHeight)
              return <Circle key={`lp-${index}`} cx={cx} cy={cy} r={3} fill={seriesColor} />
            })
          : null}
      </>
    )
  }

  const gridElements = showGrid
    ? [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
        const y = PLOT_TOP + ratio * plotHeight
        return (
          <Line key={`grid-${ratio}`} x1={PLOT_LEFT} y1={y} x2={CHART_WIDTH - PLOT_RIGHT} y2={y} stroke={colors.borderSubtle} strokeWidth={1} strokeDasharray="3 4" />
        )
      })
    : null

  const gridLabels = showGrid
    ? [0, 0.5, 1].map((ratio) => {
        const y = PLOT_TOP + ratio * plotHeight
        const value = max - ratio * (max - min)
        return (
          <SvgText key={`gl-${ratio}`} x={4} y={y + 3} fill={colors.textMuted} fontSize={9}>{formatTick(value)}</SvgText>
        )
      })
    : null

  const chartBody = (
    <View testID={testID} style={styles.frame}>
      <Svg width="100%" height={bodyHeight} viewBox={`0 0 ${CHART_WIDTH} ${bodyHeight}`}>
        {gridElements}
        {gridLabels}
        {renderPlot()}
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
        <Line x1={PLOT_LEFT} y1={bodyHeight - PLOT_BOTTOM} x2={CHART_WIDTH - PLOT_RIGHT} y2={bodyHeight - PLOT_BOTTOM} stroke={colors.borderSubtle} strokeWidth={1} />
      </Svg>
      <View style={styles.xLabels}>
        {data.slice(0, 6).map((point, index) => (
          <Text key={`xl-${index}`} style={{ color: colors.textMuted, fontSize: 9 }} numberOfLines={1}>
            {String(point.x)}
          </Text>
        ))}
      </View>
    </View>
  )

  if (!title) {
    return (
      <View>
        {chartBody}
        <Legend points={data} showLegend={showLegend} colors={colors} />
      </View>
    )
  }
  return (
    <SurfaceCard testID={testID ? `${testID}-card` : undefined}>
      <View style={styles.titleRow}>
        <View style={[styles.titleBar, { backgroundColor: seriesColor }]} />
        <Text style={[styles.titleText, { color: colors.textPrimary }]} numberOfLines={1}>{title}</Text>
      </View>
      {chartBody}
      <Legend points={data} showLegend={showLegend} colors={colors} />
    </SurfaceCard>
  )
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
  },
  xLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: PLOT_LEFT,
    marginTop: 2,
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  titleBar: {
    width: 4,
    height: 16,
    borderRadius: 2,
  },
  titleText: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
})
