import { useState, useEffect, useMemo, useRef } from 'react'
import { Drawer, Button, Group, Stack, Paper, SimpleGrid, ActionIcon, Text, Box, Divider, Menu, Modal, Checkbox } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { useTranslation } from 'react-i18next'
import { useProgramStore } from '@/store/programStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useUiStore } from '@/store/uiStore'
import { getDayOfWeek, parseLocalDate } from '@/utils/dates'
import { format } from 'date-fns'
import { toDisplayUnit, fromDisplayUnit, fromDisplayBodyweight, toDisplayBodyweight, formatDisplayDistance } from '@/utils/units'
import { phaseColor } from '@/utils/phases'
import { fetchGlossary } from '@/api/client'
import { readDraft, removeDraftIfMatch, saveDraft, sessionDraftKey, type Draft } from '@/api/drafts'
import { requestPartition } from '@/api/context'
import { X, Check, Save, RotateCcw, Plus, Trash2, Film, ArrowLeft, MoreHorizontal, ListChecks, Calculator } from 'lucide-react'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import type { Session, Exercise, ExerciseSetData, PlannedExercise, LastMealTiming, SessionWellness, WellnessScoreKey, GlossaryExercise, SetStatus, FailedSetReason } from '@powerlifting/types'
import { SessionPlanBar, UnmatchedPlannedList } from './SessionPlanBar'
import {
  applySessionPlanToLocalSession,
  buildDaySwapPayload,
  buildExerciseSwapPayload,
  buildLoggedExerciseFromPlanned,
  matchPlannedExercisesToLogged,
  sameDaySessionIndex,
  selectVisibleUnmatchedPlanned,
  syncUnloggedExercisesWithPlan,
} from '@/utils/planAlternatives'
import VideoGrid from './VideoGrid'
import DraftNumberInput from './DraftNumberInput'
import VideoUploadModal from './VideoUploadModal'
import SessionToolkitModal from './SessionToolkitModal'
import SessionNotesHelperModal from './SessionNotesHelperModal'
import ExerciseHistoryModal from './ExerciseHistoryModal'
import ExercisePRsModal from './ExercisePRsModal'
import ExerciseCard from './ExerciseCard'
import E1rmPlausibilityModal from './E1rmPlausibilityModal'
import WellnessSummaryStrip, { wellnessAverage } from './WellnessSummaryStrip'
import { clampWellnessScore, createDefaultWellness } from '@/utils/wellness'
import ResponsiveSheet from '@/components/shared/ResponsiveSheet'
import AssistantChat from '../assistant/AssistantChat'
import { useAssistant } from '../assistant/useAssistant'
import RestTimerHeaderButton from './RestTimerHeaderButton'
import {
  checkSessionE1rmPlausibility,
  outlierSignature,
  type E1rmOutlier,
} from '@/utils/e1rmPlausibility'
import { normalizeExerciseName } from '@/utils/volume'
import { lastPerformance } from '@/utils/lastPerformance'
import { hydrateSessionExercisesFromPlanned } from '@/utils/sessionEditable'
import { plannedSets as expandPlannedSets } from '@/utils/plannedPrescription'
import { uploadBelongsTo, useVideoUploadStore } from '@/store/videoUploadStore'
import { useAuth } from '@/auth/AuthProvider'
import {
  FAILED_SET_REASON_OPTIONS,
  FAILED_SET_REASON_VALUES,
  exerciseDragId,
  failedReasonLabels,
  finalizeSessionForSave,
  isPositiveInteger,
  isValidRpe,
  normalizeFailedSetReasons,
  normalizeSetData,
  normalizeSetStatuses,
  videosBySet,
  withSetStatusFields,
} from '@/utils/sessionSets'

interface SessionDrawerProps {
  isOpen: boolean
  onClose: () => void
  sessionIndex: number
  sessionArrayIndex: number
  mode?: 'drawer' | 'page'
  readOnly?: boolean
  onSaveSuccess?: () => void
  onDeleteSuccess?: () => void
}

function editableSession(session: Session): Session {
  const clone = syncUnloggedExercisesWithPlan(hydrateSessionExercisesFromPlanned(session))
  clone.exercises = clone.exercises.map((ex) => ({
    ...withSetStatusFields(ex.duration_minutes != null && !ex.rep_unit ? { ...ex, rep_unit: 'minutes', reps: ex.duration_minutes, duration_minutes: undefined } : ex, clone.completed),
    id: ex.id || `ex-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
  }))
  return clone
}

export default function SessionDrawer({
  isOpen,
  onClose,
  sessionArrayIndex,
  mode = 'drawer',
  readOnly: readOnlyProp,
  onSaveSuccess,
  onDeleteSuccess,
}: SessionDrawerProps) {
  const { readOnly: authReadOnly } = useAuth('sessions')
  const readOnly = readOnlyProp ?? authReadOnly
  const persistSession = useProgramStore(s => s.persistSession)
  const updateSessionPlan = useProgramStore(s => s.updateSessionPlan)
  const { t } = useTranslation()
  const deleteSession = useProgramStore(s => s.deleteSession)
  const phases = useProgramStore(s => s.program?.phases)
  const unit = useSettingsStore(s => s.unit)
  const pushToast = useUiStore(s => s.pushToast)
  const [baseline, setBaseline] = useState<Session | null>(null)
  const [localSession, setLocalSession] = useState<Session | null>(null)
  const programSessions = useProgramStore(s => s.program?.sessions)
  const programCurrentMaxes = useProgramStore(s => s.program?.current_maxes)
  const rpeTable = useProgramStore(s => s.program?.meta.e1rm_rpe_table ?? 'rts')
  const exerciseNamesKey = localSession?.exercises.map((ex) => ex.name).join('\u0000') ?? ''
  const lastTimeByName = useMemo(() => {
    const labels = new Map<string, string>()
    if (!localSession || !programSessions) return labels
    for (const ex of localSession.exercises) {
      if (labels.has(ex.name)) continue
      const last = lastPerformance(programSessions, localSession, ex.name)
      const group = last?.groups[0]
      if (!group) continue
      const load = group.kg !== null ? `@${toDisplayUnit(group.kg, unit as 'kg' | 'lb')}` : ''
      const distance = group.distance_km != null ? ` ${formatDisplayDistance(group.distance_km, unit as 'kg' | 'lb')}` : ''
      labels.set(ex.name, `${group.sets}x${group.reps ?? '?'}${load}${distance}`)
    }
    return labels
  }, [programSessions, exerciseNamesKey, localSession?.date, localSession?.block, localSession?.block_id, localSession?.id, unit])
  const plannedMatch = useMemo(
    () => matchPlannedExercisesToLogged(localSession?.planned_exercises, localSession?.exercises ?? []),
    [localSession?.planned_exercises, localSession?.exercises],
  )
  const plannedSetsByExercise = useMemo(() => {
    if (!localSession) return [] as ExerciseSetData[][]
    return localSession.exercises.map((_, index) => {
      const matched = plannedMatch.byLoggedIndex[index]?.planned
      if (matched) {
        return expandPlannedSets(matched).map((set) => ({ reps: set.reps, kg: set.kg, rpe: set.rpe_target ?? null }))
      }
      const baselineEx = baseline?.exercises?.[index]
      if (baselineEx?.sets_data?.length) return normalizeSetData(baselineEx)
      return [] as ExerciseSetData[]
    })
  }, [baseline, localSession, plannedMatch])

  const backgroundUploads = useVideoUploadStore(s => s.uploads)
  const consumeUpload = useVideoUploadStore(s => s.consume)
  useEffect(() => {
    if (!localSession) return
    const finished = backgroundUploads.filter((upload) => upload.video && uploadBelongsTo(upload, localSession))
    if (!finished.length) return
    setLocalSession((prev) => {
      if (!prev) return prev
      const known = new Set((prev.videos || []).map((video) => video.video_id))
      const added = finished.map((upload) => upload.video!).filter((video) => !known.has(video.video_id))
      return added.length ? { ...prev, videos: [...(prev.videos || []), ...added] } : prev
    })
    finished.forEach((upload) => consumeUpload(upload.id))
  }, [backgroundUploads, localSession?.date, localSession?.id, consumeUpload])
  const [originalDate, setOriginalDate] = useState<string>('')
  const [hasChanges, setHasChanges] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isSwappingPlan, setIsSwappingPlan] = useState(false)
  const [hasSwappedPlan, setHasSwappedPlan] = useState(false)
  const [activeDayLabel, setActiveDayLabel] = useState<string | undefined>(undefined)
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null)
  const [showVideoUpload, setShowVideoUpload] = useState(false)
  const [videoUploadPreset, setVideoUploadPreset] = useState<{ exerciseName: string; setNumber: number } | null>(null)
  const [discardIntent, setDiscardIntent] = useState<'reset' | 'close' | null>(null)
  const [glossary, setGlossary] = useState<GlossaryExercise[]>([])
  const programAssistant = useAssistant('general', { area: 'program' }, readOnly || hasChanges || isSaving, refreshSession)
  const [assistantExerciseIndex, setAssistantExerciseIndex] = useState<number | null>(null)
  const [failedReasonTarget, setFailedReasonTarget] = useState<{ exerciseIndex: number; setIndex: number } | null>(null)
  const [failedReasonDraft, setFailedReasonDraft] = useState<FailedSetReason[]>([])
  const [toolkitExercise, setToolkitExercise] = useState<{
    name: string
    targetKg: number | null
    reps: number | null
    isBarbell: boolean
  } | null>(null)
  const [historyExerciseName, setHistoryExerciseName] = useState<string | null>(null)
  const [prsExerciseName, setPrsExerciseName] = useState<string | null>(null)
  const [notesHelperOpen, setNotesHelperOpen] = useState(false)
  const [focusedExercise, setFocusedExercise] = useState<number | null>(null)
  const [plausibilityPrompt, setPlausibilityPrompt] = useState<{
    outliers: E1rmOutlier[]
    notify: boolean
    closeOnSuccess: boolean
    signature: string
  } | null>(null)
  const confirmedOutlierSignatureRef = useRef<string | null>(null)
  const savedDateRef = useRef('')
  const draftKeyRef = useRef('')
  const draftPartitionRef = useRef('')
  const draftWriteRef = useRef<Promise<Draft<Session> | undefined>>(Promise.resolve(undefined))
  const changeVersionRef = useRef(0)
  const latestSaveRef = useRef<{ session: Session; version: number; notify: boolean; close: boolean; draftKey: string; partition: string; lookupDate: string } | null>(null)
  const saveInFlightRef = useRef(false)
  const flushRef = useRef<Promise<void>>(Promise.resolve())
  const savedSessionRef = useRef<Session | null>(null)
  const savedAnythingRef = useRef(false)
  const pendingSaveRef = useRef(false)

  const markChanged = () => {
    changeVersionRef.current += 1
    setHasChanges(true)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (over && active.id !== over.id) {
      setLocalSession((prev) => {
        if (!prev) return prev
        const items = prev.exercises
        const dragIds = items.map((exercise, index) => exerciseDragId(exercise, index))
        const oldIndex = dragIds.findIndex((id) => id === active.id)
        const newIndex = dragIds.findIndex((id) => id === over.id)
        if (oldIndex < 0 || newIndex < 0) return prev
        const nextExercises = arrayMove(items, oldIndex, newIndex)
        return { ...prev, exercises: nextExercises }
      })
      markChanged()
    }
  }

  useEffect(() => {
    fetchGlossary()
      .then((exercises) => setGlossary(exercises))
      .catch(() => {})
  }, [])

  async function refreshSession() {
    if (hasChanges || isSaving) return
    const previous = savedSessionRef.current
    const sessions = useProgramStore.getState().program?.sessions ?? []
    const session = previous?.id ? sessions.find((item) => item.id === previous.id) : sessions[sessionArrayIndex]
    if (!session) {
      onClose()
      return
    }
    savedSessionRef.current = session
    savedDateRef.current = session.date
    setBaseline(session)
    setLocalSession(editableSession(session))
    setOriginalDate(session.date)
  }

  const glossaryNames = useMemo(() => Array.from(new Set(glossary.map((e) => e.name))).sort(), [glossary])
  const glossaryLookup = useMemo(() => {
    const lookup = new Map<string, GlossaryExercise>()
    for (const exercise of glossary) {
      lookup.set(normalizeExerciseName(exercise.name), exercise)
    }
    return lookup
  }, [glossary])

  useEffect(() => {
    const program = useProgramStore.getState().program
    const session = program?.sessions[sessionArrayIndex]
    if (session) {
      savedSessionRef.current = session
      let active = true
      const partition = requestPartition()
      const sessionId = session.id || ''
      setLocalSession(null)
      setBaseline(session)
      const clone = editableSession(session)
      const draftKey = sessionId ? sessionDraftKey(sessionId) : ''
      draftKeyRef.current = draftKey
      draftPartitionRef.current = partition
      void (draftKey ? readDraft<Session>(draftKey, partition) : Promise.resolve(undefined)).then((draft) => {
        if (!active || requestPartition() !== partition) return
        const restored = draft?.value?.id === sessionId ? draft : undefined
        setLocalSession(restored ? {
          ...restored.value,
          planned_exercises: session.planned_exercises,
          coach_notes: session.coach_notes,
          alternatives: session.alternatives,
          exercises: restored.value.exercises.map((ex) => ({
            ...withSetStatusFields(ex, restored.value.completed),
            id: ex.id || `ex-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          })),
        } : clone)
        setActiveDayLabel(undefined)
        setHasSwappedPlan(false)
        setOriginalDate(session.date)
        savedDateRef.current = session.date
        changeVersionRef.current = restored ? 1 : 0
        setHasChanges(Boolean(restored))
        setLastSavedAt(null)
      }).catch(() => {
        if (!active || requestPartition() !== partition) return
        setLocalSession(clone)
        setOriginalDate(session.date)
        savedDateRef.current = session.date
        changeVersionRef.current = 0
        setHasChanges(false)
        setLastSavedAt(null)
      })
      return () => { active = false }
    }
  }, [sessionArrayIndex])

  useEffect(() => {
    if (!localSession || !hasChanges || !draftKeyRef.current) return
    const key = draftKeyRef.current
    const partition = draftPartitionRef.current
    const write = draftWriteRef.current.then(() => saveDraft(key, localSession, partition))
    draftWriteRef.current = write.catch(() => undefined)
  }, [hasChanges, localSession])

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleSaveRef = useRef<((notify?: boolean, closeOnSuccess?: boolean) => Promise<void>) | null>(null)

  useEffect(() => {
    if (readOnly || !hasChanges || !localSession) return
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current)
    }
    pendingSaveRef.current = true
    autoSaveTimerRef.current = setTimeout(() => {
      pendingSaveRef.current = false
      void handleSaveRef.current?.(false, false)
    }, 1500)
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
    }
  }, [hasChanges, localSession])

  useEffect(() => () => {
    const pending = pendingSaveRef.current ? handleSaveRef.current?.(false, false) : undefined
    void Promise.resolve(pending).then(() => flushRef.current).finally(() => {
      if (!savedAnythingRef.current) return
      const { loadProgram } = useProgramStore.getState()
      void loadProgram()
    })
  }, [])

  useEffect(() => {
    if (!hasChanges && !isSaving) return

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasChanges, isSaving])

  const phaseColorValue = baseline && phases ? phaseColor(baseline.phase, phases) : 'var(--mantine-color-gray-6)'

  if (!baseline || !localSession) return null
  const firstPendingExercise = localSession.exercises.findIndex((exercise) =>
    normalizeSetStatuses(exercise, localSession.completed).includes('pending'),
  )
  const activeExerciseIndex = focusedExercise ?? (firstPendingExercise >= 0 ? firstPendingExercise : null)

  const enqueueDraft = (value: Session, key: string, partition: string) => {
    const write = draftWriteRef.current.then(() => saveDraft(key, value, partition))
    draftWriteRef.current = write.catch(() => undefined)
    return write
  }

  const flushLatestSave = async () => {
    if (saveInFlightRef.current) return flushRef.current
    const flush = runSaveQueue()
    flushRef.current = flush
    return flush
  }

  const runSaveQueue = async () => {
    saveInFlightRef.current = true
    setIsSaving(true)
    let shouldNotify = false
    let shouldClose = false

    try {
      while (latestSaveRef.current) {
        const job = latestSaveRef.current
        latestSaveRef.current = null
        shouldNotify = shouldNotify || job.notify
        shouldClose = shouldClose || job.close

        const lookupDate = job.lookupDate
        const draft = job.draftKey ? await enqueueDraft(job.session, job.draftKey, job.partition) : undefined
        const saved = await persistSession(lookupDate, sessionArrayIndex, job.session)
        savedSessionRef.current = saved
        savedAnythingRef.current = true
        if (draft) await removeDraftIfMatch(job.draftKey, draft, job.partition)
        savedDateRef.current = job.session.date

        if (job.version === changeVersionRef.current && !latestSaveRef.current) {
          setOriginalDate(job.session.date)
          setHasChanges(false)
          setLastSavedAt(new Date())
        }
      }

      if (shouldNotify) {
        pushToast({ message: 'Session saved successfully', type: 'success' })
      }
      if (shouldClose) {
        if (onSaveSuccess) {
          onSaveSuccess()
        } else {
          onClose()
        }
      }
    } catch (err) {
      console.error(err)
      setHasChanges(true)
      setLastSavedAt(null)
      pushToast({
        message: shouldNotify ? 'Failed to save session' : 'Auto-save failed; session has unsaved changes',
        type: 'error',
      })
    } finally {
      saveInFlightRef.current = false
      setIsSaving(false)
    }
  }

  const handleSave = async (notify = true, closeOnSuccess = mode === 'drawer' && notify, bypassPlausibility = false) => {
    const rpeError = validateRpeValues()
    if (rpeError) {
      pushToast({ message: rpeError, type: 'error' })
      return
    }

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }

    const sessionToSave = finalizeSessionForSave(localSession)
    if (!bypassPlausibility) {
      const outliers = checkSessionE1rmPlausibility(sessionToSave, programSessions ?? [], {
        currentMaxes: programCurrentMaxes,
        rpeTable,
        excludeSessionId: sessionToSave.id,
      })
      if (outliers.length > 0) {
        const signature = outlierSignature(outliers)
        if (signature !== confirmedOutlierSignatureRef.current) {
          pendingSaveRef.current = false
          if (notify) {
            setPlausibilityPrompt({ outliers, notify, closeOnSuccess, signature })
          }
          return
        }
      } else {
        confirmedOutlierSignatureRef.current = null
      }
    }

    try {
      latestSaveRef.current = {
        session: sessionToSave,
        version: changeVersionRef.current,
        notify,
        close: closeOnSuccess,
        draftKey: draftKeyRef.current,
        partition: draftPartitionRef.current,
        lookupDate: savedDateRef.current || originalDate || sessionToSave.date,
      }
      await flushLatestSave()
    } catch (err) {
      console.error(err)
      setHasChanges(true)
      setLastSavedAt(null)
      pushToast({
        message: notify ? 'Failed to save session' : 'Auto-save failed; session has unsaved changes',
        type: 'error',
      })
    }
  }

  const handleConfirmOutliers = () => {
    if (!plausibilityPrompt) return
    const { notify, closeOnSuccess, signature } = plausibilityPrompt
    confirmedOutlierSignatureRef.current = signature
    setPlausibilityPrompt(null)
    void handleSave(notify, closeOnSuccess, true)
  }

  handleSaveRef.current = handleSave

  const handleDiscard = () => {
    const clone = editableSession(savedSessionRef.current ?? baseline)
    pendingSaveRef.current = false
    setLocalSession(clone)
    changeVersionRef.current = 0
    setHasChanges(false)
  }

  const confirmDiscard = () => {
    if (discardIntent === 'reset') {
      handleDiscard()
    } else if (discardIntent === 'close') {
      handleDiscard()
      onClose()
    }
    setDiscardIntent(null)
  }

  const handleCloseWithCheck = () => {
    if (hasChanges) {
      setDiscardIntent('close')
    } else {
      onClose()
    }
  }

  const updateExercise = (index: number, field: keyof Exercise, value: unknown) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const exercises = [...prev.exercises]
      exercises[index] = { ...exercises[index], [field]: value }
      return { ...prev, exercises }
    })
    markChanged()
  }

  const addExercise = () => {
    setLocalSession((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        exercises: [
          ...prev.exercises,
          {
            id: `ex-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            name: '',
            sets: 3,
            reps: 5,
            kg: null,
            notes: '',
            set_statuses: ['pending', 'pending', 'pending'],
            failed_set_reasons: [[], [], []],
          },
        ],
      }
    })
    markChanged()
  }

  const removeExercise = (index: number) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const exercises = prev.exercises.filter((_, i) => i !== index)
      return { ...prev, exercises }
    })
    markChanged()
  }

  const updateSetStatus = (exerciseIndex: number, setIndex: number, status: SetStatus) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const exercises = prev.exercises.map((ex, i) => {
        if (i !== exerciseIndex) return ex
        const statuses = normalizeSetStatuses(ex, prev.completed)
        statuses[setIndex] = status
        return withSetStatusFields({ ...ex, set_statuses: statuses }, prev.completed)
      })
      return { ...prev, exercises }
    })
    markChanged()
  }

  const openFailedSetReasons = (exerciseIndex: number, setIndex: number, exerciseOverride?: Exercise) => {
    const exercise = exerciseOverride || localSession.exercises[exerciseIndex]
    const statuses = normalizeSetStatuses(exercise, localSession.completed)
    setFailedReasonDraft(normalizeFailedSetReasons(exercise, statuses)[setIndex] || [])
    setFailedReasonTarget({ exerciseIndex, setIndex })
  }

  const handleSetStatusSelection = (exerciseIndex: number, setIndex: number, status: SetStatus) => {
    const exercise = localSession.exercises[exerciseIndex]
    updateSetStatus(exerciseIndex, setIndex, status)
    if (status === 'failed' && exercise) {
      const statuses = normalizeSetStatuses(exercise, localSession.completed)
      statuses[setIndex] = 'failed'
      openFailedSetReasons(exerciseIndex, setIndex, { ...exercise, set_statuses: statuses })
    }
  }

  const updateFailedSetReasons = (exerciseIndex: number, setIndex: number, reasons: FailedSetReason[]) => {
    const uniqueReasons = reasons.filter((reason, index) =>
      FAILED_SET_REASON_VALUES.has(reason) && reasons.indexOf(reason) === index
    )
    setLocalSession((prev) => {
      if (!prev) return prev
      const exercises = prev.exercises.map((ex, i) => {
        if (i !== exerciseIndex) return ex
        const statuses = normalizeSetStatuses(ex, prev.completed)
        statuses[setIndex] = 'failed'
        const failed_set_reasons = normalizeFailedSetReasons({ ...ex, set_statuses: statuses }, statuses)
        failed_set_reasons[setIndex] = uniqueReasons
        return withSetStatusFields({ ...ex, set_statuses: statuses, failed_set_reasons }, prev.completed)
      })
      return { ...prev, exercises }
    })
    markChanged()
  }

  const saveFailedSetReasons = () => {
    if (!failedReasonTarget) return
    updateFailedSetReasons(failedReasonTarget.exerciseIndex, failedReasonTarget.setIndex, failedReasonDraft)
    setFailedReasonTarget(null)
    setFailedReasonDraft([])
  }

  const updateSetsWithResize = (index: number, newSets: number) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const exercises = prev.exercises.map((ex, i) => {
        if (i !== index) return ex
        const prevStatuses = normalizeSetStatuses(ex, prev.completed)
        const prevReasons = normalizeFailedSetReasons(ex, prevStatuses)
        const previousData = normalizeSetData(ex)
        const fallbackStatus: SetStatus = prev.completed ? 'completed' : 'pending'
        const set_statuses: SetStatus[] = []
        const failed_set_reasons: FailedSetReason[][] = []
        const sets_data: ExerciseSetData[] = []
        for (let s = 0; s < newSets; s++) {
          if (s < prevStatuses.length) {
            set_statuses.push(prevStatuses[s])
            failed_set_reasons.push(prevReasons[s] ?? [])
            sets_data.push(previousData[s])
          } else {
            set_statuses.push(fallbackStatus)
            failed_set_reasons.push([])
            sets_data.push({ reps: ex.reps || null, kg: ex.kg, rpe: ex.rpe ?? null })
          }
        }
        return withSetStatusFields(
          { ...ex, sets: newSets, set_statuses, failed_set_reasons, sets_data },
          prev.completed,
        )
      })
      return { ...prev, exercises }
    })
    markChanged()
  }

  const updateExerciseStraight = (index: number, field: keyof ExerciseSetData, value: number | null) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const exercises = prev.exercises.map((exercise, currentIndex) => {
        if (currentIndex !== index) return exercise
        const sets_data = normalizeSetData(exercise).map((set) => ({ ...set, [field]: value, ...(field === 'distance_km' && value !== null ? { kg: null } : {}) }))
        const summary = field === 'reps' ? value ?? 0 : value
        return { ...exercise, [field]: summary, ...(field === 'distance_km' && value !== null ? { kg: null } : {}), sets_data }
      })
      return { ...prev, exercises }
    })
    markChanged()
  }

  const updateExerciseSet = (exerciseIndex: number, setIndex: number, patch: Partial<ExerciseSetData>) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const exercises = prev.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const sets_data = normalizeSetData(exercise).map((set, currentIndex) => currentIndex === setIndex ? { ...set, ...patch } : set)
        const first = sets_data[0]
        return first ? { ...exercise, sets_data, reps: first.reps ?? 0, kg: first.distance_km != null ? null : first.kg, distance_km: first.distance_km, rpe: first.rpe } : { ...exercise, sets_data }
      })
      return { ...prev, exercises }
    })
    markChanged()
  }

  const validateRpeValues = (): string | null => {
    for (let i = 0; i < localSession.exercises.length; i++) {
      const exercise = localSession.exercises[i]
      const invalidSet = normalizeSetData(exercise).findIndex((set) => set.rpe != null && !isValidRpe(set.rpe))
      if (invalidSet >= 0) {
        return `Exercise "${exercise.name || 'unnamed'}" set ${invalidSet + 1} has RPE ${normalizeSetData(exercise)[invalidSet].rpe}, must be 1-10 in 0.5 increments.`
      }
      const rpe = exercise.rpe
      if (rpe != null && (rpe < 1 || rpe > 10)) {
        return `Exercise "${localSession.exercises[i].name || 'unnamed'}" has RPE ${rpe}, must be 1-10.`
      }
      if (rpe != null && (rpe * 2) % 1 !== 0) {
        return `Exercise "${localSession.exercises[i].name || 'unnamed'}" has RPE ${rpe}, must be in 0.5 increments.`
      }
    }
    if (localSession.session_rpe != null && (localSession.session_rpe < 1 || localSession.session_rpe > 10)) {
      return `Session RPE ${localSession.session_rpe}, must be 1-10.`
    }
    if (localSession.session_rpe != null && (localSession.session_rpe * 2) % 1 !== 0) {
      return `Session RPE ${localSession.session_rpe}, must be in 0.5 increments.`
    }
    return null
  }

  const updateDate = (newDate: string) => {
    if (newDate && newDate !== localSession.date) {
      const newDay = getDayOfWeek(newDate)
      setLocalSession((prev) => prev ? { ...prev, date: newDate, day: newDay } : prev)
      markChanged()
    }
  }

  const toggleComplete = () => {
    if (!window.confirm(localSession?.completed ? t('confirm.markSessionIncomplete') : t('confirm.markSessionDone'))) return
    setLocalSession((prev) => {
      if (!prev) return prev
      const completed = !prev.completed
      return { ...prev, completed, status: completed ? 'completed' : 'planned' }
    })
    markChanged()
  }

  const updateRpe = (rpe: number | null) => {
    setLocalSession((prev) => prev ? { ...prev, session_rpe: rpe } : prev)
    markChanged()
  }

  const updateBodyWeight = (kg: number | null) => {
    setLocalSession((prev) => prev ? { ...prev, body_weight_kg: kg } : prev)
    markChanged()
  }

  const updateNotes = (notes: string) => {
    setLocalSession((prev) => prev ? { ...prev, session_notes: notes } : prev)
    markChanged()
  }

  const setWellnessMode = (enabled: boolean) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      if (!enabled) {
        const next = { ...prev }
        delete next.wellness
        return next
      }
      return { ...prev, wellness: createDefaultWellness(prev.wellness) }
    })
    markChanged()
  }

  const updateWellness = (field: WellnessScoreKey, value: number) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const current = prev.wellness ?? createDefaultWellness()
      return {
        ...prev,
        wellness: {
          ...current,
          [field]: clampWellnessScore(value),
          recorded_at: new Date().toISOString(),
        },
      }
    })
    markChanged()
  }

  const updateLastMeal = (lastMeal: LastMealTiming | undefined) => {
    setLocalSession((prev) => {
      if (!prev) return prev
      const current = prev.wellness ?? createDefaultWellness()
      const nextWellness: SessionWellness = {
        ...current,
        recorded_at: new Date().toISOString(),
      }
      if (lastMeal === undefined) {
        delete nextWellness.last_meal
      } else {
        nextWellness.last_meal = lastMeal
      }
      return { ...prev, wellness: nextWellness }
    })
    markChanged()
  }

  const openToolkitForExercise = (exercise: Exercise) => {
    const match = glossaryLookup.get(normalizeExerciseName(exercise.name))
    setToolkitExercise({
      name: exercise.name,
      targetKg: exercise.kg,
      reps: exercise.reps,
      isBarbell: match ? ['barbell', 'hex_bar'].includes(match.equipment) : true,
    })
  }

  const handleSwapExercise = async (plannedIndex: number, alternativeIndex: number) => {
    if (readOnly || isSwappingPlan || !localSession) return
    const payload = buildExerciseSwapPayload(localSession, plannedIndex, alternativeIndex)
    if (!payload) return
    const chosenName = payload.planned_exercises[plannedIndex]?.name || 'substitute exercise'
    const lookupDate = savedDateRef.current || originalDate || localSession.date
    const sameDayIndex = sameDaySessionIndex(programSessions ?? [], sessionArrayIndex)
    setIsSwappingPlan(true)
    try {
      await updateSessionPlan(lookupDate, sessionArrayIndex, sameDayIndex, payload)
      setHasSwappedPlan(true)
      setBaseline((prev) =>
        prev ? { ...prev, planned_exercises: payload.planned_exercises } : prev,
      )
      if (savedSessionRef.current) {
        savedSessionRef.current = {
          ...savedSessionRef.current,
          planned_exercises: payload.planned_exercises,
        }
      }
      setLocalSession((prev) =>
        prev
          ? applySessionPlanToLocalSession(prev, payload, { swappedPlannedIndex: plannedIndex })
          : prev,
      )
      pushToast({ message: `Swapped to ${chosenName}`, type: 'success' })
    } catch (err) {
      console.error(err)
      pushToast({ message: 'Failed to swap exercise', type: 'error' })
    } finally {
      setIsSwappingPlan(false)
    }
  }

  const handleSwapDay = async (alternativeIndex: number) => {
    if (readOnly || isSwappingPlan || !localSession) return
    const built = buildDaySwapPayload(localSession, alternativeIndex, activeDayLabel)
    if (!built) return
    const { payload, nextActiveLabel } = built
    const lookupDate = savedDateRef.current || originalDate || localSession.date
    const sameDayIndex = sameDaySessionIndex(programSessions ?? [], sessionArrayIndex)
    setIsSwappingPlan(true)
    try {
      await updateSessionPlan(lookupDate, sessionArrayIndex, sameDayIndex, payload)
      setHasSwappedPlan(true)
      setActiveDayLabel(nextActiveLabel)
      setBaseline((prev) =>
        prev
          ? {
              ...prev,
              planned_exercises: payload.planned_exercises,
              coach_notes: payload.coach_notes,
              alternatives: payload.alternatives,
            }
          : prev,
      )
      if (savedSessionRef.current) {
        savedSessionRef.current = {
          ...savedSessionRef.current,
          planned_exercises: payload.planned_exercises,
          coach_notes: payload.coach_notes,
          alternatives: payload.alternatives,
        }
      }
      setLocalSession((prev) => (prev ? applySessionPlanToLocalSession(prev, payload) : prev))
      pushToast({ message: `Swapped to ${nextActiveLabel}`, type: 'success' })
    } catch (err) {
      console.error(err)
      pushToast({ message: 'Failed to swap workout day', type: 'error' })
    } finally {
      setIsSwappingPlan(false)
    }
  }

  const handleAddPlannedToLog = (planned: PlannedExercise) => {
    if (readOnly) return
    setLocalSession((prev) =>
      prev ? { ...prev, exercises: [...prev.exercises, buildLoggedExerciseFromPlanned(planned)] } : prev,
    )
    markChanged()
  }

  const editorContent = (
    <Stack
      gap={10}
      pb={mode === 'page' ? 'calc(120px + env(safe-area-inset-bottom, 0px))' : undefined}
      className="if-mock-page"
      style={{ maxWidth: mode === 'page' ? 680 : '100vw', margin: mode === 'page' ? '0 auto' : undefined, overflowX: 'clip' }}
      data-testid="session-detail"
    >
      <div className="if-session-topbar">
        <div className="if-session-topbar-main">
          <ActionIcon
            variant="subtle"
            color="gray"
            size={36}
            onClick={handleCloseWithCheck}
            aria-label={mode === 'page' ? 'Back' : 'Close'}
            data-testid="session-back"
          >
            {mode === 'page' ? <ArrowLeft size={16} /> : <X size={16} />}
          </ActionIcon>
          <span style={{ background: hasChanges ? 'var(--accent-blue)' : phaseColorValue, borderRadius: '50%', flexShrink: 0, height: 8, width: 8 }} title={hasChanges ? 'Unsaved changes' : localSession.phase?.name || 'Phase'} />
          <DatePickerInput
            value={localSession.date}
            valueFormat="YYYY-MM-DD"
            onChange={(d) => {
              if (d) updateDate(d as string)
            }}
            size="xs"
            disabled={readOnly}
            data-testid="session-date"
            styles={{
              input: {
                background: 'transparent',
                border: '0',
                color: 'var(--color-text-primary)',
                fontFamily: 'var(--font-mono)',
                fontWeight: 500,
                minHeight: 24,
                padding: 0,
                width: 108,
              },
            }}
          />
        </div>
        <div className="if-session-topbar-meta">
          <span className="if-mock-pill" style={{ background: 'var(--color-background-secondary)', borderColor: 'transparent', color: 'var(--color-text-secondary)', fontSize: 11 }}>
            {localSession.day}
          </span>
          {localSession.week && (
            <span className="if-mock-pill" style={{ background: 'var(--color-background-secondary)', borderColor: 'transparent', color: 'var(--color-text-secondary)', fontSize: 11 }}>
              {localSession.week}
            </span>
          )}
          {localSession.phase?.name && (
            <span className="if-mock-pill" style={{ background: `color-mix(in srgb, ${phaseColorValue} 22%, transparent)`, borderColor: 'transparent', color: phaseColorValue, fontSize: 11 }}>
              {localSession.phase.name}
            </span>
          )}
        </div>
        <Group gap={2} wrap="nowrap" className="if-session-topbar-actions">
          {programAssistant.button}
          <RestTimerHeaderButton />
          <ActionIcon
            variant="subtle"
            color="gray"
            size={36}
            onClick={() => setToolkitExercise({ name: '', targetKg: null, reps: null, isBarbell: true })}
            aria-label="Plate calculator"
            title="Plate calculator"
            data-testid="session-plates"
          >
            <Calculator size={16} />
          </ActionIcon>
          <Menu withinPortal position="bottom-end" shadow="md" width={230}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size={36} aria-label="Session actions" data-testid="session-menu">
                <MoreHorizontal size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<ListChecks size={16} />}
                onClick={() => setNotesHelperOpen(true)}
                styles={{ item: { minHeight: 44, paddingInline: 12 } }}
                data-testid="session-notes-helper"
              >
                {t('session.notesHelper')}
              </Menu.Item>
              <Box visibleFrom="sm">
                <Menu.Item
                  leftSection={<Check size={16} />}
                  onClick={toggleComplete}
                  disabled={readOnly}
                  styles={{ item: { minHeight: 44, paddingInline: 12 } }}
                  data-testid="session-toggle-complete"
                >
                  {localSession.completed ? t('session.markIncomplete') : t('session.markDone')}
                </Menu.Item>
              </Box>
              <Menu.Divider />
              <Menu.Item
                leftSection={<RotateCcw size={16} />}
                onClick={() => setDiscardIntent('reset')}
                disabled={!hasChanges || isSaving || readOnly}
                styles={{ item: { minHeight: 44, paddingInline: 12 } }}
                data-testid="session-discard"
              >
                {t('common.discard')}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                color="red"
                leftSection={<Trash2 size={16} />}
                disabled={readOnly}
                styles={{ item: { minHeight: 44, paddingInline: 12 } }}
                onClick={async () => {
                  if (confirm(t('confirm.deleteSession'))) {
                    await deleteSession(localSession.date, sessionArrayIndex, localSession.id)
                    pushToast({ message: t('session.deletedToast'), type: 'success' })
                    onClose()
                    if (onDeleteSuccess) onDeleteSuccess()
                  }
                }}
                data-testid="session-delete"
              >
                {t('session.deleteButton')}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Button
            visibleFrom="sm"
            size="compact-sm"
            onClick={() => void handleSave()}
            disabled={!hasChanges || isSaving || readOnly}
            loading={isSaving}
            style={{ minHeight: 40 }}
            data-testid="session-save-top"
          >
            {t('common.save')}
          </Button>
        </Group>
      </div>

      <WellnessSummaryStrip
        exerciseCount={localSession.exercises.length}
        setCount={localSession.exercises.reduce((total, exercise) => total + Math.max(0, Math.round(Number(exercise.sets) || 0)), 0)}
        wellness={localSession.wellness}
        bodyWeightKg={localSession.body_weight_kg ?? null}
        sessionRpe={localSession.session_rpe ?? null}
        notes={localSession.session_notes || ''}
        unit={unit as 'kg' | 'lb'}
        readOnly={readOnly}
        onWellnessToggle={setWellnessMode}
        onWellnessChange={updateWellness}
        onLastMealChange={updateLastMeal}
        onBodyWeightChange={updateBodyWeight}
        onRpeChange={updateRpe}
        onNotesChange={updateNotes}
      />

      <SessionPlanBar
        coachNotes={localSession.coach_notes}
        alternatives={localSession.alternatives}
        activeDayLabel={activeDayLabel}
        readOnly={readOnly}
        swapping={isSwappingPlan}
        onSwapDay={(altIndex) => void handleSwapDay(altIndex)}
      />

      <Paper withBorder p={0} radius={10} className="if-card">
        <Box p="12px 16px">
          <Group justify="space-between" align="center" mb="md">
            <Text size="sm" fw={500}>Workout</Text>
            <Button
              variant="light"
              onClick={addExercise}
              leftSection={<Plus size={16} />}
              disabled={readOnly}
              data-testid="session-add-exercise"
            >
              Add Exercise
            </Button>
          </Group>

          <UnmatchedPlannedList
            items={selectVisibleUnmatchedPlanned(localSession, plannedMatch, hasSwappedPlan)}
            unit={unit as 'kg' | 'lb'}
            readOnly={readOnly}
            swapping={isSwappingPlan}
            onSwapExercise={(plannedIndex, altIndex) => void handleSwapExercise(plannedIndex, altIndex)}
            onAddToLog={handleAddPlannedToLog}
          />

          <Stack gap="sm">
          <Stack gap="xs">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={localSession.exercises.map(exerciseDragId)}
                strategy={verticalListSortingStrategy}
              >
                <Stack gap="sm">
                  {localSession.exercises.map((ex, i) => {
                    const matched = plannedMatch.byLoggedIndex[i]
                    return (
                      <div
                        key={exerciseDragId(ex, i)}
                        onFocusCapture={() => setFocusedExercise(i)}
                        onBlurCapture={() => setFocusedExercise((current) => (current === i ? null : current))}
                      >
                        <ExerciseCard
                          exercise={ex}
                          index={i}
                          plannedSets={plannedSetsByExercise[i] ?? []}
                          coachNotes={matched?.planned.coach_notes}
                          alternatives={matched?.planned.alternatives}
                          swappingPlan={isSwappingPlan}
                          onSwapExercise={
                            matched
                              ? (altIndex) => void handleSwapExercise(matched.plannedIndex, altIndex)
                              : undefined
                          }
                          lastLabel={lastTimeByName.get(ex.name) ?? null}
                          setVideos={videosBySet(localSession.exercises, i, localSession.videos)}
                          glossaryNames={glossaryNames}
                          unit={unit as 'kg' | 'lb'}
                          active={activeExerciseIndex === i}
                          disabled={readOnly}
                          onRemove={removeExercise}
                          onUpdate={updateExercise}
                          onUpdateSets={updateSetsWithResize}
                          onUpdateStraight={updateExerciseStraight}
                          onUpdateSet={updateExerciseSet}
                          onSelectStatus={handleSetStatusSelection}
                          onEditReasons={openFailedSetReasons}
                          onOpenHistory={() => setHistoryExerciseName(ex.name)}
                          onOpenPrs={() => setPrsExerciseName(ex.name)}
                          onOpenAssistant={() => setAssistantExerciseIndex(i)}
                          onOpenToolkit={() => openToolkitForExercise(ex)}
                          onShowVideos={() => document.getElementById('session-videos')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                        />
                      </div>
                    )
                  })}
                </Stack>
              </SortableContext>
            </DndContext>
          </Stack>

          <Divider my="sm" />
          <Group justify="space-between" mb="sm" id="session-videos">
            <Group gap="xs">
              <Film size={16} />
              <Text size="sm" fw={500}>Videos</Text>
              {(localSession.videos?.length || 0) > 0 && (
                <Text size="xs" c="dimmed" span>({localSession.videos?.length})</Text>
              )}
            </Group>
              <Button
                size="xs"
                variant="default"
                onClick={() => { setVideoUploadPreset(null); setShowVideoUpload(true) }}
                leftSection={<Plus size={12} />}
                disabled={readOnly}
                data-testid="session-upload-video"
              >
              Upload
            </Button>
          </Group>

          {localSession.videos && localSession.videos.length > 0 ? (
            <VideoGrid
              session={localSession}
              onVideoUpdated={(video) => setLocalSession((prev) => prev ? {
                ...prev,
                videos: (prev.videos || []).map((item) => item.video_id === video.video_id ? video : item),
              } : prev)}
              onVideoRemoved={(videoId) => setLocalSession((prev) => prev ? {
                ...prev,
                videos: (prev.videos || []).filter((item) => item.video_id !== videoId),
              } : prev)}
            />
          ) : (
            <Text size="xs" c="dimmed" py="md">
              No videos uploaded for this session
            </Text>
          )}
          </Stack>
          </Box>
        </Paper>

        <Group gap="sm" wrap="wrap" className="if-session-action-bar">
          <Text size="xs" c={hasChanges ? 'yellow' : 'dimmed'} style={{ alignSelf: 'center' }}>
            {isSaving ? t('common.saving') : hasChanges ? t('common.unsavedChanges') : lastSavedAt ? t('common.saved') : t('common.noChanges')}
          </Text>
          <Box hiddenFrom="sm">
            <Button
              h={44}
              variant={localSession.completed ? 'filled' : 'default'}
              onClick={toggleComplete}
              leftSection={<Check size={16} />}
              disabled={readOnly}
              data-testid="session-toggle-complete-mobile"
            >
              {localSession.completed ? t('session.markIncomplete') : t('session.markDone')}
            </Button>
          </Box>
          <Button
            h={44}
            onClick={() => void handleSave()}
            disabled={!hasChanges || isSaving || readOnly}
            loading={isSaving}
            leftSection={<Save size={16} />}
            data-testid="session-save"
          >
            {t('common.save')}
          </Button>
        </Group>
      </Stack>
  )

  return (
    <>
      {mode === 'drawer' ? (
        <Drawer
          opened={isOpen}
          onClose={handleCloseWithCheck}
          position="right"
          size="xl"
          withCloseButton={false}
          overlayProps={{ backgroundOpacity: 0.25 }}
          styles={{
            inner: {
              overflow: 'hidden',
            },
            content: {
              maxWidth: '100vw',
              overflowX: 'hidden',
            },
            body: {
              overflowX: 'hidden',
            },
          }}
        >
          {editorContent}
        </Drawer>
      ) : (
        <Box>
          {editorContent}
        </Box>
      )}

      <Modal
        opened={discardIntent !== null}
        onClose={() => setDiscardIntent(null)}
        title={t('session.discardTitle')}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {discardIntent === 'close'
              ? t('session.discardLeaveBody')
              : t('session.discardResetBody')}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDiscardIntent(null)}>{t('common.keepEditing')}</Button>
            <Button color="red" onClick={confirmDiscard}>{t('session.discardConfirm')}</Button>
          </Group>
        </Stack>
      </Modal>

      {/* Video Upload Modal */}
      <VideoUploadModal
        session={localSession || baseline}
        isOpen={showVideoUpload}
        initialExerciseName={videoUploadPreset?.exerciseName}
        initialSetNumber={videoUploadPreset?.setNumber}
        onClose={() => { setShowVideoUpload(false); setVideoUploadPreset(null) }}
      />

      {programAssistant.drawer}

      <AssistantChat
        opened={assistantExerciseIndex !== null && localSession !== null}
        onClose={() => setAssistantExerciseIndex(null)}
        scope="session-design"
        context={{ session_date: localSession?.date, session_index: sessionArrayIndex, exercise_index: assistantExerciseIndex ?? undefined }}
        readOnly={readOnly || hasChanges || isSaving}
        onApplied={refreshSession}
      />

      <ResponsiveSheet
        opened={failedReasonTarget !== null}
        onClose={() => {
          setFailedReasonTarget(null)
          setFailedReasonDraft([])
        }}
        title={failedReasonTarget ? t('session.failureReasonsTitle', { number: failedReasonTarget.setIndex + 1 }) : t('session.failureReasonsFallback')}
        size="lg"
        testId="failed-set-reasons-sheet"
      >
        <Stack gap="md">
          <Checkbox.Group
            value={failedReasonDraft}
            onChange={(value) => setFailedReasonDraft(value as FailedSetReason[])}
            data-testid="failed-set-reasons"
          >
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
              {FAILED_SET_REASON_OPTIONS.map((option) => (
                <Checkbox
                  key={option.value}
                  value={option.value}
                  label={option.label}
                />
              ))}
            </SimpleGrid>
          </Checkbox.Group>
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => {
                setFailedReasonTarget(null)
                setFailedReasonDraft([])
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button onClick={saveFailedSetReasons} disabled={failedReasonDraft.length === 0} data-testid="failed-set-reasons-save">
              {t('common.save')}
            </Button>
          </Group>
        </Stack>
      </ResponsiveSheet>

      <SessionNotesHelperModal
        opened={notesHelperOpen}
        onClose={() => setNotesHelperOpen(false)}
        session={localSession}
        sessionIndex={sessionArrayIndex}
        onInsert={(value) => {
          updateNotes(value)
          setNotesHelperOpen(false)
        }}
      />

      <SessionToolkitModal
        opened={toolkitExercise !== null}
        onClose={() => setToolkitExercise(null)}
        exerciseName={toolkitExercise?.name || ''}
        targetKg={toolkitExercise?.targetKg ?? null}
        reps={toolkitExercise?.reps ?? null}
        isBarbell={toolkitExercise?.isBarbell ?? true}
      />

      <ExerciseHistoryModal
        opened={historyExerciseName !== null}
        onClose={() => setHistoryExerciseName(null)}
        exerciseName={historyExerciseName || ''}
        excludeSessionId={localSession.id}
      />

      <ExercisePRsModal
        opened={prsExerciseName !== null}
        onClose={() => setPrsExerciseName(null)}
        exerciseName={prsExerciseName || ''}
      />

      <E1rmPlausibilityModal
        outliers={plausibilityPrompt?.outliers ?? []}
        unit={unit as 'kg' | 'lb'}
        onEdit={() => setPlausibilityPrompt(null)}
        onConfirm={handleConfirmOutliers}
      />
    </>
  )
}
