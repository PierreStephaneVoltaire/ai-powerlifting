import type { PlannedExerciseAlternative, PlannedExerciseWithPlan, SessionAlternative } from './session-plan'

export function trimmedCoachCue(value: string | undefined | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function visibleSubstitutes<T extends Pick<PlannedExerciseAlternative, 'name'>>(
  alternatives: T[] | undefined,
): T[] {
  return (alternatives ?? []).filter(item => typeof item?.name === 'string' && item.name.trim().length > 0)
}

export function shouldShowSessionHeaderCard(
  coachNotes: string | undefined | null,
  alternatives: SessionAlternative[] | undefined,
): boolean {
  return Boolean(trimmedCoachCue(coachNotes)) || (alternatives?.length ?? 0) > 0
}

export function shouldShowActivePlanSection(
  plannedExercises: PlannedExerciseWithPlan[] | undefined,
  unmatchedIndices: number[],
  dayAlternatives: SessionAlternative[] | undefined,
): boolean {
  if (unmatchedIndices.length === 0) return false
  if ((dayAlternatives?.length ?? 0) > 0) return true
  const planned = plannedExercises ?? []
  return unmatchedIndices.some(index => {
    const item = planned[index]
    if (!item) return false
    return Boolean(trimmedCoachCue(item.coach_notes)) || visibleSubstitutes(item.alternatives).length > 0
  })
}

export function shouldShowActivePlanSwapHint(
  plannedExercises: PlannedExerciseWithPlan[] | undefined,
  unmatchedIndices: number[],
  dayAlternatives: SessionAlternative[] | undefined,
): boolean {
  if ((dayAlternatives?.length ?? 0) > 0) return true
  const planned = plannedExercises ?? []
  return unmatchedIndices.some(index => visibleSubstitutes(planned[index]?.alternatives).length > 0)
}
