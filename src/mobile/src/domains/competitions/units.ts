export const KG_TO_LB = 2.20462

const LB_TO_KG = 1 / KG_TO_LB

export type DisplayUnit = 'kg' | 'lb'

export function kgToLb(kg: number): number {
  return Number((kg * KG_TO_LB).toFixed(2))
}

export function lbToKg(lb: number): number {
  return lb * LB_TO_KG
}

export function toDisplayUnit(kg: number, unit: DisplayUnit): number {
  return unit === 'lb' ? kgToLb(kg) : Math.round(kg * 10) / 10
}

export function fromDisplayUnit(value: number, unit: DisplayUnit): number {
  return unit === 'lb' ? lbToKg(value) : value
}

export function toDisplayBodyweight(kg: number, unit: DisplayUnit): number {
  return Number((unit === 'lb' ? kg * KG_TO_LB : kg).toFixed(2))
}

export function fromDisplayBodyweight(value: number, unit: DisplayUnit): number {
  return unit === 'lb' ? value * LB_TO_KG : value
}

export function formatDisplayWeight(kg: number, unit: DisplayUnit): string {
  return unit === 'lb' ? String(toDisplayUnit(kg, unit)) : toDisplayUnit(kg, unit).toFixed(1)
}

export function parseWeightInput(text: string): number | null {
  if (!text.trim()) return null
  const value = Number(text.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}
