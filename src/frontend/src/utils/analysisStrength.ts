import type { Sex, WeightEntry } from '@powerlifting/types'
import type { WeeklyAnalysis } from '@/api/analytics'
import { latestBodyweightOnOrBefore } from './bodyweight'
import { calculateDots } from './dots'
import { calculateIpfGl, type IpfGlMode } from './ipfGl'

export interface StrengthTrendRow {
  week: number
  date: string
  squat: number | null
  bench: number | null
  deadlift: number | null
  effectiveSquat: number | null
  effectiveBench: number | null
  effectiveDeadlift: number | null
  carried: {
    squat: boolean
    bench: boolean
    deadlift: boolean
  }
  total: number
  dots: number | null
  ipfGl: number | null
  ipfGlMode: IpfGlMode | null
}

export function elapsedWeeks(first: string, last: string): number {
  return (Date.parse(last) - Date.parse(first)) / (7 * 24 * 60 * 60 * 1000)
}

function ratePerWeek(points: Array<{ date: string; value: number }>): number | null {
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last) return null
  const weeks = elapsedWeeks(first.date, last.date)
  return weeks > 0 ? Math.round(((last.value - first.value) / weeks) * 100) / 100 : null
}

export function buildStrengthTrend(
  e1rm: WeeklyAnalysis['e1rm'],
  weights: WeightEntry[],
  sex: Sex | null | undefined,
  fallbackBodyweight: number | null = null,
) {
  const carried = {
    squat: e1rm?.prior?.squat ?? null,
    bench: e1rm?.prior?.bench ?? null,
    deadlift: e1rm?.prior?.deadlift ?? null,
  }
  const rows: StrengthTrendRow[] = (e1rm?.weekly ?? [])
    .filter(row => row.squat !== null || row.bench !== null || row.deadlift !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week)
    .map(row => {
      if (row.squat !== null) carried.squat = row.squat
      if (row.bench !== null) carried.bench = row.bench
      if (row.deadlift !== null) carried.deadlift = row.deadlift
      const effectiveSquat = carried.squat
      const effectiveBench = carried.bench
      const effectiveDeadlift = carried.deadlift
      const total = Math.round(((effectiveSquat ?? 0) + (effectiveBench ?? 0) + (effectiveDeadlift ?? 0)) * 10) / 10
      const fullTotal = effectiveSquat !== null && effectiveBench !== null && effectiveDeadlift !== null
      const benchOnly = effectiveSquat === null && effectiveBench !== null && effectiveDeadlift === null
      const ipfGlMode: IpfGlMode | null = fullTotal ? 'classic_powerlifting' : benchOnly ? 'classic_bench' : null
      const bw = latestBodyweightOnOrBefore(weights, row.date, fallbackBodyweight)
      return {
        ...row,
        effectiveSquat,
        effectiveBench,
        effectiveDeadlift,
        carried: {
          squat: row.squat === null && effectiveSquat !== null,
          bench: row.bench === null && effectiveBench !== null,
          deadlift: row.deadlift === null && effectiveDeadlift !== null,
        },
        total,
        dots: sex && bw && fullTotal ? calculateDots(total, bw, sex) : null,
        ipfGl: sex && bw && ipfGlMode ? calculateIpfGl(total, bw, sex, ipfGlMode) : null,
        ipfGlMode,
      }
    })
  if (!rows.length) return null
  const dotsPoints = rows.flatMap(row => row.dots === null ? [] : [{ date: row.date, value: row.dots }])
  const powerliftingGl = rows.flatMap(row =>
    row.ipfGl !== null && row.ipfGlMode === 'classic_powerlifting' ? [{ date: row.date, value: row.ipfGl }] : [],
  )
  const benchGl = rows.flatMap(row =>
    row.ipfGl !== null && row.ipfGlMode === 'classic_bench' ? [{ date: row.date, value: row.ipfGl }] : [],
  )
  const preferredGl: { mode: IpfGlMode; points: Array<{ date: string; value: number }> } | null =
    powerliftingGl.length >= 2
      ? { mode: 'classic_powerlifting', points: powerliftingGl }
      : benchGl.length >= 2
        ? { mode: 'classic_bench', points: benchGl }
        : null
  const ipfGlChange = preferredGl ? ratePerWeek(preferredGl.points) : null
  return {
    rows,
    dotsChange: ratePerWeek(dotsPoints),
    ipfGlTrend: preferredGl && ipfGlChange !== null ? { change: ipfGlChange, mode: preferredGl.mode } : null,
  }
}
