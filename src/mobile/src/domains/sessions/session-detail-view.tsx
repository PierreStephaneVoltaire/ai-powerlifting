import type { Exercise, ExerciseSetData, FailedSetReason, Session, SessionWellness, SetStatus } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { ApiError } from '@/api/http'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import {
  clampWellnessScore,
  createDefaultWellness,
  deleteSession,
  editableSession,
  fetchProgram,
  fetchSession,
  finalizeSessionForSave,
  normalizeFailedSetReasons,
  normalizeSetData,
  normalizeSetStatuses,
  replaceSession,
  sessionIndexForRoute,
  validateRpeValues,
  withSetStatusFields,
} from './api'
import { phaseColor } from './phases'
import { RestTimerBar } from './rest-timer-bar'
import { useRestTimerManager } from './rest-timer-manager'
import { FailedSetReasonsEditor } from './failed-set-reasons'
import { SessionExerciseCard } from './session-exercise-card'
import { SessionSummaryCard } from './session-summary-card'
import { SessionWellnessCard } from './session-wellness-card'
import { isQueueableMutation, readDraft, saveDraft, sessionDraftKey } from './offline-store'
import { offlinePartition, queueSessionMutation } from './offline-sync'
import { SessionToolkitModal } from './session-toolkit-modal'
import { ExerciseHistoryView } from './exercise-history-view'
import { SessionMediaView } from './session-media-view'
import { AutoRegulationView } from './auto-regulation-view'
import { SessionNotesHelperView } from './session-notes-helper-view'
import type { RpeTable } from './toolkit-calcs'

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error'

function parseNumber(text: string): number | null {
  if (!text.trim()) return null
  const value = Number(text.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

function setDisplayValue(exercise: { sets_data?: ExerciseSetData[]; reps: number | null; kg: number | null; rpe?: number | null }, set: ExerciseSetData, field: keyof ExerciseSetData): string {
  const value = set[field] ?? (field === 'reps' ? exercise.reps : field === 'kg' ? exercise.kg : exercise.rpe) ?? null
  if (value === null) return ''
  return String(value)
}

export interface SessionDetailViewProps {
  testID?: string
}

export function SessionDetailView({ testID = 'session-detail-view' }: SessionDetailViewProps) {
  const colors = useThemeColors()
  const router = useRouter()
  const params = useLocalSearchParams<{ date?: string | string[]; index?: string | string[]; session?: string | string[] }>()
  const { readOnly: entryReadOnly, personPk, selectedAthlete } = useEntry()
  useRestTimerManager()

  const date = firstString(params.date)
  const indexParam = firstString(params.index)
  const sessionParam = firstString(params.session)

  const [status, setStatus] = useState<LoadStatus>('loading')
  const [baseline, setBaseline] = useState<Session | null>(null)
  const [localSession, setLocalSession] = useState<Session | null>(null)
  const [sessionIndex, setSessionIndex] = useState(-1)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [reasonTarget, setReasonTarget] = useState<{ exerciseIndex: number; setIndex: number } | null>(null)
  const [toolkitOpen, setToolkitOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [historyExerciseName, setHistoryExerciseName] = useState<string | null>(null)
  const [autoRegulationIndex, setAutoRegulationIndex] = useState<number | null>(null)
  const [notesHelperOpen, setNotesHelperOpen] = useState(false)
  const [e1rmRpeTable, setE1rmRpeTable] = useState<RpeTable>('rts')

  const hasChanges = useMemo(() => {
    if (!baseline || !localSession) return false
    return JSON.stringify(baseline) !== JSON.stringify(localSession)
  }, [baseline, localSession])

  const load = useCallback(async () => {
    if (!date) {
      setStatus('not-found')
      return
    }
    setStatus('loading')
    try {
      const program = await fetchProgram()
      setE1rmRpeTable(program.meta.e1rm_rpe_table ?? 'rts')
      const index = sessionIndexForRoute(program.sessions, date, indexParam, sessionParam)
      if (index < 0) {
        setStatus('not-found')
        return
      }
      const saved = await fetchSession(date, index, sessionParam ?? program.sessions[index]?.id)
      const normalized = editableSession(saved)
      setSessionIndex(index)
      setBaseline(normalized)
      setLocalSession(normalized)
      setDrafts({})
      setSaveError(null)
      setSavedAt(null)
      setStatus('ready')
      if (saved.id) {
        const partition = offlinePartition(personPk, selectedAthlete)
        const draft = await readDraft<Session>(sessionDraftKey(saved.id), partition).catch(() => undefined)
        if (draft?.value) setLocalSession(editableSession({ ...normalized, ...draft.value }))
      }
    } catch {
      setStatus('error')
    }
  }, [date, indexParam, sessionParam, personPk, selectedAthlete])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) return
      await load()
    })()
    return () => { active = false }
  }, [load])

  const readOnly = entryReadOnly || !localSession

  const updateSet = useCallback((exerciseIndex: number, setIndex: number, patch: Partial<ExerciseSetData>) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const exercises = previous.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const setData = normalizeSetData(exercise).map((set, current) =>
          current === setIndex ? { ...set, ...patch } : set,
        )
        const first = setData[0]
        return first
          ? { ...exercise, sets_data: setData, reps: first.reps ?? 0, kg: first.kg, rpe: first.rpe }
          : { ...exercise, sets_data: setData }
      })
      return { ...previous, exercises }
    })
  }, [])

  const handleDraftChange = useCallback((key: string, text: string) => {
    setDrafts(previous => ({ ...previous, [key]: text }))
    const [owner, second, third] = key.split(':')
    if (owner === 'session') {
      setLocalSession(previous => {
        if (!previous) return previous
        if (second === 'session_rpe') return { ...previous, session_rpe: parseNumber(text) }
        if (second === 'body_weight_kg') return { ...previous, body_weight_kg: parseNumber(text) }
        if (second === 'session_notes') return { ...previous, session_notes: text }
        return previous
      })
      return
    }
    const exerciseIndex = Number(owner)
    const setIndex = Number(second)
    if (!Number.isInteger(exerciseIndex) || !Number.isInteger(setIndex)) return
    const patch: Partial<ExerciseSetData> = {}
    if (third === 'reps') patch.reps = parseNumber(text)
    if (third === 'kg') patch.kg = parseNumber(text)
    if (third === 'rpe') patch.rpe = parseNumber(text)
    updateSet(exerciseIndex, setIndex, patch)
  }, [updateSet])

  const draftFor = useCallback((key: string): string => {
    if (key in drafts) return drafts[key]
    const [owner, second, third] = key.split(':')
    if (owner === 'session') {
      if (!localSession) return ''
      if (second === 'session_notes') return localSession.session_notes ?? ''
      const value = second === 'session_rpe' ? localSession.session_rpe : second === 'body_weight_kg' ? localSession.body_weight_kg : null
      return value == null ? '' : String(value)
    }
    const exerciseIndex = Number(owner)
    const setIndex = Number(second)
    const exercise = localSession?.exercises[exerciseIndex]
    if (!exercise) return ''
    const setData = normalizeSetData(exercise)
    return setDisplayValue(exercise, setData[setIndex] ?? { reps: null, kg: null, rpe: null }, third as keyof ExerciseSetData)
  }, [drafts, localSession])

  const toggleComplete = useCallback(() => {
    Alert.alert(
      localSession?.completed ? t('sessions.markIncompleteConfirm') : t('sessions.markDoneConfirm'),
      undefined,
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.confirm'),
          onPress: () => {
            setLocalSession(previous => {
              if (!previous) return previous
              const nextCompleted = !previous.completed
              return { ...previous, completed: nextCompleted, status: nextCompleted ? 'completed' : 'planned' }
            })
          },
        },
      ],
    )
  }, [localSession])

  const handleWellnessToggle = useCallback((enabled: boolean) => {
    setLocalSession(previous => {
      if (!previous) return previous
      if (!enabled) {
        const next = { ...previous }
        delete next.wellness
        return next
      }
      return { ...previous, wellness: createDefaultWellness(previous.wellness) }
    })
  }, [])

  const handleWellnessScoreChange = useCallback((field: keyof Omit<SessionWellness, 'recorded_at'>, value: number) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const current = previous.wellness ?? createDefaultWellness()
      const wellness: SessionWellness = { ...current, recorded_at: new Date().toISOString() }
      wellness[field] = clampWellnessScore(value)
      return { ...previous, wellness }
    })
  }, [])

  const updateSetStatus = useCallback((exerciseIndex: number, setIndex: number, status: SetStatus) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const exercises = previous.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const statuses = normalizeSetStatuses(exercise, previous.completed)
        statuses[setIndex] = status
        return withSetStatusFields({ ...exercise, set_statuses: statuses }, previous.completed)
      })
      return { ...previous, exercises }
    })
  }, [])

  const handleApplyAutoRegulation = useCallback((proposedExercises: Exercise[], reasoningNote: string) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const exercises = proposedExercises.map((proposed, index) => {
        if (index !== autoRegulationIndex) return previous.exercises[index] ?? proposed
        const note = reasoningNote.trim()
        const notes = [previous.exercises[index]?.notes ?? '', note].filter(Boolean).join('\n')
        return { ...proposed, notes }
      })
      return { ...previous, exercises }
    })
    setDrafts({})
    setAutoRegulationIndex(null)
  }, [autoRegulationIndex])

  const handleInsertNotesDraft = useCallback((notes: string) => {
    handleDraftChange('session:session_notes', notes)
  }, [handleDraftChange])

  const handleRequestReasons = useCallback((exerciseIndex: number, setIndex: number) => {
    setReasonTarget({ exerciseIndex, setIndex })
  }, [])

  const handleCancelReasons = useCallback(() => {
    setReasonTarget(null)
  }, [])

  const handleReasonsSave = useCallback((exerciseIndex: number, setIndex: number, reasons: FailedSetReason[]) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const exercises = previous.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const statuses = normalizeSetStatuses(exercise, previous.completed)
        statuses[setIndex] = 'failed'
        const failed_set_reasons = normalizeFailedSetReasons({ ...exercise, set_statuses: statuses }, statuses)
        failed_set_reasons[setIndex] = reasons
        return withSetStatusFields({ ...exercise, set_statuses: statuses, failed_set_reasons }, previous.completed)
      })
      return { ...previous, exercises }
    })
    setReasonTarget(null)
  }, [])

  const reasonInitial = useMemo(() => {
    if (!reasonTarget || !localSession) return []
    const exercise = localSession.exercises[reasonTarget.exerciseIndex]
    if (!exercise) return []
    const statuses = normalizeSetStatuses(exercise, localSession.completed)
    return normalizeFailedSetReasons(exercise, statuses)[reasonTarget.setIndex] ?? []
  }, [reasonTarget, localSession])

  const handleSave = useCallback(async () => {
    if (!localSession || !baseline || saving) return
    const rpeError = validateRpeValues(localSession)
    if (rpeError) {
      setSaveError(rpeError)
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const finalized = finalizeSessionForSave(localSession)
      const result = await replaceSession(baseline.date, sessionIndex, finalized)
      setBaseline(result.session)
      setLocalSession(editableSession(result.session))
      setDrafts({})
      setSavedAt(new Date().toISOString())
    } catch (error: unknown) {
      const offline = error instanceof TypeError || (error instanceof ApiError && error.status === 0)
      if (offline) {
        const partition = offlinePartition(personPk, selectedAthlete)
        const url = `/sessions/current/${encodeURIComponent(baseline.date)}/${sessionIndex}`
        const body = { ...finalizeSessionForSave(localSession), session_id: localSession.id }
        if (isQueueableMutation('PUT', url, body)) {
          if (localSession.id) await saveDraft(sessionDraftKey(localSession.id), finalizeSessionForSave(localSession), partition).catch(() => {})
          await queueSessionMutation({ method: 'PUT', url, data: body, partition }).catch(() => {})
          setBaseline(finalizeSessionForSave(localSession))
          setSavedAt(new Date().toISOString())
          setSaveError(t('sessions.savedOffline'))
        } else {
          setSaveError(t('sessions.saveFailed'))
        }
      } else {
        setSaveError(t('sessions.saveFailed'))
      }
    } finally {
      setSaving(false)
    }
  }, [localSession, baseline, saving, sessionIndex, personPk, selectedAthlete])

  const confirmDeleteSession = useCallback(() => {
    if (!baseline || deleting) return
    Alert.alert(t('sessions.deleteSessionTitle'), t('sessions.deleteSessionMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: async () => {
          setDeleting(true)
          try {
            await deleteSession(baseline.date, sessionIndex, baseline.id)
            router.back()
          } catch {
            setDeleting(false)
            Alert.alert(t('sessions.deleteFailed'))
          }
        },
      },
    ])
  }, [baseline, deleting, router, sessionIndex])

  usePreventRemove(hasChanges && !saving, ({ repeat }) => {
    Alert.alert(t('sessions.unsavedTitle'), t('sessions.unsavedMessage'), [
      { text: t('sessions.keepEditing'), style: 'cancel' },
      {
        text: t('sessions.discardChanges'),
        style: 'destructive',
        onPress: () => {
          repeat()
        },
      },
    ])
  })

  if (status === 'loading') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (status === 'not-found') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.sessionNotFound')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="session-detail-back"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.back')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  if (status === 'error' || !localSession || !baseline) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="session-detail-retry"
            onPress={() => { void load() }}
            style={({ pressed }) => [styles.backButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const phase = localSession.phase
  const accent = phase ? phaseColor(phase, []) : '#94a3b8'

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <RestTimerBar />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        onScroll={undefined}
      >
        <View style={[styles.header, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.headerDate, { color: colors.textPrimary }, tabularNums]}>
            {localSession.date} · {localSession.day}
          </Text>
          <View style={[styles.phasePill, { backgroundColor: colors.bgElevated }]}>
            <Text style={[styles.phaseText, { color: accent }]} numberOfLines={1}>
              {phase?.name || 'Session'}
            </Text>
          </View>
          <Text style={[styles.headerMeta, { color: colors.textSecondary }, tabularNums]}>
            {`${t('sessions.week')} ${localSession.week_number}`}
          </Text>
          {readOnly ? (
            <View style={[styles.readOnlyPill, { backgroundColor: colors.accentBlueDim }]}>
              <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('sessions.readOnly')}</Text>
            </View>
          ) : null}
          {!readOnly ? (
            <Pressable
              accessibilityRole="button"
              testID="session-toggle-complete"
              onPress={toggleComplete}
              style={({ pressed }) => [
                styles.completeButton,
                {
                  backgroundColor: localSession.completed ? colors.accent : colors.bgElevated,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={{ color: localSession.completed ? colors.onAccent : colors.textPrimary, fontSize: 13, fontWeight: '700' }}>
                {localSession.completed ? t('sessions.markIncomplete') : t('sessions.markDone')}
              </Text>
            </Pressable>
          ) : null}
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              testID="session-toolkit-open"
              onPress={() => setToolkitOpen(true)}
              style={({ pressed }) => [styles.toolkitButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('sessions.toolkit')}</Text>
            </Pressable>
            {!readOnly ? (
              <Pressable
                accessibilityRole="button"
                testID="session-delete"
                disabled={deleting}
                onPress={confirmDeleteSession}
                style={({ pressed }) => [
                  styles.toolkitButton,
                  { backgroundColor: colors.bgElevated, opacity: deleting ? 0.5 : pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '700' }}>{t('common.delete')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <SessionWellnessCard
          wellness={localSession.wellness}
          disabled={readOnly}
          onToggle={handleWellnessToggle}
          onScoreChange={handleWellnessScoreChange}
        />

        {localSession.exercises.length === 0 ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.noExercises')}</Text>
          </View>
        ) : (
          localSession.exercises.map((exercise, exerciseIndex) => (
            <SessionExerciseCard
              key={exercise.id ?? `${exercise.name}-${exerciseIndex}`}
              exercise={exercise}
              exerciseIndex={exerciseIndex}
              disabled={readOnly}
              sessionCompleted={localSession.completed}
              draftFor={draftFor}
              onDraftChange={handleDraftChange}
              onSetChange={updateSet}
              onStatusChange={updateSetStatus}
              onRequestReasons={handleRequestReasons}
              onHistoryPress={() => setHistoryExerciseName(exercise.name)}
              onAutoRegulatePress={!readOnly ? () => setAutoRegulationIndex(exerciseIndex) : undefined}
            />
          ))
        )}

        <SessionSummaryCard
          disabled={readOnly}
          draftFor={draftFor}
          onDraftChange={handleDraftChange}
          onNotesHelperPress={!readOnly ? () => setNotesHelperOpen(true) : undefined}
        />

        <SessionMediaView
          sessionDate={localSession.date}
          sessionId={localSession.id}
          disabled={readOnly}
        />

        {saveError ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.destructive }]}>
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{saveError}</Text>
          </View>
        ) : null}

        {savedAt && !hasChanges ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('sessions.saved')}</Text>
          </View>
        ) : null}

        {!readOnly ? (
          <Pressable
            accessibilityRole="button"
            testID="session-save"
            disabled={saving || !hasChanges}
            onPress={() => { void handleSave() }}
            style={({ pressed }) => [
              styles.saveButton,
              { backgroundColor: colors.accent, opacity: saving || !hasChanges ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.onAccent, fontSize: 16, fontWeight: '700' }}>
              {saving ? t('sessions.saving') : t('sessions.save')}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <SessionToolkitModal
        visible={toolkitOpen}
        onClose={() => setToolkitOpen(false)}
        exercises={localSession.exercises}
        rpeTable={e1rmRpeTable}
      />
      {historyExerciseName !== null ? (
        <ExerciseHistoryView
          exerciseName={historyExerciseName}
          excludeSessionId={localSession.id}
          onClose={() => setHistoryExerciseName(null)}
        />
      ) : null}
      {reasonTarget ? (
        <FailedSetReasonsEditor
          exerciseIndex={reasonTarget.exerciseIndex}
          setIndex={reasonTarget.setIndex}
          initialReasons={reasonInitial}
          onSave={handleReasonsSave}
          onCancel={handleCancelReasons}
        />
      ) : null}
      {autoRegulationIndex !== null && localSession.exercises[autoRegulationIndex] ? (
        <AutoRegulationView
          session={localSession}
          sessionIndex={sessionIndex}
          exerciseIndex={autoRegulationIndex}
          onClose={() => setAutoRegulationIndex(null)}
          onApply={handleApplyAutoRegulation}
        />
      ) : null}
      {notesHelperOpen ? (
        <SessionNotesHelperView
          session={localSession}
          sessionIndex={sessionIndex}
          currentNotes={localSession.session_notes ?? ''}
          onClose={() => setNotesHelperOpen(false)}
          onInsert={handleInsertNotesDraft}
        />
      ) : null}
    </View>
  )
}

function firstString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : value?.[0]
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 8,
  },
  header: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 6,
  },
  headerDate: {
    fontSize: 18,
    fontWeight: '700',
  },
  phasePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
  phaseText: {
    fontSize: 12,
    fontWeight: '700',
  },
  headerMeta: {
    fontSize: 13,
  },
  readOnlyPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  saveButton: {
    minHeight: 50,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
  },
  toolkitButton: {
    alignSelf: 'flex-start',
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  completeButton: {
    alignSelf: 'flex-start',
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
  },
})
