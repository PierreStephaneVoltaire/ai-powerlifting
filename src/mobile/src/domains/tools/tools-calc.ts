import type { DotsResult, Sex } from '@powerlifting/types'
import { kgToLb, lbToKg } from '@/domains/sessions/toolkit-calcs'

export { kgToLb, lbToKg }

export const KG_PLATE_COLORS: Readonly<Record<number, string>> = {
  25: '#b91c1c',
  20: '#1d4ed8',
  15: '#d97706',
  10: '#15803d',
  5: '#f3f4f6',
  2.5: '#d1d5db',
  1.25: '#e5e7eb',
  1: '#f0fdf4',
  0.75: '#fff7ed',
  0.5: '#fafafa',
  0.25: '#ffffff',
}

export const LB_PLATE_COLORS: Readonly<Record<number, string>> = {
  45: '#7f1d1d',
  35: '#1e3a8a',
  25: '#92400e',
  10: '#14532d',
  5: '#f3f4f6',
  2.5: '#d1d5db',
  1.25: '#e5e7eb',
}

export const PLATE_FALLBACK_COLOR = '#6b7280'

export function plateColor(plateValue: number, unit: 'kg' | 'lb'): string {
  if (unit === 'lb') {
    return LB_PLATE_COLORS[Number(plateValue.toFixed(2))] ?? PLATE_FALLBACK_COLOR
  }
  return KG_PLATE_COLORS[plateValue] ?? PLATE_FALLBACK_COLOR
}

export function normalizePlateInventory(plates: (number | null | undefined)[]): number[] {
  const seen = new Set<number>()
  const normalized: number[] = []
  for (const plate of plates) {
    if (typeof plate !== 'number' || !Number.isFinite(plate)) continue
    const rounded = parseFloat(plate.toFixed(2))
    if (rounded <= 0) continue
    if (seen.has(rounded)) continue
    seen.add(rounded)
    normalized.push(rounded)
  }
  return normalized.sort((a, b) => b - a)
}

export function resolvePlateInventory(unit: 'kg' | 'lb', plates: (number | null | undefined)[]): number[] {
  const normalized = normalizePlateInventory(plates)
  if (normalized.length > 0) return normalized
  return unit === 'kg'
    ? [25, 20, 15, 10, 5, 2.5, 1.25, 1, 0.5]
    : [45, 35, 25, 10, 5, 2.5, 1.25]
}

export interface PlateSummaryRow {
  plate: number
  count: number
}

export function plateSummaryRows(plates: readonly number[]): PlateSummaryRow[] {
  const counts = new Map<number, number>()
  for (const plate of plates) {
    counts.set(plate, (counts.get(plate) ?? 0) + 1)
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([plate, count]) => ({ plate, count }))
}

const DOTS_COEFFICIENTS: Record<Sex, { a: number; b: number; c: number; d: number; e: number }> = {
  male: { a: -307.75076, b: 24.0900756, c: -0.1918759221, d: 0.0007391293, e: -1.093e-06 },
  female: { a: -57.96288, b: 13.6175032, c: -0.1126655495, d: 0.0005158568, e: -1.0706e-06 },
}

export function calculateDots(totalKg: number, bodyweightKg: number, sex: Sex): number {
  if (!Number.isFinite(totalKg) || !Number.isFinite(bodyweightKg) || totalKg < 0 || bodyweightKg <= 0) return 0
  const c = DOTS_COEFFICIENTS[sex]
  const denominator = c.a + c.b * bodyweightKg + c.c * bodyweightKg ** 2 + c.d * bodyweightKg ** 3 + c.e * bodyweightKg ** 4
  if (Math.abs(denominator) < 1e-12) return 0
  return Number(((500 * totalKg) / denominator).toFixed(2))
}

export function dotsFromLifts(squatKg: number, benchKg: number, deadliftKg: number, bodyweightKg: number, sex: Sex): DotsResult {
  const total = squatKg + benchKg + deadliftKg
  return { dots: calculateDots(total, bodyweightKg, sex), total_kg: total, bodyweight_kg: bodyweightKg, sex }
}

export function totalForTargetDots(targetDots: number, bodyweightKg: number, sex: Sex): number | null {
  if (!Number.isFinite(targetDots) || targetDots <= 0) return null
  if (!Number.isFinite(bodyweightKg) || bodyweightKg <= 0) return null
  const c = DOTS_COEFFICIENTS[sex]
  const denominator = c.a + c.b * bodyweightKg + c.c * bodyweightKg ** 2 + c.d * bodyweightKg ** 3 + c.e * bodyweightKg ** 4
  if (Math.abs(denominator) < 1e-12) return null
  return parseFloat(((targetDots * denominator) / 500).toFixed(1))
}

export interface DotsScenario {
  bodyweightKg: number
  dots: number
}

export const WEIGHT_CLASS_SCENARIOS_KG: readonly number[] = [59, 66, 74, 83, 93, 105, 120, 130]

export function dotsAcrossWeightClasses(totalKg: number, bodyweights: readonly number[], sex: Sex): DotsScenario[] {
  return bodyweights.map(bodyweightKg => ({ bodyweightKg, dots: calculateDots(totalKg, bodyweightKg, sex) }))
}

const DOTS_LEVEL_COUNT = 6

export function dotsLevelIndex(dots: number, sex: Sex): number {
  const bounds = sex === 'male'
    ? [150, 200, 250, 300, 350]
    : [100, 140, 180, 220, 270]
  const index = bounds.findIndex(bound => dots < bound)
  if (index >= 0) return Math.min(index, DOTS_LEVEL_COUNT - 1)
  return DOTS_LEVEL_COUNT - 1
}

export function roundToNearest(value: number, increment = 2.5): number {
  return Math.round(value / increment) * increment
}

export interface PercentTableRow {
  pct: number
  squat: number
  bench: number
  deadlift: number
  total: number
}

export function buildPercentTable(squatKg: number, benchKg: number, deadliftKg: number): PercentTableRow[] {
  return Array.from({ length: 21 }, (_, index) => {
    const pct = 50 + index * 2.5
    const factor = pct / 100
    return {
      pct,
      squat: roundToNearest(squatKg * factor),
      bench: roundToNearest(benchKg * factor),
      deadlift: roundToNearest(deadliftKg * factor),
      total: roundToNearest((squatKg + benchKg + deadliftKg) * factor),
    }
  })
}

export const HIGHLIGHT_PERCENTS: readonly number[] = [65, 70, 75, 80, 85, 90, 95, 100]

export interface ConverterRow {
  input: number
  output: number
}

export function buildConverterRows(values: readonly number[], mode: 'kg-to-lb' | 'lb-to-kg'): ConverterRow[] {
  return values.map(value => ({
    input: value,
    output: mode === 'kg-to-lb' ? kgToLb(value) : Number(lbToKg(value).toFixed(3)),
  }))
}

export interface AttemptTriple {
  opener: number
  second: number
  third: number
}

export function attemptTriple(
  maxKg: number,
  incremental: boolean,
  incrementKg: number,
  pcts: { opener: number; second: number; third: number },
): AttemptTriple {
  if (!Number.isFinite(maxKg) || maxKg <= 0) return { opener: 0, second: 0, third: 0 }
  if (incremental) {
    const step = Number.isFinite(incrementKg) && incrementKg > 0 ? incrementKg : 5
    return {
      opener: Math.round((maxKg - step * 2) * 2) / 2,
      second: Math.round((maxKg - step) * 2) / 2,
      third: Math.round(maxKg * 2) / 2,
    }
  }
  return {
    opener: Math.round(maxKg * pcts.opener * 2) / 2,
    second: Math.round(maxKg * pcts.second * 2) / 2,
    third: Math.round(maxKg * pcts.third * 2) / 2,
  }
}
