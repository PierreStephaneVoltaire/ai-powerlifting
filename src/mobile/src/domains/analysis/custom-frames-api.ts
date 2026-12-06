import { nativeFetch } from '@/domains/auth'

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

export interface FrameSeriesPoint {
  x?: string
  date?: string
  week?: string
  value: number
  label?: string
  zone?: string
}

export interface SensitivityBandPoint {
  date?: string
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
    runs: {
      prior_shift: number
      spearman_rho: number | null
      next_week_hit_rate: number | null
    }[]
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
}

export interface BacktestJobRecord {
  job_id: string
  athlete_pk: string
  metric_id: string
  version: number
  definition_hash: string
  rpe_table: string
  status: BacktestJobStatus
  emr_job_run_id: string | null
  output_s3_uri: string | null
  created_at: string
  updated_at: string
  error: string | null
  report_card: BacktestReportCard | null
}

export async function fetchTemplatesAndSchema(signal?: AbortSignal): Promise<{
  templates: CustomFrameTemplate[]
  schema: SemanticSchemaDoc
}> {
  return nativeFetch('/custom-frames/templates', { signal })
}

export async function fetchSavedMetrics(signal?: AbortSignal): Promise<MetricSummary[]> {
  const data = await nativeFetch<{ metrics: MetricSummary[] }>('/custom-frames', { signal })
  return data.metrics
}

export async function fetchMetricVersions(metricId: string, signal?: AbortSignal): Promise<MetricDefinitionRecord[]> {
  const data = await nativeFetch<{ metric_id: string; versions: MetricDefinitionRecord[] }>(
    `/custom-frames/${encodeURIComponent(metricId)}/versions`,
    { signal },
  )
  return data.versions
}

export async function saveMetricVersion(payload: {
  metric_id?: string
  name: string
  description: string
  forked_from: string | null
  engine: CustomFrameEngine
  parameters: ParameterSpec[]
  spec: FrameSpec
}): Promise<MetricDefinitionRecord> {
  return nativeFetch<MetricDefinitionRecord>('/custom-frames', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function previewCustomFrame(payload: {
  spec: FrameSpec
  parameters: ParameterSpec[]
  params: Record<string, number>
  include_sensitivity?: boolean
}): Promise<FrameExecutionResult> {
  return nativeFetch<FrameExecutionResult>('/custom-frames/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function runSavedMetric(
  metricId: string,
  payload: { version?: number; params?: Record<string, number>; include_sensitivity?: boolean },
): Promise<FrameExecutionResult> {
  return nativeFetch<FrameExecutionResult>(
    `/custom-frames/${encodeURIComponent(metricId)}/run`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
}

export async function startSparkBacktest(
  metricId: string,
  payload: { version?: number; params?: Record<string, number>; holdout_weeks?: number; prior_delta?: number },
): Promise<BacktestJobRecord> {
  return nativeFetch<BacktestJobRecord>(
    `/custom-frames/${encodeURIComponent(metricId)}/backtest`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
}

export async function fetchBacktestJob(jobId: string, signal?: AbortSignal): Promise<BacktestJobRecord> {
  return nativeFetch<BacktestJobRecord>(`/custom-frames/jobs/${encodeURIComponent(jobId)}`, { signal })
}
