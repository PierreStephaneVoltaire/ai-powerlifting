import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Session } from '@powerlifting/types'
import {
  checkSessionE1rmPlausibility,
  computeSbdReferenceMaxes,
  findE1rmOutliers,
  outlierSignature,
} from './e1rmPlausibility'

function makeSession(
  id: string,
  date: string,
  exercises: Session['exercises'],
  overrides: Partial<Session> = {},
): Session {
  return {
    id,
    date,
    day: 'Monday',
    phase: { name: 'Build', intent: 'strength', start_week: 1, end_week: 6 },
    completed: true,
    status: 'completed',
    exercises,
    ...overrides,
  } as Session
}

function squatHistory(kg = 180): Session[] {
  return [
    makeSession('h1', '2026-10-01', [
      { name: 'Squat', sets: 1, reps: 1, kg, rpe: 10, notes: '', set_statuses: ['completed'] },
    ]),
    makeSession('h2', '2026-10-08', [
      { name: 'Squat', sets: 1, reps: 1, kg, rpe: 10, notes: '', set_statuses: ['completed'] },
    ]),
    makeSession('h3', '2026-10-15', [
      { name: 'Squat', sets: 1, reps: 1, kg, rpe: 10, notes: '', set_statuses: ['completed'] },
    ]),
  ]
}

test('normal PR (+6%) passes silently', () => {
  const history = squatHistory(200)
  const current = makeSession('c1', '2026-10-20', [
    {
      name: 'Squat',
      sets: 1,
      reps: 1,
      kg: 212,
      rpe: 10,
      notes: '',
      set_statuses: ['completed'],
    },
  ])
  assert.deepEqual(checkSessionE1rmPlausibility(current, [...history, current]), [])
})

test('unit typo (+120%) triggers confirmation with implied e1RM, reference, and jump %', () => {
  const history = squatHistory(225)
  const current = makeSession('c1', '2026-10-20', [
    {
      name: 'Squat',
      sets: 1,
      reps: 1,
      kg: 495,
      rpe: 10,
      notes: '',
      set_statuses: ['completed'],
    },
  ])
  const outliers = checkSessionE1rmPlausibility(current, [...history, current])
  assert.equal(outliers.length, 1)
  assert.equal(outliers[0].lift, 'squat')
  assert.equal(outliers[0].weightKg, 495)
  assert.equal(outliers[0].reps, 1)
  assert.equal(outliers[0].rpe, 10)
  assert.equal(outliers[0].rpeAssumed, false)
  assert.equal(outliers[0].impliedE1rmKg, 495)
  assert.equal(outliers[0].referenceMaxKg, 225)
  assert.equal(outliers[0].jumpPct, 120)
})

test('failed set (+30%) is ignored', () => {
  const history = squatHistory(200)
  const current = makeSession('c1', '2026-10-20', [
    {
      name: 'Squat',
      sets: 1,
      reps: 1,
      kg: 260,
      rpe: 10,
      notes: '',
      set_statuses: ['failed'],
    },
  ])
  assert.deepEqual(checkSessionE1rmPlausibility(current, [...history, current]), [])
})

test('no prior baseline passes silently', () => {
  const current = makeSession('c1', '2026-10-20', [
    {
      name: 'Squat',
      sets: 1,
      reps: 1,
      kg: 495,
      rpe: 10,
      notes: '',
      set_statuses: ['completed'],
    },
  ])
  assert.deepEqual(checkSessionE1rmPlausibility(current, [current]), [])
  assert.deepEqual(
    checkSessionE1rmPlausibility(current, squatHistory(200).slice(0, 2)),
    [],
  )
})

test('exactly +15% passes silently including floating-point division cases', () => {
  assert.deepEqual(
    findE1rmOutliers(
      makeSession('c1', '2026-10-20', [
        { name: 'Squat', sets: 1, reps: 1, kg: 115, rpe: 10, notes: '', set_statuses: ['completed'] },
        { name: 'Bench Press', sets: 1, reps: 1, kg: 103.5, rpe: 9, notes: '', set_statuses: ['completed'] },
      ]),
      { squat: 100, bench: 100 },
      'helms',
    ),
    [],
  )
})

test('skipped and pending sets are ignored while completed sets are checked', () => {
  const current = makeSession(
    'c1',
    '2026-10-20',
    [
      {
        name: 'Deadlift',
        sets: 3,
        reps: 1,
        kg: 250,
        rpe: 10,
        notes: '',
        set_statuses: ['skipped', 'pending', 'completed'],
        sets_data: [
          { reps: 1, kg: 400, rpe: 10 },
          { reps: 1, kg: 400, rpe: 10 },
          { reps: 1, kg: 210, rpe: 10 },
        ],
      },
    ],
    { completed: false, status: 'planned' },
  )
  assert.deepEqual(findE1rmOutliers(current, { deadlift: 200 }), [])
})

test('non-SBD lifts and SBD variations are ignored', () => {
  const current = makeSession('c1', '2026-10-20', [
    { name: 'Romanian Deadlift', sets: 1, reps: 5, kg: 400, rpe: 8, notes: '', set_statuses: ['completed'] },
    { name: 'Pause Squat', sets: 1, reps: 3, kg: 400, rpe: 8, notes: '', set_statuses: ['completed'] },
    { name: 'Close Grip Bench Press', sets: 1, reps: 5, kg: 300, rpe: 8, notes: '', set_statuses: ['completed'] },
    { name: 'Leg Press', sets: 1, reps: 10, kg: 500, rpe: 9, notes: '', set_statuses: ['completed'] },
  ])
  assert.deepEqual(findE1rmOutliers(current, { squat: 100, bench: 100, deadlift: 100 }), [])
})

test('uses configured rts vs helms RPE table', () => {
  const current = makeSession('c1', '2026-10-20', [
    { name: 'Bench Press', sets: 1, reps: 1, kg: 100, rpe: 6, notes: '', set_statuses: ['completed'] },
  ])
  assert.equal(findE1rmOutliers(current, { bench: 102 }, 'rts').length, 0)
  const helmsOutliers = findE1rmOutliers(current, { bench: 102 }, 'helms')
  assert.equal(helmsOutliers.length, 1)
  assert.equal(helmsOutliers[0].impliedE1rmKg, 120.5)
})

test('falls back to currentMaxes when fewer than 3 prior sessions exist', () => {
  const current = makeSession('c1', '2026-10-20', [
    { name: 'Deadlift', sets: 1, reps: 1, kg: 300, rpe: 10, notes: '', set_statuses: ['completed'] },
  ])
  const maxes = computeSbdReferenceMaxes([], '2026-10-20', {
    currentMaxes: { squat: null, bench: 120, deadlift: 200 },
  })
  assert.deepEqual(maxes, { squat: null, bench: 120, deadlift: 200 })

  const outliers = checkSessionE1rmPlausibility(current, [current], {
    currentMaxes: { deadlift: 200 },
  })
  assert.equal(outliers.length, 1)
  assert.equal(outliers[0].jumpPct, 50)
})

test('p90 baseline excludes sessions outside 42 days, planned/skipped, and self', () => {
  const history = [
    makeSession('old', '2026-08-01', [
      { name: 'Squat', sets: 1, reps: 1, kg: 300, rpe: 10, notes: '', set_statuses: ['completed'] },
    ]),
    makeSession('skipped', '2026-10-10', [
      { name: 'Squat', sets: 1, reps: 1, kg: 300, rpe: 10, notes: '', set_statuses: ['completed'] },
    ], { status: 'skipped', completed: false }),
    ...squatHistory(180),
  ]
  const current = makeSession('self', '2026-10-20', [
    { name: 'Squat', sets: 1, reps: 1, kg: 220, rpe: 10, notes: '', set_statuses: ['completed'] },
  ])
  const outliers = checkSessionE1rmPlausibility(current, [...history, current])
  assert.equal(outliers.length, 1)
  assert.equal(outliers[0].referenceMaxKg, 180)
})

test('multiple outlier sets in the same save are all reported and have a stable signature', () => {
  const current = makeSession('c1', '2026-10-20', [
    {
      name: 'Squat',
      sets: 2,
      reps: 1,
      kg: 260,
      rpe: 10,
      notes: '',
      set_statuses: ['completed', 'completed'],
    },
    {
      name: 'Bench',
      sets: 1,
      reps: 1,
      kg: 180,
      rpe: null,
      notes: '',
      set_statuses: ['completed'],
    },
  ])
  const outliers = findE1rmOutliers(current, { squat: 200, bench: 120 })
  assert.equal(outliers.length, 3)
  assert.equal(outliers[2].rpeAssumed, true)
  assert.equal(outlierSignature(outliers), '0:0:squat:260:1:10|0:1:squat:260:1:10|1:0:bench:180:1:none')
})

test('session_rpe applies only to the heaviest completed set per lift', () => {
  const current = makeSession(
    'c1',
    '2026-10-20',
    [
      {
        name: 'Squat',
        sets: 2,
        reps: 1,
        kg: 180,
        rpe: null,
        notes: '',
        set_statuses: ['completed', 'completed'],
        sets_data: [
          { reps: 1, kg: 170, rpe: null },
          { reps: 1, kg: 180, rpe: null },
        ],
      },
    ],
    { session_rpe: 6 },
  )
  const outliers = findE1rmOutliers(current, { squat: 175 }, 'rts')
  assert.equal(outliers.length, 1)
  assert.equal(outliers[0].setIndex, 1)
  assert.equal(outliers[0].rpe, 6)
  assert.equal(outliers[0].rpeAssumed, false)
})
