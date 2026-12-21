import assert from 'node:assert/strict'
import test from 'node:test'
import {
  appliedExerciseSummary,
  countTemplateDayAlternatives,
  countTemplateSubstitutions,
  normalizeTemplateExercise,
  normalizeTemplateExerciseAlternative,
  normalizeTemplateForSave,
  normalizeTemplateSession,
  summarizeAppliedPreviewSessions,
  templateLoadSummary,
  templatePrescription,
} from './templates-model.ts'

test('template exercise alternatives preserve all required fields including rep_mode and rep_unit', () => {
  const timedAlternative = {
    name: '  Plank hold  ',
    glossary_id: '  plank-hold  ',
    sets: 3,
    reps: 45,
    load_type: 'duration',
    load_value: null,
    rpe_target: 7.4,
    notes: '  Keep glutes engaged  ',
    coach_notes: '  Brace ribs down  ',
    rep_unit: 'seconds',
  }

  const normalizedTimed = normalizeTemplateExerciseAlternative(timedAlternative)
  assert.deepEqual(normalizedTimed, {
    name: 'Plank hold',
    glossary_id: 'plank-hold',
    sets: 3,
    reps: 45,
    load_type: 'duration',
    load_value: null,
    rpe_target: 7.5,
    notes: 'Keep glutes engaged',
    coach_notes: 'Brace ribs down',
    rep_unit: 'seconds',
  })
  assert.equal(templatePrescription(normalizedTimed), '3 × 45 sec')

  const amrapAlternative = {
    name: 'Pause squat',
    glossary_id: 'pause-squat',
    sets: 2,
    reps: 8,
    load_type: 'percentage',
    load_value: 0.72,
    rpe_target: 8,
    notes: 'Athlete comfort note',
    coach_notes: 'Two-count pause in the hole',
    rep_mode: 'amrap',
    rep_unit: 'reps',
  }

  const normalizedAmrap = normalizeTemplateExerciseAlternative(amrapAlternative)
  assert.deepEqual(normalizedAmrap, {
    name: 'Pause squat',
    glossary_id: 'pause-squat',
    sets: 2,
    reps: null,
    load_type: 'percentage',
    load_value: 0.72,
    rpe_target: 8,
    notes: 'Athlete comfort note',
    coach_notes: 'Two-count pause in the hole',
    rep_mode: 'amrap',
    rep_unit: 'reps',
  })
  assert.equal(templatePrescription(normalizedAmrap), '2 × AMRAP')
  assert.equal(templateLoadSummary(normalizedAmrap), '72% · RPE ≤ 8')
})

test('template session normalization preserves day alternatives and separates coach_notes from athlete notes', () => {
  let seq = 0
  const nextId = () => {
    seq += 1
    return `alt-${seq}`
  }

  const rawSession = {
    id: 'tpl-mon',
    week_number: 1,
    day_of_week: 'Monday',
    day_index: 0,
    label: 'Primary Lower',
    coach_notes: 'Keep main squat bar speed crisp',
    exercises: [
      {
        name: 'Competition squat',
        glossary_id: 'comp-squat',
        sets: 4,
        reps: 4,
        load_type: 'percentage',
        load_value: 0.8,
        rpe_target: 8,
        notes: 'Use knee sleeves',
        coach_notes: 'Control eccentric and drive elbows under',
        rep_unit: 'reps',
        alternatives: [
          {
            name: 'High-bar tempo squat',
            glossary_id: 'tempo-squat',
            sets: 3,
            reps: 5,
            load_type: 'rpe',
            load_value: 7.5,
            rpe_target: 7.5,
            notes: 'Beltless ok',
            coach_notes: '3-1-0 tempo',
            rep_unit: 'reps',
          },
        ],
      },
    ],
    alternatives: [
      {
        id: '',
        label: 'Travel / DB day',
        coach_notes: 'Minimal rack setup, keep RPE capped',
        exercises: [
          {
            name: 'Bulgarian split squat',
            glossary_id: 'bss',
            sets: 3,
            reps: 8,
            load_type: 'absolute',
            load_value: 24,
            rpe_target: 8,
            notes: 'Per leg',
            coach_notes: 'Full stretch at bottom',
            rep_unit: 'reps',
            alternatives: [
              {
                name: 'Goblet squat',
                glossary_id: 'goblet-squat',
                sets: 3,
                reps: 12,
                load_type: 'rpe',
                load_value: 7,
                rpe_target: 7,
                notes: 'Short rest',
                coach_notes: 'Stay upright',
                rep_mode: 'amrap',
                rep_unit: 'reps',
              },
            ],
          },
        ],
      },
    ],
  }

  const normalized = normalizeTemplateSession(rawSession, nextId)
  assert.equal(normalized.coach_notes, 'Keep main squat bar speed crisp')
  assert.equal(normalized.exercises[0].notes, 'Use knee sleeves')
  assert.equal(normalized.exercises[0].coach_notes, 'Control eccentric and drive elbows under')
  assert.equal(normalized.exercises[0].alternatives?.length, 1)
  assert.equal(normalized.exercises[0].alternatives?.[0].glossary_id, 'tempo-squat')
  assert.equal(normalized.exercises[0].alternatives?.[0].coach_notes, '3-1-0 tempo')

  assert.equal(normalized.alternatives?.length, 1)
  const dayAlt = normalized.alternatives?.[0]
  assert.equal(dayAlt?.id, 'alt-1')
  assert.equal(dayAlt?.label, 'Travel / DB day')
  assert.equal(dayAlt?.coach_notes, 'Minimal rack setup, keep RPE capped')
  assert.equal(dayAlt?.exercises[0].alternatives?.[0].rep_mode, 'amrap')
  assert.equal(dayAlt?.exercises[0].alternatives?.[0].reps, null)
  assert.equal(countTemplateSubstitutions(normalized), 2)
  assert.equal(countTemplateDayAlternatives(normalized), 1)
})

test('normalizeTemplateForSave round-trips template save and reload cleanly', () => {
  const template = {
    pk: 'template_library',
    sk: 'template#test',
    meta: {
      name: 'Peaking Block',
      description: 'Four week meet prep',
      estimated_weeks: 4,
      days_per_week: 3,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      archived: false,
      published: false,
    },
    phases: [],
    sessions: [
      {
        id: 'tpl-wed',
        week_number: 1,
        day_of_week: 'Wednesday',
        day_index: 2,
        label: 'Bench focus',
        coach_notes: 'Pause all comp singles',
        exercises: [
          normalizeTemplateExercise({
            name: 'Competition bench',
            glossary_id: 'comp-bench',
            sets: 5,
            reps: 3,
            load_type: 'percentage',
            load_value: 0.825,
            rpe_target: 8,
            notes: 'Pinky on ring',
            coach_notes: 'Wait for press command',
            rep_unit: 'reps',
          }),
        ],
      },
      {
        id: 'tpl-mon',
        week_number: 1,
        day_of_week: 'Monday',
        day_index: 0,
        label: 'Squat focus',
        coach_notes: 'Brace hard before unrack',
        exercises: [],
      },
    ],
    glossary_resolution: { resolved: [], unresolved: [], auto_added: [], resolution_status: 'resolved' },
    required_maxes: ['comp-bench'],
    is_owner: true,
  }

  const saved = normalizeTemplateForSave(template, () => 'generated-id')
  const reloaded = JSON.parse(JSON.stringify(saved))
  assert.deepEqual(
    reloaded.sessions.map(session => session.day_of_week),
    ['Monday', 'Wednesday'],
  )
  assert.equal(reloaded.sessions[1].coach_notes, 'Pause all comp singles')
  assert.equal(reloaded.sessions[1].exercises[0].notes, 'Pinky on ring')
  assert.equal(reloaded.sessions[1].exercises[0].coach_notes, 'Wait for press command')
})

test('applied preview sessions format concrete prescriptions and summarize cues and alternatives', () => {
  const previewSessions = [
    {
      date: '2026-12-21',
      day: 'Monday',
      week: 'W1',
      week_number: 1,
      coach_notes: 'Keep main lifts crisp',
      planned_exercises: [
        {
          name: 'Squat',
          glossary_id: 'squat',
          sets: 3,
          reps: 4,
          kg: 140,
          rpe_target: 8,
          load_source: 'percentage',
          coach_notes: 'Brace before descent',
          notes: 'Belt on top sets',
          alternatives: [
            {
              name: 'Pause squat',
              glossary_id: 'pause-squat',
              sets: 2,
              reps: 3,
              kg: 115,
              rpe_target: 7.5,
              load_source: 'percentage',
              load_type: 'percentage',
              load_value: 0.72,
              coach_notes: 'Two-second pause',
              notes: '',
            },
          ],
        },
      ],
      alternatives: [
        {
          id: 'travel',
          label: 'Travel day',
          coach_notes: 'No rack needed',
          planned_exercises: [
            {
              name: 'Dumbbell row',
              sets: 3,
              reps: 10,
              kg: 25,
              rpe_target: 8,
              load_source: 'absolute',
              coach_notes: 'Control lowering',
              alternatives: [
                {
                  name: 'Band row',
                  sets: 2,
                  reps: 15,
                  kg: null,
                  load_source: 'unresolvable',
                  coach_notes: 'Keep tension',
                },
              ],
            },
          ],
        },
      ],
    },
  ]

  assert.equal(appliedExerciseSummary(previewSessions[0].planned_exercises[0]), '3 × 4 · 140kg · RPE 8')
  assert.equal(
    appliedExerciseSummary(previewSessions[0].planned_exercises[0].alternatives[0]),
    '2 × 3 · 115kg · RPE 7.5',
  )
  assert.equal(
    appliedExerciseSummary(previewSessions[0].alternatives[0].planned_exercises[0].alternatives[0], 'Unresolved load'),
    '2 × 15 · Unresolved load',
  )
  assert.deepEqual(summarizeAppliedPreviewSessions(previewSessions), {
    cues: 6,
    substitutions: 2,
    dayAlternatives: 1,
  })
})
