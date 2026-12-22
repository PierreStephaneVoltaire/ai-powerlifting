import assert from 'node:assert/strict'
import test from 'node:test'
import { installRnTestHooks, renderElement } from '../../lib/test-rn-render.mjs'

installRnTestHooks()

const {
  buildApplyPreviewFeatureSummaryParts,
  hasTemplateAlternatives,
  hasTemplateExerciseFeatures,
  hasTemplateSessionFeatures,
  shouldShowApplyOptionalNote,
  shouldShowApplyPreviewSessions,
} = await import('./template-plan-visibility.ts')
const { TemplateDetailSessionCard } = await import('./template-detail-view.tsx')
const { ApplyTemplatePreviewBody, ApplyTemplateMissingMaxesBody } = await import('./template-apply-sheet.tsx')
const { TemplateCreateView } = await import('./template-create-view.tsx')
const { TemplateSessionsEditor, TemplateSessionFormBody } = await import('./template-sessions-editor.tsx')
const { TemplateExerciseEditor } = await import('./template-exercise-editor.tsx')

function plainTemplateSession(overrides = {}) {
  return {
    id: 'tpl-mon',
    week_number: 1,
    day_of_week: 'Monday',
    day_index: 0,
    label: 'Primary Lower',
    coach_notes: '   \n\t ',
    exercises: [
      {
        name: 'Competition Squat',
        glossary_id: 'comp-squat',
        sets: 4,
        reps: 4,
        load_type: 'percentage',
        load_value: 0.8,
        rpe_target: 8,
        notes: 'Belt on top sets',
        coach_notes: '   ',
        rep_unit: 'reps',
        alternatives: [],
      },
      {
        name: 'Romanian Deadlift',
        sets: 3,
        reps: 8,
        load_type: 'rpe',
        load_value: 7.5,
        rpe_target: 7.5,
        notes: '',
      },
    ],
    alternatives: [],
    ...overrides,
  }
}

test('template visibility guards accurately detect plain vs populated cues and alternatives', () => {
  const plain = plainTemplateSession()
  assert.equal(hasTemplateExerciseFeatures(plain.exercises[0]), false)
  assert.equal(hasTemplateSessionFeatures(plain), false)
  assert.equal(hasTemplateAlternatives([plain]), false)

  const withCue = plainTemplateSession({ coach_notes: 'Prioritize depth' })
  assert.equal(hasTemplateSessionFeatures(withCue), true)
  assert.equal(hasTemplateAlternatives([withCue]), false)

  const withSub = plainTemplateSession({
    exercises: [
      {
        ...plain.exercises[0],
        alternatives: [
          {
            name: 'Pause Squat',
            sets: 2,
            reps: 3,
            load_type: 'rpe',
            load_value: 7.5,
            rpe_target: 7.5,
            notes: '',
          },
        ],
      },
    ],
  })
  assert.equal(hasTemplateExerciseFeatures(withSub.exercises[0]), true)
  assert.equal(hasTemplateSessionFeatures(withSub), true)
  assert.equal(hasTemplateAlternatives([withSub]), true)

  const plainPreview = [
    {
      date: '2026-12-28',
      day: 'Monday',
      week: 'W1',
      coach_notes: '   ',
      planned_exercises: [
        { name: 'Squat', sets: 3, reps: 5, kg: 140, coach_notes: '\t', alternatives: [] },
      ],
      alternatives: [],
    },
  ]
  assert.equal(shouldShowApplyPreviewSessions(plainPreview), false)
  assert.equal(shouldShowApplyOptionalNote(false, plainPreview), false)
  assert.equal(shouldShowApplyOptionalNote(true, plainPreview), true)

  const summaryParts = buildApplyPreviewFeatureSummaryParts(
    { cues: 1, substitutions: 0, dayAlternatives: 2 },
    {
      cueOne: '1 coach cue',
      cueMany: n => `${n} coach cues`,
      subOne: '1 exercise sub',
      subMany: n => `${n} exercise subs`,
      dayAltOne: '1 day alt',
      dayAltMany: n => `${n} day alts`,
    },
  )
  assert.deepEqual(summaryParts, ['1 coach cue', '2 day alts'])
})

test('TemplateDetailSessionCard retains plain layout and athlete notes without features and shows each feature independently', () => {
  const plainHtml = renderElement(TemplateDetailSessionCard, {
    session: plainTemplateSession(),
    testID: 'tpl-session-plain',
  })
  assert.match(plainHtml, /Monday · Primary Lower/)
  assert.match(plainHtml, /Competition Squat/)
  assert.match(plainHtml, /data-testid="tpl-session-plain-ex-0-note"/)
  assert.match(plainHtml, /Belt on top sets/)
  assert.doesNotMatch(plainHtml, /data-testid="tpl-session-plain-ex-1-note"/)
  assert.doesNotMatch(plainHtml, /data-testid="tpl-session-plain-coach-cue"/)
  assert.doesNotMatch(plainHtml, /data-testid="tpl-session-plain-day-alternatives"/)
  assert.doesNotMatch(plainHtml, /data-testid="tpl-session-plain-ex-0-coach-cue"/)
  assert.doesNotMatch(plainHtml, /data-testid="tpl-session-plain-ex-0-subs"/)
  assert.doesNotMatch(plainHtml, /Coach day focus/)
  assert.doesNotMatch(plainHtml, /Coach cue/)
  assert.doesNotMatch(plainHtml, /Exercise substitutions/)
  assert.doesNotMatch(plainHtml, /day alt/)

  const cueOnlyHtml = renderElement(TemplateDetailSessionCard, {
    session: plainTemplateSession({ coach_notes: 'Keep top triples snappy' }),
    testID: 'tpl-session-cue',
  })
  assert.match(cueOnlyHtml, /data-testid="tpl-session-cue-coach-cue"/)
  assert.match(cueOnlyHtml, /Keep top triples snappy/)
  assert.doesNotMatch(cueOnlyHtml, /data-testid="tpl-session-cue-day-alternatives"/)
  assert.doesNotMatch(cueOnlyHtml, /Exercise substitutions/)

  const subOnlyHtml = renderElement(TemplateDetailSessionCard, {
    session: plainTemplateSession({
      exercises: [
        {
          ...plainTemplateSession().exercises[0],
          alternatives: [
            {
              name: 'Pause Squat',
              sets: 2,
              reps: 3,
              load_type: 'rpe',
              load_value: 7.5,
              rpe_target: 7.5,
              notes: '',
              coach_notes: '  ',
            },
          ],
        },
      ],
    }),
    testID: 'tpl-session-sub',
  })
  assert.match(subOnlyHtml, /1 sub/)
  assert.match(subOnlyHtml, /data-testid="tpl-session-sub-ex-0-subs"/)
  assert.match(subOnlyHtml, /Pause Squat/)
  assert.doesNotMatch(subOnlyHtml, /data-testid="tpl-session-sub-coach-cue"/)
  assert.doesNotMatch(subOnlyHtml, /data-testid="tpl-session-sub-day-alternatives"/)
  assert.doesNotMatch(subOnlyHtml, /data-testid="tpl-session-sub-ex-0-sub-0-coach-cue"/)

  const dayAltOnlyHtml = renderElement(TemplateDetailSessionCard, {
    session: plainTemplateSession({
      alternatives: [
        {
          id: 'travel',
          label: 'Travel Day',
          coach_notes: '  ',
          exercises: [],
        },
      ],
    }),
    testID: 'tpl-session-day',
  })
  assert.match(dayAltOnlyHtml, /1 day alt/)
  assert.match(dayAltOnlyHtml, /data-testid="tpl-session-day-day-alternatives"/)
  assert.match(dayAltOnlyHtml, /data-testid="tpl-session-day-workout-primary"/)
  assert.match(dayAltOnlyHtml, /data-testid="tpl-session-day-workout-travel"/)
  assert.doesNotMatch(dayAltOnlyHtml, /data-testid="tpl-session-day-coach-cue"/)
  assert.doesNotMatch(dayAltOnlyHtml, /Exercise substitutions/)
})

test('ApplyTemplatePreviewBody and ApplyTemplateMissingMaxesBody keep original summary when no features exist', () => {
  const plainPreview = {
    status: 'ready',
    target: 'new_block',
    start_date: '2026-12-28',
    week_start_day: 'Monday',
    block_name: 'Strength Block',
    preview_sessions: [
      {
        date: '2026-12-28',
        day: 'Monday',
        week: 'W1',
        coach_notes: '   ',
        planned_exercises: [
          { name: 'Squat', sets: 3, reps: 5, kg: 140, coach_notes: '', alternatives: [] },
        ],
        alternatives: [],
      },
    ],
  }

  const plainHtml = renderElement(ApplyTemplatePreviewBody, {
    preview: plainPreview,
    target: 'new_block',
    weekStartDay: 'Monday',
  })
  assert.match(plainHtml, /data-testid="template-apply-preview"/)
  assert.match(plainHtml, /Starts 2026-12-28/)
  assert.match(plainHtml, /Week starts Monday/)
  assert.match(plainHtml, /Block: Strength Block/)
  assert.doesNotMatch(plainHtml, /data-testid="template-apply-preview-sessions"/)
  assert.doesNotMatch(plainHtml, /Scheduled sessions/)
  assert.doesNotMatch(plainHtml, /coach cue/)
  assert.doesNotMatch(plainHtml, /exercise sub/)
  assert.doesNotMatch(plainHtml, /day alt/)

  const cueOnlyHtml = renderElement(ApplyTemplatePreviewBody, {
    preview: {
      ...plainPreview,
      preview_sessions: [
        {
          ...plainPreview.preview_sessions[0],
          coach_notes: 'Stay crisp on openers',
        },
      ],
    },
    target: 'new_block',
    weekStartDay: 'Monday',
  })
  assert.match(cueOnlyHtml, /data-testid="template-apply-preview-sessions"/)
  assert.match(cueOnlyHtml, /data-testid="template-apply-preview-summary"/)
  assert.match(cueOnlyHtml, /1 coach cue/)
  assert.match(cueOnlyHtml, /Stay crisp on openers/)
  assert.doesNotMatch(cueOnlyHtml, /exercise sub/)
  assert.doesNotMatch(cueOnlyHtml, /day alt/)

  const plainMissingHtml = renderElement(ApplyTemplateMissingMaxesBody, {
    missingMaxes: ['Squat'],
    backfills: {},
    busy: false,
    showOptionalNote: false,
    onChangeBackfill: () => {},
  })
  assert.match(plainMissingHtml, /data-testid="template-apply-missing-maxes"/)
  assert.doesNotMatch(plainMissingHtml, /data-testid="template-apply-optional-note"/)
  assert.doesNotMatch(plainMissingHtml, /optional alternatives/)

  const featuredMissingHtml = renderElement(ApplyTemplateMissingMaxesBody, {
    missingMaxes: ['Squat'],
    backfills: {},
    busy: false,
    showOptionalNote: true,
    onChangeBackfill: () => {},
  })
  assert.match(featuredMissingHtml, /data-testid="template-apply-optional-note"/)
})

test('Template authoring forms stay compact and collapsed without features and expand populated inputs', () => {
  const createHtml = renderElement(TemplateCreateView, {})
  assert.match(createHtml, /data-testid="template-create-name"/)
  assert.match(createHtml, /data-testid="template-create-sessions-toggle"/)
  assert.doesNotMatch(createHtml, /data-testid="template-create-sessions"/)
  assert.doesNotMatch(createHtml, /coach cues, substitutions, and day alternatives/)

  const plainListHtml = renderElement(TemplateSessionsEditor, {
    sessions: [plainTemplateSession()],
    onChange: () => {},
  })
  assert.match(plainListHtml, /data-testid="template-session-row-tpl-mon"/)
  assert.match(plainListHtml, /Competition Squat · 4 × 4/)
  assert.doesNotMatch(plainListHtml, /data-testid="template-session-cue-tpl-mon"/)
  assert.doesNotMatch(plainListHtml, /\(\+\d+ sub\)/)
  assert.doesNotMatch(plainListHtml, /· cue/)
  assert.doesNotMatch(plainListHtml, /day alt/)

  const plainFormHtml = renderElement(TemplateSessionFormBody, {
    form: {
      week: '1',
      day: 'Monday',
      label: 'Primary Lower',
      coach_notes: '   ',
      coachNotesOpen: false,
      openDayAltCoachNotes: {},
      exercises: [plainTemplateSession().exercises[0]],
      alternatives: [],
    },
    onChange: () => {},
  })
  assert.match(plainFormHtml, /data-testid="template-session-label"/)
  assert.match(plainFormHtml, /data-testid="template-exercise-0-name"/)
  assert.match(plainFormHtml, /data-testid="template-exercise-0-notes"/)
  assert.match(plainFormHtml, /Belt on top sets/)
  assert.match(plainFormHtml, />Notes</)
  assert.doesNotMatch(plainFormHtml, /Athlete \/ exercise notes/)
  assert.doesNotMatch(plainFormHtml, /data-testid="template-session-coach-notes"/)
  assert.doesNotMatch(plainFormHtml, /data-testid="template-day-alternatives-section"/)
  assert.doesNotMatch(plainFormHtml, /data-testid="template-exercise-0-coach-notes"/)
  assert.doesNotMatch(plainFormHtml, /data-testid="template-exercise-0-substitutions"/)
  assert.doesNotMatch(plainFormHtml, /data-testid="template-exercise-0-options"/)
  assert.doesNotMatch(plainFormHtml, /data-testid="template-exercise-0-glossary-id"/)
  assert.match(plainFormHtml, /data-testid="template-session-add-coach-notes"/)
  assert.match(plainFormHtml, /data-testid="template-day-alt-add"/)
  assert.match(plainFormHtml, /data-testid="template-exercise-0-add-coach-note"/)
  assert.match(plainFormHtml, /data-testid="template-exercise-0-add-sub"/)
  assert.match(plainFormHtml, /data-testid="template-exercise-0-add-options"/)

  const populatedFormHtml = renderElement(TemplateSessionFormBody, {
    form: {
      week: '1',
      day: 'Monday',
      label: 'Primary Lower',
      coach_notes: 'Keep squats snappy',
      coachNotesOpen: true,
      openDayAltCoachNotes: {},
      exercises: [
        {
          ...plainTemplateSession().exercises[0],
          coach_notes: 'Brace before descent',
          rep_mode: 'amrap',
          alternatives: [
            {
              name: 'Pause Squat',
              sets: 2,
              reps: 3,
              load_type: 'rpe',
              load_value: 7.5,
              rpe_target: 7.5,
              notes: '',
            },
          ],
        },
      ],
      alternatives: [
        {
          id: 'travel',
          label: 'Travel Day',
          coach_notes: '   ',
          exercises: [],
        },
      ],
    },
    onChange: () => {},
  })
  assert.match(populatedFormHtml, /data-testid="template-session-coach-notes"/)
  assert.match(populatedFormHtml, /data-testid="template-day-alternatives-section"/)
  assert.match(populatedFormHtml, /data-testid="template-day-alt-add-coach-notes-0"/)
  assert.doesNotMatch(populatedFormHtml, /data-testid="template-day-alt-coach-notes-0"/)
  assert.match(populatedFormHtml, /data-testid="template-exercise-0-coach-notes"/)
  assert.match(populatedFormHtml, /data-testid="template-exercise-0-substitutions"/)
  assert.match(populatedFormHtml, /data-testid="template-exercise-0-options"/)

  const singlePlainExerciseHtml = renderElement(TemplateExerciseEditor, {
    exercise: {
      name: 'Deadlift',
      glossary_id: 'comp-deadlift',
      sets: 3,
      reps: 3,
      load_type: 'percentage',
      load_value: 0.85,
      rpe_target: 8,
      notes: 'Straps allowed',
      coach_notes: '',
      rep_unit: 'reps',
    },
    onChange: () => {},
    onRemove: () => {},
    testIDPrefix: 'legacy-ex',
  })
  assert.match(singlePlainExerciseHtml, /data-testid="legacy-ex-notes"/)
  assert.match(singlePlainExerciseHtml, /Straps allowed/)
  assert.doesNotMatch(singlePlainExerciseHtml, /data-testid="legacy-ex-coach-notes"/)
  assert.doesNotMatch(singlePlainExerciseHtml, /data-testid="legacy-ex-substitutions"/)
  assert.doesNotMatch(singlePlainExerciseHtml, /data-testid="legacy-ex-options"/)
})
