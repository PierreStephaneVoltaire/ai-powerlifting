import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('./') &&
      !specifier.endsWith('.ts') &&
      !specifier.endsWith('.js') &&
      !specifier.endsWith('.mjs')
    ) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})

const { checkSessionE1rmPlausibility, findE1rmOutliers } = await import('./e1rm-plausibility.ts')

function makeSession(id, date, exercises, overrides = {}) {
  return {
    id,
    date,
    day: 'Monday',
    phase: { name: 'Build', intent: 'strength', start_week: 1, end_week: 6 },
    completed: true,
    status: 'completed',
    exercises,
    ...overrides,
  }
}

function squatHistory(kg = 200) {
  return [
    makeSession('h1', '2026-10-01', [{ name: 'Squat', sets: 1, reps: 1, kg, rpe: 10, notes: '', set_statuses: ['completed'] }]),
    makeSession('h2', '2026-10-08', [{ name: 'Squat', sets: 1, reps: 1, kg, rpe: 10, notes: '', set_statuses: ['completed'] }]),
    makeSession('h3', '2026-10-15', [{ name: 'Squat', sets: 1, reps: 1, kg, rpe: 10, notes: '', set_statuses: ['completed'] }]),
  ]
}

test('normal PR (+6%) passes silently', () => {
  const history = squatHistory(200)
  const current = makeSession('c1', '2026-10-20', [
    { name: 'Squat', sets: 1, reps: 1, kg: 212, rpe: 10, notes: '', set_statuses: ['completed'] },
  ])
  assert.deepEqual(checkSessionE1rmPlausibility(current, [...history, current]), [])
})

test('unit typo (+120%) triggers confirmation', () => {
  const history = squatHistory(225)
  const current = makeSession('c1', '2026-10-20', [
    { name: 'Squat', sets: 1, reps: 1, kg: 495, rpe: 10, notes: '', set_statuses: ['completed'] },
  ])
  const outliers = checkSessionE1rmPlausibility(current, [...history, current])
  assert.equal(outliers.length, 1)
  assert.equal(outliers[0].jumpPct, 120)
  assert.equal(outliers[0].impliedE1rmKg, 495)
  assert.equal(outliers[0].referenceMaxKg, 225)
})

test('failed and skipped sets are ignored', () => {
  const history = squatHistory(200)
  const current = makeSession('c1', '2026-10-20', [
    { name: 'Squat', sets: 2, reps: 1, kg: 260, rpe: 10, notes: '', set_statuses: ['failed', 'skipped'] },
  ])
  assert.deepEqual(checkSessionE1rmPlausibility(current, [...history, current]), [])
})

test('no prior baseline passes silently', () => {
  const current = makeSession('c1', '2026-10-20', [
    { name: 'Squat', sets: 1, reps: 1, kg: 495, rpe: 10, notes: '', set_statuses: ['completed'] },
  ])
  assert.deepEqual(checkSessionE1rmPlausibility(current, [current]), [])
})

test('boundary at +15% passes silently and helms vs rts differ as expected', () => {
  assert.deepEqual(
    findE1rmOutliers(
      makeSession('c1', '2026-10-20', [
        { name: 'Bench Press', sets: 1, reps: 1, kg: 103.5, rpe: 9, notes: '', set_statuses: ['completed'] },
      ]),
      { bench: 100 },
      'helms',
    ),
    [],
  )

  const tableCheck = makeSession('c2', '2026-10-20', [
    { name: 'Bench Press', sets: 1, reps: 1, kg: 100, rpe: 6, notes: '', set_statuses: ['completed'] },
  ])
  assert.equal(findE1rmOutliers(tableCheck, { bench: 102 }, 'rts').length, 0)
  assert.equal(findE1rmOutliers(tableCheck, { bench: 102 }, 'helms').length, 1)
})
