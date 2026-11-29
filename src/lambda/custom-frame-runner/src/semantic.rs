use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const SCHEMA_VERSION: &str = "v1";
pub const MAX_ROWS_PER_TABLE: usize = 25_000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SemanticSliceV1 {
    #[serde(default)]
    pub sets: Vec<SetRow>,
    #[serde(default)]
    pub sessions: Vec<SessionRow>,
    #[serde(default)]
    pub weekly_loads: Vec<WeeklyLoadRow>,
    #[serde(default)]
    pub competitions: Vec<CompetitionRow>,
    #[serde(default)]
    pub glossary_versions: Vec<GlossaryVersionRow>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SetRow {
    #[serde(default)]
    pub session_date: String,
    #[serde(default)]
    pub week_index: i64,
    #[serde(default)]
    pub block_id: String,
    #[serde(default)]
    pub lift: String,
    #[serde(default)]
    pub exercise_name: String,
    #[serde(default)]
    pub kg: f64,
    #[serde(default)]
    pub reps: f64,
    #[serde(default)]
    pub rpe: Option<f64>,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub e1rm_kg: Option<f64>,
    #[serde(default)]
    pub rpe_table: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SessionRow {
    #[serde(default)]
    pub session_id: String,
    #[serde(default)]
    pub session_date: String,
    #[serde(default)]
    pub week_index: i64,
    #[serde(default)]
    pub block_id: String,
    #[serde(default)]
    pub phase_name: String,
    #[serde(default)]
    pub session_rpe: Option<f64>,
    #[serde(default)]
    pub body_weight_kg: Option<f64>,
    #[serde(default)]
    pub wellness_mean: Option<f64>,
    #[serde(default)]
    pub completed: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct WeeklyLoadRow {
    #[serde(default)]
    pub week_start: String,
    #[serde(default)]
    pub week_index: Option<i64>,
    #[serde(default)]
    pub axial: f64,
    #[serde(default)]
    pub neural: f64,
    #[serde(default)]
    pub peripheral: f64,
    #[serde(default)]
    pub systemic: f64,
    #[serde(default)]
    pub raw_inol_squat: f64,
    #[serde(default)]
    pub raw_inol_bench: f64,
    #[serde(default)]
    pub raw_inol_deadlift: f64,
    #[serde(default)]
    pub fi_score: f64,
    #[serde(default)]
    pub tsb: f64,
    #[serde(default)]
    pub acwr: f64,
    #[serde(default)]
    pub wellness_mean: Option<f64>,
    #[serde(default)]
    pub e1rm_total_kg: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CompetitionRow {
    #[serde(default)]
    pub comp_date: String,
    #[serde(default)]
    pub squat_kg: Option<f64>,
    #[serde(default)]
    pub bench_kg: Option<f64>,
    #[serde(default)]
    pub deadlift_kg: Option<f64>,
    #[serde(default)]
    pub total_kg: Option<f64>,
    #[serde(default)]
    pub bw_kg: Option<f64>,
    #[serde(default)]
    pub dots: Option<f64>,
    #[serde(default)]
    pub exclude_from_calibration: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GlossaryVersionRow {
    #[serde(default)]
    pub exercise_name: String,
    #[serde(default)]
    pub effective_from: String,
    #[serde(default)]
    pub effective_to: Option<String>,
    #[serde(default)]
    pub axial: f64,
    #[serde(default)]
    pub neural: f64,
    #[serde(default)]
    pub peripheral: f64,
    #[serde(default)]
    pub systemic: f64,
    #[serde(default)]
    pub lift_transfer: BTreeMap<String, f64>,
}

impl SemanticSliceV1 {
    pub fn validate(&self) -> Result<(), String> {
        if self.sets.len() > MAX_ROWS_PER_TABLE {
            return Err(format!("sets exceeds max row cap ({MAX_ROWS_PER_TABLE})"));
        }
        if self.sessions.len() > MAX_ROWS_PER_TABLE {
            return Err(format!("sessions exceeds max row cap ({MAX_ROWS_PER_TABLE})"));
        }
        if self.weekly_loads.len() > MAX_ROWS_PER_TABLE {
            return Err(format!("weekly_loads exceeds max row cap ({MAX_ROWS_PER_TABLE})"));
        }
        if self.competitions.len() > MAX_ROWS_PER_TABLE {
            return Err(format!("competitions exceeds max row cap ({MAX_ROWS_PER_TABLE})"));
        }
        if self.glossary_versions.len() > MAX_ROWS_PER_TABLE {
            return Err(format!(
                "glossary_versions exceeds max row cap ({MAX_ROWS_PER_TABLE})"
            ));
        }
        Ok(())
    }
}
