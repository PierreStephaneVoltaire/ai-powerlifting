import type { Exercise, Session, SetStatus } from '@powerlifting/types'
import { lookupRpePercentage, type RpeTable } from './rpe-tables'
import { normalizeSetData } from './set-data'

export const E1RM_OUTLIER_THRESHOLD = 0.15
export const E1RM_LOOKBACK_DAYS = 42
export const E1RM_MIN_PRIOR_SESSIONS = 3

const DAY_MS = 24 * 60 * 60 * 1000
const THRESHOLD_EPSILON = 1e-9

export type SbdLift = 'squat' | 'bench' | 'deadlift'

const SBD_LIFTS: readonly SbdLift[] = ['squat', 'bench', 'deadlift']

export interface E1rmOutlier {
  exerciseIndex: number
  setIndex: number
  exerciseName: string
  lift: SbdLift
  weightKg: number
  reps: number
  rpe: number | null
  rpeAssumed: boolean
  impliedE1rmKg: number
  referenceMaxKg: number
  jumpPct: number
}

export interface ReferenceMaxOptions {
  currentMaxes?: Partial<Record<SbdLift, number | null>> | null
  rpeTable?: RpeTable
  excludeSessionId?: string
  lookbackDays?: number
}

interface CompletedCandidate {
  exerciseIndex: number
  setIndex: number
  exerciseName: string
  lift: SbdLift
  weightKg: number
  reps: number
  explicitRpe: number | null
}

function singularize(word: string): string {
  if (word.endsWith('sses') || word.endsWith('ches') || word.endsWith('shes') || word.endsWith('xes')) {
    return word.slice(0, -2)
  }
  if (word.endsWith('s') && !word.endsWith('ss')) {
    return word.slice(0, -1)
  }
  return word
}

export function normalizeExerciseName(name: string): string {
  const stripped = name.replace(/\s*\(.*?\)\s*/g, ' ').trim().toLowerCase()
  return stripped.split(/\s+/).map(singularize).join(' ')
}

export function liftFromExerciseName(name: string): SbdLift | null {
  const key = normalizeExerciseName(name)
  if (key === 'squat') return 'squat'
  if (key === 'bench' || key === 'bench press') return 'bench'
  if (key === 'deadlift') return 'deadlift'
  return null
}

function isTimedExercise(exercise: Exercise): boolean {
  return (
    exercise.duration_minutes != null ||
    exercise.rep_unit === 'minutes' ||
    exercise.rep_unit === 'seconds'
  )
}

function parseIsoDayMs(dateStr: string | undefined): number | null {
  if (!dateStr) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr)
  if (!match) return null
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isFinite(ms) ? ms : null
}

function validPositiveRpe(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function setStatusesFor(exercise: Exercise, sessionCompleted: boolean): SetStatus[] {
  const count = Math.max(0, Math.round(Number(exercise.sets) || 0))
  const fallback: SetStatus = sessionCompleted ? 'completed' : 'pending'
  const source = Array.isArray(exercise.set_statuses)
    ? exercise.set_statuses
    : Array.from({ length: count }, () => fallback)
  const normalized = source.slice(0, count).map((status) =>
    status === 'completed' || status === 'failed' || status === 'skipped' || status === 'pending'
      ? status
      : fallback,
  )
  while (normalized.length < count) normalized.push(fallback)
  return normalized
}

function estimateE1rmValue(weightKg: number, reps: number, rpe: number | null, table: RpeTable): number | null {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return null
  if (!Number.isInteger(reps) || reps < 1 || reps > 10) return null
  const resolved = rpe != null ? rpe : 10
  if (!(resolved >= 6 && resolved <= 10 && Number.isInteger(resolved * 2))) return null
  const pct = lookupRpePercentage(table, reps, resolved)
  return pct ? weightKg / pct : null
}

function completedCandidates(session: Session): {
  candidates: CompletedCandidate[]
  heaviestByLift: Partial<Record<SbdLift, { exerciseIndex: number; setIndex: number; kg: number }>>
} {
  const candidates: CompletedCandidate[] = []
  const heaviestByLift: Partial<Record<SbdLift, { exerciseIndex: number; setIndex: number; kg: number }>> = {}

  for (let exerciseIndex = 0; exerciseIndex < session.exercises.length; exerciseIndex += 1) {
    const exercise = session.exercises[exerciseIndex]
    if (isTimedExercise(exercise)) continue
    const lift = liftFromExerciseName(exercise.name)
    if (!lift) continue

    const setData = normalizeSetData(exercise)
    const statuses = setStatusesFor(exercise, session.completed)
    const exerciseRpe = validPositiveRpe(exercise.rpe)

    for (let setIndex = 0; setIndex < setData.length; setIndex += 1) {
      if (statuses[setIndex] !== 'completed') continue
      const set = setData[setIndex]
      const kg = set.kg
      const reps = set.reps
      if (kg == null || !Number.isFinite(kg) || kg <= 0) continue
      if (reps == null || !Number.isInteger(reps) || reps < 1 || reps > 10) continue

      const currentHeaviest = heaviestByLift[lift]
      if (!currentHeaviest || currentHeaviest.kg < kg) {
        heaviestByLift[lift] = { exerciseIndex, setIndex, kg }
      }

      candidates.push({
        exerciseIndex,
        setIndex,
        exerciseName: exercise.name,
        lift,
        weightKg: kg,
        reps,
        explicitRpe: validPositiveRpe(set.rpe) ?? exerciseRpe,
      })
    }
  }

  return { candidates, heaviestByLift }
}

function resolveRpe(
  candidate: CompletedCandidate,
  heaviestByLift: Partial<Record<SbdLift, { exerciseIndex: number; setIndex: number; kg: number }>>,
  sessionRpe: number | null,
): number | null {
  if (candidate.explicitRpe != null) return candidate.explicitRpe
  const heaviest = heaviestByLift[candidate.lift]
  if (
    sessionRpe != null &&
    heaviest &&
    heaviest.exerciseIndex === candidate.exerciseIndex &&
    heaviest.setIndex === candidate.setIndex
  ) {
    return sessionRpe
  }
  return null
}

function sessionBests(session: Session, rpeTable: RpeTable): Partial<Record<SbdLift, number>> {
  const best: Partial<Record<SbdLift, number>> = {}
  const sessionRpe = validPositiveRpe(session.session_rpe)
  const { candidates, heaviestByLift } = completedCandidates(session)

  for (const candidate of candidates) {
    const rpe = resolveRpe(candidate, heaviestByLift, sessionRpe)
    const estimate = estimateE1rmValue(candidate.weightKg, candidate.reps, rpe, rpeTable)
    if (estimate == null) continue
    const prev = best[candidate.lift]
    if (prev == null || estimate > prev) {
      best[candidate.lift] = estimate
    }
  }

  return best
}

export function computeSbdReferenceMaxes(
  sessions: readonly Session[],
  referenceDate: string,
  options: ReferenceMaxOptions = {},
): Record<SbdLift, number | null> {
  const rpeTable = options.rpeTable ?? 'rts'
  const lookbackDays = options.lookbackDays ?? E1RM_LOOKBACK_DAYS
  const refMs = parseIsoDayMs(referenceDate)
  const cutoffMs = refMs == null ? null : refMs - lookbackDays * DAY_MS

  const samples: Record<SbdLift, number[]> = { squat: [], bench: [], deadlift: [] }

  if (refMs != null && cutoffMs != null) {
    for (const session of sessions) {
      if (options.excludeSessionId && session.id === options.excludeSessionId) continue
      if (session.status === 'planned' || session.status === 'skipped') continue
      const sessionMs = parseIsoDayMs(session.date)
      if (sessionMs == null || sessionMs < cutoffMs || sessionMs > refMs) continue

      const best = sessionBests(session, rpeTable)
      for (const lift of SBD_LIFTS) {
        const value = best[lift]
        if (value != null && Number.isFinite(value) && value > 0) {
          samples[lift].push(value)
        }
      }
    }
  }

  const maxes: Record<SbdLift, number | null> = { squat: null, bench: null, deadlift: null }
  for (const lift of SBD_LIFTS) {
    const values = samples[lift]
    if (values.length >= E1RM_MIN_PRIOR_SESSIONS) {
      values.sort((a, b) => a - b)
      const index = Math.min(Math.floor(values.length * 0.9), values.length - 1)
      maxes[lift] = values[index]
      continue
    }
    const fallback = options.currentMaxes?.[lift]
    if (typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0) {
      maxes[lift] = fallback
    }
  }

  return maxes
}

export function findE1rmOutliers(
  session: Session,
  referenceMaxes: Partial<Record<SbdLift, number | null>>,
  rpeTable: RpeTable = 'rts',
): E1rmOutlier[] {
  const outliers: E1rmOutlier[] = []
  const sessionRpe = validPositiveRpe(session.session_rpe)
  const { candidates, heaviestByLift } = completedCandidates(session)

  for (const candidate of candidates) {
    const referenceMaxKg = referenceMaxes[candidate.lift]
    if (typeof referenceMaxKg !== 'number' || !Number.isFinite(referenceMaxKg) || referenceMaxKg <= 0) {
      continue
    }

    const rpe = resolveRpe(candidate, heaviestByLift, sessionRpe)
    const impliedE1rm = estimateE1rmValue(candidate.weightKg, candidate.reps, rpe, rpeTable)
    if (impliedE1rm == null) continue

    const jumpRatio = (impliedE1rm - referenceMaxKg) / referenceMaxKg
    if (jumpRatio <= E1RM_OUTLIER_THRESHOLD + THRESHOLD_EPSILON) continue

    outliers.push({
      exerciseIndex: candidate.exerciseIndex,
      setIndex: candidate.setIndex,
      exerciseName: candidate.exerciseName,
      lift: candidate.lift,
      weightKg: candidate.weightKg,
      reps: candidate.reps,
      rpe,
      rpeAssumed: rpe == null,
      impliedE1rmKg: Number(impliedE1rm.toFixed(1)),
      referenceMaxKg: Number(referenceMaxKg.toFixed(1)),
      jumpPct: Number((jumpRatio * 100).toFixed(1)),
    })
  }

  return outliers
}

export function checkSessionE1rmPlausibility(
  session: Session,
  sessions: readonly Session[],
  options: ReferenceMaxOptions = {},
): E1rmOutlier[] {
  const rpeTable = options.rpeTable ?? 'rts'
  const referenceMaxes = computeSbdReferenceMaxes(sessions, session.date, {
    ...options,
    rpeTable,
    excludeSessionId: options.excludeSessionId ?? session.id,
  })
  return findE1rmOutliers(session, referenceMaxes, rpeTable)
}
