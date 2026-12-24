export interface InsufficientDataResponse {
  status: 'insufficient_data'
  reason: string
}

export interface BanisterSeriesPoint {
  date: string
  ctl: number
  atl: number
  tsb: number
}

export interface BanisterAnalysis {
  ctl_today: number
  atl_today: number
  tsb_today: number
  tsb_label: string
  series: BanisterSeriesPoint[]
  load_baselines?: Record<string, number>
  baseline_weeks_used?: number
  model?: string
}

export interface MonotonyStrainRow {
  week_start: string
  monotony: number
  monotony_raw?: number
  strain: number
  strain_index?: number | null
  nonzero_training_days?: number
  days_observed?: number
  partial?: boolean
  flags: string[]
}

export interface ProjectionCalibration {
  calibrated: boolean
  meets: number
  median_prr: number | null
  lambda_multiplier: number | null
  platform_multiplier?: number | null
  progression_meets?: number
  median_progression_ratio?: number | null
  progression_alpha?: number
  progression_multiplier?: number | null
  mode?: 'baseline' | 'platform' | 'progression' | 'combined'
}

export interface VolumeLandmark {
  mv: number | null
  mev: number | null
  mav: number | null
  mrv: number | null
  confidence: 'low' | 'medium' | 'high'
}

export interface DimensionRatios {
  axial: number
  neural: number
  peripheral: number
  systemic: number
}

export interface AcwrDimension {
  value: number | null
  acute?: number | null
  chronic?: number | null
  zone: string
  label?: string
}

export interface AcwrResult {
  composite: number | null
  composite_zone: string
  composite_label?: string | null
  dimensions: Record<string, AcwrDimension>
  weights_used?: DimensionRatios
}

export interface PerLiftAccessory {
  name: string
  transfer: number
  sets: number
  weighted_sets: number
  volume: number
}

export interface PerLiftBreakdown {
  sets: number
  raw_sets: number
  volume: number
  raw_volume: number
  frequency: number
  exposure_frequency: number
  accessories: PerLiftAccessory[]
}

export interface MuscleVolumeEntry {
  weekly_sets: number
  total_sets: number
  landmarks: { mv: number; mev: number; mav_low: number; mav_high: number; mrv: number; basis: string } | null
  status: string
}

export interface MuscleVolume {
  weeks: number
  muscles: Record<string, MuscleVolumeEntry>
  sources: { id: string; citation: string; url: string; note?: string }[]
}

export interface AnalyticsAlert {
  severity: 'info' | 'caution' | 'warning'
  source: 'acwr' | 'fatigue' | 'readiness' | 'projection' | 'specificity' | 'banister' | 'decoupling' | 'monotony'
  message: string
  raw_detail: string
}

export interface E1rmValues {
  squat: number | null
  bench: number | null
  deadlift: number | null
}

export interface WeeklyAnalysis {
  week: number
  selected_week_start?: number | null
  selected_week_end?: number | null
  selected_week_count?: number | null
  window_start?: string | null
  window_end?: string | null
  block: string
  per_lift?: Record<string, PerLiftBreakdown>
  muscle_volume?: MuscleVolume
  lifts: Record<string, {
    progression_rate_kg_per_week?: number | null
    fit_quality?: number | null
    kendall_tau?: number | null
    r2?: number | null
    r_squared?: number | null
    volume_change_pct?: number | null
    intensity_change_pct?: number | null
    failed_sets?: number
    rpe_trend?: string
  }>
  fatigue_index: number | null
  fatigue_components: {
    failure_stress?: number
    acute_spike_stress?: number
    rpe_stress?: number
    chronic_load_stress?: number
    overload_streak?: number
    intensity_density_stress?: number
    monotony_stress?: number
    fatigue_model?: string
    window_mean_fi?: number
    window_peak_fi?: number
    reservoir_dimension_stress?: Record<string, number>
    [key: string]: number | string | Record<string, number> | undefined
  } | null
  compliance: {
    phase: string
    planned: number
    completed: number
    missed?: number
    pct: number
    planned_sets?: number
    completed_sets?: number
    set_pct?: number
    planned_volume?: number
    completed_volume?: number
    vol_pct?: number
  } | null
  current_maxes: {
    squat?: number
    bench?: number
    deadlift?: number
    method?: string
  } | null
  e1rm?: {
    rpe_table: 'rts' | 'helms'
    best_in_window: E1rmValues
    baseline_p90: E1rmValues
    prior?: E1rmValues
    weekly: (E1rmValues & { week: number; date: string })[]
  }
  estimated_dots: number | null
  estimated_dots_reason?: string | null
  projections: {
    total: number
    uncertainty_low?: number
    uncertainty_high?: number
    confidence: number
    weeks_to_comp?: number
    method?: string
    comp_name?: string
  }[]
  projection_reason: string | null
  projection_calibration?: ProjectionCalibration
  flags: string[]
  sessions_analyzed: number
  exercise_stats: Record<string, { total_sets: number; total_volume: number; max_kg: number }> | null
  deload_info?: { deload_weeks: number[]; break_weeks: number[]; effective_training_weeks: number }
  decoupling?: { current: { week_start: string; decoupling: number; e1rm_slope_pct_per_week: number; fi_slope_pct_points_per_week: number } | null; series: { week_start: string; decoupling: number }[]; flags: string[] } | InsufficientDataResponse
  taper_quality?: { score: number; label: string; weeks_to_comp: number; components: { volume_reduction: number; intensity_maintained: number; fatigue_trend: number; tsb: number } } | InsufficientDataResponse | null
  peaking_timeline?: { status: string; status_label: string; status_message: string; reason?: string; current_tsb: number | null; peak_date: string | null; closest_peak_date?: string | null; closest_projected_tsb?: number | null; future_unresolved_sets?: number; peak_window: { min: number; max: number }; specificity_bands: { label: string; start_date: string; end_date: string; narrow: { min: number; max: number }; broad: { min: number; max: number } }[]; peak_delta_days: number | null; comp_date: string | null; series: { date: string; actual_tsb: number | null; projected_tsb: number | null }[]; specificity_points: { date: string; narrow: number; broad: number }[] }
  banister?: BanisterAnalysis | InsufficientDataResponse
  monotony_strain?: { weekly: MonotonyStrainRow[] }
  acwr?: AcwrResult | InsufficientDataResponse | null
  ri_distribution?: {
    overall: Record<string, { count: number; pct: number }>
    per_lift: Record<string, Record<string, { count: number; pct: number }>>
  }
  specificity_ratio?: { narrow: number; broad: number; total_sets: number; sbd_sets: number; secondary_sets?: number; expected_band?: { narrow: { min: number; max: number }; broad: { min: number; max: number } } | null; narrow_status?: string; broad_status?: string; flags?: string[] }
  specificity_target_competition?: { name?: string; date?: string } | null
  fatigue_dimensions?: { weekly: Record<string, DimensionRatios>; normalized?: Record<string, DimensionRatios> }
  inol?: {
    avg_inol: Record<string, number>
    lifts?: Record<string, { adjusted: number }>
    hristov_reference_range?: { low: number; high: number }
    reference_ranges?: Record<string, { low: number; high: number }>
    thresholds?: Record<string, { low: number; high: number }>
    phase_adjusted_thresholds?: Record<string, { low: number; high: number; display_low: number; display_high: number }>
    ramp_up_grace?: Record<string, boolean>
    recovery_strain?: Record<string, boolean>
    flags: string[]
  }
  volume_landmarks?: Record<'squat' | 'bench' | 'deadlift', VolumeLandmark | InsufficientDataResponse>
  readiness_score?: {
    score: number
    training_score?: number
    external_score?: number
    zone: string
    components: {
      fatigue_norm?: number
      rpe_drift?: number
      wellness?: number
      performance_trend?: number
      bw_deviation?: number
    }
    readiness_confidence?: number
  }
  alerts: AnalyticsAlert[]
}

export type PartialWeeklyAnalysisMap = Partial<Record<AnalysisSectionKey, Partial<WeeklyAnalysis>>>

export type AnalysisWindowKey =
  | 'current'
  | 'previous_1'
  | 'previous_2'
  | 'previous_4'
  | 'previous_8'
  | 'block'

export type AnalysisSectionKey =
  | 'overview'
  | 'fatigue_readiness'
  | 'peaking'
  | 'workload'
  | 'alerts'
  | 'ai_correlation'
  | 'program_evaluation'

export interface AnalysisWindow {
  key: AnalysisWindowKey
  label: string
  start: string
  end: string
  weekStart: number
  weekEnd: number
  weeks: number
  currentWeek: number
}

export interface AnalysisSectionStatus<T = Partial<WeeklyAnalysis>> {
  sectionKey: AnalysisSectionKey
  status: 'missing' | 'pending' | 'running' | 'complete' | 'error'
  generatedAt?: string
  updatedAt?: string
  error?: string
  sourceFingerprint?: string
  cached: boolean
  payload?: T
  asOfDate?: string
  windowKey?: AnalysisWindowKey
}

export interface AnalysisManifest {
  schemaVersion: number
  asOfDate: string
  windowKey: AnalysisWindowKey
  windows: Record<AnalysisWindowKey, AnalysisWindow>
  sourceFingerprint: string
  sections: Record<AnalysisSectionKey, Omit<AnalysisSectionStatus, 'payload'>>
}

export interface CorrelationFinding {
  exercise: string
  lift: 'squat' | 'bench' | 'deadlift'
  correlation_direction: 'positive' | 'negative' | 'unclear'
  strength: 'strong' | 'moderate' | 'weak'
  reasoning: string
  caveat: string
}

export interface CorrelationReport {
  findings: CorrelationFinding[]
  summary: string
  generated_at: string
  window_start: string
  weeks: number
  cached: boolean
  cache_miss?: boolean
  insufficient_data?: boolean
  insufficient_data_reason?: string
}

export interface ProgramEvaluationReport {
  stance: 'continue' | 'monitor' | 'adjust' | 'critical'
  summary: string
  what_is_working: string[]
  what_is_not_working: string[]
  competition_alignment: {
    competition: string
    role: 'primary' | 'practice'
    weeks_to_comp?: number | null
    alignment: 'good' | 'mixed' | 'poor'
    reason: string
  }[]
  goal_status: {
    goal: string
    priority: 'primary' | 'secondary' | 'optional'
    status: 'achieved' | 'on_track' | 'at_risk' | 'off_track' | 'unclear'
    reason: string
  }[]
  competition_strategy: {
    competition: string
    priority: 'prioritize' | 'supporting' | 'practice' | 'deprioritize' | 'drop'
    approach: string
    reason: string
  }[]
  weight_class_strategy: {
    recommendation: string
    recommended_weight_class_kg: number | null
    viable_options: { weight_class_kg: number; suitability: string; reason: string }[]
  }
  small_changes: { change: string; why: string; risk: string; priority: 'low' | 'moderate' | 'high' }[]
  external_factors: { factor: string; impact: 'low' | 'moderate' | 'high'; reason: string; separate_from_program: boolean }[]
  monitoring_focus: string[]
  key_takeaways: string[]
  conclusion: string
  insufficient_data?: boolean
  insufficient_data_reason?: string
  generated_at: string
  window_start: string
  weeks: number
  cached: boolean
  cache_miss?: boolean
}

export interface MaxTargets {
  squat_kg: number
  bench_kg: number
  deadlift_kg: number
  total_kg: number
}

export interface MaxHistoryStore {
  pk?: string
  sk?: string
  entries: {
    id?: string
    entry_id?: string
    date: string
    squat_kg: number | null
    bench_kg: number | null
    deadlift_kg: number | null
    total_kg: number | null
    bodyweight_kg: number | null
    context: string
  }[]
  updated_at?: string
}

export interface MaxesCurrentResponse {
  targets: MaxTargets
  history: MaxHistoryStore
}

export interface StatResult {
  n: number
  rank: number
  beat: number
  tied: number
  percentile: number
  pct_of_max: number
  pct_of_mean: number
  median: number
  mean: number
  max: number
}

export interface FilterCategories {
  federations: string[]
  regions: string[]
  equipment: string[]
  sex: string[]
  age_classes: string[]
  event_types: string[]
  years: number[]
  country_federations?: Record<string, string[]>
  country_regions?: Record<string, string[]>
  region_federations?: Record<string, string[]>
}

export interface StatsAnalyzePayload {
  squat?: number
  bench?: number
  deadlift?: number
  bodyweight?: number
  sex_code: string
  federation?: string
  country?: string
  region?: string
  equipment?: string
  sex?: string
  age_class?: string
  year?: number
  event_type?: string
}

export interface StatsAnalyzeResponse {
  dataset_size: number
  computed: { total_kg: number | null; dots: number | null }
  analysis: Partial<Record<'Squat' | 'Bench' | 'Deadlift' | 'Total' | 'Dots', StatResult>>
}

export interface CategoriesResponse {
  categories: FilterCategories | null
  loading: boolean
  error: string | null
}

export interface RankingPercentileCard {
  squat: number | null
  bench: number | null
  deadlift: number | null
  total: number | null
  top10_mean_squat: number | null
  top10_mean_bench: number | null
  top10_mean_deadlift: number | null
  top10_mean_total: number | null
}

export interface RankingPercentileResult {
  global: RankingPercentileCard
  national: RankingPercentileCard | null
  regional: RankingPercentileCard | null
  weight_class_label: string | null
  meta: {
    global_n: number
    national_n: number | null
    regional_n: number | null
  }
}

export interface RankingPercentileParams {
  squat_kg?: number
  bench_kg?: number
  deadlift_kg?: number
  bodyweight_kg?: number
  sex_code?: string
  country?: string
  region?: string
  age_class?: string
  equipment?: string
}
