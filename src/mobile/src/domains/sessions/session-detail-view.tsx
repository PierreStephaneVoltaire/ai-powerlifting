import type { Exercise, ExerciseSetData, FailedSetReason, GlossaryExercise, LastMealTiming, Session, SessionWellness, SetStatus, WellnessScoreKey } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocalSearchParams, usePreventRemove, useRouter, Stack } from 'expo-router'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { BottomSheet, Host, Slider, Switch as NativeSwitch } from '@expo/ui'
import { MenuView, type MenuAction } from '@expo/ui/community/menu'
import { DateField } from '@/ui/date-field'
import { DropdownSelect } from '@/ui/dropdown-select'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { ApiError } from '@/api/http'
import { formatDistanceNumber, fromDisplayDistance, fromDisplayWeight, toDisplayWeight, type WeightUnit } from '@/lib/units'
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
  executePlanSwapTransaction,
  initialActiveDayMeta,
  matchPlannedExercises,
  plannedExerciseToLoggedExercise,
  type ActiveDayOptionMeta,
  type SessionEditorState,
  type SessionPlanPatch,
  type SessionWithPlan,
} from './session-plan'
import { SessionActivePlanSection, SessionCoachCueCard } from './session-plan-panel'
import { phaseColor } from './phases'
import { RestTimerConfigurator } from './rest-timer-bar'
import { useRestTimer } from './rest-timer'
import { useRestTimerManager } from './rest-timer-manager'
import {
  canonicalSnapshot,
  draftBindingFromDraft,
  isQueueableMutation,
  readDraft,
  saveDraft,
  sessionDraftKey,
} from './offline-store'
import { offlinePartition, queueSessionMutation } from './offline-sync'
import { FailedSetReasonsEditor } from './failed-set-reasons'
import { SessionExerciseCard } from './session-exercise-card'
import { SessionSummaryCard } from './session-summary-card'
import { SessionToolkitModal } from './session-toolkit-modal'
import { ExerciseHistoryView } from './exercise-history-view'
import { SessionMediaView } from './session-media-view'
import { AutoRegulationView } from './auto-regulation-view'
import { SessionNotesHelperView } from './session-notes-helper-view'
import { E1rmPlausibilitySheet } from './e1rm-plausibility-sheet'
import { checkSessionE1rmPlausibility, type E1rmOutlier, type SbdLift } from './e1rm-plausibility'
import type { RpeTable } from './toolkit-calcs'
import { LAST_MEAL_OPTIONS, WELLNESS_SCORE_FIELDS, parseLastMealValue, wellnessAverage } from './wellness'
import { WellnessInfoButton } from './wellness-info-button'

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error'

const EMPTY_DRAFTS: Record<string, string> = {}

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
  if (field === 'distance_km' && typeof value === 'number') return formatDistanceNumber(value, unit)
  return String(value)
}

interface SessionWellnessSheetProps {
  open: boolean
  wellness: SessionWellness | undefined
  disabled: boolean
  onDismiss: () => void
  onToggle: (enabled: boolean) => void
  onScoreChange: (field: WellnessScoreKey, value: number) => void
  onLastMealChange: (lastMeal: LastMealTiming | undefined) => void
}

function SessionWellnessSheet({ open, wellness, disabled, onDismiss, onToggle, onScoreChange, onLastMealChange }: SessionWellnessSheetProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const mealOptions = LAST_MEAL_OPTIONS.map(option => ({
    value: option.value,
    label: t(option.labelKey),
  }))
  return (
    <BottomSheet isPresented={open} onDismiss={onDismiss} snapPoints={['half', 'full']} contentPadding={0} testID="session-wellness-sheet">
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
        {wellness ? (
          <View style={{ gap: 10 }}>
            {WELLNESS_SCORE_FIELDS.map(field => {
              const score = wellness[field.key]
              return (
                <View key={field.key} testID={`session-wellness-row-${field.key}`} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '600' }}>{t(field.labelKey)}</Text>
                      <WellnessInfoButton
                        title={t(field.labelKey)}
                        description={t(field.tooltipKey)}
                        testID={`session-wellness-info-${field.key}`}
                      />
                    </View>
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
            <View testID="session-wellness-row-last-meal" style={{ gap: 6, paddingTop: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '600' }}>{t('sessions.lastMeal')}</Text>
                <WellnessInfoButton
                  title={t('sessions.lastMeal')}
                  description={t('sessions.lastMealHint')}
                  testID="session-wellness-info-last-meal"
                />
              </View>
              <DropdownSelect
                value={wellness.last_meal ?? ''}
                options={mealOptions}
                onChange={value => onLastMealChange(parseLastMealValue(value))}
                disabled={disabled}
                placeholder={t('sessions.lastMealBlank')}
                testID="session-wellness-last-meal"
              />
            </View>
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
  const [editorState, setEditorState] = useState<SessionEditorState | null>(null)
  const editorStateRef = useRef<SessionEditorState | null>(null)
  const savingRef = useRef(false)
  const swappingRef = useRef(false)
  const deletingRef = useRef(false)
  const loadGenerationRef = useRef(0)
  const [activeDayMeta, setActiveDayMeta] = useState<ActiveDayOptionMeta>({
    id: 'primary',
    label: t('sessions.primaryWorkout'),
  })
  const [swapping, setSwapping] = useState(false)
  const [swapNotice, setSwapNotice] = useState<string | null>(null)
  const [swapError, setSwapError] = useState<string | null>(null)
  const [sessionIndex, setSessionIndex] = useState(-1)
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
  const [plausibilityOutliers, setPlausibilityOutliers] = useState<E1rmOutlier[]>([])
  const programSessionsRef = useRef<Session[]>([])
  const programCurrentMaxesRef = useRef<Partial<Record<SbdLift, number | null>> | null>(null)
  const e1rmRpeTableRef = useRef<RpeTable>('rts')
  const [wellnessOpen, setWellnessOpen] = useState(false)
  const [videosOpen, setVideosOpen] = useState(false)
  const [rescheduleOpen, setRescheduleOpen] = useState(false)

  const baseline = editorState?.baseline ?? null
  const localSession = editorState?.localSession ?? null
  const drafts = editorState?.drafts ?? EMPTY_DRAFTS

  useEffect(() => {
    editorStateRef.current = editorState
  }, [editorState])

  useEffect(() => () => {
    loadGenerationRef.current += 1
  }, [])

  const updateEditorState = useCallback(
    (updater: SessionEditorState | null | ((previous: SessionEditorState | null) => SessionEditorState | null)) => {
      setEditorState(previous => {
        const next = typeof updater === 'function' ? updater(previous) : updater
        editorStateRef.current = next
        return next
      })
    },
    [],
  )

  const updateLocalSession = useCallback((updater: (previous: SessionWithPlan) => SessionWithPlan) => {
    updateEditorState(previous => {
      if (!previous) return previous
      return { ...previous, localSession: updater(previous.localSession) }
    })
  }, [updateEditorState])

  const hasChanges = useMemo(() => {
    if (!baseline || !localSession) return false
    return JSON.stringify(baseline) !== JSON.stringify(localSession)
  }, [baseline, localSession])

  const load = useCallback(async () => {
    loadGenerationRef.current += 1
    const generation = loadGenerationRef.current
    if (!date) {
      setStatus('not-found')
      return
    }
    setStatus('loading')
    try {
      const program = await fetchProgram()
      if (loadGenerationRef.current !== generation) return
      const rpeTable = program.meta.e1rm_rpe_table ?? 'rts'
      setE1rmRpeTable(rpeTable)
      e1rmRpeTableRef.current = rpeTable
      programSessionsRef.current = program.sessions
      programCurrentMaxesRef.current = program.current_maxes ?? null
      const index = sessionIndexForRoute(program.sessions, date, indexParam, sessionParam)
      if (index < 0 || !program.sessions[index]) {
        setStatus('not-found')
        return
      }
      const saved = program.sessions[index] as SessionWithPlan
      const dateIndex = sessionDateIndex(program.sessions, saved)
      const normalized = editableSession(saved) as SessionWithPlan
      setSessionIndex(dateIndex)
      setActiveDayMeta(initialActiveDayMeta(saved, t('sessions.primaryWorkout')))
      updateEditorState({
        baseline: normalized,
        localSession: normalized,
        hadServerExercises: saved.exercises.length > 0,
        drafts: {},
      })
      setSaveError(null)
      setSavedAt(null)
      setSwapNotice(null)
      setSwapError(null)
      setStatus('ready')
      if (saved.id) {
        const partition = offlinePartition(personPk, selectedAthlete)
        const draft = await readDraft<SessionWithPlan>(sessionDraftKey(saved.id), partition).catch(() => undefined)
        if (loadGenerationRef.current !== generation) return
        if (draft?.value) {
          const restored = editableSession({ ...normalized, ...draft.value }) as SessionWithPlan
          setActiveDayMeta(initialActiveDayMeta(restored, t('sessions.primaryWorkout')))
          updateEditorState(previous => (previous ? { ...previous, localSession: restored } : previous))
        }
      }
    } catch {
      if (loadGenerationRef.current === generation) setStatus('error')
    }
  }, [date, indexParam, sessionParam, personPk, selectedAthlete, updateEditorState])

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
    updateLocalSession(previous => {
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
  }, [updateLocalSession])

  const handleDraftChange = useCallback((key: string, text: string) => {
    const [owner, second, third] = key.split(':')
    updateEditorState(previous => {
      if (!previous) return previous
      const nextDrafts = { ...previous.drafts, [key]: text }
      if (owner === 'session') {
        let nextLocal = previous.localSession
        if (second === 'session_rpe') nextLocal = { ...nextLocal, session_rpe: parseNumber(text) }
        else if (second === 'body_weight_kg') {
          const value = parseNumber(text)
          nextLocal = { ...nextLocal, body_weight_kg: value === null ? null : fromDisplayWeight(value, unit) }
        } else if (second === 'session_notes') {
          nextLocal = { ...nextLocal, session_notes: text }
        }
        return { ...previous, drafts: nextDrafts, localSession: nextLocal }
      }
      const exerciseIndex = Number(owner)
      const setIndex = Number(second)
      if (!Number.isInteger(exerciseIndex) || !Number.isInteger(setIndex)) {
        return { ...previous, drafts: nextDrafts }
      }
      const patch: Partial<ExerciseSetData> = {}
      if (third === 'reps') patch.reps = parseNumber(text)
      if (third === 'kg') {
        const parsed = parseNumber(text)
        patch.kg = parsed === null ? null : fromDisplayWeight(parsed, unit)
      }
      if (third === 'distance_km') {
        const parsed = parseNumber(text)
        patch.distance_km = parsed === null ? null : fromDisplayDistance(parsed, unit)
      }
      if (third === 'rpe') patch.rpe = parseNumber(text)
      const exercises = previous.localSession.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const setData = normalizeSetData(exercise).map((set, current) =>
          current === setIndex ? { ...set, ...patch } : set,
        )
        const first = setData[0]
        return first
          ? { ...exercise, sets_data: setData, reps: first.reps ?? 0, kg: first.kg, rpe: first.rpe }
          : { ...exercise, sets_data: setData }
      })
      return { ...previous, drafts: nextDrafts, localSession: { ...previous.localSession, exercises } }
    })
  }, [unit, updateEditorState])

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
            updateLocalSession(previous => {
              const nextCompleted = !previous.completed
              return { ...previous, completed: nextCompleted, status: nextCompleted ? 'completed' : 'planned' }
            })
          },
        },
      ],
    )
  }, [localSession?.completed, updateLocalSession])

  const handleWellnessToggle = useCallback((enabled: boolean) => {
    updateLocalSession(previous => {
      if (!enabled) {
        const next = { ...previous }
        delete next.wellness
        return next
      }
      return { ...previous, wellness: createDefaultWellness(previous.wellness) }
    })
  }, [updateLocalSession])

  const handleWellnessScoreChange = useCallback((field: WellnessScoreKey, value: number) => {
    updateLocalSession(previous => {
      const current = previous.wellness ?? createDefaultWellness()
      const wellness: SessionWellness = { ...current, recorded_at: new Date().toISOString() }
      wellness[field] = clampWellnessScore(value)
      return { ...previous, wellness }
    })
  }, [updateLocalSession])

  const handleLastMealChange = useCallback((lastMeal: LastMealTiming | undefined) => {
    updateLocalSession(previous => {
      const current = previous.wellness ?? createDefaultWellness()
      const wellness: SessionWellness = { ...current, recorded_at: new Date().toISOString() }
      if (lastMeal === undefined) {
        delete wellness.last_meal
      } else {
        wellness.last_meal = lastMeal
      }
      return { ...previous, wellness }
    })
  }, [updateLocalSession])

  const updateSetStatus = useCallback((exerciseIndex: number, setIndex: number, status: SetStatus) => {
    updateLocalSession(previous => {
      const exercises = previous.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const statuses = normalizeSetStatuses(exercise, previous.completed)
        statuses[setIndex] = status
        return withSetStatusFields({ ...exercise, set_statuses: statuses }, previous.completed)
      })
      return { ...previous, exercises }
    })
  }, [updateLocalSession])

  const patchExercise = useCallback((exerciseIndex: number, patch: Partial<Exercise>) => {
    updateLocalSession(previous => {
      const exercises = previous.exercises.map((exercise, index) =>
        index === exerciseIndex ? { ...exercise, ...patch } : exercise,
      )
      return { ...previous, exercises }
    })
  }, [updateLocalSession])

  const handleSetsChange = useCallback((exerciseIndex: number, sets: number) => {
    const nextCount = Math.max(1, Math.round(sets))
    updateEditorState(previous => {
      if (!previous) return previous
      const exercises = previous.localSession.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const statuses = normalizeSetStatuses(exercise, previous.localSession.completed)
        const reasons = normalizeFailedSetReasons(exercise, statuses)
        const data = normalizeSetData(exercise)
        const fallbackStatus: SetStatus = previous.localSession.completed ? 'completed' : 'pending'
        const last = data[data.length - 1] ?? { reps: exercise.reps ?? null, kg: exercise.kg ?? null, rpe: null }
        const nextStatuses = Array.from({ length: nextCount }, (_, i) => statuses[i] ?? fallbackStatus)
        const nextReasons = Array.from({ length: nextCount }, (_, i) => reasons[i] ?? [])
        const nextData = Array.from({ length: nextCount }, (_, i) => data[i] ?? { ...last, rpe: null })
        return withSetStatusFields(
          { ...exercise, sets: nextCount, set_statuses: nextStatuses, failed_set_reasons: nextReasons, sets_data: nextData },
          previous.localSession.completed,
        )
      })
      const nextDrafts = Object.fromEntries(Object.entries(previous.drafts).filter(([key]) => {
        const [owner, index] = key.split(':')
        return owner !== String(exerciseIndex) || Number(index) < nextCount
      }))
      return {
        ...previous,
        localSession: { ...previous.localSession, exercises },
        drafts: nextDrafts,
      }
    })
  }, [updateEditorState])

  const handleRepModeChange = useCallback((exerciseIndex: number, mode: 'reps' | 'amrap' | 'minutes' | 'seconds') => {
    patchExercise(exerciseIndex, {
      rep_mode: mode === 'amrap' ? 'amrap' : undefined,
      rep_unit: mode === 'minutes' || mode === 'seconds' ? mode : 'reps',
    })
  }, [patchExercise])

  const handleMoveExercise = useCallback((exerciseIndex: number, direction: -1 | 1) => {
    const target = exerciseIndex + direction
    updateEditorState(previous => {
      if (!previous || target < 0 || target >= previous.localSession.exercises.length) return previous
      const exercises = [...previous.localSession.exercises]
      const [moved] = exercises.splice(exerciseIndex, 1)
      exercises.splice(target, 0, moved)
      const nextDrafts = Object.fromEntries(Object.entries(previous.drafts).map(([key, value]) => {
        const [owner, ...rest] = key.split(':')
        const next = owner === String(exerciseIndex) ? target : owner === String(target) ? exerciseIndex : owner
        return [[next, ...rest].join(':'), value]
      }))
      return {
        ...previous,
        localSession: { ...previous.localSession, exercises },
        drafts: nextDrafts,
      }
    })
  }, [updateEditorState])

  const handleRemoveExercise = useCallback((exerciseIndex: number) => {
    updateEditorState(previous => {
      if (!previous) return previous
      const nextDrafts = Object.fromEntries(Object.entries(previous.drafts).flatMap(([key, value]) => {
        const [owner, ...rest] = key.split(':')
        if (owner === String(exerciseIndex)) return []
        const index = Number(owner)
        return [[[Number.isInteger(index) && index > exerciseIndex ? index - 1 : owner, ...rest].join(':'), value]]
      }))
      return {
        ...previous,
        localSession: {
          ...previous.localSession,
          exercises: previous.localSession.exercises.filter((_, index) => index !== exerciseIndex),
        },
        drafts: nextDrafts,
      }
    })
  }, [updateEditorState])

  const handleAddExercise = useCallback(() => {
    updateLocalSession(previous => {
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
  }, [updateLocalSession])

  const handleApplyAutoRegulation = useCallback((proposedExercises: Exercise[], reasoningNote: string) => {
    updateEditorState(previous => {
      if (!previous) return previous
      const exercises = proposedExercises.map((proposed, index) => {
        if (index !== autoRegulationIndex) return previous.localSession.exercises[index] ?? proposed
        const note = reasoningNote.trim()
        const notes = [previous.localSession.exercises[index]?.notes ?? '', note].filter(Boolean).join('\n')
        return { ...proposed, notes }
      })
      const nextDrafts = Object.fromEntries(
        Object.entries(previous.drafts).filter(([key]) => key.split(':')[0] !== String(autoRegulationIndex)),
      )
      return {
        ...previous,
        localSession: { ...previous.localSession, exercises },
        drafts: nextDrafts,
      }
    })
    setAutoRegulationIndex(null)
  }, [autoRegulationIndex, updateEditorState])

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
    updateLocalSession(previous => {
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
  }, [updateLocalSession])

  const reasonInitial = useMemo(() => {
    if (!reasonTarget || !localSession) return []
    const exercise = localSession.exercises[reasonTarget.exerciseIndex]
    if (!exercise) return []
    const statuses = normalizeSetStatuses(exercise, localSession.completed)
    return normalizeFailedSetReasons(exercise, statuses)[reasonTarget.setIndex] ?? []
  }, [reasonTarget, localSession])

  const handleSave = useCallback(async (bypassPlausibility = false) => {
    const current = editorStateRef.current
    if (!current || savingRef.current || swappingRef.current || deletingRef.current) return
    const rpeError = validateRpeValues(current.localSession)
    if (rpeError) {
      setSaveError(rpeError)
      return
    }
    const finalized = finalizeSessionForSave(current.localSession) as SessionWithPlan
    if (!bypassPlausibility) {
      const outliers = checkSessionE1rmPlausibility(finalized, programSessionsRef.current, {
        currentMaxes: programCurrentMaxesRef.current,
        rpeTable: e1rmRpeTableRef.current,
        excludeSessionId: finalized.id,
      })
      if (outliers.length > 0) {
        setPlausibilityOutliers(outliers)
        return
      }
    }
    const generation = loadGenerationRef.current
    savingRef.current = true
    setSaving(true)
    setSaveError(null)
    try {
      const result = await replaceSession(current.baseline.date, sessionIndex, finalized)
      if (loadGenerationRef.current !== generation) return
      const savedSession = result.session as SessionWithPlan
      programSessionsRef.current = programSessionsRef.current.map((item) =>
        item.id && savedSession.id && item.id === savedSession.id ? savedSession : item,
      )
      updateEditorState({
        baseline: savedSession,
        localSession: editableSession(savedSession) as SessionWithPlan,
        hadServerExercises: savedSession.exercises.length > 0,
        drafts: {},
      })
      setSavedAt(new Date().toISOString())
      if (savedSession.date !== current.baseline.date) router.setParams({ date: savedSession.date, session: savedSession.id })
    } catch (error: unknown) {
      if (loadGenerationRef.current !== generation) return
      const offline = error instanceof TypeError || (error instanceof ApiError && error.status === 0)
      if (offline) {
        const latest = editorStateRef.current ?? current
        if (latest.localSession.date !== latest.baseline.date) {
          setSaveError(t('sessions.dateChangeOffline'))
          return
        }
        const partition = offlinePartition(personPk, selectedAthlete)
        const url = `/sessions/current/${encodeURIComponent(latest.baseline.date)}/${sessionIndex}`
        const finalized = finalizeSessionForSave(latest.localSession) as SessionWithPlan
        const body = { ...finalized, session_id: finalized.id }
        if (isQueueableMutation('PUT', url, body)) {
          let draftBinding = null
          if (finalized.id) {
            const record = sessionDraftKey(finalized.id)
            const savedDraft = await saveDraft(record, finalized, partition).catch(() => undefined)
            if (savedDraft) draftBinding = draftBindingFromDraft(record, savedDraft)
          }
          await queueSessionMutation({ method: 'PUT', url, data: body, partition, draft: draftBinding }).catch(() => {})
          if (loadGenerationRef.current !== generation) return
          updateEditorState(previous =>
            previous
              ? { ...previous, baseline: finalized, hadServerExercises: finalized.exercises.length > 0 }
              : previous,
          )
          setSavedAt(new Date().toISOString())
          setSaveError(t('sessions.savedOffline'))
        } else {
          setSaveError(t('sessions.saveFailed'))
        }
      } else {
        setSaveError(t('sessions.saveFailed'))
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [sessionIndex, personPk, selectedAthlete, router, updateEditorState])

  const persistPlanSwap = useCallback(async (
    patch: SessionPlanPatch,
    nextDayMeta?: ActiveDayOptionMeta,
  ) => {
    const current = editorStateRef.current
    if (!current || swappingRef.current || savingRef.current || deletingRef.current || entryReadOnly) return
    const generation = loadGenerationRef.current
    const partition = offlinePartition(personPk, selectedAthlete)

    swappingRef.current = true
    setSwapping(true)
    setSwapError(null)
    setSwapNotice(null)
    try {
      const outcome = await executePlanSwapTransaction({
        date: current.baseline.date,
        sessionIndex,
        patch,
        getLatestState: () => editorStateRef.current,
        updateState: updater => updateEditorState(previous => (previous ? updater(previous) : previous)),
        hydrateSession: session => editableSession(session) as SessionWithPlan,
        sendOnline: updateSessionPlan,
        isOfflineError: error => error instanceof TypeError || (error instanceof ApiError && error.status === 0),
        isQueueable: isQueueableMutation,
        saveOfflineDraft: async (sessionId, session) => {
          const record = sessionDraftKey(sessionId)
          const saved = await saveDraft(record, session, partition)
          return { record, version: saved.version, value: saved.value }
        },
        queueOfflinePlan: async ({ url, data, draft }) => {
          await queueSessionMutation({
            method: 'PUT',
            url,
            data,
            partition,
            draft: draft
              ? { record: draft.record, version: draft.version, snapshot: canonicalSnapshot(draft.value) }
              : null,
          })
        },
        isCurrent: () => loadGenerationRef.current === generation,
      })

      if (outcome.status === 'online') {
        if (nextDayMeta) setActiveDayMeta(nextDayMeta)
        setSwapNotice(t('sessions.planSwapped'))
      } else if (outcome.status === 'offline') {
        if (nextDayMeta) setActiveDayMeta(nextDayMeta)
        setSwapNotice(t('sessions.planSwappedOffline'))
      } else if (outcome.status === 'error') {
        const message = outcome.error instanceof Error && outcome.error.message ? outcome.error.message : t('sessions.planSwapFailed')
        setSwapError(message)
      }
    } catch (error: unknown) {
      if (loadGenerationRef.current === generation) {
        setSwapError(error instanceof Error && error.message ? error.message : t('sessions.planSwapFailed'))
      }
    } finally {
      swappingRef.current = false
      setSwapping(false)
    }
  }, [entryReadOnly, personPk, selectedAthlete, sessionIndex, updateEditorState])

  const handleExerciseSwap = useCallback((plannedIndex: number, alternativeIndex: number) => {
    const current = editorStateRef.current?.localSession
    if (!current) return
    const result = buildExerciseSwapPlan(current, plannedIndex, alternativeIndex)
    if (!result) return
    void persistPlanSwap(result.patch)
  }, [persistPlanSwap])

  const handleDaySwap = useCallback((alternativeIndex: number) => {
    const current = editorStateRef.current?.localSession
    if (!current) return
    const result = buildDaySwapPlan(current, alternativeIndex, activeDayMeta)
    if (!result) return
    void persistPlanSwap(result.patch, result.nextActiveDayMeta)
  }, [activeDayMeta, persistPlanSwap])

  const handleLogPlannedExercise = useCallback((plannedIndex: number) => {
    updateLocalSession(previous => {
      const planned = previous.planned_exercises?.[plannedIndex]
      if (!planned) return previous
      const added = withSetStatusFields(
        plannedExerciseToLoggedExercise(planned, `ex-${Date.now()}-${plannedIndex}`),
        previous.completed,
      )
      return { ...previous, exercises: [...previous.exercises, added] }
    })
  }, [updateLocalSession])

  const confirmDeleteSession = useCallback(() => {
    const currentBaseline = editorStateRef.current?.baseline
    if (!currentBaseline || deletingRef.current || savingRef.current || swappingRef.current) return
    Alert.alert(t('sessions.deleteSessionTitle'), t('sessions.deleteSessionMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: async () => {
          const latestBaseline = editorStateRef.current?.baseline
          if (!latestBaseline || deletingRef.current || savingRef.current || swappingRef.current) return
          deletingRef.current = true
          setDeleting(true)
          try {
            await deleteSession(latestBaseline.date, sessionIndex, latestBaseline.id)
            router.back()
          } catch {
            deletingRef.current = false
            setDeleting(false)
            Alert.alert(t('sessions.deleteFailed'))
          }
        },
      },
    ])
  }, [router, sessionIndex])

  usePreventRemove(hasChanges && !saving && !deleting, ({ repeat }) => {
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
  const wellnessMean = wellnessAverage(localSession.wellness)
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
    { id: 'reschedule', title: t('sessions.rowReschedule') },
    { id: 'notes-helper', title: t('sessions.notesHelper') },
    { id: 'delete', title: t('common.delete'), attributes: { destructive: true, disabled: deleting || saving || swapping } },
  ]

  const runSessionMenuAction = (id: string) => {
    if (id === 'reschedule') setRescheduleOpen(true)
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
    updateLocalSession(previous => ({ ...previous, date: value, day: dayName(value) }))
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
            disabled={saving || swapping || deleting || !hasChanges}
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
            {!readOnly ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: localSession.completed }}
                testID="session-toggle-complete"
                onPress={toggleComplete}
                style={({ pressed }) => [
                  styles.completeButton,
                  {
                    backgroundColor: localSession.completed ? colors.statusCompletedDim : colors.bgElevated,
                    borderColor: localSession.completed ? colors.statusCompleted : colors.borderSubtle,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <AppIcon
                  ios={localSession.completed ? 'checkmark.circle.fill' : 'checkmark'}
                  android={localSession.completed ? 'check_circle' : 'check'}
                  size={15}
                  color={localSession.completed ? colors.statusCompleted : colors.textPrimary}
                />
                <Text style={{ color: localSession.completed ? colors.statusCompleted : colors.textPrimary, fontSize: 13, fontWeight: '600' }}>
                  {localSession.completed ? t('sessions.markIncomplete') : t('sessions.markDone')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <SessionCoachCueCard
          coachNotes={localSession.coach_notes}
          alternatives={dayAlternatives}
          activeDayMeta={activeDayMeta}
          disabled={readOnly || saving || deleting}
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
          dayAlternatives={dayAlternatives}
          disabled={readOnly || saving || deleting}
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
                  matchedPlannedIndex != null && !readOnly && !saving && !deleting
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
                onAssistantPress={!readOnly && !hasChanges && !saving && !swapping && !deleting ? () => setAssistantExercise(exerciseIndex) : undefined}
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
        onLastMealChange={handleLastMealChange}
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
      <E1rmPlausibilitySheet
        outliers={plausibilityOutliers}
        unit={unit}
        onEdit={() => setPlausibilityOutliers([])}
        onConfirm={() => {
          setPlausibilityOutliers([])
          void handleSave(true)
        }}
      />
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
  completeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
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
