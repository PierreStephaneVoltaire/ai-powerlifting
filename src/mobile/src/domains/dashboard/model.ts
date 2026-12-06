import type { Exercise, Phase, Session } from '@powerlifting/types'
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

export function findNextWorkout(sessions: Session[], today: string): { session: Session; index: number } | null {
  let best: { session: Session; index: number } | null = null
  sessions.forEach((session, index) => {
    if (sessionBlock(session) !== 'current') return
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

export function computeBlockMaxes(sessions: Session[]): BlockMaxes {
  const maxes: BlockMaxes = { squat: 0, bench: 0, deadlift: 0 }
  for (const session of sessions) {
    if (!session.completed) continue
    if (session.status === 'skipped') continue
    if (sessionBlock(session) !== 'current') continue
    for (const exercise of session.exercises) {
      if (exercise.kg == null) continue
      if (!hasCompletedSet(exercise)) continue
      const name = exercise.name.toLowerCase()
      if (name.includes('squat') && exercise.kg > maxes.squat) maxes.squat = exercise.kg
      if (name.includes('bench') && exercise.kg > maxes.bench) maxes.bench = exercise.kg
      if (name.includes('deadlift') && exercise.kg > maxes.deadlift) maxes.deadlift = exercise.kg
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
  return phases.filter((phase) => (phase.block ?? 'current') === block)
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
    .filter((session) => sessionBlock(session) === blockId)
    .map((session) => session.week_number)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  const inRange = dueWeeks.filter((value) => value <= week)
  return inRange.length ? Math.max(...inRange) : week
}

export function currentPhaseName(sessions: Session[], blockId: string, today: string): string | null {
  const candidates = sessions
    .filter((session) => sessionBlock(session) === blockId)
    .filter((session) => session.status !== 'skipped')
    .filter((session) => session.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date))
  for (const session of candidates) {
    if (session.phase?.name) return session.phase.name
  }
  const upcoming = sessions
    .filter((session) => sessionBlock(session) === blockId)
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
