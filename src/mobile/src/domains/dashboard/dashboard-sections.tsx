import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import { LiftPill } from '@/ui/lift-pill'
import { NativeChart } from '@/ui/native-chart'
import { MuscleWorkloadMap } from '@/ui/muscle-workload-map'
import { CollapsibleSection } from '@/ui/collapsible-section'
import { formatSignedRate, formatWeight, type BigThreeLift } from './model'
import { formatWeightWithUnit, toDisplayWeight } from '@/lib/units'
import { SegmentedPicker, useWeightUnit } from '@/domains/settings'
import type { AthleteGoal, LiftProfile, MuscleGroup, Phase, UserCompetition } from '@powerlifting/types'
import type { RankingPercentileResult, WeeklyAnalysisPayload } from './api'

export interface SectionHeaderProps {
  title: string
  onEdit?: () => void
  meta?: string
}

export function SectionHeader({ title, onEdit, meta }: SectionHeaderProps) {
  const colors = useThemeColors()
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>{title}</Text>
      <View style={styles.sectionHeaderRight}>
        {meta ? (
          <Text style={[styles.sectionMeta, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
        {onEdit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.edit')}
            testID={`dashboard-section-edit-${title}`}
            onPress={onEdit}
            style={({ pressed }) => [styles.editButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppIcon ios="slider.horizontal.3" android="edit" size={13} color={colors.accent} />
            <Text style={[styles.editText, { color: colors.accent }]}>{t('common.edit')}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

export interface GoalsSectionProps {
  goals: AthleteGoal[]
}

export function GoalsSection({ goals }: GoalsSectionProps) {
  const colors = useThemeColors()
  if (goals.length === 0) return null
  return (
    <SurfaceCard testID="dashboard-goals">
      <SectionHeader title={t('dashboard.goals')} />
      {goals.map((goal) => (
        <View key={goal.id} testID={`dashboard-goal-${goal.id}`} style={styles.rowBetween}>
          <Text style={[styles.body, { color: colors.textPrimary }]} numberOfLines={1}>
            {goal.title}
          </Text>
          <Text style={[styles.meta, { color: colors.textMuted }]} numberOfLines={1}>
            {goal.priority}
            {goal.target_date ? ` · ${goal.target_date}` : ''}
          </Text>
        </View>
      ))}
    </SurfaceCard>
  )
}

export interface BodyweightSectionProps {
  latestWeightKg: number
  weightClassKg: number
  entries: { date: string; kg: number }[]
  onEdit: () => void
  editable: boolean
}

export function BodyweightSection({ latestWeightKg, weightClassKg, entries, onEdit, editable }: BodyweightSectionProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const classProgress = weightClassKg > 0 ? Math.min(100, (latestWeightKg / weightClassKg) * 100) : 0
  const recent = [...entries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
  const trendData = [...entries]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((entry) => ({ x: entry.date, y: toDisplayWeight(entry.kg, unit) }))
  const trendReference = weightClassKg > 0
    ? [{ value: toDisplayWeight(weightClassKg, unit), dashed: true, label: t('dashboard.weightClass') }]
    : undefined
  return (
    <SurfaceCard testID="dashboard-bodyweight">
      <SectionHeader title={t('dashboard.bodyweight')} onEdit={editable ? onEdit : undefined} />
      <Text style={[styles.bigNumber, { color: colors.textPrimary }, tabularNums]}>
        {formatWeightWithUnit(latestWeightKg, unit)}
      </Text>
      <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>
        {`${t('dashboard.weightClass')} ${weightClassKg > 0 ? formatWeightWithUnit(weightClassKg, unit) : '--'}`}
      </Text>
      <View style={[styles.track, { backgroundColor: colors.bgElevated }]}>
        <View style={[styles.fill, { width: `${classProgress}%`, backgroundColor: colors.accent }]} />
      </View>
      <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>
        {`${Math.round(classProgress)}% ${t('dashboard.toClassLimit')}`}
      </Text>
      {trendData.length >= 2 ? (
        <NativeChart
          type="area"
          data={trendData}
          height={160}
          color={colors.accent}
          referenceLines={trendReference}
          title={t('dashboard.trendTitle')}
          testID="dashboard-bodyweight-chart"
        />
      ) : null}
      {recent.length > 0 ? (
        <View style={styles.subBlock}>
          <Text style={[styles.subLabel, { color: colors.textSecondary }]}>{t('dashboard.recentEntries')}</Text>
          {recent.map((entry) => (
            <View key={entry.date} style={styles.rowBetween}>
              <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>{entry.date}</Text>
              <Text style={[styles.body, { color: colors.textPrimary }, tabularNums]}>{formatWeightWithUnit(entry.kg, unit)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </SurfaceCard>
  )
}

export interface UpcomingCompetitionsSectionProps {
  competitions: UserCompetition[]
  daysUntilDate: (dateStr: string) => number
  onOpenAll: () => void
}

export function UpcomingCompetitionsSection({
  competitions,
  daysUntilDate,
  onOpenAll,
}: UpcomingCompetitionsSectionProps) {
  const colors = useThemeColors()
  return (
    <SurfaceCard testID="dashboard-upcoming-competitions">
      <SectionHeader title={t('nav.competitions')} onEdit={onOpenAll} />
      {competitions.length === 0 ? (
        <Text style={[styles.body, { color: colors.textSecondary }]}>{t('common.empty')}</Text>
      ) : (
        competitions.slice(0, 4).map((comp) => {
          const days = daysUntilDate(comp.start_date)
          const confirmed = comp.user_status === 'confirmed'
          return (
            <View key={comp.master_id} style={styles.rowBetween}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[styles.body, { color: colors.textPrimary }]} numberOfLines={1}>
                  {comp.name}
                </Text>
                <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                  {comp.start_date}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    borderRadius: 999,
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    backgroundColor: confirmed ? colors.accentBlueDim : colors.bgElevated,
                  }}
                >
                  <Text
                    style={{
                      color: confirmed ? colors.accent : colors.textSecondary,
                      fontSize: 11,
                      fontWeight: '700',
                    }}
                  >
                    {comp.user_status}
                  </Text>
                </View>
                <Text style={[styles.meta, { color: colors.textSecondary, fontWeight: '700' }, tabularNums]}>
                  {`${days}d`}
                </Text>
              </View>
            </View>
          )
        })
      )}
    </SurfaceCard>
  )
}

export interface PercentileRankingsSectionProps {
  result: RankingPercentileResult | null
  onOpenRankings: () => void
}

export function PercentileRankingsSection({ result, onOpenRankings }: PercentileRankingsSectionProps) {
  const colors = useThemeColors()
  if (!result) return null
  const lifts: { key: 'squat' | 'bench' | 'deadlift'; labelKey: StringKey; color: string }[] = [
    { key: 'squat', labelKey: 'publicProfile.squat', color: colors.liftSquat },
    { key: 'bench', labelKey: 'publicProfile.bench', color: colors.liftBench },
    { key: 'deadlift', labelKey: 'publicProfile.deadlift', color: colors.liftDeadlift },
  ]
  const scopes: { key: 'global' | 'national' | 'regional'; labelKey: StringKey }[] = [
    { key: 'global', labelKey: 'rankings.global' },
    { key: 'national', labelKey: 'rankings.national' },
    { key: 'regional', labelKey: 'rankings.regional' },
  ]
  const hasAny = lifts.some(({ key }) =>
    scopes.some(({ key: scope }) => typeof result[scope]?.[key] === 'number'),
  )
  if (!hasAny) return null

  return (
    <SurfaceCard testID="dashboard-percentile-rankings">
      <SectionHeader
        title={t('rankings.title')}
        meta={result.weight_class_label ?? undefined}
        onEdit={onOpenRankings}
      />
      {lifts.map(({ key, labelKey, color }) => {
        const rows = scopes
          .map(({ key: scope, labelKey: scopeLabel }) => ({
            scope,
            scopeLabel,
            value: result[scope]?.[key] ?? null,
          }))
          .filter((row): row is { scope: 'global' | 'national' | 'regional'; scopeLabel: StringKey; value: number } => typeof row.value === 'number')
        if (rows.length === 0) return null
        return (
          <View key={key} style={{ gap: 6, paddingTop: 4 }}>
            <Text style={[styles.subLabel, { color }]}>{t(labelKey)}</Text>
            {rows.map((row) => (
              <View key={row.scope} style={styles.muscleRow}>
                <Text style={[styles.meta, { color: colors.textSecondary, width: 68 }]} numberOfLines={1}>
                  {t(row.scopeLabel)}
                </Text>
                <View style={[styles.muscleTrack, { backgroundColor: colors.bgElevated }]}>
                  <View
                    style={[
                      styles.fill,
                      { width: `${Math.min(100, Math.max(0, row.value))}%`, backgroundColor: color },
                    ]}
                  />
                </View>
                <Text style={[styles.meta, { color: colors.textPrimary, fontWeight: '700', width: 46, textAlign: 'right' }, tabularNums]}>
                  {`${row.value.toFixed(0)}%`}
                </Text>
              </View>
            ))}
          </View>
        )
      })}
    </SurfaceCard>
  )
}

export interface MeasurementsSectionProps {
  heightCm: number | null
  wingspanCm: number | null
  legLengthCm: number | null
  bodyFatRange: string | null
  rpeTable: 'rts' | 'helms'
  onEdit: () => void
  onRpeTableChange: (value: 'rts' | 'helms') => void
  editable: boolean
  rpeSaving: boolean
}

const BODY_FAT_LABEL_KEYS: Record<string, 'dashboard.bodyFat.under_10' | 'dashboard.bodyFat.10_15' | 'dashboard.bodyFat.15_20' | 'dashboard.bodyFat.20_25' | 'dashboard.bodyFat.25_30' | 'dashboard.bodyFat.over_30'> = {
  under_10: 'dashboard.bodyFat.under_10',
  '10_15': 'dashboard.bodyFat.10_15',
  '15_20': 'dashboard.bodyFat.15_20',
  '20_25': 'dashboard.bodyFat.20_25',
  '25_30': 'dashboard.bodyFat.25_30',
  over_30: 'dashboard.bodyFat.over_30',
}

export function MeasurementsSection({
  heightCm,
  wingspanCm,
  legLengthCm,
  bodyFatRange,
  rpeTable,
  onEdit,
  onRpeTableChange,
  editable,
  rpeSaving,
}: MeasurementsSectionProps) {
  const colors = useThemeColors()
  const [open, setOpen] = useState(false)
  const rows: { label: string; value: string }[] = [
    { label: t('dashboard.height'), value: heightCm != null ? `${heightCm} cm` : '--' },
    { label: t('dashboard.wingspan'), value: wingspanCm != null ? `${wingspanCm} cm` : '--' },
    { label: t('dashboard.legLength'), value: legLengthCm != null ? `${legLengthCm} cm` : '--' },
    { label: t('dashboard.bodyFatLabel'), value: bodyFatRange && bodyFatRange in BODY_FAT_LABEL_KEYS ? t(BODY_FAT_LABEL_KEYS[bodyFatRange]) : '--' },
  ]
  return (
    <View testID="dashboard-measurements" style={[styles.card, { backgroundColor: colors.bgSurface }]}>
      <CollapsibleSection label={t('dashboard.anthropometrics')} isOpen={open} onOpenChange={setOpen}>
        <View style={styles.collapsibleBody}>
          <View style={styles.measurementGrid}>
            {rows.map(row => (
              <View key={row.label} style={styles.measurementCell}>
                <Text style={[styles.meta, { color: colors.textMuted }]}>{row.label}</Text>
                <Text style={[styles.measurementValue, { color: colors.textPrimary }, tabularNums]}>{row.value}</Text>
              </View>
            ))}
          </View>
          <View style={styles.subBlock}>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.rpeChart')}</Text>
            <SegmentedPicker
              value={rpeTable}
              options={[
                { value: 'rts' as const, label: 'RTS' },
                { value: 'helms' as const, label: 'HELMS' },
              ]}
              onChange={onRpeTableChange}
              disabled={!editable || rpeSaving}
              testID="dashboard-rpe-table"
            />
          </View>
          {editable ? (
            <Pressable
              accessibilityRole="button"
              testID="dashboard-measurements-edit"
              onPress={onEdit}
              style={({ pressed }) => [styles.collapsibleEditButton, { borderColor: colors.borderSubtle, opacity: pressed ? 0.8 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.edit')}</Text>
            </Pressable>
          ) : null}
        </View>
      </CollapsibleSection>
    </View>
  )
}

export interface WellnessSectionProps {
  overallAverage: number | null
  metricAverages: Record<string, number | null>
  metricLabelKeys: Record<string, StringKey>
}

export function WellnessSection({ overallAverage, metricAverages, metricLabelKeys }: WellnessSectionProps) {
  const colors = useThemeColors()
  return (
    <SurfaceCard testID="dashboard-wellness">
      <SectionHeader title={t('dashboard.wellness')} meta={overallAverage !== null ? `${overallAverage.toFixed(1)} / 5` : undefined} />
      {overallAverage !== null ? (
        <View style={styles.wellnessGrid}>
          {Object.entries(metricAverages).map(([key, average]) => (
            <View key={key} style={styles.wellnessCell}>
              <Text style={[styles.meta, { color: colors.textMuted }]}>{t(metricLabelKeys[key])}</Text>
              <Text style={[styles.wellnessValue, { color: colors.textPrimary }, tabularNums]}>
                {average != null ? average.toFixed(1) : '--'}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={[styles.body, { color: colors.textSecondary }]}>{t('sessions.wellnessNone')}</Text>
      )}
    </SurfaceCard>
  )
}

export interface LiftBreakdownSectionProps {
  payload: WeeklyAnalysisPayload | null
  analysisFailed: boolean
  fallbackMaxes: Record<BigThreeLift, number>
}

export function LiftBreakdownSection({ payload, analysisFailed, fallbackMaxes }: LiftBreakdownSectionProps) {
  const colors = useThemeColors()
  return (
    <SurfaceCard testID="dashboard-lift-breakdown">
      <SectionHeader title={t('dashboard.liftBreakdown')} />
      {(['squat', 'bench', 'deadlift'] as const).map((lift) => {
        const entry = payload?.lifts?.[lift]
        const rate = typeof entry?.progression_rate_kg_per_week === 'number' ? entry.progression_rate_kg_per_week : null
        const strength = typeof payload?.current_maxes?.[lift] === 'number' ? (payload?.current_maxes?.[lift] as number) : fallbackMaxes[lift]
        return (
          <View key={lift} testID={`dashboard-breakdown-${lift}`} style={styles.rowBetween}>
            <LiftPill lift={lift} compact />
            <Text style={[styles.body, { color: colors.textSecondary }, tabularNums]}>{formatWeight(strength)}</Text>
            <Text
              style={[
                styles.meta,
                { color: rate !== null && rate > 0 ? colors.statusCompleted : colors.textMuted },
                tabularNums,
              ]}
            >
              {formatSignedRate(rate)}
            </Text>
          </View>
        )
      })}
      {analysisFailed ? <Text style={[styles.body, { color: colors.destructive }]}>{t('dashboard.analysisUnavailable')}</Text> : null}
    </SurfaceCard>
  )
}

export interface MuscleWorkloadSectionProps {
  entries: { name: string; sets: number }[]
  analysisWeeks: number
}

export function MuscleWorkloadSection({ entries, analysisWeeks }: MuscleWorkloadSectionProps) {
  const colors = useThemeColors()
  const [open, setOpen] = useState(false)
  if (entries.length === 0) return null
  const maxSets = entries[0]?.sets ?? 1
  const setsPerWeek = Object.fromEntries(
    entries
      .filter((entry) => Number.isFinite(entry.sets) && entry.sets >= 0)
      .map((entry) => [entry.name, entry.sets]),
  ) as Partial<Record<MuscleGroup, number>>
  return (
    <View testID="dashboard-muscle-workload" style={[styles.card, { backgroundColor: colors.bgSurface }]}>
      <CollapsibleSection label={t('dashboard.muscleWorkload')} isOpen={open} onOpenChange={setOpen}>
        <View style={styles.collapsibleBody}>
          <MuscleWorkloadMap
            setsPerWeek={setsPerWeek}
            analysisWeeks={analysisWeeks}
            title={t('dashboard.muscleMapTitle')}
            subtitle={t('dashboard.muscleMapSubtitle')}
            testID="dashboard-muscle-map"
          />
          {entries.slice(0, 8).map((entry) => (
            <View key={entry.name} testID={`dashboard-muscle-${entry.name}`} style={styles.muscleRow}>
              <Text style={[styles.body, { color: colors.textPrimary }]} numberOfLines={1}>
                {entry.name.replace(/_/g, ' ')}
              </Text>
              <View style={[styles.muscleTrack, { backgroundColor: colors.bgElevated }]}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.min(100, (entry.sets / Math.max(1, maxSets)) * 100)}%`, backgroundColor: colors.accent },
                  ]}
                />
              </View>
              <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>{`${entry.sets}/wk`}</Text>
            </View>
          ))}
        </View>
      </CollapsibleSection>
    </View>
  )
}

export interface PhasesSectionProps {
  phases: Phase[]
  currentWeek: number
  phaseStateFor: (phase: Phase) => 'completed' | 'current' | 'upcoming'
  onEdit?: () => void
}

export function PhasesSection({ phases, currentWeek, phaseStateFor, onEdit }: PhasesSectionProps) {
  const colors = useThemeColors()
  if (phases.length === 0) {
    return (
      <SurfaceCard testID="dashboard-phases">
        <SectionHeader title={t('dashboard.phases')} onEdit={onEdit} meta={`${t('dashboard.week')} ${currentWeek}`} />
        <Text style={[styles.body, { color: colors.textSecondary }]}>{t('dashboard.noPhases')}</Text>
      </SurfaceCard>
    )
  }
  return (
    <SurfaceCard testID="dashboard-phases">
      <SectionHeader title={t('dashboard.phases')} onEdit={onEdit} meta={`${t('dashboard.week')} ${currentWeek}`} />
      {phases.map((phase) => {
        const state = phaseStateFor(phase)
        return (
          <View key={`${phase.name}-${phase.start_week}`} testID={`dashboard-phase-${state}`} style={styles.phaseRow}>
            <View
              style={[
                styles.phaseDot,
                { backgroundColor: state === 'current' ? colors.accent : colors.textMuted },
              ]}
            />
            <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>{`W${phase.start_week}-${phase.end_week}`}</Text>
            <Text
              style={[styles.body, { color: state === 'current' ? colors.textPrimary : colors.textSecondary }]}
              numberOfLines={1}
            >
              {phase.name}
            </Text>
          </View>
        )
      })}
    </SurfaceCard>
  )
}

export interface LiftProfilesSectionProps {
  profiles: LiftProfile[]
  onOpenLift: (lift: 'squat' | 'bench' | 'deadlift') => void
}

const LIFT_PROFILE_ORDER: ('squat' | 'bench' | 'deadlift')[] = ['squat', 'bench', 'deadlift']

const LIFT_PROFILE_LABEL_KEYS = {
  squat: 'dashboard.lift.squat' as const as StringKey,
  bench: 'dashboard.lift.bench' as const as StringKey,
  deadlift: 'dashboard.lift.deadlift' as const as StringKey,
}

export function LiftProfilesSection({ profiles, onOpenLift }: LiftProfilesSectionProps) {
  const colors = useThemeColors()
  const [open, setOpen] = useState(false)
  const byLift = new Map<string, LiftProfile>()
  for (const profile of profiles) byLift.set(profile.lift, profile)
  return (
    <View testID="dashboard-lift-profiles" style={[styles.card, { backgroundColor: colors.bgSurface }]}>
      <CollapsibleSection label={t('liftProfiles.heading')} isOpen={open} onOpenChange={setOpen}>
        <View style={styles.collapsibleBody}>
          {LIFT_PROFILE_ORDER.map((lift) => {
            const profile = byLift.get(lift)
            const optionEntries = Object.entries(profile?.options ?? {}).filter(([, value]) => Boolean(value))
            const liftColor = lift === 'squat' ? colors.liftSquat : lift === 'bench' ? colors.liftBench : colors.liftDeadlift
            return (
              <Pressable
                key={lift}
                accessibilityRole="button"
                testID={`dashboard-lift-profile-${lift}`}
                onPress={() => onOpenLift(lift)}
                style={({ pressed }) => [
                  styles.liftProfileRow,
                  {
                    backgroundColor: colors.bgElevated,
                    borderColor: colors.borderSubtle,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.subLabel, { color: liftColor }]}>{t(LIFT_PROFILE_LABEL_KEYS[lift])}</Text>
                    {profile?.volume_tolerance ? (
                      <Text style={[styles.meta, { color: colors.textMuted }]}>{`${profile.volume_tolerance} volume`}</Text>
                    ) : null}
                  </View>
                  {optionEntries.length > 0 ? (
                    <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={2}>
                      {optionEntries.map(([key, value]) => `${key.replace(/_/g, ' ')}: ${String(value).replace(/_/g, ' ')}`).join(' · ')}
                    </Text>
                  ) : (
                    <Text style={[styles.meta, { color: colors.textMuted }]}>{t('common.edit')}</Text>
                  )}
                  {profile?.notes ? (
                    <Text style={[styles.meta, { color: colors.textMuted }]} numberOfLines={1}>
                      {profile.notes}
                    </Text>
                  ) : null}
                </View>
                <AppIcon ios="chevron.right" android="chevron_right" size={16} color={colors.textMuted} />
              </Pressable>
            )
          })}
        </View>
      </CollapsibleSection>
    </View>
  )
}

export interface ProfileSectionProps {
  displayName: string
  federation: string
  weightClassKg: number
  practicingFor: string | null
  bio: string | null
  onPress?: () => void
}

export function ProfileSection({ displayName, federation, weightClassKg, practicingFor, bio, onPress }: ProfileSectionProps) {
  const colors = useThemeColors()
  const content = (
    <SurfaceCard testID="dashboard-profile">
      <SectionHeader title={t('dashboard.profile')} />
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.strong, { color: colors.textPrimary }]} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]} numberOfLines={2}>
            {`${federation}${weightClassKg > 0 ? ` · ${weightClassKg} kg` : ''}${practicingFor ? ` · ${practicingFor}` : ''}`}
          </Text>
        </View>
        {onPress ? <AppIcon ios="chevron.right" android="chevron_right" size={16} color={colors.textMuted} /> : null}
      </View>
      {bio ? (
        <Text style={[styles.body, { color: colors.textSecondary }]} numberOfLines={2}>
          {bio}
        </Text>
      ) : null}
    </SurfaceCard>
  )
  if (!onPress) return content
  return (
    <Pressable accessibilityRole="button" testID="dashboard-profile-link" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      {content}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionLabel: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  sectionHeaderRight: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionMeta: {
    fontSize: 11,
    fontWeight: '600',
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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 3,
  },
  body: {
    fontSize: 14,
    lineHeight: 19,
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
  },
  strong: {
    fontSize: 16,
    fontWeight: '700',
  },
  bigNumber: {
    fontSize: 30,
    fontWeight: '800',
  },
  subBlock: {
    gap: 6,
    marginTop: 6,
  },
  subLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 3,
  },
  measurementGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  measurementCell: {
    minWidth: 96,
    gap: 2,
  },
  measurementValue: {
    fontSize: 18,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  wellnessGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  wellnessCell: {
    minWidth: 88,
    gap: 2,
  },
  wellnessValue: {
    fontSize: 16,
    fontWeight: '600',
  },
  card: {
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  collapsibleBody: {
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  collapsibleEditButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  muscleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 3,
  },
  muscleTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  phaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 3,
  },
  phaseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  liftProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
})
