import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Phase, Session } from '@powerlifting/types'
import api from '../api/http'
import { updateSessionPlan } from '../api/client'
import { setRequestAthlete, setRequestPerson } from '../api/context'
import {
  buildDesignerCreateSessionPayload,
  buildDesignerSessionPlanPayload,
  createBlankSessionDraft,
  createDraftDayAlternative,
  createDraftExerciseAlternative,
  createDraftFromSession,
  createDraftPlannedExercise,
  executeWeekCopy,
  mergeCoachNotesForAdd,
  mergeDayAlternativesForAdd,
  planWeekCopyOperations,
  resolveSessionTarget,
  sessionPlanSummary,
} from './designerSessionPlan'

const phaseW1: Phase = {
  name: 'Hypertrophy',
  intent: 'Volume',
  start_week: 1,
  end_week: 1,
  block: 'current',
}

const phaseW2: Phase = {
  name: 'Strength',
  intent: 'Intensity',
  start_week: 2,
  end_week: 4,
  block: 'current',
}

function makeRichSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'sess-w1-mon',
    date: '2026-12-07',
    day: 'Monday',
    week: 'W1',
    week_number: 1,
    phase: phaseW1,
    block: 'current',
    status: 'planned',
    completed: false,
    coach_notes: 'Keep top sets crisp',
    session_notes: 'Athlete log note should stay untouched',
    session_rpe: 7.5,
    body_weight_kg: 82.4,
    planned_exercises: [
      {
        id: 'persisted-sq',
        set_ids: ['set-1', 'set-2', 'set-3'],
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 0,
        load_source: 'absolute',
        load_type: 'absolute',
        load_value: 0,
        rpe_target: 8,
        notes: 'Comp belt 4th hole',
        coach_notes: 'Control the descent',
        alternatives: [
          {
            id: 'persisted-pin-sq',
            name: 'Pin squat',
            glossary_id: 'pin-squat',
            sets: 3,
            reps: 3,
            kg: null,
            load_source: 'unresolvable',
            load_type: 'percentage',
            load_value: 0.775,
            rpe_target: null,
            notes: 'Safety pins at hole 5',
            coach_notes: 'Dead stop on pins',
          },
        ],
      },
    ],
    alternatives: [
      {
        id: 'travel-day',
        label: 'Travel day',
        coach_notes: 'Hotel gym option',
        planned_exercises: [
          {
            id: 'persisted-goblet',
            name: 'Goblet squat',
            sets: 3,
            reps: 12,
            kg: 32,
            load_source: 'absolute',
            load_type: 'absolute',
            load_value: 32,
            rpe_target: 8,
            notes: 'Heels elevated',
            coach_notes: 'Stay upright',
            alternatives: [
              {
                id: 'persisted-split',
                name: 'Bulgarian split squat',
                sets: 2,
                reps: 10,
                kg: null,
                load_source: 'rpe',
                load_type: 'rpe',
                load_value: 8,
                rpe_target: 8,
                notes: 'Rear foot on bench',
                coach_notes: 'Slow eccentric',
              },
            ],
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'logged-sq',
        name: 'Squat',
        sets: 1,
        reps: 4,
        kg: 140,
        notes: 'Felt strong',
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
      },
    ],
    ...overrides,
  }
}

test('draft preserves persisted IDs separately from UI keys, numbers, load_type/load_value, unresolved percentages, and ordinary notes', () => {
  const session = makeRichSession()
  const draft = createDraftFromSession(session)

  assert.notEqual(draft.planned_exercises[0].draftKey, 'persisted-sq')
  assert.equal(draft.planned_exercises[0].exercise.id, 'persisted-sq')
  assert.deepEqual(draft.planned_exercises[0].exercise.set_ids, ['set-1', 'set-2', 'set-3'])
  assert.notEqual(draft.planned_exercises[0].alternatives[0].draftKey, 'persisted-pin-sq')
  assert.equal(draft.planned_exercises[0].alternatives[0].alternative.id, 'persisted-pin-sq')
  assert.notEqual(draft.alternatives[0].draftKey, 'travel-day')
  assert.equal(draft.alternatives[0].id, 'travel-day')
  assert.notEqual(draft.alternatives[0].planned_exercises[0].draftKey, 'persisted-goblet')
  assert.equal(draft.alternatives[0].planned_exercises[0].exercise.id, 'persisted-goblet')

  draft.planned_exercises[0].exercise.coach_notes = 'Updated coach cue'

  const payload = buildDesignerSessionPlanPayload(draft, session.id)
  assert.equal('exercises' in payload, false)
  assert.equal('session_notes' in payload, false)
  assert.equal(payload.session_id, 'sess-w1-mon')
  assert.equal(payload.coach_notes, 'Keep top sets crisp')

  const sq = payload.planned_exercises[0]
  assert.equal(sq.id, 'persisted-sq')
  assert.deepEqual(sq.set_ids, ['set-1', 'set-2', 'set-3'])
  assert.equal(sq.kg, 0)
  assert.equal(sq.load_type, 'absolute')
  assert.equal(sq.load_value, 0)
  assert.equal(sq.notes, 'Comp belt 4th hole')
  assert.equal(sq.coach_notes, 'Updated coach cue')

  const pinSq = sq.alternatives?.[0]
  assert.ok(pinSq)
  assert.equal(pinSq.id, 'persisted-pin-sq')
  assert.equal(pinSq.kg, null)
  assert.equal(pinSq.load_source, 'unresolvable')
  assert.equal(pinSq.load_type, 'percentage')
  assert.equal(pinSq.load_value, 0.775)
  assert.equal(pinSq.notes, 'Safety pins at hole 5')
  assert.equal(pinSq.coach_notes, 'Dead stop on pins')

  assert.equal(payload.alternatives?.length, 1)
  assert.deepEqual(Object.keys(payload.alternatives![0]).sort(), [
    'coach_notes',
    'id',
    'label',
    'planned_exercises',
  ])
  assert.equal(payload.alternatives![0].id, 'travel-day')
  assert.equal(payload.alternatives![0].label, 'Travel day')
  assert.equal(payload.alternatives![0].coach_notes, 'Hotel gym option')
  assert.equal(payload.alternatives![0].planned_exercises[0].id, 'persisted-goblet')
  assert.equal(payload.alternatives![0].planned_exercises[0].notes, 'Heels elevated')
  assert.equal(payload.alternatives![0].planned_exercises[0].alternatives?.[0].id, 'persisted-split')
})

test('plan-only save clearing uses empty string and empty arrays without touching athlete log fields', () => {
  const session = makeRichSession()
  const draft = createDraftFromSession(session)

  draft.coach_notes = '   '
  draft.planned_exercises[0].exercise.coach_notes = '  '
  draft.planned_exercises[0].alternatives = []
  draft.alternatives = []

  const payload = buildDesignerSessionPlanPayload(draft, session.id)
  assert.equal(payload.coach_notes, '')
  assert.deepEqual(payload.alternatives, [])
  assert.equal(payload.planned_exercises[0].coach_notes, '')
  assert.deepEqual(payload.planned_exercises[0].alternatives, [])
  assert.equal(payload.planned_exercises[0].notes, 'Comp belt 4th hole')
  assert.equal('exercises' in payload, false)
  assert.equal('session_notes' in payload, false)
})

test('create payload includes plan fields when populated and omits empty optional session plan fields', () => {
  const plainDraft = createBlankSessionDraft('2026-12-08')
  plainDraft.planned_exercises.push(
    createDraftPlannedExercise({ name: 'Bench press', sets: 4, reps: 5, kg: 90 }),
  )
  const plainCreate = buildDesignerCreateSessionPayload({
    draft: plainDraft,
    date: '2026-12-08',
    weekNumber: 1,
    block: 'current',
    phase: phaseW1,
  })
  assert.equal('coach_notes' in plainCreate, false)
  assert.equal('alternatives' in plainCreate, false)
  assert.equal(plainCreate.planned_exercises?.length, 1)
  assert.equal(plainCreate.phase?.name, 'Hypertrophy')
  assert.equal(plainCreate.block, 'current')

  const richDraft = createBlankSessionDraft('2026-12-09')
  richDraft.coach_notes = 'Pause every first rep'
  const ex = createDraftPlannedExercise({
    name: 'Deadlift',
    sets: 3,
    reps: 3,
    kg: 180,
    coach_notes: 'Pull slack out',
  })
  ex.alternatives.push(
    createDraftExerciseAlternative({
      name: 'Deficit deadlift',
      sets: 3,
      reps: 3,
      kg: 160,
      load_source: 'absolute',
      load_type: 'absolute',
      load_value: 160,
      coach_notes: 'Stay over bar',
    }),
  )
  richDraft.planned_exercises.push(ex)
  const dayAlt = createDraftDayAlternative(0)
  dayAlt.label = 'Short day'
  dayAlt.coach_notes = '35 min cap'
  dayAlt.planned_exercises.push(
    createDraftPlannedExercise({ name: 'RDL', sets: 3, reps: 8, kg: 110 }),
  )
  richDraft.alternatives.push(dayAlt)

  const richCreate = buildDesignerCreateSessionPayload({
    draft: richDraft,
    date: '2026-12-09',
    weekNumber: 1,
    block: 'current',
    phase: phaseW1,
  })
  assert.equal(richCreate.coach_notes, 'Pause every first rep')
  assert.equal(richCreate.alternatives?.length, 1)
  assert.equal(richCreate.alternatives![0].label, 'Short day')
  assert.equal(richCreate.alternatives![0].coach_notes, '35 min cap')
  assert.equal(richCreate.alternatives![0].planned_exercises[0].name, 'RDL')
  assert.equal(richCreate.planned_exercises![0].alternatives?.[0].name, 'Deficit deadlift')
})

test('resolveSessionTarget and updateSessionPlan target the exact zero-based same-day index among two sessions on the same date', async () => {
  const earlier = makeRichSession({ id: 'sess-sun', date: '2026-12-06', day: 'Sunday' })
  const morning = makeRichSession({ id: 'sess-am', date: '2026-12-07', day: 'Monday' })
  const evening = makeRichSession({ id: 'sess-pm', date: '2026-12-07', day: 'Monday', coach_notes: 'PM cue' })
  const noIdFirst = makeRichSession({ id: undefined, date: '2026-12-08', day: 'Tuesday' })
  const noIdSecond = makeRichSession({ id: undefined, date: '2026-12-08', day: 'Tuesday' })
  const sessions = [earlier, morning, evening, noIdFirst, noIdSecond]

  assert.deepEqual(resolveSessionTarget(sessions, earlier), {
    sessionArrayIndex: 0,
    sameDayIndex: 0,
    sessionId: 'sess-sun',
  })
  assert.deepEqual(resolveSessionTarget(sessions, morning), {
    sessionArrayIndex: 1,
    sameDayIndex: 0,
    sessionId: 'sess-am',
  })
  assert.deepEqual(resolveSessionTarget(sessions, evening), {
    sessionArrayIndex: 2,
    sameDayIndex: 1,
    sessionId: 'sess-pm',
  })
  assert.deepEqual(resolveSessionTarget(sessions, noIdSecond), {
    sessionArrayIndex: 4,
    sameDayIndex: 1,
  })

  setRequestPerson('person-designer')
  setRequestAthlete('athlete-designer')
  const captured: Array<{ url: string; data: Record<string, unknown> }> = []
  const originalPut = api.put
  ;(api as unknown as { put: typeof api.put }).put = (async (url: string, data?: unknown) => {
    captured.push({ url, data: data as Record<string, unknown> })
    return { data: { data: { success: true }, error: null } }
  }) as typeof api.put

  try {
    const target = resolveSessionTarget(sessions, evening)!
    const draft = createDraftFromSession(evening)
    draft.coach_notes = 'Updated PM cue'
    const payload = buildDesignerSessionPlanPayload(draft, target.sessionId)
    await updateSessionPlan(evening.date, target.sameDayIndex, payload)
  } finally {
    ;(api as unknown as { put: typeof api.put }).put = originalPut
  }

  assert.equal(captured.length, 1)
  assert.equal(captured[0].url, '/programs/current/designer/2026-12-07/1/session-plan')
  assert.equal(captured[0].data.session_id, 'sess-pm')
  assert.equal(captured[0].data.coach_notes, 'Updated PM cue')
  assert.equal('exercises' in captured[0].data, false)
  assert.equal('session_notes' in captured[0].data, false)
})

test('sessionPlanSummary ignores whitespace notes and empty alternatives and detects each feature independently', () => {
  const plain = makeRichSession({
    coach_notes: '   \n\t ',
    alternatives: [],
    planned_exercises: [
      {
        name: 'Squat',
        sets: 3,
        reps: 5,
        kg: 120,
        notes: 'Athlete note',
        coach_notes: '   ',
        alternatives: [],
      },
    ],
  })
  assert.deepEqual(sessionPlanSummary(plain), {
    trimmedSessionCoachNotes: '',
    hasSessionCoachNotes: false,
    hasAnyCoachNotes: false,
    substitutionCount: 0,
    dayAltCount: 0,
    hasFeatures: false,
  })

  const exCoachOnly = makeRichSession({
    coach_notes: '',
    alternatives: [],
    planned_exercises: [{ name: 'Squat', sets: 3, reps: 5, kg: 120, coach_notes: 'Stay tight' }],
  })
  const exCoachSummary = sessionPlanSummary(exCoachOnly)
  assert.equal(exCoachSummary.hasFeatures, true)
  assert.equal(exCoachSummary.hasAnyCoachNotes, true)
  assert.equal(exCoachSummary.hasSessionCoachNotes, false)
  assert.equal(exCoachSummary.substitutionCount, 0)
  assert.equal(exCoachSummary.dayAltCount, 0)

  const subOnly = makeRichSession({
    coach_notes: '',
    alternatives: [],
    planned_exercises: [
      {
        name: 'Squat',
        sets: 3,
        reps: 5,
        kg: 120,
        alternatives: [{ name: 'Front squat', sets: 3, reps: 5, kg: 90 }],
      },
    ],
  })
  const subSummary = sessionPlanSummary(subOnly)
  assert.equal(subSummary.hasFeatures, true)
  assert.equal(subSummary.hasAnyCoachNotes, false)
  assert.equal(subSummary.substitutionCount, 1)
  assert.equal(subSummary.dayAltCount, 0)

  const dayAltOnly = makeRichSession({
    coach_notes: '',
    planned_exercises: [{ name: 'Squat', sets: 3, reps: 5, kg: 120 }],
    alternatives: [
      {
        id: 'alt-1',
        label: 'Short day',
        coach_notes: '',
        planned_exercises: [{ name: 'Goblet squat', sets: 3, reps: 10, kg: 24 }],
      },
    ],
  })
  const dayAltSummary = sessionPlanSummary(dayAltOnly)
  assert.equal(dayAltSummary.hasFeatures, true)
  assert.equal(dayAltSummary.hasAnyCoachNotes, false)
  assert.equal(dayAltSummary.substitutionCount, 0)
  assert.equal(dayAltSummary.dayAltCount, 1)
})

test('week copy create mode preserves plan fields, phase, block, unresolved percentages, and ordinary notes', async () => {
  const src = makeRichSession()
  const operations = planWeekCopyOperations({
    allSessions: [src],
    sourceWeek: 1,
    targetWeek: 2,
    block: 'current',
    targetPhase: phaseW2,
    collisionMode: 'add',
  })

  assert.equal(operations.length, 1)
  assert.equal(operations[0].kind, 'create')
  const createdCalls: Array<Partial<Session> & { date: string }> = []
  const updatedCalls: Array<{ date: string; index: number; payload: unknown }> = []

  const result = await executeWeekCopy(operations, {
    createSession: async (session) => {
      createdCalls.push(session)
    },
    updateSessionPlan: async (date, index, payload) => {
      updatedCalls.push({ date, index, payload })
    },
  })

  assert.deepEqual(result, { created: 1, updated: 0, skippedCompleted: 0 })
  assert.equal(createdCalls.length, 1)
  assert.equal(updatedCalls.length, 0)

  const created = createdCalls[0]
  assert.equal(created.date, '2026-12-14')
  assert.equal(created.day, 'Monday')
  assert.equal(created.week, 'W2')
  assert.equal(created.week_number, 2)
  assert.equal(created.phase?.name, 'Strength')
  assert.equal(created.block, 'current')
  assert.equal(created.coach_notes, 'Keep top sets crisp')
  assert.equal(created.planned_exercises?.[0].notes, 'Comp belt 4th hole')
  assert.equal(created.planned_exercises?.[0].coach_notes, 'Control the descent')
  assert.equal(created.planned_exercises?.[0].alternatives?.[0].load_type, 'percentage')
  assert.equal(created.planned_exercises?.[0].alternatives?.[0].load_value, 0.775)
  assert.equal(created.alternatives?.[0].id, 'travel-day')
  assert.equal(created.alternatives?.[0].coach_notes, 'Hotel gym option')
  assert.equal(created.alternatives?.[0].planned_exercises[0].name, 'Goblet squat')
})

test('week copy overwrite mode replaces plan via updateSessionPlan without touching athlete logs and skips completed sessions', async () => {
  const srcMon = makeRichSession({ id: 'w1-mon', date: '2026-12-07', day: 'Monday' })
  const srcTue = makeRichSession({
    id: 'w1-tue',
    date: '2026-12-08',
    day: 'Tuesday',
    coach_notes: '',
    alternatives: [],
    planned_exercises: [{ name: 'Bench press', sets: 4, reps: 5, kg: 90 }],
  })
  const targetMonCompleted = makeRichSession({
    id: 'w2-mon-done',
    date: '2026-12-14',
    day: 'Monday',
    week: 'W2',
    week_number: 2,
    phase: phaseW2,
    completed: true,
    status: 'completed',
    coach_notes: 'Completed cue must stay',
  })
  const targetTueLogged = makeRichSession({
    id: 'w2-tue-open',
    date: '2026-12-15',
    day: 'Tuesday',
    week: 'W2',
    week_number: 2,
    phase: phaseW2,
    completed: false,
    status: 'logged',
    coach_notes: 'Old cue to clear',
    session_notes: 'Existing athlete log must survive',
    exercises: [
      {
        id: 'logged-bench',
        name: 'Bench press',
        sets: 1,
        reps: 5,
        kg: 85,
        notes: 'Warmup logged',
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
      },
    ],
  })

  const operations = planWeekCopyOperations({
    allSessions: [srcMon, srcTue, targetMonCompleted, targetTueLogged],
    sourceWeek: 1,
    targetWeek: 2,
    block: 'current',
    targetPhase: phaseW2,
    collisionMode: 'overwrite',
  })

  const updatedCalls: Array<{ date: string; index: number; payload: Record<string, unknown> }> = []
  const result = await executeWeekCopy(operations, {
    createSession: async () => {
      throw new Error('should not create')
    },
    updateSessionPlan: async (date, index, payload) => {
      updatedCalls.push({ date, index, payload: payload as unknown as Record<string, unknown> })
    },
  })

  assert.deepEqual(result, { created: 0, updated: 1, skippedCompleted: 1 })
  assert.equal(updatedCalls.length, 1)
  assert.equal(updatedCalls[0].date, '2026-12-15')
  assert.equal(updatedCalls[0].index, 0)
  assert.equal(updatedCalls[0].payload.session_id, 'w2-tue-open')
  assert.equal(updatedCalls[0].payload.coach_notes, '')
  assert.deepEqual(updatedCalls[0].payload.alternatives, [])
  assert.equal('exercises' in updatedCalls[0].payload, false)
  assert.equal('session_notes' in updatedCalls[0].payload, false)
})

test('week copy add mode merges coach notes, alternatives, and exercises without dropping or colliding data and targets two same-day sessions accurately', async () => {
  assert.equal(mergeCoachNotesForAdd('Existing cue', 'Incoming cue'), 'Existing cue\n\nIncoming cue')
  assert.equal(mergeCoachNotesForAdd('Same cue', 'Same cue'), 'Same cue')
  assert.equal(mergeCoachNotesForAdd('  ', 'Incoming cue'), 'Incoming cue')
  assert.equal(mergeCoachNotesForAdd('Existing cue', ''), 'Existing cue')

  const mergedAlts = mergeDayAlternativesForAdd(
    [
      {
        id: 'travel-day',
        label: 'Travel day',
        coach_notes: 'Existing alt note',
        planned_exercises: [{ name: 'DB Squat', sets: 3, reps: 10, kg: 20 }],
      },
    ],
    [
      {
        id: 'travel-day',
        label: 'Travel day',
        coach_notes: 'Incoming alt note',
        planned_exercises: [{ name: 'Goblet squat', sets: 3, reps: 12, kg: 28 }],
      },
      {
        id: 'short-day',
        label: 'Short day',
        coach_notes: 'Quick option',
        planned_exercises: [{ name: 'Split squat', sets: 2, reps: 10, kg: null }],
      },
    ],
  )
  assert.equal(mergedAlts.length, 3)
  assert.equal(mergedAlts[0].id, 'travel-day')
  assert.equal(mergedAlts[0].label, 'Travel day')
  assert.equal(mergedAlts[1].id, 'travel-day-2')
  assert.equal(mergedAlts[1].label, 'Travel day (2)')
  assert.equal(mergedAlts[1].coach_notes, 'Incoming alt note')
  assert.equal(mergedAlts[2].id, 'short-day')
  assert.equal(mergedAlts[2].label, 'Short day')

  const w1Am = makeRichSession({ id: 'w1-am', date: '2026-12-07', coach_notes: 'W1 AM cue' })
  const w1Pm = makeRichSession({ id: 'w1-pm', date: '2026-12-07', coach_notes: 'W1 PM cue' })
  const w2Am = makeRichSession({
    id: 'w2-am',
    date: '2026-12-14',
    week: 'W2',
    week_number: 2,
    phase: phaseW2,
    coach_notes: 'W2 AM cue',
  })
  const w2Pm = makeRichSession({
    id: 'w2-pm',
    date: '2026-12-14',
    week: 'W2',
    week_number: 2,
    phase: phaseW2,
    coach_notes: 'W2 PM cue',
  })

  const operations = planWeekCopyOperations({
    allSessions: [w1Am, w1Pm, w2Am, w2Pm],
    sourceWeek: 1,
    targetWeek: 2,
    block: 'current',
    targetPhase: phaseW2,
    collisionMode: 'add',
  })

  assert.equal(operations.length, 2)
  assert.equal(operations[0].kind, 'update-plan')
  assert.equal(operations[1].kind, 'update-plan')
  if (operations[0].kind === 'update-plan' && operations[1].kind === 'update-plan') {
    assert.equal(operations[0].sameDayIndex, 0)
    assert.equal(operations[0].payload.session_id, 'w2-am')
    assert.equal(operations[0].payload.coach_notes, 'W2 AM cue\n\nW1 AM cue')
    assert.equal(operations[0].payload.planned_exercises.length, 2)
    assert.equal(operations[0].payload.planned_exercises[0].id, 'persisted-sq')
    assert.equal(operations[0].payload.planned_exercises[1].id, 'persisted-sq-2')
    assert.equal(operations[0].payload.alternatives?.length, 2)
    assert.equal(operations[0].payload.alternatives?.[0].id, 'travel-day')
    assert.equal(operations[0].payload.alternatives?.[1].id, 'travel-day-2')

    assert.equal(operations[1].sameDayIndex, 1)
    assert.equal(operations[1].payload.session_id, 'w2-pm')
    assert.equal(operations[1].payload.coach_notes, 'W2 PM cue\n\nW1 PM cue')
    assert.equal('exercises' in operations[1].payload, false)
    assert.equal('session_notes' in operations[1].payload, false)
  }
})
