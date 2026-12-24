import type { Exercise, FailedSetReason, PlannedExercise, Session } from '@powerlifting/types'

function exerciseMatchKey(exercise: { glossary_id?: string | null; name?: string | null }): string {
  return String(exercise.glossary_id || exercise.name || '').trim().toLowerCase()
}

function buildExerciseFromPlanned(pe: PlannedExercise): Exercise {
  const plan = pe.set_plan?.length ? pe.set_plan : null
  const setCount = plan ? plan.length : pe.sets
  const first = plan?.[0]
  const fallbackReps = pe.reps ?? pe.duration_minutes ?? null
  return {
    name: pe.name,
    sets: setCount,
    kg: first ? (first.kg ?? null) : pe.kg,
    load_source: pe.load_source,
    rep_mode: pe.rep_mode,
    rep_unit: pe.rep_unit ?? (pe.duration_minutes != null ? 'minutes' : undefined),
    distance_km: pe.distance_km,
    reps: first ? (first.reps ?? fallbackReps) : fallbackReps,
    ...(plan
      ? {
          sets_data: plan.map((set) => ({
            reps: set.reps ?? fallbackReps,
            kg: set.kg ?? null,
            rpe: null,
            distance_km: set.distance_km ?? null,
          })),
        }
      : {}),
    glossary_id: pe.glossary_id,
    rpe_target: pe.rpe_target,
    notes: pe.notes ?? '',
    set_statuses: Array(setCount).fill('pending'),
    failed_set_reasons: Array.from({ length: setCount }, () => [] as FailedSetReason[]),
  }
}

function hydratePendingExerciseFromPlanned(exercise: Exercise, planned: PlannedExercise): Exercise {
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
    distance_km: exercise.distance_km ?? planned.distance_km,
    sets_data: plan.map((set) => ({
      reps: set.reps ?? fallbackReps,
      kg: set.kg ?? null,
      rpe: null,
      distance_km: set.distance_km ?? null,
    })),
    set_statuses: Array.from({ length: setCount }, (_, i) => statuses[i] ?? 'pending'),
    failed_set_reasons: Array.from({ length: setCount }, (_, i) => exercise.failed_set_reasons?.[i] ?? []),
  }
}

export function hydrateSessionExercisesFromPlanned(session: Session): Session {
  const clone = JSON.parse(JSON.stringify(session)) as Session
  if (clone.completed || !(clone.planned_exercises?.length)) return clone

  if (clone.exercises.length === 0) {
    clone.exercises = clone.planned_exercises.map(buildExerciseFromPlanned)
    return clone
  }

  const plannedByKey = new Map<string, PlannedExercise[]>()
  for (const pe of clone.planned_exercises) {
    const key = exerciseMatchKey(pe)
    const queue = plannedByKey.get(key)
    if (queue) queue.push(pe)
    else plannedByKey.set(key, [pe])
  }

  clone.exercises = clone.exercises.map((exercise) => {
    const matched = plannedByKey.get(exerciseMatchKey(exercise))?.shift()
    return matched ? hydratePendingExerciseFromPlanned(exercise, matched) : exercise
  })
  return clone
}
