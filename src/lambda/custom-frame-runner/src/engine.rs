use crate::semantic::{SCHEMA_VERSION, SemanticSliceV1, SetRow};
use crate::spec::{
    AggregationKind, DataSource, FormulaKind, FrameSpec, GroupBy, LiftFilter, NormalizeKind,
    ParameterSpec, TransformKind, resolve_params,
};
use crate::stats::{mean, ols_slope, pearson, round_n, spearman, std_dev};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const MAX_OUTPUT_BYTES: usize = 524_288;

#[derive(Debug, Clone, Deserialize)]
pub struct FrameRequest {
    pub spec: FrameSpec,
    #[serde(default)]
    pub parameter_specs: Vec<ParameterSpec>,
    #[serde(default)]
    pub params: BTreeMap<String, f64>,
    #[serde(default)]
    pub frames: SemanticSliceV1,
    #[serde(default = "default_schema_version")]
    pub schema_version: String,
    #[serde(default = "default_true")]
    pub include_sensitivity: bool,
    #[serde(default = "default_rpe_table")]
    pub rpe_table: String,
}

fn default_schema_version() -> String {
    SCHEMA_VERSION.to_string()
}

fn default_true() -> bool {
    true
}

fn default_rpe_table() -> String {
    "rts".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPoint {
    pub x: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub week_index: Option<i64>,
    pub value: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zone: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SensitivityBandPoint {
    pub x: String,
    pub baseline: f64,
    pub min: f64,
    pub max: f64,
    pub spread: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParameterImpact {
    pub parameter: String,
    pub low_value: f64,
    pub high_value: f64,
    pub max_abs_shift: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SensitivityResult {
    pub perturbation_pct: f64,
    pub max_delta: f64,
    pub mean_spread: f64,
    pub band: Vec<SensitivityBandPoint>,
    pub parameter_impacts: Vec<ParameterImpact>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuickCorrelation {
    pub status: String,
    pub sample_size: usize,
    pub spearman_rho: Option<f64>,
    pub pearson_r: Option<f64>,
    pub hit_rate: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameExecutionData {
    pub schema_version: String,
    pub rpe_table: String,
    pub params_used: BTreeMap<String, f64>,
    pub series: Vec<SeriesPoint>,
    pub summary: BTreeMap<String, f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sensitivity: Option<SensitivityResult>,
    pub quick_correlation: QuickCorrelation,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorBody {
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameResponse {
    #[serde(rename = "statusCode")]
    pub status_code: u16,
    pub data: Option<FrameExecutionData>,
    pub error: Option<ErrorBody>,
}

impl FrameResponse {
    pub fn ok(data: FrameExecutionData) -> Self {
        Self {
            status_code: 200,
            data: Some(data),
            error: None,
        }
    }

    pub fn err(status_code: u16, code: &str, message: impl Into<String>) -> Self {
        Self {
            status_code,
            data: None,
            error: Some(ErrorBody {
                code: code.to_string(),
                message: message.into(),
            }),
        }
    }
}

struct GroupBucket {
    x: String,
    date: Option<String>,
    week_index: Option<i64>,
    fields: BTreeMap<String, Vec<f64>>,
    sets: Vec<SetRow>,
}

pub fn execute_request(req: &FrameRequest) -> FrameResponse {
    if req.schema_version != SCHEMA_VERSION {
        return FrameResponse::err(
            400,
            "INVALID_SCHEMA_VERSION",
            format!("Unsupported schema_version '{}'", req.schema_version),
        );
    }
    if let Err(msg) = req.frames.validate() {
        return FrameResponse::err(400, "INVALID_SEMANTIC_SLICE", msg);
    }
    if let Err(msg) = req.spec.validate(&req.parameter_specs) {
        return FrameResponse::err(400, "INVALID_SPEC", msg);
    }
    let resolved = match resolve_params(&req.parameter_specs, &req.params) {
        Ok(p) => p,
        Err(msg) => return FrameResponse::err(400, "INVALID_PARAMETERS", msg),
    };

    let (series, summary) = evaluate_spec(&req.spec, &req.frames, &resolved);
    let sensitivity = if req.include_sensitivity && !req.parameter_specs.is_empty() && !series.is_empty() {
        Some(compute_sensitivity(&req.spec, &req.frames, &req.parameter_specs, &resolved, &series))
    } else {
        None
    };
    let quick_correlation = compute_quick_correlation(&series, &req.frames);

    let data = FrameExecutionData {
        schema_version: SCHEMA_VERSION.to_string(),
        rpe_table: req.rpe_table.clone(),
        params_used: resolved,
        series,
        summary,
        sensitivity,
        quick_correlation,
    };

    let response = FrameResponse::ok(data);
    match serde_json::to_vec(&response) {
        Ok(bytes) if bytes.len() > MAX_OUTPUT_BYTES => FrameResponse::err(
            413,
            "OUTPUT_LIMIT_EXCEEDED",
            format!("Output size {} exceeds limit {} bytes", bytes.len(), MAX_OUTPUT_BYTES),
        ),
        Ok(_) => response,
        Err(e) => FrameResponse::err(500, "SERIALIZATION_ERROR", e.to_string()),
    }
}

fn lift_matches(filter: LiftFilter, lift: &str) -> bool {
    let norm = lift.trim().to_ascii_lowercase();
    match filter {
        LiftFilter::All => true,
        LiftFilter::Squat => norm.contains("squat"),
        LiftFilter::Bench => norm.contains("bench"),
        LiftFilter::Deadlift => norm.contains("deadlift"),
    }
}

fn bucket_key(group_by: GroupBy, date: &str, week_index: i64, session_id: &str) -> (String, Option<String>, Option<i64>) {
    match group_by {
        GroupBy::Week => {
            if week_index > 0 {
                (format!("W{week_index:03}"), non_empty(date), Some(week_index))
            } else {
                let key = if date.is_empty() { "W000".to_string() } else { date.to_string() };
                (key, non_empty(date), None)
            }
        }
        GroupBy::Session => {
            let key = if !session_id.is_empty() {
                session_id.to_string()
            } else if !date.is_empty() {
                date.to_string()
            } else {
                format!("W{week_index:03}")
            };
            (key, non_empty(date), if week_index > 0 { Some(week_index) } else { None })
        }
        GroupBy::Date => {
            let key = if !date.is_empty() {
                date.to_string()
            } else {
                format!("W{week_index:03}")
            };
            (key, non_empty(date), if week_index > 0 { Some(week_index) } else { None })
        }
    }
}

fn non_empty(s: &str) -> Option<String> {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn push_field(bucket: &mut GroupBucket, name: &str, value: f64) {
    if value.is_finite() {
        bucket.fields.entry(name.to_string()).or_default().push(value);
    }
}

fn collect_buckets(spec: &FrameSpec, frames: &SemanticSliceV1) -> Vec<GroupBucket> {
    let mut map: BTreeMap<String, GroupBucket> = BTreeMap::new();
    match spec.source {
        DataSource::Sets => {
            let mut max_e1rm_by_lift: BTreeMap<String, f64> = BTreeMap::new();
            for row in &frames.sets {
                if let Some(e1rm) = row.e1rm_kg {
                    if e1rm > 0.0 && e1rm.is_finite() {
                        let lift_key = row.lift.to_ascii_lowercase();
                        let entry = max_e1rm_by_lift.entry(lift_key).or_insert(0.0);
                        if e1rm > *entry {
                            *entry = e1rm;
                        }
                    }
                }
            }
            for row in &frames.sets {
                if row.status.eq_ignore_ascii_case("skipped") {
                    continue;
                }
                if !lift_matches(spec.lift_filter, &row.lift) {
                    continue;
                }
                let (key, date, week) = bucket_key(spec.group_by, &row.session_date, row.week_index, &row.session_date);
                let bucket = map.entry(key.clone()).or_insert_with(|| GroupBucket {
                    x: key,
                    date,
                    week_index: week,
                    fields: BTreeMap::new(),
                    sets: Vec::new(),
                });
                push_field(bucket, "kg", row.kg);
                push_field(bucket, "reps", row.reps);
                if let Some(rpe) = row.rpe {
                    push_field(bucket, "rpe", rpe);
                }
                if let Some(e1rm) = row.e1rm_kg {
                    push_field(bucket, "e1rm_kg", e1rm);
                }
                push_field(bucket, "volume_kg", row.kg * row.reps);
                let ref_max = row
                    .e1rm_kg
                    .filter(|&v| v > 0.0)
                    .or_else(|| max_e1rm_by_lift.get(&row.lift.to_ascii_lowercase()).copied())
                    .unwrap_or(0.0);
                if ref_max > 0.0 && row.kg > 0.0 {
                    push_field(bucket, "intensity_pct", (row.kg / ref_max * 100.0).clamp(0.0, 100.0));
                }
                push_field(bucket, "set_count", 1.0);
                bucket.sets.push(row.clone());
            }
        }
        DataSource::Sessions => {
            for row in &frames.sessions {
                let (key, date, week) = bucket_key(spec.group_by, &row.session_date, row.week_index, &row.session_id);
                let bucket = map.entry(key.clone()).or_insert_with(|| GroupBucket {
                    x: key,
                    date,
                    week_index: week,
                    fields: BTreeMap::new(),
                    sets: Vec::new(),
                });
                if let Some(rpe) = row.session_rpe {
                    push_field(bucket, "session_rpe", rpe);
                }
                if let Some(bw) = row.body_weight_kg {
                    push_field(bucket, "body_weight_kg", bw);
                }
                if let Some(w) = row.wellness_mean {
                    push_field(bucket, "wellness_mean", w);
                }
                push_field(bucket, "completed_flag", if row.completed { 1.0 } else { 0.0 });
            }
        }
        DataSource::WeeklyLoads => {
            for (idx, row) in frames.weekly_loads.iter().enumerate() {
                let wk = row.week_index.unwrap_or((idx + 1) as i64);
                let key = if !row.week_start.is_empty() {
                    row.week_start.clone()
                } else {
                    format!("W{wk:03}")
                };
                let bucket = map.entry(key.clone()).or_insert_with(|| GroupBucket {
                    x: key,
                    date: non_empty(&row.week_start),
                    week_index: Some(wk),
                    fields: BTreeMap::new(),
                    sets: Vec::new(),
                });
                push_field(bucket, "axial", row.axial);
                push_field(bucket, "neural", row.neural);
                push_field(bucket, "peripheral", row.peripheral);
                push_field(bucket, "systemic", row.systemic);
                push_field(bucket, "raw_inol_squat", row.raw_inol_squat);
                push_field(bucket, "raw_inol_bench", row.raw_inol_bench);
                push_field(bucket, "raw_inol_deadlift", row.raw_inol_deadlift);
                push_field(bucket, "fi_score", row.fi_score);
                push_field(bucket, "tsb", row.tsb);
                push_field(bucket, "acwr", row.acwr);
                if let Some(w) = row.wellness_mean {
                    push_field(bucket, "wellness_mean", w);
                }
                if let Some(e) = row.e1rm_total_kg {
                    push_field(bucket, "e1rm_total_kg", e);
                }
            }
        }
        DataSource::Competitions => {
            for row in &frames.competitions {
                let key = row.comp_date.clone();
                if key.is_empty() {
                    continue;
                }
                let bucket = map.entry(key.clone()).or_insert_with(|| GroupBucket {
                    x: key,
                    date: non_empty(&row.comp_date),
                    week_index: None,
                    fields: BTreeMap::new(),
                    sets: Vec::new(),
                });
                if let Some(v) = row.squat_kg {
                    push_field(bucket, "squat_kg", v);
                }
                if let Some(v) = row.bench_kg {
                    push_field(bucket, "bench_kg", v);
                }
                if let Some(v) = row.deadlift_kg {
                    push_field(bucket, "deadlift_kg", v);
                }
                if let Some(v) = row.total_kg {
                    push_field(bucket, "total_kg", v);
                }
                if let Some(v) = row.bw_kg {
                    push_field(bucket, "bw_kg", v);
                }
                if let Some(v) = row.dots {
                    push_field(bucket, "dots", v);
                }
            }
        }
    }
    map.into_values().collect()
}

fn aggregate(values: &[f64], kind: AggregationKind) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    match kind {
        AggregationKind::Mean => mean(values),
        AggregationKind::Sum => values.iter().sum(),
        AggregationKind::Max => values.iter().copied().fold(f64::NEG_INFINITY, f64::max),
        AggregationKind::Min => values.iter().copied().fold(f64::INFINITY, f64::min),
        AggregationKind::Last => *values.last().unwrap_or(&0.0),
        AggregationKind::Count => values.len() as f64,
    }
}

fn normalize_series(values: &[f64], kind: NormalizeKind) -> Vec<f64> {
    match kind {
        NormalizeKind::None => values.to_vec(),
        NormalizeKind::Zscore => {
            let m = mean(values);
            let s = std_dev(values);
            if s < 1e-12 {
                vec![0.0; values.len()]
            } else {
                values.iter().map(|&v| (v - m) / s).collect()
            }
        }
        NormalizeKind::PctMax => {
            let mx = values.iter().copied().fold(0.0f64, f64::max);
            if mx.abs() < 1e-12 {
                vec![0.0; values.len()]
            } else {
                values.iter().map(|&v| (v / mx) * 100.0).collect()
            }
        }
    }
}

fn evaluate_spec(
    spec: &FrameSpec,
    frames: &SemanticSliceV1,
    params: &BTreeMap<String, f64>,
) -> (Vec<SeriesPoint>, BTreeMap<String, f64>) {
    let buckets = collect_buckets(spec, frames);
    if buckets.is_empty() {
        let mut summary = BTreeMap::new();
        summary.insert("points".to_string(), 0.0);
        return (Vec::new(), summary);
    }

    let raw_values: Vec<f64> = match spec.kind {
        FormulaKind::Inol => {
            let opts = spec.inol_options.clone().unwrap_or_default();
            let mult = opts
                .stimulus_multiplier_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .unwrap_or(1.0);
            let min_rpe = opts
                .min_rpe_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .unwrap_or(6.0);
            let mut max_e1rm: BTreeMap<String, f64> = BTreeMap::new();
            for row in &frames.sets {
                if let Some(e) = row.e1rm_kg {
                    if e > 0.0 && e.is_finite() {
                        let key = row.lift.to_ascii_lowercase();
                        let entry = max_e1rm.entry(key).or_insert(0.0);
                        if e > *entry {
                            *entry = e;
                        }
                    }
                }
            }
            buckets
                .iter()
                .map(|b| {
                    let mut total = 0.0;
                    for s in &b.sets {
                        if let Some(rpe) = s.rpe {
                            if rpe < min_rpe {
                                continue;
                            }
                        }
                        if s.reps <= 0.0 || s.kg <= 0.0 {
                            continue;
                        }
                        let ref_max = s
                            .e1rm_kg
                            .filter(|&v| v > 0.0)
                            .or_else(|| max_e1rm.get(&s.lift.to_ascii_lowercase()).copied())
                            .unwrap_or(0.0);
                        if ref_max <= 0.0 {
                            continue;
                        }
                        let intensity = (s.kg / ref_max * 100.0).clamp(1.0, 95.0);
                        let denom = (100.0 - intensity).max(5.0);
                        total += (s.reps / denom) * mult;
                    }
                    total
                })
                .collect()
        }
        FormulaKind::Ratio => {
            let num_term = &spec.terms[0];
            let den_term = &spec.terms[1];
            let num_raw: Vec<f64> = buckets
                .iter()
                .map(|b| {
                    let vals = b.fields.get(&num_term.field).map(Vec::as_slice).unwrap_or(&[]);
                    aggregate(vals, num_term.agg)
                })
                .collect();
            let den_raw: Vec<f64> = buckets
                .iter()
                .map(|b| {
                    let vals = b.fields.get(&den_term.field).map(Vec::as_slice).unwrap_or(&[]);
                    aggregate(vals, den_term.agg)
                })
                .collect();
            let nw = num_term
                .weight_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .unwrap_or(num_term.weight);
            let dw = den_term
                .weight_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .unwrap_or(den_term.weight);
            num_raw
                .iter()
                .zip(den_raw.iter())
                .map(|(&n, &d)| {
                    let numerator = (n + num_term.offset) * num_term.scale * nw;
                    let denominator = (d + den_term.offset) * den_term.scale * dw;
                    if denominator.abs() < 1e-9 {
                        spec.base_offset
                    } else {
                        spec.base_offset + numerator / denominator
                    }
                })
                .collect()
        }
        FormulaKind::WeightedSum | FormulaKind::RollingRegression | FormulaKind::RecoveryDecay => {
            let mut acc = vec![spec.base_offset; buckets.len()];
            for term in &spec.terms {
                let per_bucket: Vec<f64> = buckets
                    .iter()
                    .map(|b| {
                        let vals = b.fields.get(&term.field).map(Vec::as_slice).unwrap_or(&[]);
                        aggregate(vals, term.agg)
                    })
                    .collect();
                let normalized = normalize_series(&per_bucket, term.normalize);
                let w = term
                    .weight_param
                    .as_deref()
                    .and_then(|k| params.get(k).copied())
                    .unwrap_or(term.weight);
                for (i, &val) in normalized.iter().enumerate() {
                    acc[i] += ((val + term.offset) * term.scale) * w;
                }
            }
            acc
        }
    };

    let transformed = apply_transform(spec, &raw_values, params);
    let mut series = Vec::with_capacity(buckets.len());
    for (i, bucket) in buckets.iter().enumerate() {
        let mut val = transformed[i];
        if let Some(cmin) = spec.transform.clamp_min {
            val = val.max(cmin);
        }
        if let Some(cmax) = spec.transform.clamp_max {
            val = val.min(cmax);
        }
        let rounded = round_n(val, 4);
        let zone = resolve_zone(spec, rounded, params);
        series.push(SeriesPoint {
            x: bucket.x.clone(),
            date: bucket.date.clone(),
            week_index: bucket.week_index,
            value: rounded,
            label: zone.clone(),
            zone,
        });
    }

    let vals: Vec<f64> = series.iter().map(|p| p.value).collect();
    let mut summary = BTreeMap::new();
    summary.insert("points".to_string(), series.len() as f64);
    summary.insert("latest".to_string(), round_n(*vals.last().unwrap_or(&0.0), 4));
    summary.insert("mean".to_string(), round_n(mean(&vals), 4));
    summary.insert(
        "min".to_string(),
        round_n(vals.iter().copied().fold(f64::INFINITY, f64::min), 4),
    );
    summary.insert(
        "max".to_string(),
        round_n(vals.iter().copied().fold(f64::NEG_INFINITY, f64::max), 4),
    );
    summary.insert("std".to_string(), round_n(std_dev(&vals), 4));
    (series, summary)
}

fn apply_transform(spec: &FrameSpec, values: &[f64], params: &BTreeMap<String, f64>) -> Vec<f64> {
    let effective_kind = match (spec.kind, spec.transform.kind) {
        (FormulaKind::RollingRegression, TransformKind::None) => TransformKind::RollingSlope,
        (FormulaKind::RecoveryDecay, TransformKind::None) => TransformKind::ExponentialDecay,
        (_, other) => other,
    };
    match effective_kind {
        TransformKind::None => values.to_vec(),
        TransformKind::RollingMean => {
            let window = resolve_window(spec, params, 4);
            let mut out = Vec::with_capacity(values.len());
            for i in 0..values.len() {
                let start = (i + 1).saturating_sub(window);
                out.push(mean(&values[start..=i]));
            }
            out
        }
        TransformKind::RollingSlope => {
            let window = resolve_window(spec, params, 4).max(2);
            let mut out = Vec::with_capacity(values.len());
            for i in 0..values.len() {
                let start = (i + 1).saturating_sub(window);
                out.push(ols_slope(&values[start..=i]));
            }
            out
        }
        TransformKind::Ewma => {
            let alpha = spec
                .transform
                .alpha_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .or(spec.transform.alpha)
                .unwrap_or(0.35)
                .clamp(0.01, 1.0);
            let mut out = Vec::with_capacity(values.len());
            let mut prev = values[0];
            out.push(prev);
            for &v in &values[1..] {
                prev = alpha * v + (1.0 - alpha) * prev;
                out.push(prev);
            }
            out
        }
        TransformKind::ExponentialDecay => {
            let half_life = spec
                .transform
                .half_life_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .or(spec.transform.half_life_days)
                .unwrap_or(5.0)
                .max(0.5);
            let step_days = match spec.group_by {
                GroupBy::Week => 7.0,
                GroupBy::Session => 2.0,
                GroupBy::Date => 1.0,
            };
            let decay = (-std::f64::consts::LN_2 * step_days / half_life).exp();
            let mut out = Vec::with_capacity(values.len());
            let mut state = 0.0;
            for &v in values {
                state = state * decay + v;
                out.push(state);
            }
            out
        }
    }
}

fn resolve_window(spec: &FrameSpec, params: &BTreeMap<String, f64>, fallback: usize) -> usize {
    let from_param = spec
        .transform
        .window_param
        .as_deref()
        .and_then(|k| params.get(k).copied())
        .map(|v| v.round().max(1.0) as usize);
    from_param.or(spec.transform.window).unwrap_or(fallback).max(1)
}

fn resolve_zone(spec: &FrameSpec, value: f64, params: &BTreeMap<String, f64>) -> Option<String> {
    if spec.zones.is_empty() {
        return None;
    }
    for zone in &spec.zones {
        let threshold = zone
            .max_param
            .as_deref()
            .and_then(|k| params.get(k).copied())
            .or(zone.max);
        match threshold {
            Some(limit) if value <= limit => return Some(zone.label.clone()),
            None => return Some(zone.label.clone()),
            _ => {}
        }
    }
    spec.zones.last().map(|z| z.label.clone())
}

fn compute_sensitivity(
    spec: &FrameSpec,
    frames: &SemanticSliceV1,
    param_specs: &[ParameterSpec],
    baseline_params: &BTreeMap<String, f64>,
    baseline_series: &[SeriesPoint],
) -> SensitivityResult {
    let pct = 0.10;
    let mut mins: Vec<f64> = baseline_series.iter().map(|p| p.value).collect();
    let mut maxs: Vec<f64> = baseline_series.iter().map(|p| p.value).collect();
    let mut parameter_impacts = Vec::with_capacity(param_specs.len());

    for pspec in param_specs {
        let base_val = baseline_params.get(&pspec.name).copied().unwrap_or(pspec.default);
        let delta = if base_val.abs() > 1e-6 {
            base_val.abs() * pct
        } else {
            (pspec.max - pspec.min) * pct
        };
        let low_val = (base_val - delta).clamp(pspec.min, pspec.max);
        let high_val = (base_val + delta).clamp(pspec.min, pspec.max);
        let mut param_max_shift = 0.0f64;
        for perturbed in [low_val, high_val] {
            let mut trial = baseline_params.clone();
            trial.insert(pspec.name.clone(), perturbed);
            let (trial_series, _) = evaluate_spec(spec, frames, &trial);
            for (i, pt) in trial_series.iter().enumerate() {
                if i < mins.len() {
                    if pt.value < mins[i] {
                        mins[i] = pt.value;
                    }
                    if pt.value > maxs[i] {
                        maxs[i] = pt.value;
                    }
                    let shift = (pt.value - baseline_series[i].value).abs();
                    if shift > param_max_shift {
                        param_max_shift = shift;
                    }
                }
            }
        }
        parameter_impacts.push(ParameterImpact {
            parameter: pspec.name.clone(),
            low_value: round_n(low_val, 4),
            high_value: round_n(high_val, 4),
            max_abs_shift: round_n(param_max_shift, 4),
        });
    }

    let mut max_delta = 0.0f64;
    let mut spread_sum = 0.0f64;
    let mut band = Vec::with_capacity(baseline_series.len());
    for (i, pt) in baseline_series.iter().enumerate() {
        let spread = (maxs[i] - mins[i]).max(0.0);
        let delta = (maxs[i] - pt.value).abs().max((pt.value - mins[i]).abs());
        if delta > max_delta {
            max_delta = delta;
        }
        spread_sum += spread;
        band.push(SensitivityBandPoint {
            x: pt.x.clone(),
            baseline: round_n(pt.value, 4),
            min: round_n(mins[i], 4),
            max: round_n(maxs[i], 4),
            spread: round_n(spread, 4),
        });
    }
    let mean_spread = if band.is_empty() {
        0.0
    } else {
        spread_sum / band.len() as f64
    };
    SensitivityResult {
        perturbation_pct: 10.0,
        max_delta: round_n(max_delta, 4),
        mean_spread: round_n(mean_spread, 4),
        band,
        parameter_impacts,
    }
}

fn compute_quick_correlation(series: &[SeriesPoint], frames: &SemanticSliceV1) -> QuickCorrelation {
    let mut e1rm_by_week: BTreeMap<i64, f64> = BTreeMap::new();
    for row in &frames.sets {
        if row.week_index > 0 {
            if let Some(e) = row.e1rm_kg {
                if e > 0.0 && e.is_finite() {
                    let entry = e1rm_by_week.entry(row.week_index).or_insert(0.0);
                    if e > *entry {
                        *entry = e;
                    }
                }
            }
        }
    }

    let mut xs = Vec::new();
    let mut ys = Vec::new();
    for pt in series {
        if let Some(wk) = pt.week_index {
            if let (Some(&cur), Some(&next)) = (e1rm_by_week.get(&wk), e1rm_by_week.get(&(wk + 1))) {
                if cur > 0.0 {
                    xs.push(pt.value);
                    ys.push((next - cur) / cur * 100.0);
                }
            }
        }
    }

    if xs.len() < 3 {
        return QuickCorrelation {
            status: "insufficient_data".to_string(),
            sample_size: xs.len(),
            spearman_rho: None,
            pearson_r: None,
            hit_rate: None,
        };
    }

    let rho = spearman(&xs, &ys).map(|v| round_n(v, 4));
    let r = pearson(&xs, &ys).map(|v| round_n(v, 4));
    let x_med = {
        let mut s = xs.clone();
        s.sort_by(|a, b| a.total_cmp(b));
        s[s.len() / 2]
    };
    let hits = xs
        .iter()
        .zip(ys.iter())
        .filter(|&(&x, &y)| (x >= x_med && y >= 0.0) || (x < x_med && y < 0.0))
        .count();
    let hit_rate = Some(round_n(hits as f64 / xs.len() as f64, 4));

    QuickCorrelation {
        status: "ok".to_string(),
        sample_size: xs.len(),
        spearman_rho: rho,
        pearson_r: r,
        hit_rate,
    }
}
