import type { LiftProfile } from '@powerlifting/types'
import {
  LIFT_PROFILE_FIELDS,
  type LiftProfileDiscipline,
  type LiftProfileFieldDefinition,
} from './lift-profile-options'

export const MULTIPLIER_MIN = 0.85
export const MULTIPLIER_MAX = 1.1
export const COEFFICIENT_MIN = 0.8
export const COEFFICIENT_MAX = 1.3

export function clampMultiplier(value: number): number {
  return Math.min(MULTIPLIER_MAX, Math.max(MULTIPLIER_MIN, value))
}

export function clampCoefficient(value: number): number {
  return Math.min(COEFFICIENT_MAX, Math.max(COEFFICIENT_MIN, value))
}

export function liftProfileFields(discipline: LiftProfileDiscipline): LiftProfileFieldDefinition[] {
  return LIFT_PROFILE_FIELDS[discipline]
}

export function lockedValue(
  field: LiftProfileFieldDefinition,
  options: Record<string, string | undefined>,
): string | null {
  if (!field.locked) return null
  const matches = Object.entries(field.locked.when).every(
    ([key, value]) => options[key] === value,
  )
  return matches ? field.locked.value : null
}

export function cleanOptions(
  discipline: LiftProfileDiscipline,
  raw: Record<string, string | undefined>,
): Record<string, string> {
  const fields = liftProfileFields(discipline)
  const cleaned: Record<string, string> = {}
  for (const field of fields) {
    let value = raw[field.key]
    if (typeof value === 'string' && field.legacy && field.legacy[value] !== undefined) {
      value = field.legacy[value] ?? undefined
    }
    const locked = lockedValue(field, raw)
    if (locked != null) {
      cleaned[field.key] = locked
      continue
    }
    if (value == null || value === '') {
      delete cleaned[field.key]
      continue
    }
    const option = field.options.find((entry) => entry.value === value)
    cleaned[field.key] = option ? option.value : value
  }
  return cleaned
}

export function missingOptions(
  discipline: LiftProfileDiscipline,
  options: Record<string, string | undefined>,
): string[] {
  return liftProfileFields(discipline)
    .filter((field) => lockedValue(field, options) == null && !options[field.key])
    .map((field) => field.key)
}

export function defaultLiftProfile(lift: LiftProfileDiscipline): LiftProfile {
  return {
    lift,
    options: {},
    volume_tolerance: 'moderate',
  }
}

export function normalizeLiftProfile(
  discipline: LiftProfileDiscipline,
  raw: Partial<LiftProfile> | undefined,
): LiftProfile {
  const profile = raw ?? {}
  const options = cleanOptions(discipline, (profile.options ?? {}) as Record<string, string | undefined>)
  const normalized: LiftProfile = {
    lift: discipline,
    options,
    volume_tolerance: profile.volume_tolerance ?? 'moderate',
  }
  if (profile.e1rm_multiplier != null && Number.isFinite(profile.e1rm_multiplier)) {
    normalized.e1rm_multiplier = clampMultiplier(profile.e1rm_multiplier)
  }
  if (profile.stimulus_coefficient != null && Number.isFinite(profile.stimulus_coefficient)) {
    normalized.stimulus_coefficient = clampCoefficient(profile.stimulus_coefficient)
  }
  if (profile.notes?.trim()) {
    normalized.notes = profile.notes.trim()
  }
  if (profile.recovery_half_life_days != null && Number.isFinite(profile.recovery_half_life_days)) {
    normalized.recovery_half_life_days = Math.max(1, Math.min(42, Math.round(profile.recovery_half_life_days)))
  }
  if (profile.recovery_half_life_source === 'manual_override') {
    normalized.recovery_half_life_source = 'manual_override'
  }
  return normalized
}

export function normalizeLiftProfiles(
  profiles: Partial<Record<LiftProfileDiscipline, Partial<LiftProfile> | undefined>>,
): Record<LiftProfileDiscipline, LiftProfile> {
  return {
    bench: normalizeLiftProfile('bench', profiles.bench),
    squat: normalizeLiftProfile('squat', profiles.squat),
    deadlift: normalizeLiftProfile('deadlift', profiles.deadlift),
  }
}

export function mergeLiftProfiles(
  profiles: Record<LiftProfileDiscipline, LiftProfile>,
): Record<string, unknown> {
  return {
    bench: profiles.bench,
    squat: profiles.squat,
    deadlift: profiles.deadlift,
  }
}

export function suggestionDifference(
  current: number,
  suggested: number,
): number {
  return Math.abs(clampMultiplier(current) - clampMultiplier(suggested))
}
