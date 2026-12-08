import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { formatWeightWithUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { GlassSurface } from '@/ui/glass-surface'
import { SurfaceCard } from '@/ui/surface-card'
import { formatDayMonth, type BlockProgress } from './model'
import type { Session } from '@powerlifting/types'

export interface ActiveHeroProps {
  blockName: string
  phaseName: string | null
  progress: BlockProgress | null
  nextSession: Session | null
  nextExercises: { name: string; sets: number; reps: number | null; kg: number | null }[]
  remainingExerciseCount: number
  daysUntil: number | null
  onStart: () => void
  testID?: string
}

export function ActiveHero({
  blockName,
  phaseName,
  progress,
  nextSession,
  nextExercises,
  remainingExerciseCount,
  daysUntil,
  onStart,
  testID = 'dashboard-hero',
}: ActiveHeroProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const accent = phaseAccentColor(phaseName)
  const weekLabel = progress
    ? t('dashboard.weekProgress', {
        week: progress.currentWeek,
        total: progress.totalWeeks,
        completed: progress.completedSessions,
        count: progress.totalSessions,
      })
    : t('dashboard.noPlannedWorkouts')
  const weekRatio = progress && progress.totalSessions > 0 ? progress.completedSessions / progress.totalSessions : 0

  return (
    <SurfaceCard testID={testID} elevated style={styles.heroCard}>
      <View style={[styles.accentBar, { backgroundColor: accent }]} />
      <View style={styles.heroHeader}>
        <Text style={[styles.heroKicker, { color: colors.textSecondary }]}>{t('dashboard.activeBlock')}</Text>
        {phaseName ? (
          <View style={[styles.phasePill, { backgroundColor: `${accent}22` }]}>
            <Text style={[styles.phasePillText, { color: accent }]} numberOfLines={1}>
              {phaseName}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.blockName, { color: colors.textPrimary }]} numberOfLines={2}>
        {blockName}
      </Text>
      {progress ? (
        <View style={styles.progressBlock}>
          <Text style={[styles.progressLabel, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
            {weekLabel}
          </Text>
          <View style={[styles.progressTrack, { backgroundColor: colors.bgElevated }]}>
            <View
              style={[
                styles.progressFill,
                { backgroundColor: accent, width: `${Math.round(weekRatio * 100)}%` },
              ]}
            />
          </View>
        </View>
      ) : null}
      {nextSession ? (
        <View style={styles.nextBlock}>
          <View style={styles.nextHeader}>
            <Text style={[styles.nextTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {`${nextSession.day} · ${formatDayMonth(nextSession.date)}`}
            </Text>
            {daysUntil !== null && daysUntil <= 0 ? (
              <View style={[styles.dayPill, { backgroundColor: colors.accentBlueDim }]}>
                <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('dashboard.today')}</Text>
              </View>
            ) : daysUntil === 1 ? (
              <View style={[styles.dayPill, { backgroundColor: colors.accentBlueDim }]}>
                <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('dashboard.tomorrow')}</Text>
              </View>
            ) : daysUntil !== null ? (
              <Text style={[styles.dayMeta, { color: colors.textMuted }, tabularNums]}>{`${daysUntil}d`}</Text>
            ) : null}
          </View>
          {nextExercises.map((exercise, index) => (
            <View key={`${exercise.name}-${index}`} style={styles.exerciseRow}>
              <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
                {exercise.name}
              </Text>
              <Text style={[styles.exerciseMeta, { color: colors.textSecondary }, tabularNums]}>
                {`${exercise.sets}×${exercise.reps ?? '--'}`}
              </Text>
              {typeof exercise.kg === 'number' && exercise.kg > 0 ? (
                <Text style={[styles.exerciseMeta, { color: colors.textMuted }, tabularNums]}>
                  {formatWeightWithUnit(exercise.kg, unit)}
                </Text>
              ) : null}
            </View>
          ))}
          {remainingExerciseCount > 0 ? (
            <Text style={[styles.exerciseMeta, { color: colors.textSecondary }, tabularNums]}>
              {`+${remainingExerciseCount} ${t('sessions.exercises')}`}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            testID="dashboard-hero-start"
            onPress={onStart}
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <GlassSurface variant="clear" interactive style={styles.cta}>
              <View style={styles.ctaRow}>
                <AppIcon ios="play.fill" android="play_arrow" size={15} color={colors.accent} />
                <Text style={[styles.ctaText, { color: colors.accent }]}>{t('dashboard.startWorkout')}</Text>
              </View>
            </GlassSurface>
          </Pressable>
        </View>
      ) : (
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{t('dashboard.noPlannedWorkouts')}</Text>
      )}
    </SurfaceCard>
  )
}

const PHASE_ACCENT_KEYWORDS: { keyword: string; color: string }[] = [
  { keyword: 'peaking', color: '#f97316' },
  { keyword: 'taper', color: '#f97316' },
  { keyword: 'deload', color: '#22c55e' },
  { keyword: 'fatigue', color: '#f59e0b' },
  { keyword: 'accumulation', color: '#6366f1' },
  { keyword: 'intensification', color: '#3b82f6' },
  { keyword: 'offseason', color: '#22c55e' },
  { keyword: 'general', color: '#3b82f6' },
]

function phaseAccentColor(phaseName: string | null): string {
  if (!phaseName) return '#3b82f6'
  const lower = phaseName.toLowerCase()
  for (const entry of PHASE_ACCENT_KEYWORDS) {
    if (lower.includes(entry.keyword)) return entry.color
  }
  return '#3b82f6'
}

const styles = StyleSheet.create({
  heroCard: {
    gap: 12,
  },
  accentBar: {
    position: 'absolute',
    top: 6,
    left: 16,
    right: 16,
    height: 3,
    borderRadius: 2,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroKicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  phasePill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: '55%',
  },
  phasePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  blockName: {
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 25,
  },
  progressBlock: {
    gap: 6,
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  nextBlock: {
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127, 127, 127, 0.25)',
    paddingTop: 10,
  },
  nextHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  nextTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  dayPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  dayMeta: {
    fontSize: 11,
    fontWeight: '600',
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  exerciseName: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
  },
  exerciseMeta: {
    fontSize: 12,
    fontWeight: '600',
  },
  cta: {
    marginTop: 4,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ctaText: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 14,
  },
})
