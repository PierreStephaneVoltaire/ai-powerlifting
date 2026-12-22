import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { installRnTestHooks } from '../../lib/test-rn-render.mjs'

installRnTestHooks()

const { sessionDateIndex } = await import('../sessions/api.ts')
const { sessionPlanEndpointPath, sanitizeSessionPlanPatch } = await import('../sessions/session-plan.ts')
const {
  buildDesignerCreateSessionPayload,
  buildDesignerSessionPlanPatch,
  countSessionDayAlternatives,
  countSessionSubstitutions,
  formatDesignerPrescription,
  hasPlannedExerciseFeatures,
  hasSessionPlanFeatures,
  shouldAutoExpandLoadOptions,
  trimmedPlanText,
  visiblePlannedAlternatives,
} = await import('./session-plan-model.ts')

function makeIdGenerator(prefix = 'alt') {
  let count = 0
  return () => {
    count += 1
    return `${prefix}-${count}`
  }
}

test('designer session plan patch preserves ids, notes vs coach_notes, unresolved percentages, and omits athlete fields', () => {
  const input = {
    session_id: 'sess-2026-12-21-b',
    coach_notes: '  Keep bar speed crisp  ',
    planned_exercises: [
      {
        id: 'plan-sq-1',
        glossary_id: 'comp-squat',
        name: ' Competition Squat ',
        sets: 3,
        reps: 4,
        reps_max: 5,
        kg: 160,
        load_source: 'percentage',
        load_type: 'percentage',
        load_value: 0.8,
        rpe_target: 8,
        notes: ' Belt + knee sleeves ',
        coach_notes: ' Control eccentric ',
        set_plan: [{ reps: 4, kg: 160, rpe_target: 8 }],
        set_ids: ['set-1'],
        alternatives: [
          {
            id: 'sub-pause-sq',
            label: 'Back-friendly',
            glossary_id: 'pause-squat',
            name: ' Pause Squat ',
            sets: 2,
            reps: 3,
            kg: null,
            load_source: 'percentage',
            load_type: 'percentage',
            load_value: 0.72,
            rpe_target: 7.5,
            notes: ' Two count in the hole ',
            coach_notes: ' Stay tight at bottom ',
          },
          {
            name: '   ',
            sets: 3,
            reps: 5,
            kg: null,
          },
        ],
      },
    ],
    alternatives: [
      {
        id: 'day-travel',
        label: ' Travel / Dumbbell Day ',
        coach_notes: ' No rack needed ',
        planned_exercises: [
          {
            id: 'plan-bss',
            name: 'Bulgarian Split Squat',
            sets: 3,
            reps: 8,
            kg: null,
            load_type: 'percentage',
            load_value: 0.65,
            rpe_target: 8,
            notes: 'Per leg',
            coach_notes: 'Control knee travel',
            alternatives: [
              {
                id: 'sub-goblet',
                name: 'Goblet Squat',
                sets: 3,
                reps: 12,
                kg: 24,
                load_type: 'absolute',
                load_value: 24,
                coach_notes: 'Upright torso',
              },
            ],
          },
        ],
      },
    ],
  }

  const patch = buildDesignerSessionPlanPatch(input, makeIdGenerator())

  assert.deepEqual(Object.keys(patch).sort(), ['alternatives', 'coach_notes', 'planned_exercises', 'session_id'])
  assert.equal('session_notes' in patch, false)
  assert.equal('exercises' in patch, false)
  assert.equal(patch.session_id, 'sess-2026-12-21-b')
  assert.equal(patch.coach_notes, 'Keep bar speed crisp')

  const [sq] = patch.planned_exercises
  assert.equal(sq.id, 'plan-sq-1')
  assert.equal(sq.glossary_id, 'comp-squat')
  assert.equal(sq.name, 'Competition Squat')
  assert.equal(sq.reps_max, 5)
  assert.equal(sq.kg, 160)
  assert.equal(sq.load_type, 'percentage')
  assert.equal(sq.load_value, 0.8)
  assert.equal(sq.notes, 'Belt + knee sleeves')
  assert.equal(sq.coach_notes, 'Control eccentric')
  assert.deepEqual(sq.set_plan, [{ reps: 4, kg: 160, rpe_target: 8 }])
  assert.deepEqual(sq.set_ids, ['set-1'])

  assert.equal(sq.alternatives?.length, 1)
  const [sub] = sq.alternatives
  assert.equal(sub.id, 'sub-pause-sq')
  assert.equal(sub.label, 'Back-friendly')
  assert.equal(sub.name, 'Pause Squat')
  assert.equal(sub.kg, null)
  assert.equal(sub.load_type, 'percentage')
  assert.equal(sub.load_value, 0.72)
  assert.equal(sub.rpe_target, 7.5)
  assert.equal(sub.notes, 'Two count in the hole')
  assert.equal(sub.coach_notes, 'Stay tight at bottom')

  assert.equal(patch.alternatives?.length, 1)
  const [dayAlt] = patch.alternatives
  assert.deepEqual(Object.keys(dayAlt).sort(), ['coach_notes', 'id', 'label', 'planned_exercises'])
  assert.equal(dayAlt.id, 'day-travel')
  assert.equal(dayAlt.label, 'Travel / Dumbbell Day')
  assert.equal(dayAlt.coach_notes, 'No rack needed')
  assert.equal(dayAlt.planned_exercises.length, 1)
  assert.equal(dayAlt.planned_exercises[0].load_type, 'percentage')
  assert.equal(dayAlt.planned_exercises[0].load_value, 0.65)
  assert.equal(dayAlt.planned_exercises[0].kg, null)
  assert.equal(dayAlt.planned_exercises[0].alternatives?.[0]?.name, 'Goblet Squat')
})

test('clearing session coach_notes, alternatives, and planned exercises emits explicit empty values', () => {
  const cleared = buildDesignerSessionPlanPatch(
    {
      session_id: 'sess-1',
      coach_notes: '   ',
      planned_exercises: [],
      alternatives: [],
    },
    makeIdGenerator(),
  )
  assert.deepEqual(cleared, {
    planned_exercises: [],
    coach_notes: '',
    alternatives: [],
    session_id: 'sess-1',
  })

  const clearedExercise = buildDesignerSessionPlanPatch(
    {
      session_id: 'sess-1',
      coach_notes: '',
      planned_exercises: [
        {
          id: 'plan-1',
          name: 'Bench Press',
          sets: 4,
          reps: 5,
          kg: 100,
          notes: 'Competition grip',
          coach_notes: '   ',
          alternatives: [],
        },
      ],
      alternatives: [],
    },
    makeIdGenerator(),
  )
  assert.equal(clearedExercise.coach_notes, '')
  assert.deepEqual(clearedExercise.alternatives, [])
  assert.equal(clearedExercise.planned_exercises[0].notes, 'Competition grip')
  assert.equal(clearedExercise.planned_exercises[0].coach_notes, '')
  assert.equal(clearedExercise.planned_exercises[0].alternatives, undefined)
})

test('create session payload retains plan fields when populated and omits optional plan keys when plain', () => {
  const populated = buildDesignerCreateSessionPayload(
    {
      date: '2026-12-23',
      day: 'Wednesday',
      week: 'W2',
      week_number: 2,
      block: 'current',
      coach_notes: 'Prioritize pause quality',
      planned_exercises: [
        {
          name: 'Bench Press',
          sets: 4,
          reps: 4,
          kg: 105,
          coach_notes: 'Full pause on chest',
          alternatives: [
            { name: 'Spoto Press', sets: 3, reps: 5, kg: null, load_type: 'percentage', load_value: 0.75 },
          ],
        },
      ],
      alternatives: [
        {
          id: '',
          label: 'Dumbbell Day',
          coach_notes: 'Joint-friendly option',
          planned_exercises: [{ name: 'DB Bench Press', sets: 3, reps: 10, kg: 32 }],
        },
      ],
    },
    makeIdGenerator('alt'),
  )

  assert.equal(populated.coach_notes, 'Prioritize pause quality')
  assert.equal(populated.alternatives?.length, 1)
  assert.equal(populated.alternatives?.[0]?.id, 'alt-1')
  assert.equal(populated.alternatives?.[0]?.label, 'Dumbbell Day')
  assert.equal(populated.alternatives?.[0]?.planned_exercises?.length, 1)
  assert.equal(populated.planned_exercises?.[0]?.alternatives?.[0]?.load_value, 0.75)

  const plain = buildDesignerCreateSessionPayload(
    {
      date: '2026-12-24',
      day: 'Thursday',
      week: 'W2',
      week_number: 2,
      block: 'current',
      coach_notes: '   ',
      planned_exercises: [{ name: 'Deadlift', sets: 3, reps: 3, kg: 180 }],
      alternatives: [],
    },
    makeIdGenerator('alt'),
  )
  assert.equal('coach_notes' in plain, false)
  assert.equal('alternatives' in plain, false)
  assert.deepEqual(plain.exercises, [])
  assert.equal(plain.session_notes, '')
})

test('HTTP round-trip targets same-date index, preserves athlete log fields, and supports clearing', async () => {
  const storedSessions = [
    {
      id: 'sess-am',
      date: '2026-12-21',
      day: 'Monday',
      week: 'W1',
      week_number: 1,
      block: 'current',
      status: 'logged',
      completed: false,
      session_notes: 'AM mobility felt fine',
      exercises: [{ id: 'am-ex', name: 'Row', sets: 2, reps: 10, kg: 40, set_statuses: ['completed', 'completed'] }],
      planned_exercises: [{ id: 'am-p', name: 'Row', sets: 2, reps: 10, kg: 40 }],
      coach_notes: '',
      alternatives: [],
    },
    {
      id: 'sess-pm',
      date: '2026-12-21',
      day: 'Monday',
      week: 'W1',
      week_number: 1,
      block: 'current',
      status: 'logged',
      completed: false,
      session_notes: 'Left hip felt great today',
      session_rpe: 8,
      body_weight_kg: 82.5,
      exercises: [
        {
          id: 'logged-sq',
          name: 'Competition Squat',
          sets: 1,
          reps: 4,
          kg: 160,
          notes: 'Athlete setup note',
          set_statuses: ['completed'],
          sets_data: [{ reps: 4, kg: 160, rpe: 8 }],
        },
      ],
      planned_exercises: [
        { id: 'plan-sq', name: 'Competition Squat', sets: 3, reps: 4, kg: 160, notes: 'Belt on top sets' },
      ],
      coach_notes: '',
      alternatives: [],
    },
  ]

  const receivedRequests = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += String(chunk)
    const body = raw ? JSON.parse(raw) : undefined
    receivedRequests.push({ method: req.method, url: req.url, body })

    if (req.method === 'GET' && req.url === '/api/programs/current') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: { sessions: storedSessions }, error: null }))
      return
    }

    const match = /^\/api\/programs\/current\/designer\/([^/]+)\/(\d+)\/session-plan$/.exec(req.url ?? '')
    if (req.method === 'PUT' && match) {
      const date = decodeURIComponent(match[1])
      const index = Number(match[2])
      const dated = storedSessions.filter(item => item.date === date)
      const target = body.session_id
        ? dated.find(item => item.id === body.session_id)
        : dated[index]
      if (!target) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: null, error: 'not found' }))
        return
      }
      target.planned_exercises = body.planned_exercises
      if ('coach_notes' in body) target.coach_notes = body.coach_notes
      if ('alternatives' in body) target.alternatives = body.alternatives
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: { success: true }, error: null }))
      return
    }

    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ data: null, error: 'not found' }))
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    const pmSession = storedSessions[1]
    const dateIdx = sessionDateIndex(storedSessions, pmSession)
    assert.equal(dateIdx, 1)

    const editPatch = buildDesignerSessionPlanPatch(
      {
        session_id: pmSession.id,
        coach_notes: 'Brace 360 and drive out of the bottom',
        planned_exercises: [
          {
            ...pmSession.planned_exercises[0],
            coach_notes: 'Smooth tempo down',
            alternatives: [
              {
                id: 'sub-pause',
                name: 'Pause Squat',
                sets: 2,
                reps: 3,
                kg: null,
                load_type: 'percentage',
                load_value: 0.75,
                coach_notes: '2s pause',
              },
            ],
          },
        ],
        alternatives: [
          {
            id: 'alt-travel',
            label: 'Travel Day',
            coach_notes: 'Hotel gym option',
            planned_exercises: [{ name: 'Goblet Squat', sets: 3, reps: 12, kg: 28, coach_notes: 'Controlled' }],
          },
        ],
      },
      makeIdGenerator(),
    )

    const putRes = await fetch(`http://127.0.0.1:${port}/api${sessionPlanEndpointPath(pmSession.date, dateIdx)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(editPatch)),
    })
    assert.equal(putRes.status, 200)

    const reloaded1 = (await (await fetch(`http://127.0.0.1:${port}/api/programs/current`)).json()).data.sessions[1]
    assert.equal(reloaded1.session_notes, 'Left hip felt great today')
    assert.equal(reloaded1.session_rpe, 8)
    assert.equal(reloaded1.body_weight_kg, 82.5)
    assert.equal(reloaded1.exercises.length, 1)
    assert.equal(reloaded1.exercises[0].set_statuses[0], 'completed')
    assert.equal(reloaded1.coach_notes, 'Brace 360 and drive out of the bottom')
    assert.equal(reloaded1.planned_exercises[0].notes, 'Belt on top sets')
    assert.equal(reloaded1.planned_exercises[0].coach_notes, 'Smooth tempo down')
    assert.equal(reloaded1.planned_exercises[0].alternatives[0].load_value, 0.75)
    assert.equal(reloaded1.alternatives[0].label, 'Travel Day')

    const clearPatch = buildDesignerSessionPlanPatch(
      {
        session_id: pmSession.id,
        coach_notes: '',
        planned_exercises: [{ id: 'plan-sq', name: 'Competition Squat', sets: 3, reps: 4, kg: 160, notes: 'Belt on top sets', coach_notes: '', alternatives: [] }],
        alternatives: [],
      },
      makeIdGenerator(),
    )

    const clearRes = await fetch(`http://127.0.0.1:${port}/api${sessionPlanEndpointPath(pmSession.date, dateIdx)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(clearPatch)),
    })
    assert.equal(clearRes.status, 200)

    const reloaded2 = (await (await fetch(`http://127.0.0.1:${port}/api/programs/current`)).json()).data.sessions[1]
    assert.equal(reloaded2.coach_notes, '')
    assert.deepEqual(reloaded2.alternatives, [])
    assert.equal(reloaded2.planned_exercises[0].coach_notes, '')
    assert.equal(reloaded2.planned_exercises[0].alternatives, undefined)
    assert.equal(reloaded2.planned_exercises[0].notes, 'Belt on top sets')
    assert.equal(reloaded2.session_notes, 'Left hip felt great today')
    assert.equal(reloaded2.exercises[0].set_statuses[0], 'completed')

    const putRequests = receivedRequests.filter(req => req.method === 'PUT')
    assert.equal(putRequests.length, 2)
    assert.equal(putRequests[0].url, '/api/programs/current/designer/2026-12-21/1/session-plan')
    assert.equal('session_notes' in putRequests[0].body, false)
    assert.equal('exercises' in putRequests[0].body, false)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})

test('plain plan guards and prescription formatter handle blank notes, empty alternatives, and unresolved percentages', () => {
  assert.equal(trimmedPlanText('  \n\t '), '')
  assert.deepEqual(visiblePlannedAlternatives([{ name: '  ', sets: 3, reps: 5, kg: null }]), [])

  const plainSession = {
    coach_notes: '  \n ',
    planned_exercises: [
      { name: 'Deadlift', sets: 3, reps: 3, kg: 183.7, coach_notes: '   ', alternatives: [] },
      { name: 'Lunges', sets: 2, reps: 10, kg: null },
    ],
    alternatives: [],
  }
  assert.equal(hasSessionPlanFeatures(plainSession), false)
  assert.equal(hasPlannedExerciseFeatures(plainSession.planned_exercises[0]), false)
  assert.equal(countSessionSubstitutions(plainSession), 0)
  assert.equal(countSessionDayAlternatives(plainSession), 0)

  assert.equal(formatDesignerPrescription({ name: 'Deadlift', sets: 3, reps: 3, kg: 183.7 }, 'kg'), '3 x 3 @ 183.7 kg')
  assert.equal(formatDesignerPrescription({ name: 'Lunges', sets: 2, reps: 10, kg: null }, 'kg'), '2 x 10')
  assert.equal(
    formatDesignerPrescription(
      { name: 'Pause Squat', sets: 2, reps: 3, kg: null, load_type: 'percentage', load_value: 0.75, rpe_target: 7.5 },
      'kg',
    ),
    '2 x 3 @ 75% · RPE 7.5',
  )
  assert.equal(
    shouldAutoExpandLoadOptions({ name: 'Squat', sets: 3, reps: 5, kg: 140 }),
    false,
  )
  assert.equal(
    shouldAutoExpandLoadOptions({ name: 'Pause Squat', sets: 2, reps: 3, kg: null, load_type: 'percentage', load_value: 0.75 }),
    true,
  )
})
