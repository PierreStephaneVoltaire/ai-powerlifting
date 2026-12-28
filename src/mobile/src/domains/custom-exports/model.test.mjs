import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeDatasetKeys,
  addMapping,
  applyVerdictSpec,
  buildDestinationPayload,
  createMapping,
  DEFAULT_SPEC,
  humanizeValidationMessage,
  needsOverwriteConfirmation,
  normalizePreview,
  normalizeSpec,
  removeMapping,
  removeWeekSheet,
  setWeekSheet,
} from './model.ts'

test('buildDestinationPayload preserves video settings when no destination exists yet', () => {
  const result = buildDestinationPayload(null, {
    write_mode: 'sync_missing_weeks',
    sync_videos: true,
    drive_base_path: 'https://drive.google.com/drive/folders/abc',
    video_link_mode: 'day_folder',
  })
  assert.ok(result)
  assert.equal(result.provider, 'google_sheets')
  assert.equal(result.sync_videos, true)
  assert.equal(result.drive_base_path, 'https://drive.google.com/drive/folders/abc')
  assert.equal(result.video_link_mode, 'day_folder')
})

test('buildDestinationPayload returns null when no existing destination and no Drive settings', () => {
  const result = buildDestinationPayload(null, {
    write_mode: 'sync_missing_weeks',
    sync_videos: false,
    drive_base_path: '   ',
    video_link_mode: 'file',
  })
  assert.equal(result, null)
})

test('activeDatasetKeys separates block_notes and diet_notes while keeping legacy logs readable', () => {
  const keys = activeDatasetKeys({
    sessions: true,
    biometrics: false,
    supplements: false,
    logs: true,
    block_notes: true,
    diet_notes: false,
    weight_log: false,
  })
  assert.deepEqual(keys, ['sessions', 'block_notes', 'logs'])
})

test('humanizeValidationMessage removes raw AI jargon', () => {
  assert.match(
    humanizeValidationMessage('Template inspection is missing, so sheet structure cannot be checked.'),
    /Could not read your workbook tabs and headers/i,
  )
  assert.match(
    humanizeValidationMessage('No export instructions were provided, so a CustomExportSpec cannot be determined.'),
    /Could not suggest mappings from this template automatically/i,
  )
})

test('applyVerdictSpec forces replace_existing to false and keeps user dataset choices', () => {
  const current = normalizeSpec({
    ...DEFAULT_SPEC,
    datasets: { ...DEFAULT_SPEC.datasets, block_notes: true },
  })
  const next = applyVerdictSpec(current, {
    valid: true,
    confidence: 'high',
    blockers: [],
    warnings: [],
    spec: {
      ...DEFAULT_SPEC,
      replace_existing: true,
      datasets: { ...DEFAULT_SPEC.datasets, diet_notes: true },
      mappings: [
        {
          dataset: 'sessions',
          week: '1',
          sheet_target: 'W1',
          granularity: 'exercise',
          group_by: 'day_of_week',
          overflow_policy: 'truncate_with_warning',
          columns: [{ col: 'C', header: 'Weight', field: 'weight', unit: 'kg' }],
        },
      ],
    },
  })
  assert.equal(next.replace_existing, false)
  assert.equal(next.datasets.block_notes, true)
  assert.equal(next.datasets.diet_notes, true)
  assert.equal(next.mappings.length, 1)
  assert.equal(next.mappings[0].columns[0].unit, 'kg')
})

test('week sheet and mapping helpers manage entries cleanly', () => {
  const withWeek = setWeekSheet(DEFAULT_SPEC.layout, '1', 'Week 1')
  assert.equal(withWeek.week_sheets?.['1'], 'Week 1')
  const withoutWeek = removeWeekSheet(withWeek, '1')
  assert.equal(withoutWeek.week_sheets?.['1'], undefined)

  const mapping = createMapping({
    dataset: 'diet_notes',
    week: '2',
    sheetTarget: 'Week 2',
    col: 'd',
    header: 'Diet',
    field: 'notes',
    unit: 'lb',
  })
  assert.ok(mapping)
  assert.equal(mapping.columns[0].col, 'D')
  assert.equal(mapping.columns[0].unit, 'lb')
  const added = addMapping([], mapping)
  assert.equal(added.length, 1)
  assert.equal(removeMapping(added, 0).length, 0)
})

test('normalizePreview and needsOverwriteConfirmation surface populated workbook conflicts', () => {
  const preview = normalizePreview({
    sheets: [],
    warnings: [],
    truncated: false,
    conflicts: ['W1!C6 already has 140'],
    would_overwrite: 1,
  })
  assert.equal(preview.would_overwrite, 1)
  assert.deepEqual(preview.conflicts, ['W1!C6 already has 140'])
  assert.equal(needsOverwriteConfirmation(preview, false), true)
  assert.equal(needsOverwriteConfirmation(normalizePreview({ sheets: [] }), false), false)
  assert.equal(needsOverwriteConfirmation(normalizePreview({ sheets: [] }), true), true)
})
