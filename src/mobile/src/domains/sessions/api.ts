import type {
  Exercise,
  ExerciseHistoryEntry,
  ExercisePRRecord,
  FailedSetReason,
  Program,
  Session,
  SessionWellness,
  SetStatus,
} from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'
import { normalizeSetData } from './set-data'
import {
  sanitizeSessionPlanPatch,
  sessionPlanEndpointPath,
  type SessionPlanPatch,
  type SessionWithPlan,
} from './session-plan'

export interface SessionMutationResult {
  success: boolean
  session: Session
}

export async function fetchProgram(signal?: AbortSignal): Promise<Program> {
  return nativeFetch<Program>('/programs/current', { signal })
}

export async function fetchSession(
  date: string,
  index: number,
  sessionId?: string,
  signal?: AbortSignal,
): Promise<Session> {
  return nativeFetch<Session>(`/sessions/current/${encodeURIComponent(date)}/${index}`, { signal })
}

export async function createSession(input: { date: string; day: string; exercises?: Exercise[] }): Promise<Session> {
  const result = await nativeFetch<{ success: boolean; session: Session }>('/sessions/current', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, exercises: input.exercises ?? [] }),
  })
  return result.session
}

export async function deleteSession(date: string, index: number, sessionId?: string): Promise<SessionMutationResult> {
  return nativeFetch<SessionMutationResult>(`/sessions/current/${encodeURIComponent(date)}/${index}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: sessionId ? JSON.stringify({ session_id: sessionId }) : undefined,
  })
}

export async function rescheduleSession(
  date: string,
  index: number,
  newDate: string,
  newDay: string,
  sessionId?: string,
): Promise<Session> {
  const result = await nativeFetch<{ success: boolean; session: Session }>(
    `/sessions/current/${encodeURIComponent(date)}/${index}/reschedule`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newDate, newDay, ...(sessionId ? { session_id: sessionId } : {}) }),
    },
  )
  return result.session
}

export async function addExercise(
  date: string,
  index: number,
  exercise: Exercise,
  sessionId?: string,
): Promise<Session> {
  const result = await nativeFetch<{ success: boolean; session: Session }>(
    `/sessions/current/${encodeURIComponent(date)}/${index}/exercise`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...exercise, ...(sessionId ? { session_id: sessionId } : {}) }),
    },
  )
  return result.session
}

export async function removeExercise(
  date: string,
  index: number,
  exerciseIndex: number,
  sessionId?: string,
): Promise<Session> {
  const result = await nativeFetch<{ success: boolean; session: Session }>(
    `/sessions/current/${encodeURIComponent(date)}/${index}/exercise/${exerciseIndex}`,
    {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: sessionId ? JSON.stringify({ session_id: sessionId }) : undefined,
    },
  )
  return result.session
}

export async function updateExerciseField(
  date: string,
  index: number,
  exerciseIndex: number,
  field: string,
  value: unknown,
  sessionId?: string,
): Promise<Session> {
  const result = await nativeFetch<{ success: boolean; session: Session }>(
    `/sessions/current/${encodeURIComponent(date)}/${index}/exercise/${exerciseIndex}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ field, value, ...(sessionId ? { session_id: sessionId } : {}) }),
    },
  )
  return result.session
}

export async function replaceSession(
  date: string,
  index: number,
  session: SessionWithPlan,
  signal?: AbortSignal,
): Promise<SessionMutationResult> {
  return nativeFetch<SessionMutationResult>(`/sessions/current/${encodeURIComponent(date)}/${index}`, {
    method: 'PUT',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session),
  })
}

export async function updateSessionPlan(
  date: string,
  index: number,
  patch: SessionPlanPatch,
  signal?: AbortSignal,
): Promise<{ success: boolean }> {
  return nativeFetch<{ success: boolean }>(sessionPlanEndpointPath(date, index), {
    method: 'PUT',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sanitizeSessionPlanPatch(patch)),
  })
}

export type AutoRegulationMode = 'change_exercise' | 'change_weight'

export interface AutoRegulationConversationEntry {
  role: 'user' | 'assistant'
  content: string
}

export interface AutoRegulationResponse {
  status: 'needs_more_info' | 'denied' | 'ready'
  message: string
  follow_up_questions: string[]
  proposed_exercises: Exercise[] | null
  diff: string[]
  reasoning: string
  reasoning_note: string
}

export async function requestAutoRegulation(
  date: string,
  index: number,
  data: {
    session: Session
    exerciseIndex: number
    mode: AutoRegulationMode
    toggles: Record<string, boolean>
    userMessage: string
    conversation: AutoRegulationConversationEntry[]
  },
): Promise<AutoRegulationResponse> {
  return nativeFetch<AutoRegulationResponse>(`/sessions/current/${encodeURIComponent(date)}/${index}/autoregulation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

export async function draftSessionNotes(
  date: string,
  index: number,
  data: { session: Session; answers: Record<string, string> },
): Promise<{ notes: string }> {
  return nativeFetch<{ notes: string }>(`/sessions/current/${encodeURIComponent(date)}/${index}/notes/draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

export async function fetchExerciseHistory(
  exercise: string,
  excludeSessionId?: string,
  signal?: AbortSignal,
): Promise<ExerciseHistoryEntry[]> {
  const query = new URLSearchParams({ exercise })
  if (excludeSessionId) query.set('excludeSessionId', excludeSessionId)
  const result = await nativeFetch<{ entries: ExerciseHistoryEntry[] }>(
    `/sessions/current/exercise-history?${query.toString()}`,
    { signal },
  )
  return result.entries ?? []
}

export async function fetchExercisePRs(
  exercise: string,
  signal?: AbortSignal,
): Promise<ExercisePRRecord[]> {
  const query = new URLSearchParams({ exercise })
  const result = await nativeFetch<{ records: ExercisePRRecord[] }>(
    `/sessions/current/exercise-prs?${query.toString()}`,
    { signal },
  )
  return result.records ?? []
}

export function sessionDateIndex(
  sessions: Pick<Session, 'id' | 'date'>[],
  target: Pick<Session, 'id' | 'date'>,
): number {
  const dated = sessions.filter((session) => session.date === target.date)
  if (dated.length === 0) return 0
  if (target.id) {
    const byId = dated.findIndex((session) => session.id === target.id)
    if (byId >= 0) return byId
  }
  const byRef = dated.indexOf(target)
  return byRef >= 0 ? byRef : 0
}

export function sessionIndexForRoute(
  sessions: Pick<Session, 'id' | 'date'>[],
  date: string,
  index?: string,
  id?: string | null,
): number {
  if (id) return sessions.findIndex((session) => session.id === id)
  const matches = sessions.flatMap((session, position) => (session.date === date ? [position] : []))
  if (index !== undefined) {
    if (!/^\d+$/.test(index)) return -1
    const parsed = Number(index)
    if (sessions[parsed]?.date === date) return parsed
    if (parsed >= 0 && parsed < matches.length) return matches[parsed]
    return -1
  }
  return matches.length === 1 ? matches[0] : -1
}

export function sessionRoute(session: Pick<Session, 'id' | 'date'>, index: number): string {
  const path = `/session/${encodeURIComponent(session.date)}`
  if (session.id) return `${path}?session=${encodeURIComponent(session.id)}`
  return index >= 0 ? `${path}/${index}` : path
}

export function normalizeSetStatuses(exercise: Exercise, sessionCompleted = false): SetStatus[] {
  const setCount = Math.max(0, Math.round(Number(exercise.sets) || 0))
  const fallbackStatus: SetStatus = sessionCompleted ? 'completed' : 'pending'
  const source = Array.isArray(exercise.set_statuses)
    ? exercise.set_statuses
    : Array.from({ length: setCount }, () => fallbackStatus)
  const normalized = source.slice(0, setCount).map((status) =>
    status === 'completed' || status === 'failed' || status === 'skipped' || status === 'pending'
      ? status
      : fallbackStatus,
  )
  while (normalized.length < setCount) normalized.push(fallbackStatus)
  return normalized
}

export function normalizeFailedSetReasons(
  exercise: Exercise,
  statuses = normalizeSetStatuses(exercise),
): FailedSetReason[][] {
  const source = Array.isArray(exercise.failed_set_reasons) ? exercise.failed_set_reasons : []
  return statuses.map((status, setIndex) => {
    if (status !== 'failed') return []
    const rawReasons = Array.isArray(source[setIndex]) ? source[setIndex] : []
    const reasons: FailedSetReason[] = []
    for (const rawReason of rawReasons) {
      if (
        typeof rawReason === 'string' &&
        FAILED_SET_REASON_VALUES.has(rawReason as FailedSetReason) &&
        !reasons.includes(rawReason as FailedSetReason)
      ) {
        reasons.push(rawReason as FailedSetReason)
      }
    }
    return reasons
  })
}

const FAILED_SET_REASON_VALUES = new Set<FailedSetReason>([
  'strength_failure',
  'technical_failure',
  'command_failure',
  'grip',
  'depth',
  'pause',
  'lockout',
  'balance',
  'pain',
  'fatigue',
  'misload_bad_attempt_selection',
])

export { normalizeSetData } from './set-data'

let exerciseIdCounter = 0

function nextExerciseId(): string {
  exerciseIdCounter += 1
  return `ex-${Date.now()}-${exerciseIdCounter}`
}

function exerciseMatchKey(exercise: { glossary_id?: string | null; name?: string | null }): string {
  return String(exercise.glossary_id || exercise.name || '').trim().toLowerCase()
}

function hydratePendingExerciseFromPlanned(exercise: Exercise, planned: NonNullable<Session['planned_exercises']>[number]): Exercise {
  const plan = planned.set_plan?.length ? planned.set_plan : null
  if (!plan) return exercise
  if (Array.isArray(exercise.sets_data) && exercise.sets_data.length > 0) return exercise
  const statuses = Array.isArray(exercise.set_statuses) ? exercise.set_statuses : []
  if (statuses.some((status) => status !== 'pending')) return exercise
  const fallbackReps = planned.reps ?? planned.duration_minutes ?? exercise.reps ?? null
  const first = plan[0]
  const setCount = plan.length
  return {
    ...exercise,
    sets: setCount,
    kg: first ? (first.kg ?? null) : exercise.kg,
    reps: first ? (first.reps ?? fallbackReps) : exercise.reps,
    rpe_target: exercise.rpe_target ?? planned.rpe_target,
    sets_data: plan.map((set) => ({
      reps: set.reps ?? fallbackReps,
      kg: set.kg ?? null,
      rpe: null,
    })),
    set_statuses: Array.from({ length: setCount }, (_, index) => statuses[index] ?? 'pending'),
    failed_set_reasons: Array.from({ length: setCount }, (_, index) => exercise.failed_set_reasons?.[index] ?? []),
  }
}

export function editableSession(session: Session): Session {
  const clone = JSON.parse(JSON.stringify(session)) as Session
  if (!clone.completed && (clone.planned_exercises?.length ?? 0) > 0) {
    if (clone.exercises.length === 0) {
      clone.exercises = clone.planned_exercises!.map((planned) => {
        const plan = planned.set_plan?.length ? planned.set_plan : null
        const setCount = plan ? plan.length : planned.sets
        const first = plan?.[0]
        const fallbackReps = planned.reps ?? planned.duration_minutes ?? null
        return {
          name: planned.name,
          sets: setCount,
          kg: first ? (first.kg ?? null) : planned.kg,
          load_source: planned.load_source,
          rep_mode: planned.rep_mode,
          rep_unit: planned.rep_unit ?? (planned.duration_minutes != null ? 'minutes' : undefined),
          reps: first ? (first.reps ?? fallbackReps) : fallbackReps,
          ...(plan
            ? {
                sets_data: plan.map((set) => ({
                  reps: set.reps ?? fallbackReps,
                  kg: set.kg ?? null,
                  rpe: null,
                })),
              }
            : {}),
          glossary_id: planned.glossary_id,
          rpe_target: planned.rpe_target,
          notes: planned.notes ?? '',
          set_statuses: Array(setCount).fill('pending'),
          failed_set_reasons: Array.from({ length: setCount }, () => [] as FailedSetReason[]),
        }
      })
    } else {
      const plannedByKey = new Map<string, NonNullable<Session['planned_exercises']>>()
      for (const planned of clone.planned_exercises!) {
        const key = exerciseMatchKey(planned)
        const queue = plannedByKey.get(key)
        if (queue) queue.push(planned)
        else plannedByKey.set(key, [planned])
      }
      clone.exercises = clone.exercises.map((exercise) => {
        const matched = plannedByKey.get(exerciseMatchKey(exercise))?.shift()
        return matched ? hydratePendingExerciseFromPlanned(exercise, matched) : exercise
      })
    }
  }
  clone.exercises = clone.exercises.map((exercise) => ({
    ...withSetStatusFields(
      exercise.duration_minutes != null && !exercise.rep_unit
        ? { ...exercise, rep_unit: 'minutes' as const, reps: exercise.duration_minutes, duration_minutes: undefined }
        : exercise,
      clone.completed,
    ),
    id: exercise.id || nextExerciseId(),
  }))
  return clone
}

export function withSetStatusFields(exercise: Exercise, sessionCompleted = false): Exercise {
  const set_statuses = normalizeSetStatuses(exercise, sessionCompleted)
  const failed_set_reasons = normalizeFailedSetReasons(exercise, set_statuses)
  return { ...exercise, set_statuses, failed_set_reasons }
}

export function finalizeSessionForSave(session: Session): Session {
  return {
    ...session,
    status: session.completed ? 'completed' : (session.status || 'planned'),
    exercises: session.exercises.map((exercise) => {
      const set_statuses = normalizeSetStatuses(exercise, session.completed).map((status) =>
        session.completed && status === 'pending' ? 'completed' : status,
      )
      return withSetStatusFields({ ...exercise, set_statuses }, session.completed)
    }),
  }
}

export function isValidRpe(value: number): boolean {
  return value >= 1 && value <= 10 && (value * 2) % 1 === 0
}

export function validateRpeValues(session: Session): string | null {
  for (const exercise of session.exercises) {
    const setData = normalizeSetData(exercise)
    for (let index = 0; index < setData.length; index += 1) {
      const rpe = setData[index].rpe
      if (rpe != null && !isValidRpe(rpe)) {
        return `Exercise "${exercise.name || 'unnamed'}" set ${index + 1} has RPE ${rpe}, must be 1-10 in 0.5 increments.`
      }
    }
    const exerciseRpe = exercise.rpe
    if (exerciseRpe != null && !isValidRpe(exerciseRpe)) {
      return `Exercise "${exercise.name || 'unnamed'}" has RPE ${exerciseRpe}, must be 1-10 in 0.5 increments.`
    }
  }
  if (session.session_rpe != null && !isValidRpe(session.session_rpe)) {
    return `Session RPE ${session.session_rpe}, must be 1-10 in 0.5 increments.`
  }
  return null
}

export function clampWellnessScore(value: number): 1 | 2 | 3 | 4 | 5 {
  return Math.max(1, Math.min(5, Math.round(value))) as 1 | 2 | 3 | 4 | 5
}

export function createDefaultWellness(existing?: SessionWellness | null): SessionWellness {
  return {
    sleep: clampWellnessScore(existing?.sleep ?? 3),
    soreness: clampWellnessScore(existing?.soreness ?? 3),
    mood: clampWellnessScore(existing?.mood ?? 3),
    stress: clampWellnessScore(existing?.stress ?? 3),
    energy: clampWellnessScore(existing?.energy ?? 3),
    recorded_at: existing?.recorded_at ?? new Date().toISOString(),
  }
}
