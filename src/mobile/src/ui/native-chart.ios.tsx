import { Host } from '@expo/ui'
import { Chart, type ChartDataPoint } from '@expo/ui/swift-ui'
import { StyleSheet, Text, useColorScheme, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { normalizeChartSeries, type NativeChartProps } from '@/ui/native-chart-types'
import { SurfaceCard } from '@/ui/surface-card'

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
  series,
}: NativeChartProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const seriesColor = color ?? colors.accent
  const chartData: ChartDataPoint[] = normalizeChartSeries(data).map((point) => ({
    x: point.x,
    y: point.y,
    ...(point.color ? { color: point.color } : {}),
  }))
  const ruleData: ChartDataPoint[] = (referenceLines ?? []).map((line) => ({
    x: 'ref',
    y: line.value,
    ...(line.color ? { color: line.color } : {}),
  }))
  const firstRule = referenceLines?.[0]
  const multiSeries = (series ?? []).filter((group) => group.points.length > 0)
  const multiBody =
    multiSeries.length === 0 ? null : (
      <View testID={testID} style={[styles.frame, { height }]}>
        <View style={[StyleSheet.absoluteFill, styles.overlay]}>
          {multiSeries.map((group, index) => (
            <Host
              key={`${group.color}-${index}`}
              colorScheme={colorScheme === 'dark' ? 'dark' : 'light'}
              style={[StyleSheet.absoluteFill, styles.overlay]}
            >
              <Chart
                type="line"
                data={group.points.map((point) => ({ x: point.x, y: point.y }))}
                showGrid={index === 0}
                showLegend={false}
                animate={false}
                lineStyle={{ color: group.color, width: 2 }}
              />
            </Host>
          ))}
        </View>
        {showLegend ? (
          <View style={styles.legendRow}>
            {multiSeries.map((group, index) => (
              <View key={`legend-${group.color}-${index}`} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: group.color }]} />
                <Text style={[styles.legendText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {group.label ?? ''}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    )
  const body = multiBody ??
    (chartData.length === 0 ? (
      <View style={[styles.frame, styles.emptyFrame, { height }]}>
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('common.empty')}</Text>
      </View>
    ) : (
      <View testID={testID} style={[styles.frame, { height }]}>
        <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} style={{ height }}>
          <Chart
            type={type}
            data={chartData}
            showGrid={showGrid}
            showLegend={showLegend}
            animate={false}
            {...(ruleData.length > 0 ? { referenceLines: ruleData } : {})}
            {...(type === 'line' || type === 'area'
              ? {
                  lineStyle: {
                    color: seriesColor,
                    ...(pointStyle ? { pointStyle } : {}),
                    pointSize: 8,
                  },
                }
              : {})}
            {...(type === 'area' ? { areaStyle: { color: seriesColor } } : {})}
            {...(type === 'bar' ? { barStyle: { cornerRadius: 6 } } : {})}
            {...(type === 'pie'
              ? { pieStyle: { innerRadius: innerRadius ?? 0.55, angularInset: 1 } }
              : {})}
            {...(type === 'point'
              ? { pointStyle: { pointStyle: pointStyle ?? 'circle', pointSize: 8 } }
              : {})}
            {...(ruleData.length > 0
              ? {
                  ruleStyle: {
                    color: firstRule?.color ?? colors.textMuted,
                    lineWidth: 1.5,
                    dashArray: firstRule?.dashed ? [5, 5] : [],
                  },
                }
              : {})}
          />
        </Host>
      </View>
    ))
  if (!title) return body
  return (
    <SurfaceCard testID={testID ? `${testID}-card` : undefined}>
      <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
        {title}
      </Text>
      {body}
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
  overlay: {
    overflow: 'hidden',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 6,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 10,
  },
})
