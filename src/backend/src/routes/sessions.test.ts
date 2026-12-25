import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Exercise } from '@powerlifting/types'
import { sanitizeExercise } from './sessions'

test('sanitizeExercise preserves duration and distance together while forcing kg null', () => {
  const input: Exercise = {
    name: 'Air Bike',
    sets: 1,
    reps: 10,
    rep_unit: 'minutes',
    distance_km: 4.27,
    kg: 50,
    notes: 'steady output',
    load_source: 'duration',
  }

  const sanitized = sanitizeExercise(input)
  assert.equal(sanitized.rep_unit, 'minutes')
  assert.equal(sanitized.reps, 10)
  assert.equal(sanitized.distance_km, 4.27)
  assert.equal(sanitized.kg, null)
  assert.equal(sanitized.load_source, 'duration')
})

test('sanitizeExercise handles distance-only exercises and rejects invalid distance_km', () => {
  const distanceOnly = sanitizeExercise({
    name: 'Row Erg',
    sets: 3,
    reps: 0,
    distance_km: 2.5,
    kg: 100,
    notes: '',
    load_source: 'distance',
  })
  assert.equal(distanceOnly.distance_km, 2.5)
  assert.equal(distanceOnly.kg, null)
  assert.equal(distanceOnly.load_source, 'distance')

  const distanceSourceNoValue = sanitizeExercise({
    name: 'Farmer Carry',
    sets: 4,
    reps: 1,
    distance_km: null,
    kg: 80,
    notes: '',
    load_source: 'distance',
  })
  assert.equal(distanceSourceNoValue.distance_km, null)
  assert.equal(distanceSourceNoValue.kg, null)

  const negativeDistance = sanitizeExercise({
    name: 'Squat',
    sets: 3,
    reps: 5,
    distance_km: -1.5,
    kg: 140,
    notes: '',
    load_source: 'absolute',
  })
  assert.equal(negativeDistance.distance_km, null)
  assert.equal(negativeDistance.kg, 140)

  const nanDistance = sanitizeExercise({
    name: 'Bench Press',
    sets: 3,
    reps: 5,
    distance_km: Number.NaN,
    kg: 100,
    notes: '',
    load_source: 'absolute',
  })
  assert.equal(nanDistance.distance_km, null)
  assert.equal(nanDistance.kg, 100)
})
