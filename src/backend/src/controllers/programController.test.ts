import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PlannedExercise, Session } from '@powerlifting/types'
import { syncExercisesFromPlanned } from './programController'

function baseSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'sess-1',
    date: '2026-12-07',
    day: 'Monday',
    week: 'W9',
    week_number: 9,
    phase: { name: 'strenght', intent: '', start_week: 7, end_week: 12, block: 'current' },
    status: 'planned',
    completed: false,
    planned_exercises: [],
    exercises: [],
    session_notes: '',
    session_rpe: null,
    body_weight_kg: null,
    block: 'current',
    ...overrides,
  }
}

test('syncExercisesFromPlanned populates per-set sets_data from planned set_plan', () => {
  const planned: PlannedExercise[] = [
    {
      name: 'Deadlift',
      sets: 3,
      reps: 3,
      kg: 183.705,
      rpe_target: 8.5,
      set_plan: [
        { kg: 183.705, reps: 3, rpe_target: 8.5 },
        { kg: 165.334, reps: 5 },
        { kg: 165.334, reps: 5 },
      ],
    },
  ]

  const synced = syncExercisesFromPlanned(baseSession(), planned)
  assert.equal(synced.length, 1)
  assert.equal(synced[0].sets, 3)
  assert.equal(synced[0].kg, 183.705)
  assert.equal(synced[0].reps, 3)
  assert.equal(synced[0].rpe_target, 8.5)
  assert.deepEqual(synced[0].sets_data, [
    { kg: 183.705, reps: 3, rpe: null },
    { kg: 165.334, reps: 5, rpe: null },
    { kg: 165.334, reps: 5, rpe: null },
  ])
  assert.deepEqual(synced[0].set_statuses, ['pending', 'pending', 'pending'])
})

test('syncExercisesFromPlanned preserves executed sets while updating remaining pending sets from set_plan', () => {
  const existing = baseSession({
    exercises: [
      {
        name: 'Deadlift',
        sets: 3,
        reps: 3,
        kg: 185,
        rpe: 8.5,
        notes: 'felt fast',
        set_statuses: ['completed', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
        sets_data: [
          { kg: 185, reps: 3, rpe: 8.5 },
          { kg: 160, reps: 5, rpe: null },
          { kg: 160, reps: 5, rpe: null },
        ],
      },
    ],
  })
  const planned: PlannedExercise[] = [
    {
      name: 'Deadlift',
      sets: 3,
      reps: 3,
      kg: 183.705,
      set_plan: [
        { kg: 183.705, reps: 3 },
        { kg: 165.334, reps: 5 },
        { kg: 165.334, reps: 5 },
      ],
    },
  ]

  const synced = syncExercisesFromPlanned(existing, planned)
  assert.deepEqual(synced[0].sets_data, [
    { kg: 185, reps: 3, rpe: 8.5 },
    { kg: 165.334, reps: 5, rpe: null },
    { kg: 165.334, reps: 5, rpe: null },
  ])
  assert.deepEqual(synced[0].set_statuses, ['completed', 'pending', 'pending'])
  assert.equal(synced[0].notes, 'felt fast')
})

test('syncExercisesFromPlanned clears stale sets_data when unexecuted plan changes back to straight sets', () => {
  const existing = baseSession({
    exercises: [
      {
        name: 'Squat',
        sets: 3,
        reps: 3,
        kg: 165.561,
        notes: '',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
        sets_data: [
          { kg: 165.561, reps: 3, rpe: null },
          { kg: 157.283, reps: 3, rpe: null },
          { kg: 157.283, reps: 3, rpe: null },
        ],
      },
    ],
  })
  const planned: PlannedExercise[] = [
    { name: 'Squat', sets: 4, reps: 5, kg: 140 },
  ]

  const synced = syncExercisesFromPlanned(existing, planned)
  assert.equal(synced[0].sets, 4)
  assert.equal(synced[0].reps, 5)
  assert.equal(synced[0].kg, 140)
  assert.equal(synced[0].sets_data, undefined)
})

test('syncExercisesFromPlanned preserves distance_km and keeps kg null for cardio duration+distance and distance-only plans', () => {
  const planned: PlannedExercise[] = [
    {
      name: 'Air Bike',
      sets: 1,
      reps: 10,
      rep_unit: 'minutes',
      distance_km: 4.27,
      kg: 50,
      load_source: 'duration',
    },
    {
      name: 'Row Erg',
      sets: 2,
      reps: null,
      kg: 40,
      load_source: 'distance',
      set_plan: [
        { reps: null, kg: 40, distance_km: 2 },
        { reps: null, kg: 40, distance_km: 1.5 },
      ],
    },
  ]

  const synced = syncExercisesFromPlanned(baseSession(), planned)
  assert.equal(synced.length, 2)
  assert.equal(synced[0].rep_unit, 'minutes')
  assert.equal(synced[0].reps, 10)
  assert.equal(synced[0].distance_km, 4.27)
  assert.equal(synced[0].kg, null)
  assert.equal(synced[0].load_source, 'duration')

  assert.equal(synced[1].distance_km, 2)
  assert.equal(synced[1].kg, null)
  assert.equal(synced[1].load_source, 'distance')
  assert.deepEqual(synced[1].sets_data, [
    { reps: null, kg: null, rpe: null, distance_km: 2 },
    { reps: null, kg: null, rpe: null, distance_km: 1.5 },
  ])
})

test('syncExercisesFromPlanned preserves executed cardio distance_km while updating pending sets', () => {
  const existing = baseSession({
    exercises: [
      {
        name: 'Treadmill Run',
        sets: 2,
        reps: 10,
        rep_unit: 'minutes',
        distance_km: 2.1,
        kg: null,
        load_source: 'duration',
        notes: 'easy pace',
        set_statuses: ['completed', 'pending'],
        failed_set_reasons: [[], []],
        sets_data: [
          { reps: 10, kg: null, rpe: 6, distance_km: 2.1 },
          { reps: 10, kg: null, rpe: null, distance_km: 1.8 },
        ],
      },
    ],
  })
  const planned: PlannedExercise[] = [
    {
      name: 'Treadmill Run',
      sets: 2,
      reps: 10,
      rep_unit: 'minutes',
      load_source: 'duration',
      kg: null,
      set_plan: [
        { reps: 10, kg: null, distance_km: 2.0 },
        { reps: 12, kg: null, distance_km: 2.4 },
      ],
    },
  ]

  const synced = syncExercisesFromPlanned(existing, planned)
  assert.equal(synced[0].distance_km, 2.1)
  assert.equal(synced[0].kg, null)
  assert.deepEqual(synced[0].sets_data, [
    { reps: 10, kg: null, rpe: 6, distance_km: 2.1 },
    { reps: 12, kg: null, rpe: null, distance_km: 2.4 },
  ])
})

test('syncExercisesFromPlanned clears stale distance_km when unexecuted exercise switches back to strength', () => {
  const existing = baseSession({
    exercises: [
      {
        name: 'Sled Push',
        sets: 2,
        reps: null,
        distance_km: 0.05,
        kg: null,
        load_source: 'distance',
        notes: '',
        set_statuses: ['pending', 'pending'],
        failed_set_reasons: [[], []],
      },
    ],
  })
  const planned: PlannedExercise[] = [
    { name: 'Sled Push', sets: 3, reps: 10, kg: 90, load_source: 'absolute' },
  ]

  const synced = syncExercisesFromPlanned(existing, planned)
  assert.equal(synced[0].distance_km, undefined)
  assert.equal(synced[0].kg, 90)
  assert.equal(synced[0].load_source, 'absolute')
})
