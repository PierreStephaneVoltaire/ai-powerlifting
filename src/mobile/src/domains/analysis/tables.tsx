import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useWeightUnit } from '@/domains/settings'
import { toDisplayWeight } from '@/lib/units'
import { t } from '@/i18n/strings'
import { DASH, formatDateLabel, formatNumber, titleCase } from './format'
import { Card, CardTitle, Muted } from './ui'
import type { WeeklyAnalysis } from './types'

function TableHeader({ columns }: { columns: { label: string; flex?: boolean }[] }) {
  const colors = useThemeColors()
  return (
    <View style={[styles.tableHeader, { borderBottomColor: colors.borderSubtle }]}>
      {columns.map((column, index) => (
        <Text
          key={`${column.label}-${index}`}
          style={[
            styles.headerCell,
            column.flex ? styles.cellFlex : null,
            { color: colors.textMuted },
          ]}
        >
          {column.label}
        </Text>
      ))}
    </View>
  )
}

function TableRow({ cells }: { cells: { value: string; flex?: boolean; color?: string }[] }) {
  const colors = useThemeColors()
  return (
    <View style={styles.tableRow}>
      {cells.map((cell, index) => (
        <Text
          key={`${cell.value}-${index}`}
          style={[
            styles.cell,
            cell.flex ? styles.cellFlex : null,
            { color: cell.color ?? colors.textPrimary },
            tabularNums,
          ]}
          numberOfLines={cell.flex ? 1 : undefined}
        >
          {cell.value}
        </Text>
      ))}
    </View>
  )
}

export function WeeklyE1rmTable({ data }: { data: WeeklyAnalysis }) {
  const { unit } = useWeightUnit()
  const e1rm = data.e1rm
  if (!e1rm || e1rm.weekly.length === 0) return null
  return (
    <Card testID="analysis-weekly-e1rm-table">
      <CardTitle>{t('analysis.weeklyE1rm')}</CardTitle>
      <Muted>{`${t('analysis.rpeTable', { table: e1rm.rpe_table })} · ${unit}`}</Muted>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.tableMinWidth}>
          <TableHeader
            columns={[
              { label: 'W', flex: true },
              { label: `SQ (${unit})` },
              { label: `BP (${unit})` },
              { label: `DL (${unit})` },
            ]}
          />
          {e1rm.weekly.map((row) => (
            <TableRow
              key={`${row.week}-${row.date}`}
              cells={[
                { value: `W${row.week}`, flex: true },
                { value: row.squat != null ? formatNumber(toDisplayWeight(row.squat, unit), 1) : DASH },
                { value: row.bench != null ? formatNumber(toDisplayWeight(row.bench, unit), 1) : DASH },
                { value: row.deadlift != null ? formatNumber(toDisplayWeight(row.deadlift, unit), 1) : DASH },
              ]}
            />
          ))}
        </View>
      </ScrollView>
    </Card>
  )
}

export function ExerciseStatsTable({ data }: { data: WeeklyAnalysis }) {
  const { unit } = useWeightUnit()
  if (!data.exercise_stats || Object.keys(data.exercise_stats).length === 0) return null
  const entries = Object.entries(data.exercise_stats)
  return (
    <Card testID="analysis-exercise-stats-table">
      <CardTitle>{t('analysis.rawData')}</CardTitle>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.tableMinWidth}>
          <TableHeader
            columns={[
              { label: t('analysis.exercise'), flex: true },
              { label: t('analysis.sets') },
              { label: `${t('analysis.volume')} (${unit})` },
              { label: `${t('analysis.max')} (${unit})` },
            ]}
          />
          {entries.map(([name, stats]) => (
            <TableRow
              key={name}
              cells={[
                { value: name, flex: true },
                { value: String(stats.total_sets) },
                { value: formatNumber(toDisplayWeight(stats.total_volume, unit), 0) },
                { value: formatNumber(toDisplayWeight(stats.max_kg, unit), 1) },
              ]}
            />
          ))}
        </View>
      </ScrollView>
    </Card>
  )
}

export function LiftsTable({ data }: { data: WeeklyAnalysis }) {
  const { unit } = useWeightUnit()
  const liftNames = Object.keys(data.lifts ?? {})
  if (liftNames.length === 0) return null
  return (
    <Card testID="analysis-lifts-table">
      <CardTitle>{t('analysis.liftProgression')}</CardTitle>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.tableWideMinWidth}>
          <TableHeader
            columns={[
              { label: t('analysis.exercise'), flex: true },
              { label: `${t('analysis.progression')} (${unit}/wk)` },
              { label: t('analysis.trendFit') },
              { label: t('analysis.volumeChange') },
              { label: t('analysis.intensityChange') },
              { label: t('analysis.failedSets') },
              { label: t('analysis.rpeTrend') },
            ]}
          />
          {liftNames.map((name) => {
            const lift = data.lifts[name]
            return (
              <TableRow
                key={name}
                cells={[
                  { value: name, flex: true },
                  {
                    value: lift.progression_rate_kg_per_week != null
                      ? formatNumber(toDisplayWeight(lift.progression_rate_kg_per_week, unit), 2)
                      : DASH,
                  },
                  { value: (lift.fit_quality ?? lift.r_squared ?? lift.r2) != null ? `${formatNumber((lift.fit_quality ?? lift.r_squared ?? lift.r2)! * 100, 0)}%` : DASH },
                  {
                    value: lift.volume_change_pct != null ? `${formatNumber(lift.volume_change_pct, 1)}%` : DASH,
                  },
                  {
                    value: lift.intensity_change_pct != null ? `${formatNumber(lift.intensity_change_pct, 1)}%` : DASH,
                  },
                  { value: lift.failed_sets != null ? String(lift.failed_sets) : DASH },
                  { value: lift.rpe_trend ? titleCase(lift.rpe_trend) : DASH },
                ]}
              />
            )
          })}
        </View>
      </ScrollView>
    </Card>
  )
}

export function MonotonyStrainTable({ data }: { data: WeeklyAnalysis }) {
  const rows = data.monotony_strain?.weekly ?? []
  if (rows.length === 0) return null
  return (
    <Card testID="analysis-monotony-table">
      <CardTitle>{t('analysis.monotonyStrain')}</CardTitle>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.tableMinWidth}>
          <TableHeader
            columns={[
              { label: t('analysis.week'), flex: true },
              { label: t('analysis.monotony') },
              { label: t('analysis.strain') },
            ]}
          />
          {rows.map((row) => (
            <TableRow
              key={row.week_start}
              cells={[
                { value: formatDateLabel(row.week_start), flex: true },
                { value: row.monotony != null ? formatNumber(row.monotony, 2) : DASH },
                { value: row.strain != null ? formatNumber(row.strain, 1) : DASH },
              ]}
            />
          ))}
        </View>
      </ScrollView>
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
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.tableWideMinWidth}>
          <TableHeader
            columns={[
              { label: t('analysis.lift'), flex: true },
              { label: t('analysis.sets') },
              { label: t('analysis.mainSets') },
              { label: t('analysis.frequency') },
              { label: `${t('analysis.volume')} (${unit})` },
            ]}
          />
          {names.map((name) => {
            const details = perLift[name]
            return (
              <View key={name}>
                <TableRow cells={[
                  { value: titleCase(name), flex: true },
                  { value: String(details.sets) },
                  { value: String(details.raw_sets) },
                  { value: `${formatNumber(details.frequency, 1)}/wk` },
                  { value: formatNumber(toDisplayWeight(details.volume, unit), 0) },
                ]} />
                <Muted>{t('analysis.exposureFrequency')}: {formatNumber(details.exposure_frequency, 1)}/wk</Muted>
                {(details.accessories ?? []).map(accessory => (
                  <Muted key={accessory.name}>{accessory.name} · {t('analysis.transfer')}: {formatNumber(accessory.transfer, 2)} · {accessory.sets} {t('analysis.sets')} · {t('analysis.weightedSets')}: {formatNumber(accessory.weighted_sets, 1)} · {formatNumber(toDisplayWeight(accessory.volume, unit), 0)} {unit}</Muted>
                ))}
              </View>
            )
          })}
        </View>
      </ScrollView>
    </Card>
  )
}

const styles = StyleSheet.create({
  tableHeader: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerCell: {
    width: 58,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'right',
  },
  tableRow: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 5,
    alignItems: 'center',
  },
  cell: {
    width: 58,
    fontSize: 12,
    textAlign: 'right',
  },
  cellFlex: {
    flex: 1,
    width: undefined,
    textAlign: 'left',
  },
  tableMinWidth: {
    minWidth: 300,
  },
  tableWideMinWidth: {
    minWidth: 460,
  },
})
