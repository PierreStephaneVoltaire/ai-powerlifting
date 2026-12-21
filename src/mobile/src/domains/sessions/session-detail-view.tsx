import type { Exercise, ExerciseSetData, FailedSetReason, GlossaryExercise, SessionWellness, SetStatus } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocalSearchParams, usePreventRemove, useRouter, Stack } from 'expo-router'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { BottomSheet, Host, Slider, Switch as NativeSwitch } from '@expo/ui'
import { MenuView, type MenuAction } from '@expo/ui/community/menu'
import { DateField } from '@/ui/date-field'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { ApiError } from '@/api/http'
import { fromDisplayWeight, toDisplayWeight, type WeightUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import { useEntry } from '@/domains/entry'
import { fetchGlossary } from '@/domains/glossary'
import { AssistantView } from '@/domains/assistant'
import { dayName, formatIsoDate, parseIsoDate } from '@/domains/designer/dates'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { AppIcon } from '@/ui/app-icon'
import { ToolbarButton } from '@/ui/toolbar-actions'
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
  updateSessionPlan,
  validateRpeValues,
  withSetStatusFields,
} from './api'
import {
  buildDaySwapPlan,
  buildExerciseSwapPlan,
  hasLoggedExerciseWork,
  initialActiveDayMeta,
  matchPlannedExercises,
  plannedExerciseToLoggedExercise,
  sanitizeSessionPlanPatch,
  sessionPlanEndpointPath,
  type ActiveDayOptionMeta,
  type SessionPlanPatch,
  type SessionWithPlan,
} from './session-plan'
import { SessionActivePlanSection, SessionCoachCueCard } from './session-plan-panel'
import { phaseColor } from './phases'
import { RestTimerConfigurator } from './rest-timer-bar'
import { useRestTimer } from './rest-timer'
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

interface SessionWellnessSheetProps {
  open: boolean
  wellness: SessionWellness | undefined
  disabled: boolean
  onDismiss: () => void
  onToggle: (enabled: boolean) => void
  onScoreChange: (field: keyof Omit<SessionWellness, 'recorded_at'>, value: number) => void
}

function SessionWellnessSheet({ open, wellness, disabled, onDismiss, onToggle, onScoreChange }: SessionWellnessSheetProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  return (
    <BottomSheet isPresented={open} onDismiss={onDismiss} snapPoints={['half']} contentPadding={0} testID="session-wellness-sheet">
      <View style={{ gap: 12, paddingHorizontal: 20, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Text style={{ color: colors.textPrimary, fontSize: 17, fontWeight: '700' }}>{t('sessions.wellness')}</Text>
          <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
            <NativeSwitch
              label=""
              value={Boolean(wellness)}
              onValueChange={onToggle}
              disabled={disabled}
              testID={`session-wellness-${wellness ? 'record' : 'skip'}-switch`}
            />
          </Host>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('sessions.wellnessSheetHint')}</Text>
        {wellness ? (
          <View style={{ gap: 10 }}>
            {WELLNESS_FIELDS.map(field => {
              const score = wellness[field.key]
              return (
                <View key={field.key} testID={`session-wellness-row-${field.key}`} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '600' }}>{t(field.labelKey)}</Text>
                    <Text style={[{ color: colors.textPrimary, fontSize: 13, fontWeight: '700' }, tabularNums]}>{score}</Text>
                  </View>
                  <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} style={{ height: 36 }}>
                    <Slider
                      value={score}
                      min={1}
                      max={5}
                      step={1}
                      disabled={disabled}
                      onValueChange={value => onScoreChange(field.key, Math.round(value))}
                      testID={`session-wellness-score-${field.key}`}
                    />
                  </Host>
                </View>
              )
            })}
          </View>
        ) : (
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('sessions.wellnessNone')}</Text>
        )}
      </View>
    </BottomSheet>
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
  const restTimer = useRestTimer()
  useRestTimerManager()

  const date = firstString(params.date)
  const indexParam = firstString(params.index)
  const sessionParam = firstString(params.session)

  const [status, setStatus] = useState<LoadStatus>('loading')
  const [baseline, setBaseline] = useState<SessionWithPlan | null>(null)
  const [localSession, setLocalSession] = useState<SessionWithPlan | null>(null)
  const [hadServerExercises, setHadServerExercises] = useState(false)
  const [activeDayMeta, setActiveDayMeta] = useState<ActiveDayOptionMeta>({
    id: 'primary',
    label: t('sessions.primaryWorkout'),
  })
  const [swapping, setSwapping] = useState(false)
  const [swapNotice, setSwapNotice] = useState<string | null>(null)
  const [swapError, setSwapError] = useState<string | null>(null)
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
  const [wellnessOpen, setWellnessOpen] = useState(false)
  const [videosOpen, setVideosOpen] = useState(false)
  const [rescheduleOpen, setRescheduleOpen] = useState(false)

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
      const saved = program.sessions[index] as SessionWithPlan
      const dateIndex = sessionDateIndex(program.sessions, saved)
      const normalized = editableSession(saved) as SessionWithPlan
      setSessionIndex(dateIndex)
      setHadServerExercises(saved.exercises.length > 0)
      setActiveDayMeta(initialActiveDayMeta(saved, t('sessions.primaryWorkout')))
      setBaseline(normalized)
      setLocalSession(normalized)
      setDrafts({})
      setSaveError(null)
      setSavedAt(null)
      setSwapNotice(null)
      setSwapError(null)
      setStatus('ready')
      if (saved.id) {
        const partition = offlinePartition(personPk, selectedAthlete)
        const draft = await readDraft<SessionWithPlan>(sessionDraftKey(saved.id), partition).catch(() => undefined)
        if (draft?.value) {
          setLocalSession(editableSession({ ...normalized, ...draft.value }) as SessionWithPlan)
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
      const finalized = finalizeSessionForSave(localSession) as SessionWithPlan
      const result = await replaceSession(baseline.date, sessionIndex, finalized)
      const savedSession = result.session as SessionWithPlan
      setHadServerExercises(savedSession.exercises.length > 0)
      setBaseline(savedSession)
      setLocalSession(editableSession(savedSession) as SessionWithPlan)
      setDrafts({})
      setSavedAt(new Date().toISOString())
      if (savedSession.date !== baseline.date) router.setParams({ date: savedSession.date, session: savedSession.id })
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

  const persistPlanSwap = useCallback(async (
    patch: SessionPlanPatch,
    nextSession: SessionWithPlan,
    nextDayMeta?: ActiveDayOptionMeta,
  ) => {
    if (!baseline || !localSession || swapping || readOnly) return
    const preserveLogged = hasLoggedExerciseWork(localSession, hadServerExercises) || hasChanges
    const nextPlanState = {
      planned_exercises: nextSession.planned_exercises,
      ...(patch.coach_notes !== undefined ? { coach_notes: nextSession.coach_notes } : {}),
      ...(patch.alternatives !== undefined ? { alternatives: nextSession.alternatives } : {}),
    }
    const buildUpdatedSession = (base: SessionWithPlan): SessionWithPlan => {
      if (preserveLogged) {
        return { ...base, ...nextPlanState }
      }
      const hydrated = editableSession({ ...base, ...nextPlanState, exercises: [] }) as SessionWithPlan
      return hydrated
    }

    setSwapping(true)
    setSwapError(null)
    setSwapNotice(null)
    try {
      await updateSessionPlan(baseline.date, sessionIndex, patch)
      const updatedBaseline = buildUpdatedSession(baseline)
      const updatedLocal = buildUpdatedSession(localSession)
      setBaseline(updatedBaseline)
      setLocalSession(updatedLocal)
      if (!preserveLogged) setDrafts({})
      if (nextDayMeta) setActiveDayMeta(nextDayMeta)
      setSwapNotice(t('sessions.planSwapped'))
    } catch (error: unknown) {
      const offline = error instanceof TypeError || (error instanceof ApiError && error.status === 0)
      const url = sessionPlanEndpointPath(baseline.date, sessionIndex)
      const cleanPatch = sanitizeSessionPlanPatch(patch)
      if (offline && isQueueableMutation('PUT', url, cleanPatch)) {
        const partition = offlinePartition(personPk, selectedAthlete)
        const updatedBaseline = buildUpdatedSession(baseline)
        const updatedLocal = buildUpdatedSession(localSession)
        if (localSession.id) {
          await saveDraft(sessionDraftKey(localSession.id), updatedLocal, partition).catch(() => {})
        }
        await queueSessionMutation({ method: 'PUT', url, data: cleanPatch, partition }).catch(() => {})
        setBaseline(updatedBaseline)
        setLocalSession(updatedLocal)
        if (!preserveLogged) setDrafts({})
        if (nextDayMeta) setActiveDayMeta(nextDayMeta)
        setSwapNotice(t('sessions.planSwappedOffline'))
      } else {
        setSwapError(error instanceof Error && error.message ? error.message : t('sessions.planSwapFailed'))
      }
    } finally {
      setSwapping(false)
    }
  }, [baseline, hadServerExercises, hasChanges, localSession, personPk, readOnly, selectedAthlete, sessionIndex, swapping])

  const handleExerciseSwap = useCallback((plannedIndex: number, alternativeIndex: number) => {
    if (!localSession) return
    const result = buildExerciseSwapPlan(localSession, plannedIndex, alternativeIndex)
    if (!result) return
    void persistPlanSwap(result.patch, result.nextSession)
  }, [localSession, persistPlanSwap])

  const handleDaySwap = useCallback((alternativeIndex: number) => {
    if (!localSession) return
    const result = buildDaySwapPlan(localSession, alternativeIndex, activeDayMeta)
    if (!result) return
    void persistPlanSwap(result.patch, result.nextSession, result.nextActiveDayMeta)
  }, [activeDayMeta, localSession, persistPlanSwap])

  const handleLogPlannedExercise = useCallback((plannedIndex: number) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const planned = previous.planned_exercises?.[plannedIndex]
      if (!planned) return previous
      const added = withSetStatusFields(
        plannedExerciseToLoggedExercise(planned, `ex-${Date.now()}-${plannedIndex}`),
        previous.completed,
      )
      return { ...previous, exercises: [...previous.exercises, added] }
    })
  }, [])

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
  const timerActive = restTimer.status !== 'idle'
  const plannedExercises = localSession.planned_exercises ?? []
  const dayAlternatives = localSession.alternatives ?? []
  const { matchedPlannedByExerciseIndex, unmatchedPlannedIndices } = matchPlannedExercises(
    localSession.exercises,
    plannedExercises,
  )
  const totalSets = localSession.exercises.reduce((sum, exercise) => sum + (exercise.sets ?? 0), 0)
  const activeExerciseIndex = localSession.exercises.findIndex(exercise =>
    normalizeSetStatuses(exercise, localSession.completed).some(status => status === 'pending'))
  const wellnessMean = localSession.wellness
    ? Math.round(((localSession.wellness.sleep + localSession.wellness.soreness + localSession.wellness.mood + localSession.wellness.stress + localSession.wellness.energy) / 5) * 10) / 10
    : null
  const bodyWeightLabel = draftFor('session:body_weight_kg')
  const sessionRpeLabel = draftFor('session:session_rpe')
  const summaryLine = [
    `${localSession.exercises.length} ${t('sessions.exercises')}`,
    `${totalSets} ${t('sessions.setsShort')}`,
    wellnessMean !== null ? `${t('sessions.wellness')} ${wellnessMean}/5` : null,
    bodyWeightLabel ? `BW ${bodyWeightLabel} ${unit}` : null,
    sessionRpeLabel ? `RPE ${sessionRpeLabel}` : null,
  ].filter(Boolean).join(' · ')

  const sessionMenuActions: MenuAction[] = [
    { id: 'mark', title: localSession.completed ? t('sessions.markIncomplete') : t('sessions.markDone') },
    { id: 'reschedule', title: t('sessions.rowReschedule') },
    { id: 'notes-helper', title: t('sessions.notesHelper') },
    { id: 'delete', title: t('common.delete'), attributes: { destructive: true } },
  ]

  const runSessionMenuAction = (id: string) => {
    if (id === 'mark') toggleComplete()
    else if (id === 'reschedule') setRescheduleOpen(true)
    else if (id === 'notes-helper') setNotesHelperOpen(true)
    else if (id === 'delete') confirmDeleteSession()
  }

  const handleReschedule = (date: Date) => {
    const value = formatIsoDate(date)
    const parsed = new Date(`${value}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      Alert.alert(t('sessions.invalidDate'))
      return
    }
    setLocalSession(previous => previous ? { ...previous, date: value, day: dayName(value) } : previous)
  }

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <Stack.Toolbar placement="right">
        <ToolbarButton
          icon="timer"
          androidIcon="timer"
          label={t('sessions.manualTimer')}
          active={timerActive}
          onPress={() => setRestTimerOpen(true)}
        />
        {!readOnly ? (
          <ToolbarButton
            icon="wrench.and.screwdriver"
            androidIcon="build"
            label={t('sessions.toolkit')}
            onPress={() => { setToolkitExercise(null); setToolkitOpen(true) }}
          />
        ) : null}
        <ToolbarButton
          icon="heart.text.square"
          androidIcon="favorite"
          label={t('sessions.wellness')}
          onPress={() => setWellnessOpen(true)}
        />
        <ToolbarButton
          icon="video"
          androidIcon="videocam"
          label={t('sessions.videos')}
          onPress={() => setVideosOpen(true)}
        />
        {!readOnly ? (
          <ToolbarButton
            filled
            icon="checkmark"
            androidIcon="save"
            label={saving ? t('sessions.saving') : t('sessions.save')}
            disabled={saving || !hasChanges}
            onPress={() => { void handleSave() }}
          />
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
            <View style={styles.headerTopRow}>
              <Text style={[styles.headerDate, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
                {formatSessionHeading(localSession.date)}
              </Text>
              <View style={[styles.phasePill, { backgroundColor: colors.bgElevated }]}>
                <Text style={[styles.phaseText, { color: accent }]} numberOfLines={1}>
                  {phase?.name || t('sessions.fallbackName')}
                </Text>
              </View>
              <Text style={[styles.headerMeta, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                {`W${localSession.week_number}`}
              </Text>
              {readOnly ? (
                <View style={[styles.readOnlyPill, { backgroundColor: colors.accentBlueDim }]}>
                  <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('sessions.readOnly')}</Text>
                </View>
              ) : null}
              <View style={styles.headerSpacer} />
              {!readOnly ? (
                <MenuView
                  title={formatSessionHeading(localSession.date)}
                  actions={sessionMenuActions}
                  onPressAction={event => runSessionMenuAction(event.nativeEvent.event)}
                  testID="session-menu"
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('sessions.moreActions')}
                    hitSlop={8}
                    style={({ pressed }) => [styles.headerMenuButton, { opacity: pressed ? 0.7 : 1 }]}
                  >
                    <AppIcon ios="ellipsis.circle" android="more_horiz" size={20} color={colors.accent} />
                  </Pressable>
                </MenuView>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('sessions.summaryEdit')}
              testID="session-summary-line"
              onPress={() => setWellnessOpen(true)}
              style={({ pressed }) => [styles.summaryLine, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.summaryText, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                {summaryLine}
              </Text>
              <AppIcon ios="pencil" android="edit" size={13} color={colors.accent} />
            </Pressable>
          </View>
        </View>

        <SessionCoachCueCard
          coachNotes={localSession.coach_notes}
          alternatives={dayAlternatives}
          activeDayMeta={activeDayMeta}
          disabled={readOnly}
          swapping={swapping}
          onSwapDay={handleDaySwap}
        />

        {swapError ? (
          <SurfaceCard testID="session-swap-error" style={styles.card}>
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{swapError}</Text>
          </SurfaceCard>
        ) : null}

        {swapNotice ? (
          <SurfaceCard testID="session-swap-notice" style={styles.card}>
            <Text style={{ color: colors.accent, fontSize: 13 }}>{swapNotice}</Text>
          </SurfaceCard>
        ) : null}

        <SessionActivePlanSection
          plannedExercises={plannedExercises}
          unmatchedIndices={unmatchedPlannedIndices}
          disabled={readOnly}
          swapping={swapping}
          onSwapExercise={handleExerciseSwap}
          onLogPlannedExercise={handleLogPlannedExercise}
        />

        {localSession.exercises.length === 0 ? (
          <SurfaceCard style={styles.card}>
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.noExercises')}</Text>
          </SurfaceCard>
        ) : (
          localSession.exercises.map((exercise, exerciseIndex) => {
            const matchedPlannedIndex = matchedPlannedByExerciseIndex[exerciseIndex]
            const matchedPlanned = matchedPlannedIndex != null ? plannedExercises[matchedPlannedIndex] : undefined
            return (
              <SessionExerciseCard
                key={exercise.id ?? `${exercise.name}-${exerciseIndex}`}
                exercise={exercise}
                exerciseIndex={exerciseIndex}
                disabled={readOnly}
                sessionCompleted={localSession.completed}
                active={exerciseIndex === activeExerciseIndex}
                coachNotes={matchedPlanned?.coach_notes}
                substitutes={matchedPlanned?.alternatives}
                swapping={swapping}
                onSwapSubstitute={
                  matchedPlannedIndex != null && !readOnly
                    ? subIndex => handleExerciseSwap(matchedPlannedIndex, subIndex)
                    : undefined
                }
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
            )
          })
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
      <SessionWellnessSheet
        open={wellnessOpen}
        wellness={localSession.wellness}
        disabled={readOnly}
        onDismiss={() => setWellnessOpen(false)}
        onToggle={handleWellnessToggle}
        onScoreChange={handleWellnessScoreChange}
      />
      <BottomSheet isPresented={rescheduleOpen} onDismiss={() => setRescheduleOpen(false)} snapPoints={['half']} contentPadding={0} testID="session-reschedule-sheet">
        <View style={styles.sheetColumn}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('sessions.rescheduleTitle')}</Text>
          <DateField
            value={parseIsoDate(localSession.date)}
            display="inline"
            accentColor={colors.accent}
            onValueChange={(date) => handleReschedule(date)}
            testID="session-reschedule-picker"
          />
        </View>
      </BottomSheet>
      <BottomSheet isPresented={videosOpen} onDismiss={() => setVideosOpen(false)} snapPoints={['half', 'full']} contentPadding={0} testID="session-videos-sheet">
        <View style={styles.sheetColumnWide}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('sessions.videos')}</Text>
          {videosOpen ? (
            <SessionMediaView sessionDate={localSession.date} sessionId={localSession.id} disabled={readOnly} />
          ) : null}
        </View>
      </BottomSheet>
      <BottomSheet isPresented={assistantExercise !== null} onDismiss={() => setAssistantExercise(null)} snapPoints={['full']} contentPadding={0} testID="session-assistant-sheet">
        <View style={styles.sheetColumnWide}>
          <Pressable accessibilityRole="button" onPress={() => setAssistantExercise(null)} style={styles.sheetClose}>
            <Text style={{ color: colors.accent }}>{t('common.close')}</Text>
          </Pressable>
          {assistantExercise !== null ? <AssistantView context={{ session_date: localSession.date, session_index: sessionIndex, exercise_index: assistantExercise }} onApplied={() => { void load() }} /> : null}
        </View>
      </BottomSheet>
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

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function formatSessionHeading(dateStr: string): string {
  const date = parseIsoDate(dateStr)
  if (Number.isNaN(date.getTime())) return dateStr
  return `${WEEKDAYS_SHORT[date.getDay()]}, ${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}`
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    alignItems: 'stretch',
    minHeight: 52,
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
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 28,
  },
  headerSpacer: {
    flex: 1,
  },
  headerMenuButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 24,
  },
  summaryText: {
    flex: 1,
    fontSize: 12,
  },
  sheetColumn: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 12,
  },
  sheetColumnWide: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetClose: {
    minHeight: 44,
    justifyContent: 'center',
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
