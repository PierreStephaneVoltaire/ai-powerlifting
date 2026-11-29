export type CustomFrameEngine = 'lambda_frame' | 'spark_batch'
export type FrameDataSource = 'sets' | 'sessions' | 'weekly_loads' | 'competitions'
export type FrameGroupBy = 'week' | 'session' | 'date'
export type FrameLiftFilter = 'all' | 'squat' | 'bench' | 'deadlift'
export type FrameFormulaKind = 'inol' | 'weighted_sum' | 'rolling_regression' | 'recovery_decay' | 'ratio'
export type FrameAggregationKind = 'mean' | 'sum' | 'max' | 'min' | 'last' | 'count'
export type FrameNormalizeKind = 'none' | 'zscore' | 'pct_max'
export type FrameTransformKind = 'none' | 'rolling_mean' | 'ewma' | 'rolling_slope' | 'exponential_decay'

export interface FormulaTerm {
  label: string
  field: string
  agg: FrameAggregationKind
  weight: number
  weight_param?: string | null
  scale: number
  offset: number
  normalize: FrameNormalizeKind
}

export interface TransformSpec {
  kind: FrameTransformKind
  window?: number | null
  window_param?: string | null
  half_life_days?: number | null
  half_life_param?: string | null
  alpha?: number | null
  alpha_param?: string | null
  clamp_min?: number | null
  clamp_max?: number | null
}

export interface ZoneRule {
  label: string
  max?: number | null
  max_param?: string | null
}

export interface InolOptions {
  stimulus_multiplier_param?: string | null
  min_rpe_param?: string | null
  cap_threshold_param?: string | null
}

export interface FrameSpec {
  schema_version: 'v1'
  source: FrameDataSource
  group_by: FrameGroupBy
  lift_filter: FrameLiftFilter
  kind: FrameFormulaKind
  terms: FormulaTerm[]
  base_offset: number
  transform: TransformSpec
  zones: ZoneRule[]
  inol_options?: InolOptions | null
}

export interface ParameterSpec {
  name: string
  label: string
  default: number
  min: number
  max: number
  step: number
  unit: string
}

export interface SemanticColumnSpec {
  name: string
  type: 'string' | 'int' | 'float' | 'bool' | 'json'
}

export interface SemanticSchemaDoc {
  schema_version: 'v1'
  max_rows_per_table: number
  tables: Record<string, SemanticColumnSpec[]>
}

export interface CustomFrameTemplate {
  id: string
  forked_from: string
  name: string
  description: string
  engine: CustomFrameEngine
  schema_version: 'v1'
  parameters: ParameterSpec[]
  spec: FrameSpec
  definition_hash: string
}

export interface MetricDefinitionRecord {
  pk: string
  sk: string
  metric_id: string
  version: number
  athlete_pk: string
  name: string
  description: string
  forked_from: string | null
  engine: CustomFrameEngine
  parameters: ParameterSpec[]
  spec: FrameSpec
  definition_hash: string
  schema_version: 'v1'
  created_at: string
}

export interface MetricSummary {
  metric_id: string
  latest_version: number
  version_count: number
  name: string
  description: string
  forked_from: string | null
  engine: CustomFrameEngine
  definition_hash: string
  parameters: ParameterSpec[]
  spec: FrameSpec
  schema_version: 'v1'
  created_at: string
}

export interface SemanticSliceV1 {
  sets: Array<{
    session_date: string
    week_index: number
    block_id: string
    lift: string
    exercise_name: string
    kg: number
    reps: number
    rpe: number | null
    status: string
    e1rm_kg: number
    rpe_table: string
  }>
  sessions: Array<{
    session_id: string
    session_date: string
    week_index: number
    block_id: string
    phase_name: string
    session_rpe: number | null
    body_weight_kg: number | null
    wellness_mean: number | null
    completed: boolean
  }>
  weekly_loads: Array<{
    week_start: string
    week_index?: number
    axial: number
    neural: number
    peripheral: number
    systemic: number
    raw_inol_squat: number
    raw_inol_bench: number
    raw_inol_deadlift: number
    fi_score: number
    tsb: number
    acwr: number
    wellness_mean?: number | null
    e1rm_total_kg?: number | null
  }>
  competitions: Array<{
    comp_date: string
    squat_kg: number | null
    bench_kg: number | null
    deadlift_kg: number | null
    total_kg: number | null
    bw_kg: number | null
    dots: number | null
    exclude_from_calibration: boolean
  }>
  glossary_versions: Array<{
    exercise_name: string
    effective_from: string
    effective_to: string | null
    axial: number
    neural: number
    peripheral: number
    systemic: number
    lift_transfer: Record<string, unknown>
  }>
}

export interface FrameSeriesPoint {
  x?: string
  date?: string
  week?: string
  week_index?: number | null
  value: number
  label?: string
  zone?: string
}

export interface SensitivityBandPoint {
  x?: string
  date?: string
  baseline?: number
  lower: number
  upper: number
}

export interface ParameterImpact {
  parameter: string
  low_value: number
  high_value: number
  max_abs_shift: number
}

export interface QuickCorrelationResult {
  status: string
  sample_size: number
  spearman_rho: number | null
  pearson_r: number | null
  next_week_hit_rate: number | null
  target: string
}

export interface FrameExecutionResult {
  schema_version: 'v1'
  metric_id?: string
  version?: number
  rpe_table: string
  definition_hash: string
  params_used: Record<string, number>
  series: FrameSeriesPoint[]
  summary: Record<string, string | number | boolean | null>
  sensitivity: {
    delta: number
    band: SensitivityBandPoint[]
    parameter_impacts: ParameterImpact[]
  } | null
  quick_correlation: QuickCorrelationResult
  row_counts: Record<string, number>
  execution_ms: number
}

export type BacktestJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface BacktestReportCard {
  report_schema_version: string
  schema_version: string
  job_id: string
  athlete_pk: string
  metric_id: string
  version: number
  definition_hash: string
  rpe_table: string
  params_used: Record<string, number>
  generated_at: string
  holdout_split: {
    status: string
    total_weeks: number
    requested_holdout_weeks: number
    train_weeks: number
    holdout_weeks: number
    holdout_start: string | null
    holdout_end: string | null
    holdout_warning: string | null
  }
  outcomes: Record<
    string,
    {
      status: string
      sample_size: number
      holdout_sample_size: number
      spearman_rho: number | null
      pearson_r: number | null
      train_spearman_rho: number | null
      holdout_spearman_rho: number | null
      calibration_drift: number | null
      next_week_hit_rate: number | null
      holdout_hit_rate: number | null
    }
  >
  prior_sensitivity: {
    delta: number
    runs: Array<{
      prior_shift: number
      spearman_rho: number | null
      next_week_hit_rate: number | null
    }>
    min_spearman_rho: number | null
    max_spearman_rho: number | null
    rho_spread: number
    hit_rate_spread: number
    max_series_shift: number
    stability_grade: string
  }
  cohort_comparison: {
    status: string
    sample_size: number
    fallback_broadened?: boolean
    cohort_filters?: Record<string, string | null>
    percentiles: Record<string, number | null>
    cohort_medians?: Record<string, number | null>
  }
  verdict: {
    grade: string
    summary: string
    holdout_spearman_rho: number | null
    next_week_hit_rate: number | null
    stability_grade: string
  }
  row_counts?: Record<string, number>
}

export interface BacktestJobRecord {
  pk: string
  sk: string
  job_id: string
  athlete_pk: string
  metric_id: string
  version: number
  definition_hash: string
  rpe_table: string
  status: BacktestJobStatus
  emr_job_run_id: string | null
  input_s3_uri: string | null
  output_s3_uri: string | null
  created_at: string
  updated_at: string
  error: string | null
  report_card: BacktestReportCard | null
}
