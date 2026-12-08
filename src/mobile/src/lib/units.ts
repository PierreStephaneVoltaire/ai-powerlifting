export type WeightUnit = 'kg' | 'lb'

const KG_TO_LB = 2.20462262185

export function toDisplayWeight(kg: number, unit: WeightUnit): number {
  if (!Number.isFinite(kg)) return 0
  if (unit === 'lb') return Math.round(kg * KG_TO_LB * 10) / 10
  return Math.round(kg * 10) / 10
}

export function fromDisplayWeight(value: number, unit: WeightUnit): number {
  if (!Number.isFinite(value)) return 0
  if (unit === 'lb') return Math.round((value / KG_TO_LB) * 100) / 100
  return value
}

export function formatWeightNumber(kg: number | null | undefined, unit: WeightUnit): string {
  if (typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0) return '--'
  const converted = toDisplayWeight(kg, unit)
  return Number.isInteger(converted) ? String(converted) : converted.toFixed(1)
}

export function formatWeightWithUnit(kg: number | null | undefined, unit: WeightUnit): string {
  const num = formatWeightNumber(kg, unit)
  return num === '--' ? '--' : `${num} ${unit}`
}

export function formatSignedWeight(deltaKg: number | null | undefined, unit: WeightUnit): string {
  if (typeof deltaKg !== 'number' || !Number.isFinite(deltaKg)) return '--'
  const converted = toDisplayWeight(Math.abs(deltaKg), unit)
  const formatted = Number.isInteger(converted) ? String(converted) : converted.toFixed(1)
  return `${deltaKg >= 0 ? '+' : '-'}${formatted} ${unit}`
}
