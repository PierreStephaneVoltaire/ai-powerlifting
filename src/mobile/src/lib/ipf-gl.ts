import type { Sex } from '@powerlifting/types'

export type IpfGlMode = 'classic_powerlifting' | 'classic_bench'

const coefficients = {
  classic_powerlifting: { male: { a: 1199.72839, b: 1025.18162, c: 0.00921 }, female: { a: 610.32796, b: 1045.59282, c: 0.03048 } },
  classic_bench: { male: { a: 320.98041, b: 281.40258, c: 0.01008 }, female: { a: 142.40398, b: 442.52671, c: 0.04724 } },
} as const

export function calculateIpfGl(resultKg: number, bodyweightKg: number, sex: Sex, mode: IpfGlMode = 'classic_powerlifting'): number | null {
  if (!Number.isFinite(resultKg) || !Number.isFinite(bodyweightKg) || resultKg <= 0 || bodyweightKg <= 0) return null
  const c = coefficients[mode][sex]
  const denominator = c.a - c.b * Math.exp(-c.c * bodyweightKg)
  return Math.abs(denominator) < 1e-12 ? null : Number((resultKg * 100 / denominator).toFixed(2))
}
