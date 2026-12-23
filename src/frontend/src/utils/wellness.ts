import type { LastMealTiming, SessionWellness, WellnessScore, WellnessScoreKey } from '@powerlifting/types'

export interface WellnessScoreField {
  key: WellnessScoreKey
  label: string
  tooltip: string
}

export interface LastMealOption {
  value: '' | LastMealTiming
  label: string
}

export const WELLNESS_SCORE_FIELDS: WellnessScoreField[] = [
  {
    key: 'sleep',
    label: 'Sleep',
    tooltip: 'Sleep quality and duration before training. 1–2: poor, short, or fragmented. 3: average or adequate. 4–5: restful and restorative.',
  },
  {
    key: 'soreness',
    label: 'Soreness',
    tooltip: 'Muscle freshness (higher is better). 1–2: very sore, stiff, or movement-limited. 3: mild normal training soreness. 4–5: fresh with minimal or no soreness.',
  },
  {
    key: 'mood',
    label: 'Mood',
    tooltip: 'Overall mindset heading into the session. 1–2: low, irritable, or unmotivated. 3: neutral and steady. 4–5: positive, focused, and ready.',
  },
  {
    key: 'stress',
    label: 'Stress',
    tooltip: 'Mental and life stress load (higher is better). 1–2: very high stress or overwhelm. 3: moderate, manageable stress. 4–5: calm with low stress.',
  },
  {
    key: 'energy',
    label: 'Energy',
    tooltip: 'Physical readiness and alertness right now. 1–2: drained, sluggish, or fatigued. 3: normal, steady energy. 4–5: energized, sharp, and alert.',
  },
]

export const LAST_MEAL_LABEL = 'Last meal'

export const LAST_MEAL_TOOLTIP = 'Time since your last full meal before this session (excludes snacks, shakes, supplements, and drinks). Excluded from the 1–5 numeric wellness average. Blank means not recorded; None means no full meal in 24+ hours.'

export const LAST_MEAL_OPTIONS: LastMealOption[] = [
  { value: '', label: 'Not recorded (blank)' },
  { value: 'within_4h', label: 'Within 4 hours' },
  { value: '4_to_8h', label: '4–8 hours ago' },
  { value: '8_to_12h', label: '8–12 hours ago' },
  { value: '12_to_24h', label: '12–24 hours ago' },
  { value: 'none', label: 'None (no full meal in 24h)' },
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
  return values.reduce((sum, value) => sum + value, 0) / values.length
}
