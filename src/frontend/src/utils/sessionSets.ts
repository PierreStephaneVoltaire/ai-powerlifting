import type {
  Exercise,
  ExerciseSetData,
  FailedSetReason,
  Session,
  SessionVideo,
  SetStatus,
} from '@powerlifting/types'

export const SET_STATUS_META: Record<SetStatus, { label: string; color: string }> = {
  pending: { label: 'Pending', color: 'gray' },
  completed: { label: 'Completed', color: 'green' },
  failed: { label: 'Failed', color: 'red' },
  skipped: { label: 'Skipped', color: 'yellow' },
}

export const FAILED_SET_REASON_OPTIONS: Array<{ value: FailedSetReason; label: string }> = [
  { value: 'strength_failure', label: 'Strength failure' },
  { value: 'technical_failure', label: 'Technical failure' },
  { value: 'command_failure', label: 'Command failure' },
  { value: 'grip', label: 'Grip' },
  { value: 'depth', label: 'Depth' },
  { value: 'pause', label: 'Pause' },
  { value: 'lockout', label: 'Lockout' },
  { value: 'balance', label: 'Balance' },
  { value: 'pain', label: 'Pain' },
  { value: 'fatigue', label: 'Fatigue' },
  { value: 'misload_bad_attempt_selection', label: 'Misload / bad attempt selection' },
]

export const FAILED_SET_REASON_VALUES = new Set(FAILED_SET_REASON_OPTIONS.map((option) => option.value))
export const FAILED_SET_REASON_LABELS = new Map(FAILED_SET_REASON_OPTIONS.map((option) => [option.value, option.label]))

export function isValidRpe(value: number): boolean {
  return value >= 1 && value <= 10 && (value * 2) % 1 === 0
}

export function isNonNegative(value: number): boolean {
  return value >= 0
}

export function isNonNegativeInteger(value: number): boolean {
  return value >= 0 && Number.isInteger(value)
}

export function isPositiveInteger(value: number): boolean {
  return value > 0 && Number.isInteger(value)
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
      : fallbackStatus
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

export function withSetStatusFields(exercise: Exercise, sessionCompleted = false): Exercise {
  const set_statuses = normalizeSetStatuses(exercise, sessionCompleted)
  const failed_set_reasons = normalizeFailedSetReasons(exercise, set_statuses)
  return { ...exercise, set_statuses, failed_set_reasons }
}

export function normalizeSetData(exercise: Exercise): ExerciseSetData[] {
  const count = Math.max(0, Math.round(Number(exercise.sets) || 0))
  const source = Array.isArray(exercise.sets_data) ? exercise.sets_data : []
  return Array.from({ length: count }, (_, index) => {
    const stored = source[index]
    if (stored) return { reps: stored.reps ?? null, kg: stored.kg ?? null, rpe: stored.rpe ?? null, distance_km: stored.distance_km ?? null }
    return { reps: exercise.reps ?? null, kg: exercise.kg ?? null, rpe: exercise.rpe ?? null, distance_km: exercise.distance_km ?? null }
  })
}

export function hasStraightSets(sets: ExerciseSetData[]): boolean {
  const [first, ...rest] = sets
  return !first || rest.every((set) => set.reps === first.reps && set.kg === first.kg && set.rpe === first.rpe && set.distance_km === first.distance_km)
}

export function cumulativeSetNumber(exercises: Exercise[], exerciseIndex: number, setIndex: number): number {
  const name = exercises[exerciseIndex].name
  const offset = exercises
    .slice(0, exerciseIndex)
    .filter((candidate) => candidate.name === name)
    .reduce((total, candidate) => total + Math.max(0, Math.round(Number(candidate.sets) || 0)), 0)
  return offset + setIndex + 1
}

export function videosBySet(
  exercises: Exercise[],
  exerciseIndex: number,
  videos: SessionVideo[] = [],
): SessionVideo[][] {
  const exercise = exercises[exerciseIndex]
  const count = Math.max(0, Math.round(Number(exercise.sets) || 0))
  return Array.from({ length: count }, (_, setIndex) => {
    const setNumber = cumulativeSetNumber(exercises, exerciseIndex, setIndex)
    return videos.filter((video) => video.exercise_name === exercise.name && video.set_number === setNumber)
  })
}

export function finalizeSessionForSave(session: Session): Session {
  return {
    ...session,
    status: session.completed ? 'completed' : (session.status || 'planned'),
    exercises: session.exercises.map((exercise) => {
      const set_statuses = normalizeSetStatuses(exercise, session.completed).map((status) =>
        session.completed && status === 'pending' ? 'completed' : status
      )
      return withSetStatusFields({ ...exercise, set_statuses }, session.completed)
    }),
  }
}

export function failedReasonLabels(reasons: FailedSetReason[]): string {
  return reasons.map((reason) => FAILED_SET_REASON_LABELS.get(reason) || reason).join(', ')
}

export function exerciseDragId(exercise: Exercise, index: number): string {
  return exercise.id || `ex-${index}`
}
