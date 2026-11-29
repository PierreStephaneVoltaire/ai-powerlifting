use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_PARAMETERS: usize = 20;
pub const MAX_TERMS: usize = 12;
pub const MAX_ZONES: usize = 8;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParameterSpec {
    pub name: String,
    #[serde(default)]
    pub label: String,
    pub default: f64,
    pub min: f64,
    pub max: f64,
    #[serde(default = "default_step")]
    pub step: f64,
    #[serde(default)]
    pub unit: String,
}

fn default_step() -> f64 {
    0.1
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DataSource {
    Sets,
    Sessions,
    WeeklyLoads,
    Competitions,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GroupBy {
    Week,
    Session,
    Date,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LiftFilter {
    All,
    Squat,
    Bench,
    Deadlift,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FormulaKind {
    Inol,
    WeightedSum,
    RollingRegression,
    RecoveryDecay,
    Ratio,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AggregationKind {
    Mean,
    Sum,
    Max,
    Min,
    Last,
    Count,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NormalizeKind {
    None,
    Zscore,
    PctMax,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransformKind {
    #[default]
    None,
    RollingMean,
    Ewma,
    RollingSlope,
    ExponentialDecay,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormulaTerm {
    #[serde(default)]
    pub label: String,
    pub field: String,
    #[serde(default = "default_agg")]
    pub agg: AggregationKind,
    #[serde(default = "default_weight")]
    pub weight: f64,
    #[serde(default)]
    pub weight_param: Option<String>,
    #[serde(default = "default_scale")]
    pub scale: f64,
    #[serde(default)]
    pub offset: f64,
    #[serde(default = "default_normalize")]
    pub normalize: NormalizeKind,
}

fn default_agg() -> AggregationKind {
    AggregationKind::Mean
}

fn default_weight() -> f64 {
    1.0
}

fn default_scale() -> f64 {
    1.0
}

fn default_normalize() -> NormalizeKind {
    NormalizeKind::None
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TransformSpec {
    #[serde(default = "default_transform_kind")]
    pub kind: TransformKind,
    #[serde(default)]
    pub window: Option<usize>,
    #[serde(default)]
    pub window_param: Option<String>,
    #[serde(default)]
    pub half_life_days: Option<f64>,
    #[serde(default)]
    pub half_life_param: Option<String>,
    #[serde(default)]
    pub alpha: Option<f64>,
    #[serde(default)]
    pub alpha_param: Option<String>,
    #[serde(default)]
    pub clamp_min: Option<f64>,
    #[serde(default)]
    pub clamp_max: Option<f64>,
}

fn default_transform_kind() -> TransformKind {
    TransformKind::None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZoneRule {
    pub label: String,
    #[serde(default)]
    pub max: Option<f64>,
    #[serde(default)]
    pub max_param: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct InolOptions {
    #[serde(default)]
    pub stimulus_multiplier_param: Option<String>,
    #[serde(default)]
    pub min_rpe_param: Option<String>,
    #[serde(default)]
    pub cap_threshold_param: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameSpec {
    #[serde(default = "default_schema_version")]
    pub schema_version: String,
    pub source: DataSource,
    #[serde(default = "default_group_by")]
    pub group_by: GroupBy,
    #[serde(default = "default_lift_filter")]
    pub lift_filter: LiftFilter,
    pub kind: FormulaKind,
    #[serde(default)]
    pub terms: Vec<FormulaTerm>,
    #[serde(default)]
    pub base_offset: f64,
    #[serde(default)]
    pub transform: TransformSpec,
    #[serde(default)]
    pub zones: Vec<ZoneRule>,
    #[serde(default)]
    pub inol_options: Option<InolOptions>,
}

fn default_schema_version() -> String {
    "v1".to_string()
}

fn default_group_by() -> GroupBy {
    GroupBy::Week
}

fn default_lift_filter() -> LiftFilter {
    LiftFilter::All
}

pub fn allowed_fields_for(source: DataSource) -> &'static [&'static str] {
    match source {
        DataSource::Sets => &["kg", "reps", "rpe", "e1rm_kg", "volume_kg", "intensity_pct", "set_count"],
        DataSource::Sessions => &["session_rpe", "body_weight_kg", "wellness_mean", "completed_flag"],
        DataSource::WeeklyLoads => &[
            "axial",
            "neural",
            "peripheral",
            "systemic",
            "raw_inol_squat",
            "raw_inol_bench",
            "raw_inol_deadlift",
            "fi_score",
            "tsb",
            "acwr",
            "wellness_mean",
            "e1rm_total_kg",
        ],
        DataSource::Competitions => &["squat_kg", "bench_kg", "deadlift_kg", "total_kg", "bw_kg", "dots"],
    }
}

pub fn resolve_params(
    specs: &[ParameterSpec],
    overrides: &BTreeMap<String, f64>,
) -> Result<BTreeMap<String, f64>, String> {
    if specs.len() > MAX_PARAMETERS {
        return Err(format!("At most {MAX_PARAMETERS} parameters are allowed"));
    }
    let mut seen = BTreeSet::new();
    let mut resolved = BTreeMap::new();
    for spec in specs {
        if spec.name.is_empty() || spec.name.len() > 48 {
            return Err(format!("Invalid parameter name '{}'", spec.name));
        }
        if !seen.insert(spec.name.clone()) {
            return Err(format!("Duplicate parameter '{}'", spec.name));
        }
        if !spec.min.is_finite() || !spec.max.is_finite() || !spec.default.is_finite() {
            return Err(format!("Parameter '{}' bounds must be finite", spec.name));
        }
        if spec.min > spec.max {
            return Err(format!("Parameter '{}' min exceeds max", spec.name));
        }
        if spec.default < spec.min || spec.default > spec.max {
            return Err(format!(
                "Parameter '{}' default {} outside [{}, {}]",
                spec.name, spec.default, spec.min, spec.max
            ));
        }
        let value = overrides.get(&spec.name).copied().unwrap_or(spec.default);
        if !value.is_finite() {
            return Err(format!("Parameter '{}' value must be finite", spec.name));
        }
        if value < spec.min || value > spec.max {
            return Err(format!(
                "Parameter '{}' value {} outside [{}, {}]",
                spec.name, value, spec.min, spec.max
            ));
        }
        resolved.insert(spec.name.clone(), value);
    }
    for key in overrides.keys() {
        if !seen.contains(key) {
            return Err(format!("Unknown parameter '{key}'"));
        }
    }
    Ok(resolved)
}

impl FrameSpec {
    pub fn validate(&self, param_specs: &[ParameterSpec]) -> Result<(), String> {
        if self.schema_version != "v1" {
            return Err(format!("Unsupported schema_version '{}'", self.schema_version));
        }
        if !self.base_offset.is_finite() {
            return Err("base_offset must be finite".to_string());
        }
        if self.terms.len() > MAX_TERMS {
            return Err(format!("At most {MAX_TERMS} formula terms are allowed"));
        }
        if self.zones.len() > MAX_ZONES {
            return Err(format!("At most {MAX_ZONES} zones are allowed"));
        }
        let param_names: BTreeSet<&str> = param_specs.iter().map(|p| p.name.as_str()).collect();
        let allowed = allowed_fields_for(self.source);
        if self.kind != FormulaKind::Inol && self.terms.is_empty() {
            return Err("Formula requires at least one term".to_string());
        }
        if self.kind == FormulaKind::Ratio && self.terms.len() != 2 {
            return Err("Ratio formula requires exactly two terms (numerator and denominator)".to_string());
        }
        for term in &self.terms {
            if !allowed.contains(&term.field.as_str()) {
                return Err(format!(
                    "Field '{}' is not valid for source {:?}",
                    term.field, self.source
                ));
            }
            if !term.weight.is_finite() || !term.scale.is_finite() || !term.offset.is_finite() {
                return Err(format!("Term '{}' has non-finite coefficients", term.field));
            }
            if let Some(ref p) = term.weight_param {
                if !param_names.contains(p.as_str()) {
                    return Err(format!("Unknown weight_param '{p}'"));
                }
            }
        }
        for p in [
            self.transform.window_param.as_deref(),
            self.transform.half_life_param.as_deref(),
            self.transform.alpha_param.as_deref(),
        ]
        .into_iter()
        .flatten()
        {
            if !param_names.contains(p) {
                return Err(format!("Unknown transform parameter '{p}'"));
            }
        }
        if let (Some(cmin), Some(cmax)) = (self.transform.clamp_min, self.transform.clamp_max) {
            if !cmin.is_finite() || !cmax.is_finite() || cmin > cmax {
                return Err("Invalid clamp_min/clamp_max bounds".to_string());
            }
        }
        for zone in &self.zones {
            if zone.label.trim().is_empty() {
                return Err("Zone label cannot be empty".to_string());
            }
            if let Some(ref p) = zone.max_param {
                if !param_names.contains(p.as_str()) {
                    return Err(format!("Unknown zone max_param '{p}'"));
                }
            }
        }
        if let Some(ref opts) = self.inol_options {
            for p in [
                opts.stimulus_multiplier_param.as_deref(),
                opts.min_rpe_param.as_deref(),
                opts.cap_threshold_param.as_deref(),
            ]
            .into_iter()
            .flatten()
            {
                if !param_names.contains(p) {
                    return Err(format!("Unknown inol option parameter '{p}'"));
                }
            }
        }
        Ok(())
    }
}
