import assert from 'node:assert/strict'
import { calculateNutritionTrend } from '../mobile/src/domains/analysis/nutrition-calculations'
import { trainingWeekStartForDate } from '../mobile/src/domains/analysis/windows'

assert.equal(trainingWeekStartForDate('2026-11-08', '2026-11-02', 'Monday'), '2026-11-02')
assert.equal(trainingWeekStartForDate('2026-11-09', '2026-11-02', 'Monday'), '2026-11-09')
const program = {
  meta: { program_start: '2026-11-02' },
  diet_notes: [
    { date: '2026-11-03', avg_sleep_hours: 6, avg_daily_calories: 2000, water_intake: 2, water_unit: 'litres', consistent: true },
    { date: '2026-11-10', avg_sleep_hours: 8, avg_daily_calories: 2200, water_intake: 3, water_unit: 'litres', consistent: false },
    { date: '2026-11-20', avg_sleep_hours: 1 },
  ],
} as Parameters<typeof calculateNutritionTrend>[0]
const result = calculateNutritionTrend(program, '2026-11-02', '2026-11-15')
assert.ok(result)
assert.equal(result.values.find(value => value.key === 'avg_sleep_hours')?.average, 7)
assert.equal(result.values.find(value => value.key === 'avg_sleep_hours')?.delta, 2)
assert.equal(result.values.find(value => value.key === 'avg_daily_calories')?.delta, 200)
assert.equal(result.waterUnit, 'litres')
assert.equal(result.consistency, 50)
assert.equal(calculateNutritionTrend(program, '2026-10-01', '2026-10-31'), null)

import { calculateBodyweightTrend } from '../mobile/src/domains/analysis/bodyweight-calculations'
const bodyProgram = { sessions: [{ date: '2026-11-09', body_weight_kg: 81, status: 'completed' }] } as Parameters<typeof calculateBodyweightTrend>[0]
const body = calculateBodyweightTrend(bodyProgram, [{ date: '2026-11-02', kg: 80 }, { date: '2026-11-09', kg: 82 }], '2026-11-02', '2026-11-09')
assert.equal(body?.latest, 81)
assert.equal(body?.delta, 1)
assert.equal(calculateBodyweightTrend(bodyProgram, [{ date: '2026-11-02', kg: 80 }], '2026-11-09', '2026-11-09')?.latest, 81)
assert.equal(calculateBodyweightTrend({ sessions: [] } as Parameters<typeof calculateBodyweightTrend>[0], [{ date: '2026-11-02', kg: 80 }], '2026-11-01', '2026-11-09'), null)
const defaultWater = calculateNutritionTrend({ meta: { program_start: '2026-11-02' }, diet_notes: [{ date: '2026-11-03', water_intake: 1.25 }] } as Parameters<typeof calculateNutritionTrend>[0], '2026-11-02', '2026-11-08')
assert.equal(defaultWater?.waterUnit, 'litres')
assert.equal(defaultWater?.values.find(value => value.key === 'water_intake')?.average, 1.3)
assert.equal(defaultWater?.values.find(value => value.key === 'water_intake')?.delta, null)

import { strengthTrend } from '../mobile/src/domains/analysis/strength-calculations'
const strengthProgram = { meta: { current_body_weight_kg: 80 }, sessions: [] } as Parameters<typeof strengthTrend>[2]
const e1rm = { prior: { squat: 100, bench: 80, deadlift: 120 }, weekly: [
  { week: 1, date: '2026-11-02', squat: 105, bench: null, deadlift: null },
  { week: 2, date: '2026-11-09', squat: null, bench: 85, deadlift: null },
] } as Parameters<typeof strengthTrend>[0]
const strength = strengthTrend(e1rm, [{ date: '2026-11-01', kg: 80 }], strengthProgram, '2026-11-02', '2026-11-09', 'male')
assert.equal(strength.rows[0].lifts.bench, 80)
assert.equal(strength.rows[1].lifts.squat, 105)
assert.equal(strength.rows[1].total, 310)
assert.ok(strength.rows[1].dots)
assert.ok(strength.rows[1].ipfGl)
assert.ok(strength.dotsChange !== null)
const benchOnly = strengthTrend({ weekly: [{ week: 1, date: '2026-11-02', squat: null, bench: 80, deadlift: null }] } as Parameters<typeof strengthTrend>[0], [], strengthProgram, '2026-11-02', '2026-11-09', 'male')
assert.equal(benchOnly.rows[0].mode, 'classic_bench')
assert.equal(benchOnly.rows[0].dots, null)
assert.ok(benchOnly.rows[0].ipfGl)

import { calculateIpfGl as mobileIpfGl } from '../mobile/src/lib/ipf-gl'
import { calculateIpfGl as webIpfGl } from '../frontend/src/utils/ipfGl'
for (const sex of ['male', 'female'] as const) for (const mode of ['classic_powerlifting', 'classic_bench'] as const) for (const weight of [45, 80, 150]) for (const total of [0, 100, 500]) assert.equal(mobileIpfGl(total, weight, sex, mode), webIpfGl(total, weight, sex, mode))
