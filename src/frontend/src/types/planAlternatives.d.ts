import type {
  LoadSource,
  LoadType,
  PlannedExercise,
  PlannedSet,
  RepUnit,
  TemplateExercise,
} from '@powerlifting/types'

declare module '@powerlifting/types' {
  export interface TemplateExerciseAlternative {
    name: string
    glossary_id?: string
    sets: number
    reps: number | null
    load_type: LoadType
    load_value: number | null
    rpe_target: number | null
    notes: string
    coach_notes?: string
    rep_mode?: 'amrap'
    rep_unit?: RepUnit
    duration_minutes?: number
    distance_km?: number | null
  }

  export interface TemplateSessionAlternative {
    id: string
    label: string
    coach_notes?: string
    exercises: TemplateExercise[]
  }

  export interface PlannedExerciseAlternative {
    id?: string
    label?: string
    name: string
    glossary_id?: string
    sets: number
    reps: number | null
    reps_max?: number | null
    set_plan?: PlannedSet[]
    kg: number | null
    load_source?: LoadSource | 'distance'
    load_type?: LoadType
    load_value?: number | null
    rpe_target?: number | null
    notes?: string
    coach_notes?: string
    rep_mode?: 'amrap'
    rep_unit?: RepUnit
    duration_minutes?: number
    distance_km?: number | null
    set_ids?: string[]
  }

  export interface SessionAlternative {
    id: string
    label: string
    coach_notes?: string
    planned_exercises: PlannedExercise[]
  }

  export interface TemplateExercise {
    coach_notes?: string
    alternatives?: TemplateExerciseAlternative[]
  }

  export interface TemplateSession {
    coach_notes?: string
    alternatives?: TemplateSessionAlternative[]
  }

  export interface PlannedExercise {
    load_type?: LoadType
    load_value?: number | null
    coach_notes?: string
    alternatives?: PlannedExerciseAlternative[]
  }

  export interface Session {
    coach_notes?: string
    alternatives?: SessionAlternative[]
  }
}
