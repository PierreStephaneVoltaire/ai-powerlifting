import type {
  CompetitionAttempt,
  CompetitionAttemptResult,
  CompetitionLift,
  CompetitionMissReason,
  LiftResults,
  PostMeetReport,
  UserCompetition,
} from '@powerlifting/types'

export const COMPETITION_STATUSES = ['available', 'optional', 'confirmed', 'completed', 'skipped'] as const
export type CompetitionStatus = (typeof COMPETITION_STATUSES)[number]

export const LIFTS: CompetitionLift[] = ['squat', 'bench', 'deadlift']

export const ATTEMPT_ROWS: { lift: CompetitionLift; attempt_number: 1 | 2 | 3 }[] = LIFTS.flatMap(
  (lift) => ([1, 2, 3] as const).map((attempt_number) => ({ lift, attempt_number })),
)

export const ATTEMPT_RESULTS: CompetitionAttemptResult[] = ['made', 'missed', 'not_taken']

export const MISS_REASONS: CompetitionMissReason[] = [
  'strength_failure',
  'technical_failure',
  'command_failure',
  'grip',
  'depth',
  'pause',
  'lockout',
  'balance',
  'pain',
  'fatigue',
  'misload_bad_attempt_selection',
  'equipment_issue',
]

export const GRADE_OPTIONS = [1, 2, 3, 4, 5] as const

export function isCompetitionStatus(value: string): value is CompetitionStatus {
  return (COMPETITION_STATUSES as readonly string[]).includes(value)
}

export function emptyCompetition(): UserCompetition {
  return {
    master_id: '',
    name: '',
    start_date: '',
    end_date: null,
    federation_label: '',
    federation_slug: null,
    federation_website_url: null,
    venue_name: null,
    venue_address: null,
    venue_city: null,
    venue_state: null,
    venue_country: null,
    venue_postal_code: null,
    website_url: null,
    testing_status: 'unknown',
    registration_status: 'unknown',
    registration_url: null,
    registration_end_date: null,
    source_url: null,
    source_name: null,
    last_verified_at: null,
    event_type: null,
    cancelled: false,
    user_status: 'available',
    weight_class_kg: null,
    body_weight_kg: null,
    targets: null,
    results: null,
    post_meet_report: null,
    hotel_required: false,
    counts_toward_federation_ids: [],
    between_comp_plan: null,
    comp_day_protocol: null,
    decision_date: null,
    attempt_selection: null,
    projected_at_t_minus_1w: null,
    projection_snapshot_date: null,
    exclude_from_calibration: false,
    notes: '',
    created_at: '',
    updated_at: '',
    units: 'kg',
  }
}

export function normalizeAttempt(
  raw: Partial<CompetitionAttempt> | undefined,
  lift: CompetitionLift,
  attempt_number: 1 | 2 | 3,
): CompetitionAttempt {
  const result =
    raw?.result === 'made' || raw?.result === 'missed' || raw?.result === 'not_taken'
      ? raw.result
      : 'not_taken'
  return {
    attempt_id: raw?.attempt_id,
    lift,
    attempt_number,
    kg: typeof raw?.kg === 'number' && Number.isFinite(raw.kg) ? raw.kg : null,
    result,
    miss_reasons: Array.isArray(raw?.miss_reasons)
      ? raw.miss_reasons.filter((reason): reason is CompetitionMissReason =>
          (MISS_REASONS as readonly string[]).includes(reason),
        )
      : [],
    miss_category: raw?.miss_category ?? null,
  }
}

export function reportFromCompetition(comp: UserCompetition): PostMeetReport {
  const existing = comp.post_meet_report?.attempts ?? []
  const attempts = ATTEMPT_ROWS.map(({ lift, attempt_number }) => {
    const raw = existing.find((attempt) => attempt.lift === lift && attempt.attempt_number === attempt_number)
    return normalizeAttempt(raw, lift, attempt_number)
  })
  return {
    attempts,
    sleep_hours: comp.post_meet_report?.sleep_hours ?? null,
    travel_notes: comp.post_meet_report?.travel_notes ?? '',
    warmup_timing: comp.post_meet_report?.warmup_timing ?? '',
    pre_meet_food: comp.post_meet_report?.pre_meet_food ?? '',
    during_meet_food: comp.post_meet_report?.during_meet_food ?? '',
    caffeine_mg: comp.post_meet_report?.caffeine_mg ?? null,
    caffeine_timing: comp.post_meet_report?.caffeine_timing ?? '',
    equipment_issues: comp.post_meet_report?.equipment_issues ?? '',
    commands_missed: comp.post_meet_report?.commands_missed ?? '',
    attempt_selection_grade: comp.post_meet_report?.attempt_selection_grade ?? null,
    notes: comp.post_meet_report?.notes ?? '',
  }
}

export function deriveResultsFromReport(report: PostMeetReport): LiftResults {
  const best = { squat_kg: 0, bench_kg: 0, deadlift_kg: 0 }
  for (const attempt of report.attempts) {
    if (attempt.result !== 'made' || typeof attempt.kg !== 'number') continue
    if (attempt.lift === 'squat') best.squat_kg = Math.max(best.squat_kg, attempt.kg)
    if (attempt.lift === 'bench') best.bench_kg = Math.max(best.bench_kg, attempt.kg)
    if (attempt.lift === 'deadlift') best.deadlift_kg = Math.max(best.deadlift_kg, attempt.kg)
  }
  return { ...best, total_kg: best.squat_kg + best.bench_kg + best.deadlift_kg }
}

export function attemptSummary(report?: PostMeetReport | null): { made: number; missed: number } | null {
  if (!report?.attempts?.length) return null
  const made = report.attempts.filter((attempt) => attempt.result === 'made').length
  const missed = report.attempts.filter((attempt) => attempt.result === 'missed').length
  return { made, missed }
}

export function venueDisplay(comp: UserCompetition): string {
  return [comp.venue_city, comp.venue_state, comp.venue_country].filter(Boolean).join(', ') || '—'
}

export function formatDateRange(comp: UserCompetition): string {
  const start = comp.start_date ? new Date(comp.start_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : ''
  if (comp.end_date) {
    const end = new Date(comp.end_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    return start ? `${start} – ${end}` : end
  }
  return start
}

export function effectiveRegistrationStatus(comp: UserCompetition): string {
  if (comp.cancelled) return 'cancelled'
  if (comp.registration_end_date && comp.registration_status === 'open') {
    if (new Date(comp.registration_end_date) < new Date()) return 'closed'
  }
  return comp.registration_status
}

export function sortCompetitionsByDate(competitions: UserCompetition[]): UserCompetition[] {
  return [...competitions].sort((a, b) => (a.start_date || '').localeCompare(b.start_date || ''))
}

export function targetableCompetitions(competitions: UserCompetition[]): UserCompetition[] {
  return sortCompetitionsByDate(
    competitions.filter((comp) => (COMPETITION_STATUSES as readonly string[]).includes(comp.user_status)),
  )
}

export function competitionOptionLabel(comp: UserCompetition): string {
  const venue = [comp.venue_city, comp.venue_state, comp.venue_country].filter(Boolean).join(', ')
  return [comp.name, comp.start_date, venue].filter(Boolean).join(' · ')
}
