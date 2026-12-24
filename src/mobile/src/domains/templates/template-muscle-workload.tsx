import type { GlossaryExercise, MuscleGroup, Template } from '@powerlifting/types'
import { useEffect, useMemo, useState } from 'react'
import { fetchGlossary } from '@/domains/glossary'
import { MuscleWorkloadMap } from '@/ui/muscle-workload-map'

const MULTIPLIERS = { primary: 1, secondary: 0.5, tertiary: 0.25 } as const

function normalize(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

function weekCount(template: Template): number {
  const lastWeek = Math.max(0, ...template.sessions.map(session => session.week_number || 0))
  return Math.max(1, lastWeek || template.meta.estimated_weeks || 1)
}

function averageWeeklySets(template: Template, glossary: GlossaryExercise[]): Partial<Record<MuscleGroup, number>> {
  const lookup = new Map<string, GlossaryExercise>()
  for (const entry of glossary) {
    lookup.set(entry.id, entry)
    lookup.set(normalize(entry.name), entry)
  }
  const totals: Partial<Record<MuscleGroup, number>> = {}
  for (const session of template.sessions) {
    for (const exercise of session.exercises) {
      if (exercise.distance_km != null || exercise.load_type === 'distance' || exercise.load_type === 'duration' || (exercise.rep_unit && exercise.rep_unit !== 'reps')) continue
      const entry = lookup.get(exercise.glossary_id ?? '') ?? lookup.get(normalize(exercise.name))
      if (!entry) continue
      const sets = Number(exercise.sets) || 0
      if (sets <= 0) continue
      const groups: [MuscleGroup[], number][] = [
        [entry.primary_muscles ?? [], MULTIPLIERS.primary],
        [entry.secondary_muscles ?? [], MULTIPLIERS.secondary],
        [entry.tertiary_muscles ?? [], MULTIPLIERS.tertiary],
      ]
      for (const [muscles, multiplier] of groups) {
        for (const muscle of muscles) totals[muscle] = (totals[muscle] ?? 0) + sets * multiplier
      }
    }
  }
  const weeks = weekCount(template)
  return Object.fromEntries(Object.entries(totals).map(([muscle, sets]) => [muscle, (sets ?? 0) / weeks])) as Partial<
    Record<MuscleGroup, number>
  >
}

export function TemplateMuscleWorkload({ template }: { template: Template }) {
  const [glossary, setGlossary] = useState<GlossaryExercise[]>([])

  useEffect(() => {
    let active = true
    fetchGlossary()
      .then(entries => { if (active) setGlossary(entries) })
      .catch(() => undefined)
    return () => { active = false }
  }, [])

  const setsPerWeek = useMemo(() => averageWeeklySets(template, glossary), [template, glossary])
  const weeks = weekCount(template)
  if (Object.keys(setsPerWeek).length === 0) return null

  return (
    <MuscleWorkloadMap
      setsPerWeek={setsPerWeek}
      analysisWeeks={weeks}
      subtitle={`Average weighted sets per week across the ${weeks}-week program`}
      testID="template-muscle-workload"
    />
  )
}
