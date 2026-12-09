import { StyleSheet, Text, View } from 'react-native'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useWeightUnit } from '@/domains/settings'
import { toDisplayWeight } from '@/lib/units'
import { t } from '@/i18n/strings'
import { DASH, formatDateLabel, formatNumber, titleCase } from './format'
import { Card, CardTitle, Muted } from './ui'
import type { WeeklyAnalysis } from './types'

interface Stat {
  label: string
  value: string
}

function StatTile({ title, stats, notes }: { title: string; stats: Stat[]; notes?: string[] }) {
  const colors = useThemeColors()
  return (
    <View style={[styles.tile, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
      <Text style={[styles.tileTitle, { color: colors.textPrimary }]} numberOfLines={2}>{title}</Text>
      <View style={styles.statGrid}>
        {stats.map((stat, index) => (
          <View key={`${stat.label}-${index}`} style={styles.stat}>
            <Text style={[styles.statLabel, { color: colors.textMuted }]} numberOfLines={1}>{stat.label}</Text>
            <Text style={[styles.statValue, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>{stat.value}</Text>
          </View>
        ))}
      </View>
      {notes?.map(note => <Muted key={note}>{note}</Muted>)}
    </View>
  )
}

export function WeeklyE1rmTable({ data }: { data: WeeklyAnalysis }) {
  const { unit } = useWeightUnit()
  const e1rm = data.e1rm
  if (!e1rm || e1rm.weekly.length === 0) return null
  const show = (value: number | null | undefined) => (value != null ? formatNumber(toDisplayWeight(value, unit), 1) : DASH)
  return (
    <Card testID="analysis-weekly-e1rm-table">
      <CardTitle>{t('analysis.weeklyE1rm')}</CardTitle>
      <Muted>{`${t('analysis.rpeTable', { table: e1rm.rpe_table })} · ${unit}`}</Muted>
      {e1rm.weekly.map(row => (
        <StatTile
          key={`${row.week}-${row.date}`}
          title={`W${row.week}`}
          stats={[
            { label: `SQ (${unit})`, value: show(row.squat) },
            { label: `BP (${unit})`, value: show(row.bench) },
            { label: `DL (${unit})`, value: show(row.deadlift) },
          ]}
        />
      ))}
    </Card>
  )
}

export function ExerciseStatsTable({ data }: { data: WeeklyAnalysis }) {
  const { unit } = useWeightUnit()
  if (!data.exercise_stats || Object.keys(data.exercise_stats).length === 0) return null
  return (
    <Card testID="analysis-exercise-stats-table">
      <CardTitle>{t('analysis.rawData')}</CardTitle>
      {Object.entries(data.exercise_stats).map(([name, stats]) => (
        <StatTile
          key={name}
          title={name}
          stats={[
            { label: t('analysis.sets'), value: String(stats.total_sets) },
            { label: `${t('analysis.volume')} (${unit})`, value: formatNumber(toDisplayWeight(stats.total_volume, unit), 0) },
            { label: `${t('analysis.max')} (${unit})`, value: formatNumber(toDisplayWeight(stats.max_kg, unit), 1) },
          ]}
        />
      ))}
    </Card>
  )
}

export function LiftsTable({ data }: { data: WeeklyAnalysis }) {
  const { unit } = useWeightUnit()
  const liftNames = Object.keys(data.lifts ?? {})
  if (liftNames.length === 0) return null
  const percent = (value: number | null | undefined) => (value != null ? `${formatNumber(value, 1)}%` : DASH)
  return (
    <Card testID="analysis-lifts-table">
      <CardTitle>{t('analysis.liftProgression')}</CardTitle>
      {liftNames.map(name => {
        const lift = data.lifts[name]
        const fit = lift.fit_quality ?? lift.r_squared ?? lift.r2
        return (
          <StatTile
            key={name}
            title={name}
            stats={[
              {
                label: `${t('analysis.progression')} (${unit}/wk)`,
                value: lift.progression_rate_kg_per_week != null ? formatNumber(toDisplayWeight(lift.progression_rate_kg_per_week, unit), 2) : DASH,
              },
              { label: t('analysis.trendFit'), value: fit != null ? `${formatNumber(fit * 100, 0)}%` : DASH },
              { label: t('analysis.volumeChange'), value: percent(lift.volume_change_pct) },
              { label: t('analysis.intensityChange'), value: percent(lift.intensity_change_pct) },
              { label: t('analysis.failedSets'), value: lift.failed_sets != null ? String(lift.failed_sets) : DASH },
              { label: t('analysis.rpeTrend'), value: lift.rpe_trend ? titleCase(lift.rpe_trend) : DASH },
            ]}
          />
        )
      })}
    </Card>
  )
}

export function MonotonyStrainTable({ data }: { data: WeeklyAnalysis }) {
  const rows = data.monotony_strain?.weekly ?? []
  if (rows.length === 0) return null
  return (
    <Card testID="analysis-monotony-table">
      <CardTitle>{t('analysis.monotonyStrain')}</CardTitle>
      {rows.map(row => (
        <StatTile
          key={row.week_start}
          title={formatDateLabel(row.week_start)}
          stats={[
            { label: t('analysis.monotony'), value: row.monotony != null ? formatNumber(row.monotony, 2) : DASH },
            { label: t('analysis.strain'), value: row.strain != null ? formatNumber(row.strain, 1) : DASH },
          ]}
        />
      ))}
    </Card>
  )
}

export function PerLiftBreakdownTable({ data }: { data: WeeklyAnalysis }) {
  const { unit } = useWeightUnit()
  const perLift = data.per_lift ?? {}
  const names = Object.keys(perLift)
  if (names.length === 0) return null
  return (
    <Card testID="analysis-per-lift-table">
      <CardTitle>{t('analysis.perLift')}</CardTitle>
      {names.map(name => {
        const details = perLift[name]
        return (
          <StatTile
            key={name}
            title={titleCase(name)}
            stats={[
              { label: t('analysis.sets'), value: String(details.sets) },
              { label: t('analysis.mainSets'), value: String(details.raw_sets) },
              { label: t('analysis.frequency'), value: `${formatNumber(details.frequency, 1)}/wk` },
              { label: `${t('analysis.volume')} (${unit})`, value: formatNumber(toDisplayWeight(details.volume, unit), 0) },
              { label: t('analysis.exposureFrequency'), value: `${formatNumber(details.exposure_frequency, 1)}/wk` },
            ]}
            notes={(details.accessories ?? []).map(accessory => `${accessory.name} · ${t('analysis.transfer')}: ${formatNumber(accessory.transfer, 2)} · ${accessory.sets} ${t('analysis.sets')} · ${t('analysis.weightedSets')}: ${formatNumber(accessory.weighted_sets, 1)} · ${formatNumber(toDisplayWeight(accessory.volume, unit), 0)} ${unit}`)}
          />
        )
      })}
    </Card>
  )
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  tileTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 8,
  },
  stat: {
    width: '33.333%',
    paddingRight: 6,
    gap: 1,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 14,
    fontWeight: '700',
  },
})
