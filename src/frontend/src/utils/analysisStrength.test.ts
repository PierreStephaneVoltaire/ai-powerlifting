import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WeightEntry } from '@powerlifting/types'
import { buildStrengthTrend } from './analysisStrength'

const weights: WeightEntry[] = [{ date: '2026-10-01', kg: 80 }]

test('carries forward the most recent lift entry on alternating-week programs', () => {
  const trend = buildStrengthTrend(
    {
      rpe_table: 'rts',
      best_in_window: { squat: 165, bench: 115, deadlift: 205 },
      baseline_p90: { squat: 165, bench: 115, deadlift: 205 },
      weekly: [
        { week: 1, date: '2026-10-05', squat: 160, bench: 110, deadlift: null },
        { week: 2, date: '2026-10-12', squat: null, bench: 112.5, deadlift: 200 },
        { week: 3, date: '2026-10-19', squat: 165, bench: 115, deadlift: null },
        { week: 4, date: '2026-10-26', squat: null, bench: 115, deadlift: 205 },
      ],
    },
    weights,
    'male',
  )

  assert.ok(trend)
  assert.equal(trend.rows.length, 4)

  assert.equal(trend.rows[0].dots, null)
  assert.equal(trend.rows[0].ipfGl, null)

  assert.equal(trend.rows[1].effectiveSquat, 160)
  assert.equal(trend.rows[1].carried.squat, true)
  assert.equal(trend.rows[1].total, 472.5)
  assert.ok(trend.rows[1].dots !== null && trend.rows[1].dots > 300)
  assert.equal(trend.rows[1].ipfGlMode, 'classic_powerlifting')

  assert.equal(trend.rows[2].effectiveDeadlift, 200)
  assert.equal(trend.rows[2].carried.deadlift, true)
  assert.equal(trend.rows[2].total, 480)
  assert.ok(trend.rows[2].dots !== null && trend.rows[2].dots > trend.rows[1].dots!)

  assert.equal(trend.rows[3].effectiveSquat, 165)
  assert.equal(trend.rows[3].total, 485)
  assert.ok(trend.dotsChange !== null && trend.dotsChange > 0)
  assert.equal(trend.ipfGlTrend?.mode, 'classic_powerlifting')
  assert.ok(trend.ipfGlTrend !== null && trend.ipfGlTrend.change > 0)
})

test('seeds missing week-1 lifts from prior history and preserves trend across mid-block bench-only weeks', () => {
  const trend = buildStrengthTrend(
    {
      rpe_table: 'rts',
      best_in_window: { squat: 180, bench: 120, deadlift: 220 },
      baseline_p90: { squat: 180, bench: 120, deadlift: 220 },
      prior: { squat: 175, bench: 110, deadlift: null },
      weekly: [
        { week: 1, date: '2026-10-10', squat: null, bench: null, deadlift: 200 },
        { week: 2, date: '2026-10-17', squat: 180, bench: 115, deadlift: null },
        { week: 3, date: '2026-10-24', squat: null, bench: 120, deadlift: null },
      ],
    },
    weights,
    'male',
  )

  assert.ok(trend)
  assert.equal(trend.rows[0].total, 485)
  assert.equal(trend.rows[0].carried.squat, true)
  assert.equal(trend.rows[0].carried.bench, true)
  assert.ok(trend.rows[0].dots !== null)
  assert.equal(trend.rows[0].ipfGlMode, 'classic_powerlifting')

  assert.equal(trend.rows[1].total, 495)
  assert.equal(trend.rows[1].carried.deadlift, true)
  assert.ok(trend.rows[1].dots !== null)

  assert.equal(trend.rows[2].total, 500)
  assert.equal(trend.rows[2].ipfGlMode, 'classic_powerlifting')
  assert.ok(trend.rows[2].dots !== null && trend.rows[2].dots > trend.rows[0].dots!)
  assert.ok(trend.dotsChange !== null && trend.dotsChange > 0)
  assert.equal(trend.ipfGlTrend?.mode, 'classic_powerlifting')
  assert.ok(trend.ipfGlTrend !== null && trend.ipfGlTrend.change > 0)
})

test('keeps bench-only classic_bench trend when no squat or deadlift exists and prefers powerlifting trend once all three exist', () => {
  const benchOnly = buildStrengthTrend(
    {
      rpe_table: 'rts',
      best_in_window: { squat: null, bench: 115, deadlift: null },
      baseline_p90: { squat: null, bench: 115, deadlift: null },
      weekly: [
        { week: 1, date: '2026-10-05', squat: null, bench: 110, deadlift: null },
        { week: 2, date: '2026-10-12', squat: null, bench: 115, deadlift: null },
      ],
    },
    weights,
    'male',
  )

  assert.ok(benchOnly)
  assert.equal(benchOnly.rows[0].dots, null)
  assert.equal(benchOnly.rows[0].ipfGlMode, 'classic_bench')
  assert.equal(benchOnly.ipfGlTrend?.mode, 'classic_bench')
  assert.ok(benchOnly.ipfGlTrend !== null && benchOnly.ipfGlTrend.change > 0)

  const mixedStart = buildStrengthTrend(
    {
      rpe_table: 'rts',
      best_in_window: { squat: 160, bench: 115, deadlift: 200 },
      baseline_p90: { squat: 160, bench: 115, deadlift: 200 },
      weekly: [
        { week: 1, date: '2026-10-05', squat: null, bench: 100, deadlift: null },
        { week: 2, date: '2026-10-12', squat: 150, bench: 105, deadlift: 195 },
        { week: 3, date: '2026-10-19', squat: 160, bench: 115, deadlift: null },
      ],
    },
    weights,
    'male',
  )

  assert.ok(mixedStart)
  assert.equal(mixedStart.rows[0].ipfGlMode, 'classic_bench')
  assert.equal(mixedStart.rows[1].ipfGlMode, 'classic_powerlifting')
  assert.equal(mixedStart.rows[2].ipfGlMode, 'classic_powerlifting')
  assert.equal(mixedStart.ipfGlTrend?.mode, 'classic_powerlifting')
  assert.ok(mixedStart.ipfGlTrend !== null && mixedStart.ipfGlTrend.change > 0)
})
