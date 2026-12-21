import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Session, TemplateSession } from '@powerlifting/types'
import api from '../api/http'
import { updateSessionPlan } from '../api/client'
import { configureDefaultOfflineQueue } from '../api/drafts'
import { createMemoryOfflineStore } from '../api/offlineStore'
import { setRequestAthlete, setRequestPerson } from '../api/context'
import {
  applySessionPlanToLocalSession,
  buildDaySwapPayload,
  buildExerciseSwapPayload,
  cloneTemplateSession,
  matchPlannedExercisesToLogged,
  prepareTemplateSessionForSave,
  sameDaySessionIndex,
  syncUnloggedExercisesWithPlan,
} from './planAlternatives'

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'plan-swap',
    date: '2026-09-14',
    day: 'Monday',
    week: 'W1',
    week_number: 1,
    phase: { name: 'Strength', intent: '', start_week: 1, end_week: 4, block: 'current' },
    status: 'planned',
    completed: false,
    coach_notes: 'Keep the main lifts crisp',
    session_notes: 'Left knee felt good',
    session_rpe: null,
    body_weight_kg: null,
    planned_exercises: [
      {
        id: 'squat',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 140,
        rpe_target: 8,
        load_source: 'percentage',
        notes: 'Athlete setup note',
        coach_notes: 'Brace before descent',
        alternatives: [
          {
            id: 'pause-squat',
            name: 'Pause squat',
            glossary_id: 'pause-squat',
            sets: 2,
            reps: 3,
            kg: 115,
            rpe_target: 7.5,
            load_source: 'absolute',
            notes: 'Beltless ok',
            coach_notes: 'Pause for two counts',
            rep_unit: 'reps',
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
    exercises: [],
    ...overrides,
  }
}

test('template clone and save preparation preserve all exercise alternative fields and day alternatives', () => {
  const original: TemplateSession = {
    id: 'tpl-sess-1',
    week_number: 1,
    day_of_week: 'Monday',
    day_index: 1,
    label: 'W1D1',
    coach_notes: 'Primary day focus',
    exercises: [
      {
        name: 'Squat',
        glossary_id: 'squat',
        sets: 4,
        reps: 5,
        load_type: 'percentage',
        load_value: 0.8,
        rpe_target: 8,
        notes: 'Athlete note',
        coach_notes: 'Control descent',
        rep_unit: 'reps',
        alternatives: [
          {
            name: 'Timed Wall Sit',
            glossary_id: 'wall-sit',
            sets: 3,
            reps: 45,
            load_type: 'duration',
            load_value: null,
            rpe_target: 7,
            notes: 'Bodyweight ok',
            coach_notes: 'Keep lumbar flat',
            rep_mode: undefined,
            rep_unit: 'seconds',
          },
          {
            name: 'Goblet Squat',
            glossary_id: 'goblet-squat',
            sets: 3,
            reps: null,
            load_type: 'rpe',
            load_value: 8.5,
            rpe_target: 8.5,
            notes: 'High rep burner',
            coach_notes: 'Stay upright',
            rep_mode: 'amrap',
            rep_unit: 'reps',
          },
        ],
      },
    ],
    alternatives: [
      {
        id: 'travel-alt',
        label: 'Travel day',
        coach_notes: 'Hotel gym option',
        exercises: [
          {
            name: 'Push-up',
            glossary_id: 'pushup',
            sets: 3,
            reps: null,
            load_type: 'rpe',
            load_value: 8,
            rpe_target: 8,
            notes: 'Athlete pushup note',
            coach_notes: 'Full lockout',
            rep_mode: 'amrap',
            rep_unit: 'reps',
          },
        ],
      },
    ],
  }

  const cloned = cloneTemplateSession(original)
  cloned.exercises[0].alternatives![0].name = 'Mutated'
  assert.equal(original.exercises[0].alternatives![0].name, 'Timed Wall Sit')

  const prepared = prepareTemplateSessionForSave(original)
  assert.equal(prepared.coach_notes, 'Primary day focus')
  assert.equal(prepared.exercises[0].notes, 'Athlete note')
  assert.equal(prepared.exercises[0].coach_notes, 'Control descent')
  assert.deepEqual(prepared.exercises[0].alternatives![0], {
    name: 'Timed Wall Sit',
    glossary_id: 'wall-sit',
    sets: 3,
    reps: 45,
    load_type: 'duration',
    load_value: null,
    rpe_target: 7,
    notes: 'Bodyweight ok',
    coach_notes: 'Keep lumbar flat',
    rep_unit: 'seconds',
  })
  assert.deepEqual(prepared.exercises[0].alternatives![1], {
    name: 'Goblet Squat',
    glossary_id: 'goblet-squat',
    sets: 3,
    reps: null,
    load_type: 'rpe',
    load_value: 8.5,
    rpe_target: 8.5,
    notes: 'High rep burner',
    coach_notes: 'Stay upright',
    rep_mode: 'amrap',
    rep_unit: 'reps',
  })
  assert.equal(prepared.alternatives![0].id, 'travel-alt')
  assert.equal(prepared.alternatives![0].label, 'Travel day')
  assert.equal(prepared.alternatives![0].coach_notes, 'Hotel gym option')
  assert.equal(prepared.alternatives![0].exercises[0].coach_notes, 'Full lockout')
  assert.equal(prepared.alternatives![0].exercises[0].notes, 'Athlete pushup note')
})

test('sameDaySessionIndex returns zero-based index among sessions on the same date', () => {
  const sessions = [
    { id: 's1', date: '2026-09-13' },
    { id: 's2', date: '2026-09-14' },
    { id: 's3', date: '2026-09-14' },
    { id: 's4', date: '2026-09-15' },
  ]
  assert.equal(sameDaySessionIndex(sessions, 0), 0)
  assert.equal(sameDaySessionIndex(sessions, 1), 0)
  assert.equal(sameDaySessionIndex(sessions, 2), 1)
  assert.equal(sameDaySessionIndex(sessions, 3), 0)
})

test('exercise swap replaces full planned_exercises, retains previous option for swap-back, and omits log fields', () => {
  const session = makeSession()
  const swapPayload = buildExerciseSwapPayload(session, 0, 0)
  assert.ok(swapPayload)
  assert.equal('exercises' in swapPayload, false)
  assert.equal('session_notes' in swapPayload, false)
  assert.equal(swapPayload.session_id, 'plan-swap')
  assert.equal(swapPayload.planned_exercises.length, 2)
  assert.equal(swapPayload.planned_exercises[0].name, 'Pause squat')
  assert.equal(swapPayload.planned_exercises[0].kg, 115)
  assert.equal(swapPayload.planned_exercises[0].coach_notes, 'Pause for two counts')
  assert.equal(swapPayload.planned_exercises[0].alternatives?.length, 1)
  assert.equal(swapPayload.planned_exercises[0].alternatives?.[0].name, 'Squat')
  assert.equal(swapPayload.planned_exercises[0].alternatives?.[0].kg, 140)
  assert.equal(swapPayload.planned_exercises[0].alternatives?.[0].coach_notes, 'Brace before descent')

  const afterSwap = applySessionPlanToLocalSession(session, swapPayload, { swappedPlannedIndex: 0 })
  const swapBackPayload = buildExerciseSwapPayload(afterSwap, 0, 0)
  assert.ok(swapBackPayload)
  assert.equal(swapBackPayload.planned_exercises[0].name, 'Squat')
  assert.equal(swapBackPayload.planned_exercises[0].kg, 140)
  assert.equal(swapBackPayload.planned_exercises[0].alternatives?.[0].name, 'Pause squat')
})

test('day swap retains previous option including prior exercise swaps, preserves logged sets and session_notes', () => {
  const loggedSession = makeSession({
    exercises: [
      {
        id: 'logged-squat',
        name: 'Squat',
        sets: 1,
        reps: 3,
        kg: 100,
        notes: 'Knee sleeve felt snug',
        set_ids: ['logged-squat-1'],
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
      },
    ],
  })

  const exerciseSwap = buildExerciseSwapPayload(loggedSession, 0, 0)!
  const afterExSwap = applySessionPlanToLocalSession(loggedSession, exerciseSwap, {
    swappedPlannedIndex: 0,
  })
  assert.equal(afterExSwap.exercises.length, 1)
  assert.equal(afterExSwap.exercises[0].name, 'Squat')
  assert.equal(afterExSwap.exercises[0].kg, 100)
  assert.deepEqual(afterExSwap.exercises[0].set_statuses, ['completed'])
  assert.equal(afterExSwap.session_notes, 'Left knee felt good')

  const daySwap = buildDaySwapPayload(afterExSwap, 0)!
  assert.equal('exercises' in daySwap.payload, false)
  assert.equal('session_notes' in daySwap.payload, false)
  assert.equal(daySwap.payload.coach_notes, 'No rack needed')
  assert.equal(daySwap.payload.planned_exercises[0].name, 'Dumbbell row')
  assert.equal(daySwap.payload.alternatives?.length, 1)
  assert.equal(daySwap.payload.alternatives?.[0].id, 'primary')
  assert.equal(daySwap.payload.alternatives?.[0].coach_notes, 'Keep the main lifts crisp')
  assert.equal(daySwap.payload.alternatives?.[0].planned_exercises[0].name, 'Pause squat')

  const afterDaySwap = applySessionPlanToLocalSession(afterExSwap, daySwap.payload)
  assert.equal(afterDaySwap.exercises.length, 1)
  assert.equal(afterDaySwap.exercises[0].name, 'Squat')
  assert.deepEqual(afterDaySwap.exercises[0].set_statuses, ['completed'])
  assert.equal(afterDaySwap.session_notes, 'Left knee felt good')
  assert.equal(afterDaySwap.coach_notes, 'No rack needed')

  const matched = matchPlannedExercisesToLogged(afterDaySwap.planned_exercises, afterDaySwap.exercises)
  assert.equal(matched.unmatched.length, 1)
  assert.equal(matched.unmatched[0].planned.name, 'Dumbbell row')

  const daySwapBack = buildDaySwapPayload(afterDaySwap, 0, daySwap.nextActiveLabel)!
  assert.equal(daySwapBack.payload.coach_notes, 'Keep the main lifts crisp')
  assert.equal(daySwapBack.payload.planned_exercises[0].name, 'Pause squat')
  assert.equal(daySwapBack.payload.alternatives?.[0].label, 'Travel day')
  assert.equal(daySwapBack.payload.alternatives?.[0].coach_notes, 'No rack needed')
})

test('syncUnloggedExercisesWithPlan aligns unlogged swapped slots on reload without touching logged sets', () => {
  const swappedOnServer = makeSession({
    planned_exercises: [
      {
        id: 'pause-squat',
        name: 'Pause squat',
        glossary_id: 'pause-squat',
        sets: 2,
        reps: 3,
        kg: 115,
        rpe_target: 7.5,
        coach_notes: 'Pause for two counts',
        alternatives: [
          { id: 'squat', name: 'Squat', glossary_id: 'squat', sets: 3, reps: 4, kg: 140, rpe_target: 8, coach_notes: 'Brace before descent' },
        ],
      },
      {
        id: 'tempo-bench',
        name: 'Tempo bench',
        glossary_id: 'tempo-bench',
        sets: 3,
        reps: 4,
        kg: 70,
        rpe_target: 7.5,
        coach_notes: '3-1-0 tempo',
        alternatives: [
          { id: 'bench', name: 'Bench press', glossary_id: 'bench', sets: 4, reps: 5, kg: 75, rpe_target: 8, coach_notes: 'Hold the touch' },
        ],
      },
    ],
    exercises: [
      {
        id: 'logged-squat',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 1,
        reps: 3,
        kg: 100,
        notes: 'Comp belt',
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
      },
      {
        id: 'pending-bench',
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        notes: 'Athlete bench note',
        set_statuses: ['pending', 'pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], [], []],
      },
    ],
  })

  const synced = syncUnloggedExercisesWithPlan(swappedOnServer)
  assert.equal(synced.exercises[0].name, 'Squat')
  assert.equal(synced.exercises[0].kg, 100)
  assert.deepEqual(synced.exercises[0].set_statuses, ['completed'])
  assert.equal(synced.exercises[1].name, 'Tempo bench')
  assert.equal(synced.exercises[1].kg, 70)
  assert.equal(synced.exercises[1].notes, 'Athlete bench note')
})

test('updateSessionPlan sends authenticated PUT to designer/:date/:index/session-plan without log fields', async () => {
  configureDefaultOfflineQueue({
    store: createMemoryOfflineStore(),
    isOnline: () => true,
    dispatch: () => {},
  })
  setRequestPerson('person-1')
  setRequestAthlete('athlete-1')
  const originalAdapter = api.defaults.adapter
  const captured: Array<{ method?: string; url?: string; withCredentials?: boolean; data: Record<string, unknown> }> = []
  api.defaults.adapter = async (config) => {
    captured.push({
      method: config.method,
      url: config.url,
      withCredentials: config.withCredentials,
      data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
    })
    return {
      data: { data: { success: true }, error: null },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  try {
    const session = makeSession()
    const { payload } = buildDaySwapPayload(session, 0)!
    await updateSessionPlan('2026-09-14', 1, payload)
    assert.equal(captured.length, 1)
    assert.equal(captured[0].method, 'put')
    assert.equal(captured[0].url, '/programs/current/designer/2026-09-14/1/session-plan')
    assert.equal(captured[0].withCredentials, true)
    assert.equal('exercises' in captured[0].data, false)
    assert.equal('session_notes' in captured[0].data, false)
    assert.equal(captured[0].data.session_id, 'plan-swap')
    assert.equal(captured[0].data.coach_notes, 'No rack needed')
    assert.ok(Array.isArray(captured[0].data.planned_exercises))
    assert.ok(Array.isArray(captured[0].data.alternatives))
  } finally {
    api.defaults.adapter = originalAdapter
  }
})
