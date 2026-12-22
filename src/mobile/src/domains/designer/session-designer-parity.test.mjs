import assert from 'node:assert/strict'
import test from 'node:test'
import { installRnTestHooks, renderElement } from '../../lib/test-rn-render.mjs'

installRnTestHooks()

const { DesignerSessionCard } = await import('./sessions-view.tsx')
const {
  SessionEditorFormBody,
  SessionEditorModal,
  createInitialSessionEditorState,
} = await import('./session-editor.tsx')

function plainSession(overrides = {}) {
  return {
    id: 'sess-plain',
    date: '2026-12-22',
    day: 'Tuesday',
    week: 'W1',
    week_number: 1,
    phase: { name: 'Strength', intent: 'Heavy triples', start_week: 1, end_week: 4 },
    block: 'current',
    status: 'planned',
    completed: false,
    coach_notes: '  \n\t ',
    planned_exercises: [
      {
        id: 'ex-plain-1',
        name: 'Competition Squat',
        sets: 3,
        reps: 4,
        kg: 160,
        coach_notes: '   ',
        alternatives: [],
      },
      {
        id: 'ex-plain-2',
        name: 'Lunges',
        sets: 2,
        reps: 10,
        kg: null,
      },
    ],
    alternatives: [],
    exercises: [],
    session_notes: 'Athlete journal entry',
    session_rpe: null,
    body_weight_kg: null,
    ...overrides,
  }
}

test('DesignerSessionCard renders plain layout without badges, coach cues, or day-alt placeholders', () => {
  const html = renderElement(DesignerSessionCard, {
    session: plainSession(),
    localIndex: 0,
    unit: 'kg',
    readOnly: false,
    onEdit: () => {},
  })

  assert.match(html, /data-testid="designer-sessions-card-2026-12-22-0"/)
  assert.match(html, /Competition Squat — 3 x 4 @ 160 kg/)
  assert.match(html, /Lunges — 2 x 10/)
  assert.match(html, /data-testid="designer-sessions-edit-2026-12-22-0"/)
  assert.doesNotMatch(html, /data-testid="designer-sessions-badges-/)
  assert.doesNotMatch(html, /data-testid="designer-sessions-cue-/)
  assert.doesNotMatch(html, /data-testid="designer-sessions-ex-cue-/)
  assert.doesNotMatch(html, /data-testid="designer-sessions-ex-subs-/)
  assert.doesNotMatch(html, /data-testid="designer-sessions-day-alts-/)
  assert.doesNotMatch(html, /Coach cue/)
})

test('DesignerSessionCard respects readOnly and renders coach cues, substitutes, and day alternatives independently', () => {
  const readOnlyHtml = renderElement(DesignerSessionCard, {
    session: plainSession({ coach_notes: 'Keep speed crisp' }),
    localIndex: 0,
    unit: 'kg',
    readOnly: true,
    onEdit: () => {},
  })
  assert.match(readOnlyHtml, /data-testid="designer-sessions-cue-2026-12-22-0"/)
  assert.match(readOnlyHtml, /Keep speed crisp/)
  assert.doesNotMatch(readOnlyHtml, /data-testid="designer-sessions-edit-/)
  assert.doesNotMatch(readOnlyHtml, /data-testid="designer-sessions-badges-/)
  assert.doesNotMatch(readOnlyHtml, /data-testid="designer-sessions-day-alts-/)

  const featuredHtml = renderElement(DesignerSessionCard, {
    session: plainSession({
      coach_notes: 'Prioritize crisp bar speed',
      planned_exercises: [
        {
          id: 'sq',
          name: 'Competition Squat',
          sets: 3,
          reps: 4,
          kg: 160,
          coach_notes: 'Brace 360',
          alternatives: [
            {
              id: 'sub-pause',
              name: 'Pause Squat',
              sets: 2,
              reps: 3,
              kg: null,
              load_type: 'percentage',
              load_value: 0.75,
            },
          ],
        },
      ],
      alternatives: [
        {
          id: 'alt-travel',
          label: 'Travel Day',
          coach_notes: '   ',
          planned_exercises: [{ name: 'Goblet Squat', sets: 3, reps: 12, kg: 28 }],
        },
      ],
    }),
    localIndex: 0,
    unit: 'kg',
    readOnly: false,
    onEdit: () => {},
  })

  assert.match(featuredHtml, /data-testid="designer-sessions-badges-2026-12-22-0"/)
  assert.match(featuredHtml, /1 sub/)
  assert.match(featuredHtml, /1 day alt/)
  assert.match(featuredHtml, /data-testid="designer-sessions-cue-2026-12-22-0"/)
  assert.match(featuredHtml, /data-testid="designer-sessions-ex-cue-2026-12-22-0-0"/)
  assert.match(featuredHtml, /Brace 360/)
  assert.match(featuredHtml, /data-testid="designer-sessions-ex-subs-2026-12-22-0-0"/)
  assert.match(featuredHtml, /Pause Squat \(2 x 3 @ 75%\)/)
  assert.match(featuredHtml, /data-testid="designer-sessions-day-alts-2026-12-22-0"/)
  assert.match(featuredHtml, /Travel Day/)
  assert.match(featuredHtml, /Goblet Squat/)
})

test('SessionEditorFormBody keeps unused authoring controls collapsed on plain sessions and auto-expands populated fields', () => {
  const plainState = createInitialSessionEditorState(plainSession(), '2026-12-21')
  const plainHtml = renderElement(SessionEditorFormBody, {
    state: plainState,
    week: 1,
    phase: plainSession().phase,
    weekStart: '2026-12-21',
    glossary: [],
    search: '',
    altSearches: {},
    error: null,
    confirmDelete: false,
    onDateChange: () => {},
    onCoachNotesChange: () => {},
    onOpenCoachNotes: () => {},
    onExercisesChange: () => {},
    onAlternativesChange: () => {},
    onOpenDayAltCoachNotes: () => {},
    onSearchChange: () => {},
    onAltSearchChange: () => {},
    onAddExercise: () => {},
    onAddDayAltExercise: () => {},
    onAddDayAlternative: () => {},
  })

  assert.match(plainHtml, /data-testid="designer-session-optional-triggers"/)
  assert.match(plainHtml, /data-testid="designer-session-add-coach-notes"/)
  assert.match(plainHtml, /data-testid="designer-session-add-day-alt"/)
  assert.match(plainHtml, /data-testid="designer-session-exercise-0-optional-triggers"/)
  assert.doesNotMatch(plainHtml, /data-testid="designer-session-coach-notes"/)
  assert.doesNotMatch(plainHtml, /data-testid="designer-session-day-alternatives"/)
  assert.doesNotMatch(plainHtml, /data-testid="designer-session-exercise-0-notes"/)
  assert.doesNotMatch(plainHtml, /data-testid="designer-session-exercise-0-coach-notes"/)
  assert.doesNotMatch(plainHtml, /data-testid="designer-session-exercise-0-substitutions"/)
  assert.doesNotMatch(plainHtml, /data-testid="designer-session-exercise-0-options"/)

  const featuredSession = plainSession({
    coach_notes: 'Keep main squats explosive',
    planned_exercises: [
      {
        id: 'sq',
        name: 'Competition Squat',
        sets: 3,
        reps: 4,
        kg: 160,
        notes: 'Belt + sleeves',
        coach_notes: 'Control the bottom',
        alternatives: [
          {
            id: 'sub-pause',
            name: 'Pause Squat',
            sets: 2,
            reps: 3,
            kg: null,
            load_type: 'percentage',
            load_value: 0.72,
            coach_notes: 'Hold 2s',
          },
        ],
      },
    ],
    alternatives: [
      {
        id: 'alt-travel',
        label: 'Travel Day',
        coach_notes: 'Hotel dumbbells',
        planned_exercises: [{ name: 'DB Floor Press', sets: 3, reps: 10, kg: 30 }],
      },
      {
        id: 'alt-quick',
        label: 'Express Day',
        coach_notes: '',
        planned_exercises: [],
      },
    ],
  })

  const featuredState = createInitialSessionEditorState(featuredSession, '2026-12-21')
  const featuredHtml = renderElement(SessionEditorFormBody, {
    state: featuredState,
    week: 1,
    phase: featuredSession.phase,
    weekStart: '2026-12-21',
    glossary: [],
    search: '',
    altSearches: {},
    error: 'designer.sessions.saveFailed',
    confirmDelete: false,
    onDateChange: () => {},
    onCoachNotesChange: () => {},
    onOpenCoachNotes: () => {},
    onExercisesChange: () => {},
    onAlternativesChange: () => {},
    onOpenDayAltCoachNotes: () => {},
    onSearchChange: () => {},
    onAltSearchChange: () => {},
    onAddExercise: () => {},
    onAddDayAltExercise: () => {},
    onAddDayAlternative: () => {},
  })

  assert.match(featuredHtml, /data-testid="designer-session-coach-notes"/)
  assert.match(featuredHtml, /Keep main squats explosive/)
  assert.match(featuredHtml, /data-testid="designer-session-exercise-0-notes"/)
  assert.match(featuredHtml, /Belt \+ sleeves/)
  assert.match(featuredHtml, /data-testid="designer-session-exercise-0-coach-notes"/)
  assert.match(featuredHtml, /Control the bottom/)
  assert.match(featuredHtml, /data-testid="designer-session-exercise-0-substitutions"/)
  assert.match(featuredHtml, /data-testid="designer-session-exercise-0-sub-0-options"/)
  assert.match(featuredHtml, /data-value="0\.72"/)
  assert.match(featuredHtml, /data-testid="designer-session-day-alternatives"/)
  assert.match(featuredHtml, /data-testid="designer-day-alt-coach-notes-0"/)
  assert.match(featuredHtml, /data-testid="designer-day-alt-add-coach-notes-1"/)
  assert.match(featuredHtml, /data-testid="designer-session-editor-error"/)
})

test('SessionEditorModal presents sheet when creating a new session', () => {
  const html = renderElement(SessionEditorModal, {
    editing: null,
    editingIndex: -1,
    week: 1,
    phase: null,
    weekStart: '2026-12-21',
    programStart: '2026-12-01',
    onClose: () => {},
    onSaved: () => {},
    save: async () => true,
    remove: async () => true,
  })
  assert.match(html, /data-testid="designer-session-editor"/)
  assert.match(html, /Create session/)
  assert.doesNotMatch(html, /data-testid="designer-session-delete"/)
})
