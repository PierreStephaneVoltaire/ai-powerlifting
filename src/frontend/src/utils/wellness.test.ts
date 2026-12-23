import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  LAST_MEAL_OPTIONS,
  LAST_MEAL_TOOLTIP,
  WELLNESS_SCORE_FIELDS,
  clampWellnessScore,
  createDefaultWellness,
  parseLastMealValue,
  wellnessAverage,
} from './wellness'

test('defines all 5 numeric wellness fields with tooltips covering ranges', () => {
  assert.deepEqual(
    WELLNESS_SCORE_FIELDS.map((field) => field.key),
    ['sleep', 'soreness', 'mood', 'stress', 'energy'],
  )
  for (const field of WELLNESS_SCORE_FIELDS) {
    assert.ok(field.tooltip.includes('1–2'))
    assert.ok(field.tooltip.includes('3:'))
    assert.ok(field.tooltip.includes('4–5'))
  }
  assert.match(LAST_MEAL_TOOLTIP, /full meal/i)
  assert.match(LAST_MEAL_TOOLTIP, /excluded/i)
  assert.match(LAST_MEAL_TOOLTIP, /blank/i)
  assert.match(LAST_MEAL_TOOLTIP, /none/i)
})

test('defines blank and all five last_meal options distinctly', () => {
  assert.deepEqual(
    LAST_MEAL_OPTIONS.map((option) => option.value),
    ['', 'within_4h', '4_to_8h', '8_to_12h', '12_to_24h', 'none'],
  )
  assert.equal(parseLastMealValue(''), undefined)
  assert.equal(parseLastMealValue(null), undefined)
  assert.equal(parseLastMealValue(undefined), undefined)
  assert.equal(parseLastMealValue('invalid'), undefined)
  assert.equal(parseLastMealValue('within_4h'), 'within_4h')
  assert.equal(parseLastMealValue('4_to_8h'), '4_to_8h')
  assert.equal(parseLastMealValue('8_to_12h'), '8_to_12h')
  assert.equal(parseLastMealValue('12_to_24h'), '12_to_24h')
  assert.equal(parseLastMealValue('none'), 'none')
})

test('wellnessAverage strictly excludes last_meal and handles legacy records', () => {
  const withoutMeal = {
    sleep: 4 as const,
    soreness: 2 as const,
    mood: 3 as const,
    stress: 5 as const,
    energy: 1 as const,
    recorded_at: '2026-12-23T06:00:00.000Z',
  }
  const withRecentMeal = { ...withoutMeal, last_meal: 'within_4h' as const }
  const withNoneMeal = { ...withoutMeal, last_meal: 'none' as const }

  assert.equal(wellnessAverage(null), null)
  assert.equal(wellnessAverage(undefined), null)
  assert.equal(wellnessAverage(withoutMeal), 3)
  assert.equal(wellnessAverage(withRecentMeal), 3)
  assert.equal(wellnessAverage(withNoneMeal), 3)
})

test('createDefaultWellness preserves valid last_meal and omits blank', () => {
  const legacy = createDefaultWellness()
  assert.equal('last_meal' in legacy, false)

  const withNone = createDefaultWellness({
    sleep: 5,
    soreness: 4,
    mood: 4,
    stress: 4,
    energy: 5,
    last_meal: 'none',
    recorded_at: '2026-12-23T06:00:00.000Z',
  })
  assert.equal(withNone.last_meal, 'none')
  assert.equal(clampWellnessScore(0), 1)
  assert.equal(clampWellnessScore(7), 5)
})
