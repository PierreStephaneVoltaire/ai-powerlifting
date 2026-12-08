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
