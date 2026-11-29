import { createHash } from 'node:crypto'
import { AppError } from '../../middleware/errorHandler'
import type { CustomFrameTemplate, ParameterSpec, SemanticSchemaDoc } from './types'

export const SCHEMA_VERSION = 'v1' as const
export const MAX_SOURCE_BYTES = 32768
export const MAX_PARAMETERS = 20

const APPROVED_IMPORTS = new Set(['polars', 'numpy', 'scipy', 'scipy.stats', 'math', 'statistics'])
const FORBIDDEN_TOKENS = [
  /\b(?:eval|exec|compile|open|__import__|input|breakpoint|globals|locals|vars|getattr|setattr|delattr|hasattr)[ \t]*\(/,
  /\b(?:os|sys|subprocess|socket|urllib|http|pathlib|shutil|ctypes|importlib|builtins|pickle|boto3|botocore|requests)\b/,
  /\.[ \t]*__[a-zA-Z0-9_]+__/,
  /\b__[a-zA-Z0-9_]+__\b/,
  /\.[ \t]*format(?:_map)?[ \t]*\(/,
]

const COMPUTE_DEF_LINE_RE = /^def[ \t]+compute[ \t]*\([ \t]*[A-Za-z_][A-Za-z0-9_]*[ \t]*,[ \t]*[A-Za-z_][A-Za-z0-9_]*[ \t]*\)[ \t]*(?:->[^:\r\n]{1,64})?:/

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
  sourceCode: string,
  parameters: ParameterSpec[],
  schemaVersion: string = SCHEMA_VERSION,
): string {
  const canonical = stableStringify({
    parameters,
    schema_version: schemaVersion,
    source_code: sourceCode.trim(),
  })
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

function splitSpaceTokens(line: string): string[] {
  const tokens: string[] = []
  let start = -1
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    const isSpace = ch === ' ' || ch === '\t'
    if (isSpace) {
      if (start !== -1) {
        tokens.push(line.slice(start, i))
        start = -1
      }
    } else if (start === -1) {
      start = i
    }
  }
  if (start !== -1) {
    tokens.push(line.slice(start))
  }
  return tokens
}

function firstToken(clause: string): string {
  const trimmed = clause.trim()
  if (!trimmed) return ''
  let end = 0
  while (end < trimmed.length && trimmed[end] !== ' ' && trimmed[end] !== '\t') {
    end += 1
  }
  return trimmed.slice(0, end)
}

export function precheckFrameSource(sourceCode: string): void {
  if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
    throw new AppError('source_code must be a non-empty Python frame definition', 400, 'SANDBOX_VIOLATION')
  }
  if (Buffer.byteLength(sourceCode, 'utf8') > MAX_SOURCE_BYTES) {
    throw new AppError(`source_code exceeds ${MAX_SOURCE_BYTES} byte limit`, 400, 'SANDBOX_VIOLATION')
  }
  const lines = sourceCode.split(/\r?\n/)
  let hasComputeDef = false
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    if (COMPUTE_DEF_LINE_RE.test(trimmed)) {
      hasComputeDef = true
    }
    const tokens = splitSpaceTokens(trimmed)
    if (tokens[0] === 'class' || tokens[0] === 'global' || tokens[0] === 'nonlocal') {
      throw new AppError('Frame source contains a disallowed Python construct or module', 400, 'SANDBOX_VIOLATION')
    }
  }
  if (!hasComputeDef) {
    throw new AppError('Frame must define top-level def compute(frames, params):', 400, 'SANDBOX_VIOLATION')
  }
  for (const pattern of FORBIDDEN_TOKENS) {
    if (pattern.test(sourceCode)) {
      throw new AppError('Frame source contains a disallowed Python construct or module', 400, 'SANDBOX_VIOLATION')
    }
  }
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const tokens = splitSpaceTokens(trimmed)
    if (tokens.length >= 2 && tokens[0] === 'import') {
      const rest = trimmed.slice('import'.length).trim()
      const names = rest.split(',').map(firstToken).filter(Boolean)
      for (const mod of names) {
        if (!APPROVED_IMPORTS.has(mod)) {
          throw new AppError(`Import '${mod}' is not allowed in custom frames`, 400, 'SANDBOX_VIOLATION')
        }
      }
      continue
    }
    if (tokens.length >= 4 && tokens[0] === 'from') {
      const importIdx = tokens.indexOf('import', 2)
      if (importIdx === -1 || importIdx + 1 >= tokens.length) continue
      const mod = tokens[1]
      const rest = tokens.slice(importIdx + 1).join(' ')
      const imported = rest.split(',').map(firstToken).filter(Boolean)
      if (mod.startsWith('.')) {
        throw new AppError('Relative imports are not allowed', 400, 'SANDBOX_VIOLATION')
      }
      if (imported.includes('*')) {
        throw new AppError('Wildcard imports are not allowed', 400, 'SANDBOX_VIOLATION')
      }
      if (mod === 'scipy') {
        if (imported.some(name => name !== 'stats')) {
          throw new AppError('Only scipy.stats may be imported from scipy', 400, 'SANDBOX_VIOLATION')
        }
      } else if (!APPROVED_IMPORTS.has(mod)) {
        throw new AppError(`Import from '${mod}' is not allowed in custom frames`, 400, 'SANDBOX_VIOLATION')
      }
    }
  }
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
    const step = obj.step === undefined ? Number(((max - min) / 20 || 0.1).toFixed(4)) : Number(obj.step)
    if (![min, max, def, step].every(Number.isFinite)) {
      throw new AppError(`Parameter '${name}' bounds must be finite numbers`, 400, 'INVALID_PARAMETERS')
    }
    if (min > max) {
      throw new AppError(`Parameter '${name}' min must be <= max`, 400, 'INVALID_PARAMETERS')
    }
    if (def < min || def > max) {
      throw new AppError(`Parameter '${name}' default must be within [${min}, ${max}]`, 400, 'INVALID_PARAMETERS')
    }
    if (step <= 0) {
      throw new AppError(`Parameter '${name}' step must be > 0`, 400, 'INVALID_PARAMETERS')
    }
    return {
      name,
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 64) : name,
      default: def,
      min,
      max,
      step,
      unit: typeof obj.unit === 'string' ? obj.unit.trim().slice(0, 24) : '',
    }
  })
}

export function resolveParamValues(
  specs: ParameterSpec[],
  rawValues: unknown,
): Record<string, number> {
  const input = rawValues && typeof rawValues === 'object' ? (rawValues as Record<string, unknown>) : {}
  const resolved: Record<string, number> = {}
  for (const spec of specs) {
    const raw = input[spec.name] === undefined ? spec.default : input[spec.name]
    if (typeof raw === 'boolean') {
      throw new AppError(`Parameter '${spec.name}' must be numeric`, 400, 'INVALID_PARAMETERS')
    }
    const val = Number(raw)
    if (!Number.isFinite(val)) {
      throw new AppError(`Parameter '${spec.name}' must be a finite number`, 400, 'INVALID_PARAMETERS')
    }
    if (val < spec.min || val > spec.max) {
      throw new AppError(
        `Parameter '${spec.name}' value ${val} is outside [${spec.min}, ${spec.max}]`,
        400,
        'INVALID_PARAMETERS',
      )
    }
    resolved[spec.name] = val
  }
  return resolved
}

const INOL_SOURCE = `import math

def compute(frames, params):
    rows = frames["weekly_loads"].to_dicts()
    sets_rows = frames["sets"].to_dicts()
    stimulus = float(params["stimulus_multiplier"])
    cap_threshold = float(params["cap_threshold"])
    low_threshold = float(params["low_threshold"])
    intensity_floor = float(params["intensity_floor"])

    if rows:
        ordered = sorted(rows, key=lambda r: r.get("week_start") or "")
        series = []
        for row in ordered:
            raw_total = (
                float(row.get("raw_inol_squat") or 0.0)
                + float(row.get("raw_inol_bench") or 0.0)
                + float(row.get("raw_inol_deadlift") or 0.0)
            )
            adjusted = round((raw_total / 3.0) * stimulus, 4)
            if adjusted < low_threshold:
                zone = "low"
            elif adjusted > cap_threshold:
                zone = "high"
            else:
                zone = "optimal"
            series.append({
                "date": str(row.get("week_start") or ""),
                "value": adjusted,
                "zone": zone,
                "label": f"INOL {adjusted:.2f}",
            })
    else:
        by_week = {}
        max_by_lift = {}
        for row in sets_rows:
            if row.get("status") not in ("completed", None, ""):
                continue
            lift = str(row.get("lift") or "other")
            e1rm = float(row.get("e1rm_kg") or 0.0)
            if e1rm > max_by_lift.get(lift, 0.0):
                max_by_lift[lift] = e1rm
        for row in sets_rows:
            if row.get("status") not in ("completed", None, ""):
                continue
            week_key = str(row.get("session_date") or "")[:10]
            lift = str(row.get("lift") or "other")
            kg = float(row.get("kg") or 0.0)
            reps = float(row.get("reps") or 0.0)
            ref_max = max_by_lift.get(lift, 0.0)
            if ref_max <= 0.0 or kg <= 0.0 or reps <= 0.0:
                continue
            pct = kg / ref_max
            if pct < intensity_floor:
                continue
            denom = max(100.0 - min(pct * 100.0, 99.0), 1.0)
            inol_val = (reps / denom) * stimulus
            by_week[week_key] = by_week.get(week_key, 0.0) + inol_val
        series = []
        for date_key in sorted(by_week.keys()):
            val = round(by_week[date_key], 4)
            zone = "low" if val < low_threshold else ("high" if val > cap_threshold else "optimal")
            series.append({"date": date_key, "value": val, "zone": zone, "label": f"INOL {val:.2f}"})

    values = [point["value"] for point in series]
    mean_val = round(sum(values) / len(values), 4) if values else 0.0
    peak_val = round(max(values), 4) if values else 0.0
    high_weeks = sum(1 for point in series if point["zone"] == "high")
    return {
        "series": series,
        "summary": {
            "mean_inol": mean_val,
            "peak_inol": peak_val,
            "high_zone_weeks": high_weeks,
            "points": len(series),
        },
    }
`

const FATIGUE_INDEX_SOURCE = `import math

def compute(frames, params):
    rows = sorted(frames["weekly_loads"].to_dicts(), key=lambda r: r.get("week_start") or "")
    w_axial = float(params["axial_weight"])
    w_neural = float(params["neural_weight"])
    w_peripheral = float(params["peripheral_weight"])
    w_systemic = float(params["systemic_weight"])
    alert_threshold = float(params["alert_threshold"])
    weight_sum = max(w_axial + w_neural + w_peripheral + w_systemic, 1e-6)

    series = []
    for row in rows:
        axial = float(row.get("axial") or 0.0)
        neural = float(row.get("neural") or 0.0)
        peripheral = float(row.get("peripheral") or 0.0)
        systemic = float(row.get("systemic") or 0.0)
        weighted = (
            axial * w_axial
            + neural * w_neural
            + peripheral * w_peripheral
            + systemic * w_systemic
        ) / weight_sum
        score = round(min(max(weighted, 0.0), 1.5), 4)
        if score >= alert_threshold:
            zone = "red"
        elif score >= alert_threshold * 0.7:
            zone = "yellow"
        else:
            zone = "green"
        series.append({
            "date": str(row.get("week_start") or ""),
            "value": score,
            "zone": zone,
            "label": f"FI {score:.2f}",
        })

    values = [point["value"] for point in series]
    latest = values[-1] if values else 0.0
    mean_fi = round(sum(values) / len(values), 4) if values else 0.0
    red_weeks = sum(1 for point in series if point["zone"] == "red")
    return {
        "series": series,
        "summary": {
            "latest_fi": round(latest, 4),
            "mean_fi": mean_fi,
            "red_weeks": red_weeks,
            "points": len(series),
        },
    }
`

const READINESS_SOURCE = `import math

def compute(frames, params):
    weekly = sorted(frames["weekly_loads"].to_dicts(), key=lambda r: r.get("week_start") or "")
    sessions = frames["sessions"].to_dicts()
    tsb_weight = float(params["tsb_weight"])
    wellness_weight = float(params["wellness_weight"])
    fatigue_penalty = float(params["fatigue_penalty"])
    acwr_target = float(params["acwr_target"])

    wellness_by_week = {}
    for sess in sessions:
        date_key = str(sess.get("session_date") or "")[:10]
        w_val = sess.get("wellness_mean")
        if w_val is not None and date_key:
            wellness_by_week.setdefault(date_key[:7], []).append(float(w_val))

    series = []
    for row in weekly:
        week_start = str(row.get("week_start") or "")
        tsb = float(row.get("tsb") or 0.0)
        acwr = float(row.get("acwr") or 1.0)
        fi = float(row.get("fi_score") or 0.0)
        month_vals = wellness_by_week.get(week_start[:7], [])
        wellness = (sum(month_vals) / len(month_vals)) if month_vals else 3.5
        wellness_norm = (wellness - 1.0) / 4.0
        acwr_penalty = abs(acwr - acwr_target) * 18.0
        raw_score = (
            60.0
            + tsb * tsb_weight
            + (wellness_norm - 0.5) * 30.0 * wellness_weight
            - fi * 35.0 * fatigue_penalty
            - acwr_penalty
        )
        score = round(min(max(raw_score, 0.0), 100.0), 2)
        if score >= 70.0:
            zone = "green"
        elif score >= 45.0:
            zone = "yellow"
        else:
            zone = "red"
        series.append({
            "date": week_start,
            "value": score,
            "zone": zone,
            "label": f"Readiness {score:.1f}",
        })

    values = [point["value"] for point in series]
    return {
        "series": series,
        "summary": {
            "latest_readiness": values[-1] if values else 0.0,
            "mean_readiness": round(sum(values) / len(values), 2) if values else 0.0,
            "green_weeks": sum(1 for p in series if p["zone"] == "green"),
            "points": len(series),
        },
    }
`

const ROLLING_PROGRESSION_SOURCE = `import math

def compute(frames, params):
    sets_rows = frames["sets"].to_dicts()
    window_weeks = int(round(float(params["window_weeks"])))
    min_rpe = float(params["min_rpe"])
    deload_drop_pct = float(params["deload_drop_pct"])

    weekly_peak = {}
    for row in sets_rows:
        if row.get("status") not in ("completed", None, ""):
            continue
        rpe = row.get("rpe")
        if rpe is not None and float(rpe) < min_rpe:
            continue
        e1rm = float(row.get("e1rm_kg") or 0.0)
        if e1rm <= 0.0:
            continue
        week_idx = row.get("week_index")
        week_key = f"W{int(week_idx):03d}" if week_idx is not None else str(row.get("session_date") or "")[:10]
        if e1rm > weekly_peak.get(week_key, 0.0):
            weekly_peak[week_key] = e1rm

    ordered_keys = sorted(weekly_peak.keys())
    peaks = [weekly_peak[k] for k in ordered_keys]

    series = []
    for idx in range(len(ordered_keys)):
        start = max(0, idx - window_weeks + 1)
        win_vals = peaks[start : idx + 1]
        if len(win_vals) >= 2:
            rolling_med = sorted(win_vals)[len(win_vals) // 2]
            filtered = [
                (i, v)
                for i, v in enumerate(win_vals)
                if v >= rolling_med * (1.0 - deload_drop_pct)
            ]
        else:
            filtered = [(0, win_vals[0])]
        if len(filtered) < 2:
            slope = 0.0
        else:
            n = len(filtered)
            mean_x = sum(x for x, _ in filtered) / n
            mean_y = sum(y for _, y in filtered) / n
            num = sum((x - mean_x) * (y - mean_y) for x, y in filtered)
            den = sum((x - mean_x) ** 2 for x, _ in filtered)
            slope = round(num / den, 4) if den > 1e-9 else 0.0
        zone = "green" if slope > 0.25 else ("red" if slope < -0.25 else "yellow")
        series.append({
            "week": ordered_keys[idx],
            "date": ordered_keys[idx],
            "value": slope,
            "zone": zone,
            "label": f"{slope:+.2f} kg/wk",
        })

    values = [point["value"] for point in series]
    return {
        "series": series,
        "summary": {
            "latest_slope_kg_wk": values[-1] if values else 0.0,
            "mean_slope_kg_wk": round(sum(values) / len(values), 4) if values else 0.0,
            "peak_e1rm_kg": round(max(peaks), 2) if peaks else 0.0,
            "points": len(series),
        },
    }
`

const RECOVERY_DECAY_SOURCE = `import math

def compute(frames, params):
    rows = sorted(frames["weekly_loads"].to_dicts(), key=lambda r: r.get("week_start") or "")
    fitness_tau = float(params["fitness_tau_days"])
    fatigue_tau = float(params["fatigue_tau_days"])
    fatigue_gain = float(params["fatigue_gain"])

    decay_fit = math.exp(-7.0 / max(fitness_tau, 1.0))
    decay_fat = math.exp(-7.0 / max(fatigue_tau, 1.0))

    fitness = 0.0
    fatigue = 0.0
    series = []
    for row in rows:
        load = (
            float(row.get("systemic") or 0.0) * 0.6
            + float(row.get("neural") or 0.0) * 0.4
        )
        fitness = fitness * decay_fit + load * (1.0 - decay_fit)
        fatigue = fatigue * decay_fat + load * (1.0 - decay_fat)
        net_performance = round((fitness - fatigue_gain * fatigue) * 100.0, 3)
        if net_performance >= 0.0:
            zone = "green"
        elif net_performance >= -15.0:
            zone = "yellow"
        else:
            zone = "red"
        series.append({
            "date": str(row.get("week_start") or ""),
            "value": net_performance,
            "zone": zone,
            "label": f"Net {net_performance:+.1f}",
        })

    values = [point["value"] for point in series]
    return {
        "series": series,
        "summary": {
            "latest_net_readiness": values[-1] if values else 0.0,
            "min_net_readiness": min(values) if values else 0.0,
            "max_net_readiness": max(values) if values else 0.0,
            "points": len(series),
        },
    }
`

function buildTemplate(
  id: string,
  name: string,
  description: string,
  parameters: ParameterSpec[],
  sourceCode: string,
): CustomFrameTemplate {
  return {
    id,
    forked_from: id,
    name,
    description,
    engine: 'lambda_frame',
    schema_version: SCHEMA_VERSION,
    parameters,
    source_code: sourceCode,
    definition_hash: computeDefinitionHash(sourceCode, parameters, SCHEMA_VERSION),
  }
}

export const BUILTIN_TEMPLATES: CustomFrameTemplate[] = [
  buildTemplate(
    'inol',
    'Stimulus-Adjusted INOL',
    'Weekly INOL scaled by athlete stimulus coefficient with configurable intensity floor and target thresholds.',
    [
      { name: 'stimulus_multiplier', label: 'Stimulus Multiplier', default: 1.0, min: 0.5, max: 1.8, step: 0.05, unit: 'x' },
      { name: 'intensity_floor', label: 'Intensity Floor', default: 0.65, min: 0.5, max: 0.85, step: 0.02, unit: '%1RM' },
      { name: 'low_threshold', label: 'Low Zone Threshold', default: 1.5, min: 0.5, max: 3.0, step: 0.1, unit: 'INOL' },
      { name: 'cap_threshold', label: 'High Zone Cap', default: 3.5, min: 1.5, max: 6.0, step: 0.1, unit: 'INOL' },
    ],
    INOL_SOURCE,
  ),
  buildTemplate(
    'fatigue_index',
    'Weighted Fatigue Index',
    'Four-dimension fatigue composite weighting axial, neural, peripheral, and systemic weekly stress.',
    [
      { name: 'axial_weight', label: 'Axial Weight', default: 1.0, min: 0.0, max: 2.0, step: 0.1, unit: 'wt' },
      { name: 'neural_weight', label: 'Neural Weight', default: 1.2, min: 0.0, max: 2.0, step: 0.1, unit: 'wt' },
      { name: 'peripheral_weight', label: 'Peripheral Weight', default: 0.8, min: 0.0, max: 2.0, step: 0.1, unit: 'wt' },
      { name: 'systemic_weight', label: 'Systemic Weight', default: 1.0, min: 0.0, max: 2.0, step: 0.1, unit: 'wt' },
      { name: 'alert_threshold', label: 'Alert Threshold', default: 0.65, min: 0.35, max: 1.0, step: 0.05, unit: 'score' },
    ],
    FATIGUE_INDEX_SOURCE,
  ),
  buildTemplate(
    'readiness',
    'Composite Readiness Score',
    'Combines Training Stress Balance (TSB), ACWR deviation, fatigue score, and session wellness into a 0-100 readiness index.',
    [
      { name: 'tsb_weight', label: 'TSB Sensitivity', default: 1.0, min: 0.2, max: 2.5, step: 0.1, unit: 'pts' },
      { name: 'wellness_weight', label: 'Wellness Weight', default: 1.0, min: 0.0, max: 2.0, step: 0.1, unit: 'wt' },
      { name: 'fatigue_penalty', label: 'Fatigue Penalty', default: 1.0, min: 0.2, max: 2.5, step: 0.1, unit: 'wt' },
      { name: 'acwr_target', label: 'Target ACWR', default: 1.05, min: 0.8, max: 1.35, step: 0.05, unit: 'ratio' },
    ],
    READINESS_SOURCE,
  ),
  buildTemplate(
    'rolling_progression',
    'Rolling e1RM Progression',
    'Rolling-window linear slope of weekly peak e1RM (kg/week) with automatic deload-drop filtering.',
    [
      { name: 'window_weeks', label: 'Rolling Window', default: 4.0, min: 2.0, max: 12.0, step: 1.0, unit: 'weeks' },
      { name: 'min_rpe', label: 'Minimum Set RPE', default: 6.5, min: 5.0, max: 9.5, step: 0.5, unit: 'RPE' },
      { name: 'deload_drop_pct', label: 'Deload Exclusion Drop', default: 0.15, min: 0.05, max: 0.35, step: 0.02, unit: 'ratio' },
    ],
    ROLLING_PROGRESSION_SOURCE,
  ),
  buildTemplate(
    'recovery_decay',
    'Custom Recovery Decay',
    'Banister-style dual-exponential fitness-fatigue decay curve tuned by fitness and fatigue time constants.',
    [
      { name: 'fitness_tau_days', label: 'Fitness Decay Tau', default: 35.0, min: 14.0, max: 60.0, step: 1.0, unit: 'days' },
      { name: 'fatigue_tau_days', label: 'Fatigue Decay Tau', default: 10.0, min: 3.0, max: 21.0, step: 1.0, unit: 'days' },
      { name: 'fatigue_gain', label: 'Fatigue Gain Ratio', default: 1.4, min: 0.5, max: 3.0, step: 0.1, unit: 'x' },
    ],
    RECOVERY_DECAY_SOURCE,
  ),
]
