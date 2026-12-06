import type { PlateLoadout } from '@powerlifting/types'
import { lookupRpePercentage, type RpeTable } from './rpe-tables'

export type { RpeTable }

export const KG_TO_LB = 2.20462
const LB_TO_KG = 1 / KG_TO_LB

export const DEFAULT_KG_PLATE_INVENTORY: readonly number[] = [25, 20, 15, 10, 5, 2.5, 1.25, 1, 0.5]
export const DEFAULT_LB_PLATE_INVENTORY: readonly number[] = [45, 35, 25, 10, 5, 2.5, 1.25]

const RPE_ROWS = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const

export function kgToLb(kg: number): number {
  return Number((kg * KG_TO_LB).toFixed(2))
}

export function lbToKg(lb: number): number {
  return lb * LB_TO_KG
}

export function roundTo(value: number, digits: number): number {
  return parseFloat(value.toFixed(digits))
}

export function parseWeightInput(text: string): number | null {
  if (!text.trim()) return null
  const value = Number(text.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

export function getPlateLoadout(
  targetKg: number,
  barKg = 20,
  plates: readonly number[] = DEFAULT_KG_PLATE_INVENTORY,
): PlateLoadout {
  const perSide = (targetKg - barKg) / 2

  if (perSide < 0) {
    return { plates: [], totalKg: barKg, perSideKg: 0, remainder: perSide, achievable: false }
  }

  const sorted = [...plates].sort((a, b) => b - a)
  const result: number[] = []
  let remaining = perSide

  for (const plate of sorted) {
    while (remaining >= plate - 0.0001) {
      result.push(plate)
      remaining = parseFloat((remaining - plate).toFixed(4))
    }
  }

  const perSideLoaded = result.reduce((sum, plate) => sum + plate, 0)
  return {
    plates: result,
    totalKg: parseFloat((barKg + perSideLoaded * 2).toFixed(4)),
    perSideKg: perSideLoaded,
    remainder: remaining,
    achievable: remaining < 0.001,
  }
}

export interface ClosestLbLoadoutResult {
  loadout: PlateLoadout
  targetLb: number
  achievedLb: number
  achievedKg: number
  deltaKg: number
}

export function closestLbLoadout(
  targetKg: number,
  barKg = 20,
  plates: readonly number[] = DEFAULT_LB_PLATE_INVENTORY,
): ClosestLbLoadoutResult {
  const targetLb = kgToLb(targetKg)
  const lbPlatesAsKg = plates.map(lbToKg)
  const loadout = getPlateLoadout(targetKg, barKg, lbPlatesAsKg)

  return {
    loadout,
    targetLb,
    achievedLb: kgToLb(loadout.totalKg),
    achievedKg: loadout.totalKg,
    deltaKg: parseFloat((loadout.totalKg - targetKg).toFixed(2)),
  }
}

export interface PercentRow {
  pct: number
  weightKg: number
}

export function buildPercentRows(e1rmKg: number): PercentRow[] {
  return Array.from({ length: 9 }, (_, index) => {
    const pct = 60 + index * 5
    return {
      pct,
      weightKg: roundTo(e1rmKg * (pct / 100), 2),
    }
  })
}

export interface RpeRow {
  rpe: number
  pct: number
  weightKg: number
}

export function buildRpeRows(reps: number, e1rmKg: number, table: RpeTable = 'rts'): RpeRow[] {
  return RPE_ROWS.flatMap((rpe) => {
    const pct = setPercentage(reps, rpe, table)
    if (pct == null) return []
    return {
      rpe,
      pct,
      weightKg: roundTo(e1rmKg * pct, 2),
    }
  })
}

export function setPercentage(reps: number, rpe?: number | null, table: RpeTable = 'rts'): number | null {
  if (!Number.isInteger(reps)) return null
  if (reps < 1 || reps > 10) return null
  if (rpe != null) {
    if (!(rpe >= 6 && rpe <= 10 && Number.isInteger(rpe * 2))) return null
    return lookupRpePercentage(table, reps, rpe) ?? null
  }
  return lookupRpePercentage(table, reps, 10) ?? null
}

export interface SetE1rmEstimate {
  e1rmKg: number
  pct: number
  method: 'rpe_table' | 'assumed_rpe_10'
}

export function estimateSetE1rm(
  weightKg: number,
  reps: number,
  rpe?: number | null,
  table: RpeTable = 'rts',
): SetE1rmEstimate | null {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return null
  const pct = setPercentage(reps, rpe, table)
  if (!pct) return null
  return {
    e1rmKg: Number((weightKg / pct).toFixed(1)),
    pct,
    method: rpe != null ? 'rpe_table' : 'assumed_rpe_10',
  }
}
