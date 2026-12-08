import { getDevicePrefs } from '@/domains/settings'
import { toDisplayWeight, type WeightUnit } from '@/lib/units'

export const DASH = '--'

export function formatNumber(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits))
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits)
}

export function formatMetricValue(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH
  return formatNumber(value, 1)
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH
  return `${formatNumber(value * 100, digits)}%`
}

export function formatSigned(value: number | null | undefined, digits = 1, suffix = ''): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH
  const sign = value > 0 ? '+' : ''
  return `${sign}${formatNumber(value, digits)}${suffix}`
}

export function formatKg(kg: number | null | undefined, unit?: WeightUnit): string {
  if (typeof kg !== 'number' || !Number.isFinite(kg)) return DASH
  const activeUnit = unit ?? getDevicePrefs().unit
  return `${formatNumber(toDisplayWeight(kg, activeUnit), 1)} ${activeUnit}`
}

export function formatCompactCount(value: number): string {
  return value.toLocaleString('en-US')
}

export function formatDateLabel(iso: string | null | undefined): string {
  if (!iso) return DASH
  return iso.slice(0, 10)
}

export function formatGeneratedDate(iso: string | null | undefined): string {
  if (!iso) return DASH
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return iso
  return parsed.toLocaleDateString()
}

export function titleCase(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase())
}
