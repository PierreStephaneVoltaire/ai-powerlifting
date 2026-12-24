import type { Exercise, ExerciseSetData } from '@powerlifting/types'

export function normalizeSetData(exercise: Exercise): ExerciseSetData[] {
  const count = Math.max(0, Math.round(Number(exercise.sets) || 0))
  const source = Array.isArray(exercise.sets_data) ? exercise.sets_data : []
  return Array.from({ length: count }, (_, index) => {
    const set = source[index]
    return set
      ? { reps: set.reps ?? null, kg: set.kg ?? null, rpe: set.rpe ?? null, distance_km: set.distance_km ?? null }
      : { reps: exercise.reps ?? null, kg: exercise.kg ?? null, rpe: exercise.rpe_target ?? null, distance_km: exercise.distance_km ?? null }
  })
}

export function hasStraightSets(sets: ExerciseSetData[]): boolean {
  return sets.every(set => set.reps === sets[0]?.reps && set.kg === sets[0]?.kg && set.rpe === sets[0]?.rpe && set.distance_km === sets[0]?.distance_km)
}

export function draftSetIndexes(count: number, index: number, straight: boolean): number[] {
  return straight ? Array.from({ length: count }, (_, i) => i) : [index]
}
