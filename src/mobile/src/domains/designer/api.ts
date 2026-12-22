import type {
  BlockTransitionInput,
  BlockTransitionResult,
  GlossaryExercise,
  Phase,
  PlannedExercise,
} from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'
import { updateSessionPlan } from '@/domains/sessions/api'
import type { ProgramWithPlan, SessionPlanPatch, SessionWithPlan } from './session-plan-model'

export async function designerFetchProgram(signal?: AbortSignal): Promise<ProgramWithPlan> {
  return nativeFetch<ProgramWithPlan>('/programs/current', { signal })
}

export async function transitionBlock(input: BlockTransitionInput): Promise<BlockTransitionResult> {
  return nativeFetch<BlockTransitionResult>('/programs/current/blocks/transition', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function updatePhases(phases: Phase[], block?: string): Promise<void> {
  const body: { phases: Phase[]; block?: string } = { phases }
  if (block !== undefined) body.block = block
  await nativeFetch('/programs/current/phases', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function designerCreateSession(
  session: Partial<SessionWithPlan> & { date: string },
): Promise<SessionWithPlan> {
  const result = await nativeFetch<{ success: boolean; session: SessionWithPlan }>('/sessions/current', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...session, exercises: [] }),
  })
  return result.session
}

export async function designerDeleteSession(
  date: string,
  index: number,
  sessionId?: string,
): Promise<void> {
  await nativeFetch(`/sessions/current/${encodeURIComponent(date)}/${index}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: sessionId ? JSON.stringify({ session_id: sessionId }) : undefined,
  })
}

export async function designerRescheduleSession(
  date: string,
  index: number,
  newDate: string,
  newDay: string,
  sessionId?: string,
): Promise<void> {
  await nativeFetch(`/sessions/current/${encodeURIComponent(date)}/${index}/reschedule`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newDate, newDay, ...(sessionId ? { session_id: sessionId } : {}) }),
  })
}

export async function designerUpdateSessionPlan(
  date: string,
  index: number,
  patch: SessionPlanPatch,
  signal?: AbortSignal,
): Promise<{ success: boolean }> {
  return updateSessionPlan(date, index, patch, signal)
}

export async function updatePlannedExercises(
  date: string,
  index: number,
  plannedExercises: PlannedExercise[],
  sessionId?: string,
): Promise<void> {
  await nativeFetch(`/programs/current/designer/${encodeURIComponent(date)}/${index}/planned-exercises`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ planned_exercises: plannedExercises, ...(sessionId ? { session_id: sessionId } : {}) }),
  })
}

export async function fetchDesignerGlossary(signal?: AbortSignal): Promise<GlossaryExercise[]> {
  const result = await nativeFetch<{ entries?: GlossaryExercise[] } | GlossaryExercise[]>('/exercises', { signal })
  if (Array.isArray(result)) return result
  return result.entries ?? []
}
