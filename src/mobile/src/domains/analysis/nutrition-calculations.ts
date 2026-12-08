import type { DietNote, Program } from '@powerlifting/types'
import type { StringKey } from '@/i18n/strings'
import { currentBlockId, recordBlock } from '@/domains/biometrics/block-scope'
import { trainingWeekStartForDate, weekStartForBlock } from './windows'

const metrics: { key: keyof DietNote; label: StringKey; digits: number; suffix: string }[] = [
  { key: 'avg_daily_calories', label: 'biometrics.calories', digits: 0, suffix: '' },
  { key: 'avg_protein_g', label: 'biometrics.protein', digits: 0, suffix: 'g' },
  { key: 'avg_carb_g', label: 'biometrics.carbs', digits: 0, suffix: 'g' },
  { key: 'avg_fat_g', label: 'biometrics.fat', digits: 0, suffix: 'g' },
  { key: 'water_intake', label: 'biometrics.water', digits: 1, suffix: '' },
  { key: 'avg_sleep_hours', label: 'biometrics.sleep', digits: 1, suffix: 'h' },
]

export function calculateNutritionTrend(program: Program, start: string, end: string) {
    const notes = (program.diet_notes ?? []).filter(note => recordBlock(note, 'diet_notes', program) === currentBlockId(program) && note.date >= start && note.date <= end).sort((a, b) => a.date.localeCompare(b.date))
    if (!notes.length) return null
    const weekly = new Map<string, DietNote[]>()
    for (const note of notes) {
      const key = trainingWeekStartForDate(note.date, program.meta.program_start, weekStartForBlock(program))
      weekly.set(key, [...(weekly.get(key) ?? []), note])
    }
    const values = metrics.map(metric => {
      const numbers = notes.map(note => note[metric.key]).filter((value): value is number => typeof value === 'number')
      const average = numbers.length ? Math.round(numbers.reduce((a, b) => a + b, 0) / numbers.length * 10 ** metric.digits) / 10 ** metric.digits : null
      const points = [...weekly].sort(([a], [b]) => a.localeCompare(b)).flatMap(([date, entries]) => {
        const nums = entries.map(note => note[metric.key]).filter((value): value is number => typeof value === 'number')
        return nums.length ? [{ date, value: nums.reduce((a, b) => a + b, 0) / nums.length }] : []
      })
      const weeks = points.length > 1 ? (Date.parse(points[points.length - 1].date) - Date.parse(points[0].date)) / 604800000 : 0
      const delta = weeks > 0 ? Math.round(((points[points.length - 1].value - points[0].value) / weeks) * 10) / 10 : null
      return { ...metric, average, delta, points }
    })
    return { values, waterUnit: notes.find(note => note.water_intake != null)?.water_unit ?? 'litres', consistency: Math.round(notes.filter(note => note.consistent).length / notes.length * 100) }
}
