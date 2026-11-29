import type { Sex, WeightEntry } from '@powerlifting/types'
import type { WeeklyAnalysis } from '@/api/analytics'
import { latestBodyweightOnOrBefore } from './bodyweight'
import { calculateDots } from './dots'
import { calculateIpfGl, type IpfGlMode } from './ipfGl'

export function elapsedWeeks(first: string, last: string): number {
  return (Date.parse(last) - Date.parse(first)) / (7 * 24 * 60 * 60 * 1000)
}

export function buildStrengthTrend(
  e1rm: WeeklyAnalysis['e1rm'],
  weights: WeightEntry[],
  sex: Sex | null | undefined,
  fallbackBodyweight: number | null = null,
) {
  const rows = (e1rm?.weekly ?? [])
    .filter(row => row.squat !== null || row.bench !== null || row.deadlift !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(row => {
      const { squat, bench, deadlift, date } = row
      const total = (squat ?? 0) + (bench ?? 0) + (deadlift ?? 0)
      const fullTotal = squat !== null && bench !== null && deadlift !== null
      const benchOnly = squat === null && bench !== null && deadlift === null
      const ipfGlMode: IpfGlMode | null = fullTotal ? 'classic_powerlifting' : benchOnly ? 'classic_bench' : null
      const bw = latestBodyweightOnOrBefore(weights, date, fallbackBodyweight)
      return {
        ...row,
        total,
        dots: sex && bw && fullTotal ? calculateDots(total, bw, sex) : null,
        ipfGl: sex && bw && ipfGlMode ? calculateIpfGl(total, bw, sex, ipfGlMode) : null,
        ipfGlMode,
      }
    })
  if (!rows.length) return null
  const change = (key: 'dots' | 'ipfGl') => {
    const points = rows.flatMap(row => row[key] === null ? [] : [{ date: row.date, value: row[key], mode: row.ipfGlMode }])
    const first = points[0]
    const last = points[points.length - 1]
    if (!first || !last) return null
    if (key === 'ipfGl' && points.some(point => point.mode !== first.mode)) return null
    const weeks = elapsedWeeks(first.date, last.date)
    return weeks > 0 ? Math.round(((last.value - first.value) / weeks) * 100) / 100 : null
  }
  const ipfGlMode = rows.find(row => row.ipfGl !== null)?.ipfGlMode
  const ipfGlChange = change('ipfGl')
  return {
    rows,
    dotsChange: change('dots'),
    ipfGlTrend: ipfGlMode && ipfGlChange !== null ? { change: ipfGlChange, mode: ipfGlMode } : null,
  }
}
