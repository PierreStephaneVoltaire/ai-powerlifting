import type { Phase } from '@powerlifting/types'
import * as Crypto from 'expo-crypto'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Stack, useLocalSearchParams } from 'expo-router'
import { MenuView } from '@expo/ui/community/menu'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { type WeightUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { sessionDateIndex } from '@/domains/sessions/api'
import { Badge, CoachCueBanner } from '@/domains/templates/templates-ui'
import { AppIcon } from '@/ui/app-icon'
import { ToolbarButton } from '@/ui/toolbar-actions'
import {
  designerCreateSession,
  designerDeleteSession,
  designerFetchProgram,
  designerRescheduleSession,
  designerUpdateSessionPlan,
} from './api'
import { addDaysIso, isoToday, programWeekStartDate, trainingWeekForDate, weekStartForBlock } from './dates'
import { SessionEditorModal, type SessionEditorSaveInput } from './session-editor'
import {
  buildDesignerCreateSessionPayload,
  buildDesignerSessionPlanPatch,
  countSessionDayAlternatives,
  countSessionSubstitutions,
  formatDesignerPrescription,
  hasSessionPlanFeatures,
  trimmedPlanText,
  visiblePlannedAlternatives,
  type ProgramWithPlan,
  type SessionWithPlan,
} from './session-plan-model'
import { DesignerBanner, DesignerButton, DesignerCard } from './ui'

function phaseOf(program: ProgramWithPlan | null, week: number, block: string): Phase | null {
  const phases = (program?.phases ?? []).filter(phase => (phase.block ?? 'current') === block)
  return phases.find(phase => week >= phase.start_week && week <= phase.end_week) ?? null
}

function statusKey(status: SessionWithPlan['status'], completed: boolean): StringKey {
  if (completed) return 'designer.sessions.statusCompleted'
  if (status === 'skipped') return 'designer.sessions.statusSkipped'
  if (status === 'logged') return 'designer.sessions.statusLogged'
  return 'designer.sessions.statusPlanned'
}

function newDayAltId(): string {
  return `alt-${Crypto.randomUUID()}`
}

export interface DesignerSessionCardProps {
  session: SessionWithPlan
  localIndex: number
  unit: WeightUnit
  readOnly: boolean
  onEdit: (session: SessionWithPlan) => void
}

export function DesignerSessionCard({
  session,
  localIndex,
  unit,
  readOnly,
  onEdit,
}: DesignerSessionCardProps) {
  const colors = useThemeColors()
  const planned = session.planned_exercises ?? []
  const dayAlternatives = session.alternatives ?? []
  const sessionCue = trimmedPlanText(session.coach_notes)
  const subCount = countSessionSubstitutions(session)
  const dayAltCount = countSessionDayAlternatives(session)
  const showFeatures = hasSessionPlanFeatures(session)
  const hasBadges = subCount > 0 || dayAltCount > 0

  return (
    <DesignerCard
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

      {showFeatures && hasBadges ? (
        <View
          style={styles.metaBadgeRow}
          testID={`designer-sessions-badges-${session.date}-${localIndex}`}
        >
          {subCount > 0 ? (
            <Badge
              label={
                subCount === 1
                  ? t('templates.substitutionBadge', { count: 1 })
                  : t('templates.substitutionsBadge', { count: subCount })
              }
              tone="accent"
            />
          ) : null}
          {dayAltCount > 0 ? (
            <Badge
              label={
                dayAltCount === 1
                  ? t('templates.dayAlternativeBadge', { count: 1 })
                  : t('templates.dayAlternativesBadge', { count: dayAltCount })
              }
              tone="warning"
            />
          ) : null}
        </View>
      ) : null}

      {sessionCue ? (
        <CoachCueBanner
          note={sessionCue}
          compact
          testID={`designer-sessions-cue-${session.date}-${localIndex}`}
        />
      ) : null}

      {planned.length === 0 ? (
        <Text style={[styles.empty, { color: colors.textMuted }]}>{t('designer.sessions.noPlanned')}</Text>
      ) : (
        <View style={styles.prescriptionList}>
          {planned.map((exercise, exerciseIndex) => {
            const exCue = trimmedPlanText(exercise.coach_notes)
            const exSubs = visiblePlannedAlternatives(exercise.alternatives)
            const line = `${exercise.name} — ${formatDesignerPrescription(exercise, unit)}`
            if (!exCue && exSubs.length === 0) {
              return (
                <Text
                  key={`${exercise.id ?? exercise.name}-${exerciseIndex}`}
                  style={[styles.prescriptionLine, { color: colors.textSecondary }, tabularNums]}
                  numberOfLines={1}
                >
                  {line}
                </Text>
              )
            }
            return (
              <View key={`${exercise.id ?? exercise.name}-${exerciseIndex}`} style={styles.exerciseBlock}>
                <Text
                  style={[styles.prescriptionLine, { color: colors.textSecondary }, tabularNums]}
                  numberOfLines={1}
                >
                  {line}
                </Text>
                {exCue ? (
                  <Text
                    testID={`designer-sessions-ex-cue-${session.date}-${localIndex}-${exerciseIndex}`}
                    style={[styles.exerciseCueLine, { color: colors.accent }]}
                    numberOfLines={2}
                  >
                    {`${t('templates.coachCueBadge')}: ${exCue}`}
                  </Text>
                ) : null}
                {exSubs.length > 0 ? (
                  <Text
                    testID={`designer-sessions-ex-subs-${session.date}-${localIndex}-${exerciseIndex}`}
                    style={[styles.exerciseSubLine, { color: colors.textMuted }, tabularNums]}
                    numberOfLines={2}
                  >
                    {`${t('designer.sessions.substitutePrefix')}: ${exSubs
                      .map(sub => `${sub.name} (${formatDesignerPrescription(sub, unit)})`)
                      .join(' · ')}`}
                  </Text>
                ) : null}
              </View>
            )
          })}
        </View>
      )}

      {dayAlternatives.length > 0 ? (
        <View
          style={[styles.dayAltsBlock, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          testID={`designer-sessions-day-alts-${session.date}-${localIndex}`}
        >
          {dayAlternatives.map((alternative, altIndex) => {
            const altCue = trimmedPlanText(alternative.coach_notes)
            const altExercises = alternative.planned_exercises ?? []
            const countLabel =
              altExercises.length === 1
                ? t('designer.sessions.oneExercise')
                : t('designer.sessions.exerciseCount', { count: altExercises.length })
            return (
              <View
                key={`${alternative.id || altIndex}`}
                testID={`designer-sessions-day-alt-${session.date}-${localIndex}-${altIndex}`}
                style={styles.dayAltRow}
              >
                <View style={styles.dayAltHeader}>
                  <Text style={[styles.dayAltLabel, { color: colors.textPrimary }]} numberOfLines={1}>
                    {alternative.label}
                  </Text>
                  <Text style={[styles.dayAltCount, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                    {countLabel}
                  </Text>
                </View>
                {altCue ? (
                  <Text style={[styles.dayAltCue, { color: colors.accent }]} numberOfLines={2}>
                    {altCue}
                  </Text>
                ) : null}
                {altExercises.length > 0 ? (
                  <Text style={[styles.dayAltExercises, { color: colors.textMuted }]} numberOfLines={1}>
                    {altExercises.map(item => item.name).join(' · ')}
                  </Text>
                ) : null}
              </View>
            )
          })}
        </View>
      ) : null}

      {!readOnly ? (
        <DesignerButton
          label={t('designer.sessions.editSession')}
          testID={`designer-sessions-edit-${session.date}-${localIndex}`}
          onPress={() => onEdit(session)}
        />
      ) : null}
    </DesignerCard>
  )
}

export function DesignerSessionsView() {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const { readOnly, selectedAthlete } = useEntry()
  const params = useLocalSearchParams()
  const weekParam = typeof params.week === 'string' ? Number(params.week) : Number(params.week?.[0])
  const [program, setProgram] = useState<ProgramWithPlan | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [week, setWeek] = useState<number | null>(null)
  const [editorVisible, setEditorVisible] = useState(false)
  const [editorKey, setEditorKey] = useState(0)
  const [editingSession, setEditingSession] = useState<SessionWithPlan | null>(null)
  const [editingIndex, setEditingIndex] = useState(-1)
  const [banner, setBanner] = useState<StringKey | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const fetchLatestProgram = useCallback(async () => {
    const result = await designerFetchProgram()
    if (mountedRef.current) {
      setProgram(result)
      setError(false)
    }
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
  }, [selectedAthlete])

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

  const dateIndexOf = useCallback((session: SessionWithPlan): number => {
    return sessionDateIndex(program?.sessions ?? [], session)
  }, [program])

  function openEditor(session?: SessionWithPlan) {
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

  async function handleSave(input: SessionEditorSaveInput): Promise<boolean> {
    if (savingRef.current || saving) return false
    savingRef.current = true
    setSaving(true)
    setBanner(null)
    try {
      if (editingSession) {
        if (editingIndex < 0) throw new Error('missing session index')
        const patch = buildDesignerSessionPlanPatch(
          {
            planned_exercises: input.exercises,
            coach_notes: input.coach_notes,
            alternatives: input.alternatives,
            session_id: editingSession.id,
          },
          newDayAltId,
        )
        await designerUpdateSessionPlan(editingSession.date, editingIndex, patch)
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
        const payload = buildDesignerCreateSessionPayload(
          {
            date: input.date,
            day: input.day,
            week: `W${effectiveWeek}`,
            week_number: effectiveWeek,
            phase: selectedPhase ?? undefined,
            block,
            planned_exercises: input.exercises,
            coach_notes: input.coach_notes,
            alternatives: input.alternatives,
          },
          newDayAltId,
        )
        await designerCreateSession(payload)
      }
      try {
        await fetchLatestProgram()
      } catch {
        if (mountedRef.current) setError(true)
      }
      closeEditor()
      return true
    } catch {
      if (mountedRef.current) setBanner('designer.sessions.saveFailed')
      return false
    } finally {
      savingRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }

  async function handleDelete(index: number, sessionId: string | undefined): Promise<boolean> {
    if (!editingSession || index < 0 || savingRef.current || saving) return false
    savingRef.current = true
    setSaving(true)
    setBanner(null)
    try {
      await designerDeleteSession(editingSession.date, index, sessionId)
      try {
        await fetchLatestProgram()
      } catch {
        if (mountedRef.current) setError(true)
      }
      closeEditor()
      if (mountedRef.current) setBanner('designer.sessions.deleted')
      return true
    } catch {
      if (mountedRef.current) setBanner('designer.sessions.deleteFailed')
      return false
    } finally {
      savingRef.current = false
      if (mountedRef.current) setSaving(false)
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
      <Stack.Toolbar placement="right">
        {!readOnly && !loading && !error ? (
          <ToolbarButton
            icon="plus"
            androidIcon="add"
            label={t('designer.sessions.addSession')}
            onPress={() => { openEditor() }}
          />
        ) : null}
      </Stack.Toolbar>
      <ScrollView contentContainerStyle={styles.scroll} contentInsetAdjustmentBehavior="automatic">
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
                <MenuView
                  title={t('designer.sessions.week')}
                  actions={weekDropdownOptions.map(option => ({ id: option.value, title: option.label }))}
                  onPressAction={event => setWeek(Number(event.nativeEvent.event))}
                  testID="designer-sessions-week-select"
                >
                  <Pressable accessibilityRole="button" style={styles.weekLabelWrap}>
                    <Text style={[styles.weekLabel, { color: colors.textPrimary }]} numberOfLines={1}>
                      {`${t('designer.sessions.week')} ${effectiveWeek} · ${selectedPhase?.name ?? t('designer.sessions.unscheduled')}`}
                    </Text>
                    <Text style={[styles.weekDates, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                      {`${weekStart} → ${addDaysIso(weekStart, 6)}`}
                    </Text>
                  </Pressable>
                </MenuView>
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
                  <DesignerSessionCard
                    key={`${session.id ?? session.date}-${localIndex}`}
                    session={session}
                    localIndex={localIndex}
                    unit={unit}
                    readOnly={readOnly}
                    onEdit={openEditor}
                  />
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
  metaBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  prescriptionList: {
    gap: 4,
  },
  prescriptionLine: {
    fontSize: 13,
    lineHeight: 18,
  },
  exerciseBlock: {
    gap: 2,
  },
  exerciseCueLine: {
    fontSize: 12,
    lineHeight: 17,
    paddingLeft: 8,
  },
  exerciseSubLine: {
    fontSize: 12,
    lineHeight: 17,
    paddingLeft: 8,
  },
  dayAltsBlock: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  dayAltRow: {
    gap: 2,
  },
  dayAltHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dayAltLabel: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  dayAltCount: {
    fontSize: 12,
  },
  dayAltCue: {
    fontSize: 12,
    lineHeight: 17,
  },
  dayAltExercises: {
    fontSize: 12,
    lineHeight: 17,
  },
})
