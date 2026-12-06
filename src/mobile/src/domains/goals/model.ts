import type { AthleteGoal, GoalType } from '@powerlifting/types'

export const GOAL_TYPES: GoalType[] = [
  'hit_total',
  'qualify_for_federation',
  'peak_for_meet',
  'conservative_pr',
  'competition_exposure',
  'improve_dots',
  'improve_ipf_gl',
  'custom',
]

export const GOAL_PRIORITIES = ['primary', 'secondary', 'optional'] as const

export const GOAL_TYPE_KEY: Record<GoalType, string> = {
  hit_total: 'goals.type.hitTotal',
  qualify_for_federation: 'goals.type.qualifyForFederation',
  peak_for_meet: 'goals.type.peakForMeet',
  conservative_pr: 'goals.type.conservativePr',
  competition_exposure: 'goals.type.competitionExposure',
  improve_dots: 'goals.type.improveDots',
  improve_ipf_gl: 'goals.type.improveIpfGl',
  custom: 'goals.type.custom',
}

export function goalTypeKey(type: GoalType): string {
  return GOAL_TYPE_KEY[type] ?? GOAL_TYPE_KEY.custom
}

export function newGoalId(): string {
  return `goal-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`
}

export function makeGoal(): AthleteGoal {
  return {
    id: newGoalId(),
    title: 'New Goal',
    goal_type: 'hit_total',
    priority: 'secondary',
  }
}

export function changeGoalType(goal: AthleteGoal, nextType: GoalType): AthleteGoal {
  const next: AthleteGoal = { id: goal.id, title: goal.title, goal_type: nextType, priority: goal.priority }
  if (nextType === 'qualify_for_federation') {
    next.age_class = goal.age_class
    next.target_weight_class_kg = goal.target_weight_class_kg
    next.target_federation_ids = goal.target_federation_ids
  } else if (nextType === 'hit_total' || nextType === 'conservative_pr') {
    next.target_total_kg = goal.target_total_kg
    next.target_weight_class_kg = goal.target_weight_class_kg
  } else if (nextType === 'peak_for_meet' || nextType === 'competition_exposure') {
    next.target_competition_ids = goal.target_competition_ids
  } else if (nextType === 'improve_dots') {
    next.target_dots = goal.target_dots
  } else if (nextType === 'improve_ipf_gl') {
    next.target_ipf_gl = goal.target_ipf_gl
  } else if (nextType === 'custom') {
    next.notes = goal.notes
  }
  next.target_date = goal.target_date
  return next
}

export const WEIGHT_CLASS_PRESETS: number[] = [
  43, 47, 52, 53, 57, 59, 63, 66, 69, 72, 74, 76, 83, 84, 93, 105, 120,
]

export function normalizeGoalDraft(goal: AthleteGoal): AthleteGoal {
  const cleaned: AthleteGoal = { ...goal }
  if (cleaned.target_total_kg != null && cleaned.target_total_kg <= 0) delete cleaned.target_total_kg
  if (cleaned.target_dots != null && cleaned.target_dots <= 0) delete cleaned.target_dots
  if (cleaned.target_ipf_gl != null && cleaned.target_ipf_gl <= 0) delete cleaned.target_ipf_gl
  if (cleaned.target_weight_class_kg) {
    cleaned.target_weight_class_kg = cleaned.target_weight_class_kg.filter((value) => Number.isFinite(value) && value > 0)
    if (cleaned.target_weight_class_kg.length === 0) delete cleaned.target_weight_class_kg
  }
  if (!cleaned.target_date) delete cleaned.target_date
  return cleaned
}
