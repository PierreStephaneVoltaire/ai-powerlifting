import type { Sex } from '@powerlifting/types'

interface DotsCoefficients {
  a: number
  b: number
  c: number
  d: number
  e: number
}

const DOTS_COEFFICIENTS: Record<Sex, DotsCoefficients> = {
  male: { a: -307.75076, b: 24.0900756, c: -0.1918759221, d: 0.0007391293, e: -1.093e-06 },
  female: { a: -57.96288, b: 13.6175032, c: -0.1126655495, d: 0.0005158568, e: -1.0706e-06 },
}

export function calculateDots(totalKg: number, bodyweightKg: number, sex: Sex): number {
  if (!Number.isFinite(totalKg) || !Number.isFinite(bodyweightKg) || totalKg < 0 || bodyweightKg <= 0) return 0
  const c = DOTS_COEFFICIENTS[sex]
  const denominator = c.a + c.b * bodyweightKg + c.c * bodyweightKg ** 2 + c.d * bodyweightKg ** 3 + c.e * bodyweightKg ** 4
  return Math.abs(denominator) < 1e-12 ? 0 : Number((500 * totalKg / denominator).toFixed(2))
}
