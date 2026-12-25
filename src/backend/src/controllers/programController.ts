import { callOperation } from '../utils/operations'
import { randomUUID } from 'crypto'
import type { Program, Phase, Session, PlannedExercise, LiftProfile, Exercise, ExerciseSetData } from '@powerlifting/types'
import type { SessionTarget } from './sessionController'

type ProgramLoadOptions = {
  block?: string
  windowStart?: string
  windowEnd?: string
}

export async function getProgram(pk: string, options: ProgramLoadOptions = {}): Promise<Program> {
  return (await callOperation('program_get', {
    pk,
    block: options.block,
    window_start: options.windowStart,
    window_end: options.windowEnd,
  })) as Program
}

export async function updateMetaField(
  pk: string,
  field: string,
  value: unknown
): Promise<Record<string, unknown>> {
  return await callOperation('program_update_meta_field', { pk, field, value }) as Record<string, unknown>
}

export async function updateMetaFields(pk: string, updates: Record<string, unknown>): Promise<Record<string, unknown>> {
  return await callOperation('program_update_meta_field', { pk, updates }) as Record<string, unknown>
}

export async function updateBodyWeight(
  pk: string,
  weightKg: number
): Promise<Record<string, unknown>> {
  return await callOperation('program_update_meta_field', { pk, updates: { current_body_weight_kg: weightKg, current_body_weight_lb: weightKg * 2.20462 } }) as Record<string, unknown>
}

export async function updatePhases(
  pk: string,
  phases: Phase[],
  block: string | undefined
): Promise<Record<string, unknown>> {
  return await callOperation('program_update_phases', { pk, phases, block }) as Record<string, unknown>
}

export async function updateLiftProfiles(
  pk: string,
  liftProfiles: LiftProfile[]
): Promise<Record<string, unknown>> {
  return await callOperation('program_update_lift_profiles', { pk, lift_profiles: liftProfiles }) as Record<string, unknown>
}

export async function batchCreateWeek(
  pk: string,
  weekNumber: number,
  weekLabel: string,
  days: Array<{ date: string; day: string }>,
  phase: string,
  exercises: PlannedExercise[],
  target: SessionTarget,
): Promise<void> {
  for (const day of days) {
    const session: Session = {
      id: randomUUID(),
      date: day.date,
      day: day.day,
      week: weekLabel,
      week_number: weekNumber,
      phase: { name: phase, intent: '', start_week: weekNumber, end_week: weekNumber, block: 'current' },
      status: 'planned',
      completed: false,
      planned_exercises: exercises,
      exercises: [],
      session_notes: '',
      session_rpe: null,
      body_weight_kg: null,
      block: 'current',
    }
    await callOperation('session_create', { pk, session, ...target })
  }
}

function normalizeDistanceKm(value: unknown): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) && num >= 0 ? num : null
}

function plannedExerciseKey(exercise: { glossary_id?: string | null; exercise_id?: string | null; name?: string | null }): string {
  return String(exercise.glossary_id || exercise.exercise_id || exercise.name || '').trim().toLowerCase()
}

export function syncExercisesFromPlanned(existing: Session, plannedExercises: PlannedExercise[]): Exercise[] {
  if (existing.completed) return existing.exercises
  const priorByKey = new Map<string, Exercise[]>()
  for (const exercise of existing.exercises || []) {
    const key = plannedExerciseKey(exercise as Exercise & { exercise_id?: string | null })
    const queue = priorByKey.get(key)
    if (queue) queue.push(exercise)
    else priorByKey.set(key, [exercise])
  }

  const matched = new Set<Exercise>()
  const updated = plannedExercises.map((pe): Exercise => {
    const queue = priorByKey.get(plannedExerciseKey(pe))
    const prior = queue?.shift()
    if (prior) matched.add(prior)

    const plan = pe.set_plan?.length ? pe.set_plan : null
    const priorSets = Array.isArray(prior?.set_statuses) ? prior.set_statuses : []
    const executed = priorSets.some((status) => status !== 'pending')
    const plannedSetCount = plan ? plan.length : (Number(pe.sets) || 0)
    const setCount = Math.max(plannedSetCount, priorSets.length)
    const fallbackReps = pe.reps ?? pe.duration_minutes ?? null
    const firstPlan = plan?.[0]
    const priorSetData = Array.isArray(prior?.sets_data) ? prior.sets_data : []
    const nextLoadSource = pe.load_source ?? prior?.load_source

    const buildSetData = (): ExerciseSetData[] =>
      Array.from({ length: setCount }, (_, i) => {
        const isExecutedSet = priorSets[i] != null && priorSets[i] !== 'pending'
        if (isExecutedSet) {
          const saved = priorSetData[i]
          if (saved) {
            const savedDistance = normalizeDistanceKm(saved.distance_km)
            const kg = savedDistance != null ? null : (saved.kg ?? null)
            return {
              reps: saved.reps ?? null,
              kg,
              rpe: saved.rpe ?? null,
              ...(savedDistance !== undefined ? { distance_km: savedDistance } : {}),
            }
          }
          const priorDistance = normalizeDistanceKm(prior?.distance_km)
          const kg = priorDistance != null || prior?.load_source === 'distance' ? null : (prior?.kg ?? null)
          return {
            reps: prior?.reps ?? null,
            kg,
            rpe: prior?.rpe ?? null,
            ...(priorDistance !== undefined ? { distance_km: priorDistance } : {}),
          }
        }
        if (plan) {
          const plannedSet = plan[i]
          const setDistance = normalizeDistanceKm(plannedSet?.distance_km ?? pe.distance_km)
          const kg = setDistance != null || nextLoadSource === 'distance' ? null : (plannedSet?.kg ?? null)
          return {
            reps: plannedSet?.reps ?? fallbackReps,
            kg,
            rpe: null,
            ...(setDistance !== undefined ? { distance_km: setDistance } : {}),
          }
        }
        const peDistance = normalizeDistanceKm(pe.distance_km)
        const kg = peDistance != null || nextLoadSource === 'distance' ? null : (pe.kg ?? null)
        return {
          reps: fallbackReps,
          kg,
          rpe: null,
          ...(peDistance !== undefined ? { distance_km: peDistance } : {}),
        }
      })

    const nextSetsData = plan || (executed && priorSetData.length > 0) ? buildSetData() : undefined
    const nextDistance = executed
      ? normalizeDistanceKm(prior?.distance_km)
      : normalizeDistanceKm(firstPlan ? (firstPlan.distance_km ?? pe.distance_km) : pe.distance_km)
    const nextReps = executed
      ? (prior?.reps ?? null)
      : (firstPlan ? (firstPlan.reps ?? fallbackReps) : fallbackReps)
    const nextKg = executed
      ? (nextDistance != null || prior?.load_source === 'distance' ? null : (prior?.kg ?? null))
      : (nextDistance != null || nextLoadSource === 'distance' ? null : (firstPlan ? (firstPlan.kg ?? null) : (pe.kg ?? null)))

    const base: Exercise = {
      ...(prior || {}),
      name: executed ? (prior?.name || pe.name) : pe.name,
      sets: setCount,
      reps: nextReps,
      kg: nextKg,
      load_source: nextLoadSource,
      rep_mode: pe.rep_mode ?? prior?.rep_mode,
      rep_unit: pe.rep_unit ?? (pe.duration_minutes != null ? 'minutes' : prior?.rep_unit),
      glossary_id: pe.glossary_id ?? prior?.glossary_id,
      rpe_target: executed ? (prior?.rpe_target ?? pe.rpe_target) : pe.rpe_target,
      notes: prior?.notes || pe.notes || '',
      set_statuses: Array.from({ length: setCount }, (_, i) => priorSets[i] ?? 'pending'),
      failed_set_reasons: Array.from({ length: setCount }, (_, i) => prior?.failed_set_reasons?.[i] ?? []),
      set_ids: Array.from({ length: setCount }, (_, i) => prior?.set_ids?.[i] || randomUUID()),
    }
    if (nextDistance !== undefined) {
      base.distance_km = nextDistance
    } else if (!executed) {
      delete base.distance_km
    }
    if (nextSetsData) {
      base.sets_data = nextSetsData
    } else {
      delete base.sets_data
    }
    return base
  })

  return updated.concat((existing.exercises || []).filter((exercise) => {
    return !matched.has(exercise) && (exercise.set_statuses || []).some((status) => status !== 'pending')
  }))
}

export async function updatePlannedExercises(
  pk: string,
  date: string,
  index: number,
  plannedExercises: PlannedExercise[],
  target: SessionTarget,
): Promise<void> {
  const existing = (await callOperation('session_get', { pk, date, index, session_id: target.session_id })) as Session
  const syncExercises = syncExercisesFromPlanned(existing, plannedExercises)

  await callOperation('session_patch', { pk, date,
    index,
    patch: {
      planned_exercises: plannedExercises,
      ...(syncExercises !== existing.exercises ? { exercises: syncExercises } : {}),
    },
    ...target,
  })
}
