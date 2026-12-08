import type { Phase, PlannedExercise, Program, Session } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { formatWeightWithUnit, type WeightUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { sessionDateIndex } from '@/domains/sessions/api'
import { AppIcon } from '@/ui/app-icon'
import { DropdownSelect } from '@/ui/dropdown-select'
import {
  designerCreateSession,
  designerDeleteSession,
  designerFetchProgram,
  designerRescheduleSession,
  updatePlannedExercises,
} from './api'
import { addDaysIso, isoToday, programWeekStartDate, trainingWeekForDate, weekStartForBlock } from './dates'
import { SessionEditorModal } from './session-editor'
import { DesignerBanner, DesignerButton, DesignerCard } from './ui'

function phaseOf(program: Program | null, week: number, block: string): Phase | null {
  const phases = (program?.phases ?? []).filter(phase => (phase.block ?? 'current') === block)
  return phases.find(phase => week >= phase.start_week && week <= phase.end_week) ?? null
}

function prescriptionText(exercise: PlannedExercise, weightUnit: WeightUnit): string {
  const unit = exercise.rep_unit === 'minutes' ? ' min' : exercise.rep_unit === 'seconds' ? ' sec' : ''
  const reps = exercise.rep_mode === 'amrap'
    ? 'AMRAP'
    : exercise.reps != null && exercise.reps_max != null && exercise.reps_max > exercise.reps
      ? `${exercise.reps}-${exercise.reps_max}${unit}`
      : exercise.reps != null
        ? `${exercise.reps}${unit}`
        : unit.trim()
  const load = exercise.load_source === 'rpe'
    ? `RPE ${exercise.rpe_target ?? '-'}`
    : exercise.kg != null
      ? formatWeightWithUnit(exercise.kg, weightUnit)
      : ''
  return `${exercise.sets} x ${reps}${load ? ` @ ${load}` : ''}`.trim()
}

function statusKey(status: Session['status'], completed: boolean): StringKey {
  if (completed) return 'designer.sessions.statusCompleted'
  if (status === 'skipped') return 'designer.sessions.statusSkipped'
  if (status === 'logged') return 'designer.sessions.statusLogged'
  return 'designer.sessions.statusPlanned'
}

export function DesignerSessionsView() {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const { readOnly, selectedAthlete } = useEntry()
  const params = useLocalSearchParams()
  const weekParam = typeof params.week === 'string' ? Number(params.week) : Number(params.week?.[0])
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [week, setWeek] = useState<number | null>(null)
  const [editorVisible, setEditorVisible] = useState(false)
  const [editorKey, setEditorKey] = useState(0)
  const [editingSession, setEditingSession] = useState<Session | null>(null)
  const [editingIndex, setEditingIndex] = useState(-1)
  const [banner, setBanner] = useState<StringKey | null>(null)
  const [saving, setSaving] = useState(false)

  const reload = useCallback(async () => {
    setReloadKey(previous => previous + 1)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const result = await designerFetchProgram()
        if (active) setProgram(result)
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  const block = 'current'
  const weekStartDay = weekStartForBlock(program, block)
  const totalWeeks = useMemo(() => {
    const phases = (program?.phases ?? []).filter(phase => (phase.block ?? 'current') === block)
    if (phases.length === 0) return 12
    return Math.max(...phases.map(phase => phase.end_week))
  }, [program, block])

  const resolvedWeek = useMemo(() => {
    if (Number.isFinite(weekParam) && weekParam > 0) return Math.min(weekParam, totalWeeks)
    const todayIso = isoToday()
    const currentSessions = (program?.sessions ?? []).filter(
      session => (session.block ?? 'current') === block && typeof session.week_number === 'number' && session.week_number > 0,
    )
    if (currentSessions.length > 0) {
      const sorted = [...currentSessions].sort((a, b) => a.date.localeCompare(b.date))
      const upcoming = sorted.find(session => session.date >= todayIso)
      const closest = upcoming ?? sorted[sorted.length - 1]
      if (closest?.week_number) return Math.min(closest.week_number, totalWeeks)
    }
    const calculated = trainingWeekForDate(todayIso, program?.meta?.program_start, weekStartDay)
    return Math.min(calculated, totalWeeks)
  }, [weekParam, totalWeeks, program, weekStartDay, block])

  const effectiveWeek = week ?? resolvedWeek
  const weekStart = programWeekStartDate(program?.meta?.program_start, effectiveWeek, weekStartDay)
  const selectedPhase = useMemo(() => phaseOf(program, effectiveWeek, block), [program, effectiveWeek, block])

  const weekSessions = useMemo(() => {
    return (program?.sessions ?? []).filter(
      session => session.week_number === effectiveWeek && (session.block ?? 'current') === block,
    )
  }, [program, effectiveWeek, block])

  const dateIndexOf = useCallback((session: Session): number => {
    return sessionDateIndex(program?.sessions ?? [], session)
  }, [program])

  function openEditor(session?: Session) {
    if (readOnly) return
    setEditingSession(session ?? null)
    setEditingIndex(session ? dateIndexOf(session) : -1)
    setEditorKey(previous => previous + 1)
    setEditorVisible(true)
  }

  function closeEditor() {
    setEditorVisible(false)
    setEditingSession(null)
    setEditingIndex(-1)
  }

  async function handleSave(input: {
    date: string
    day: string
    exercises: PlannedExercise[]
    rescheduleFrom?: { date: string; day: string }
  }): Promise<boolean> {
    if (saving) return false
    setSaving(true)
    setBanner(null)
    try {
      if (editingSession) {
        if (editingIndex < 0) throw new Error('missing session index')
        await updatePlannedExercises(
          editingSession.date,
          editingIndex,
          input.exercises,
          editingSession.id,
        )
        if (input.rescheduleFrom) {
          await designerRescheduleSession(
            input.rescheduleFrom.date,
            editingIndex,
            input.date,
            input.day,
            editingSession.id,
          )
        }
      } else {
        await designerCreateSession({
          date: input.date,
          day: input.day,
          week: `W${effectiveWeek}`,
          week_number: effectiveWeek,
          phase: selectedPhase ?? undefined,
          block,
          status: 'planned',
          completed: false,
          planned_exercises: input.exercises,
          exercises: [],
          session_notes: '',
          session_rpe: null,
          body_weight_kg: null,
        })
      }
      await reload()
      closeEditor()
      return true
    } catch {
      setBanner('designer.sessions.saveFailed')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(index: number, sessionId: string | undefined): Promise<boolean> {
    if (!editingSession || index < 0 || saving) return false
    setSaving(true)
    setBanner(null)
    try {
      await designerDeleteSession(editingSession.date, index, sessionId)
      await reload()
      closeEditor()
      setBanner('designer.sessions.deleted')
      return true
    } catch {
      setBanner('designer.sessions.deleteFailed')
      return false
    } finally {
      setSaving(false)
    }
  }

  const weekDropdownOptions = useMemo(
    () =>
      Array.from({ length: totalWeeks }, (_, index) => {
        const w = index + 1
        const phase = phaseOf(program, w, block)
        return {
          value: String(w),
          label: `${t('designer.sessions.week')} ${w}`,
          subtitle: phase?.name ?? undefined,
        }
      }),
    [totalWeeks, program, block],
  )

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]} testID="designer-sessions-view">
      <ScrollView contentContainerStyle={styles.scroll}>
        {readOnly ? <DesignerBanner tone="info" title={t('designer.readOnly')} testID="designer-sessions-read-only" /> : null}
        {banner ? <DesignerBanner tone="warning" title={t(banner)} testID="designer-sessions-banner" /> : null}
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : null}
        {error ? (
          <DesignerBanner tone="danger" title={t('designer.loadFailed')} testID="designer-sessions-error" />
        ) : null}
        {!loading && !error ? (
          <>
            <DesignerCard testID="designer-sessions-week-card" style={styles.weekCard}>
              <View style={styles.weekNav}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('designer.sessions.prevWeek')}
                  testID="designer-sessions-prev-week"
                  disabled={effectiveWeek <= 1}
                  onPress={() => { setWeek(effectiveWeek - 1) }}
                  style={({ pressed }) => [
                    styles.weekArrowButton,
                    {
                      backgroundColor: colors.bgElevated,
                      borderColor: colors.borderSubtle,
                      opacity: effectiveWeek <= 1 ? 0.35 : pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <AppIcon ios="chevron.left" android="chevron_left" size={18} color={colors.accent} />
                </Pressable>
                <View style={styles.weekLabelWrap}>
                  <Text style={[styles.weekLabel, { color: colors.textPrimary }]}>
                    {`${t('designer.sessions.week')} ${effectiveWeek}`}
                  </Text>
                  <Text style={[styles.weekDates, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                    {`${weekStart} → ${addDaysIso(weekStart, 6)}`}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('designer.sessions.nextWeek')}
                  testID="designer-sessions-next-week"
                  disabled={effectiveWeek >= totalWeeks}
                  onPress={() => { setWeek(effectiveWeek + 1) }}
                  style={({ pressed }) => [
                    styles.weekArrowButton,
                    {
                      backgroundColor: colors.bgElevated,
                      borderColor: colors.borderSubtle,
                      opacity: effectiveWeek >= totalWeeks ? 0.35 : pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <AppIcon ios="chevron.right" android="chevron_right" size={18} color={colors.accent} />
                </Pressable>
              </View>
              <DropdownSelect
                value={String(effectiveWeek)}
                options={weekDropdownOptions}
                onChange={(val) => setWeek(Number(val))}
                testID="designer-sessions-week-select"
              />
              <View style={styles.tagRow}>
                <View style={[styles.tag, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                  <Text style={[styles.tagText, { color: colors.textSecondary }, tabularNums]}>{`W${effectiveWeek}`}</Text>
                </View>
                <View style={[styles.tag, { backgroundColor: colors.accentBlueDim, borderColor: colors.accent }]}>
                  <Text style={[styles.tagText, { color: colors.accent }]}>{selectedPhase?.name ?? t('designer.sessions.unscheduled')}</Text>
                </View>
              </View>
              {!readOnly ? (
                <DesignerButton
                  label={t('designer.sessions.addSession')}
                  variant="primary"
                  testID="designer-sessions-add"
                  onPress={() => { openEditor() }}
                />
              ) : null}
            </DesignerCard>

            {weekSessions.length === 0 ? (
              <DesignerCard testID="designer-sessions-empty">
                <Text style={[styles.empty, { color: colors.textSecondary }]}>
                  {t('designer.sessions.weekEmpty')}
                </Text>
              </DesignerCard>
            ) : (
              <View style={styles.sessionList}>
                {weekSessions.map((session, localIndex) => (
                  <DesignerCard
                    key={`${session.id ?? session.date}-${localIndex}`}
                    testID={`designer-sessions-card-${session.date}-${localIndex}`}
                    style={styles.sessionCard}
                  >
                    <View style={styles.sessionHead}>
                      <Text style={[styles.sessionDay, { color: colors.textPrimary }, tabularNums]}>
                        {`${session.day} · ${session.date}`}
                      </Text>
                      <View style={[styles.statusPill, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                        <Text style={[styles.statusPillText, { color: colors.textSecondary }]}>
                          {t(statusKey(session.status, session.completed))}
                        </Text>
                      </View>
                    </View>
                    {(session.planned_exercises ?? []).length === 0 ? (
                      <Text style={[styles.empty, { color: colors.textMuted }]}>{t('designer.sessions.noPlanned')}</Text>
                    ) : (
                      <View style={styles.prescriptionList}>
                        {(session.planned_exercises ?? []).map((exercise, exerciseIndex) => (
                          <Text
                            key={`${exercise.name}-${exerciseIndex}`}
                            style={[styles.prescriptionLine, { color: colors.textSecondary }, tabularNums]}
                            numberOfLines={1}
                          >
                            {`${exercise.name} — ${prescriptionText(exercise, unit)}`}
                          </Text>
                        ))}
                      </View>
                    )}
                    {!readOnly ? (
                      <DesignerButton
                        label={t('designer.sessions.editSession')}
                        testID={`designer-sessions-edit-${session.date}-${localIndex}`}
                        onPress={() => { openEditor(session) }}
                      />
                    ) : null}
                  </DesignerCard>
                ))}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>

      {editorVisible ? (
        <SessionEditorModal
          key={`${editingSession?.id ?? 'new'}-${editingIndex}-${editorKey}`}
          editing={editingSession}
          editingIndex={editingIndex}
          week={effectiveWeek}
          phase={selectedPhase}
          weekStart={weekStart}
          programStart={program?.meta?.program_start}
          onClose={closeEditor}
          onSaved={closeEditor}
          save={handleSave}
          remove={handleDelete}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scroll: {
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    flex: 1,
  },
  backButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    fontSize: 14,
    fontWeight: '600',
  },
  center: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  weekCard: {
    gap: 12,
  },
  weekNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  weekArrowButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekLabelWrap: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 2,
  },
  weekLabel: {
    fontSize: 16,
    fontWeight: '700',
  },
  weekDates: {
    fontSize: 12,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tag: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagText: {
    fontSize: 12,
    fontWeight: '600',
  },
  empty: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  sessionList: {
    gap: 10,
  },
  sessionCard: {
    gap: 8,
  },
  sessionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sessionDay: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  statusPill: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  prescriptionList: {
    gap: 4,
  },
  prescriptionLine: {
    fontSize: 13,
    lineHeight: 18,
  },
})
