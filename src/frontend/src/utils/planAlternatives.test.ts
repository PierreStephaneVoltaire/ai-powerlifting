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
  clonePlannedExercise,
  clonePlannedExerciseAlternative,
  cloneTemplateSession,
  hasNonEmptyText,
  matchPlannedExercisesToLogged,
  prepareTemplateSessionForSave,
  previewSessionHasFeatures,
  sameDaySessionIndex,
  selectVisibleUnmatchedPlanned,
  syncUnloggedExercisesWithPlan,
  templateExerciseHasFeatures,
  templateSessionHasFeatures,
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

test('syncUnloggedExercisesWithPlan hydrates only when exercises is empty and preserves saved pending edits, manual exercises, IDs, and notes', () => {
  const emptySession = makeSession({ exercises: [] })
  const hydrated = syncUnloggedExercisesWithPlan(emptySession)
  assert.equal(hydrated.exercises.length, 2)
  assert.equal(hydrated.exercises[0].name, 'Squat')
  assert.equal(hydrated.exercises[1].name, 'Bench press')

  const savedPendingSession = makeSession({
    exercises: [
      {
        id: 'saved-squat-id',
        set_ids: ['sq-set-1', 'sq-set-2', 'sq-set-3'],
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 147.5,
        sets_data: [
          { reps: 4, kg: 147.5, rpe: null },
          { reps: 4, kg: 150, rpe: null },
          { reps: 4, kg: 147.5, rpe: null },
        ],
        notes: 'Working up slightly heavier',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
      {
        id: 'saved-bench-id',
        set_ids: ['bp-set-1', 'bp-set-2', 'bp-set-3', 'bp-set-4'],
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        notes: 'Pinky on ring',
        set_statuses: ['pending', 'pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], [], []],
      },
      {
        id: 'manual-curl-id',
        name: 'Hammer curl',
        sets: 3,
        reps: 12,
        kg: 16,
        notes: 'Elbow health',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
    ],
  })

  const synced = syncUnloggedExercisesWithPlan(savedPendingSession)
  assert.equal(synced.exercises.length, 3)
  assert.equal(synced.exercises[0].id, 'saved-squat-id')
  assert.deepEqual(synced.exercises[0].set_ids, ['sq-set-1', 'sq-set-2', 'sq-set-3'])
  assert.equal(synced.exercises[0].kg, 147.5)
  assert.equal(synced.exercises[0].sets_data?.[1].kg, 150)
  assert.equal(synced.exercises[0].notes, 'Working up slightly heavier')
  assert.equal(synced.exercises[1].id, 'saved-bench-id')
  assert.deepEqual(synced.exercises[1].set_ids, ['bp-set-1', 'bp-set-2', 'bp-set-3', 'bp-set-4'])
  assert.equal(synced.exercises[1].notes, 'Pinky on ring')
  assert.equal(synced.exercises[2].id, 'manual-curl-id')
  assert.equal(synced.exercises[2].name, 'Hammer curl')
  assert.equal(synced.exercises[2].kg, 16)
  assert.equal(synced.exercises[2].notes, 'Elbow health')
})

test('syncUnloggedExercisesWithPlan on reload replaces only untouched swapped slots and preserves edited pending rows and manual exercises', () => {
  const reloadedAfterSwaps = makeSession({
    planned_exercises: [
      {
        id: 'pause-squat',
        name: 'Pause squat',
        glossary_id: 'pause-squat',
        sets: 2,
        reps: 3,
        kg: 115,
        rpe_target: 7.5,
        notes: 'Beltless ok',
        coach_notes: 'Pause for two counts',
        alternatives: [
          {
            id: 'squat',
            name: 'Squat',
            glossary_id: 'squat',
            sets: 3,
            reps: 4,
            kg: 140,
            rpe_target: 8,
            notes: 'Athlete setup note',
            coach_notes: 'Brace before descent',
          },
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
        notes: 'Smooth eccentric',
        coach_notes: '3-1-0 tempo',
        alternatives: [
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
      },
    ],
    exercises: [
      {
        id: 'manual-warmup-id',
        name: 'Face pull',
        sets: 2,
        reps: 15,
        kg: 20,
        notes: 'Shoulder prep',
        set_statuses: ['pending', 'pending'],
        failed_set_reasons: [[], []],
      },
      {
        id: 'edited-squat-id',
        set_ids: ['ed-sq-1', 'ed-sq-2', 'ed-sq-3'],
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 140,
        sets_data: [
          { reps: 4, kg: 140, rpe: null },
          { reps: 4, kg: 145, rpe: null },
          { reps: 4, kg: 140, rpe: null },
        ],
        notes: 'Edited second set',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
      {
        id: 'untouched-bench-id',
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

  const synced = syncUnloggedExercisesWithPlan(reloadedAfterSwaps)
  assert.equal(synced.exercises.length, 3)
  assert.equal(synced.exercises[0].id, 'manual-warmup-id')
  assert.equal(synced.exercises[0].name, 'Face pull')
  assert.equal(synced.exercises[1].id, 'edited-squat-id')
  assert.deepEqual(synced.exercises[1].set_ids, ['ed-sq-1', 'ed-sq-2', 'ed-sq-3'])
  assert.equal(synced.exercises[1].name, 'Squat')
  assert.equal(synced.exercises[1].sets_data?.[1].kg, 145)
  assert.equal(synced.exercises[1].notes, 'Edited second set')
  assert.equal(synced.exercises[2].name, 'Tempo bench')
  assert.equal(synced.exercises[2].kg, 70)
  assert.equal(synced.exercises[2].notes, 'Athlete bench note')
})

test('syncUnloggedExercisesWithPlan on reload after day swap replaces only untouched retained-day workouts and preserves edited or manual rows', () => {
  const baseSession = makeSession()
  const { payload: daySwapPayload } = buildDaySwapPayload(baseSession, 0)!

  const untouchedServerReload = makeSession({
    planned_exercises: daySwapPayload.planned_exercises,
    coach_notes: daySwapPayload.coach_notes,
    alternatives: daySwapPayload.alternatives,
    exercises: [
      {
        id: 'orig-sq',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 140,
        notes: 'Athlete setup note',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
      {
        id: 'orig-bp',
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        notes: '',
        set_statuses: ['pending', 'pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], [], []],
      },
    ],
  })

  const syncedUntouched = syncUnloggedExercisesWithPlan(untouchedServerReload)
  assert.equal(syncedUntouched.exercises.length, 1)
  assert.equal(syncedUntouched.exercises[0].name, 'Dumbbell row')

  const editedServerReload = makeSession({
    planned_exercises: daySwapPayload.planned_exercises,
    coach_notes: daySwapPayload.coach_notes,
    alternatives: daySwapPayload.alternatives,
    exercises: [
      {
        id: 'orig-sq',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 145,
        notes: 'Athlete setup note',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
      {
        id: 'orig-bp',
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        notes: '',
        set_statuses: ['pending', 'pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], [], []],
      },
      {
        id: 'manual-ex',
        name: 'Lateral raise',
        sets: 3,
        reps: 15,
        kg: 10,
        notes: 'Pump',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
    ],
  })

  const syncedEdited = syncUnloggedExercisesWithPlan(editedServerReload)
  assert.equal(syncedEdited.exercises.length, 3)
  assert.equal(syncedEdited.exercises[0].id, 'orig-sq')
  assert.equal(syncedEdited.exercises[0].kg, 145)
  assert.equal(syncedEdited.exercises[2].id, 'manual-ex')
  assert.equal(syncedEdited.exercises[2].name, 'Lateral raise')
})

test('applySessionPlanToLocalSession preserves edited pending rows and manual exercises on both exercise swap and day swap', () => {
  const pendingWithEdits = makeSession({
    exercises: [
      {
        id: 'saved-sq',
        set_ids: ['s1', 's2', 's3'],
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 140,
        sets_data: [
          { reps: 4, kg: 140, rpe: null },
          { reps: 4, kg: 145, rpe: null },
          { reps: 4, kg: 140, rpe: null },
        ],
        notes: 'Bumped set 2',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
      {
        id: 'saved-bp',
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        notes: '',
        set_statuses: ['pending', 'pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], [], []],
      },
      {
        id: 'manual-ex',
        name: 'Calf raise',
        sets: 3,
        reps: 15,
        kg: 40,
        notes: 'Bonus accessory',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
    ],
  })

  const exSwapPayload = buildExerciseSwapPayload(pendingWithEdits, 0, 0)!
  const afterExSwap = applySessionPlanToLocalSession(pendingWithEdits, exSwapPayload, {
    swappedPlannedIndex: 0,
  })
  assert.equal(afterExSwap.exercises.length, 3)
  assert.equal(afterExSwap.exercises[0].id, 'saved-sq')
  assert.equal(afterExSwap.exercises[0].name, 'Squat')
  assert.equal(afterExSwap.exercises[0].sets_data?.[1].kg, 145)
  assert.equal(afterExSwap.exercises[0].notes, 'Bumped set 2')
  assert.equal(afterExSwap.exercises[2].id, 'manual-ex')
  assert.equal(afterExSwap.exercises[2].name, 'Calf raise')
  const matchedAfterEx = matchPlannedExercisesToLogged(
    afterExSwap.planned_exercises,
    afterExSwap.exercises,
  )
  assert.equal(matchedAfterEx.unmatched.length, 1)
  assert.equal(matchedAfterEx.unmatched[0].planned.name, 'Pause squat')

  const { payload: daySwapPayload } = buildDaySwapPayload(pendingWithEdits, 0)!
  const afterDaySwap = applySessionPlanToLocalSession(pendingWithEdits, daySwapPayload)
  assert.equal(afterDaySwap.exercises.length, 3)
  assert.equal(afterDaySwap.exercises[0].id, 'saved-sq')
  assert.equal(afterDaySwap.exercises[0].sets_data?.[1].kg, 145)
  assert.equal(afterDaySwap.exercises[1].id, 'saved-bp')
  assert.equal(afterDaySwap.exercises[2].id, 'manual-ex')
  assert.equal(afterDaySwap.exercises[2].name, 'Calf raise')

  const untouchedPending = makeSession({
    exercises: [
      {
        id: 'untouched-sq',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 140,
        notes: 'Athlete setup note',
        set_statuses: ['pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], []],
      },
      {
        id: 'untouched-bp',
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        notes: '',
        set_statuses: ['pending', 'pending', 'pending', 'pending'],
        failed_set_reasons: [[], [], [], []],
      },
    ],
  })

  const afterUntouchedExSwap = applySessionPlanToLocalSession(
    untouchedPending,
    buildExerciseSwapPayload(untouchedPending, 0, 0)!,
    { swappedPlannedIndex: 0 },
  )
  assert.equal(afterUntouchedExSwap.exercises[0].name, 'Pause squat')
  assert.equal(afterUntouchedExSwap.exercises[0].kg, 115)
  assert.equal(afterUntouchedExSwap.exercises[0].notes, 'Beltless ok')
  assert.equal(afterUntouchedExSwap.exercises[1].id, 'untouched-bp')

  const afterUntouchedDaySwap = applySessionPlanToLocalSession(
    untouchedPending,
    buildDaySwapPayload(untouchedPending, 0)!.payload,
  )
  assert.equal(afterUntouchedDaySwap.exercises.length, 1)
  assert.equal(afterUntouchedDaySwap.exercises[0].name, 'Dumbbell row')
})

test('clone, exercise swap, day swap, and swap-back retain load_type and load_value including null, zero, and unresolved percentage prescriptions', () => {
  const session = makeSession({
    planned_exercises: [
      {
        id: 'squat',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 0,
        load_source: 'absolute',
        load_type: 'absolute',
        load_value: 0,
        rpe_target: 8,
        coach_notes: 'Brace before descent',
        alternatives: [
          {
            id: 'pin-squat',
            name: 'Pin squat',
            glossary_id: 'pin-squat',
            sets: 3,
            reps: 3,
            kg: null,
            load_source: 'unresolvable',
            load_type: 'percentage',
            load_value: 0.775,
            rpe_target: null,
            coach_notes: 'Reset on pins',
          },
          {
            id: 'wall-sit',
            name: 'Wall sit',
            glossary_id: 'wall-sit',
            sets: 2,
            reps: 45,
            kg: null,
            load_source: 'duration',
            load_type: 'duration',
            load_value: null,
            rpe_target: 7,
            rep_unit: 'seconds',
            coach_notes: 'Flat back',
          },
        ],
      },
    ],
    alternatives: [
      {
        id: 'travel',
        label: 'Travel day',
        coach_notes: 'Hotel gym',
        planned_exercises: [
          {
            id: 'bulgarian-split',
            name: 'Bulgarian split squat',
            glossary_id: 'bulgarian-split',
            sets: 3,
            reps: 8,
            kg: null,
            load_source: 'unresolvable',
            load_type: 'percentage',
            load_value: 0.65,
            rpe_target: null,
            coach_notes: 'Slow tempo',
            alternatives: [
              {
                id: 'bw-lunge',
                name: 'Bodyweight lunge',
                sets: 3,
                reps: 12,
                kg: 0,
                load_source: 'absolute',
                load_type: 'absolute',
                load_value: 0,
                coach_notes: 'Controlled knee tap',
              },
              {
                id: 'plank',
                name: 'Plank',
                sets: 2,
                reps: 60,
                kg: null,
                load_source: 'duration',
                load_type: 'duration',
                load_value: null,
                rep_unit: 'seconds',
                coach_notes: 'Brace ribs down',
              },
            ],
          },
        ],
      },
    ],
  })

  const clonedPlanned = clonePlannedExercise(session.planned_exercises![0])
  assert.equal(clonedPlanned.load_type, 'absolute')
  assert.equal(clonedPlanned.load_value, 0)
  assert.equal(clonedPlanned.alternatives?.[0].load_type, 'percentage')
  assert.equal(clonedPlanned.alternatives?.[0].load_value, 0.775)
  assert.equal(clonedPlanned.alternatives?.[0].load_source, 'unresolvable')
  assert.equal(clonedPlanned.alternatives?.[0].kg, null)
  assert.equal(clonedPlanned.alternatives?.[1].load_type, 'duration')
  assert.equal(clonedPlanned.alternatives?.[1].load_value, null)

  const clonedAlt = clonePlannedExerciseAlternative(session.planned_exercises![0].alternatives![1])
  assert.equal('load_value' in clonedAlt, true)
  assert.equal(clonedAlt.load_value, null)

  const exSwap = buildExerciseSwapPayload(session, 0, 0)!
  assert.equal(exSwap.planned_exercises[0].name, 'Pin squat')
  assert.equal(exSwap.planned_exercises[0].kg, null)
  assert.equal(exSwap.planned_exercises[0].load_source, 'unresolvable')
  assert.equal(exSwap.planned_exercises[0].load_type, 'percentage')
  assert.equal(exSwap.planned_exercises[0].load_value, 0.775)
  assert.equal(exSwap.planned_exercises[0].alternatives?.[0].name, 'Squat')
  assert.equal(exSwap.planned_exercises[0].alternatives?.[0].load_type, 'absolute')
  assert.equal(exSwap.planned_exercises[0].alternatives?.[0].load_value, 0)
  assert.equal(exSwap.planned_exercises[0].alternatives?.[1].load_type, 'duration')
  assert.equal(exSwap.planned_exercises[0].alternatives?.[1].load_value, null)

  const afterExSwap = applySessionPlanToLocalSession(session, exSwap, { swappedPlannedIndex: 0 })
  assert.equal(afterExSwap.planned_exercises?.[0].load_type, 'percentage')
  assert.equal(afterExSwap.planned_exercises?.[0].load_value, 0.775)
  assert.equal(afterExSwap.planned_exercises?.[0].alternatives?.[0].load_value, 0)
  assert.equal(afterExSwap.planned_exercises?.[0].alternatives?.[1].load_value, null)

  const exSwapBack = buildExerciseSwapPayload(afterExSwap, 0, 0)!
  assert.equal(exSwapBack.planned_exercises[0].name, 'Squat')
  assert.equal(exSwapBack.planned_exercises[0].load_type, 'absolute')
  assert.equal(exSwapBack.planned_exercises[0].load_value, 0)
  assert.equal(exSwapBack.planned_exercises[0].alternatives?.[0].name, 'Pin squat')
  assert.equal(exSwapBack.planned_exercises[0].alternatives?.[0].load_source, 'unresolvable')
  assert.equal(exSwapBack.planned_exercises[0].alternatives?.[0].load_type, 'percentage')
  assert.equal(exSwapBack.planned_exercises[0].alternatives?.[0].load_value, 0.775)
  assert.equal(exSwapBack.planned_exercises[0].alternatives?.[1].load_type, 'duration')
  assert.equal(exSwapBack.planned_exercises[0].alternatives?.[1].load_value, null)

  const daySwap = buildDaySwapPayload(afterExSwap, 0)!
  assert.equal(daySwap.payload.planned_exercises[0].name, 'Bulgarian split squat')
  assert.equal(daySwap.payload.planned_exercises[0].kg, null)
  assert.equal(daySwap.payload.planned_exercises[0].load_source, 'unresolvable')
  assert.equal(daySwap.payload.planned_exercises[0].load_type, 'percentage')
  assert.equal(daySwap.payload.planned_exercises[0].load_value, 0.65)
  assert.equal(daySwap.payload.planned_exercises[0].alternatives?.[0].load_type, 'absolute')
  assert.equal(daySwap.payload.planned_exercises[0].alternatives?.[0].load_value, 0)
  assert.equal(daySwap.payload.planned_exercises[0].alternatives?.[1].load_type, 'duration')
  assert.equal(daySwap.payload.planned_exercises[0].alternatives?.[1].load_value, null)
  assert.equal(daySwap.payload.alternatives?.[0].planned_exercises[0].load_type, 'percentage')
  assert.equal(daySwap.payload.alternatives?.[0].planned_exercises[0].load_value, 0.775)
  assert.equal(daySwap.payload.alternatives?.[0].planned_exercises[0].alternatives?.[0].load_value, 0)
  assert.equal(daySwap.payload.alternatives?.[0].planned_exercises[0].alternatives?.[1].load_value, null)

  const afterDaySwap = applySessionPlanToLocalSession(afterExSwap, daySwap.payload)
  const daySwapBack = buildDaySwapPayload(afterDaySwap, 0, daySwap.nextActiveLabel)!
  assert.equal(daySwapBack.payload.planned_exercises[0].load_type, 'percentage')
  assert.equal(daySwapBack.payload.planned_exercises[0].load_value, 0.775)
  assert.equal(daySwapBack.payload.planned_exercises[0].alternatives?.[0].load_value, 0)
  assert.equal(daySwapBack.payload.planned_exercises[0].alternatives?.[1].load_value, null)
  assert.equal(daySwapBack.payload.alternatives?.[0].planned_exercises[0].load_type, 'percentage')
  assert.equal(daySwapBack.payload.alternatives?.[0].planned_exercises[0].load_value, 0.65)
  assert.equal(daySwapBack.payload.alternatives?.[0].planned_exercises[0].alternatives?.[0].load_value, 0)
  assert.equal(daySwapBack.payload.alternatives?.[0].planned_exercises[0].alternatives?.[1].load_value, null)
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

test('feature predicates treat absent, empty arrays, and whitespace-only coach notes as plain', () => {
  assert.equal(hasNonEmptyText(undefined), false)
  assert.equal(hasNonEmptyText(null), false)
  assert.equal(hasNonEmptyText(''), false)
  assert.equal(hasNonEmptyText('   \t\n  '), false)
  assert.equal(hasNonEmptyText('  Brace hard '), true)

  assert.equal(templateExerciseHasFeatures({ coach_notes: '   ', alternatives: [] }), false)
  assert.equal(templateExerciseHasFeatures({ coach_notes: 'Pause', alternatives: [] }), true)
  assert.equal(
    templateExerciseHasFeatures({
      coach_notes: '  ',
      alternatives: [
        { name: 'Pause Squat', sets: 2, reps: 3, load_type: 'rpe', load_value: 7, rpe_target: 7, notes: '' },
      ],
    }),
    true,
  )

  const plainTemplateSession: TemplateSession = {
    id: 'plain',
    week_number: 1,
    day_of_week: 'Monday',
    day_index: 1,
    label: 'W1D1',
    coach_notes: '   \n ',
    exercises: [
      {
        name: 'Squat',
        sets: 3,
        reps: 5,
        load_type: 'rpe',
        load_value: 8,
        rpe_target: 8,
        notes: 'Beltless',
        coach_notes: '   ',
        alternatives: [],
      },
    ],
    alternatives: [],
  }
  assert.equal(templateSessionHasFeatures(plainTemplateSession), false)
  assert.equal(
    templateSessionHasFeatures({ ...plainTemplateSession, coach_notes: 'Stay tight' }),
    true,
  )

  assert.equal(
    previewSessionHasFeatures({
      coach_notes: '   ',
      alternatives: [],
      planned_exercises: [
        { name: 'Squat', sets: 3, reps: 5, kg: 140, notes: 'Comp sleeves', coach_notes: '  ', alternatives: [] },
      ],
    }),
    false,
  )
  assert.equal(
    previewSessionHasFeatures({
      coach_notes: 'Keep crisp',
      alternatives: [],
      planned_exercises: [{ name: 'Squat', sets: 3, reps: 5, kg: 140 }],
    }),
    true,
  )
  assert.equal(
    previewSessionHasFeatures({
      coach_notes: ' ',
      alternatives: [],
      planned_exercises: [{ name: 'Squat', sets: 3, reps: 5, kg: 140, coach_notes: 'Brace' }],
    }),
    true,
  )
  assert.equal(
    previewSessionHasFeatures({
      coach_notes: '',
      alternatives: [{ id: 'travel', label: 'Travel', planned_exercises: [] }],
      planned_exercises: [{ name: 'Squat', sets: 3, reps: 5, kg: 140 }],
    }),
    true,
  )
  assert.equal(
    previewSessionHasFeatures({
      coach_notes: '',
      alternatives: [],
      planned_exercises: [
        {
          name: 'Squat',
          sets: 3,
          reps: 5,
          kg: 140,
          alternatives: [{ name: 'Pause Squat', sets: 2, reps: 3, kg: 115 }],
        },
      ],
    }),
    true,
  )
})

test('selectVisibleUnmatchedPlanned gates ordinary legacy sessions and shows ordinary unmatched rows after configured swaps', () => {
  const plainLegacy = makeSession({
    coach_notes: '   ',
    alternatives: [],
    planned_exercises: [
      { id: 'legacy-plan', name: 'Pause Squat', sets: 3, reps: 4, kg: 120, coach_notes: '  ', alternatives: [] },
    ],
    exercises: [
      {
        id: 'logged-squat',
        name: 'Squat',
        sets: 1,
        reps: 3,
        kg: 100,
        notes: 'Athlete note',
        sets_data: [{ reps: 3, kg: 100, rpe: 7 }],
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
      },
    ],
  })
  const plainMatch = matchPlannedExercisesToLogged(plainLegacy.planned_exercises, plainLegacy.exercises)
  assert.equal(plainMatch.unmatched.length, 1)
  assert.deepEqual(selectVisibleUnmatchedPlanned(plainLegacy, plainMatch, false), [])

  const sessionCoachOnly = makeSession({
    ...plainLegacy,
    coach_notes: 'Session focus only',
  })
  assert.deepEqual(
    selectVisibleUnmatchedPlanned(
      sessionCoachOnly,
      matchPlannedExercisesToLogged(sessionCoachOnly.planned_exercises, sessionCoachOnly.exercises),
      false,
    ),
    [],
  )

  const unmatchedWithCoachNote = makeSession({
    ...plainLegacy,
    planned_exercises: [
      { id: 'cued-plan', name: 'Pause Squat', sets: 3, reps: 4, kg: 120, coach_notes: 'Two-second pause' },
    ],
  })
  const cuedMatch = matchPlannedExercisesToLogged(
    unmatchedWithCoachNote.planned_exercises,
    unmatchedWithCoachNote.exercises,
  )
  assert.equal(selectVisibleUnmatchedPlanned(unmatchedWithCoachNote, cuedMatch, false).length, 1)

  const unswappedWithDayAlt = makeSession({
    coach_notes: '',
    planned_exercises: [
      { id: 'plan-squat', name: 'Squat', sets: 3, reps: 4, kg: 140 },
      { id: 'legacy-extra', name: 'Curl', sets: 3, reps: 10, kg: 15 },
    ],
    alternatives: [
      {
        id: 'travel',
        label: 'Travel day',
        coach_notes: '',
        planned_exercises: [{ id: 'plan-goblet', name: 'Goblet Squat', sets: 3, reps: 10, kg: 20 }],
      },
    ],
    exercises: [
      {
        id: 'logged-squat',
        name: 'Squat',
        sets: 1,
        reps: 3,
        kg: 100,
        notes: '',
        sets_data: [{ reps: 3, kg: 100, rpe: 7 }],
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
      },
    ],
  })
  const beforeDaySwapMatch = matchPlannedExercisesToLogged(
    unswappedWithDayAlt.planned_exercises,
    unswappedWithDayAlt.exercises,
  )
  assert.deepEqual(selectVisibleUnmatchedPlanned(unswappedWithDayAlt, beforeDaySwapMatch, false), [])

  const daySwap = buildDaySwapPayload(unswappedWithDayAlt, 0)!
  const afterDaySwap = applySessionPlanToLocalSession(unswappedWithDayAlt, daySwap.payload)
  const afterDaySwapMatch = matchPlannedExercisesToLogged(
    afterDaySwap.planned_exercises,
    afterDaySwap.exercises,
  )
  assert.equal(afterDaySwapMatch.unmatched.length, 1)
  assert.equal(afterDaySwapMatch.unmatched[0].planned.name, 'Goblet Squat')
  assert.equal(selectVisibleUnmatchedPlanned(afterDaySwap, afterDaySwapMatch, true).length, 1)
  assert.equal(selectVisibleUnmatchedPlanned(afterDaySwap, afterDaySwapMatch, false).length, 1)

  const sessionWithPlainSub = makeSession({
    coach_notes: '',
    alternatives: [],
    planned_exercises: [
      {
        id: 'plan-squat',
        name: 'Squat',
        sets: 3,
        reps: 4,
        kg: 140,
        alternatives: [{ id: 'plain-sub', name: 'Front Squat', sets: 3, reps: 5, kg: 90 }],
      },
    ],
    exercises: [
      {
        id: 'logged-squat',
        name: 'Squat',
        sets: 1,
        reps: 3,
        kg: 100,
        notes: '',
        sets_data: [{ reps: 3, kg: 100, rpe: 7 }],
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
      },
    ],
  })
  const exSwap = buildExerciseSwapPayload(sessionWithPlainSub, 0, 0)!
  const afterExSwap = applySessionPlanToLocalSession(sessionWithPlainSub, exSwap, { swappedPlannedIndex: 0 })
  const afterExSwapMatch = matchPlannedExercisesToLogged(
    afterExSwap.planned_exercises,
    afterExSwap.exercises,
  )
  assert.equal(afterExSwapMatch.unmatched.length, 1)
  assert.equal(afterExSwapMatch.unmatched[0].planned.name, 'Front Squat')
  assert.equal(selectVisibleUnmatchedPlanned(afterExSwap, afterExSwapMatch, true).length, 1)
  assert.equal(selectVisibleUnmatchedPlanned(afterExSwap, afterExSwapMatch, false).length, 1)
})
