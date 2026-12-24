import type { LoadType, Phase, PlannedSet, Program, RepUnit } from '@powerlifting/types'
import {
  clonePlannedExercise,
  cloneSessionAlternative,
  sanitizeSessionPlanPatch,
  type PlannedExerciseAlternative,
  type PlannedExerciseWithPlan,
  type SessionAlternative,
  type SessionPlanPatch,
  type SessionWithPlan,
} from '@/domains/sessions/session-plan'
import { formatWeightWithUnit, type WeightUnit } from '@/lib/units'

export type {
  PlannedExerciseAlternative,
  PlannedExerciseWithPlan,
  SessionAlternative,
  SessionPlanPatch,
  SessionWithPlan,
}

export type DesignerRepModeChoice = 'reps' | 'amrap' | 'minutes' | 'seconds' | 'distance'

export interface ProgramWithPlan extends Omit<Program, 'sessions'> {
  sessions: SessionWithPlan[]
}

export const DESIGNER_LOAD_TYPES: readonly LoadType[] = [
  'percentage',
  'absolute',
  'rpe',
  'duration',
  'unresolvable',
]

export const DESIGNER_REP_MODES: readonly DesignerRepModeChoice[] = [
  'reps',
  'amrap',
  'minutes',
  'seconds',
  'distance',
]

export function trimmedPlanText(value: string | undefined | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function visiblePlannedAlternatives(
  alternatives: PlannedExerciseAlternative[] | undefined,
): PlannedExerciseAlternative[] {
  if (!Array.isArray(alternatives)) return []
  return alternatives.filter(item => trimmedPlanText(item?.name).length > 0)
}

export function hasPlannedExerciseFeatures(
  exercise: Pick<PlannedExerciseWithPlan, 'coach_notes' | 'alternatives'>,
): boolean {
  return (
    trimmedPlanText(exercise.coach_notes).length > 0 ||
    visiblePlannedAlternatives(exercise.alternatives).length > 0
  )
}

export function countSessionSubstitutions(
  session: Pick<SessionWithPlan, 'planned_exercises' | 'alternatives'>,
): number {
  const primary = (session.planned_exercises ?? []).reduce(
    (sum, exercise) => sum + visiblePlannedAlternatives(exercise.alternatives).length,
    0,
  )
  const dayAlts = (session.alternatives ?? []).reduce(
    (sum, alternative) =>
      sum +
      (alternative.planned_exercises ?? []).reduce(
        (inner, exercise) => inner + visiblePlannedAlternatives(exercise.alternatives).length,
        0,
      ),
    0,
  )
  return primary + dayAlts
}

export function countSessionDayAlternatives(session: Pick<SessionWithPlan, 'alternatives'>): number {
  return session.alternatives?.length ?? 0
}

export function hasSessionPlanFeatures(
  session: Pick<SessionWithPlan, 'coach_notes' | 'planned_exercises' | 'alternatives'>,
): boolean {
  if (trimmedPlanText(session.coach_notes).length > 0) return true
  if (countSessionDayAlternatives(session) > 0) return true
  if (countSessionSubstitutions(session) > 0) return true
  return (session.planned_exercises ?? []).some(exercise => hasPlannedExerciseFeatures(exercise))
}

export function plannedExerciseRepMode(
  exercise: Pick<PlannedExerciseAlternative, 'rep_mode' | 'rep_unit' | 'duration_minutes' | 'distance_km' | 'load_source' | 'load_type'>,
): DesignerRepModeChoice {
  if (exercise.rep_mode === 'amrap') return 'amrap'
  if (exercise.distance_km != null || exercise.load_source === 'distance' || exercise.load_type === 'distance') return 'distance'
  if (exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds') return exercise.rep_unit
  if (exercise.duration_minutes != null) return 'minutes'
  return 'reps'
}

export function shouldAutoExpandLoadOptions(exercise: PlannedExerciseAlternative): boolean {
  const repChoice = plannedExerciseRepMode(exercise)
  if (repChoice !== 'reps') return true
  if (exercise.kg == null && exercise.load_type != null) return true
  if (exercise.kg == null && exercise.load_value != null) return true
  return false
}

export function formatDesignerPrescription(
  exercise: PlannedExerciseAlternative,
  weightUnit: WeightUnit,
): string {
  if (exercise.distance_km != null || exercise.load_source === 'distance' || exercise.load_type === 'distance') {
    return `${exercise.sets} x ${exercise.distance_km ?? exercise.reps ?? ''} km`
  }
  const repUnit = exercise.rep_unit ?? (exercise.duration_minutes != null ? 'minutes' : 'reps')
  const unitSuffix = repUnit === 'minutes' ? ' min' : repUnit === 'seconds' ? ' sec' : ''
  const rawReps = exercise.rep_unit ? exercise.reps : (exercise.reps ?? exercise.duration_minutes ?? null)
  const reps =
    exercise.rep_mode === 'amrap'
      ? 'AMRAP'
      : rawReps != null && exercise.reps_max != null && exercise.reps_max > rawReps
        ? `${rawReps}-${exercise.reps_max}${unitSuffix}`
        : rawReps != null
          ? `${rawReps}${unitSuffix}`
          : unitSuffix.trim()

  const loadParts: string[] = []
  if (exercise.kg != null && Number.isFinite(exercise.kg)) {
    loadParts.push(formatWeightWithUnit(exercise.kg, weightUnit))
  } else if (exercise.load_type === 'percentage' && exercise.load_value != null && Number.isFinite(exercise.load_value)) {
    loadParts.push(`${Math.round(exercise.load_value * 100)}%`)
  } else if (exercise.load_type === 'absolute' && exercise.load_value != null && Number.isFinite(exercise.load_value)) {
    loadParts.push(formatWeightWithUnit(exercise.load_value, weightUnit))
  } else if (exercise.load_source === 'rpe' || exercise.load_type === 'rpe') {
    const rpe = exercise.rpe_target ?? exercise.load_value
    loadParts.push(`RPE ${rpe ?? '-'}`)
  }

  const alreadyHasRpe = loadParts.some(part => part.startsWith('RPE '))
  if (!alreadyHasRpe && exercise.rpe_target != null && Number.isFinite(exercise.rpe_target)) {
    if (loadParts.length === 0) {
      loadParts.push(`RPE ${exercise.rpe_target}`)
    } else {
      loadParts.push(`RPE ${exercise.rpe_target}`)
    }
  }

  const loadText = loadParts.join(' · ')
  const base = `${exercise.sets} x ${reps}`.trim()
  return loadText ? `${base} @ ${loadText}` : base
}

function clampRpe(value: number): number {
  return Math.max(1, Math.min(10, Math.round(value * 2) / 2))
}

function cloneSetPlan(setPlan: PlannedSet[] | undefined): PlannedSet[] | undefined {
  if (!Array.isArray(setPlan)) return undefined
  return setPlan.map(entry => ({ ...entry }))
}

export function normalizePlannedExerciseAlternative(
  exercise: PlannedExerciseAlternative,
): PlannedExerciseAlternative {
  const repMode = exercise.rep_mode === 'amrap' ? 'amrap' : undefined
  const repUnit: RepUnit | undefined =
    exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds' || exercise.rep_unit === 'reps'
      ? exercise.rep_unit
      : exercise.duration_minutes != null
        ? 'minutes'
        : undefined
  const rawReps = repMode === 'amrap' ? null : (exercise.reps ?? exercise.duration_minutes ?? null)
  const normalizedReps = rawReps != null && Number.isFinite(rawReps) ? rawReps : null
  const normalizedRepsMax =
    repMode !== 'amrap' && exercise.reps_max != null && Number.isFinite(exercise.reps_max)
      ? exercise.reps_max
      : undefined
  const normalizedKg = exercise.kg != null && Number.isFinite(exercise.kg) ? exercise.kg : null
  const normalizedLoadValue =
    exercise.load_value != null && Number.isFinite(exercise.load_value) ? exercise.load_value : null
  const normalizedRpe =
    exercise.rpe_target != null && Number.isFinite(exercise.rpe_target)
      ? clampRpe(exercise.rpe_target)
      : exercise.rpe_target === null
        ? null
        : undefined

  const result: PlannedExerciseAlternative = {
    ...exercise,
    name: trimmedPlanText(exercise.name),
    sets: Number.isFinite(exercise.sets) && exercise.sets >= 0 ? Math.round(exercise.sets) : 0,
    reps: normalizedReps,
    kg: normalizedKg,
    coach_notes: trimmedPlanText(exercise.coach_notes),
  }
  if (exercise.distance_km != null && Number.isFinite(exercise.distance_km)) result.distance_km = exercise.distance_km
  else delete result.distance_km

  if (exercise.id?.trim()) result.id = exercise.id.trim()
  else delete result.id

  if (exercise.label?.trim()) result.label = exercise.label.trim()
  else delete result.label

  if (exercise.glossary_id?.trim()) result.glossary_id = exercise.glossary_id.trim()
  else delete result.glossary_id

  if (typeof exercise.notes === 'string') result.notes = exercise.notes.trim()
  else delete result.notes

  if (normalizedRepsMax !== undefined) result.reps_max = normalizedRepsMax
  else delete result.reps_max

  if (repMode) result.rep_mode = repMode
  else delete result.rep_mode

  if (repUnit) result.rep_unit = repUnit
  else delete result.rep_unit

  if (normalizedRpe !== undefined) result.rpe_target = normalizedRpe
  else delete result.rpe_target

  if (exercise.load_type !== undefined) result.load_type = exercise.load_type
  else delete result.load_type

  if (exercise.load_value !== undefined) result.load_value = normalizedLoadValue
  else delete result.load_value

  if (exercise.set_plan) result.set_plan = cloneSetPlan(exercise.set_plan)
  else delete result.set_plan

  if (exercise.set_ids) result.set_ids = [...exercise.set_ids]
  else delete result.set_ids

  return result
}

export function normalizePlannedExercise(
  exercise: PlannedExerciseWithPlan,
): PlannedExerciseWithPlan {
  const { alternatives: rawAlternatives, ...baseInput } = exercise
  const base = normalizePlannedExerciseAlternative(baseInput)
  const alternatives = (rawAlternatives ?? [])
    .map(normalizePlannedExerciseAlternative)
    .filter(item => item.name.length > 0)
  return alternatives.length > 0 ? { ...base, alternatives } : base
}

export function normalizeSessionAlternative(
  alternative: SessionAlternative,
  index: number,
  generateId: () => string,
): SessionAlternative {
  return {
    id: alternative.id?.trim() || generateId(),
    label: trimmedPlanText(alternative.label) || `Alternative ${index + 1}`,
    coach_notes: trimmedPlanText(alternative.coach_notes),
    planned_exercises: (alternative.planned_exercises ?? [])
      .map(normalizePlannedExercise)
      .filter(item => item.name.length > 0),
  }
}

export interface DesignerSessionPlanInput {
  planned_exercises: PlannedExerciseWithPlan[]
  coach_notes: string
  alternatives: SessionAlternative[]
  session_id?: string
}

export function buildDesignerSessionPlanPatch(
  input: DesignerSessionPlanInput,
  generateId: () => string,
): SessionPlanPatch {
  const planned_exercises = (input.planned_exercises ?? [])
    .map(normalizePlannedExercise)
    .filter(item => item.name.length > 0)
    .map(clonePlannedExercise)
  const coach_notes = trimmedPlanText(input.coach_notes)
  const alternatives = (input.alternatives ?? [])
    .map((item, index) => normalizeSessionAlternative(item, index, generateId))
    .map(cloneSessionAlternative)
  const sessionId = input.session_id?.trim()

  return sanitizeSessionPlanPatch({
    planned_exercises,
    coach_notes,
    alternatives,
    ...(sessionId ? { session_id: sessionId } : {}),
  })
}

export interface DesignerCreateSessionInput {
  date: string
  day: string
  week: string
  week_number: number
  phase?: Phase
  block: string
  planned_exercises: PlannedExerciseWithPlan[]
  coach_notes: string
  alternatives: SessionAlternative[]
}

export function buildDesignerCreateSessionPayload(
  input: DesignerCreateSessionInput,
  generateId: () => string,
): Partial<SessionWithPlan> & { date: string } {
  const plan = buildDesignerSessionPlanPatch(
    {
      planned_exercises: input.planned_exercises,
      coach_notes: input.coach_notes,
      alternatives: input.alternatives,
    },
    generateId,
  )
  return {
    date: input.date,
    day: input.day,
    week: input.week,
    week_number: input.week_number,
    phase: input.phase,
    block: input.block,
    status: 'planned',
    completed: false,
    planned_exercises: plan.planned_exercises,
    ...(plan.coach_notes ? { coach_notes: plan.coach_notes } : {}),
    ...((plan.alternatives?.length ?? 0) > 0 ? { alternatives: plan.alternatives } : {}),
    exercises: [],
    session_notes: '',
    session_rpe: null,
    body_weight_kg: null,
  }
}

export function createEmptyDesignerSubstitute(): PlannedExerciseAlternative {
  return {
    name: '',
    sets: 3,
    reps: 5,
    kg: null,
    rpe_target: null,
    notes: '',
    coach_notes: '',
  }
}

export function createEmptyDayAlternative(id: string, label: string): SessionAlternative {
  return {
    id,
    label,
    coach_notes: '',
    planned_exercises: [],
  }
}
