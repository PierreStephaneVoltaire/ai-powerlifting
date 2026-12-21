import type {
  Exercise,
  FailedSetReason,
  PlannedExercise,
  PlannedExerciseAlternative,
  Session,
  SessionAlternative,
  TemplateExercise,
  TemplateExerciseAlternative,
  TemplateSession,
  TemplateSessionAlternative,
} from '@powerlifting/types'

export interface SessionPlanPayload {
  planned_exercises: PlannedExercise[]
  coach_notes?: string
  alternatives?: SessionAlternative[]
  session_id?: string
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export function blankTemplateExerciseAlternative(): TemplateExerciseAlternative {
  return {
    name: '',
    sets: 3,
    reps: 5,
    load_type: 'rpe',
    load_value: 8,
    rpe_target: 8,
    notes: '',
    coach_notes: '',
    rep_unit: 'reps',
  }
}

export function blankTemplateExercise(): TemplateExercise {
  return {
    ...blankTemplateExerciseAlternative(),
    alternatives: [],
  }
}

export function blankTemplateDayAlternative(index: number): TemplateSessionAlternative {
  return {
    id: generateId('alt-day'),
    label: `Alternative ${index + 1}`,
    coach_notes: '',
    exercises: [],
  }
}

export function cloneTemplateExerciseAlternative(
  alt: TemplateExerciseAlternative,
): TemplateExerciseAlternative {
  return {
    name: alt.name ?? '',
    ...(alt.glossary_id ? { glossary_id: alt.glossary_id } : {}),
    sets: alt.sets ?? 3,
    reps: alt.reps ?? null,
    load_type: alt.load_type ?? 'rpe',
    load_value: alt.load_value ?? null,
    rpe_target: alt.rpe_target ?? null,
    notes: alt.notes ?? '',
    coach_notes: alt.coach_notes ?? '',
    ...(alt.rep_mode ? { rep_mode: alt.rep_mode } : {}),
    ...(alt.rep_unit ? { rep_unit: alt.rep_unit } : {}),
    ...(alt.duration_minutes != null ? { duration_minutes: alt.duration_minutes } : {}),
  }
}

export function cloneTemplateExercise(ex: TemplateExercise): TemplateExercise {
  const alternatives = Array.isArray(ex.alternatives)
    ? ex.alternatives.map(cloneTemplateExerciseAlternative)
    : []
  return {
    ...cloneTemplateExerciseAlternative(ex),
    ...(alternatives.length > 0 ? { alternatives } : {}),
  }
}

export function cloneTemplateDayAlternative(
  alt: TemplateSessionAlternative,
): TemplateSessionAlternative {
  return {
    id: alt.id || generateId('alt-day'),
    label: alt.label ?? '',
    coach_notes: alt.coach_notes ?? '',
    exercises: Array.isArray(alt.exercises) ? alt.exercises.map(cloneTemplateExercise) : [],
  }
}

export function cloneTemplateSession(session: TemplateSession): TemplateSession {
  const alternatives = Array.isArray(session.alternatives)
    ? session.alternatives.map(cloneTemplateDayAlternative)
    : []
  return {
    ...session,
    coach_notes: session.coach_notes ?? '',
    exercises: Array.isArray(session.exercises) ? session.exercises.map(cloneTemplateExercise) : [],
    ...(alternatives.length > 0 ? { alternatives } : {}),
  }
}

export function prepareTemplateSessionForSave(session: TemplateSession): TemplateSession {
  const cleanedExercises = session.exercises.map((ex) => {
    const alternatives = (ex.alternatives ?? [])
      .filter((alt) => alt.name.trim().length > 0)
      .map(cloneTemplateExerciseAlternative)
    return {
      ...cloneTemplateExerciseAlternative(ex),
      ...(alternatives.length > 0 ? { alternatives } : {}),
    }
  })
  const cleanedAlternatives = (session.alternatives ?? []).map((alt, index) => ({
    id: alt.id?.trim() || generateId('alt-day'),
    label: alt.label.trim() || `Alternative ${index + 1}`,
    coach_notes: alt.coach_notes ?? '',
    exercises: alt.exercises.map((ex) => {
      const subAlts = (ex.alternatives ?? [])
        .filter((sub) => sub.name.trim().length > 0)
        .map(cloneTemplateExerciseAlternative)
      return {
        ...cloneTemplateExerciseAlternative(ex),
        ...(subAlts.length > 0 ? { alternatives: subAlts } : {}),
      }
    }),
  }))
  return {
    ...session,
    coach_notes: session.coach_notes ?? '',
    exercises: cleanedExercises,
    ...(cleanedAlternatives.length > 0 ? { alternatives: cleanedAlternatives } : { alternatives: [] }),
  }
}

export function clonePlannedExerciseAlternative(
  alt: PlannedExerciseAlternative,
): PlannedExerciseAlternative {
  return {
    ...(alt.id ? { id: alt.id } : {}),
    ...(alt.label ? { label: alt.label } : {}),
    name: alt.name ?? '',
    ...(alt.glossary_id ? { glossary_id: alt.glossary_id } : {}),
    sets: alt.sets ?? 0,
    reps: alt.reps ?? null,
    ...(alt.reps_max !== undefined ? { reps_max: alt.reps_max } : {}),
    ...(alt.set_plan ? { set_plan: alt.set_plan.map((set) => ({ ...set })) } : {}),
    kg: alt.kg ?? null,
    ...(alt.load_source ? { load_source: alt.load_source } : {}),
    ...(alt.rpe_target !== undefined ? { rpe_target: alt.rpe_target } : {}),
    ...(alt.notes !== undefined ? { notes: alt.notes } : {}),
    coach_notes: alt.coach_notes ?? '',
    ...(alt.rep_mode ? { rep_mode: alt.rep_mode } : {}),
    ...(alt.rep_unit ? { rep_unit: alt.rep_unit } : {}),
    ...(alt.duration_minutes != null ? { duration_minutes: alt.duration_minutes } : {}),
    ...(alt.set_ids ? { set_ids: [...alt.set_ids] } : {}),
  }
}

export function clonePlannedExercise(ex: PlannedExercise): PlannedExercise {
  const alternatives = Array.isArray(ex.alternatives)
    ? ex.alternatives.map(clonePlannedExerciseAlternative)
    : []
  return {
    ...clonePlannedExerciseAlternative(ex),
    ...(alternatives.length > 0 ? { alternatives } : {}),
  }
}

export function cloneSessionAlternative(alt: SessionAlternative): SessionAlternative {
  return {
    id: alt.id || generateId('alt-day'),
    label: alt.label ?? '',
    coach_notes: alt.coach_notes ?? '',
    planned_exercises: Array.isArray(alt.planned_exercises)
      ? alt.planned_exercises.map(clonePlannedExercise)
      : [],
  }
}

export function sameDaySessionIndex(
  sessions: Array<{ id?: string; date: string }>,
  sessionArrayIndex: number,
): number {
  const target = sessions[sessionArrayIndex]
  if (!target) return 0
  let count = 0
  for (let i = 0; i < sessionArrayIndex; i += 1) {
    if (sessions[i]?.date === target.date) count += 1
  }
  return count
}

function plannedToAlternative(ex: PlannedExercise): PlannedExerciseAlternative {
  const { alternatives: _ignored, ...rest } = ex
  return clonePlannedExerciseAlternative(rest)
}

function alternativeToPlanned(
  alt: PlannedExerciseAlternative,
  retainedAlternatives: PlannedExerciseAlternative[],
): PlannedExercise {
  const { label: _ignoredLabel, ...rest } = alt
  return {
    ...clonePlannedExerciseAlternative(rest),
    ...(retainedAlternatives.length > 0 ? { alternatives: retainedAlternatives } : {}),
  }
}

export function buildExerciseSwapPayload(
  session: Session,
  plannedIndex: number,
  alternativeIndex: number,
): SessionPlanPayload | null {
  const planned = session.planned_exercises ?? []
  const current = planned[plannedIndex]
  if (!current) return null
  const currentAlts = current.alternatives ?? []
  const chosen = currentAlts[alternativeIndex]
  if (!chosen) return null

  const remainingAlts = currentAlts
    .filter((_, idx) => idx !== alternativeIndex)
    .map(clonePlannedExerciseAlternative)
  const retainedPrevious = plannedToAlternative(current)
  const nextEntry = alternativeToPlanned(chosen, [retainedPrevious, ...remainingAlts])
  const nextPlanned = planned.map((entry, idx) =>
    idx === plannedIndex ? nextEntry : clonePlannedExercise(entry),
  )

  return {
    planned_exercises: nextPlanned,
    ...(session.id ? { session_id: session.id } : {}),
  }
}

function uniqueAlternativeId(base: string, existing: SessionAlternative[]): string {
  const taken = new Set(existing.map((item) => item.id))
  if (!taken.has(base)) return base
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

export function buildDaySwapPayload(
  session: Session,
  alternativeIndex: number,
  activeLabel?: string,
): { payload: SessionPlanPayload; nextActiveLabel: string } | null {
  const currentAlternatives = session.alternatives ?? []
  const chosen = currentAlternatives[alternativeIndex]
  if (!chosen) return null

  const remaining = currentAlternatives
    .filter((_, idx) => idx !== alternativeIndex)
    .map(cloneSessionAlternative)

  const hasPrimaryAlternative = currentAlternatives.some((item) => item.id === 'primary')
  const fallbackLabel = hasPrimaryAlternative ? 'Previous workout' : 'Primary workout'
  const retainedLabel = (activeLabel && activeLabel.trim()) || fallbackLabel
  const retainedBaseId = hasPrimaryAlternative ? 'previous-workout' : 'primary'
  const retainedOption: SessionAlternative = {
    id: uniqueAlternativeId(retainedBaseId, remaining),
    label: retainedLabel,
    coach_notes: session.coach_notes ?? '',
    planned_exercises: (session.planned_exercises ?? []).map(clonePlannedExercise),
  }

  const nextPlanned = (chosen.planned_exercises ?? []).map(clonePlannedExercise)
  const nextCoachNotes = chosen.coach_notes ?? ''
  const nextAlternatives = [retainedOption, ...remaining]

  return {
    payload: {
      planned_exercises: nextPlanned,
      coach_notes: nextCoachNotes,
      alternatives: nextAlternatives,
      ...(session.id ? { session_id: session.id } : {}),
    },
    nextActiveLabel: chosen.label || 'Alternative workout',
  }
}

export function exerciseHasLoggedSets(exercise: Exercise): boolean {
  const statuses = Array.isArray(exercise.set_statuses) ? exercise.set_statuses : []
  if (statuses.some((status) => status !== 'pending')) return true
  if (exercise.rpe != null) return true
  if (Array.isArray(exercise.sets_data) && exercise.sets_data.some((set) => set.rpe != null)) {
    return true
  }
  return false
}

export function sessionHasLoggedSets(session: Session): boolean {
  if (session.completed) return true
  return (session.exercises ?? []).some(exerciseHasLoggedSets)
}

export function buildLoggedExerciseFromPlanned(pe: PlannedExercise): Exercise {
  const plan = pe.set_plan?.length ? pe.set_plan : null
  const setCount = Math.max(0, plan ? plan.length : pe.sets)
  const first = plan?.[0]
  const fallbackReps = pe.reps ?? pe.duration_minutes ?? null
  return {
    id: pe.id || generateId('ex'),
    name: pe.name,
    sets: setCount,
    kg: first ? (first.kg ?? null) : pe.kg,
    load_source: pe.load_source,
    rep_mode: pe.rep_mode,
    rep_unit: pe.rep_unit ?? (pe.duration_minutes != null ? 'minutes' : undefined),
    reps: first ? (first.reps ?? fallbackReps) : fallbackReps,
    ...(plan
      ? {
          sets_data: plan.map((set) => ({
            reps: set.reps ?? fallbackReps,
            kg: set.kg ?? null,
            rpe: null,
          })),
        }
      : {}),
    glossary_id: pe.glossary_id,
    rpe_target: pe.rpe_target,
    notes: pe.notes ?? '',
    set_statuses: Array(setCount).fill('pending'),
    failed_set_reasons: Array.from({ length: setCount }, () => [] as FailedSetReason[]),
  }
}

function plannedMatchKey(item: { id?: string; glossary_id?: string; name?: string }): string {
  return String(item.glossary_id || item.name || '').trim().toLowerCase()
}

export function matchPlannedExercisesToLogged(
  plannedExercises: PlannedExercise[] | undefined,
  loggedExercises: Exercise[],
): {
  byLoggedIndex: Array<{ planned: PlannedExercise; plannedIndex: number } | null>
  unmatched: Array<{ planned: PlannedExercise; plannedIndex: number }>
} {
  const planned = plannedExercises ?? []
  const used = new Set<number>()
  const byLoggedIndex: Array<{ planned: PlannedExercise; plannedIndex: number } | null> =
    loggedExercises.map(() => null)

  loggedExercises.forEach((logged, loggedIndex) => {
    const candidate = planned[loggedIndex]
    if (
      candidate &&
      !used.has(loggedIndex) &&
      ((logged.id && candidate.id && logged.id === candidate.id) ||
        plannedMatchKey(logged) === plannedMatchKey(candidate))
    ) {
      used.add(loggedIndex)
      byLoggedIndex[loggedIndex] = { planned: candidate, plannedIndex: loggedIndex }
    }
  })

  loggedExercises.forEach((logged, loggedIndex) => {
    if (byLoggedIndex[loggedIndex]) return
    const key = plannedMatchKey(logged)
    if (!key) return
    const matchIndex = planned.findIndex(
      (candidate, candidateIndex) => !used.has(candidateIndex) && plannedMatchKey(candidate) === key,
    )
    if (matchIndex >= 0) {
      used.add(matchIndex)
      byLoggedIndex[loggedIndex] = { planned: planned[matchIndex], plannedIndex: matchIndex }
    }
  })

  const unmatched: Array<{ planned: PlannedExercise; plannedIndex: number }> = []
  planned.forEach((entry, plannedIndex) => {
    if (!used.has(plannedIndex)) unmatched.push({ planned: entry, plannedIndex })
  })

  return { byLoggedIndex, unmatched }
}

export function syncUnloggedExercisesWithPlan(session: Session): Session {
  if (session.completed || !(session.planned_exercises?.length)) return session
  if (!sessionHasLoggedSets(session)) {
    return {
      ...session,
      exercises: session.planned_exercises.map((pe, idx) => {
        const existingNotes = session.exercises[idx]?.notes
        const built = buildLoggedExerciseFromPlanned(pe)
        return existingNotes ? { ...built, notes: existingNotes } : built
      }),
    }
  }

  const nextExercises = session.exercises.map((ex, idx) => {
    if (exerciseHasLoggedSets(ex)) return ex
    const planned = session.planned_exercises?.[idx]
    if (!planned) return ex
    const exKey = plannedMatchKey(ex)
    if (!exKey || exKey === plannedMatchKey(planned)) return ex
    const cameFromAlternative = (planned.alternatives ?? []).some(
      (alt) => plannedMatchKey(alt) === exKey,
    )
    if (!cameFromAlternative) return ex
    const built = buildLoggedExerciseFromPlanned(planned)
    return ex.notes ? { ...built, notes: ex.notes } : built
  })

  return { ...session, exercises: nextExercises }
}

export function applySessionPlanToLocalSession(
  session: Session,
  payload: SessionPlanPayload,
  options?: { swappedPlannedIndex?: number; preserveExistingExercises?: boolean },
): Session {
  const nextSession: Session = {
    ...session,
    planned_exercises: payload.planned_exercises.map(clonePlannedExercise),
    ...(payload.coach_notes !== undefined ? { coach_notes: payload.coach_notes } : {}),
    ...(payload.alternatives !== undefined
      ? { alternatives: payload.alternatives.map(cloneSessionAlternative) }
      : {}),
  }

  if (options?.preserveExistingExercises || session.completed) {
    return nextSession
  }

  if (options?.swappedPlannedIndex !== undefined) {
    const { byLoggedIndex } = matchPlannedExercisesToLogged(
      session.planned_exercises,
      session.exercises,
    )
    const loggedIdx = byLoggedIndex.findIndex(
      (match) => match?.plannedIndex === options.swappedPlannedIndex,
    )
    const replacement = payload.planned_exercises[options.swappedPlannedIndex]
    if (loggedIdx >= 0 && replacement && !exerciseHasLoggedSets(session.exercises[loggedIdx])) {
      const existingNotes = session.exercises[loggedIdx].notes
      const built = buildLoggedExerciseFromPlanned(replacement)
      nextSession.exercises = session.exercises.map((ex, idx) =>
        idx === loggedIdx ? { ...built, notes: existingNotes || built.notes } : ex,
      )
    }
    return nextSession
  }

  if (!sessionHasLoggedSets(session)) {
    nextSession.exercises = payload.planned_exercises.map(buildLoggedExerciseFromPlanned)
  }

  return nextSession
}
