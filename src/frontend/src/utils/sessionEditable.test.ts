import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Session } from '@powerlifting/types'
import { hydrateSessionExercisesFromPlanned } from './sessionEditable'

function makeSession(overrides: Partial<Session>): Session {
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

test('seeds mixed per-set sets_data when exercises is empty', () => {
  const session = makeSession({
    planned_exercises: [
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
    ],
  })

  const hydrated = hydrateSessionExercisesFromPlanned(session)
  assert.deepEqual(hydrated.exercises[0].sets_data, [
    { kg: 183.705, reps: 3, rpe: null },
    { kg: 165.334, reps: 5, rpe: null },
    { kg: 165.334, reps: 5, rpe: null },
  ])
})

test('hydrates mixed set_plan onto existing pending exercises that lack sets_data', () => {
  const session = makeSession({
    planned_exercises: [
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
    ],
    exercises: [
      {
        name: 'Deadlift',
        sets: 3,
        reps: 3,
        kg: 183.705,
        notes: '',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
    ],
  })

  const hydrated = hydrateSessionExercisesFromPlanned(session)
  assert.deepEqual(hydrated.exercises[0].sets_data, [
    { kg: 183.705, reps: 3, rpe: null },
    { kg: 165.334, reps: 5, rpe: null },
    { kg: 165.334, reps: 5, rpe: null },
  ])
  assert.equal(hydrated.exercises[0].rpe_target, 8.5)
})

test('does not overwrite exercises that already have sets_data or executed sets', () => {
  const session = makeSession({
    planned_exercises: [
      {
        name: 'Squat',
        sets: 3,
        reps: 3,
        kg: 165.561,
        set_plan: [
          { kg: 165.561, reps: 3 },
          { kg: 157.283, reps: 3 },
          { kg: 157.283, reps: 3 },
        ],
      },
    ],
    exercises: [
      {
        name: 'Squat',
        sets: 3,
        reps: 3,
        kg: 170,
        notes: '',
        set_statuses: ['completed', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
    ],
  })

  const hydrated = hydrateSessionExercisesFromPlanned(session)
  assert.equal(hydrated.exercises[0].kg, 170)
  assert.equal(hydrated.exercises[0].sets_data, undefined)
})
