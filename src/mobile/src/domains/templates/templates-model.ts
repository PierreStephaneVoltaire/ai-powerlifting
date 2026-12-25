import type {
  LoadSource,
  LoadType,
  PlannedSet,
  RepUnit,
  Template,
  TemplateExercise,
  TemplateSession,
  WeekStartDay,
} from '@powerlifting/types'

export type TemplateRepModeChoice = 'reps' | 'amrap' | 'minutes' | 'seconds' | 'distance'

export interface TemplateExerciseAlternative {
  name: string
  glossary_id?: string
  sets: number
  reps: number | null
  load_type: LoadType
  load_value: number | null
  rpe_target: number | null
  notes: string
  coach_notes?: string
  rep_mode?: 'amrap'
  rep_unit?: RepUnit
  duration_minutes?: number
  distance_km?: number | null
}

export interface TemplateExerciseWithPlan extends TemplateExerciseAlternative {
  alternatives?: TemplateExerciseAlternative[]
}

export interface TemplateSessionAlternative {
  id: string
  label: string
  coach_notes?: string
  exercises: TemplateExerciseWithPlan[]
}

export interface TemplateSessionWithPlan extends Omit<TemplateSession, 'exercises'> {
  coach_notes?: string
  exercises: TemplateExerciseWithPlan[]
  alternatives?: TemplateSessionAlternative[]
}

export interface TemplateWithPlan extends Omit<Template, 'sessions'> {
  sessions: TemplateSessionWithPlan[]
}

export interface AppliedPlannedExerciseAlternative {
  id?: string
  label?: string
  name: string
  glossary_id?: string
  sets: number
  reps: number | null
  reps_max?: number | null
  kg: number | null
  rpe_target?: number | null
  load_source?: LoadSource
  load_type?: LoadType
  load_value?: number | null
  notes?: string
  coach_notes?: string
  rep_mode?: 'amrap'
  rep_unit?: RepUnit
  duration_minutes?: number
  set_plan?: PlannedSet[]
}

export interface AppliedPlannedExercise extends AppliedPlannedExerciseAlternative {
  alternatives?: AppliedPlannedExerciseAlternative[]
}

export interface AppliedSessionAlternative {
  id: string
  label: string
  coach_notes?: string
  planned_exercises: AppliedPlannedExercise[]
}

export interface AppliedPreviewSession {
  date: string
  day: string
  week?: string
  week_number?: number
  coach_notes?: string
  planned_exercises: AppliedPlannedExercise[]
  alternatives?: AppliedSessionAlternative[]
}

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

export function templateExerciseRepMode(exercise: Pick<TemplateExerciseAlternative, 'rep_mode' | 'rep_unit' | 'duration_minutes' | 'distance_km' | 'load_type'>): TemplateRepModeChoice {
  if (exercise.rep_mode === 'amrap') return 'amrap'
  if (exercise.distance_km != null || exercise.load_type === 'distance') return 'distance'
  if (exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds') return exercise.rep_unit
  if (exercise.duration_minutes != null) return 'minutes'
  return 'reps'
}

export function templatePrescription(exercise: Pick<TemplateExercise, 'sets' | 'reps' | 'rep_mode' | 'rep_unit' | 'duration_minutes' | 'distance_km'> & { load_type?: TemplateExercise['load_type'] }): string {
  if (exercise.distance_km != null || exercise.load_type === 'distance') {
    const distance = exercise.distance_km ?? exercise.reps
    return `${exercise.sets > 1 ? `${exercise.sets} × ` : ''}${distance ?? ''} km`.trim()
  }
  const unit = exercise.rep_unit ?? (exercise.duration_minutes != null ? 'minutes' : 'reps')
  if (unit !== 'reps') {
    const amount = exercise.rep_unit ? exercise.reps : exercise.duration_minutes
    const duration = `${amount ?? ''} ${unit === 'minutes' ? 'min' : 'sec'}`.trim()
    return exercise.sets > 1 ? `${exercise.sets} × ${duration}` : duration
  }
  if (exercise.rep_mode === 'amrap') return `${exercise.sets} × AMRAP`
  return `${exercise.sets} × ${exercise.reps ?? ''}`
}

export function templateLoadSummary(exercise: Pick<TemplateExercise, 'load_type' | 'load_value' | 'rpe_target'>): string {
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

export function appliedExerciseSummary(exercise: AppliedPlannedExerciseAlternative, unresolvedLabel = 'Unresolved load'): string {
  const prescription = templatePrescription(exercise)
  const parts = [prescription]
  if (exercise.kg != null && Number.isFinite(exercise.kg)) {
    parts.push(`${exercise.kg}kg`)
  } else if (exercise.load_type === 'percentage' && exercise.load_value != null) {
    parts.push(`${Math.round(exercise.load_value * 100)}%`)
  } else if (exercise.load_type === 'absolute' && exercise.load_value != null) {
    parts.push(`${exercise.load_value}kg`)
  } else if (exercise.load_source === 'unresolvable') {
    parts.push(unresolvedLabel)
  }
  if (exercise.rpe_target != null) {
    parts.push(`RPE ${exercise.rpe_target}`)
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

export function coachNoteText(value: string | undefined | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function normalizeTemplateExerciseAlternative(exercise: TemplateExerciseAlternative): TemplateExerciseAlternative {
  const repMode = exercise.rep_mode === 'amrap' ? 'amrap' : undefined
  const repUnit: RepUnit | undefined =
    exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds' || exercise.rep_unit === 'reps'
      ? exercise.rep_unit
      : exercise.duration_minutes != null
        ? 'minutes'
        : undefined
  const rawReps = repMode === 'amrap' ? null : exercise.reps ?? exercise.duration_minutes ?? null
  const normalized: TemplateExerciseAlternative = {
    name: exercise.name.trim(),
    ...(exercise.glossary_id?.trim() ? { glossary_id: exercise.glossary_id.trim() } : {}),
    sets: Number.isFinite(exercise.sets) && exercise.sets > 0 ? Math.round(exercise.sets) : 1,
    reps: rawReps != null && Number.isFinite(rawReps) ? rawReps : null,
    load_type: exercise.load_type ?? 'unresolvable',
    load_value: exercise.load_value != null && Number.isFinite(exercise.load_value) ? exercise.load_value : null,
    rpe_target: exercise.rpe_target != null && Number.isFinite(exercise.rpe_target) ? clampRpe(exercise.rpe_target) : null,
    notes: (exercise.notes ?? '').trim(),
    ...(exercise.distance_km != null && Number.isFinite(exercise.distance_km) ? { distance_km: exercise.distance_km } : {}),
    coach_notes: coachNoteText(exercise.coach_notes),
    ...(repMode ? { rep_mode: repMode } : {}),
    ...(repUnit ? { rep_unit: repUnit } : {}),
  }
  return normalized
}

export function normalizeTemplateExercise(exercise: TemplateExerciseWithPlan): TemplateExerciseWithPlan {
  const base = normalizeTemplateExerciseAlternative(exercise)
  const alternatives = (exercise.alternatives ?? [])
    .map(normalizeTemplateExerciseAlternative)
    .filter(item => item.name.length > 0)
  return alternatives.length > 0 ? { ...base, alternatives } : base
}

export function normalizeTemplateSessionAlternative(
  alternative: TemplateSessionAlternative,
  index: number,
  generateId: () => string,
): TemplateSessionAlternative {
  const id = alternative.id?.trim() || generateId()
  const label = alternative.label?.trim() || `Alternative ${index + 1}`
  return {
    id,
    label,
    coach_notes: coachNoteText(alternative.coach_notes),
    exercises: (alternative.exercises ?? []).map(normalizeTemplateExercise).filter(item => item.name.length > 0),
  }
}

export function normalizeTemplateSession(
  session: TemplateSessionWithPlan,
  generateId: () => string,
): TemplateSessionWithPlan {
  const alternatives = (session.alternatives ?? []).map((item, index) =>
    normalizeTemplateSessionAlternative(item, index, generateId),
  )
  return {
    id: session.id?.trim() || generateId(),
    week_number: Number.isFinite(session.week_number) && session.week_number > 0 ? Math.round(session.week_number) : 1,
    day_of_week: session.day_of_week,
    day_index: templateDayIndex(session.day_of_week),
    label: (session.label ?? '').trim(),
    coach_notes: coachNoteText(session.coach_notes),
    exercises: (session.exercises ?? []).map(normalizeTemplateExercise).filter(item => item.name.length > 0),
    ...(alternatives.length > 0 ? { alternatives } : {}),
  }
}

export function normalizeTemplateForSave(
  template: TemplateWithPlan,
  generateId: () => string,
): TemplateWithPlan {
  return {
    ...template,
    sessions: template.sessions
      .map(session => normalizeTemplateSession(session, generateId))
      .sort(
        (a, b) => a.week_number - b.week_number || templateDayIndex(a.day_of_week) - templateDayIndex(b.day_of_week),
      ),
  }
}

export function countTemplateSubstitutions(session: Pick<TemplateSessionWithPlan, 'exercises' | 'alternatives'>): number {
  const primaryCount = (session.exercises ?? []).reduce((sum, exercise) => sum + (exercise.alternatives?.length ?? 0), 0)
  const altCount = (session.alternatives ?? []).reduce(
    (sum, alt) => sum + (alt.exercises ?? []).reduce((inner, exercise) => inner + (exercise.alternatives?.length ?? 0), 0),
    0,
  )
  return primaryCount + altCount
}

export function countTemplateDayAlternatives(session: Pick<TemplateSessionWithPlan, 'alternatives'>): number {
  return session.alternatives?.length ?? 0
}

export function summarizeAppliedPreviewSessions(sessions: AppliedPreviewSession[] | undefined): {
  cues: number
  substitutions: number
  dayAlternatives: number
} {
  let cues = 0
  let substitutions = 0
  let dayAlternatives = 0
  for (const session of sessions ?? []) {
    if (coachNoteText(session.coach_notes)) cues += 1
    for (const exercise of session.planned_exercises ?? []) {
      if (coachNoteText(exercise.coach_notes)) cues += 1
      substitutions += exercise.alternatives?.length ?? 0
      for (const substitute of exercise.alternatives ?? []) {
        if (coachNoteText(substitute.coach_notes)) cues += 1
      }
    }
    for (const alternative of session.alternatives ?? []) {
      dayAlternatives += 1
      if (coachNoteText(alternative.coach_notes)) cues += 1
      for (const exercise of alternative.planned_exercises ?? []) {
        if (coachNoteText(exercise.coach_notes)) cues += 1
        substitutions += exercise.alternatives?.length ?? 0
        for (const substitute of exercise.alternatives ?? []) {
          if (coachNoteText(substitute.coach_notes)) cues += 1
        }
      }
    }
  }
  return { cues, substitutions, dayAlternatives }
}
