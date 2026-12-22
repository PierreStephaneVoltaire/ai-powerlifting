import assert from 'node:assert/strict'
import test from 'node:test'
import { installRnTestHooks, renderElement } from '../../lib/test-rn-render.mjs'
import {
  shouldShowActivePlanSection,
  shouldShowActivePlanSwapHint,
  shouldShowSessionHeaderCard,
  trimmedCoachCue,
  visibleSubstitutes,
} from './session-plan-visibility.ts'

installRnTestHooks()

const { SessionCoachCueCard, SessionActivePlanSection } = await import('./session-plan-panel.tsx')
const { SessionExerciseCard } = await import('./session-exercise-card.tsx')

function baseExercise(overrides = {}) {
  return {
    id: 'ex-1',
    name: 'Competition Squat',
    sets: 3,
    reps: 5,
    kg: 140,
    rpe_target: 8,
    notes: 'Keep knees tracking over toes',
    set_statuses: ['completed', 'pending', 'pending'],
    failed_set_reasons: [[], [], []],
    sets_data: [
      { reps: 5, kg: 140, rpe: 7.5 },
      { reps: 5, kg: 140, rpe: null },
      { reps: 5, kg: 140, rpe: null },
    ],
    ...overrides,
  }
}

test('session visibility guards reject empty arrays, whitespace notes, and plain unmatched exercises', () => {
  assert.equal(trimmedCoachCue(undefined), '')
  assert.equal(trimmedCoachCue('   \n\t  '), '')
  assert.equal(trimmedCoachCue('  Stay tight  '), 'Stay tight')

  assert.deepEqual(visibleSubstitutes(undefined), [])
  assert.deepEqual(visibleSubstitutes([]), [])
  assert.deepEqual(visibleSubstitutes([{ name: '   ', sets: 3, reps: 5, kg: null }]), [])

  assert.equal(shouldShowSessionHeaderCard(undefined, []), false)
  assert.equal(shouldShowSessionHeaderCard('  \n\t ', []), false)
  assert.equal(shouldShowSessionHeaderCard('Keep bar speed up', []), true)
  assert.equal(
    shouldShowSessionHeaderCard('   ', [{ id: 'alt-1', label: 'Travel', planned_exercises: [] }]),
    true,
  )

  const legacyUnmatched = [
    { id: 'plan-1', name: 'Squat', sets: 3, reps: 5, kg: 140, coach_notes: '  \n ', alternatives: [] },
    { id: 'plan-2', name: 'Calf Raise', sets: 3, reps: 12, kg: 40 },
  ]
  assert.equal(shouldShowActivePlanSection(legacyUnmatched, [1], []), false)
  assert.equal(shouldShowActivePlanSection(legacyUnmatched, [0, 1], []), false)

  const withCueUnmatched = [
    { id: 'plan-1', name: 'Squat', sets: 3, reps: 5, kg: 140 },
    { id: 'plan-2', name: 'Bench', sets: 4, reps: 5, kg: 90, coach_notes: 'Pause every rep', alternatives: [] },
  ]
  assert.equal(shouldShowActivePlanSection(withCueUnmatched, [1], []), true)
  assert.equal(shouldShowActivePlanSwapHint(withCueUnmatched, [1], []), false)

  const withSubUnmatched = [
    {
      id: 'plan-1',
      name: 'Pause Squat',
      sets: 2,
      reps: 3,
      kg: 115,
      coach_notes: '   ',
      alternatives: [{ id: 'sq', name: 'Squat', sets: 3, reps: 5, kg: 140 }],
    },
  ]
  assert.equal(shouldShowActivePlanSection(withSubUnmatched, [0], []), true)
  assert.equal(shouldShowActivePlanSwapHint(withSubUnmatched, [0], []), true)

  const withDayAlternatives = [{ id: 'primary', label: 'Primary workout', planned_exercises: [] }]
  assert.equal(shouldShowActivePlanSection(legacyUnmatched, [1], withDayAlternatives), true)
  assert.equal(shouldShowActivePlanSwapHint(legacyUnmatched, [1], withDayAlternatives), true)
})

test('SessionCoachCueCard renders nothing when empty/whitespace and shows each feature independently', () => {
  const emptyHtml = renderElement(SessionCoachCueCard, {
    coachNotes: '   \n\t ',
    alternatives: [],
    activeDayMeta: { id: 'primary', label: 'Primary workout' },
    disabled: false,
    swapping: false,
    onSwapDay: () => {},
  })
  assert.equal(emptyHtml, '')

  const cueOnlyHtml = renderElement(SessionCoachCueCard, {
    coachNotes: 'Drive out of the bottom',
    alternatives: [],
    activeDayMeta: { id: 'primary', label: 'Primary workout' },
    disabled: false,
    swapping: false,
    onSwapDay: () => {},
  })
  assert.match(cueOnlyHtml, /data-testid="session-plan-header-card"/)
  assert.match(cueOnlyHtml, /data-testid="session-coach-cue"/)
  assert.match(cueOnlyHtml, /Drive out of the bottom/)
  assert.doesNotMatch(cueOnlyHtml, /data-testid="session-day-alternatives"/)
  assert.doesNotMatch(cueOnlyHtml, /Workout alternatives/)

  const dayAltOnlyHtml = renderElement(SessionCoachCueCard, {
    coachNotes: '   ',
    alternatives: [
      {
        id: 'travel',
        label: 'Travel Day',
        coach_notes: '  \t ',
        planned_exercises: [{ id: 'row', name: 'DB Row', sets: 3, reps: 10, kg: 25 }],
      },
    ],
    activeDayMeta: { id: 'primary', label: 'Primary workout' },
    disabled: false,
    swapping: false,
    onSwapDay: () => {},
  })
  assert.match(dayAltOnlyHtml, /data-testid="session-day-alternatives"/)
  assert.match(dayAltOnlyHtml, /Travel Day/)
  assert.doesNotMatch(dayAltOnlyHtml, /data-testid="session-coach-cue"/)
  assert.doesNotMatch(dayAltOnlyHtml, /Coach focus/)
})

test('SessionActivePlanSection hides on legacy unmatched plain exercises and shows for each configured feature', () => {
  const plainHtml = renderElement(SessionActivePlanSection, {
    plannedExercises: [
      { id: 'sq', name: 'Squat', sets: 3, reps: 5, kg: 140, coach_notes: '   ', alternatives: [] },
      { id: 'calf', name: 'Standing Calf Raise', sets: 3, reps: 12, kg: 50, coach_notes: '\n\t', alternatives: [] },
    ],
    unmatchedIndices: [1],
    dayAlternatives: [],
    disabled: false,
    swapping: false,
    onSwapExercise: () => {},
    onLogPlannedExercise: () => {},
  })
  assert.equal(plainHtml, '')

  const cueOnlyHtml = renderElement(SessionActivePlanSection, {
    plannedExercises: [
      { id: 'bench', name: 'Bench Press', sets: 4, reps: 5, kg: 95, coach_notes: 'Pause 1s on chest', alternatives: [] },
    ],
    unmatchedIndices: [0],
    dayAlternatives: [],
    disabled: false,
    swapping: false,
    onSwapExercise: () => {},
    onLogPlannedExercise: () => {},
  })
  assert.match(cueOnlyHtml, /data-testid="session-active-plan-card"/)
  assert.match(cueOnlyHtml, /data-testid="session-active-plan-cue-0"/)
  assert.match(cueOnlyHtml, /Pause 1s on chest/)
  assert.doesNotMatch(cueOnlyHtml, /data-testid="session-active-plan-subs-0"/)
  assert.doesNotMatch(cueOnlyHtml, /preserved during plan swaps/)

  const subOnlyHtml = renderElement(SessionActivePlanSection, {
    plannedExercises: [
      {
        id: 'pause-sq',
        name: 'Pause Squat',
        sets: 2,
        reps: 3,
        kg: 115,
        coach_notes: '   ',
        alternatives: [{ id: 'sq', name: 'Competition Squat', sets: 3, reps: 4, kg: 140 }],
      },
    ],
    unmatchedIndices: [0],
    dayAlternatives: [],
    disabled: false,
    swapping: false,
    onSwapExercise: () => {},
    onLogPlannedExercise: () => {},
  })
  assert.match(subOnlyHtml, /data-testid="session-active-plan-card"/)
  assert.match(subOnlyHtml, /data-testid="session-active-plan-subs-0"/)
  assert.match(subOnlyHtml, /data-testid="session-active-plan-swap-0-0"/)
  assert.match(subOnlyHtml, /Competition Squat/)
  assert.doesNotMatch(subOnlyHtml, /data-testid="session-active-plan-cue-0"/)

  const dayAltHtml = renderElement(SessionActivePlanSection, {
    plannedExercises: [
      { id: 'db-row', name: 'Dumbbell Row', sets: 3, reps: 10, kg: 25 },
    ],
    unmatchedIndices: [0],
    dayAlternatives: [{ id: 'primary', label: 'Primary workout', planned_exercises: [] }],
    disabled: false,
    swapping: false,
    onSwapExercise: () => {},
    onLogPlannedExercise: () => {},
  })
  assert.match(dayAltHtml, /data-testid="session-active-plan-card"/)
  assert.match(dayAltHtml, /data-testid="session-active-plan-log-0"/)
  assert.doesNotMatch(dayAltHtml, /data-testid="session-active-plan-cue-0"/)
  assert.doesNotMatch(dayAltHtml, /data-testid="session-active-plan-subs-0"/)
})

test('SessionExerciseCard keeps ordinary card layout, athlete notes, and controls when cues/subs are absent or empty', () => {
  const ordinaryHtml = renderElement(SessionExerciseCard, {
    exercise: baseExercise(),
    exerciseIndex: 0,
    disabled: false,
    sessionCompleted: false,
    coachNotes: '   \n  ',
    substitutes: [],
    draftFor: () => '',
    onDraftChange: () => {},
    onSetChange: () => {},
    onStatusChange: () => {},
    onRequestReasons: () => {},
    onHistoryPress: () => {},
    onSetsChange: () => {},
    onNotesChange: () => {},
  })
  assert.match(ordinaryHtml, /data-testid="session-exercise-0"/)
  assert.match(ordinaryHtml, /data-testid="session-set-0-0"/)
  assert.match(ordinaryHtml, /data-testid="exercise-notes-0"/)
  assert.match(ordinaryHtml, /Keep knees tracking over toes/)
  assert.match(ordinaryHtml, /data-testid="exercise-add-set-0"/)
  assert.match(ordinaryHtml, /data-testid="exercise-history-0"/)
  assert.match(ordinaryHtml, /data-testid="exercise-menu-0"/)
  assert.doesNotMatch(ordinaryHtml, /data-testid="exercise-coach-cue-0"/)
  assert.doesNotMatch(ordinaryHtml, /data-testid="exercise-substitutes-0"/)
  assert.doesNotMatch(ordinaryHtml, /Coach cue/)
  assert.doesNotMatch(ordinaryHtml, /Substitutes/)

  const cueOnlyHtml = renderElement(SessionExerciseCard, {
    exercise: baseExercise(),
    exerciseIndex: 0,
    disabled: false,
    sessionCompleted: false,
    coachNotes: 'Brace 360 before descent',
    substitutes: [],
    draftFor: () => '',
    onDraftChange: () => {},
    onSetChange: () => {},
    onStatusChange: () => {},
    onRequestReasons: () => {},
    onNotesChange: () => {},
  })
  assert.match(cueOnlyHtml, /data-testid="exercise-coach-cue-0"/)
  assert.match(cueOnlyHtml, /Brace 360 before descent/)
  assert.match(cueOnlyHtml, /Keep knees tracking over toes/)
  assert.doesNotMatch(cueOnlyHtml, /data-testid="exercise-substitutes-0"/)

  const subsOnlyHtml = renderElement(SessionExerciseCard, {
    exercise: baseExercise(),
    exerciseIndex: 0,
    disabled: false,
    sessionCompleted: false,
    coachNotes: '   ',
    substitutes: [{ id: 'pause', name: 'Pause Squat', sets: 2, reps: 3, kg: 115 }],
    onSwapSubstitute: () => {},
    draftFor: () => '',
    onDraftChange: () => {},
    onSetChange: () => {},
    onStatusChange: () => {},
    onRequestReasons: () => {},
    onNotesChange: () => {},
  })
  assert.match(subsOnlyHtml, /data-testid="exercise-substitutes-0"/)
  assert.match(subsOnlyHtml, /data-testid="exercise-swap-0-0"/)
  assert.match(subsOnlyHtml, /Pause Squat/)
  assert.match(subsOnlyHtml, /Keep knees tracking over toes/)
  assert.doesNotMatch(subsOnlyHtml, /data-testid="exercise-coach-cue-0"/)
})
