import type { Exercise, ExerciseSetData, FailedSetReason, GlossaryExercise, Session, SessionWellness, SetStatus } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocalSearchParams, usePreventRemove, useRouter, Stack } from 'expo-router'
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { ApiError } from '@/api/http'
import { fromDisplayWeight, toDisplayWeight, type WeightUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import { useEntry } from '@/domains/entry'
import { fetchGlossary } from '@/domains/glossary'
import { AssistantView } from '@/domains/assistant'
import { dayName } from '@/domains/designer/dates'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { SurfaceCard } from '@/ui/surface-card'
import {
  clampWellnessScore,
  createDefaultWellness,
  deleteSession,
  editableSession,
  fetchProgram,
  finalizeSessionForSave,
  normalizeFailedSetReasons,
  normalizeSetData,
  normalizeSetStatuses,
  replaceSession,
  sessionDateIndex,
  sessionIndexForRoute,
  validateRpeValues,
  withSetStatusFields,
} from './api'
import { phaseColor } from './phases'
import { RestTimerConfigurator } from './rest-timer-bar'
import { getRestTimerState } from './rest-timer'
import { useRestTimerManager } from './rest-timer-manager'
import { isQueueableMutation, readDraft, saveDraft, sessionDraftKey } from './offline-store'
import { offlinePartition, queueSessionMutation } from './offline-sync'
import { FailedSetReasonsEditor } from './failed-set-reasons'
import { SessionExerciseCard } from './session-exercise-card'
import { SessionSummaryCard } from './session-summary-card'
import { SessionToolkitModal } from './session-toolkit-modal'
import { ExerciseHistoryView } from './exercise-history-view'
import { SessionMediaView } from './session-media-view'
import { AutoRegulationView } from './auto-regulation-view'
import { SessionNotesHelperView } from './session-notes-helper-view'
import type { RpeTable } from './toolkit-calcs'

const WELLNESS_FIELDS: { key: keyof Omit<SessionWellness, 'recorded_at'>; labelKey: StringKey }[] = [
  { key: 'sleep', labelKey: 'sessions.wellnessSleep' },
  { key: 'soreness', labelKey: 'sessions.wellnessSoreness' },
  { key: 'mood', labelKey: 'sessions.wellnessMood' },
  { key: 'stress', labelKey: 'sessions.wellnessStress' },
  { key: 'energy', labelKey: 'sessions.wellnessEnergy' },
]

const TOOLBAR_TIMER_ICON =
  Platform.OS === 'android' ? require('../../../assets/images/toolbar-share.png') : 'timer'
const TOOLBAR_TOOLKIT_ICON =
  Platform.OS === 'android' ? require('../../../assets/images/toolbar-share.png') : 'wrench.and.screwdriver'
const TOOLBAR_ELLIPSIS_ICON =
  Platform.OS === 'android' ? require('../../../assets/images/toolbar-share.png') : 'ellipsis.circle'

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error'

function parseNumber(text: string): number | null {
  if (!text.trim()) return null
  const value = Number(text.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

function formatDraftWeight(kg: number, unit: WeightUnit): string {
  const converted = toDisplayWeight(kg, unit)
  const rounded = Math.round(converted * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function setDisplayValue(
  set: ExerciseSetData,
  field: keyof ExerciseSetData,
  unit: WeightUnit,
): string {
  const value = set[field] ?? null
  if (value === null) return ''
  if (field === 'kg' && typeof value === 'number') return formatDraftWeight(value, unit)
  return String(value)
}

interface WellnessCardProps {
  wellness: SessionWellness | undefined
  disabled: boolean
  onToggle: (enabled: boolean) => void
  onScoreChange: (field: keyof Omit<SessionWellness, 'recorded_at'>, value: number) => void
}

function WellnessCard({ wellness, disabled, onToggle, onScoreChange }: WellnessCardProps) {
  const colors = useThemeColors()
  return (
    <SurfaceCard testID="session-wellness-card" style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
          {t('sessions.wellness')}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{t('sessions.wellnessRecord')}</Text>
          <Switch
            value={Boolean(wellness)}
            onValueChange={onToggle}
            disabled={disabled}
            trackColor={{ false: colors.bgElevated, true: colors.accent }}
            testID={`session-wellness-${wellness ? 'record' : 'skip'}-switch`}
          />
        </View>
      </View>
      {wellness ? (
        <View style={{ gap: 8 }}>
          {WELLNESS_FIELDS.map(field => (
            <View
              key={field.key}
              testID={`session-wellness-row-${field.key}`}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 13, width: 76 }}>{t(field.labelKey)}</Text>
              <View style={{ flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'flex-end' }}>
                {([1, 2, 3, 4, 5] as const).map(score => {
                  const active = wellness[field.key] === score
                  return (
                    <Pressable
                      key={score}
                      disabled={disabled}
                      accessibilityRole="button"
                      testID={`session-wellness-score-${field.key}-${score}`}
                      onPress={() => { onScoreChange(field.key, score) }}
                      style={{
                        width: 34,
                        height: 32,
                        borderRadius: 8,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: active ? colors.accent : colors.bgElevated,
                      }}
                    >
                      <Text style={[{ color: active ? colors.onAccent : colors.textPrimary, fontSize: 13, fontWeight: '700' }, tabularNums]}>
                        {score}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('sessions.wellnessNone')}</Text>
      )}
    </SurfaceCard>
  )
}

export interface SessionDetailViewProps {
  testID?: string
}

export function SessionDetailView({ testID = 'session-detail-view' }: SessionDetailViewProps) {
  const [glossary, setGlossary] = useState<GlossaryExercise[]>([])
  useEffect(() => {
    let active = true
    fetchGlossary().then(entries => { if (active) setGlossary(entries) }).catch(() => undefined)
    return () => { active = false }
  }, [])
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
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
  const [dateDraft, setDateDraft] = useState('')
  const [sessionIndex, setSessionIndex] = useState(-1)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [reasonTarget, setReasonTarget] = useState<{ exerciseIndex: number; setIndex: number } | null>(null)
  const [toolkitOpen, setToolkitOpen] = useState(false)
  const [toolkitExercise, setToolkitExercise] = useState<number | null>(null)
  const [assistantExercise, setAssistantExercise] = useState<number | null>(null)
  const [restTimerOpen, setRestTimerOpen] = useState(false)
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
      if (index < 0 || !program.sessions[index]) {
        setStatus('not-found')
        return
      }
      const saved = program.sessions[index]
      const dateIndex = sessionDateIndex(program.sessions, saved)
      const normalized = editableSession(saved)
      setSessionIndex(dateIndex)
      setBaseline(normalized)
      setLocalSession(normalized)
      setDateDraft(normalized.date)
      setDrafts({})
      setSaveError(null)
      setSavedAt(null)
      setStatus('ready')
      if (saved.id) {
        const partition = offlinePartition(personPk, selectedAthlete)
        const draft = await readDraft<Session>(sessionDraftKey(saved.id), partition).catch(() => undefined)
        if (draft?.value) {
          setLocalSession(editableSession({ ...normalized, ...draft.value }))
          setDateDraft(draft.value.date ?? normalized.date)
        }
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
        if (second === 'body_weight_kg') {
          const value = parseNumber(text)
          return { ...previous, body_weight_kg: value === null ? null : fromDisplayWeight(value, unit) }
        }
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
    if (third === 'kg') {
      const parsed = parseNumber(text)
      patch.kg = parsed === null ? null : fromDisplayWeight(parsed, unit)
    }
    if (third === 'rpe') patch.rpe = parseNumber(text)
    updateSet(exerciseIndex, setIndex, patch)
  }, [updateSet, unit])

  const draftFor = useCallback((key: string): string => {
    if (key in drafts) return drafts[key]
    const [owner, second, third] = key.split(':')
    if (owner === 'session') {
      if (!localSession) return ''
      if (second === 'session_notes') return localSession.session_notes ?? ''
      const value = second === 'session_rpe' ? localSession.session_rpe : second === 'body_weight_kg' ? localSession.body_weight_kg : null
      if (second === 'body_weight_kg' && value != null) return formatDraftWeight(value, unit)
      return value == null ? '' : String(value)
    }
    const exerciseIndex = Number(owner)
    const setIndex = Number(second)
    const exercise = localSession?.exercises[exerciseIndex]
    if (!exercise) return ''
    const setData = normalizeSetData(exercise)
    return setDisplayValue(setData[setIndex] ?? { reps: null, kg: null, rpe: null }, third as keyof ExerciseSetData, unit)
  }, [drafts, localSession, unit])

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

  const patchExercise = useCallback((exerciseIndex: number, patch: Partial<Exercise>) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const exercises = previous.exercises.map((exercise, index) =>
        index === exerciseIndex ? { ...exercise, ...patch } : exercise,
      )
      return { ...previous, exercises }
    })
  }, [])

  const handleSetsChange = useCallback((exerciseIndex: number, sets: number) => {
    const nextCount = Math.max(1, Math.round(sets))
    setLocalSession(previous => {
      if (!previous) return previous
      const exercises = previous.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const statuses = normalizeSetStatuses(exercise, previous.completed)
        const reasons = normalizeFailedSetReasons(exercise, statuses)
        const data = normalizeSetData(exercise)
        const fallbackStatus: SetStatus = previous.completed ? 'completed' : 'pending'
        const last = data[data.length - 1] ?? { reps: exercise.reps ?? null, kg: exercise.kg ?? null, rpe: null }
        const nextStatuses = Array.from({ length: nextCount }, (_, i) => statuses[i] ?? fallbackStatus)
        const nextReasons = Array.from({ length: nextCount }, (_, i) => reasons[i] ?? [])
        const nextData = Array.from({ length: nextCount }, (_, i) => data[i] ?? { ...last, rpe: null })
        return withSetStatusFields(
          { ...exercise, sets: nextCount, set_statuses: nextStatuses, failed_set_reasons: nextReasons, sets_data: nextData },
          previous.completed,
        )
      })
      return { ...previous, exercises }
    })
    setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => {
      const [owner, index] = key.split(':')
      return owner !== String(exerciseIndex) || Number(index) < nextCount
    })))
  }, [])

  const handleRepModeChange = useCallback((exerciseIndex: number, mode: 'reps' | 'amrap' | 'minutes' | 'seconds') => {
    patchExercise(exerciseIndex, {
      rep_mode: mode === 'amrap' ? 'amrap' : undefined,
      rep_unit: mode === 'minutes' || mode === 'seconds' ? mode : 'reps',
    })
  }, [patchExercise])

  const handleMoveExercise = useCallback((exerciseIndex: number, direction: -1 | 1) => {
    const target = exerciseIndex + direction
    setLocalSession(previous => {
      if (!previous || target < 0 || target >= previous.exercises.length) return previous
      const exercises = [...previous.exercises]
      const [moved] = exercises.splice(exerciseIndex, 1)
      exercises.splice(target, 0, moved)
      return { ...previous, exercises }
    })
    setDrafts(previous => Object.fromEntries(Object.entries(previous).map(([key, value]) => {
      const [owner, ...rest] = key.split(':')
      const next = owner === String(exerciseIndex) ? target : owner === String(target) ? exerciseIndex : owner
      return [[next, ...rest].join(':'), value]
    })))
  }, [])

  const handleRemoveExercise = useCallback((exerciseIndex: number) => {
    setLocalSession(previous => {
      if (!previous) return previous
      return { ...previous, exercises: previous.exercises.filter((_, index) => index !== exerciseIndex) }
    })
    setDrafts(previous => Object.fromEntries(Object.entries(previous).flatMap(([key, value]) => {
      const [owner, ...rest] = key.split(':')
      if (owner === String(exerciseIndex)) return []
      const index = Number(owner)
      return [[[Number.isInteger(index) && index > exerciseIndex ? index - 1 : owner, ...rest].join(':'), value]]
    })))
  }, [])

  const handleAddExercise = useCallback(() => {
    setLocalSession(previous => {
      if (!previous) return previous
      const added: Exercise = withSetStatusFields(
        {
          id: `ex-${Date.now()}`,
          name: '',
          sets: 3,
          reps: 5,
          kg: null,
          notes: '',
          set_statuses: ['pending', 'pending', 'pending'],
          failed_set_reasons: [[], [], []],
        },
        previous.completed,
      )
      return { ...previous, exercises: [...previous.exercises, added] }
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
    setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key.split(':')[0] !== String(autoRegulationIndex))))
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
      setDateDraft(result.session.date)
      setDrafts({})
      setSavedAt(new Date().toISOString())
      if (result.session.date !== baseline.date) router.setParams({ date: result.session.date, session: result.session.id })
    } catch (error: unknown) {
      const offline = error instanceof TypeError || (error instanceof ApiError && error.status === 0)
      if (offline) {
        if (localSession.date !== baseline.date) {
          setSaveError(t('sessions.dateChangeOffline'))
          return
        }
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
  }, [localSession, baseline, saving, sessionIndex, personPk, selectedAthlete, router])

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
        <SurfaceCard style={styles.card}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.sessionNotFound')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="session-detail-back"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.back')}</Text>
          </Pressable>
        </SurfaceCard>
      </View>
    )
  }

  if (status === 'error' || !localSession || !baseline) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <SurfaceCard style={styles.card}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="session-detail-retry"
            onPress={() => { void load() }}
            style={({ pressed }) => [styles.backButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </SurfaceCard>
      </View>
    )
  }

  const phase = localSession.phase
  const accent = phase ? phaseColor(phase, []) : '#94a3b8'
  const timerActive = getRestTimerState().status !== 'idle'

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={TOOLBAR_TIMER_ICON}
          accessibilityLabel={t('restTimer.startAria')}
          tintColor={timerActive ? colors.accent : undefined}
          onPress={() => setRestTimerOpen(true)}
        />
        {!readOnly ? (
          <Stack.Toolbar.Button
            icon={TOOLBAR_TOOLKIT_ICON}
            accessibilityLabel={t('sessions.toolkit')}
            onPress={() => { setToolkitExercise(null); setToolkitOpen(true) }}
          />
        ) : null}
        {!readOnly ? (
          <Stack.Toolbar.Button
            variant="done"
            disabled={saving || !hasChanges}
            onPress={() => { void handleSave() }}
          >
            {saving ? t('sessions.saving') : t('sessions.save')}
          </Stack.Toolbar.Button>
        ) : null}
        {!readOnly ? (
          <Stack.Toolbar.Menu icon={TOOLBAR_ELLIPSIS_ICON} accessibilityLabel={t('sessions.moreActions')}>
            <Stack.Toolbar.MenuAction
              icon={localSession.completed ? 'arrow.uturn.backward' : 'checkmark.circle'}
              onPress={toggleComplete}
            >
              {localSession.completed ? t('sessions.markIncomplete') : t('sessions.markDone')}
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction onPress={() => setNotesHelperOpen(true)}>
              {t('sessions.notesHelper')}
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction destructive disabled={deleting} onPress={confirmDeleteSession}>
              {t('common.delete')}
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : null}
      </Stack.Toolbar>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
      >
        <ReadOnlyBanner />
        <View style={[styles.header, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={[styles.headerAccent, { backgroundColor: accent }]} />
          <View style={styles.headerBody}>
            {readOnly ? <Text style={[styles.headerDate, { color: colors.textPrimary }, tabularNums]}>{localSession.date} · {localSession.day}</Text> : (
              <TextInput
                value={dateDraft}
                onChangeText={setDateDraft}
                accessibilityLabel={t('designer.fields.date')}
                testID="session-date"
                style={[styles.headerDate, { color: colors.textPrimary }, tabularNums]}
                onEndEditing={({ nativeEvent }) => {
                  const value = nativeEvent.text.trim()
                  const parsed = new Date(`${value}T00:00:00Z`)
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
                    Alert.alert(t('sessions.invalidDate'))
                    setDateDraft(localSession.date)
                    return
                  }
                  setLocalSession(previous => previous ? { ...previous, date: value, day: dayName(value) } : previous)
                }}
              />
            )}
            <View style={styles.headerMetaRow}>
              <View style={[styles.phasePill, { backgroundColor: colors.bgElevated }]}>
                <Text style={[styles.phaseText, { color: accent }]} numberOfLines={1}>
                  {phase?.name || t('sessions.fallbackName')}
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
            </View>
          </View>
        </View>

        <WellnessCard
          wellness={localSession.wellness}
          disabled={readOnly}
          onToggle={handleWellnessToggle}
          onScoreChange={handleWellnessScoreChange}
        />

        {localSession.exercises.length === 0 ? (
          <SurfaceCard style={styles.card}>
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.noExercises')}</Text>
          </SurfaceCard>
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
              onToolkitPress={!readOnly ? () => { setToolkitExercise(exerciseIndex); setToolkitOpen(true) } : undefined}
              onAssistantPress={!readOnly && !hasChanges && !saving ? () => setAssistantExercise(exerciseIndex) : undefined}
              onNameChange={(index, name) => patchExercise(index, { name })}
              exerciseNames={glossary.map(entry => entry.name)}
              onSetsChange={handleSetsChange}
              onRepModeChange={handleRepModeChange}
              onNotesChange={(index, notes) => patchExercise(index, { notes })}
              onMove={handleMoveExercise}
              onRemove={handleRemoveExercise}
              isFirst={exerciseIndex === 0}
              isLast={exerciseIndex === localSession.exercises.length - 1}
            />
          ))
        )}

        {!readOnly ? (
          <Pressable
            accessibilityRole="button"
            testID="session-add-exercise"
            onPress={handleAddExercise}
            style={({ pressed }) => [styles.addExercise, { borderColor: colors.borderSubtle, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('sessions.addExercise')}</Text>
          </Pressable>
        ) : null}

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
          <SurfaceCard style={styles.card}>
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{saveError}</Text>
          </SurfaceCard>
        ) : null}

        {savedAt && !hasChanges ? (
          <SurfaceCard style={styles.card}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('sessions.saved')}</Text>
          </SurfaceCard>
        ) : null}
      </ScrollView>
      <RestTimerConfigurator open={restTimerOpen} onDismiss={() => setRestTimerOpen(false)} />
      <Modal visible={assistantExercise !== null} onRequestClose={() => setAssistantExercise(null)} animationType="slide">
        <View style={[styles.screen, { backgroundColor: colors.bgBase, paddingTop: 48 }]}>
          <Pressable accessibilityRole="button" onPress={() => setAssistantExercise(null)} style={{ padding: 16 }}>
            <Text style={{ color: colors.accent }}>{t('common.close')}</Text>
          </Pressable>
          {assistantExercise !== null ? <AssistantView context={{ session_date: localSession.date, session_index: sessionIndex, exercise_index: assistantExercise }} onApplied={() => { void load() }} /> : null}
        </View>
      </Modal>
      <SessionToolkitModal
        key={toolkitExercise === null ? 'all' : `exercise-${toolkitExercise}`}
        visible={toolkitOpen}
        onClose={() => setToolkitOpen(false)}
        exercises={toolkitExercise === null ? localSession.exercises : localSession.exercises.filter((_, index) => index === toolkitExercise)}
        rpeTable={e1rmRpeTable}
        directPlates={toolkitExercise !== null}
        barbell={toolkitExercise === null || (() => {
          const name = localSession.exercises[toolkitExercise]?.name.trim().toLowerCase()
          const entry = glossary.find(item => item.name.trim().toLowerCase() === name)
          return !entry || entry.equipment === 'barbell' || entry.equipment === 'hex_bar'
        })()}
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
    paddingBottom: 48,
  },
  card: {
    gap: 8,
  },
  addExercise: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
    alignItems: 'stretch',
  },
  headerAccent: {
    width: 4,
    borderRadius: 2,
  },
  headerBody: {
    flex: 1,
    gap: 8,
  },
  headerDate: {
    fontSize: 18,
    fontWeight: '700',
  },
  headerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  phasePill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    borderCurve: 'continuous',
  },
  phaseText: {
    fontSize: 12,
    fontWeight: '700',
  },
  headerMeta: {
    fontSize: 13,
  },
  readOnlyPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    borderCurve: 'continuous',
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  wellnessLabel: {
    fontSize: 13,
    minWidth: 110,
  },
  wellnessValue: {
    fontSize: 14,
    fontWeight: '600',
    minWidth: 36,
    textAlign: 'right',
  },
  wellnessNone: {
    fontSize: 13,
  },
})
