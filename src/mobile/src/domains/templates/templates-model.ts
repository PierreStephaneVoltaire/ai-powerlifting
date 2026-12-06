import type { TemplateExercise, WeekStartDay } from '@powerlifting/types'

export const WEEK_START_DAYS: readonly WeekStartDay[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]

const DAY_ORDER: Record<string, number> = {
  Monday: 0,
  Tuesday: 1,
  Wednesday: 2,
  Thursday: 3,
  Friday: 4,
  Saturday: 5,
  Sunday: 6,
}

export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1)
  return date.getFullYear() === year && date.getMonth() === (month ?? 1) - 1 && date.getDate() === day
}

export function isoToday(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function templateDayIndex(dayOfWeek: string | undefined): number {
  return DAY_ORDER[String(dayOfWeek ?? '')] ?? 99
}

export function templatePrescription(exercise: TemplateExercise): string {
  const unit = exercise.rep_unit ?? (exercise.duration_minutes != null ? 'minutes' : 'reps')
  if (unit !== 'reps') {
    const amount = exercise.rep_unit ? exercise.reps : exercise.duration_minutes
    const duration = `${amount ?? ''} ${unit === 'minutes' ? 'min' : 'sec'}`
    return exercise.sets > 1 ? `${exercise.sets} × ${duration}` : duration
  }
  if (exercise.rep_mode === 'amrap') return `${exercise.sets} × AMRAP`
  return `${exercise.sets} × ${exercise.reps ?? ''}`
}

export function templateLoadSummary(exercise: TemplateExercise): string {
  const parts: string[] = []
  if (exercise.load_type === 'rpe' && (exercise.load_value ?? exercise.rpe_target) != null) {
    parts.push(`RPE ${exercise.load_value ?? exercise.rpe_target}`)
  }
  if (exercise.load_type === 'percentage' && exercise.load_value != null) {
    parts.push(`${Math.round(exercise.load_value * 100)}%`)
  }
  if (exercise.load_type === 'absolute' && exercise.load_value != null) {
    parts.push(`${exercise.load_value}kg`)
  }
  if (exercise.load_type !== 'rpe' && exercise.rpe_target != null) {
    parts.push(`RPE ≤ ${exercise.rpe_target}`)
  }
  return parts.join(' · ')
}

export function parseNumberInput(value: string, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function clampRpe(value: number): number {
  return Math.max(1, Math.min(10, Math.round(value * 2) / 2))
}
