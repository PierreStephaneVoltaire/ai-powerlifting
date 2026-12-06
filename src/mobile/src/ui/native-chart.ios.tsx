import { Host } from '@expo/ui'
import { Chart, type ChartDataPoint, type ChartType, type PointStyle } from '@expo/ui/swift-ui'
import { StyleSheet, Text, View } from 'react-native'
import { useThemeColors } from '@/theme/colors'
import { SurfaceCard } from '@/ui/surface-card'
import type { NativeChartProps } from '@/ui/native-chart-types'

const SWIFT_TYPE_BY_NATIVE: Record<NonNullable<NativeChartProps['type']>, ChartType> = {
  line: 'line',
  area: 'area',
  bar: 'bar',
  pie: 'pie',
  point: 'point',
}

const SWIFT_POINT_STYLE: Record<NonNullable<NativeChartProps['pointStyle']>, PointStyle> = {
  circle: 'circle',
  square: 'square',
  diamond: 'diamond',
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
  pointStyle,
}: NativeChartProps) {
  const colors = useThemeColors()
  const seriesColor = color ?? colors.accent
  const chartData: ChartDataPoint[] = data.map((point) => ({
    x: point.x,
    y: point.y,
    ...(point.color ? { color: point.color } : {}),
  }))
  const ruleData: ChartDataPoint[] = (referenceLines ?? []).map((line) => ({
    x: line.label ?? 'ref',
    y: line.value,
    ...(line.color ? { color: line.color } : {}),
  }))
  const chart = (
    <View testID={testID} style={[styles.chartFrame, { height }]}>
      <Host>
        <Chart
          type={SWIFT_TYPE_BY_NATIVE[type]}
          data={chartData}
          showGrid={showGrid}
          showLegend={showLegend}
          animate={false}
          {...(ruleData.length > 0 ? { referenceLines: ruleData } : {})}
          {...(type === 'line' || type === 'area'
            ? { lineStyle: { color: seriesColor, ...(pointStyle ? { pointStyle: SWIFT_POINT_STYLE[pointStyle] } : {}) } }
            : {})}
          {...(type === 'area' ? { areaStyle: { color: seriesColor } } : {})}
          {...(type === 'bar' ? { barStyle: { cornerRadius: 6 } } : {})}
          {...(type === 'pie' ? { pieStyle: { innerRadius: innerRadius ?? 0.55, angularInset: 1 } } : {})}
          {...(type === 'point' && pointStyle
            ? { pointStyle: { pointStyle: SWIFT_POINT_STYLE[pointStyle], pointSize: 8 } }
            : {})}
          {...(ruleData.length > 0
            ? { ruleStyle: { color: referenceLines?.[0]?.color ?? colors.textMuted, lineWidth: 1.5, dashArray: referenceLines?.[0]?.dashed ? [5, 5] : [] } }
            : {})}
        />
      </Host>
    </View>
  )
  if (!title) return chart
  return (
    <SurfaceCard testID={testID ? `${testID}-card` : undefined}>
      <View style={styles.titleRow}>
        <View style={[styles.titleBar, { backgroundColor: seriesColor }]} />
        <Text style={[styles.titleText, { color: colors.textPrimary }]} numberOfLines={1}>{title}</Text>
      </View>
      {chart}
    </SurfaceCard>
  )
}

const styles = StyleSheet.create({
  chartFrame: {
    width: '100%',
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
  },
})
