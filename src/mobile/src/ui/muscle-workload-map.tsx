import type { MuscleGroup } from '@powerlifting/types'
import { Host } from '@expo/ui'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { useMemo, useState } from 'react'
import { StyleSheet, Text, useColorScheme, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import {
  BODY_BACK_PATHS,
  BODY_BACK_VIEWBOX,
  BODY_FRONT_PATHS,
  BODY_FRONT_VIEWBOX,
  BODY_MUSCLES_ATTRIBUTION,
  MUSCLE_REGION_MAP,
} from '@/ui/body-muscle-paths'
import { SurfaceCard } from '@/ui/surface-card'

export type MuscleWorkloadView = 'front' | 'back'

const BAND_COLORS = ['#94a3b8', '#facc15', '#f97316', '#dc2626', '#7f1d1d'] as const

const BAND_LABEL_KEYS = [
  'analysis.workloadBandNone',
  'analysis.workloadBandLight',
  'analysis.workloadBandModerate',
  'analysis.workloadBandHeavy',
  'analysis.workloadBandVeryHeavy',
] as const

const ALL_MUSCLE_GROUPS = Object.keys(MUSCLE_REGION_MAP) as MuscleGroup[]

export interface MuscleWorkloadMapProps {
  setsPerWeek: Partial<Record<MuscleGroup, number>>
  analysisWeeks: number
  title?: string
  subtitle?: string
  testID?: string
}

function workloadBand(setsPerWeek: number): number {
  if (setsPerWeek <= 0) return 0
  if (setsPerWeek < 4) return 1
  if (setsPerWeek < 8) return 2
  if (setsPerWeek < 12) return 3
  return 4
}

export function MuscleWorkloadMap({ setsPerWeek, analysisWeeks, title, subtitle, testID = 'muscle-workload-map' }: MuscleWorkloadMapProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [view, setView] = useState<MuscleWorkloadView>('front')

  const bandByRegion = useMemo(() => {
    const regionBand = new Map<string, number>()
    for (const muscle of ALL_MUSCLE_GROUPS) {
      const band = workloadBand(setsPerWeek[muscle] ?? 0)
      if (band <= 0) continue
      for (const region of MUSCLE_REGION_MAP[muscle] ?? []) {
        const current = regionBand.get(region) ?? 0
        if (band > current) regionBand.set(region, band)
      }
    }
    return regionBand
  }, [setsPerWeek])

  const paths = view === 'front' ? BODY_FRONT_PATHS : BODY_BACK_PATHS
  const viewBox = view === 'front' ? BODY_FRONT_VIEWBOX : BODY_BACK_VIEWBOX
  const resolvedSubtitle = subtitle ?? t('analysis.workloadSubtitle', { weeks: analysisWeeks, s: analysisWeeks === 1 ? '' : 's' })

  return (
    <SurfaceCard testID={testID} style={styles.card}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{title ?? t('analysis.workloadTitle')}</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>{resolvedSubtitle}</Text>
      </View>
      <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
        <SegmentedControl
          testID={`${testID}-view-toggle`}
          values={[t('analysis.workloadFront'), t('analysis.workloadBack')]}
          selectedIndex={view === 'front' ? 0 : 1}
          tintColor={colors.accent}
          onChange={(event) => setView(event.nativeEvent.selectedSegmentIndex === 1 ? 'back' : 'front')}
        />
      </Host>
      <View style={[styles.body, { backgroundColor: colors.bgElevated }]}>
        <Svg viewBox={viewBox} style={styles.svg}>
          {paths.map((region) => {
            const band = bandByRegion.get(region.id) ?? 0
            const fill = band > 0 ? BAND_COLORS[band] : colors.bgElevated
            return (
              <Path
                key={region.id}
                testID={`${testID}-${region.id}`}
                d={region.path}
                fill={fill}
                stroke={band > 0 ? 'transparent' : colors.borderSubtle}
                strokeWidth={0.4}
              />
            )
          })}
        </Svg>
      </View>
      <View style={styles.legend}>
        {BAND_COLORS.map((color, index) => (
          <View key={color} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: color }]} />
            <Text style={[styles.legendLabel, { color: colors.textMuted }]} numberOfLines={1}>
              {t(BAND_LABEL_KEYS[index])}
            </Text>
          </View>
        ))}
      </View>
      <Text style={[styles.attribution, { color: colors.textMuted }]} numberOfLines={2}>
        {BODY_MUSCLES_ATTRIBUTION}
      </Text>
    </SurfaceCard>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  header: {
    gap: 2,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 12,
  },
  body: {
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  svg: {
    width: 175,
    height: 250,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendLabel: {
    fontSize: 11,
  },
  attribution: {
    fontSize: 9,
    lineHeight: 12,
  },
})
