import { createHash } from 'node:crypto'
import { AppError } from '../../middleware/errorHandler'
import type {
  CustomFrameTemplate,
  FormulaTerm,
  FrameAggregationKind,
  FrameDataSource,
  FrameFormulaKind,
  FrameGroupBy,
  FrameLiftFilter,
  FrameNormalizeKind,
  FrameSpec,
  FrameTransformKind,
  ParameterSpec,
  SemanticSchemaDoc,
  TransformSpec,
  ZoneRule,
} from './types'

export const SCHEMA_VERSION = 'v1' as const
export const MAX_PARAMETERS = 20
export const MAX_TERMS = 12
export const MAX_ZONES = 8

const VALID_SOURCES = new Set<FrameDataSource>(['sets', 'sessions', 'weekly_loads', 'competitions'])
const VALID_GROUPS = new Set<FrameGroupBy>(['week', 'session', 'date'])
const VALID_LIFTS = new Set<FrameLiftFilter>(['all', 'squat', 'bench', 'deadlift'])
const VALID_KINDS = new Set<FrameFormulaKind>(['inol', 'weighted_sum', 'rolling_regression', 'recovery_decay', 'ratio'])
const VALID_AGGS = new Set<FrameAggregationKind>(['mean', 'sum', 'max', 'min', 'last', 'count'])
const VALID_NORMS = new Set<FrameNormalizeKind>(['none', 'zscore', 'pct_max'])
const VALID_TRANSFORMS = new Set<FrameTransformKind>(['none', 'rolling_mean', 'ewma', 'rolling_slope', 'exponential_decay'])

export const ALLOWED_FIELDS_BY_SOURCE: Record<FrameDataSource, Set<string>> = {
  sets: new Set(['kg', 'reps', 'rpe', 'e1rm_kg', 'volume_kg', 'intensity_pct', 'set_count']),
  sessions: new Set(['session_rpe', 'body_weight_kg', 'wellness_mean', 'completed_flag']),
  weekly_loads: new Set([
    'axial',
    'neural',
    'peripheral',
    'systemic',
    'raw_inol_squat',
    'raw_inol_bench',
    'raw_inol_deadlift',
    'fi_score',
    'tsb',
    'acwr',
    'wellness_mean',
    'e1rm_total_kg',
  ]),
  competitions: new Set(['squat_kg', 'bench_kg', 'deadlift_kg', 'total_kg', 'bw_kg', 'dots']),
}

export const SEMANTIC_SCHEMA_V1: SemanticSchemaDoc = {
  schema_version: SCHEMA_VERSION,
  max_rows_per_table: 25000,
  tables: {
    sets: [
      { name: 'session_date', type: 'string' },
      { name: 'week_index', type: 'int' },
      { name: 'block_id', type: 'string' },
      { name: 'lift', type: 'string' },
      { name: 'exercise_name', type: 'string' },
      { name: 'kg', type: 'float' },
      { name: 'reps', type: 'int' },
      { name: 'rpe', type: 'float' },
      { name: 'status', type: 'string' },
      { name: 'e1rm_kg', type: 'float' },
      { name: 'rpe_table', type: 'string' },
    ],
    sessions: [
      { name: 'session_id', type: 'string' },
      { name: 'session_date', type: 'string' },
      { name: 'week_index', type: 'int' },
      { name: 'block_id', type: 'string' },
      { name: 'phase_name', type: 'string' },
      { name: 'session_rpe', type: 'float' },
      { name: 'body_weight_kg', type: 'float' },
      { name: 'wellness_mean', type: 'float' },
      { name: 'completed', type: 'bool' },
    ],
    weekly_loads: [
      { name: 'week_start', type: 'string' },
      { name: 'axial', type: 'float' },
      { name: 'neural', type: 'float' },
      { name: 'peripheral', type: 'float' },
      { name: 'systemic', type: 'float' },
      { name: 'raw_inol_squat', type: 'float' },
      { name: 'raw_inol_bench', type: 'float' },
      { name: 'raw_inol_deadlift', type: 'float' },
      { name: 'fi_score', type: 'float' },
      { name: 'tsb', type: 'float' },
      { name: 'acwr', type: 'float' },
    ],
    competitions: [
      { name: 'comp_date', type: 'string' },
      { name: 'squat_kg', type: 'float' },
      { name: 'bench_kg', type: 'float' },
      { name: 'deadlift_kg', type: 'float' },
      { name: 'total_kg', type: 'float' },
      { name: 'bw_kg', type: 'float' },
      { name: 'dots', type: 'float' },
      { name: 'exclude_from_calibration', type: 'bool' },
    ],
    glossary_versions: [
      { name: 'exercise_name', type: 'string' },
      { name: 'effective_from', type: 'string' },
      { name: 'effective_to', type: 'string' },
      { name: 'axial', type: 'float' },
      { name: 'neural', type: 'float' },
      { name: 'peripheral', type: 'float' },
      { name: 'systemic', type: 'float' },
      { name: 'lift_transfer', type: 'json' },
    ],
  },
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
}

export function computeDefinitionHash(
  spec: FrameSpec,
  parameters: ParameterSpec[],
  schemaVersion: string = SCHEMA_VERSION,
): string {
  const canonical = stableStringify({
    parameters,
    schema_version: schemaVersion,
    spec,
  })
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

export function validateParameterSpecs(raw: unknown): ParameterSpec[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new AppError('parameters must be an array', 400, 'INVALID_PARAMETERS')
  if (raw.length > MAX_PARAMETERS) throw new AppError(`At most ${MAX_PARAMETERS} parameters allowed`, 400, 'INVALID_PARAMETERS')
  const seen = new Set<string>()
  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new AppError(`Parameter spec at index ${idx} must be an object`, 400, 'INVALID_PARAMETERS')
    }
    const obj = item as Record<string, unknown>
    const name = typeof obj.name === 'string' ? obj.name.trim() : ''
    if (!/^[a-z][a-z0-9_]{0,47}$/.test(name)) {
      throw new AppError(`Parameter name '${name}' must match [a-z][a-z0-9_]*`, 400, 'INVALID_PARAMETERS')
    }
    if (seen.has(name)) {
      throw new AppError(`Duplicate parameter name '${name}'`, 400, 'INVALID_PARAMETERS')
    }
    seen.add(name)
    const min = Number(obj.min)
    const max = Number(obj.max)
    const def = Number(obj.default)
    const step = obj.step === undefined ? 0.1 : Number(obj.step)
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(def) || !Number.isFinite(step)) {
      throw new AppError(`Parameter '${name}' bounds must be finite numbers`, 400, 'INVALID_PARAMETERS')
    }
    if (min > max) throw new AppError(`Parameter '${name}' min cannot exceed max`, 400, 'INVALID_PARAMETERS')
    if (def < min || def > max) {
      throw new AppError(`Parameter '${name}' default must be within [${min}, ${max}]`, 400, 'INVALID_PARAMETERS')
    }
    return {
      name,
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 64) : name,
      default: def,
      min,
      max,
      step: step > 0 ? step : 0.1,
      unit: typeof obj.unit === 'string' ? obj.unit.trim().slice(0, 24) : '',
    }
  })
}

export function validateFrameSpec(raw: unknown, parameters: ParameterSpec[]): FrameSpec {
  if (!raw || typeof raw !== 'object') {
    throw new AppError('spec must be a valid declarative formula object', 400, 'INVALID_SPEC')
  }
  const obj = raw as Record<string, unknown>
  const source = String(obj.source || '') as FrameDataSource
  if (!VALID_SOURCES.has(source)) {
    throw new AppError(`Invalid data source '${source}'`, 400, 'INVALID_SPEC')
  }
  const group_by = (obj.group_by ? String(obj.group_by) : 'week') as FrameGroupBy
  if (!VALID_GROUPS.has(group_by)) {
    throw new AppError(`Invalid group_by '${group_by}'`, 400, 'INVALID_SPEC')
  }
  const lift_filter = (obj.lift_filter ? String(obj.lift_filter) : 'all') as FrameLiftFilter
  if (!VALID_LIFTS.has(lift_filter)) {
    throw new AppError(`Invalid lift_filter '${lift_filter}'`, 400, 'INVALID_SPEC')
  }
  const kind = String(obj.kind || '') as FrameFormulaKind
  if (!VALID_KINDS.has(kind)) {
    throw new AppError(`Invalid formula kind '${kind}'`, 400, 'INVALID_SPEC')
  }
  const base_offset = obj.base_offset === undefined ? 0 : Number(obj.base_offset)
  if (!Number.isFinite(base_offset)) {
    throw new AppError('base_offset must be a finite number', 400, 'INVALID_SPEC')
  }

  const paramNames = new Set(parameters.map(p => p.name))
  const allowedFields = ALLOWED_FIELDS_BY_SOURCE[source]
  const rawTerms = Array.isArray(obj.terms) ? obj.terms : []
  if (rawTerms.length > MAX_TERMS) {
    throw new AppError(`At most ${MAX_TERMS} formula terms allowed`, 400, 'INVALID_SPEC')
  }
  if (kind !== 'inol' && rawTerms.length === 0) {
    throw new AppError('Formula requires at least one term', 400, 'INVALID_SPEC')
  }
  if (kind === 'ratio' && rawTerms.length !== 2) {
    throw new AppError('Ratio formula requires exactly two terms', 400, 'INVALID_SPEC')
  }

  const terms: FormulaTerm[] = rawTerms.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new AppError(`Formula term at index ${idx} must be an object`, 400, 'INVALID_SPEC')
    }
    const t = item as Record<string, unknown>
    const field = String(t.field || '').trim()
    if (!allowedFields.has(field)) {
      throw new AppError(`Field '${field}' is not valid for source '${source}'`, 400, 'INVALID_SPEC')
    }
    const agg = (t.agg ? String(t.agg) : 'mean') as FrameAggregationKind
    if (!VALID_AGGS.has(agg)) {
      throw new AppError(`Invalid aggregation '${agg}'`, 400, 'INVALID_SPEC')
    }
    const normalize = (t.normalize ? String(t.normalize) : 'none') as FrameNormalizeKind
    if (!VALID_NORMS.has(normalize)) {
      throw new AppError(`Invalid normalization '${normalize}'`, 400, 'INVALID_SPEC')
    }
    const weight = t.weight === undefined ? 1 : Number(t.weight)
    const scale = t.scale === undefined ? 1 : Number(t.scale)
    const offset = t.offset === undefined ? 0 : Number(t.offset)
    if (!Number.isFinite(weight) || !Number.isFinite(scale) || !Number.isFinite(offset)) {
      throw new AppError(`Term '${field}' has non-finite coefficients`, 400, 'INVALID_SPEC')
    }
    const weight_param = typeof t.weight_param === 'string' && t.weight_param.trim() ? t.weight_param.trim() : null
    if (weight_param && !paramNames.has(weight_param)) {
      throw new AppError(`Unknown weight_param '${weight_param}'`, 400, 'INVALID_SPEC')
    }
    return {
      label: typeof t.label === 'string' && t.label.trim() ? t.label.trim().slice(0, 64) : field,
      field,
      agg,
      weight,
      weight_param,
      scale,
      offset,
      normalize,
    }
  })

  const rawTransform = (obj.transform && typeof obj.transform === 'object' ? obj.transform : {}) as Record<string, unknown>
  const transformKind = (rawTransform.kind ? String(rawTransform.kind) : 'none') as FrameTransformKind
  if (!VALID_TRANSFORMS.has(transformKind)) {
    throw new AppError(`Invalid transform kind '${transformKind}'`, 400, 'INVALID_SPEC')
  }
  const transform: TransformSpec = {
    kind: transformKind,
    window: rawTransform.window != null ? Number(rawTransform.window) : null,
    window_param: typeof rawTransform.window_param === 'string' && rawTransform.window_param.trim() ? rawTransform.window_param.trim() : null,
    half_life_days: rawTransform.half_life_days != null ? Number(rawTransform.half_life_days) : null,
    half_life_param: typeof rawTransform.half_life_param === 'string' && rawTransform.half_life_param.trim() ? rawTransform.half_life_param.trim() : null,
    alpha: rawTransform.alpha != null ? Number(rawTransform.alpha) : null,
    alpha_param: typeof rawTransform.alpha_param === 'string' && rawTransform.alpha_param.trim() ? rawTransform.alpha_param.trim() : null,
    clamp_min: rawTransform.clamp_min != null ? Number(rawTransform.clamp_min) : null,
    clamp_max: rawTransform.clamp_max != null ? Number(rawTransform.clamp_max) : null,
  }
  for (const p of [transform.window_param, transform.half_life_param, transform.alpha_param]) {
    if (p && !paramNames.has(p)) {
      throw new AppError(`Unknown transform parameter '${p}'`, 400, 'INVALID_SPEC')
    }
  }
  if (transform.clamp_min != null && transform.clamp_max != null && transform.clamp_min > transform.clamp_max) {
    throw new AppError('clamp_min cannot exceed clamp_max', 400, 'INVALID_SPEC')
  }

  const rawZones = Array.isArray(obj.zones) ? obj.zones : []
  if (rawZones.length > MAX_ZONES) {
    throw new AppError(`At most ${MAX_ZONES} zones allowed`, 400, 'INVALID_SPEC')
  }
  const zones: ZoneRule[] = rawZones.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new AppError(`Zone at index ${idx} must be an object`, 400, 'INVALID_SPEC')
    }
    const z = item as Record<string, unknown>
    const label = typeof z.label === 'string' ? z.label.trim().slice(0, 40) : ''
    if (!label) throw new AppError('Zone label cannot be empty', 400, 'INVALID_SPEC')
    const max_param = typeof z.max_param === 'string' && z.max_param.trim() ? z.max_param.trim() : null
    if (max_param && !paramNames.has(max_param)) {
      throw new AppError(`Unknown zone max_param '${max_param}'`, 400, 'INVALID_SPEC')
    }
    const max = z.max != null ? Number(z.max) : null
    if (max !== null && !Number.isFinite(max)) {
      throw new AppError(`Zone '${label}' max must be finite`, 400, 'INVALID_SPEC')
    }
    return { label, max, max_param }
  })

  const rawInol = obj.inol_options && typeof obj.inol_options === 'object'
    ? (obj.inol_options as Record<string, unknown>)
    : null
  const inol_options = rawInol
    ? {
        stimulus_multiplier_param: typeof rawInol.stimulus_multiplier_param === 'string' ? rawInol.stimulus_multiplier_param.trim() || null : null,
        min_rpe_param: typeof rawInol.min_rpe_param === 'string' ? rawInol.min_rpe_param.trim() || null : null,
        cap_threshold_param: typeof rawInol.cap_threshold_param === 'string' ? rawInol.cap_threshold_param.trim() || null : null,
      }
    : null
  if (inol_options) {
    for (const p of [inol_options.stimulus_multiplier_param, inol_options.min_rpe_param, inol_options.cap_threshold_param]) {
      if (p && !paramNames.has(p)) {
        throw new AppError(`Unknown INOL parameter '${p}'`, 400, 'INVALID_SPEC')
      }
    }
  }

  return {
    schema_version: SCHEMA_VERSION,
    source,
    group_by,
    lift_filter,
    kind,
    terms,
    base_offset,
    transform,
    zones,
    inol_options,
  }
}

export function resolveParamValues(specs: ParameterSpec[], rawParams: unknown): Record<string, number> {
  const input = (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Record<string, unknown>
  const resolved: Record<string, number> = {}
  const allowed = new Set(specs.map(s => s.name))
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw new AppError(`Unknown parameter '${key}'`, 400, 'INVALID_PARAMETERS')
    }
  }
  for (const spec of specs) {
    const val = input[spec.name] === undefined ? spec.default : Number(input[spec.name])
    if (!Number.isFinite(val)) {
      throw new AppError(`Parameter '${spec.name}' must be a finite number`, 400, 'INVALID_PARAMETERS')
    }
    if (val < spec.min || val > spec.max) {
      throw new AppError(`Parameter '${spec.name}' value ${val} is outside [${spec.min}, ${spec.max}]`, 400, 'INVALID_PARAMETERS')
    }
    resolved[spec.name] = val
  }
  return resolved
}

function makeTemplate(
  id: string,
  name: string,
  description: string,
  parameters: ParameterSpec[],
  rawSpec: FrameSpec,
): CustomFrameTemplate {
  const canonicalParams = validateParameterSpecs(parameters)
  const spec = validateFrameSpec(rawSpec, canonicalParams)
  return {
    id,
    forked_from: id,
    name,
    description,
    engine: 'lambda_frame',
    schema_version: SCHEMA_VERSION,
    parameters: canonicalParams,
    spec,
    definition_hash: computeDefinitionHash(spec, canonicalParams, SCHEMA_VERSION),
  }
}

export const BUILTIN_TEMPLATES: CustomFrameTemplate[] = [
  makeTemplate(
    'inol',
    'Weekly INOL (Custom Stimulus)',
    'Weekly Intensity & Number of Lifts across working sets with adjustable stimulus multiplier, minimum RPE floor, and weekly cap.',
    [
      { name: 'stimulus_multiplier', label: 'Stimulus multiplier', default: 1.0, min: 0.5, max: 2.0, step: 0.05, unit: 'x' },
      { name: 'min_rpe', label: 'Minimum working RPE', default: 6.0, min: 5.0, max: 9.0, step: 0.5, unit: 'RPE' },
      { name: 'cap_threshold', label: 'Upper weekly INOL cap', default: 3.0, min: 1.5, max: 5.0, step: 0.1, unit: 'INOL' },
    ],
    {
      schema_version: SCHEMA_VERSION,
      source: 'sets',
      group_by: 'week',
      lift_filter: 'all',
      kind: 'inol',
      terms: [],
      base_offset: 0,
      transform: { kind: 'none' },
      zones: [
        { label: 'low', max: 0.8 },
        { label: 'productive', max_param: 'cap_threshold' },
        { label: 'high', max: null },
      ],
      inol_options: {
        stimulus_multiplier_param: 'stimulus_multiplier',
        min_rpe_param: 'min_rpe',
        cap_threshold_param: 'cap_threshold',
      },
    },
  ),
  makeTemplate(
    'fatigue_index',
    'Weighted Fatigue Index',
    'Four-dimension weighted fatigue blend (axial, neural, peripheral, systemic) with configurable EWMA smoothing.',
    [
      { name: 'axial_weight', label: 'Axial weight', default: 0.35, min: 0, max: 1, step: 0.05, unit: 'w' },
      { name: 'neural_weight', label: 'Neural weight', default: 0.3, min: 0, max: 1, step: 0.05, unit: 'w' },
      { name: 'peripheral_weight', label: 'Peripheral weight', default: 0.2, min: 0, max: 1, step: 0.05, unit: 'w' },
      { name: 'systemic_weight', label: 'Systemic weight', default: 0.15, min: 0, max: 1, step: 0.05, unit: 'w' },
      { name: 'smoothing_alpha', label: 'EWMA smoothing', default: 0.4, min: 0.1, max: 1, step: 0.05, unit: 'alpha' },
    ],
    {
      schema_version: SCHEMA_VERSION,
      source: 'weekly_loads',
      group_by: 'week',
      lift_filter: 'all',
      kind: 'weighted_sum',
      base_offset: 0,
      terms: [
        { label: 'Axial fatigue', field: 'axial', agg: 'mean', weight: 0.35, weight_param: 'axial_weight', scale: 1, offset: 0, normalize: 'none' },
        { label: 'Neural fatigue', field: 'neural', agg: 'mean', weight: 0.3, weight_param: 'neural_weight', scale: 1, offset: 0, normalize: 'none' },
        { label: 'Peripheral fatigue', field: 'peripheral', agg: 'mean', weight: 0.2, weight_param: 'peripheral_weight', scale: 1, offset: 0, normalize: 'none' },
        { label: 'Systemic fatigue', field: 'systemic', agg: 'mean', weight: 0.15, weight_param: 'systemic_weight', scale: 1, offset: 0, normalize: 'none' },
      ],
      transform: { kind: 'ewma', alpha: 0.4, alpha_param: 'smoothing_alpha', clamp_min: 0, clamp_max: 100 },
      zones: [
        { label: 'fresh', max: 40 },
        { label: 'productive', max: 75 },
        { label: 'overreaching', max: null },
      ],
    },
  ),
  makeTemplate(
    'readiness',
    'Meet Readiness Score',
    'Composite readiness blending Training Stress Balance, fatigue load penalty, and wellness scores on a 0-100 scale.',
    [
      { name: 'tsb_weight', label: 'TSB weight', default: 1.0, min: 0, max: 3, step: 0.1, unit: 'x' },
      { name: 'fatigue_penalty', label: 'Fatigue penalty', default: -0.5, min: -2, max: 0, step: 0.1, unit: 'x' },
      { name: 'wellness_weight', label: 'Wellness weight', default: 8.0, min: 0, max: 15, step: 0.5, unit: 'pts' },
    ],
    {
      schema_version: SCHEMA_VERSION,
      source: 'weekly_loads',
      group_by: 'week',
      lift_filter: 'all',
      kind: 'weighted_sum',
      base_offset: 50,
      terms: [
        { label: 'Training Stress Balance', field: 'tsb', agg: 'mean', weight: 1, weight_param: 'tsb_weight', scale: 1, offset: 0, normalize: 'none' },
        { label: 'Fatigue load penalty', field: 'fi_score', agg: 'mean', weight: -0.5, weight_param: 'fatigue_penalty', scale: 1, offset: 0, normalize: 'none' },
        { label: 'Wellness score', field: 'wellness_mean', agg: 'mean', weight: 8, weight_param: 'wellness_weight', scale: 1, offset: 0, normalize: 'none' },
      ],
      transform: { kind: 'none', clamp_min: 0, clamp_max: 100 },
      zones: [
        { label: 'fatigued', max: 45 },
        { label: 'ready', max: 75 },
        { label: 'peaked', max: null },
      ],
    },
  ),
  makeTemplate(
    'rolling_progression',
    'Rolling e1RM Progression Slope',
    'Weekly linear progression slope (kg/week) over a configurable rolling training window.',
    [
      { name: 'window_weeks', label: 'Rolling window', default: 4, min: 2, max: 12, step: 1, unit: 'wks' },
    ],
    {
      schema_version: SCHEMA_VERSION,
      source: 'sets',
      group_by: 'week',
      lift_filter: 'squat',
      kind: 'rolling_regression',
      base_offset: 0,
      terms: [
        { label: 'Weekly top e1RM', field: 'e1rm_kg', agg: 'max', weight: 1, scale: 1, offset: 0, normalize: 'none' },
      ],
      transform: { kind: 'rolling_slope', window: 4, window_param: 'window_weeks' },
      zones: [
        { label: 'regressing', max: -0.25 },
        { label: 'maintaining', max: 0.25 },
        { label: 'progressing', max: null },
      ],
    },
  ),
  makeTemplate(
    'recovery_decay',
    'Recovery Half-Life Decay',
    'Exponentially decaying fatigue accumulation with customizable athlete recovery half-life in days.',
    [
      { name: 'half_life_days', label: 'Recovery half-life', default: 5, min: 2, max: 14, step: 0.5, unit: 'days' },
      { name: 'load_scale', label: 'Load scale', default: 1, min: 0.25, max: 2, step: 0.05, unit: 'x' },
    ],
    {
      schema_version: SCHEMA_VERSION,
      source: 'weekly_loads',
      group_by: 'week',
      lift_filter: 'all',
      kind: 'recovery_decay',
      base_offset: 0,
      terms: [
        { label: 'Systemic load', field: 'fi_score', agg: 'mean', weight: 1, weight_param: 'load_scale', scale: 1, offset: 0, normalize: 'none' },
      ],
      transform: { kind: 'exponential_decay', half_life_days: 5, half_life_param: 'half_life_days' },
      zones: [
        { label: 'recovered', max: 45 },
        { label: 'accumulating', max: 85 },
        { label: 'saturated', max: null },
      ],
    },
  ),
]
