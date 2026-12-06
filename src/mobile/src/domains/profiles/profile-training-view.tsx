import type { Exercise, Program, Session } from '@powerlifting/types'
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { type ThemeColors, tabularNums } from '@/theme/colors'
import {
  fetchBlockAnalysis,
  fetchProgramBlocks,
  fetchViewedProgram,
  type BlockAnalysisBundle,
} from './programs'

export type ProfileTrainingTab = 'sessions' | 'analysis'

const PAGE_SIZE = 20

function isoToday(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function formatWeight(kg: number | null | undefined): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg) || kg <= 0) return '--'
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(1)
}

function sessionExercises(session: Session): Exercise[] {
  if (session.exercises?.length) return session.exercises
  return (session.planned_exercises ?? []).map(planned => ({
    ...planned,
    notes: planned.notes ?? '',
  })) as Exercise[]
}

function sessionStatusLabel(session: Session): string {
  if (session.status === 'skipped') return t('publicProfile.statusSkipped')
  if (session.completed || session.status === 'completed') return t('publicProfile.statusCompleted')
  if (session.status === 'logged') return t('publicProfile.statusLogged')
  return t('publicProfile.statusPlanned')
}

function exercisePrescription(exercise: Exercise): string {
  const load = formatWeight(exercise.kg)
  return `${exercise.sets} × ${exercise.reps ?? '--'}${load === '--' ? '' : ` @ ${load} kg`}`
}

function setSummary(exercise: Exercise): string | null {
  if (!exercise.sets_data?.length) return null
  return exercise.sets_data
    .map(set => {
      const load = formatWeight(set.kg ?? exercise.kg)
      const parts = [`${set.reps ?? exercise.reps ?? '--'}`, load === '--' ? '' : `@ ${load}`]
      return parts.filter(Boolean).join(' ')
    })
    .join(' · ')
}

interface SessionRowProps {
  session: Session
  colors: ThemeColors
}

function SessionRow({ session, colors }: SessionRowProps) {
  const [open, setOpen] = useState(false)
  const exercises = sessionExercises(session)
  const cardStyle = {
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 8,
  }

  return (
    <Pressable
      onPress={() => setOpen(value => !value)}
      accessibilityRole='button'
      accessibilityState={{ expanded: open }}
      style={cardStyle}
      testID='profile-session-row'
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>
            {`${session.date} · ${session.day}`}
          </Text>
          <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 12 }}>
            {`${t('publicProfile.week')} ${session.week_number}${session.phase?.name ? ` · ${session.phase.name}` : ''} · ${exercises.length} ${t('publicProfile.exercises')}`}
          </Text>
        </View>
        {session.session_rpe ? (
          <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.bgElevated }}>
            <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
              {`RPE ${session.session_rpe}`}
            </Text>
          </View>
        ) : null}
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.accentBlueDim }}>
          <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{sessionStatusLabel(session)}</Text>
        </View>
      </View>

      {open ? (
        <View style={{ gap: 8 }}>
          {exercises.length > 0 ? (
            exercises.map((exercise, index) => {
              const sets = setSummary(exercise)
              return (
                <View
                  key={exercise.id ?? `${exercise.name}-${index}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingVertical: 8,
                    borderTopWidth: index === 0 ? 0 : 1,
                    borderTopColor: colors.borderSubtle,
                  }}
                >
                  <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '500' }}>
                      {exercise.name}
                    </Text>
                    {sets ? (
                      <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 12 }}>
                        {sets}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={{ color: colors.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] }}>
                    {exercisePrescription(exercise)}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                    {exercise.rpe ?? exercise.rpe_target ?? '--'}
                  </Text>
                </View>
              )
            })
          ) : (
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('publicProfile.noExercises')}</Text>
          )}
          {session.body_weight_kg ? (
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
              {`${t('publicProfile.bodyweightLabel')} ${formatWeight(session.body_weight_kg)} kg`}
            </Text>
          ) : null}
          {session.session_notes ? (
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{session.session_notes}</Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  )
}

interface ReadOnlySessionsProps {
  program: Program
  colors: ThemeColors
}

function ReadOnlySessions({ program, colors }: ReadOnlySessionsProps) {
  const [scope, setScope] = useState<'past' | 'upcoming'>('past')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const today = isoToday()
  const sessions = useMemo(() => {
    const all = program.sessions ?? []
    return scope === 'past'
      ? all.filter(session => session.date <= today).sort((a, b) => b.date.localeCompare(a.date))
      : all.filter(session => session.date > today).sort((a, b) => a.date.localeCompare(b.date))
  }, [program.sessions, scope, today])

  return (
    <View style={{ gap: 12 }} testID='profile-sessions'>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['past', 'upcoming'] as const).map(value => {
          const active = scope === value
          return (
            <Pressable
              key={value}
              onPress={() => {
                setScope(value)
                setVisible(PAGE_SIZE)
              }}
              accessibilityRole='button'
              accessibilityState={{ selected: active }}
              style={{
                minHeight: 36,
                justifyContent: 'center',
                paddingHorizontal: 14,
                borderRadius: 10,
                backgroundColor: active ? colors.accent : colors.bgElevated,
              }}
            >
              <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                {value === 'past' ? t('publicProfile.past') : t('publicProfile.upcoming')}
              </Text>
            </Pressable>
          )
        })}
      </View>
      {sessions.length === 0 ? (
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('publicProfile.noSessions')}</Text>
      ) : (
        sessions.slice(0, visible).map((session, index) => (
          <SessionRow key={session.id ?? `${session.date}-${index}`} session={session} colors={colors} />
        ))
      )}
      {visible < sessions.length ? (
        <Pressable
          onPress={() => setVisible(value => value + PAGE_SIZE)}
          accessibilityRole='button'
          style={{
            minHeight: 44,
            justifyContent: 'center',
            alignItems: 'center',
            borderRadius: 12,
            backgroundColor: colors.bgElevated,
          }}
        >
          <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.showMore')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

interface MetricTileProps {
  label: string
  value: string
  colors: ThemeColors
}

function MetricTile({ label, value, colors }: MetricTileProps) {
  return (
    <View
      style={{
        width: '48%',
        flexGrow: 1,
        borderRadius: 12,
        backgroundColor: colors.bgElevated,
        padding: 10,
        gap: 2,
      }}
    >
      <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }}>{label}</Text>
      <Text style={[{ color: colors.textPrimary, fontSize: 17, fontWeight: '700' }, tabularNums]}>{value}</Text>
    </View>
  )
}

interface ReadOnlyAnalysisProps {
  athlete: string
  colors: ThemeColors
}

function ReadOnlyAnalysis({ athlete, colors }: ReadOnlyAnalysisProps) {
  const [bundle, setBundle] = useState<BlockAnalysisBundle | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchProgramBlocks(athlete, controller.signal)
      .then(blocks => {
        const current = blocks.find(block => block.isCurrent)
        if (!current) throw new Error('No current block')
        return fetchBlockAnalysis(athlete, current.blockKey, controller.signal)
      })
      .then(result => {
        if (!controller.signal.aborted) setBundle(result)
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [athlete])

  if (loading) {
    return (
      <View style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (error || !bundle) {
    return (
      <Text style={{ color: colors.textSecondary, fontSize: 14, paddingVertical: 16 }}>
        {t('publicProfile.analysisUnavailable')}
      </Text>
    )
  }

  const weekly = bundle.weekly
  const historical = bundle.historical
  const liftEntries = Object.entries(weekly.lifts ?? {})

  return (
    <View style={{ gap: 16 }} testID='profile-analysis'>
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.textPrimary }}>{t('publicProfile.weekly')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <MetricTile
            label={t('publicProfile.fatigueIndex')}
            value={weekly.fatigue_index === null || weekly.fatigue_index === undefined ? '--' : weekly.fatigue_index.toFixed(2)}
            colors={colors}
          />
          <MetricTile
            label={t('publicProfile.sessionsAnalyzed')}
            value={String(historical.analyticsSummary.sessionsAnalyzed)}
            colors={colors}
          />
          <MetricTile
            label={t('publicProfile.compliance')}
            value={
              historical.analyticsSummary.compliancePct === null ||
              historical.analyticsSummary.compliancePct === undefined
                ? '--'
                : `${historical.analyticsSummary.compliancePct.toFixed(0)}%`
            }
            colors={colors}
          />
          <MetricTile
            label={t('publicProfile.totalVolume')}
            value={`${Math.round(historical.analyticsSummary.totalVolumeKg).toLocaleString('en-US')} kg`}
            colors={colors}
          />
        </View>
      </View>

      {liftEntries.length > 0 ? (
        <View style={{ gap: 8 }}>
          {liftEntries.map(([lift, trend]) => (
            <View
              key={lift}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                paddingVertical: 8,
                borderTopWidth: 1,
                borderTopColor: colors.borderSubtle,
              }}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600', textTransform: 'capitalize' }}>
                {lift}
              </Text>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                  {`${t('publicProfile.progression')} ${trend.progression_rate_kg_per_week === null || trend.progression_rate_kg_per_week === undefined ? '--' : `${trend.progression_rate_kg_per_week.toFixed(2)} kg/wk`}`}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                  {`${t('publicProfile.failedSets')} ${trend.failed_sets ?? 0}`}
                </Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

export interface ProfileTrainingViewProps {
  athlete: string
  tab: ProfileTrainingTab
  analysisAvailable: boolean
  colors: ThemeColors
}

export function ProfileTrainingView({ athlete, tab, analysisAvailable, colors }: ProfileTrainingViewProps) {
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchViewedProgram(athlete, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setProgram(result)
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [athlete])

  if (loading) {
    return (
      <View style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (error || !program) {
    return (
      <Text style={{ color: colors.textSecondary, fontSize: 14, paddingVertical: 16 }}>
        {t('publicProfile.sessionsUnavailable')}
      </Text>
    )
  }

  if (tab === 'analysis') {
    return analysisAvailable ? (
      <ReadOnlyAnalysis athlete={athlete} colors={colors} />
    ) : (
      <Text style={{ color: colors.textSecondary, fontSize: 14, paddingVertical: 16 }}>
        {t('publicProfile.analysisUnavailable')}
      </Text>
    )
  }

  return <ReadOnlySessions program={program} colors={colors} />
}
