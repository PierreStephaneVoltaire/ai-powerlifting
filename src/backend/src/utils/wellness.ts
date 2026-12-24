import type { LastMealTiming, SessionWellness } from '@powerlifting/types'

export const LAST_MEAL_TIMING_VALUES: readonly LastMealTiming[] = [
  'within_4h',
  '4_to_8h',
  '8_to_12h',
  '12_to_24h',
  'none',
]

const LAST_MEAL_SET = new Set<string>(LAST_MEAL_TIMING_VALUES)

export function isValidLastMealTiming(value: unknown): value is LastMealTiming {
  return typeof value === 'string' && LAST_MEAL_SET.has(value)
}

export function validateSessionWellness(wellness: unknown): { ok: true; value: SessionWellness | undefined } | { ok: false; error: string } {
  if (wellness === undefined || wellness === null) {
    return { ok: true, value: undefined }
  }
  if (typeof wellness !== 'object' || Array.isArray(wellness)) {
    return { ok: false, error: 'wellness must be an object when provided' }
  }
  const record = wellness as Record<string, unknown>
  if (record.last_meal === undefined || record.last_meal === null || record.last_meal === '') {
    const cleaned = { ...record }
    delete cleaned.last_meal
    return { ok: true, value: cleaned as unknown as SessionWellness }
  }
  if (!isValidLastMealTiming(record.last_meal)) {
    return { ok: false, error: `wellness.last_meal must be one of: ${LAST_MEAL_TIMING_VALUES.join(', ')}` }
  }
  return { ok: true, value: record as unknown as SessionWellness }
}
