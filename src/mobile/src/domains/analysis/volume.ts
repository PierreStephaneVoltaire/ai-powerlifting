import type { Exercise } from '@powerlifting/types'

export type LiftCategory = 'squat' | 'bench' | 'deadlift' | 'other'

export function executedSets(exercise: Pick<Exercise, 'sets' | 'set_statuses'>): number {
  if (exercise.set_statuses?.length) {
    return exercise.set_statuses.filter((status) => status === 'completed' || status === 'failed').length
  }
  return Number(exercise.sets) || 0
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

export function categorizeExercise(
  name: string,
  glossaryLookup: Map<string, string> | null,
): LiftCategory {
  const category = glossaryLookup?.get(normalizeExerciseName(name))
  if (category === 'squat' || category === 'bench' || category === 'deadlift') return category
  const normalized = normalizeExerciseName(name)
  if (normalized.includes('squat')) return 'squat'
  if (normalized.includes('bench')) return 'bench'
  if (normalized.includes('deadlift')) return 'deadlift'
  return 'other'
}
