import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import { isQueueableMutation, mutationFingerprint } from './offline-rules.ts'
import {
  buildDaySwapPlan,
  buildExerciseSwapPlan,
  extractSessionMutationDate,
  formatPlannedPrescription,
  hasLoggedExerciseWork,
  initialActiveDayMeta,
  matchPlannedExercises,
  plannedExerciseToLoggedExercise,
  sanitizeSessionPlanPatch,
  sessionPlanEndpointPath,
} from './session-plan.ts'

function createFixtureSession() {
  return {
    id: 'plan-swap',
    date: '2026-12-21',
    day: 'Monday',
    week: 'W1',
    week_number: 1,
    phase: { name: 'Strength', intent: 'Heavy triples', start_week: 1, end_week: 4 },
    status: 'logged',
    completed: false,
    session_notes: 'Left knee felt good',
    session_rpe: null,
    body_weight_kg: 82.5,
    coach_notes: 'Keep the main lifts crisp',
    exercises: [
      {
        id: 'logged-squat',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 1,
        reps: 3,
        kg: 100,
        notes: 'Warmup felt snappy',
        set_ids: ['logged-squat-1'],
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
        sets_data: [{ reps: 3, kg: 100, rpe: 6.5 }],
      },
    ],
    planned_exercises: [
      {
        id: 'squat',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 140,
        rpe_target: 8,
        coach_notes: 'Brace before descent',
        notes: 'Belt on top sets',
        alternatives: [
          {
            id: 'pause-squat',
            name: 'Pause squat',
            glossary_id: 'pause-squat',
            sets: 2,
            reps: 3,
            kg: 115,
            rpe_target: 7.5,
            coach_notes: 'Pause for two counts',
            notes: 'No bounce',
          },
        ],
      },
      {
        id: 'bench',
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        rpe_target: 8,
        coach_notes: 'Hold the touch',
      },
    ],
    alternatives: [
      {
        id: 'travel',
        label: 'Travel day',
        coach_notes: 'No rack needed',
        planned_exercises: [
          {
            id: 'db-row',
            name: 'Dumbbell row',
            sets: 3,
            reps: 10,
            kg: 25,
            rpe_target: 8,
            coach_notes: 'Control the lowering',
            alternatives: [
              {
                id: 'band-row',
                name: 'Band row',
                sets: 2,
                reps: 15,
                kg: null,
                rpe_target: 7,
                coach_notes: 'Keep tension',
              },
            ],
          },
        ],
      },
    ],
  }
}

test('exercise swap retains previous option for swap-back and omits logged exercises and session_notes', () => {
  const session = createFixtureSession()
  const swapped = buildExerciseSwapPlan(session, 0, 0)
  assert.ok(swapped)

  assert.equal('exercises' in swapped.patch, false)
  assert.equal('session_notes' in swapped.patch, false)
  assert.equal('coach_notes' in swapped.patch, false)
  assert.equal('alternatives' in swapped.patch, false)
  assert.equal(swapped.patch.session_id, 'plan-swap')
  assert.equal(swapped.patch.planned_exercises[0].name, 'Pause squat')
  assert.equal(swapped.patch.planned_exercises[0].kg, 115)
  assert.equal(swapped.patch.planned_exercises[0].coach_notes, 'Pause for two counts')
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.length, 1)
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.[0].name, 'Squat')
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.[0].kg, 140)
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.[0].coach_notes, 'Brace before descent')
  assert.equal(swapped.patch.planned_exercises[1].name, 'Bench press')

  assert.deepEqual(swapped.nextSession.exercises, session.exercises)
  assert.equal(swapped.nextSession.session_notes, 'Left knee felt good')

  const swappedBack = buildExerciseSwapPlan(swapped.nextSession, 0, 0)
  assert.ok(swappedBack)
  assert.equal(swappedBack.patch.planned_exercises[0].name, 'Squat')
  assert.equal(swappedBack.patch.planned_exercises[0].kg, 140)
  assert.equal(swappedBack.patch.planned_exercises[0].alternatives?.[0].name, 'Pause squat')
  assert.deepEqual(swappedBack.nextSession.exercises, session.exercises)
  assert.equal(swappedBack.nextSession.session_notes, 'Left knee felt good')
})

test('day swap retains previous workout including prior exercise swap, swaps back, and preserves logged sets', () => {
  const session = createFixtureSession()
  const afterExerciseSwap = buildExerciseSwapPlan(session, 0, 0)
  assert.ok(afterExerciseSwap)

  const initialMeta = initialActiveDayMeta(afterExerciseSwap.nextSession, 'Primary workout')
  assert.deepEqual(initialMeta, { id: 'primary', label: 'Primary workout' })

  const daySwapped = buildDaySwapPlan(afterExerciseSwap.nextSession, 0, initialMeta)
  assert.ok(daySwapped)
  assert.equal('exercises' in daySwapped.patch, false)
  assert.equal('session_notes' in daySwapped.patch, false)
  assert.equal(daySwapped.patch.session_id, 'plan-swap')
  assert.equal(daySwapped.patch.coach_notes, 'No rack needed')
  assert.equal(daySwapped.patch.planned_exercises[0].name, 'Dumbbell row')
  assert.equal(daySwapped.patch.alternatives?.length, 1)
  assert.equal(daySwapped.patch.alternatives?.[0].id, 'primary')
  assert.equal(daySwapped.patch.alternatives?.[0].label, 'Primary workout')
  assert.equal(daySwapped.patch.alternatives?.[0].coach_notes, 'Keep the main lifts crisp')
  assert.equal(daySwapped.patch.alternatives?.[0].planned_exercises[0].name, 'Pause squat')
  assert.deepEqual(daySwapped.nextActiveDayMeta, { id: 'travel', label: 'Travel day' })
  assert.deepEqual(daySwapped.nextSession.exercises, session.exercises)
  assert.equal(daySwapped.nextSession.session_notes, 'Left knee felt good')

  const reloadedMeta = initialActiveDayMeta(daySwapped.nextSession, 'Primary workout')
  assert.deepEqual(reloadedMeta, { id: 'current', label: 'Current workout' })

  const daySwappedBack = buildDaySwapPlan(daySwapped.nextSession, 0, daySwapped.nextActiveDayMeta)
  assert.ok(daySwappedBack)
  assert.equal(daySwappedBack.patch.coach_notes, 'Keep the main lifts crisp')
  assert.equal(daySwappedBack.patch.planned_exercises[0].name, 'Pause squat')
  assert.equal(daySwappedBack.patch.alternatives?.[0].id, 'travel')
  assert.equal(daySwappedBack.patch.alternatives?.[0].label, 'Travel day')
  assert.deepEqual(daySwappedBack.nextSession.exercises, session.exercises)
  assert.equal(daySwappedBack.nextSession.session_notes, 'Left knee felt good')
})

test('plan matching, prescription formatting, and logged-work detection keep coach cues distinct', () => {
  const session = createFixtureSession()
  const matched = matchPlannedExercises(session.exercises, session.planned_exercises)
  assert.deepEqual(matched.matchedPlannedByExerciseIndex, [0])
  assert.deepEqual(matched.unmatchedPlannedIndices, [1])
  assert.equal(hasLoggedExerciseWork(session, true), true)

  const loggedFromPlan = plannedExerciseToLoggedExercise(session.planned_exercises[0], 'new-ex')
  assert.equal(loggedFromPlan.notes, 'Belt on top sets')
  assert.equal(loggedFromPlan.sets, 3)
  assert.equal(loggedFromPlan.kg, 140)
  assert.equal(formatPlannedPrescription(session.planned_exercises[0], 'kg'), '3 × 4 · 140 kg · RPE 8')
})

test('session-plan endpoint path, sanitization, offline queueing, and HTTP round-trip preserve logged sets', async () => {
  const path = sessionPlanEndpointPath('2026-12-21', 1)
  assert.equal(path, '/programs/current/designer/2026-12-21/1/session-plan')
  assert.equal(extractSessionMutationDate(path), '2026-12-21')

  const session = createFixtureSession()
  const swapped = buildExerciseSwapPlan(session, 0, 0)
  assert.ok(swapped)
  const polluted = {
    ...swapped.patch,
    exercises: session.exercises,
    session_notes: 'Should be stripped',
  }
  const sanitized = sanitizeSessionPlanPatch(polluted)
  assert.equal('exercises' in sanitized, false)
  assert.equal('session_notes' in sanitized, false)

  assert.equal(isQueueableMutation('PUT', path, sanitized), true)
  const withoutId = { ...sanitized }
  delete withoutId.session_id
  assert.equal(isQueueableMutation('PUT', path, withoutId), false)
  assert.equal(
    mutationFingerprint('PUT', path, sanitized),
    mutationFingerprint('put', path, {
      session_id: sanitized.session_id,
      planned_exercises: sanitized.planned_exercises,
    }),
  )

  let stored = createFixtureSession()
  const requests = []
  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const url = req.url ?? ''
      if (req.method === 'GET' && url === '/api/programs/current') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: { sessions: [stored] }, error: null }))
        return
      }
      if (req.method === 'PUT' && url === `/api${sessionPlanEndpointPath(stored.date, 0)}`) {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        requests.push({ url, method: req.method, body })
        assert.equal('exercises' in body, false)
        assert.equal('session_notes' in body, false)
        stored = {
          ...stored,
          planned_exercises: body.planned_exercises,
          ...(body.coach_notes !== undefined ? { coach_notes: body.coach_notes } : {}),
          ...(body.alternatives !== undefined ? { alternatives: body.alternatives } : {}),
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: { success: true }, error: null }))
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const base = `http://127.0.0.1:${port}/api`

    const exSwap = buildExerciseSwapPlan(stored, 0, 0)
    const res1 = await fetch(`${base}${sessionPlanEndpointPath(stored.date, 0)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(exSwap.patch)),
    })
    assert.equal(res1.status, 200)

    const reload1 = await (await fetch(`${base}/programs/current`)).json()
    assert.equal(reload1.data.sessions[0].planned_exercises[0].name, 'Pause squat')
    assert.equal(reload1.data.sessions[0].exercises[0].set_statuses[0], 'completed')
    assert.equal(reload1.data.sessions[0].session_notes, 'Left knee felt good')

    const daySwap = buildDaySwapPlan(reload1.data.sessions[0], 0, initialActiveDayMeta(reload1.data.sessions[0]))
    const res2 = await fetch(`${base}${sessionPlanEndpointPath(stored.date, 0)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(daySwap.patch)),
    })
    assert.equal(res2.status, 200)

    const reload2 = await (await fetch(`${base}/programs/current`)).json()
    assert.equal(reload2.data.sessions[0].coach_notes, 'No rack needed')
    assert.equal(reload2.data.sessions[0].planned_exercises[0].name, 'Dumbbell row')
    assert.equal(reload2.data.sessions[0].alternatives[0].planned_exercises[0].name, 'Pause squat')
    assert.equal(reload2.data.sessions[0].exercises[0].kg, 100)
    assert.equal(reload2.data.sessions[0].session_notes, 'Left knee felt good')

    const dayBack = buildDaySwapPlan(reload2.data.sessions[0], 0, daySwap.nextActiveDayMeta)
    const res3 = await fetch(`${base}${sessionPlanEndpointPath(stored.date, 0)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(dayBack.patch)),
    })
    assert.equal(res3.status, 200)

    const reload3 = await (await fetch(`${base}/programs/current`)).json()
    assert.equal(reload3.data.sessions[0].coach_notes, 'Keep the main lifts crisp')
    assert.equal(reload3.data.sessions[0].planned_exercises[0].name, 'Pause squat')
    assert.equal(reload3.data.sessions[0].alternatives[0].label, 'Travel day')
    assert.equal(reload3.data.sessions[0].exercises[0].set_statuses[0], 'completed')
    assert.equal(reload3.data.sessions[0].session_notes, 'Left knee felt good')
    assert.equal(requests.length, 3)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(() => resolve()))
  }
})
