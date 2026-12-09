import type { Program, Sex, WeightEntry } from '@powerlifting/types'
import { calculateDots } from '@/domains/competitions/dots'
import { calculateIpfGl } from '@/lib/ipf-gl'
import type { WeeklyAnalysis } from './types'

export function strengthTrend(e1rm: WeeklyAnalysis['e1rm'], weights: WeightEntry[], program: Program, start: string, end: string, sex: Sex | null) {
  const byDate = new Map<string, number>()
  for (const entry of weights) if (/^\d{4}-\d{2}-\d{2}$/.test(entry.date) && Number.isFinite(entry.kg) && entry.kg > 0) byDate.set(entry.date, entry.kg)
  const sessions = [...(program.sessions ?? [])].filter(s => (s.block ?? 'current') === 'current' && s.status !== 'skipped' && s.date >= start && s.date <= end).sort((a, b) => a.date.localeCompare(b.date))
  for (const session of sessions) if (/^\d{4}-\d{2}-\d{2}$/.test(session.date) && typeof session.body_weight_kg === 'number' && Number.isFinite(session.body_weight_kg) && session.body_weight_kg > 0) byDate.set(session.date, session.body_weight_kg)
  const entries = [...byDate].sort(([a], [b]) => a.localeCompare(b))
  const fallback = [...sessions].reverse().find(s => typeof s.body_weight_kg === 'number')?.body_weight_kg ?? weights[weights.length - 1]?.kg ?? program.meta.current_body_weight_kg ?? null
  const carried = { squat: e1rm?.prior?.squat ?? null, bench: e1rm?.prior?.bench ?? null, deadlift: e1rm?.prior?.deadlift ?? null }
  const rows = [...(e1rm?.weekly ?? [])].filter(row => row.squat !== null || row.bench !== null || row.deadlift !== null).sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week).map(row => {
    for (const lift of ['squat', 'bench', 'deadlift'] as const) if (row[lift] !== null) carried[lift] = row[lift]
    const lifts = { ...carried }
    const total = Math.round(((lifts.squat ?? 0) + (lifts.bench ?? 0) + (lifts.deadlift ?? 0)) * 10) / 10
    const full = lifts.squat !== null && lifts.bench !== null && lifts.deadlift !== null
    const mode = full ? 'classic_powerlifting' : lifts.squat === null && lifts.bench !== null && lifts.deadlift === null ? 'classic_bench' : null
    const weight = [...entries].reverse().find(([date]) => date <= row.date)?.[1] ?? fallback
    const ipfGl = sex && weight && mode ? calculateIpfGl(total, weight, sex, mode) : null
    return { ...row, lifts, total, mode, ipfGl, dots: sex && weight && full ? calculateDots(total, weight, sex) : null }
  })
  const rate = (points: { date: string; value: number }[]) => {
    if (points.length < 2) return null
    const first = points[0], last = points[points.length - 1]
    const weeks = (Date.parse(last.date) - Date.parse(first.date)) / 604800000
    return weeks > 0 ? Math.round((last.value - first.value) / weeks * 100) / 100 : null
  }
  const dotsChange = rate(rows.flatMap(row => row.dots == null ? [] : [{ date: row.date, value: row.dots }]))
  const glPoints = (mode: 'classic_powerlifting' | 'classic_bench') => rows.flatMap(row => row.mode === mode && row.ipfGl !== null ? [{ date: row.date, value: row.ipfGl }] : [])
  const power = glPoints('classic_powerlifting'), bench = glPoints('classic_bench')
  const mode = power.length >= 2 ? 'classic_powerlifting' : bench.length >= 2 ? 'classic_bench' : null
  return { rows, dotsChange, ipfGlTrend: mode ? { mode, change: rate(mode === 'classic_powerlifting' ? power : bench) } : null }
}
