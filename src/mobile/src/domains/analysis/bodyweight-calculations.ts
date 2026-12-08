import type { Program, WeightEntry } from '@powerlifting/types'

export function calculateBodyweightTrend(program: Program, weights: WeightEntry[], start: string, end: string) {
    const byDate = new Map<string, number>()
    for (const entry of weights) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(entry.date) && Number.isFinite(entry.kg) && entry.kg > 0) byDate.set(entry.date, entry.kg)
    }
    for (const session of [...(program.sessions ?? [])].sort((a, b) => a.date.localeCompare(b.date))) {
      if ((session.block ?? 'current') !== 'current' || session.status === 'skipped' || session.date < start || session.date > end) continue
      if (/^\d{4}-\d{2}-\d{2}$/.test(session.date) && typeof session.body_weight_kg === 'number' && Number.isFinite(session.body_weight_kg) && session.body_weight_kg > 0) byDate.set(session.date, session.body_weight_kg)
    }
    const sorted = [...byDate].filter(([date]) => date <= end).sort(([a], [b]) => a.localeCompare(b))
    const window = sorted.filter(([date]) => date >= start)
    const entries = window.length >= 2 ? window : sorted
    if (entries.length < 2) return null
    const first = entries[0]
    const last = entries[entries.length - 1]
    const weeks = (Date.parse(last[0]) - Date.parse(first[0])) / 604800000
    return { latest: last[1], delta: weeks > 0 ? (last[1] - first[1]) / weeks : null, entries: entries.slice(-8) }
}
