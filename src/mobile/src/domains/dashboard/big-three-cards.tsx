import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import { LiftPill } from '@/ui/lift-pill'
import { formatWeight, type BigThreeLift } from './model'

export interface BigThreeCardsProps {
  e1rms: Record<BigThreeLift, number | null>
  targets: Record<BigThreeLift, number>
  onEdit: () => void
  editable: boolean
  testID?: string
}

export function BigThreeCards({ e1rms, targets, onEdit, editable, testID = 'dashboard-big-three' }: BigThreeCardsProps) {
  const colors = useThemeColors()
  const tintFor = (lift: BigThreeLift): string =>
    lift === 'squat' ? colors.liftSquat : lift === 'bench' ? colors.liftBench : colors.liftDeadlift

  return (
    <View testID={testID}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>{t('dashboard.targets')}</Text>
        {editable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.edit')}
            testID="dashboard-edit-target-maxes"
            onPress={onEdit}
            style={({ pressed }) => [styles.editButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppIcon ios="slider.horizontal.3" android="tune" size={14} color={colors.accent} />
            <Text style={[styles.editText, { color: colors.accent }]}>{t('common.edit')}</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.row}>
        {(['squat', 'bench', 'deadlift'] as const).map((lift) => {
          const actual = e1rms[lift]
          const target = targets[lift]
          const ratio = target > 0 && actual !== null ? Math.min(1, actual / target) : 0
          const delta = actual !== null && target > 0 ? actual - target : null
          return (
            <SurfaceCard key={lift} testID={`dashboard-target-${lift}`} style={styles.liftCard}>
              <LiftPill lift={lift} compact />
              <Text style={[styles.actual, { color: tintFor(lift) }, tabularNums]} numberOfLines={1}>
                {actual !== null ? formatWeight(actual) : '--'}
              </Text>
              <Text style={[styles.target, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                {target > 0 ? `${formatWeight(target)} kg` : '--'}
              </Text>
              {delta !== null ? (
                <Text
                  style={[
                    styles.delta,
                    { color: delta >= 0 ? colors.statusCompleted : colors.destructive },
                    tabularNums,
                  ]}
                  numberOfLines={1}
                >
                  {`${delta >= 0 ? '+' : '-'}${formatWeight(Math.abs(delta))}`}
                </Text>
              ) : (
                <View style={styles.delta} />
              )}
              <View style={[styles.track, { backgroundColor: colors.bgElevated }]}>
                <View
                  style={[
                    styles.fill,
                    { backgroundColor: tintFor(lift), width: `${Math.round(ratio * 100)}%` },
                  ]}
                />
              </View>
            </SurfaceCard>
          )
        })}
      </View>
    </View>
  )
}

export interface KpiStripProps {
  fatigueIndex: number | null
  readinessLabel: string
  bodyweightKg: number | null
  trendDeltaKg: number | null
  trendDirection: 'up' | 'down' | 'flat'
  dots: number | null
  ipfGl: number | null
  testID?: string
}

export function KpiStrip({
  fatigueIndex,
  readinessLabel,
  bodyweightKg,
  trendDeltaKg,
  trendDirection,
  dots,
  ipfGl,
  testID = 'dashboard-kpi-strip',
}: KpiStripProps) {
  const colors = useThemeColors()
  const fatigueColor =
    fatigueIndex === null
      ? colors.textMuted
      : fatigueIndex >= 0.65
        ? colors.fatigueHigh
        : fatigueIndex >= 0.4
          ? colors.fatigueMid
          : colors.fatigueLow
  const trendColor =
    trendDirection === 'up' ? colors.statusCompleted : trendDirection === 'down' ? colors.destructive : colors.textMuted
  const trendAndroidIcon =
    trendDirection === 'up' ? 'arrow_upward' : trendDirection === 'down' ? 'arrow_downward' : 'trending_flat'
  const trendIosIcon =
    trendDirection === 'up' ? 'arrow.up' : trendDirection === 'down' ? 'arrow.down' : 'arrow.right'

  return (
    <View testID={testID} style={styles.kpiGrid}>
      <SurfaceCard style={styles.kpiCard} testID="dashboard-kpi-fatigue">
        <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('dashboard.fatigueState')}</Text>
        <Text style={[styles.kpiValue, { color: fatigueColor }, tabularNums]} numberOfLines={1}>
          {fatigueIndex !== null ? `${Math.round(fatigueIndex * 100)}%` : '--'}
        </Text>
        <View style={[styles.fatiguePill, { backgroundColor: `${fatigueColor}22` }]}>
          <Text style={[styles.fatiguePillText, { color: fatigueColor }]} numberOfLines={1}>
            {readinessLabel}
          </Text>
        </View>
      </SurfaceCard>
      <SurfaceCard style={styles.kpiCard} testID="dashboard-kpi-bodyweight">
        <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('dashboard.bodyweight')}</Text>
        <Text style={[styles.kpiValue, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
          {bodyweightKg !== null && bodyweightKg > 0 ? `${formatWeight(bodyweightKg)} kg` : '--'}
        </Text>
        <View style={styles.trendRow}>
          <AppIcon ios={trendIosIcon} android={trendAndroidIcon} size={12} color={trendColor} />
          <Text style={[styles.trendText, { color: trendColor }, tabularNums]} numberOfLines={1}>
            {trendDeltaKg === null
              ? t('dashboard.noEntries')
              : trendDirection === 'flat'
                ? t('dashboard.trendFlat')
                : t(trendDirection === 'up' ? 'dashboard.trendUp' : 'dashboard.trendDown', {
                    delta: formatWeight(trendDeltaKg),
                  })}
          </Text>
        </View>
      </SurfaceCard>
      <SurfaceCard style={styles.kpiCard} testID="dashboard-kpi-dots">
        <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>DOTS</Text>
        <Text style={[styles.kpiValue, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
          {dots !== null ? dots.toFixed(1) : '--'}
        </Text>
      </SurfaceCard>
      <SurfaceCard style={styles.kpiCard} testID="dashboard-kpi-ipf-gl">
        <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('dashboard.ipfGl')}</Text>
        <Text style={[styles.kpiValue, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
          {ipfGl !== null ? ipfGl.toFixed(1) : '--'}
        </Text>
      </SurfaceCard>
    </View>
  )
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  editText: {
    fontSize: 12,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  liftCard: {
    flex: 1,
    minWidth: 0,
    padding: 12,
    gap: 6,
  },
  actual: {
    fontSize: 20,
    fontWeight: '800',
  },
  target: {
    fontSize: 11,
    fontWeight: '600',
  },
  delta: {
    fontSize: 11,
    fontWeight: '700',
    minHeight: 14,
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 150,
    padding: 14,
    gap: 6,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '800',
  },
  fatiguePill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: '100%',
  },
  fatiguePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  trendText: {
    fontSize: 11,
    fontWeight: '700',
  },
})
