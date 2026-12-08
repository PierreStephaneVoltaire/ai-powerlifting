import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import { LiftPill } from '@/ui/lift-pill'
import { formatWeightNumber, formatWeightWithUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import type { BigThreeLift } from './model'

export interface BigThreeCardsProps {
  actuals: Record<BigThreeLift, number>
  e1rms: Record<BigThreeLift, number | null>
  targets: Record<BigThreeLift, number>
  onEdit: () => void
  editable: boolean
  testID?: string
}

export function BigThreeCards({
  actuals,
  e1rms,
  targets,
  onEdit,
  editable,
  testID = 'dashboard-big-three',
}: BigThreeCardsProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const tintFor = (lift: BigThreeLift): string =>
    lift === 'squat' ? colors.liftSquat : lift === 'bench' ? colors.liftBench : colors.liftDeadlift

  const actualTotal = actuals.squat + actuals.bench + actuals.deadlift
  const targetTotal = targets.squat + targets.bench + targets.deadlift

  return (
    <SurfaceCard testID={testID} style={styles.maxesCard}>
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
          const actual = actuals[lift] > 0 ? actuals[lift] : null
          const e1rm = e1rms[lift]
          const target = targets[lift]
          const displayedActual = actual ?? e1rm
          const ratio = target > 0 && displayedActual !== null ? Math.min(1, displayedActual / target) : 0
          const delta = displayedActual !== null && target > 0 ? displayedActual - target : null
          return (
            <View
              key={lift}
              testID={`dashboard-target-${lift}`}
              style={[styles.liftCard, { backgroundColor: colors.bgElevated }]}
            >
              <LiftPill lift={lift} compact />
              <Text style={[styles.actual, { color: tintFor(lift) }, tabularNums]} numberOfLines={1}>
                {displayedActual !== null ? formatWeightNumber(displayedActual, unit) : '--'}
              </Text>
              <Text style={[styles.target, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                {target > 0 ? `↑ ${formatWeightWithUnit(target, unit)}` : '--'}
              </Text>
              {e1rm !== null && actual !== null ? (
                <Text style={[styles.subStat, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                  {`e1RM ${formatWeightNumber(e1rm, unit)}`}
                </Text>
              ) : delta !== null ? (
                <Text
                  style={[
                    styles.delta,
                    { color: delta >= 0 ? colors.statusCompleted : colors.destructive },
                    tabularNums,
                  ]}
                  numberOfLines={1}
                >
                  {`${delta >= 0 ? '+' : '-'}${formatWeightNumber(Math.abs(delta), unit)}`}
                </Text>
              ) : (
                <View style={styles.delta} />
              )}
              <View style={[styles.track, { backgroundColor: colors.bgBase }]}>
                <View
                  style={[
                    styles.fill,
                    { backgroundColor: tintFor(lift), width: `${Math.round(ratio * 100)}%` },
                  ]}
                />
              </View>
            </View>
          )
        })}
      </View>

      <View style={[styles.totalRow, { borderTopColor: colors.borderSubtle }]}>
        <Text style={[styles.totalLabel, { color: colors.textSecondary }]}>{t('publicProfile.total')}</Text>
        <Text style={[styles.totalValue, { color: colors.textPrimary }, tabularNums]}>
          {actualTotal > 0 ? formatWeightWithUnit(actualTotal, unit) : '--'}
          <Text style={{ color: colors.textMuted, fontWeight: '500', fontSize: 12 }}>
            {` / ${targetTotal > 0 ? formatWeightWithUnit(targetTotal, unit) : '--'}`}
          </Text>
        </Text>
      </View>
    </SurfaceCard>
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
  const { unit } = useWeightUnit()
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
          {bodyweightKg !== null && bodyweightKg > 0 ? formatWeightWithUnit(bodyweightKg, unit) : '--'}
        </Text>
        <View style={styles.trendRow}>
          <AppIcon ios={trendIosIcon} android={trendAndroidIcon} size={12} color={trendColor} />
          <Text style={[styles.trendText, { color: trendColor }, tabularNums]} numberOfLines={1}>
            {trendDeltaKg === null
              ? t('dashboard.noEntries')
              : trendDirection === 'flat'
                ? t('dashboard.trendFlat')
                : `${trendDirection === 'up' ? '+' : '-'}${formatWeightWithUnit(trendDeltaKg, unit)}`}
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
  maxesCard: {
    padding: 14,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
    gap: 8,
  },
  liftCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 12,
    padding: 10,
    gap: 5,
  },
  actual: {
    fontSize: 19,
    fontWeight: '800',
  },
  target: {
    fontSize: 11,
    fontWeight: '600',
  },
  subStat: {
    fontSize: 10,
    fontWeight: '600',
    minHeight: 14,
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
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  totalValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 140,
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
    fontWeight: '600',
  },
})
