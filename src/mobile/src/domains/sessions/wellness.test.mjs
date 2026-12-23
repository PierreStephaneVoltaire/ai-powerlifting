import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  LAST_MEAL_OPTIONS,
  WELLNESS_SCORE_FIELDS,
  clampWellnessScore,
  createDefaultWellness,
  parseLastMealValue,
  wellnessAverage,
} from './wellness.ts'

test('mobile wellness defines all 5 numeric metrics and tooltip keys', () => {
  assert.deepEqual(
    WELLNESS_SCORE_FIELDS.map((field) => field.key),
    ['sleep', 'soreness', 'mood', 'stress', 'energy'],
  )
  for (const field of WELLNESS_SCORE_FIELDS) {
    assert.ok(field.labelKey.startsWith('sessions.wellness'))
    assert.ok(field.tooltipKey.endsWith('Hint'))
  }
})

test('mobile last_meal options distinguish blank from none', () => {
  assert.deepEqual(
    LAST_MEAL_OPTIONS.map((option) => option.value),
    ['', 'within_4h', '4_to_8h', '8_to_12h', '12_to_24h', 'none'],
  )
  assert.equal(parseLastMealValue(''), undefined)
  assert.equal(parseLastMealValue(undefined), undefined)
  assert.equal(parseLastMealValue('invalid'), undefined)
  assert.equal(parseLastMealValue('none'), 'none')
  assert.equal(parseLastMealValue('8_to_12h'), '8_to_12h')
})

test('mobile wellnessAverage excludes last_meal and createDefaultWellness omits blank', () => {
  const base = {
    sleep: 4,
    soreness: 4,
    mood: 3,
    stress: 3,
    energy: 4,
    recorded_at: '2026-12-23T06:00:00.000Z',
  }
  assert.equal(wellnessAverage(base), 3.6)
  assert.equal(wellnessAverage({ ...base, last_meal: 'within_4h' }), 3.6)
  assert.equal(wellnessAverage({ ...base, last_meal: 'none' }), 3.6)
  assert.equal('last_meal' in createDefaultWellness(base), false)
  assert.equal(createDefaultWellness({ ...base, last_meal: '12_to_24h' }).last_meal, '12_to_24h')
  assert.equal(clampWellnessScore(-1), 1)
  assert.equal(clampWellnessScore(9), 5)
})
