use std::collections::HashMap;
use std::sync::LazyLock;

use serde::{Deserialize, Serialize};

const CONSTANTS: &str = include_str!("../../runtime/calculation_constants.json");

#[derive(Deserialize)]
pub struct DotsCoefficients {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub e: f64,
}

#[derive(Deserialize)]
struct Constants {
    rpe_tables: HashMap<String, HashMap<String, f64>>,
    dots_coefficients: HashMap<String, DotsCoefficients>,
}

static LOADED: LazyLock<Constants> =
    LazyLock::new(|| serde_json::from_str(CONSTANTS).expect("calculation_constants.json is valid"));

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RpeTable {
    #[default]
    Rts,
    Helms,
}

impl RpeTable {
    pub fn from_value(value: Option<&serde_json::Value>) -> Self {
        match value.and_then(serde_json::Value::as_str) {
            Some("helms") => Self::Helms,
            _ => Self::Rts,
        }
    }

    pub fn for_program(program: &serde_json::Value) -> Self {
        Self::from_value(
            program
                .pointer("/meta/e1rm_rpe_table")
                .filter(|value| value.is_string())
                .or_else(|| program.pointer("/settings/e1rm_rpe_table")),
        )
    }

    pub fn key(self) -> &'static str {
        match self {
            Self::Rts => "rts",
            Self::Helms => "helms",
        }
    }

    pub fn percent(self, reps: i64, rpe: f64) -> Option<f64> {
        if !rpe.is_finite() || rpe <= 0.0 {
            return None;
        }
        let snapped = (rpe * 2.0).round() / 2.0;
        let table = &LOADED.rpe_tables[self.key()];
        let lookup = |value: f64| {
            let key = if value.fract() == 0.0 {
                format!("{reps}-{}", value as i64)
            } else {
                format!("{reps}-{value}")
            };
            table.get(&key).copied()
        };
        if let Some(pct) = lookup(snapped) {
            return Some(pct);
        }
        if (5.0..6.0).contains(&snapped) {
            let at_6 = lookup(6.0)?;
            let at_65 = lookup(6.5)?;
            let step = (at_65 - at_6).max(0.0);
            let pct = at_6 - step * ((6.0 - snapped) / 0.5);
            return (pct > 0.0).then_some(pct);
        }
        None
    }
}

pub fn rpe_percent(reps: i64, rpe: f64) -> Option<f64> {
    RpeTable::default().percent(reps, rpe)
}

pub fn dots_coefficients(sex: &str) -> Option<&'static DotsCoefficients> {
    LOADED.dots_coefficients.get(sex)
}
