import type {
  CustomFrameTemplate,
  FrameAggregationKind,
  FrameDataSource,
  FrameFormulaKind,
  FrameGroupBy,
  FrameLiftFilter,
  FrameNormalizeKind,
  FrameTransformKind,
} from '@/api/customFrames'

export const SOURCE_LABELS: Record<FrameDataSource, string> = {
  weekly_loads: 'Weekly Loads & Fatigue',
  sets: 'Working Sets',
  sessions: 'Training Sessions',
  competitions: 'Competitions',
}

export const TABLE_LABELS: Record<string, string> = {
  sets: 'Working Sets',
  sessions: 'Training Sessions',
  weekly_loads: 'Weekly Loads & Fatigue',
  competitions: 'Competitions',
  glossary_versions: 'Exercise Library',
}

export const FORMULA_KIND_LABELS: Record<FrameFormulaKind, string> = {
  weighted_sum: 'Weighted Blend',
  inol: 'Weekly INOL Variant',
  rolling_regression: 'Rolling Progression Slope',
  recovery_decay: 'Recovery Half-Life Decay',
  ratio: 'Two-Metric Ratio',
}

export const GROUP_LABELS: Record<FrameGroupBy, string> = {
  week: 'By Training Week',
  session: 'By Session',
  date: 'By Calendar Date',
}

export const LIFT_LABELS: Record<FrameLiftFilter, string> = {
  all: 'All Lifts',
  squat: 'Squat',
  bench: 'Bench Press',
  deadlift: 'Deadlift',
}

export const AGG_LABELS: Record<FrameAggregationKind, string> = {
  mean: 'Average',
  sum: 'Sum',
  max: 'Max',
  min: 'Min',
  last: 'Latest',
  count: 'Count',
}

export const NORM_LABELS: Record<FrameNormalizeKind, string> = {
  none: 'Raw value',
  zscore: 'Standardized (Z-Score)',
  pct_max: '% of Peak',
}

export const TRANSFORM_LABELS: Record<FrameTransformKind, string> = {
  none: 'None',
  rolling_mean: 'Rolling Average',
  ewma: 'Weighted Moving Average',
  rolling_slope: 'Rolling Slope (per week)',
  exponential_decay: 'Exponential Recovery Decay',
}

export const FIELD_LABELS: Record<string, string> = {
  session_date: 'Session Date',
  week_index: 'Training Week',
  block_id: 'Training Block',
  lift: 'Lift',
  exercise_name: 'Exercise Name',
  kg: 'Load (kg)',
  reps: 'Reps',
  rpe: 'RPE',
  status: 'Set Status',
  e1rm_kg: 'Estimated 1RM (kg)',
  rpe_table: 'RPE Table',
  volume_kg: 'Set Volume (kg)',
  intensity_pct: 'Relative Intensity (%)',
  set_count: 'Working Set Count',
  session_id: 'Session',
  phase_name: 'Training Phase',
  session_rpe: 'Session RPE',
  body_weight_kg: 'Bodyweight (kg)',
  wellness_mean: 'Wellness Average',
  completed: 'Completed',
  completed_flag: 'Completion Rate',
  week_start: 'Week Start Date',
  axial: 'Axial Fatigue',
  neural: 'Neural Fatigue',
  peripheral: 'Peripheral Fatigue',
  systemic: 'Systemic Fatigue',
  raw_inol_squat: 'Raw Squat INOL',
  raw_inol_bench: 'Raw Bench INOL',
  raw_inol_deadlift: 'Raw Deadlift INOL',
  fi_score: 'Fatigue Index',
  tsb: 'Training Stress Balance (TSB)',
  acwr: 'Workload Ratio (ACWR)',
  e1rm_total_kg: 'Estimated Total (kg)',
  comp_date: 'Competition Date',
  squat_kg: 'Meet Squat (kg)',
  bench_kg: 'Meet Bench (kg)',
  deadlift_kg: 'Meet Deadlift (kg)',
  total_kg: 'Meet Total (kg)',
  bw_kg: 'Weigh-In Bodyweight (kg)',
  dots: 'DOTS Score',
  exclude_from_calibration: 'Excluded from Calibration',
  effective_from: 'Effective From',
  effective_to: 'Effective Until',
  lift_transfer: 'Lift Transfer Weights',
}

const VALUE_TYPE_LABELS: Record<string, string> = {
  float: 'Number',
  int: 'Whole number',
  string: 'Text',
  bool: 'Yes / No',
  json: 'Breakdown',
}

const OUTCOME_LABELS: Record<string, string> = {
  delta_e1rm_pct: 'Next-week e1RM change (%)',
  rpe_drift: 'RPE drift',
  failed_set_rate: 'Missed-set rate',
}

const VERDICT_LABELS: Record<string, string> = {
  promising: 'Strong signal',
  weak_signal: 'Modest signal',
  noisy: 'Weak signal',
  insufficient_data: 'Not enough history',
}

const COHORT_FIELD_LABELS: Record<string, string> = {
  squat_kg: 'Squat',
  bench_kg: 'Bench',
  deadlift_kg: 'Deadlift',
  total_kg: 'Total',
  dots: 'DOTS',
}

const SUMMARY_LABELS: Record<string, string> = {
  points: 'Data points',
  latest: 'Latest',
  mean: 'Average',
  min: 'Lowest',
  max: 'Peak',
  std: 'Spread',
}

export function formatFieldName(field: string): string {
  return FIELD_LABELS[field] ?? field.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase())
}

export function formatTableName(table: string): string {
  return TABLE_LABELS[table] ?? table.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase())
}

export function formatValueType(type: string): string {
  return VALUE_TYPE_LABELS[type] ?? type
}

export function formatRpeTable(table: string | null | undefined): string {
  if (!table) return 'RTS'
  const normalized = table.toLowerCase()
  if (normalized === 'helms') return 'Helms'
  if (normalized === 'rts' || normalized === 'tuscherer') return 'RTS'
  return table
}

export function formatOutcomeName(target: string): string {
  return OUTCOME_LABELS[target] ?? target.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase())
}

export function formatVerdictGrade(grade: string): string {
  return VERDICT_LABELS[grade] ?? grade.replace(/_/g, ' ')
}

export function formatCohortField(field: string): string {
  return COHORT_FIELD_LABELS[field] ?? field.replace(/_kg$/, '').replace(/_/g, ' ')
}

export function formatSummaryKey(key: string): string {
  return SUMMARY_LABELS[key] ?? key.replace(/_/g, ' ')
}

export function formatTemplateName(
  templateId: string | null | undefined,
  templates: CustomFrameTemplate[],
): string | null {
  if (!templateId) return null
  const match = templates.find(t => t.id === templateId)
  return match ? match.name : templateId.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase())
}
