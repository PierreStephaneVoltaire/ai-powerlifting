import type {
  Exercise,
  FailedSetReason,
  LoadSource,
  LoadType,
  PlannedSet,
  RepUnit,
  Session,
} from '@powerlifting/types'

export type PlanWeightUnit = 'kg' | 'lb'

const KG_TO_LB = 2.20462262185

function formatWeightNumber(kg: number | null | undefined, unit: PlanWeightUnit): string {
  if (typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0) return '--'
  const converted = unit === 'lb' ? Math.round(kg * KG_TO_LB * 10) / 10 : Math.round(kg * 10) / 10
  return Number.isInteger(converted) ? String(converted) : converted.toFixed(1)
}

export interface PlannedExerciseAlternative {
  id?: string
  label?: string
  name: string
  glossary_id?: string
  sets: number
  reps: number | null
  reps_max?: number | null
  kg: number | null
  distance_km?: number | null
  rpe_target?: number | null
  load_source?: LoadSource
  load_type?: LoadType
  load_value?: number | null
  notes?: string
  coach_notes?: string
  rep_mode?: 'amrap'
  rep_unit?: RepUnit
  duration_minutes?: number
  set_plan?: PlannedSet[]
  set_ids?: string[]
}

export interface PlannedExerciseWithPlan extends PlannedExerciseAlternative {
  alternatives?: PlannedExerciseAlternative[]
}

export interface SessionAlternative {
  id: string
  label: string
  coach_notes?: string
  planned_exercises: PlannedExerciseWithPlan[]
}

export interface SessionWithPlan extends Omit<Session, 'planned_exercises'> {
  coach_notes?: string
  planned_exercises?: PlannedExerciseWithPlan[]
  alternatives?: SessionAlternative[]
}

export interface SessionPlanPatch {
  planned_exercises: PlannedExerciseWithPlan[]
  coach_notes?: string
  alternatives?: SessionAlternative[]
  session_id?: string
}

export interface ActiveDayOptionMeta {
  id: string
  label: string
}

export function initialActiveDayMeta(
  session: SessionWithPlan,
  primaryLabel = 'Primary workout',
  currentLabel = 'Current workout',
): ActiveDayOptionMeta {
  const alternatives = session.alternatives ?? []
  const hasPrimaryInAlternatives = alternatives.some(
    alt => alt.id === 'primary' || alt.label.trim().toLowerCase() === primaryLabel.trim().toLowerCase(),
  )
  if (hasPrimaryInAlternatives) {
    return { id: 'current', label: currentLabel }
  }
  return { id: 'primary', label: primaryLabel }
}

function cloneSetPlan(setPlan: PlannedSet[] | undefined): PlannedSet[] | undefined {
  if (!Array.isArray(setPlan)) return undefined
  return setPlan.map(entry => ({ ...entry }))
}

export function stripExerciseAlternatives(exercise: PlannedExerciseWithPlan): PlannedExerciseAlternative {
  const { alternatives: _alternatives, ...rest } = exercise
  return {
    ...rest,
    ...(rest.set_plan ? { set_plan: cloneSetPlan(rest.set_plan) } : {}),
    ...(rest.set_ids ? { set_ids: [...rest.set_ids] } : {}),
    coach_notes: typeof rest.coach_notes === 'string' ? rest.coach_notes : '',
  }
}

export function clonePlannedExercise(exercise: PlannedExerciseWithPlan): PlannedExerciseWithPlan {
  const base = stripExerciseAlternatives(exercise)
  const alternatives = (exercise.alternatives ?? []).map(stripExerciseAlternatives)
  return alternatives.length > 0 ? { ...base, alternatives } : base
}

export function cloneSessionAlternative(alternative: SessionAlternative): SessionAlternative {
  return {
    id: alternative.id,
    label: alternative.label,
    coach_notes: typeof alternative.coach_notes === 'string' ? alternative.coach_notes : '',
    planned_exercises: (alternative.planned_exercises ?? []).map(clonePlannedExercise),
  }
}

function uniqueOptionId(preferred: string, existing: Set<string>): string {
  const base = preferred.trim() || 'primary'
  if (!existing.has(base)) return base
  let suffix = 2
  while (existing.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

export function buildExerciseSwapPlan(
  session: SessionWithPlan,
  plannedIndex: number,
  alternativeIndex: number,
): { patch: SessionPlanPatch; nextSession: SessionWithPlan } | null {
  const currentPlanned = session.planned_exercises ?? []
  const target = currentPlanned[plannedIndex]
  if (!target) return null
  const alternatives = target.alternatives ?? []
  const chosen = alternatives[alternativeIndex]
  if (!chosen) return null

  const previousOption = stripExerciseAlternatives(target)
  const remaining = alternatives
    .filter((_, index) => index !== alternativeIndex)
    .map(stripExerciseAlternatives)
  const swapped: PlannedExerciseWithPlan = {
    ...stripExerciseAlternatives(chosen),
    alternatives: [previousOption, ...remaining],
  }
  const planned_exercises = currentPlanned.map((item, index) =>
    index === plannedIndex ? swapped : clonePlannedExercise(item),
  )
  const patch: SessionPlanPatch = {
    planned_exercises,
    ...(session.id ? { session_id: session.id } : {}),
  }
  const nextSession: SessionWithPlan = {
    ...session,
    planned_exercises,
  }
  return { patch, nextSession }
}

export function buildDaySwapPlan(
  session: SessionWithPlan,
  alternativeIndex: number,
  activeDayMeta: ActiveDayOptionMeta,
): { patch: SessionPlanPatch; nextSession: SessionWithPlan; nextActiveDayMeta: ActiveDayOptionMeta } | null {
  const currentAlternatives = session.alternatives ?? []
  const chosen = currentAlternatives[alternativeIndex]
  if (!chosen) return null

  const remaining = currentAlternatives
    .filter((_, index) => index !== alternativeIndex)
    .map(cloneSessionAlternative)
  const usedIds = new Set(remaining.map(item => item.id))
  const retainedPrevious: SessionAlternative = {
    id: uniqueOptionId(activeDayMeta.id, usedIds),
    label: activeDayMeta.label.trim() || 'Primary workout',
    coach_notes: typeof session.coach_notes === 'string' ? session.coach_notes : '',
    planned_exercises: (session.planned_exercises ?? []).map(clonePlannedExercise),
  }

  const nextPlanned = (chosen.planned_exercises ?? []).map(clonePlannedExercise)
  const nextCoachNotes = typeof chosen.coach_notes === 'string' ? chosen.coach_notes : ''
  const nextAlternatives = [retainedPrevious, ...remaining]

  const patch: SessionPlanPatch = {
    planned_exercises: nextPlanned,
    coach_notes: nextCoachNotes,
    alternatives: nextAlternatives,
    ...(session.id ? { session_id: session.id } : {}),
  }
  const nextSession: SessionWithPlan = {
    ...session,
    planned_exercises: nextPlanned,
    coach_notes: nextCoachNotes,
    alternatives: nextAlternatives,
  }
  return {
    patch,
    nextSession,
    nextActiveDayMeta: {
      id: chosen.id,
      label: chosen.label,
    },
  }
}

export function plannedExerciseToLoggedExercise(planned: PlannedExerciseWithPlan, id: string): Exercise {
  const plan = planned.set_plan?.length ? planned.set_plan : null
  const setCount = Math.max(1, plan ? plan.length : Number(planned.sets) || 1)
  const first = plan?.[0]
  const fallbackReps = planned.reps ?? planned.duration_minutes ?? null
  return {
    id,
    name: planned.name,
    sets: setCount,
    kg: first ? (first.kg ?? null) : (planned.kg ?? null),
    load_source: planned.load_source,
    rep_mode: planned.rep_mode,
    rep_unit: planned.rep_unit ?? (planned.duration_minutes != null ? 'minutes' : undefined),
    reps: first ? (first.reps ?? fallbackReps) : fallbackReps,
    ...(plan
      ? {
          sets_data: plan.map(set => ({
            reps: set.reps ?? fallbackReps,
            kg: set.kg ?? null,
            rpe: null,
          })),
        }
      : {}),
    glossary_id: planned.glossary_id,
    rpe_target: planned.rpe_target ?? null,
    notes: planned.notes ?? '',
    set_statuses: Array(setCount).fill('pending'),
    failed_set_reasons: Array.from({ length: setCount }, () => [] as FailedSetReason[]),
  }
}

function matchKey(entry: { id?: string; glossary_id?: string | null; name?: string | null }): string {
  return String(entry.glossary_id || entry.name || '').trim().toLowerCase()
}

export function matchPlannedExercises(
  exercises: Exercise[],
  plannedExercises: PlannedExerciseWithPlan[] | undefined,
): { matchedPlannedByExerciseIndex: (number | null)[]; unmatchedPlannedIndices: number[] } {
  const planned = plannedExercises ?? []
  const used = new Set<number>()
  const matchedPlannedByExerciseIndex: (number | null)[] = exercises.map(() => null)

  for (let exIndex = 0; exIndex < exercises.length; exIndex += 1) {
    const exercise = exercises[exIndex]
    const exId = exercise.id?.trim()
    if (exId) {
      const byId = planned.findIndex((item, idx) => !used.has(idx) && item.id?.trim() === exId)
      if (byId >= 0) {
        used.add(byId)
        matchedPlannedByExerciseIndex[exIndex] = byId
        continue
      }
    }
    const key = matchKey(exercise)
    if (!key) continue
    const byKey = planned.findIndex((item, idx) => !used.has(idx) && matchKey(item) === key)
    if (byKey >= 0) {
      used.add(byKey)
      matchedPlannedByExerciseIndex[exIndex] = byKey
    }
  }

  const unmatchedPlannedIndices: number[] = []
  for (let idx = 0; idx < planned.length; idx += 1) {
    if (!used.has(idx)) unmatchedPlannedIndices.push(idx)
  }
  return { matchedPlannedByExerciseIndex, unmatchedPlannedIndices }
}

export function hasLoggedExerciseWork(session: SessionWithPlan, hadServerExercises: boolean): boolean {
  if (hadServerExercises || session.completed) return true
  if ((session.session_notes ?? '').trim().length > 0) return true
  for (const exercise of session.exercises) {
    const statuses = exercise.set_statuses ?? []
    if (statuses.some(status => status !== 'pending')) return true
    if (exercise.rpe != null) return true
    if ((exercise.sets_data ?? []).some(set => set.rpe != null)) return true
  }
  return false
}

export function formatPlannedPrescription(
  exercise: PlannedExerciseAlternative,
  unit: PlanWeightUnit,
): string {
  const repUnit = exercise.rep_unit ?? (exercise.duration_minutes != null ? 'minutes' : 'reps')
  let repPart = ''
  if (repUnit !== 'reps') {
    const amount = exercise.rep_unit ? exercise.reps : exercise.duration_minutes
    const duration = `${amount ?? ''} ${repUnit === 'minutes' ? 'min' : 'sec'}`.trim()
    repPart = exercise.sets > 1 ? `${exercise.sets} × ${duration}` : duration
  } else if (exercise.rep_mode === 'amrap') {
    repPart = `${exercise.sets} × AMRAP`
  } else {
    repPart = `${exercise.sets} × ${exercise.reps ?? '--'}`
  }

  const parts = [repPart]
  if (exercise.distance_km != null && exercise.distance_km > 0) {
    parts.push(`${exercise.distance_km} km`)
  }
  const weight = formatWeightNumber(exercise.kg, unit)
  if (weight !== '--') {
    parts.push(`${weight} ${unit}`)
  } else if (exercise.load_type === 'percentage' && exercise.load_value != null) {
    parts.push(`${Math.round(exercise.load_value * 100)}%`)
  }
  if (exercise.rpe_target != null) {
    parts.push(`RPE ${exercise.rpe_target}`)
  }
  return parts.join(' · ')
}

export function sessionPlanEndpointPath(date: string, index: number): string {
  return `/programs/current/designer/${encodeURIComponent(date)}/${index}/session-plan`
}

export function sanitizeSessionPlanPatch(patch: SessionPlanPatch): SessionPlanPatch {
  return {
    planned_exercises: patch.planned_exercises.map(clonePlannedExercise),
    ...(patch.coach_notes !== undefined ? { coach_notes: patch.coach_notes } : {}),
    ...(patch.alternatives !== undefined ? { alternatives: patch.alternatives.map(cloneSessionAlternative) } : {}),
    ...(patch.session_id?.trim() ? { session_id: patch.session_id.trim() } : {}),
  }
}

export function extractSessionMutationDate(url: string): string | null {
  const sessionMatch = /^\/sessions\/current\/([^/]+)\//.exec(url)
  if (sessionMatch) return decodeURIComponent(sessionMatch[1])
  const planMatch = /^\/programs\/current\/designer\/([^/]+)\/\d+\/session-plan$/.exec(url)
  if (planMatch) return decodeURIComponent(planMatch[1])
  return null
}

export interface SessionEditorState {
  baseline: SessionWithPlan
  localSession: SessionWithPlan
  hadServerExercises: boolean
  drafts: Record<string, string>
}

export interface PlanSwapTransactionDraft {
  record: string
  version: string
  value: SessionWithPlan
}

export interface ExecutePlanSwapOptions {
  date: string
  sessionIndex: number
  patch: SessionPlanPatch
  getLatestState: () => SessionEditorState | null
  updateState: (updater: (previous: SessionEditorState) => SessionEditorState) => void
  hydrateSession: (session: SessionWithPlan) => SessionWithPlan
  sendOnline: (date: string, sessionIndex: number, patch: SessionPlanPatch) => Promise<unknown>
  isOfflineError: (error: unknown) => boolean
  isQueueable: (method: string, url: string, data: unknown) => boolean
  saveOfflineDraft: (sessionId: string, session: SessionWithPlan) => Promise<PlanSwapTransactionDraft | undefined>
  queueOfflinePlan: (input: {
    url: string
    data: SessionPlanPatch
    draft: PlanSwapTransactionDraft | null
  }) => Promise<void>
  isCurrent?: () => boolean
}

export type ExecutePlanSwapOutcome =
  | { status: 'online' }
  | { status: 'offline' }
  | { status: 'stale' }
  | { status: 'error'; error: unknown }

export function applyPlanSwapToEditorState(
  state: SessionEditorState,
  patch: SessionPlanPatch,
  hydrateSession: (session: SessionWithPlan) => SessionWithPlan,
): SessionEditorState {
  const clean = sanitizeSessionPlanPatch(patch)
  const nextPlanState: Pick<SessionWithPlan, 'planned_exercises' | 'coach_notes' | 'alternatives'> = {
    planned_exercises: clean.planned_exercises,
    ...(clean.coach_notes !== undefined ? { coach_notes: clean.coach_notes } : {}),
    ...(clean.alternatives !== undefined ? { alternatives: clean.alternatives } : {}),
  }
  const hasUnsavedEdits = JSON.stringify(state.baseline) !== JSON.stringify(state.localSession)
  const hasDraftText = Object.keys(state.drafts).length > 0
  const preserveLogged =
    hasLoggedExerciseWork(state.localSession, state.hadServerExercises) || hasUnsavedEdits || hasDraftText

  if (preserveLogged) {
    return {
      ...state,
      baseline: { ...state.baseline, ...nextPlanState },
      localSession: { ...state.localSession, ...nextPlanState },
    }
  }

  const hydrated = hydrateSession({ ...state.baseline, ...nextPlanState, exercises: [] })
  const clonedLocal = JSON.parse(JSON.stringify(hydrated)) as SessionWithPlan
  return {
    ...state,
    baseline: hydrated,
    localSession: clonedLocal,
    drafts: {},
  }
}

export async function executePlanSwapTransaction(
  options: ExecutePlanSwapOptions,
): Promise<ExecutePlanSwapOutcome> {
  const cleanPatch = sanitizeSessionPlanPatch(options.patch)
  const isCurrent = options.isCurrent ?? (() => true)

  try {
    await options.sendOnline(options.date, options.sessionIndex, cleanPatch)
    if (!isCurrent()) return { status: 'stale' }
    options.updateState(previous => applyPlanSwapToEditorState(previous, cleanPatch, options.hydrateSession))
    return { status: 'online' }
  } catch (error: unknown) {
    if (!isCurrent()) return { status: 'stale' }
    const url = sessionPlanEndpointPath(options.date, options.sessionIndex)
    if (!options.isOfflineError(error) || !options.isQueueable('PUT', url, cleanPatch)) {
      return { status: 'error', error }
    }

    let currentBeforeQueue = options.getLatestState()
    if (!currentBeforeQueue) return { status: 'stale' }

    const prepared = applyPlanSwapToEditorState(currentBeforeQueue, cleanPatch, options.hydrateSession)
    let hasUnsavedEdits = JSON.stringify(prepared.baseline) !== JSON.stringify(prepared.localSession)
    let savedDraft: PlanSwapTransactionDraft | undefined
    if (currentBeforeQueue.localSession.id) {
      savedDraft = await options.saveOfflineDraft(currentBeforeQueue.localSession.id, prepared.localSession).catch(() => undefined)
    }
    if (!isCurrent()) return { status: 'stale' }

    const afterDraftSave = options.getLatestState()
    if (afterDraftSave && afterDraftSave !== currentBeforeQueue) {
      currentBeforeQueue = afterDraftSave
      const updatedPrepared = applyPlanSwapToEditorState(afterDraftSave, cleanPatch, options.hydrateSession)
      hasUnsavedEdits = JSON.stringify(updatedPrepared.baseline) !== JSON.stringify(updatedPrepared.localSession)
      if (afterDraftSave.localSession.id) {
        savedDraft = await options.saveOfflineDraft(afterDraftSave.localSession.id, updatedPrepared.localSession).catch(() => undefined)
      }
      if (!isCurrent()) return { status: 'stale' }
    }

    const draftToBind = savedDraft && !hasUnsavedEdits ? savedDraft : null
    await options.queueOfflinePlan({ url, data: cleanPatch, draft: draftToBind })
    if (!isCurrent()) return { status: 'stale' }

    const afterQueue = options.getLatestState()
    if (afterQueue && afterQueue !== currentBeforeQueue && afterQueue.localSession.id) {
      const latestPrepared = applyPlanSwapToEditorState(afterQueue, cleanPatch, options.hydrateSession)
      await options.saveOfflineDraft(afterQueue.localSession.id, latestPrepared.localSession).catch(() => undefined)
    }
    if (!isCurrent()) return { status: 'stale' }

    options.updateState(previous => applyPlanSwapToEditorState(previous, cleanPatch, options.hydrateSession))
    return { status: 'offline' }
  }
}
