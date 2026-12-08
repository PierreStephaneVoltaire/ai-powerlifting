import type { Exercise, Phase, Session } from '@powerlifting/types'
import { estimateSetE1rm } from '@/domains/sessions/toolkit-calcs'
import { dayName, isoToday, parseIsoDate, weekStartDayName } from '@/domains/sessions/dates'
import { programWeekStartForAgenda } from '@/domains/sessions/agenda-model'

export type BigThreeLift = 'squat' | 'bench' | 'deadlift'

export const LIFT_ORDER: BigThreeLift[] = ['squat', 'bench', 'deadlift']

export const LIFT_COLORS: Record<BigThreeLift, string> = {
  squat: '#6366f1',
  bench: '#3b82f6',
  deadlift: '#f97316',
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function sessionBlock(session: Session): string {
  return session.block ?? 'current'
}

export function matchesActiveBlock(block: string | null | undefined, activeId: string): boolean {
  const value = block ?? 'current'
  return value === 'current' || value === activeId
}

export function plannedExercises(session: Session): Exercise[] {
  if (session.exercises.length > 0) return session.exercises
  return (session.planned_exercises ?? []).map((planned) => ({
    name: planned.name,
    sets: planned.sets,
    reps: planned.reps,
    kg: planned.kg,
    notes: planned.notes ?? '',
  }))
}

export function findNextWorkout(
  sessions: Session[],
  today: string,
  activeId = 'current',
): { session: Session; index: number } | null {
  let best: { session: Session; index: number } | null = null
  sessions.forEach((session, index) => {
    if (!matchesActiveBlock(session.block, activeId)) return
    if (session.status === 'skipped') return
    if (session.date < today) return
    if (plannedExercises(session).length === 0) return
    if (!best) {
      best = { session, index }
      return
    }
    const dateCompare = session.date.localeCompare(best.session.date)
    if (dateCompare < 0 || (dateCompare === 0 && index < best.index)) {
      best = { session, index }
    }
  })
  return best
}

export function daysUntil(dateStr: string, today: string): number {
  return Math.round((parseIsoDate(dateStr).getTime() - parseIsoDate(today).getTime()) / 86_400_000)
}

export function formatDayMonth(dateStr: string): string {
  const date = parseIsoDate(dateStr)
  return `${DAY_NAMES[date.getDay()].slice(0, 3)} ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

function hasCompletedSet(exercise: Exercise): boolean {
  const setCount = Math.max(0, Math.round(Number(exercise.sets) || 0))
  if (exercise.set_statuses?.length) {
    for (let index = 0; index < setCount; index += 1) {
      const status = exercise.set_statuses[index]
      if (status === 'completed' || status === undefined) return true
    }
    return false
  }
  return setCount > 0
}

export interface BlockMaxes {
  squat: number
  bench: number
  deadlift: number
}

export function computeBlockMaxes(sessions: Session[], activeId = 'current'): BlockMaxes {
  const maxes: BlockMaxes = { squat: 0, bench: 0, deadlift: 0 }
  for (const session of sessions) {
    if (!session.completed) continue
    if (session.status === 'skipped') continue
    if (!matchesActiveBlock(session.block, activeId)) continue
    for (const exercise of session.exercises) {
      if (!hasCompletedSet(exercise)) continue
      const name = exercise.name.toLowerCase()
      const weights: number[] = []
      if (typeof exercise.kg === 'number' && Number.isFinite(exercise.kg) && exercise.kg > 0) {
        weights.push(exercise.kg)
      }
      if (Array.isArray(exercise.sets_data)) {
        exercise.sets_data.forEach((set, index) => {
          const status = exercise.set_statuses?.[index]
          if (status !== undefined && status !== 'completed') return
          if (typeof set?.kg === 'number' && Number.isFinite(set.kg) && set.kg > 0) {
            weights.push(set.kg)
          }
        })
      }
      const best = weights.length > 0 ? Math.max(...weights) : 0
      if (best <= 0) continue
      if (name.includes('squat') && best > maxes.squat) maxes.squat = best
      if (name.includes('bench') && best > maxes.bench) maxes.bench = best
      if (name.includes('deadlift') && best > maxes.deadlift) maxes.deadlift = best
    }
  }
  return maxes
}

export function formatWeight(kg: number | null | undefined): string {
  if (typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0) return '--'
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(1)
}

export function formatSignedRate(rate: number | null | undefined): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '--'
  const sign = rate >= 0 ? '+' : '-'
  return `${sign}${Math.abs(rate).toFixed(1)}/wk`
}

export type PhaseState = 'completed' | 'current' | 'upcoming'

export function phaseState(phase: Phase, currentWeek: number): PhaseState {
  if (phase.end_week < currentWeek) return 'completed'
  if (phase.start_week <= currentWeek && phase.end_week >= currentWeek) return 'current'
  return 'upcoming'
}

export function phasesForBlock(phases: Phase[], block: string): Phase[] {
  return phases.filter((phase) => matchesActiveBlock(phase.block, block))
}

export function blockWeekStartDay(
  blocks: { id?: string; block_id?: string; week_start_day?: string }[] | undefined,
  blockId: string,
): string {
  const record = blocks?.find((candidate) => String(candidate.id ?? candidate.block_id ?? '') === blockId)
  return typeof record?.week_start_day === 'string' ? record.week_start_day : 'Monday'
}

export function activeBlockId(
  blocks: { id?: string; block_id?: string; status?: string }[] | undefined,
  currentBlockId: string | null | undefined,
): string {
  if (currentBlockId && currentBlockId !== 'current') return currentBlockId
  const active = blocks?.find((candidate) => candidate.status === 'active')
  const id = String(active?.id ?? active?.block_id ?? '')
  return id && id !== 'current' ? id : 'current'
}

export function blockLabel(blocks: { id?: string; block_id?: string; name?: string; label?: string }[] | undefined, blockId: string): string | null {
  const record = blocks?.find((candidate) => String(candidate.id ?? candidate.block_id ?? '') === blockId)
  const name = record?.name ?? record?.label
  return typeof name === 'string' && name.trim() ? name : null
}

export function resolveTrainingWeek(
  sessions: Session[],
  programStart: string | undefined,
  weekStartDay: string,
  today: string,
  blockId: string,
): number {
  const weekStart = programWeekStartForAgenda(today, programStart, weekStartDayName(weekStartDay))
  const week = Math.max(1, Math.round((parseIsoDate(today).getTime() - parseIsoDate(weekStart).getTime()) / (86_400_000 * 7)) + 1)
  const dueWeeks = sessions
    .filter((session) => matchesActiveBlock(session.block, blockId))
    .map((session) => session.week_number)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  const inRange = dueWeeks.filter((value) => value <= week)
  return inRange.length ? Math.max(...inRange) : week
}

export function currentPhaseName(sessions: Session[], blockId: string, today: string): string | null {
  const candidates = sessions
    .filter((session) => matchesActiveBlock(session.block, blockId))
    .filter((session) => session.status !== 'skipped')
    .filter((session) => session.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))
  for (const session of candidates) {
    if (session.phase?.name) return session.phase.name
  }
  const upcoming = sessions
    .filter((session) => matchesActiveBlock(session.block, blockId))
    .filter((session) => session.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
  for (const session of upcoming) {
    if (session.phase?.name) return session.phase.name
  }
  return null
}

export function latestWeightKg(entries: { date: string; kg: number }[], fallbackKg: number): number {
  if (entries.length === 0) return fallbackKg
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date))
  return sorted[sorted.length - 1].kg
}

export function parseWeightDraft(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

export function parseOptionalWeight(value: string): number | null | undefined {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

export function sessionTitle(session: Session): string {
  return session.day || dayName(session.date)
}

export function today(): string {
  return isoToday()
}

export interface LiftE1rm {
  lift: BigThreeLift
  e1rmKg: number | null
}

function liftKeyFor(name: string): BigThreeLift | null {
  const lower = name.toLowerCase()
  if (lower.includes('squat')) return 'squat'
  if (lower.includes('bench')) return 'bench'
  if (lower.includes('deadlift')) return 'deadlift'
  return null
}

export function computeLiftE1rms(
  sessions: Session[],
  blockId: string,
  rpeTable: 'rts' | 'helms' = 'rts',
): Record<BigThreeLift, number | null> {
  const best: Record<BigThreeLift, number | null> = { squat: null, bench: null, deadlift: null }
  for (const session of sessions) {
    if (!session.completed) continue
    if (session.status === 'skipped') continue
    if (!matchesActiveBlock(session.block, blockId)) continue
    for (const exercise of session.exercises) {
      const lift = liftKeyFor(exercise.name)
      if (lift === null) continue
      const setCount = Math.max(0, Math.round(Number(exercise.sets) || 0))
      for (let index = 0; index < setCount; index += 1) {
        const status = exercise.set_statuses?.[index]
        if (status !== undefined && status !== 'completed') continue
        const setData = exercise.sets_data?.[index]
        const kg = setData?.kg ?? (exercise.sets_data?.length ? null : exercise.kg)
        const reps = setData?.reps ?? (exercise.sets_data?.length ? null : exercise.reps)
        const rpe = setData?.rpe ?? exercise.rpe ?? null
        if (kg == null || reps == null || !Number.isFinite(kg) || kg <= 0 || !Number.isFinite(reps) || reps <= 0) continue
        const estimate = estimateSetE1rm(kg, reps, rpe, rpeTable)
        if (estimate === null) continue
        if (best[lift] === null || estimate.e1rmKg > (best[lift] as number)) best[lift] = estimate.e1rmKg
      }
    }
  }
  return best
}

export interface BlockProgress {
  totalWeeks: number
  currentWeek: number
  completedSessions: number
  totalSessions: number
}

export function blockProgressForWeek(
  sessions: Session[],
  blockId: string,
  currentWeek: number,
): BlockProgress | null {
  const blockSessions = sessions.filter((session) => matchesActiveBlock(session.block, blockId))
  if (blockSessions.length === 0) return null
  const weekNumbers = blockSessions
    .map((session) => session.week_number)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0)
  const totalWeeks = weekNumbers.length ? Math.max(...weekNumbers) : 0
  const completedSessions = blockSessions.filter((session) => session.completed && session.status !== 'skipped').length
  return {
    totalWeeks,
    currentWeek: Math.min(currentWeek, totalWeeks > 0 ? totalWeeks : currentWeek),
    completedSessions,
    totalSessions: blockSessions.length,
  }
}

export interface BodyweightTrend {
  deltaKg: number | null
  direction: 'up' | 'down' | 'flat'
  sampleCount: number
}

export function bodyweightTrend(entries: { date: string; kg: number }[]): BodyweightTrend {
  if (entries.length < 2) return { deltaKg: null, direction: 'flat', sampleCount: entries.length }
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date))
  const latest = sorted[sorted.length - 1].kg
  const previous = sorted[sorted.length - 2].kg
  const delta = Number((latest - previous).toFixed(1))
  if (Math.abs(delta) < 0.05) return { deltaKg: 0, direction: 'flat', sampleCount: entries.length }
  return { deltaKg: Math.abs(delta), direction: delta > 0 ? 'up' : 'down', sampleCount: entries.length }
}

export function formatSignedKg(kg: number): string {
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(1)
}
