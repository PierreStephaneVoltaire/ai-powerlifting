export interface AccessContext {
  person_pk: string
  athlete_pk: string
  own_athlete_pk: string
  settings_pk: string
  is_self: boolean
  permissions: string[]
  granted_permissions: string[]
  athlete_display_name?: string
  competition_scope: { read: string[] | null; write: string[] | null }
}

export interface ProgramMeta {
  current_block_id?: string | null
  blocks?: TrainingBlock[]
  program_name: string
  program_start: string         // YYYY-MM-DD
  federation: string
  practicing_for: string
  weight_classes_kg?: number[]
  sex?: Sex
  weight_class_kg: number
  weight_class_confirm_by: string
  current_body_weight_kg: number
  current_body_weight_lb: number
  target_squat_kg: number
  target_bench_kg: number
  target_dl_kg: number
  target_total_kg: number
  attempt_pct?: {
    opener: number   // default 0.90
    second: number   // default 0.955
    third: number    // default 1.00
  }
  training_notes: string[]
  change_log: ChangeLogEntry[]
  block_notes: BlockNote[]
  updated_at: string
  height_cm?: number
  arm_wingspan_cm?: number
  leg_length_cm?: number
  leg_length_landmark?: "inseam" | "trochanterion" | null
  e1rm_rpe_table?: RpeTable
  body_fat_range?: string
  manual_maxes?: {
    squat: number
    bench: number
    deadlift: number
  }
  lift_attempt_settings?: Record<string, {
    max: number
    incremental: boolean
    increment: number
  }>
  archived?: boolean
  archived_at?: string | null
  template_lineage?: TemplateLineage
}

export type WeekStartDay =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday'

export interface TrainingBlock {
  id: string
  block_id?: string
  label?: string
  name: string
  status: 'active' | 'completed'
  start_date?: string
  completed_at?: string
  start_week?: number
  end_week?: number
  week_start_day?: WeekStartDay
  start_maxes_kg?: Record<string, number>
}

export interface BlockTransitionInput {
  action: 'complete' | 'start_next' | 'complete_and_start' | 'rename'
  block_id: string
  name?: string
  current_name?: string
  start_date?: string
  week_start_day?: WeekStartDay
  start_maxes_kg?: Record<string, number>
  next_program?: { phases: Phase[]; sessions: Session[] }
}

export interface BlockTransitionResult {
  action: BlockTransitionInput['action']
  block_id: string
  next_block_id: string | null
  program: Program
  warning?: string
}

export interface TemplateLineage {
  applied_template_sk: string
  applied_at: string
  week_start_day: WeekStartDay
  start_date: string
}

export interface ChangeLogEntry {
  action: string
  source?: string
  date: string
  note?: string
}

export interface BlockNote {
  block_id?: string
  date: string
  notes: string
  updated_at: string
  block?: string
  private?: boolean
}

export interface LiftResults {
  squat_kg: number
  bench_kg: number
  deadlift_kg: number
  total_kg: number
}

export interface CompDayProtocol {
  caffeine_total_mg: number
  caffeine_sequence: CaffeineStep[]
  carbs: string
  l_theanine: string
  outcome: string
  notes: string
}

export interface CaffeineStep {
  timing: string
  dose_mg: number
  notes: string
}

export interface Phase {
  name: string
  intent: string
  start_week: number
  end_week: number
  target_rpe_min?: number
  target_rpe_max?: number
  days_per_week?: number
  notes?: string
  block?: string   // Training block identifier. Default: "current". Mirrors Session.block.
}

export interface FederationRecord {
  id: string
  name: string
  abbreviation?: string
  region?: string
  notes?: string
  status: 'active' | 'archived'
  membership_paid?: boolean
  membership_cost?: number | null
  membership_paid_date?: string | null
  membership_expiry_date?: string | null
  created_at: string
  updated_at: string
}

export interface QualificationStandard {
  id: string
  federation_id: string
  competition_name?: string
  season_year: number
  sex: 'male' | 'female'
  equipment: 'raw' | 'wraps' | 'single-ply' | 'multi-ply'
  event: 'sbd' | 'bench-only' | 'deadlift-only'
  age_class?: string
  division?: string
  weight_class_kg: number
  required_total_kg: number
  qualifying_start_date?: string
  qualifying_end_date?: string
  source_url?: string
  source_label?: string
  source_type: 'user_entered'
  status: 'active' | 'archived'
  updated_at: string
}

export interface FederationLibrary {
  pk: string
  sk: string
  updated_at: string
  federations: FederationRecord[]
  qualification_standards: QualificationStandard[]
}


export interface Competition {
  block_id?: string
  name: string
  date: string
  federation: string
  counts_toward_federation_ids?: string[]  // Extra federations that accept this meet for goal eligibility
  location?: string
  hotel_required?: boolean
  status: 'confirmed' | 'optional' | 'completed' | 'skipped'
  weight_class_kg: number
  body_weight_kg?: number  // Actual weigh-in weight for completed competitions
  targets?: LiftResults    // For upcoming competitions
  projected_at_t_minus_1w?: ProjectionSnapshot
  projected_at_t_minus_8_to_12w?: LongHorizonProjectionSnapshot
  exclude_from_calibration?: boolean
  projection_snapshot_date?: string
  projection_long_horizon_snapshot_date?: string
  results?: CompetitionResults    // For completed competitions
  post_meet_report?: PostMeetReport
  notes?: string
  decision_date?: string | null
  between_comp_plan?: BetweenCompPlan
  comp_day_protocol?: CompDayProtocol
}

export type ProjectionSnapshot = LiftResults & {
  rpe_table?: RpeTable
  uncalibrated_squat_kg?: number | null
  uncalibrated_bench_kg?: number | null
  uncalibrated_deadlift_kg?: number | null
  uncalibrated_total_kg?: number | null
  platform_multiplier_used?: number | null
  progression_multiplier_used?: number | null
}

export type LongHorizonProjectionSnapshot = LiftResults & {
  rpe_table?: RpeTable
  baseline_total_kg?: number | null
  uncalibrated_total_kg?: number | null
  predicted_gain_kg?: number | null
  peak_factor?: number | null
  weeks_to_comp?: number | null
  platform_multiplier_used?: number | null
  progression_multiplier_used?: number | null
}

export interface CompetitionPrr {
  squat: number | null
  bench: number | null
  deadlift: number | null
  total: number | null
}

export interface CompetitionResults extends LiftResults {
  projected_at_t_minus_1w?: ProjectionSnapshot
  prr?: CompetitionPrr
}

export type CompetitionLift = 'squat' | 'bench' | 'deadlift'
export type CompetitionAttemptResult = 'made' | 'missed' | 'not_taken'
export type CompetitionMissCategory =
  | 'strength'
  | 'judged_technical'
  | 'command'
  | 'attempt_selection'
  | 'pain'
  | 'fatigue'
  | 'equipment'
  | 'other'
export type CompetitionMissReason =
  | 'strength_failure'
  | 'technical_failure'
  | 'command_failure'
  | 'grip'
  | 'depth'
  | 'pause'
  | 'lockout'
  | 'balance'
  | 'pain'
  | 'fatigue'
  | 'misload_bad_attempt_selection'
  | 'equipment_issue'

export interface CompetitionAttempt {
  attempt_id?: string
  lift: CompetitionLift
  attempt_number: 1 | 2 | 3
  kg: number | null
  result: CompetitionAttemptResult
  miss_reasons: CompetitionMissReason[]
  miss_category: CompetitionMissCategory | null
}

export interface PostMeetReport {
  attempts: CompetitionAttempt[]
  sleep_hours: number | null
  travel_notes: string
  warmup_timing: string
  pre_meet_food: string
  during_meet_food: string
  caffeine_mg: number | null
  caffeine_timing: string
  equipment_issues: string
  commands_missed: string
  attempt_selection_grade: 1 | 2 | 3 | 4 | 5 | null
  notes: string
}

export interface BetweenCompPlan {
  rest: string
  ramp_back: string
  diet: string
  weight_class: string
  inflammation: string
}


export interface Exercise {
  id?: string
  set_ids?: string[]
  sets_data?: ExerciseSetData[]
  rep_mode?: 'amrap'
  rep_unit?: RepUnit
  duration_minutes?: number
  distance_km?: number | null
  glossary_id?: string
  name: string
  sets: number
  reps: number | null
  kg: number | null
  notes: string
  set_statuses?: SetStatus[]
  failed_set_reasons?: FailedSetReason[][] // per failed set, aligned to set_statuses
  load_source?: LoadSource
  rpe_target?: number | null
  rpe?: number | null       // executed RPE for the exercise (4-10, 0.5 increments)
}

export interface ExerciseSetData {
  reps: number | null
  kg: number | null
  rpe: number | null
  distance_km?: number | null
}

export interface ExerciseHistoryEntry {
  date: string
  sets: number
  reps: number | null
  kg: number | null
  rep_unit?: RepUnit
  distance_km?: number | null
  status: 'completed' | 'failed'
}

export interface ExercisePRRecord {
  reps: number
  kg: number
  date: string
}

export type SetStatus = 'pending' | 'completed' | 'failed' | 'skipped'
export type FailedSetReason =
  | 'strength_failure'
  | 'technical_failure'
  | 'command_failure'
  | 'grip'
  | 'depth'
  | 'pause'
  | 'lockout'
  | 'balance'
  | 'pain'
  | 'fatigue'
  | 'misload_bad_attempt_selection'
export type RepUnit = 'reps' | 'minutes' | 'seconds'
export type LoadSource = 'absolute' | 'rpe' | 'percentage' | 'duration' | 'distance' | 'unresolvable'
export type LoadType = LoadSource

export interface PlannedSet {
  reps: number | null
  reps_max?: number | null
  kg: number | null
  distance_km?: number | null
  rpe_target?: number | null
}

export interface PlannedExercise {
  notes?: string
  glossary_id?: string
  id?: string
  set_ids?: string[]
  name: string
  sets: number
  rep_mode?: 'amrap'
  rep_unit?: RepUnit
  duration_minutes?: number
  distance_km?: number | null
  reps: number | null
  reps_max?: number | null
  set_plan?: PlannedSet[]
  kg: number | null
  load_source?: LoadSource
  rpe_target?: number | null
}

export type SessionStatus = 'planned' | 'logged' | 'completed' | 'skipped'

export type WellnessScore = 1 | 2 | 3 | 4 | 5

export type WellnessScoreKey = 'sleep' | 'soreness' | 'mood' | 'stress' | 'energy'

export type LastMealTiming = 'within_4h' | '4_to_8h' | '8_to_12h' | '12_to_24h' | 'none'

export interface SessionWellness {
  sleep: WellnessScore
  soreness: WellnessScore
  mood: WellnessScore
  stress: WellnessScore
  energy: WellnessScore
  last_meal?: LastMealTiming
  recorded_at: string
}

export interface Session {
  block_id?: string
  id?: string
  date: string              // YYYY-MM-DD
  day: string               // 'Friday' etc
  week: string              // 'W1 (Warmup)' — raw label from DynamoDB
  week_number: number       // parsed integer, derived on load by backend transform
  phase: Phase              // resolved from program.phases on load by backend transform
  block?: string            // Training block identifier. Default: "current". Archived blocks get user-chosen names.
  status?: SessionStatus
  completed: boolean
  planned_exercises?: PlannedExercise[]
  exercises: Exercise[]
  session_notes: string
  session_rpe: number | null
  body_weight_kg: number | null
  wellness?: SessionWellness
  videos?: SessionVideo[]   // Optional video attachments
  pain_log?: unknown[]
}


export interface SessionVideo {
  video_id: string
  s3_key: string
  thumbnail_s3_key?: string
  exercise_name?: string
  set_number?: number
  notes?: string
  uploaded_at: string
  session_id?: string
  thumbnail_status?: 'pending' | 'ready' | 'failed'
}


export interface VideoLibraryItem {
  video: SessionVideo
  athlete_pk?: string
  session_date: string
  session_id?: string
  day: string
  week_number: number
  phase_name: string
  exercise_sets: number
  exercise_reps: number
  exercise_kg: number | null
}

export interface VideoLibraryResponse {
  videos: VideoLibraryItem[]
  exercises: string[]
}

export type VideoSort = 'newest' | 'oldest' | 'volume' | 'weight'


export interface Program {
  pk: string
  sk: string
  meta: ProgramMeta
  phases: Phase[]
  sessions: Session[]
  competitions: Competition[]
  diet_notes: DietNote[]
  supplements: Supplement[]
  supplement_phases: SupplementPhase[]
  lift_profiles?: LiftProfile[]
  current_maxes?: {
    squat: number | null
    bench: number | null
    deadlift: number | null
    method: string
  }
}

export interface DietNote {
  block_id?: string
  date: string
  notes: string
  avg_daily_calories?: number
  avg_protein_g?: number
  avg_carb_g?: number
  avg_fat_g?: number
  avg_sleep_hours?: number
  water_intake?: number
  water_unit?: 'litres' | 'cups'
  consistent?: boolean
}


export interface LiftProfile {
  lift: 'squat' | 'bench' | 'deadlift'
  options?: Record<string, string>
  volume_tolerance: 'low' | 'moderate' | 'high'
  notes?: string
  e1rm_multiplier?: number    // manual correction for raw estimates (0.85-1.10)
  recovery_half_life_days?: number | null
  recovery_half_life_source?: 'manual_override'
  recovery_half_life_estimate?: {
    days: number
    lower_days: number
    upper_days: number
  }
  stimulus_coefficient?: number
  stimulus_coefficient_reasoning?: string
  stimulus_coefficient_confidence?: 'low' | 'medium' | 'high'
  stimulus_coefficient_updated_at?: string
  inol_low_threshold?: number
  inol_high_threshold?: number
  form_videos?: Partial<Record<LiftProfileVideoAngle, LiftProfileVideo>>
}

export type LiftProfileVideoAngle = 'front' | 'side' | 'diagonal'

export interface LiftProfileVideo extends SessionVideo {
  lift: LiftProfile['lift']
  angle: LiftProfileVideoAngle
  target_revision?: number
  pending_media_id?: string
  pending_s3_key?: string
  processing_status?: 'pending' | 'processing' | 'ready' | 'failed'
  failure?: string
  source_filename?: string
  source_size?: number
}

export interface Supplement {
  block_id?: string
  name: string
  dose: string
  notes?: string
  dose_assessment?: 'below_range' | 'within_range' | 'above_range'
  questionable_benefits?: boolean
  wada_prohibited?: boolean
}

export interface SupplementPhase {
  block_id?: string
  phase: number
  phase_name: string
  notes: string
  items: Supplement[]
  peak_week_protocol?: Record<string, string>  // Dynamic key-value pairs (caffeine, creatine_timing, etc.)
  block?: string          // Training block identifier. Default: "current"
  start_week?: number     // Week range start (from block's sessions)
  end_week?: number       // Week range end (from block's sessions)
}


export interface MaxEntry {
  id?: string
  entry_id?: string
  date: string
  squat_kg: number | null
  bench_kg: number | null
  deadlift_kg: number | null
  total_kg: number | null
  bodyweight_kg: number | null
  context: string
}


export interface WeightEntry {
  block_id?: string
  date: string
  kg: number
}


export type MuscleGroup =
  | 'quads' | 'hamstrings' | 'glutes' | 'calves' | 'tibialis_anterior' | 'hip_flexors' | 'adductors'
  | 'chest' | 'triceps' | 'front_delts' | 'side_delts' | 'rear_delts'
  | 'lats' | 'traps' | 'rhomboids' | 'teres_major'
  | 'biceps' | 'forearms'
  | 'erectors' | 'lower_back' | 'core' | 'obliques' | 'serratus'

export type ExerciseCategory =
  | 'squat' | 'bench' | 'deadlift'
  | 'back' | 'chest' | 'arm' | 'legs' | 'core' | 'lower_back'

export type Equipment =
  | 'barbell' | 'dumbbell' | 'cable' | 'machine'
  | 'bodyweight' | 'hex_bar' | 'bands' | 'kettlebell'

export type FatigueCategory = 'primary_axial' | 'primary_upper' | 'secondary' | 'accessory'

export interface FatigueProfile {
  axial: number       // 0.0-1.0, spinal compression loading
  neural: number      // 0.0-1.0, CNS demand baseline
  peripheral: number  // 0.0-1.0, local muscle damage potential
  systemic: number    // 0.0-1.0, cardiovascular/metabolic demand
}

export type FatigueProfileSource = 'ai_estimated' | 'ai_personal' | 'ai_generic' | 'manual' | 'default'

export type GenericStatus = 'pending' | 'ready' | 'failed'

export type LiftTransferSource = 'ai' | 'rule' | 'user'

export interface LiftTransfer {
  squat: number
  bench: number
  deadlift: number
  source: LiftTransferSource
  reasoning: string
}

export interface E1rmEstimate {
  value_kg: number
  method: 'manual' | 'ai_backfill' | 'logged'
  basis: string
  confidence: 'high' | 'medium' | 'low'
  set_at: string
  manually_overridden: boolean
}

export interface GlossaryExercise {
  id: string
  name: string
  category: ExerciseCategory
  fatigue_category: FatigueCategory
  primary_muscles: MuscleGroup[]
  secondary_muscles: MuscleGroup[]
  tertiary_muscles?: MuscleGroup[]
  equipment: Equipment
  description: string
  how_to_perform: string
  why_do_it: string
  video_url?: string
  fatigue_profile?: FatigueProfile
  fatigue_profile_source?: FatigueProfileSource
  fatigue_profile_reasoning?: string | null
  generic_fatigue_profile?: FatigueProfile
  fatigue_profile_personalized?: boolean
  generic_status?: GenericStatus
  custom?: boolean
  lift_transfer?: LiftTransfer
  e1rm_estimate?: E1rmEstimate
  archived?: boolean
}


export interface Template {
  pk: string
  sk: string
  meta: TemplateMeta
  phases: TemplatePhase[]
  sessions: TemplateSession[]
  glossary_resolution: GlossaryResolution
  required_maxes: string[] // glossary_ids
  is_owner?: boolean
}

export interface TemplateMeta {
  name: string
  source_filename?: string
  source_file_hash?: string
  description: string
  estimated_weeks: number
  days_per_week: number
  created_at: string
  updated_at: string
  archived: boolean
  author?: string
  author_pk?: string
  published: boolean
  published_at?: string
  import_job_id?: string
  derived_from_template_sk?: string
  derived_from_program_sk?: string
  ai_evaluation?: AiTemplateEvaluation
  ai_evaluation_context?: string
  program_context?: string
}

export interface TemplateEvaluationSuggestion {
  type: string
  week?: number | null
  phase?: string | null
  exercise?: string | null
  rationale: string
}

export interface AiTemplateEvaluation {
  stance: string
  summary: string
  strengths: string[]
  weaknesses: string[]
  suggestions: TemplateEvaluationSuggestion[]
  projected_readiness_at_comp?: number
  data_citations?: string[]
  context_snapshot: any
}

export interface TemplatePhase {
  name: string
  week_start: number
  week_end: number
  target_rpe_min?: number
  target_rpe_max?: number
  intent: string
}

export interface TemplateSession {
  id: string
  week_number: number
  day_of_week: string
  day_index: number
  label: string
  exercises: TemplateExercise[]
}

export interface TemplateExercise {
  name: string
  glossary_id?: string
  sets: number
  rep_mode?: 'amrap'
  rep_unit?: RepUnit
  duration_minutes?: number
  distance_km?: number | null
  reps: number | null
  load_type: LoadType
  load_value: number | null
  rpe_target: number | null
  notes: string
}

export interface GlossaryResolution {
  resolved: string[]
  unresolved: string[]
  auto_added: string[]
  resolution_status: 'resolved' | 'partial' | 'unresolved'
}

export interface TemplateListEntry {
  sk: string
  name: string
  source_filename?: string
  source_file_hash?: string
  estimated_weeks: number
  days_per_week: number
  archived: boolean
  author?: string
  author_pk?: string
  published: boolean
  published_at?: string
  import_job_id?: string
  created_at: string
  updated_at: string
  is_owner?: boolean
}

export type TemplateImportJobStatus = 'queued' | 'starting' | 'running' | 'succeeded' | 'failed' | 'cancel_requested' | 'cancelled' | 'uncertain'

export interface TemplateImportJob {
  job_id: string
  status: TemplateImportJobStatus
  filename?: string
  template_sk?: string
  classification?: ImportType
  import_id?: string
  parse_notes?: string
  warnings?: { type: string; message: string; exercises?: string[] }[]
  error?: string
  author?: string
  author_pk?: string
  created_at?: string
  updated_at?: string
}


export type ImportType = 'template' | 'session_import'
export type ImportStatus = 'awaiting_review' | 'applied' | 'rejected'
export type MergeStrategy = 'append' | 'overwrite_future' | 'selective'

export interface ImportWarning {
  type: string
  message: string
  severity: 'low' | 'medium' | 'high'
}

export interface AiParseResult {
  phases: any[]
  sessions: any[]
  required_maxes: string[]
  warnings: ImportWarning[]
  raw_output?: string
  parse_notes?: string
}

export interface ConflictResolution {
  session_date: string
  action: 'skip' | 'overwrite' | 'merge'
}

export interface ImportPending {
  pk: string
  sk: string
  import_id: string
  import_type: ImportType
  status: ImportStatus
  source_filename: string
  source_file_hash: string
  source_sheet_name?: string
  classification: 'template' | 'session_import' | 'ambiguous'
  uploaded_at: string
  expires_at: string
  ttl: number
  ai_parse_result: AiParseResult
  merge_strategy?: MergeStrategy
  conflict_resolutions?: ConflictResolution[]
  applied_at?: string
  rejected_at?: string
  rejection_reason?: string
}


export type PlateUnit = 'kg' | 'lb'

export interface PlateLoadout {
  plates: number[]          // one side, descending order
  totalKg: number
  perSideKg: number
  remainder: number         // leftover that could not be loaded (should be ~0)
  achievable: boolean
}


export type RpeTable = 'rts' | 'helms'

export type Sex = 'male' | 'female'

export interface DotsResult {
  dots: number
  total_kg: number
  bodyweight_kg: number
  sex: Sex
}


export interface ApiResponse<T> {
  data: T
  error?: string
}

export interface GlossaryStore {
  pk: string
  exercises: GlossaryExercise[]
  updated_at: string
}


export interface MaxHistoryStore {
  pk: string
  sk: string
  entries: MaxEntry[]
  updated_at: string
}


export interface WeightLogStore {
  pk: string
  sk: string
  entries: WeightEntry[]
  updated_at: string
}


export interface FatigueAnalyticsFields {
  fatigue_model?: string
  current_state_fi?: number
  window_weighted_fi?: number
  window_mean_fi?: number
  window_peak_fi?: number
  reservoir_stress?: number
  reservoir_dimension_stress?: Record<string, number>
  reservoir_max_dimension_stress?: number
  reservoir_weighted_stress?: number
}

export interface InolPhaseAdjustedThreshold {
  low: number
  high: number
  display_low: number
  display_high: number
  phase_multiplier: number
}

export interface InolTrendPressure {
  value: number
  volume_ratio: number
  ri_ratio: number
}

export interface InolAnalyticsFields {
  phase_adjusted_thresholds?: Record<string, InolPhaseAdjustedThreshold>
  trend_pressure?: Record<string, InolTrendPressure>
}

export interface ReadinessAnalyticsFields {
  training_score?: number
  external_score?: number
  training_readiness_confidence?: number
  external_readiness_confidence?: number
}


export type CompEventType = 'full_power' | 'bench_only' | 'deadlift_only' | 'unknown' | null
export type CompTestingStatus = 'tested' | 'untested' | 'unknown'
export type CompRegistrationStatus = 'open' | 'closed' | 'unknown'

export interface AttemptSelectionAttempt {
  lift: CompetitionLift
  attempt_1: number | null
  attempt_2: number | null
  attempt_3: number | null
}

export type AttemptSelection = AttemptSelectionAttempt[]

export interface MasterCompetition {
  name: string
  start_date: string
  end_date: string | null
  federation_label: string | null
  federation_slug: string | null
  federation_website_url: string | null
  venue_name: string | null
  venue_address: string | null
  venue_city: string | null
  venue_state: string | null
  venue_country: string | null
  venue_postal_code: string | null
  website_url: string | null
  testing_status: CompTestingStatus
  registration_status: CompRegistrationStatus
  registration_url: string | null
  registration_end_date: string | null
  source_url: string | null
  source_name: string | null
  last_verified_at: string | null
  slug: string | null
  cancelled: boolean
  is_sample_data: boolean
  created_at: string
  updated_at: string
}

export interface UserCompetition {
  units?: 'kg' | 'lb'
  master_id: string
  name: string
  start_date: string
  end_date: string | null
  federation_label: string
  federation_slug: string | null
  federation_website_url: string | null
  venue_name: string | null
  venue_address: string | null
  venue_city: string | null
  venue_state: string | null
  venue_country: string | null
  venue_postal_code: string | null
  website_url: string | null
  testing_status: CompTestingStatus
  registration_status: CompRegistrationStatus
  registration_url: string | null
  registration_end_date: string | null
  source_url: string | null
  source_name: string | null
  last_verified_at: string | null
  event_type: CompEventType
  cancelled: boolean
  user_status: 'available' | 'optional' | 'confirmed' | 'completed' | 'skipped'
  weight_class_kg: number | null
  body_weight_kg: number | null
  targets: LiftResults | null
  results: CompetitionResults | null
  post_meet_report: PostMeetReport | null
  hotel_required: boolean
  counts_toward_federation_ids: string[]
  between_comp_plan: BetweenCompPlan | null
  comp_day_protocol: CompDayProtocol | null
  decision_date: string | null
  attempt_selection: AttemptSelection | null
  projected_at_t_minus_1w: ProjectionSnapshot | null
  projected_at_t_minus_8_to_12w?: LongHorizonProjectionSnapshot | null
  exclude_from_calibration?: boolean
  projection_snapshot_date: string | null
  projection_long_horizon_snapshot_date?: string | null
  notes: string
  created_at: string
  updated_at: string
}

export type AgeCategory =
  | 'open'
  | 'subjunior'
  | 'junior'
  | 'master1'
  | 'master2'
  | 'master3'
  | 'master4'

export const AGE_CATEGORY_OPTIONS: ReadonlyArray<{ value: AgeCategory; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'subjunior', label: 'Sub-Junior' },
  { value: 'junior', label: 'Junior' },
  { value: 'master1', label: 'Master 1' },
  { value: 'master2', label: 'Master 2' },
  { value: 'master3', label: 'Master 3' },
  { value: 'master4', label: 'Master 4' },
]

export const AGE_CATEGORY_ORDER: Record<AgeCategory, number> = {
  subjunior: 0,
  junior: 1,
  open: 2,
  master1: 3,
  master2: 4,
  master3: 5,
  master4: 6,
}

export const AGE_CATEGORY_VALUES: ReadonlyArray<AgeCategory> = [
  'open',
  'subjunior',
  'junior',
  'master1',
  'master2',
  'master3',
  'master4',
]


export type GoalType =
  | 'hit_total'
  | 'qualify_for_federation'
  | 'peak_for_meet'
  | 'conservative_pr'
  | 'competition_exposure'
  | 'improve_dots'
  | 'improve_ipf_gl'
  | 'custom'

export const GOAL_TYPE_VALUES: ReadonlyArray<GoalType> = [
  'hit_total',
  'qualify_for_federation',
  'peak_for_meet',
  'conservative_pr',
  'competition_exposure',
  'improve_dots',
  'improve_ipf_gl',
  'custom',
]

export const GOAL_TYPE_OPTIONS: ReadonlyArray<{ value: GoalType; label: string }> = [
  { value: 'hit_total', label: 'Hit Total' },
  { value: 'qualify_for_federation', label: 'Qualify for Federation' },
  { value: 'peak_for_meet', label: 'Peak for Meet' },
  { value: 'conservative_pr', label: 'Conservative PR' },
  { value: 'competition_exposure', label: 'Competition Exposure' },
  { value: 'improve_dots', label: 'Improve DOTS' },
  { value: 'improve_ipf_gl', label: 'Improve IPF GL' },
  { value: 'custom', label: 'Custom' },
]

export type GoalPriority = 'primary' | 'secondary' | 'optional'

export const GOAL_PRIORITY_VALUES: ReadonlyArray<GoalPriority> = ['primary', 'secondary', 'optional']

export const GOAL_PRIORITY_OPTIONS: ReadonlyArray<{ value: GoalPriority; label: string }> = [
  { value: 'primary', label: 'Primary' },
  { value: 'secondary', label: 'Secondary' },
  { value: 'optional', label: 'Optional' },
]

export const TARGET_COMPETITION_STATUSES: ReadonlyArray<'optional' | 'confirmed' | 'completed' | 'skipped'> = [
  'optional',
  'confirmed',
  'completed',
  'skipped',
]

export interface AthleteGoal {
  id: string
  title: string
  goal_type: GoalType
  priority: GoalPriority
  target_date?: string
  target_competition_ids?: string[]
  target_total_kg?: number
  target_dots?: number
  target_ipf_gl?: number
  target_federation_ids?: string[]
  target_weight_class_kg?: number[]
  age_class?: AgeCategory
  notes?: string
}

export function normalizeGoalType(value: unknown): GoalType {
  return (GOAL_TYPE_VALUES as ReadonlyArray<string>).includes(String(value))
    ? (value as GoalType)
    : 'custom'
}

export function normalizeGoalPriority(value: unknown): GoalPriority {
  return (GOAL_PRIORITY_VALUES as ReadonlyArray<string>).includes(String(value))
    ? (value as GoalPriority)
    : 'secondary'
}

export function normalizeGoal(raw: unknown): AthleteGoal | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' && r.id.length > 0 ? r.id : randomId()
  const title = typeof r.title === 'string' ? r.title : ''
  const goalType = normalizeGoalType(r.goal_type)
  const priority = normalizeGoalPriority(r.priority)
  const out: AthleteGoal = { id, title, goal_type: goalType, priority }

  if (typeof r.target_date === 'string' && r.target_date) out.target_date = r.target_date
  if (Array.isArray(r.target_competition_ids)) {
    const ids = r.target_competition_ids.filter((v): v is string => typeof v === 'string' && v.length > 0)
    if (ids.length) out.target_competition_ids = [...new Set(ids)]
  }
  if (typeof r.target_total_kg === 'number' && Number.isFinite(r.target_total_kg) && r.target_total_kg > 0) {
    out.target_total_kg = r.target_total_kg
  }
  if (typeof r.target_dots === 'number' && Number.isFinite(r.target_dots) && r.target_dots > 0) {
    out.target_dots = r.target_dots
  }
  if (typeof r.target_ipf_gl === 'number' && Number.isFinite(r.target_ipf_gl) && r.target_ipf_gl > 0) {
    out.target_ipf_gl = r.target_ipf_gl
  }
  if (Array.isArray(r.target_federation_ids)) {
    const ids = r.target_federation_ids.filter((v): v is string => typeof v === 'string' && v.length > 0)
    if (ids.length) out.target_federation_ids = [...new Set(ids)]
  }
  if (Array.isArray(r.target_weight_class_kg)) {
    const wcs = r.target_weight_class_kg.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    if (wcs.length) out.target_weight_class_kg = [...new Set(wcs)]
  }
  if (typeof r.age_class === 'string' && AGE_CATEGORY_VALUES.includes(r.age_class as AgeCategory)) {
    out.age_class = r.age_class as AgeCategory
  }
  if (typeof r.notes === 'string') out.notes = r.notes

  return out
}

function randomId(): string {
  return `goal-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`
}

export type FederationSex = 'male' | 'female'

export const FEDERATION_SEX_VALUES: ReadonlyArray<FederationSex> = ['male', 'female']

export type FederationLevel = 'national' | 'regional'

export const FEDERATION_LEVEL_OPTIONS: ReadonlyArray<{ value: FederationLevel; label: string }> = [
  { value: 'national', label: 'National' },
  { value: 'regional', label: 'Regional' },
]

export const FEDERATION_LEVEL_VALUES: ReadonlyArray<FederationLevel> = ['national', 'regional']

export interface FederationStandardEntry {
  id: string
  sex?: FederationSex
  age_class?: AgeCategory
  weight_class?: string
  level?: FederationLevel
  category?: string
  qualifying_total: number
}

export interface FederationStandard {
  start_date: string
  end_date: string
  entries: FederationStandardEntry[]
}

export type FederationStandardUnit = 'kg' | 'dots'

export interface FederationDisplayOptions {
  show_sex: boolean
  show_age_class: boolean
  show_weight_class: boolean
  show_category: boolean
}

export const DEFAULT_FEDERATION_DISPLAY_OPTIONS: FederationDisplayOptions = {
  show_sex: true,
  show_age_class: true,
  show_weight_class: true,
  show_category: true,
}

export interface MasterFederation {
  pk: string
  sk: string
  name: string
  abbreviation: string | null
  region: string | null
  website_url: string | null
  status: 'active' | 'archived'
  source_slug: string | null
  has_standards: boolean
  standard_unit: FederationStandardUnit | null
  standards: Record<string, FederationStandard>
  display_options?: FederationDisplayOptions
  parent_federation_abbr?: string | null
  membership_group?: string[]
  created_at: string
  updated_at: string
}

export interface StoredGoal extends AthleteGoal {
  id: string
  target_competition_ids?: string[]
  created_at: string
  updated_at: string
}

export interface UserCompetitionUpdate {
  units?: 'kg' | 'lb'
  user_status?: 'available' | 'optional' | 'confirmed' | 'completed' | 'skipped'
  weight_class_kg?: number | null
  body_weight_kg?: number | null
  targets?: LiftResults | null
  results?: CompetitionResults | null
  post_meet_report?: PostMeetReport | null
  hotel_required?: boolean
  counts_toward_federation_ids?: string[]
  between_comp_plan?: BetweenCompPlan | null
  comp_day_protocol?: CompDayProtocol | null
  decision_date?: string | null
  attempt_selection?: AttemptSelection | null
  projected_at_t_minus_1w?: ProjectionSnapshot | null
  projected_at_t_minus_8_to_12w?: LongHorizonProjectionSnapshot | null
  exclude_from_calibration?: boolean
  projection_snapshot_date?: string | null
  projection_long_horizon_snapshot_date?: string | null
  notes?: string
}

// =============================================================================
// Epic 3 — Onboarding (role / athlete basics / profile)
// =============================================================================

export type Role = 'athlete' | 'coach' | 'handler'

export const ROLE_VALUES: ReadonlyArray<Role> = ['athlete', 'coach', 'handler']

export const ROLE_LABELS: Record<Role, string> = {
  athlete: 'Athlete',
  coach: 'Coach',
  handler: 'Handler',
}

export interface TrainingMaxes {
  squat_kg: number
  bench_kg: number
  deadlift_kg: number
}

export interface AthleteBasics {
  sex: Sex
  bodyweight_kg: number
  country: string          // ISO 3166-1 alpha-2; informational. Federations are the source of truth for weight classes.
  region: string           // Freeform state/province (e.g. "CA", "Ontario"); no subdivision list validation.
  training_maxes: TrainingMaxes
}

export interface OnboardingState {
  athlete_basics_complete: boolean
  profile_complete: boolean
  roles: Role[]
  active_role: Role
}

export interface OnboardingStatus {
  is_onboarded: boolean
  next_step: 'role' | 'profile' | 'athlete_basics' | 'done' | null
  state: OnboardingState
  has_athlete_basics: boolean
}
export function routePermission(path: string): string | null {
  if (path.startsWith('/custom-exports')) return 'ai:use'
  if (/^\/(login|auth|onboarding|about|profiles|assistant)(\/|$)/.test(path) || path === '/' || path === '/dashboard' || path === '/more') return null
  if (/^\/(settings|profile|roster|inbox)(\/|$)/.test(path)) return 'settings:read'
  if (/^\/(sessions|calendar|session|list)(\/|$)/.test(path)) return 'sessions:read'
  if (path === '/athlete') return 'competition:read'
  if (path.startsWith('/lift-profiles')) return 'lift-profiles:read'
  if (/^\/(analysis|rankings|maxes)(\/|$)/.test(path)) return 'analytics:read'
  if (/^\/(biometrics|diet)(\/|$)/.test(path) || path === '/tools/weight') return 'weight-log:read'
  if (path.startsWith('/tools/attempts')) return 'competition:read'
  if (path.startsWith('/tools')) return null
  if (path.startsWith('/designer/goals')) return 'goals:read'
  if (path.startsWith('/designer/federations')) return 'federation:read'
  if (path.startsWith('/designer/competitions')) return 'competition:read'
  if (path.startsWith('/designer/glossary')) return 'glossary:read'
  if (path.startsWith('/designer/templates/new') || path.startsWith('/designer/template/edit') || /^\/designer\/templates\/.+\/edit$/.test(path)) return 'templates:write'
  if (path.startsWith('/designer/import') || path.startsWith('/designer/templates/import')) return 'imports:write'
  if (path.startsWith('/designer/template')) return 'templates:read'
  if (path.startsWith('/designer')) return 'program:write'
  if (path.startsWith('/videos')) return 'videos:read'
  if (/^\/(notes|log|supplements)(\/|$)/.test(path)) return 'program:read'
  return 'unmapped:read'
}

export interface CustomExportDatasets {
  sessions: boolean
  biometrics: boolean
  supplements: boolean
  logs: boolean
  block_notes?: boolean
  diet_notes?: boolean
  weight_log: boolean
}

export interface CustomExportColumnMapping {
  col: string
  header: string
  field: string
  unit?: 'kg' | 'lb'
  first_row_only?: boolean
}

export interface CustomExportDayBlock {
  day: string
  start_row: number
  max_rows: number
}

export interface CustomExportMapping {
  dataset: 'sessions' | 'biometrics' | 'supplements' | 'logs' | 'block_notes' | 'diet_notes' | 'weight_log'
  week?: string
  sheet_target: string
  granularity: 'exercise' | 'set' | 'session'
  group_by: 'day_of_week' | 'session_date' | 'flat'
  overflow_policy: 'truncate_with_warning' | 'append_below' | 'error'
  start_row?: number
  max_rows?: number
  blocks?: CustomExportDayBlock[]
  columns: CustomExportColumnMapping[]
}

export interface CustomExportProtectedRange {
  sheet: string
  range: string
  reason: string
}

export interface CustomExportLayout {
  mode: 'one_sheet_per_week' | 'single_sheet'
  week_sheet_pattern?: string
  template_week_sheet?: string
  summary_sheets?: string[]
  week_sheets?: Record<string, string>
}

export interface CustomExportSpec {
  version: number
  format: 'xlsx' | 'csv' | 'md' | 'txt'
  datasets: CustomExportDatasets
  layout: CustomExportLayout
  protected_ranges: CustomExportProtectedRange[]
  mappings: CustomExportMapping[]
  text_template: string | null
  replace_existing?: boolean
}

export interface CustomExportVideoLink {
  drive_file_id: string
  web_view_link: string
  folder_id?: string
  folder_url?: string
  filename?: string
}

export interface CustomExportVerdict {
  valid: boolean
  confidence: 'high' | 'medium' | 'low'
  blockers: string[]
  warnings: string[]
  spec: CustomExportSpec | null
}

export interface CustomExportDestination {
  provider: 'google_sheets'
  spreadsheet_id: string
  spreadsheet_title: string
  spreadsheet_url: string
  write_mode: 'replace_sheet' | 'add_sheet' | 'sync_missing_weeks'
  template_source_sheet: string
  week_hashes: Record<string, string>
  last_synced_at: string
  drive_base_folder_id?: string
  drive_base_folder_name?: string
  drive_base_folder_url?: string
  drive_base_path?: string
  sync_videos?: boolean
  video_link_mode?: 'file' | 'day_folder'
  video_folder_ids?: Record<string, string>
  video_links?: Record<string, CustomExportVideoLink>
}

export interface CustomExportDefinition {
  pk: string
  sk: string
  name: string
  spec: CustomExportSpec
  destination: CustomExportDestination | null
  template_s3_key: string | null
  template_version: number
  created_at: string
  updated_at: string
  export_id?: string
}

export interface CustomExportTemplatePayload {
  file?: Blob
  filename?: string
  base64_content?: string
}

export interface CustomExportValidateRequest extends CustomExportTemplatePayload {
  instructions?: string
  template_expected?: boolean
  datasets?: CustomExportDatasets
  spec?: CustomExportSpec
  format?: CustomExportSpec['format']
}

export interface CustomExportPreviewRequest extends CustomExportTemplatePayload {
  export_id?: string
  datasets?: CustomExportDatasets
  spec?: CustomExportSpec
  format?: CustomExportSpec['format']
  destination?: CustomExportDestination
  replace_existing?: boolean
}

export interface CustomExportRunRequest extends CustomExportPreviewRequest {
  mode?: 'download' | 'google_sheets'
}

export interface CustomExportPreviewSheet {
  name: string
  headers: string[][]
  rows: string[][]
  formula_cells: string[]
}

export interface CustomExportPreview {
  sheets: CustomExportPreviewSheet[]
  warnings: string[]
  truncated: boolean
  conflicts?: string[]
  would_overwrite?: number
}

export interface GoogleDriveConnection {
  status: 'connected' | 'disconnected' | 'needs_reconnect'
  email: string
  google_sub: string
  connected_at: string
  updated_at: string
}

export interface GooglePickerToken {
  access_token: string
  developer_key: string
  app_id: string
  expires_in: number
}

export interface CustomExportFieldOption {
  dataset: 'sessions' | 'biometrics' | 'supplements' | 'logs' | 'block_notes' | 'diet_notes' | 'weight_log'
  field: string
  label: string
  type: 'string' | 'number' | 'boolean' | 'date'
}
