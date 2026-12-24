import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LAST_MEAL_TIMING_VALUES, isValidLastMealTiming, validateSessionWellness } from './wellness'

const baseWellness = {
  sleep: 4,
  soreness: 3,
  mood: 4,
  stress: 3,
  energy: 5,
  recorded_at: '2026-12-23T06:00:00.000Z',
}

test('accepts all defined last_meal timing values', () => {
  for (const value of LAST_MEAL_TIMING_VALUES) {
    assert.equal(isValidLastMealTiming(value), true)
    const result = validateSessionWellness({ ...baseWellness, last_meal: value })
    assert.equal(result.ok, true)
    if (result.ok) {
      assert.equal(result.value?.last_meal, value)
    }
  }
})

test('preserves blank as omitted and distinct from none', () => {
  const omitted = validateSessionWellness({ ...baseWellness })
  assert.equal(omitted.ok, true)
  if (omitted.ok) {
    assert.equal('last_meal' in (omitted.value ?? {}), false)
  }

  const empty = validateSessionWellness({ ...baseWellness, last_meal: '' })
  assert.equal(empty.ok, true)
  if (empty.ok) {
    assert.equal('last_meal' in (empty.value ?? {}), false)
  }

  const cleared = validateSessionWellness({ ...baseWellness, last_meal: null })
  assert.equal(cleared.ok, true)
  if (cleared.ok) {
    assert.equal('last_meal' in (cleared.value ?? {}), false)
  }

  const none = validateSessionWellness({ ...baseWellness, last_meal: 'none' })
  assert.equal(none.ok, true)
  if (none.ok) {
    assert.equal(none.value?.last_meal, 'none')
  }
})

test('rejects invalid last_meal values and non-object wellness', () => {
  assert.equal(isValidLastMealTiming('4h'), false)
  assert.equal(isValidLastMealTiming(4), false)
  const invalidMeal = validateSessionWellness({ ...baseWellness, last_meal: 'yesterday' })
  assert.equal(invalidMeal.ok, false)

  const invalidType = validateSessionWellness('bad')
  assert.equal(invalidType.ok, false)

  const arrayType = validateSessionWellness([])
  assert.equal(arrayType.ok, false)
})

test('returns undefined when wellness is omitted or null', () => {
  const undef = validateSessionWellness(undefined)
  assert.equal(undef.ok, true)
  if (undef.ok) assert.equal(undef.value, undefined)

  const nil = validateSessionWellness(null)
  assert.equal(nil.ok, true)
  if (nil.ok) assert.equal(nil.value, undefined)
})
