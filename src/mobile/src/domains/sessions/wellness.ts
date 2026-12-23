import type { LastMealTiming, SessionWellness, WellnessScore, WellnessScoreKey } from '@powerlifting/types'

export interface MobileWellnessScoreField {
  key: WellnessScoreKey
  labelKey: 'sessions.wellnessSleep' | 'sessions.wellnessSoreness' | 'sessions.wellnessMood' | 'sessions.wellnessStress' | 'sessions.wellnessEnergy'
  tooltipKey: 'sessions.wellnessSleepHint' | 'sessions.wellnessSorenessHint' | 'sessions.wellnessMoodHint' | 'sessions.wellnessStressHint' | 'sessions.wellnessEnergyHint'
}

export interface MobileLastMealOption {
  value: '' | LastMealTiming
  labelKey: 'sessions.lastMealBlank' | 'sessions.lastMealWithin4h' | 'sessions.lastMeal4to8h' | 'sessions.lastMeal8to12h' | 'sessions.lastMeal12to24h' | 'sessions.lastMealNone'
}

export const WELLNESS_SCORE_FIELDS: MobileWellnessScoreField[] = [
  { key: 'sleep', labelKey: 'sessions.wellnessSleep', tooltipKey: 'sessions.wellnessSleepHint' },
  { key: 'soreness', labelKey: 'sessions.wellnessSoreness', tooltipKey: 'sessions.wellnessSorenessHint' },
  { key: 'mood', labelKey: 'sessions.wellnessMood', tooltipKey: 'sessions.wellnessMoodHint' },
  { key: 'stress', labelKey: 'sessions.wellnessStress', tooltipKey: 'sessions.wellnessStressHint' },
  { key: 'energy', labelKey: 'sessions.wellnessEnergy', tooltipKey: 'sessions.wellnessEnergyHint' },
]

export const LAST_MEAL_OPTIONS: MobileLastMealOption[] = [
  { value: '', labelKey: 'sessions.lastMealBlank' },
  { value: 'within_4h', labelKey: 'sessions.lastMealWithin4h' },
  { value: '4_to_8h', labelKey: 'sessions.lastMeal4to8h' },
  { value: '8_to_12h', labelKey: 'sessions.lastMeal8to12h' },
  { value: '12_to_24h', labelKey: 'sessions.lastMeal12to24h' },
  { value: 'none', labelKey: 'sessions.lastMealNone' },
]

const VALID_LAST_MEALS = new Set<LastMealTiming>(['within_4h', '4_to_8h', '8_to_12h', '12_to_24h', 'none'])

export function parseLastMealValue(value: string | null | undefined): LastMealTiming | undefined {
  if (!value) return undefined
  return VALID_LAST_MEALS.has(value as LastMealTiming) ? (value as LastMealTiming) : undefined
}

export function clampWellnessScore(value: number): WellnessScore {
  return Math.max(1, Math.min(5, Math.round(value))) as WellnessScore
}

export function createDefaultWellness(existing?: SessionWellness | null): SessionWellness {
  const base: SessionWellness = {
    sleep: clampWellnessScore(existing?.sleep ?? 3),
    soreness: clampWellnessScore(existing?.soreness ?? 3),
    mood: clampWellnessScore(existing?.mood ?? 3),
    stress: clampWellnessScore(existing?.stress ?? 3),
    energy: clampWellnessScore(existing?.energy ?? 3),
    recorded_at: existing?.recorded_at ?? new Date().toISOString(),
  }
  const lastMeal = parseLastMealValue(existing?.last_meal)
  if (lastMeal !== undefined) {
    base.last_meal = lastMeal
  }
  return base
}

export function wellnessAverage(wellness?: SessionWellness | null): number | null {
  if (!wellness) return null
  const values = WELLNESS_SCORE_FIELDS
    .map(({ key }) => wellness[key])
    .filter((value): value is WellnessScore => typeof value === 'number')
  if (!values.length) return null
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
}
