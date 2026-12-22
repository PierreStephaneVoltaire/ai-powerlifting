import { addDays, format } from 'date-fns'
import type {
  Phase,
  PlannedExercise,
  PlannedExerciseAlternative,
  Session,
  SessionAlternative,
} from '@powerlifting/types'
import { getDayOfWeek, parseLocalDate } from './dates'
import {
  clonePlannedExercise,
  clonePlannedExerciseAlternative,
  cloneSessionAlternative,
  hasNonEmptyText,
  sameDaySessionIndex,
  type SessionPlanPayload,
} from './planAlternatives'

export interface DraftPlannedExerciseAlternative {
  draftKey: string
  alternative: PlannedExerciseAlternative
}

export interface DraftPlannedExercise {
  draftKey: string
  exercise: PlannedExercise
  alternatives: DraftPlannedExerciseAlternative[]
}

export interface DraftSessionAlternative {
  draftKey: string
  id: string
  label: string
  coach_notes: string
  planned_exercises: DraftPlannedExercise[]
}

export interface DesignerSessionDraft {
  date: string | null
  coach_notes: string
  planned_exercises: DraftPlannedExercise[]
  alternatives: DraftSessionAlternative[]
}

export interface SessionTargetResolution {
  sessionArrayIndex: number
  sameDayIndex: number
  sessionId?: string
}

export interface SessionPlanSummary {
  trimmedSessionCoachNotes: string
  hasSessionCoachNotes: boolean
  hasAnyCoachNotes: boolean
  substitutionCount: number
  dayAltCount: number
  hasFeatures: boolean
}

export type WeekCopyCollisionMode = 'overwrite' | 'add'

export type WeekCopyOperation =
  | {
      kind: 'create'
      date: string
      session: Partial<Session> & { date: string }
    }
  | {
      kind: 'update-plan'
      date: string
      sameDayIndex: number
      sessionArrayIndex: number
      payload: SessionPlanPayload
    }
  | {
      kind: 'skip-completed'
      date: string
      sessionId?: string
    }

export interface WeekCopyApi {
  createSession: (session: Partial<Session> & { date: string }) => Promise<unknown>
  updateSessionPlan: (date: string, index: number, payload: SessionPlanPayload) => Promise<void>
}

let draftCounter = 0

export function nextDraftKey(prefix: string): string {
  draftCounter += 1
  return `${prefix}-${draftCounter}`
}

function generateStableId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  draftCounter += 1
  return `${prefix}-${Date.now()}-${draftCounter}`
}

function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    taken.add(base)
    return base
  }
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  const candidate = `${base}-${suffix}`
  taken.add(candidate)
  return candidate
}

function uniqueLabel(base: string, takenLower: Set<string>): string {
  const trimmed = base.trim() || 'Alternative'
  if (!takenLower.has(trimmed.toLowerCase())) {
    takenLower.add(trimmed.toLowerCase())
    return trimmed
  }
  let suffix = 2
  while (takenLower.has(`${trimmed} (${suffix})`.toLowerCase())) suffix += 1
  const candidate = `${trimmed} (${suffix})`
  takenLower.add(candidate.toLowerCase())
  return candidate
}

export function addDaysIso(date: string, days: number): string {
  return format(addDays(parseLocalDate(date), days), 'yyyy-MM-dd')
}

export function createDraftExerciseAlternative(
  initial?: Partial<PlannedExerciseAlternative>,
): DraftPlannedExerciseAlternative {
  const base: PlannedExerciseAlternative = initial
    ? clonePlannedExerciseAlternative({
        name: '',
        sets: 3,
        reps: 5,
        kg: null,
        ...initial,
      })
    : {
        name: '',
        sets: 3,
        reps: 5,
        kg: null,
        load_source: 'rpe',
        load_type: 'rpe',
        load_value: 8,
        rpe_target: 8,
        notes: '',
        coach_notes: '',
        rep_unit: 'reps',
      }
  return {
    draftKey: nextDraftKey('draft-alt-ex'),
    alternative: base,
  }
}

export function createDraftPlannedExercise(
  initial: PlannedExercise,
): DraftPlannedExercise {
  const cloned = clonePlannedExercise(initial)
  const { alternatives, ...exerciseWithoutAlts } = cloned
  return {
    draftKey: nextDraftKey('draft-ex'),
    exercise: exerciseWithoutAlts,
    alternatives: (alternatives ?? []).map((alt) => ({
      draftKey: nextDraftKey('draft-alt-ex'),
      alternative: clonePlannedExerciseAlternative(alt),
    })),
  }
}

export function createDraftDayAlternative(
  existingCount: number,
  existingIds: Iterable<string> = [],
): DraftSessionAlternative {
  const taken = new Set(existingIds)
  let id = generateStableId('alt-day')
  while (taken.has(id)) id = generateStableId('alt-day')
  return {
    draftKey: nextDraftKey('draft-day-alt'),
    id,
    label: `Alternative ${existingCount + 1}`,
    coach_notes: '',
    planned_exercises: [],
  }
}

export function createDraftFromSession(session: Session): DesignerSessionDraft {
  return {
    date: session.date,
    coach_notes: session.coach_notes ?? '',
    planned_exercises: (session.planned_exercises ?? []).map(createDraftPlannedExercise),
    alternatives: (session.alternatives ?? []).map((alt) => {
      const cloned = cloneSessionAlternative(alt)
      return {
        draftKey: nextDraftKey('draft-day-alt'),
        id: cloned.id,
        label: cloned.label,
        coach_notes: cloned.coach_notes ?? '',
        planned_exercises: cloned.planned_exercises.map(createDraftPlannedExercise),
      }
    }),
  }
}

export function createBlankSessionDraft(date: string | null): DesignerSessionDraft {
  return {
    date,
    coach_notes: '',
    planned_exercises: [],
    alternatives: [],
  }
}

function serializePlannedExerciseAlternative(
  alt: PlannedExerciseAlternative,
): PlannedExerciseAlternative {
  const cloned = clonePlannedExerciseAlternative(alt)
  const trimmedCoach = (cloned.coach_notes ?? '').trim()
  return {
    ...cloned,
    coach_notes: trimmedCoach,
  }
}

export function serializeDraftPlannedExercises(
  items: DraftPlannedExercise[],
): PlannedExercise[] {
  return items.map((item) => {
    const base = clonePlannedExerciseAlternative(item.exercise)
    const trimmedCoach = (base.coach_notes ?? '').trim()
    const cleanedAlternatives = item.alternatives
      .filter((alt) => alt.alternative.name.trim().length > 0)
      .map((alt) => serializePlannedExerciseAlternative(alt.alternative))
    return {
      ...base,
      coach_notes: trimmedCoach,
      alternatives: cleanedAlternatives,
    }
  })
}

export function serializeDraftDayAlternatives(
  items: DraftSessionAlternative[],
): SessionAlternative[] {
  const takenIds = new Set<string>()
  return items.map((alt, index) => {
    const rawId = alt.id.trim() || generateStableId('alt-day')
    const id = uniqueId(rawId, takenIds)
    return {
      id,
      label: alt.label.trim() || `Alternative ${index + 1}`,
      coach_notes: alt.coach_notes.trim(),
      planned_exercises: serializeDraftPlannedExercises(alt.planned_exercises),
    }
  })
}

export function buildDesignerSessionPlanPayload(
  draft: DesignerSessionDraft,
  sessionId?: string,
): SessionPlanPayload {
  return {
    planned_exercises: serializeDraftPlannedExercises(draft.planned_exercises),
    coach_notes: draft.coach_notes.trim(),
    alternatives: serializeDraftDayAlternatives(draft.alternatives),
    ...(sessionId ? { session_id: sessionId } : {}),
  }
}

export function buildDesignerCreateSessionPayload(params: {
  draft: DesignerSessionDraft
  date: string
  weekNumber: number
  block: string
  phase?: Phase
}): Partial<Session> & { date: string } {
  const plannedExercises = serializeDraftPlannedExercises(params.draft.planned_exercises)
  const coachNotes = params.draft.coach_notes.trim()
  const alternatives = serializeDraftDayAlternatives(params.draft.alternatives)
  return {
    date: params.date,
    day: getDayOfWeek(params.date),
    week: `W${params.weekNumber}`,
    week_number: params.weekNumber,
    ...(params.phase ? { phase: params.phase } : {}),
    block: params.block,
    status: 'planned',
    completed: false,
    planned_exercises: plannedExercises,
    exercises: [],
    session_notes: '',
    ...(coachNotes ? { coach_notes: coachNotes } : {}),
    ...(alternatives.length > 0 ? { alternatives } : {}),
  }
}

export function resolveSessionTarget(
  sessions: Session[],
  session: Session,
): SessionTargetResolution | null {
  let sessionArrayIndex = sessions.indexOf(session)
  if (sessionArrayIndex < 0 && session.id) {
    sessionArrayIndex = sessions.findIndex((candidate) => candidate.id === session.id)
  }
  if (sessionArrayIndex < 0) return null
  return {
    sessionArrayIndex,
    sameDayIndex: sameDaySessionIndex(sessions, sessionArrayIndex),
    ...(session.id ? { sessionId: session.id } : {}),
  }
}

function countExerciseSubstitutions(exercises: PlannedExercise[] | undefined): number {
  return (exercises ?? []).reduce((sum, ex) => sum + (ex.alternatives?.length ?? 0), 0)
}

function exercisesHaveCoachNotes(exercises: PlannedExercise[] | undefined): boolean {
  return (exercises ?? []).some(
    (ex) =>
      hasNonEmptyText(ex.coach_notes) ||
      (ex.alternatives ?? []).some((alt) => hasNonEmptyText(alt.coach_notes)),
  )
}

export function sessionPlanSummary(session: Session): SessionPlanSummary {
  const trimmedSessionCoachNotes = (session.coach_notes ?? '').trim()
  const hasSessionCoachNotes = trimmedSessionCoachNotes.length > 0
  const alternatives = session.alternatives ?? []
  const dayAltCount = alternatives.length
  const substitutionCount =
    countExerciseSubstitutions(session.planned_exercises) +
    alternatives.reduce((sum, alt) => sum + countExerciseSubstitutions(alt.planned_exercises), 0)
  const hasAnyCoachNotes =
    hasSessionCoachNotes ||
    exercisesHaveCoachNotes(session.planned_exercises) ||
    alternatives.some(
      (alt) => hasNonEmptyText(alt.coach_notes) || exercisesHaveCoachNotes(alt.planned_exercises),
    )
  return {
    trimmedSessionCoachNotes,
    hasSessionCoachNotes,
    hasAnyCoachNotes,
    substitutionCount,
    dayAltCount,
    hasFeatures: hasAnyCoachNotes || substitutionCount > 0 || dayAltCount > 0,
  }
}

export function mergeCoachNotesForAdd(
  existing?: string | null,
  incoming?: string | null,
): string {
  const left = (existing ?? '').trim()
  const right = (incoming ?? '').trim()
  if (!left) return right
  if (!right) return left
  if (left === right) return left
  return `${left}\n\n${right}`
}

export function mergePlannedExercisesForAdd(
  existing: PlannedExercise[] | undefined,
  incoming: PlannedExercise[] | undefined,
): PlannedExercise[] {
  const base = (existing ?? []).map(clonePlannedExercise)
  const takenIds = new Set<string>()
  for (const ex of base) {
    if (ex.id) takenIds.add(ex.id)
  }
  const appended = (incoming ?? []).map((ex) => {
    const cloned = clonePlannedExercise(ex)
    if (cloned.id) {
      cloned.id = uniqueId(cloned.id, takenIds)
    }
    return cloned
  })
  return [...base, ...appended]
}

export function mergeDayAlternativesForAdd(
  existing: SessionAlternative[] | undefined,
  incoming: SessionAlternative[] | undefined,
): SessionAlternative[] {
  const base = (existing ?? []).map(cloneSessionAlternative)
  const takenIds = new Set<string>()
  const takenLabels = new Set<string>()
  for (const alt of base) {
    takenIds.add(alt.id)
    if (alt.label.trim()) takenLabels.add(alt.label.trim().toLowerCase())
  }
  const appended = (incoming ?? []).map((alt, idx) => {
    const cloned = cloneSessionAlternative(alt)
    const rawId = cloned.id.trim() || generateStableId('alt-day')
    const rawLabel = cloned.label.trim() || `Alternative ${base.length + idx + 1}`
    return {
      ...cloned,
      id: uniqueId(rawId, takenIds),
      label: uniqueLabel(rawLabel, takenLabels),
    }
  })
  return [...base, ...appended]
}

export function planWeekCopyOperations(params: {
  allSessions: Session[]
  sourceWeek: number
  targetWeek: number
  block: string
  targetPhase?: Phase
  collisionMode: WeekCopyCollisionMode
}): WeekCopyOperation[] {
  const { allSessions, sourceWeek, targetWeek, block, targetPhase, collisionMode } = params
  const sourceSessions = allSessions.filter(
    (s) => s.week_number === sourceWeek && (s.block ?? 'current') === block,
  )
  const dayOffset = (targetWeek - sourceWeek) * 7
  const sourceDateCounts = new Map<string, number>()
  const operations: WeekCopyOperation[] = []

  for (const src of sourceSessions) {
    const srcOrdinal = sourceDateCounts.get(src.date) ?? 0
    sourceDateCounts.set(src.date, srcOrdinal + 1)
    const targetDate = addDaysIso(src.date, dayOffset)

    const existingOnTarget = allSessions
      .map((session, arrayIndex) => ({ session, arrayIndex }))
      .filter(
        ({ session }) =>
          session.date === targetDate && (session.block ?? 'current') === block,
      )
    const matchedTarget = existingOnTarget[srcOrdinal]

    if (!matchedTarget) {
      const plannedExercises = (src.planned_exercises ?? []).map(clonePlannedExercise)
      const coachNotes = (src.coach_notes ?? '').trim()
      const alternatives = (src.alternatives ?? []).map(cloneSessionAlternative)
      operations.push({
        kind: 'create',
        date: targetDate,
        session: {
          date: targetDate,
          day: getDayOfWeek(targetDate),
          week: `W${targetWeek}`,
          week_number: targetWeek,
          ...(targetPhase ? { phase: targetPhase } : {}),
          block,
          status: 'planned',
          completed: false,
          planned_exercises: plannedExercises,
          exercises: [],
          session_notes: '',
          session_rpe: null,
          body_weight_kg: null,
          ...(coachNotes ? { coach_notes: coachNotes } : {}),
          ...(alternatives.length > 0 ? { alternatives } : {}),
        },
      })
      continue
    }

    const { session: existing, arrayIndex } = matchedTarget
    if (existing.completed) {
      operations.push({
        kind: 'skip-completed',
        date: targetDate,
        ...(existing.id ? { sessionId: existing.id } : {}),
      })
      continue
    }

    const sameDayIndex = sameDaySessionIndex(allSessions, arrayIndex)
    const payload: SessionPlanPayload =
      collisionMode === 'overwrite'
        ? {
            planned_exercises: (src.planned_exercises ?? []).map(clonePlannedExercise),
            coach_notes: (src.coach_notes ?? '').trim(),
            alternatives: (src.alternatives ?? []).map(cloneSessionAlternative),
            ...(existing.id ? { session_id: existing.id } : {}),
          }
        : {
            planned_exercises: mergePlannedExercisesForAdd(
              existing.planned_exercises,
              src.planned_exercises,
            ),
            coach_notes: mergeCoachNotesForAdd(existing.coach_notes, src.coach_notes),
            alternatives: mergeDayAlternativesForAdd(existing.alternatives, src.alternatives),
            ...(existing.id ? { session_id: existing.id } : {}),
          }

    operations.push({
      kind: 'update-plan',
      date: targetDate,
      sameDayIndex,
      sessionArrayIndex: arrayIndex,
      payload,
    })
  }

  return operations
}

export async function executeWeekCopy(
  operations: WeekCopyOperation[],
  apiClient: WeekCopyApi,
): Promise<{ created: number; updated: number; skippedCompleted: number }> {
  let created = 0
  let updated = 0
  let skippedCompleted = 0

  for (const op of operations) {
    if (op.kind === 'skip-completed') {
      skippedCompleted += 1
      continue
    }
    if (op.kind === 'create') {
      await apiClient.createSession(op.session)
      created += 1
      continue
    }
    await apiClient.updateSessionPlan(op.date, op.sameDayIndex, op.payload)
    updated += 1
  }

  return { created, updated, skippedCompleted }
}
