import type { GlossaryExercise, MuscleGroup } from '@powerlifting/types'

export const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  tibialis_anterior: 'Tibialis anterior',
  hip_flexors: 'Hip flexors',
  adductors: 'Adductors',
  chest: 'Chest',
  triceps: 'Triceps',
  front_delts: 'Front delts',
  side_delts: 'Side delts',
  rear_delts: 'Rear delts',
  lats: 'Lats',
  traps: 'Traps',
  rhomboids: 'Rhomboids',
  teres_major: 'Teres major',
  biceps: 'Biceps',
  forearms: 'Forearms',
  erectors: 'Erectors',
  lower_back: 'Lower back',
  core: 'Core',
  obliques: 'Obliques',
  serratus: 'Serratus',
}

export const MUSCLE_LIST = Object.keys(MUSCLE_LABELS) as MuscleGroup[]

export const CATEGORY_LABELS: Record<string, string> = {
  squat: 'Squat',
  bench: 'Bench',
  deadlift: 'Deadlift',
  back: 'Back',
  chest: 'Chest',
  arm: 'Arm',
  legs: 'Legs',
  core: 'Core',
  lower_back: 'Lower back',
}

export const CATEGORY_LIST = Object.keys(CATEGORY_LABELS)

export const EQUIPMENT_LABELS: Record<string, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  cable: 'Cable',
  machine: 'Machine',
  bodyweight: 'Bodyweight',
  hex_bar: 'Hex bar',
  bands: 'Bands',
  kettlebell: 'Kettlebell',
}

export const EQUIPMENT_LIST = Object.keys(EQUIPMENT_LABELS)

export const FATIGUE_FIELDS = ['axial', 'neural', 'peripheral', 'systemic'] as const

export const LIFT_TRANSFER_FIELDS = ['squat', 'bench', 'deadlift'] as const

export function emptyExerciseForm(): Partial<GlossaryExercise> & { name: string } {
  return { name: '' }
}

export function youtubeVideoId(url: string): string | null {
  if (!url) return null
  const trimmed = url.trim()
  const watchMatch = trimmed.match(/(?:youtube\.be\/|youtube\.com\/watch\?v=|youtube\.com\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})/)
  if (watchMatch) return watchMatch[1]
  const shortMatch = trimmed.match(/youtu\.be\/([A-Za-z0-9_-]{11})/)
  if (shortMatch) return shortMatch[1]
  return null
}

export function validateYoutubeUrl(url: string): boolean {
  if (!url.trim()) return true
  return youtubeVideoId(url) !== null
}

export function needsFatigueEstimate(exercise: GlossaryExercise): boolean {
  return exercise.fatigue_profile_source !== 'manual'
}

export function needsMuscleEstimate(exercise: GlossaryExercise): boolean {
  return exercise.primary_muscles.length === 0
}

export function needsE1rmEstimate(exercise: GlossaryExercise): boolean {
  return !exercise.e1rm_estimate
}

export function sortExercises(rows: GlossaryExercise[]): GlossaryExercise[] {
  return [...rows].sort((a, b) => {
    const ac = CATEGORY_LABELS[a.category ?? ''] ? a.category ?? 'zzz' : 'zzz'
    const bc = CATEGORY_LABELS[b.category ?? ''] ? b.category ?? 'zzz' : 'zzz'
    if (ac !== bc) return ac.localeCompare(bc)
    return a.name.localeCompare(b.name)
  })
}

export function groupByCategory(rows: GlossaryExercise[]): { category: string; items: GlossaryExercise[] }[] {
  const groups = new Map<string, GlossaryExercise[]>()
  for (const row of sortExercises(rows)) {
    const key = row.category && CATEGORY_LABELS[row.category] ? row.category : 'other'
    const list = groups.get(key) ?? []
    list.push(row)
    groups.set(key, list)
  }
  return Array.from(groups.entries()).map(([category, items]) => ({ category, items }))
}
