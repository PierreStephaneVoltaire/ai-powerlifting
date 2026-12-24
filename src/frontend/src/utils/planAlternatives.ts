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
    ...(alt.distance_km != null ? { distance_km: alt.distance_km } : {}),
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
    ...(alt.load_type ? { load_type: alt.load_type } : {}),
    ...(alt.load_value !== undefined ? { load_value: alt.load_value } : {}),
    ...(alt.rpe_target !== undefined ? { rpe_target: alt.rpe_target } : {}),
    ...(alt.notes !== undefined ? { notes: alt.notes } : {}),
    coach_notes: alt.coach_notes ?? '',
    ...(alt.rep_mode ? { rep_mode: alt.rep_mode } : {}),
    ...(alt.rep_unit ? { rep_unit: alt.rep_unit } : {}),
    ...(alt.duration_minutes != null ? { duration_minutes: alt.duration_minutes } : {}),
    ...(alt.distance_km != null ? { distance_km: alt.distance_km } : {}),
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

type PlanExerciseLike = Pick<
  PlannedExerciseAlternative,
  | 'id'
  | 'name'
  | 'glossary_id'
  | 'sets'
  | 'reps'
  | 'set_plan'
  | 'kg'
  | 'rpe_target'
  | 'notes'
  | 'rep_mode'
  | 'rep_unit'
  | 'duration_minutes'
  | 'distance_km'
>

function normalizedText(value?: string | null): string {
  return String(value ?? '').trim().toLowerCase()
}

function effectiveRepUnit(item: { rep_unit?: Exercise['rep_unit']; duration_minutes?: number; distance_km?: number | null }): string {
  return item.rep_unit ?? (item.duration_minutes != null ? 'minutes' : 'reps')
}

function expectedPrescriptionSets(
  source: PlanExerciseLike,
): Array<{ reps: number | null; kg: number | null }> {
  const plan = source.set_plan?.length ? source.set_plan : null
  const fallbackReps = source.reps ?? source.duration_minutes ?? null
  if (plan) {
    return plan.map((set) => ({
      reps: set.reps ?? fallbackReps,
      kg: set.kg ?? null,
    }))
  }
  const setCount = Math.max(0, Math.round(Number(source.sets) || 0))
  return Array.from({ length: setCount }, () => ({
    reps: fallbackReps,
    kg: source.kg ?? null,
  }))
}

export function exerciseHasLoggedSets(exercise: Exercise): boolean {
  const statuses = Array.isArray(exercise.set_statuses) ? exercise.set_statuses : []
  if (statuses.some((status) => status !== 'pending')) return true
  if (exercise.rpe != null) return true
  if (Array.isArray(exercise.sets_data) && exercise.sets_data.some((set) => set.rpe != null)) {
    return true
  }
  if (
    Array.isArray(exercise.failed_set_reasons) &&
    exercise.failed_set_reasons.some((reasons) => Array.isArray(reasons) && reasons.length > 0)
  ) {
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
    distance_km: pe.distance_km,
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

function matchPlannedKeyOrId(
  logged: { id?: string; glossary_id?: string; name?: string },
  candidate: { id?: string; glossary_id?: string; name?: string },
): boolean {
  if (logged.id && candidate.id && logged.id === candidate.id) return true
  const loggedKey = plannedMatchKey(logged)
  const candidateKey = plannedMatchKey(candidate)
  return Boolean(loggedKey) && loggedKey === candidateKey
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
    if (candidate && !used.has(loggedIndex) && matchPlannedKeyOrId(logged, candidate)) {
      used.add(loggedIndex)
      byLoggedIndex[loggedIndex] = { planned: candidate, plannedIndex: loggedIndex }
    }
  })

  loggedExercises.forEach((logged, loggedIndex) => {
    if (byLoggedIndex[loggedIndex]) return
    const matchIndex = planned.findIndex(
      (candidate, candidateIndex) => !used.has(candidateIndex) && matchPlannedKeyOrId(logged, candidate),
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

function matchesPlanIdentity(exercise: Exercise, source: PlanExerciseLike): boolean {
  const exerciseName = normalizedText(exercise.name)
  const sourceName = normalizedText(source.name)
  if (!exerciseName || exerciseName !== sourceName) return false
  const exerciseGlossary = normalizedText(exercise.glossary_id)
  const sourceGlossary = normalizedText(source.glossary_id)
  if (exerciseGlossary && sourceGlossary && exerciseGlossary !== sourceGlossary) return false
  return true
}

function isUntouchedMatchForPlan(
  exercise: Exercise,
  source: PlanExerciseLike,
  options?: { requireMatchingNotes?: boolean },
): boolean {
  if (exerciseHasLoggedSets(exercise)) return false
  if (!matchesPlanIdentity(exercise, source)) return false

  const expectedSets = expectedPrescriptionSets(source)
  const expectedCount = expectedSets.length
  if (Number(exercise.sets) !== expectedCount) return false

  if (
    Array.isArray(exercise.set_statuses) &&
    exercise.set_statuses.length > 0 &&
    exercise.set_statuses.length !== expectedCount
  ) {
    return false
  }

  if ((exercise.rep_mode ?? undefined) !== (source.rep_mode ?? undefined)) return false
  if (effectiveRepUnit(exercise) !== effectiveRepUnit(source)) return false
  if (
    exercise.rpe_target != null &&
    source.rpe_target != null &&
    exercise.rpe_target !== source.rpe_target
  ) {
    return false
  }

  const exerciseReps = exercise.reps ?? exercise.duration_minutes ?? null
  const exerciseKg = exercise.kg ?? null
  const fallbackReps = source.reps ?? source.duration_minutes ?? null
  const firstExpected = expectedSets[0]
  if (firstExpected) {
    if (exerciseReps !== firstExpected.reps || exerciseKg !== firstExpected.kg) return false
  } else if (exerciseReps !== fallbackReps || exerciseKg !== (source.kg ?? null)) {
    return false
  }

  if (Array.isArray(exercise.sets_data) && exercise.sets_data.length > 0) {
    if (exercise.sets_data.length !== expectedCount) return false
    for (let i = 0; i < expectedCount; i += 1) {
      const actual = exercise.sets_data[i]
      const expected = expectedSets[i]
      if (
        (actual.reps ?? null) !== expected.reps ||
        (actual.kg ?? null) !== expected.kg ||
        actual.rpe != null
      ) {
        return false
      }
    }
  } else if (source.set_plan?.length) {
    if (expectedSets.some((expected) => expected.reps !== exerciseReps || expected.kg !== exerciseKg)) {
      return false
    }
  }

  if (options?.requireMatchingNotes) {
    const exerciseNotes = exercise.notes ?? ''
    const sourceNotes = source.notes ?? ''
    if (exerciseNotes !== sourceNotes) return false
  }

  return true
}

function buildReplacementExercise(
  replacement: PlannedExercise,
  existing: Exercise,
  matchedSource: PlanExerciseLike,
): Exercise {
  const built = buildLoggedExerciseFromPlanned(replacement)
  const nextId =
    replacement.id ||
    (existing.id && existing.id !== matchedSource.id ? existing.id : built.id)
  const sourceNotes = matchedSource.notes ?? ''
  const preservedNotes =
    existing.notes && existing.notes !== sourceNotes ? existing.notes : built.notes
  return {
    ...built,
    id: nextId,
    notes: preservedNotes,
  }
}

function allExercisesUntouchedMatchesForPlan(
  exercises: Exercise[],
  plan: PlannedExercise[] | undefined,
): boolean {
  if (!plan || plan.length === 0 || exercises.length !== plan.length) return false
  const { byLoggedIndex, unmatched } = matchPlannedExercisesToLogged(plan, exercises)
  if (unmatched.length > 0) return false
  return byLoggedIndex.every(
    (match, idx) =>
      match !== null &&
      isUntouchedMatchForPlan(exercises[idx], match.planned, { requireMatchingNotes: true }),
  )
}

function replaceUntouchedDayExercises(
  existingExercises: Exercise[],
  nextPlan: PlannedExercise[],
): Exercise[] {
  const used = new Set<number>()
  return nextPlan.map((planned) => {
    const matchIndex = existingExercises.findIndex(
      (ex, idx) =>
        !used.has(idx) && isUntouchedMatchForPlan(ex, planned, { requireMatchingNotes: true }),
    )
    if (matchIndex >= 0) {
      used.add(matchIndex)
      return existingExercises[matchIndex]
    }
    return buildLoggedExerciseFromPlanned(planned)
  })
}

export function syncUnloggedExercisesWithPlan(session: Session): Session {
  if (session.completed || !(session.planned_exercises?.length)) return session
  if (session.exercises.length === 0) {
    return {
      ...session,
      exercises: session.planned_exercises.map(buildLoggedExerciseFromPlanned),
    }
  }

  const { byLoggedIndex, unmatched } = matchPlannedExercisesToLogged(
    session.planned_exercises,
    session.exercises,
  )
  if (unmatched.length === 0) return session

  const matchesRetainedDay = (session.alternatives ?? []).some((alt) =>
    allExercisesUntouchedMatchesForPlan(session.exercises, alt.planned_exercises),
  )
  if (matchesRetainedDay) {
    return {
      ...session,
      exercises: replaceUntouchedDayExercises(session.exercises, session.planned_exercises),
    }
  }

  const unmatchedByIndex = new Map<number, PlannedExercise>()
  for (const item of unmatched) {
    unmatchedByIndex.set(item.plannedIndex, item.planned)
  }
  const usedUnmatched = new Set<number>()
  let changed = false

  const nextExercises = session.exercises.map((ex, idx) => {
    if (byLoggedIndex[idx] !== null || exerciseHasLoggedSets(ex)) return ex

    const sameIndexPlanned = unmatchedByIndex.get(idx)
    if (sameIndexPlanned && !usedUnmatched.has(idx)) {
      const matchedAlt = (sameIndexPlanned.alternatives ?? []).find((alt) =>
        isUntouchedMatchForPlan(ex, alt),
      )
      if (matchedAlt) {
        usedUnmatched.add(idx)
        changed = true
        return buildReplacementExercise(sameIndexPlanned, ex, matchedAlt)
      }
    }

    for (const item of unmatched) {
      if (usedUnmatched.has(item.plannedIndex)) continue
      const matchedAlt = (item.planned.alternatives ?? []).find((alt) =>
        isUntouchedMatchForPlan(ex, alt),
      )
      if (matchedAlt) {
        usedUnmatched.add(item.plannedIndex)
        changed = true
        return buildReplacementExercise(item.planned, ex, matchedAlt)
      }
    }

    return ex
  })

  return changed ? { ...session, exercises: nextExercises } : session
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
    const originalPlanned = session.planned_exercises?.[options.swappedPlannedIndex]
    const replacement = payload.planned_exercises[options.swappedPlannedIndex]
    if (
      loggedIdx >= 0 &&
      originalPlanned &&
      replacement &&
      isUntouchedMatchForPlan(session.exercises[loggedIdx], originalPlanned)
    ) {
      nextSession.exercises = session.exercises.map((ex, idx) =>
        idx === loggedIdx ? buildReplacementExercise(replacement, ex, originalPlanned) : ex,
      )
    }
    return nextSession
  }

  if (session.exercises.length === 0) {
    nextSession.exercises = payload.planned_exercises.map(buildLoggedExerciseFromPlanned)
    return nextSession
  }

  if (allExercisesUntouchedMatchesForPlan(session.exercises, session.planned_exercises)) {
    nextSession.exercises = replaceUntouchedDayExercises(
      session.exercises,
      payload.planned_exercises,
    )
  }

  return nextSession
}

export function hasNonEmptyText(value?: string | null): boolean {
  return Boolean(value && value.trim().length > 0)
}

export function templateExerciseHasFeatures(
  exercise: Pick<TemplateExercise, 'coach_notes' | 'alternatives'>,
): boolean {
  return hasNonEmptyText(exercise.coach_notes) || (exercise.alternatives?.length ?? 0) > 0
}

export function templateSessionHasFeatures(
  session: Pick<TemplateSession, 'coach_notes' | 'alternatives' | 'exercises'>,
): boolean {
  return (
    hasNonEmptyText(session.coach_notes) ||
    (session.alternatives?.length ?? 0) > 0 ||
    session.exercises.some(templateExerciseHasFeatures)
  )
}

export function previewSessionHasFeatures(session: {
  coach_notes?: string | null
  alternatives?: SessionAlternative[]
  planned_exercises?: PlannedExercise[]
}): boolean {
  if (hasNonEmptyText(session.coach_notes)) return true
  if ((session.alternatives?.length ?? 0) > 0) return true
  return (session.planned_exercises ?? []).some(
    (exercise) =>
      hasNonEmptyText(exercise.coach_notes) || (exercise.alternatives?.length ?? 0) > 0,
  )
}

export function sessionHasActiveSwap(
  session: Session,
  byLoggedIndex: Array<{ planned: PlannedExercise; plannedIndex: number } | null>,
): boolean {
  const alternatives = session.alternatives ?? []
  if (alternatives.length === 0) return false
  const unmatchedLogged = session.exercises.filter((_, idx) => byLoggedIndex[idx] === null)
  return alternatives.some(
    (alt) =>
      alt.id === 'primary' ||
      (unmatchedLogged.length > 0 &&
        matchPlannedExercisesToLogged(alt.planned_exercises, unmatchedLogged).byLoggedIndex.some(
          Boolean,
        )),
  )
}

export function selectVisibleUnmatchedPlanned(
  session: Session,
  matched: ReturnType<typeof matchPlannedExercisesToLogged>,
  swappedInDrawer = false,
): Array<{ planned: PlannedExercise; plannedIndex: number }> {
  if (matched.unmatched.length === 0) return []
  if (swappedInDrawer || sessionHasActiveSwap(session, matched.byLoggedIndex)) {
    return matched.unmatched
  }
  return matched.unmatched.filter(
    ({ planned }) =>
      hasNonEmptyText(planned.coach_notes) || (planned.alternatives?.length ?? 0) > 0,
  )
}
