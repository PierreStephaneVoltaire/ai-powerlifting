import {
  coachNoteText,
  countTemplateDayAlternatives,
  countTemplateSubstitutions,
  summarizeAppliedPreviewSessions,
  type AppliedPreviewSession,
  type TemplateExerciseWithPlan,
  type TemplateSessionWithPlan,
} from './templates-model'

export function hasTemplateExerciseFeatures(
  exercise: Pick<TemplateExerciseWithPlan, 'coach_notes' | 'alternatives'>,
): boolean {
  return Boolean(coachNoteText(exercise.coach_notes)) || (exercise.alternatives?.length ?? 0) > 0
}

export function hasTemplateSessionFeatures(
  session: Pick<TemplateSessionWithPlan, 'coach_notes' | 'exercises' | 'alternatives'>,
): boolean {
  if (coachNoteText(session.coach_notes)) return true
  if (countTemplateDayAlternatives(session) > 0) return true
  if (countTemplateSubstitutions(session) > 0) return true
  return (session.exercises ?? []).some(exercise => hasTemplateExerciseFeatures(exercise))
}

export function hasTemplateAlternatives(
  sessions: Pick<TemplateSessionWithPlan, 'exercises' | 'alternatives'>[] | undefined,
): boolean {
  return (sessions ?? []).some(
    session => countTemplateSubstitutions(session) > 0 || countTemplateDayAlternatives(session) > 0,
  )
}

export function shouldShowApplyPreviewSessions(
  previewSessions: AppliedPreviewSession[] | undefined,
): boolean {
  if (!previewSessions || previewSessions.length === 0) return false
  const counts = summarizeAppliedPreviewSessions(previewSessions)
  return counts.cues > 0 || counts.substitutions > 0 || counts.dayAlternatives > 0
}

export function shouldShowApplyOptionalNote(
  templateHasAlternatives: boolean,
  previewSessions: AppliedPreviewSession[] | undefined,
): boolean {
  if (templateHasAlternatives) return true
  const counts = summarizeAppliedPreviewSessions(previewSessions)
  return counts.substitutions > 0 || counts.dayAlternatives > 0
}

export function buildApplyPreviewFeatureSummaryParts(
  counts: { cues: number; substitutions: number; dayAlternatives: number },
  labels: {
    cueOne: string
    cueMany: (count: number) => string
    subOne: string
    subMany: (count: number) => string
    dayAltOne: string
    dayAltMany: (count: number) => string
  },
): string[] {
  const parts: string[] = []
  if (counts.cues > 0) {
    parts.push(counts.cues === 1 ? labels.cueOne : labels.cueMany(counts.cues))
  }
  if (counts.substitutions > 0) {
    parts.push(counts.substitutions === 1 ? labels.subOne : labels.subMany(counts.substitutions))
  }
  if (counts.dayAlternatives > 0) {
    parts.push(counts.dayAlternatives === 1 ? labels.dayAltOne : labels.dayAltMany(counts.dayAlternatives))
  }
  return parts
}
