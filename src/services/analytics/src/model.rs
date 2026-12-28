use std::collections::HashMap;

use chrono::NaiveDate;
use serde::{Serialize, Serializer};
use serde_json::{Map, Value};

use crate::constants::RpeTable;
use crate::util::{int_of, normalize_name, num, num_of, parse_date, present, text, truthy_of};

pub const DEFAULT_BLOCK: &str = "current";

pub fn non_strength_exercise(value: &Value) -> bool {
    let timed = matches!(
        value.get("rep_unit").and_then(Value::as_str),
        Some("minutes" | "seconds")
    ) || present(value.get("duration_minutes")).is_some();
    let distance = present(value.get("distance_km")).is_some()
        || ["sets_data", "set_plan"].iter().any(|key| value.get(*key).and_then(Value::as_array).is_some_and(|rows| rows.iter().any(|row| present(row.get("distance_km")).is_some())));
    let load = ["load_source", "load_type"].iter().any(|key| value.get(*key).and_then(Value::as_str).is_some_and(|value| matches!(value, "duration" | "distance")));
    timed || distance || load
}

#[derive(Debug, Clone)]
pub struct Exercise {
    pub name: String,
    pub lower: String,
    pub key: String,
    pub kg: f64,
    pub reps: f64,
    pub declared_sets: f64,
    pub rpe: Option<f64>,
    statuses: Vec<String>,
}

impl Exercise {
    fn from_value(value: &Value) -> Self {
        let name = value
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let lower = name.to_lowercase();
        let key = normalize_name(&name);
        let statuses = value
            .get("set_statuses")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .map(|item| item.as_str().unwrap_or_default().to_owned())
                    .collect()
            })
            .unwrap_or_default();
        Self {
            name,
            lower,
            key,
            kg: num_of(value.get("kg")),
            reps: num_of(value.get("reps")),
            declared_sets: num_of(value.get("sets")),
            rpe: present(value.get("rpe"))
                .map(num)
                .filter(|value| value.is_finite() && *value > 0.0),
            statuses,
        }
    }

    fn execution_rows(self, raw: &Value) -> impl Iterator<Item = Self> {
        let details = raw
            .get("sets_data")
            .and_then(Value::as_array)
            .filter(|sets| !sets.is_empty());
        (0..details.map_or(1, Vec::len)).map(move |index| {
            let mut row = self.clone();
            if let Some(set) = details.map(|sets| &sets[index]) {
                row.kg = present(set.get("kg")).map_or(self.kg, num);
                row.reps = present(set.get("reps")).map_or(self.reps, num);
                row.rpe = present(set.get("rpe"))
                    .map(num)
                    .filter(|value| value.is_finite() && *value > 0.0)
                    .or(self.rpe);
                row.declared_sets = 1.0;
                row.statuses = if self.statuses.is_empty() {
                    Vec::new()
                } else {
                    vec![
                        self.statuses
                            .get(index)
                            .cloned()
                            .unwrap_or_else(|| "completed".to_owned()),
                    ]
                };
            }
            row
        })
    }

    pub fn completed_sets(&self) -> f64 {
        self.executed_sets() - self.failed_sets() as f64
    }

    pub fn failed_sets(&self) -> i64 {
        self.statuses
            .iter()
            .filter(|status| status.as_str() == "failed")
            .count() as i64
    }

    pub fn executed_sets(&self) -> f64 {
        if self.statuses.is_empty() {
            return self.declared_sets;
        }
        self.statuses
            .iter()
            .filter(|status| matches!(status.as_str(), "completed" | "failed"))
            .count() as f64
    }

    pub fn executed_volume(&self) -> f64 {
        self.executed_sets() * self.reps * self.kg
    }

    pub fn reps_int(&self) -> i64 {
        int_of(self.reps)
    }

    pub fn sets_int(&self) -> i64 {
        int_of(self.executed_sets())
    }
}

#[derive(Debug)]
pub struct Session {
    pub raw: Value,
    pub date_text: String,
    pub date: Option<NaiveDate>,
    pub week_number: Option<i64>,
    pub completed: bool,
    pub status: Option<String>,
    pub session_rpe: Option<f64>,
    pub rpe_table: RpeTable,
    heaviest: [Option<usize>; 3],
    pub body_weight_kg: Option<f64>,
    pub block: String,
    pub block_key: String,
    pub exercises: Vec<Exercise>,
    pub wellness: Vec<f64>,
    pub inferred_skipped: bool,
}

impl Serialize for Session {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.raw.serialize(serializer)
    }
}

fn week_of(value: Option<&Value>) -> Option<i64> {
    match present(value)? {
        Value::Number(number) => number
            .as_i64()
            .or_else(|| number.as_f64().map(|float| float.trunc() as i64)),
        Value::String(text) => text.trim().parse().ok(),
        Value::Bool(flag) => Some(i64::from(*flag)),
        _ => None,
    }
}

impl Session {
    pub fn from_value(raw: Value) -> Self {
        let date_text = raw
            .get("date")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let status = present(raw.get("status"))
            .and_then(Value::as_str)
            .map(str::to_owned);
        let completed = truthy_of(raw.get("completed"))
            || matches!(status.as_deref(), Some("logged" | "completed"));
        let block = match present(raw.get("block")) {
            Some(Value::String(text)) if !text.is_empty() => text.clone(),
            _ => String::new(),
        };
        let block_id = match present(raw.get("block_id")) {
            Some(Value::String(text)) if !text.is_empty() => text.clone(),
            _ => String::new(),
        };
        let block_key = if block_id.is_empty() {
            block.clone()
        } else {
            block_id
        };
        let exercises: Vec<Exercise> = raw
            .get("exercises")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter(|item| !non_strength_exercise(item))
                    .flat_map(|item| Exercise::from_value(item).execution_rows(item))
                    .collect()
            })
            .unwrap_or_default();
        let mut heaviest: [Option<usize>; 3] = [None; 3];
        for (index, exercise) in exercises.iter().enumerate() {
            let Some(lift) = Lift::from_name(&exercise.key) else {
                continue;
            };
            if exercise.completed_sets() > 0.0 && exercise.kg > 0.0 && exercise.reps > 0.0 {
                let slot = &mut heaviest[lift as usize];
                if slot.is_none_or(|previous| exercises[previous].kg < exercise.kg) {
                    *slot = Some(index);
                }
            }
        }
        let wellness = raw
            .get("wellness")
            .and_then(Value::as_object)
            .map(|map| {
                ["sleep", "soreness", "mood", "stress", "energy"]
                    .iter()
                    .filter_map(|key| present(map.get(*key)))
                    .map(num)
                    .filter(|value| (1.0..=5.0).contains(value))
                    .collect()
            })
            .unwrap_or_default();
        Self {
            date: parse_date(&date_text),
            date_text,
            week_number: week_of(raw.get("week_number")),
            completed,
            status,
            session_rpe: present(raw.get("session_rpe"))
                .map(num)
                .filter(|value| value.is_finite() && *value > 0.0),
            rpe_table: RpeTable::default(),
            heaviest,
            body_weight_kg: present(raw.get("body_weight_kg")).map(num),
            block,
            block_key,
            exercises,
            wellness,
            inferred_skipped: truthy_of(raw.get("_inferred_skipped")),
            raw,
        }
    }

    pub fn exercise_rpe(&self, index: usize) -> Option<f64> {
        self.exercises[index].rpe.or_else(|| {
            self.heaviest
                .contains(&Some(index))
                .then_some(self.session_rpe)
                .flatten()
        })
    }

    pub fn week(&self, program_start: &str) -> Option<i64> {
        if self.week_number.is_some() {
            return self.week_number;
        }
        let start = parse_date(program_start)?;
        let date = self.date?;
        Some(((date - start).num_days().div_euclid(7) + 1).max(1))
    }

    pub fn planned_exercises(&self) -> &[Value] {
        self.raw
            .get("planned_exercises")
            .and_then(Value::as_array)
            .map_or(&[], Vec::as_slice)
    }

    pub fn exercise_values(&self) -> &[Value] {
        self.raw
            .get("exercises")
            .and_then(Value::as_array)
            .map_or(&[], Vec::as_slice)
    }
}

#[derive(Debug, Clone, Default)]
pub struct Phase {
    pub name: String,
    pub intent: String,
    pub block: String,
    pub start_week: f64,
    pub end_week: f64,
    pub target_rpe_min: Option<f64>,
    pub target_rpe_max: Option<f64>,
}

impl Phase {
    pub fn from_value(value: &Value) -> Option<Self> {
        let map = value.as_object()?;
        Some(Self {
            name: text(map, "name"),
            intent: text(map, "intent"),
            block: text(map, "block"),
            start_week: num_of(map.get("start_week")),
            end_week: num_of(map.get("end_week")),
            target_rpe_min: present(map.get("target_rpe_min")).map(num),
            target_rpe_max: present(map.get("target_rpe_max")).map(num),
        })
    }

    pub fn target_midpoint(&self) -> Option<f64> {
        Some((self.target_rpe_min? + self.target_rpe_max?) / 2.0)
    }

    pub fn text(&self) -> String {
        format!("{} {}", self.name, self.intent).to_lowercase()
    }
}

#[derive(Debug, Clone)]
pub struct Competition {
    pub raw: Value,
    pub date_text: String,
    pub date: Option<NaiveDate>,
    pub status: String,
    pub name: Option<String>,
    pub notes: String,
    pub results: Option<Map<String, Value>>,
    pub block_key: String,
}

impl Competition {
    pub fn from_value(raw: Value) -> Self {
        let map = raw.as_object().cloned().unwrap_or_default();
        let mut date_text = text(&map, "date");
        if date_text.is_empty() {
            date_text = text(&map, "start_date");
        }
        Self {
            date: parse_date(&date_text),
            date_text,
            status: text(&map, "status"),
            name: present(map.get("name")).map(|value| {
                value
                    .as_str()
                    .map_or_else(|| value.to_string(), str::to_owned)
            }),
            notes: text(&map, "notes"),
            results: map.get("results").and_then(Value::as_object).cloned(),
            block_key: crate::scope::block_key(&map),
            raw,
        }
    }

    pub fn result_kg(&self, key: &str) -> Option<f64> {
        present(self.results.as_ref()?.get(key)).map(num)
    }

    pub fn snapshot_1w(&self) -> Option<&Map<String, Value>> {
        self.raw
            .get("projected_at_t_minus_1w")
            .and_then(Value::as_object)
            .or_else(|| {
                self.results
                    .as_ref()?
                    .get("projected_at_t_minus_1w")
                    .and_then(Value::as_object)
            })
    }

    pub fn snapshot_long_horizon(&self) -> Option<&Map<String, Value>> {
        self.raw
            .get("projected_at_t_minus_8_to_12w")
            .and_then(Value::as_object)
            .or_else(|| {
                self.results
                    .as_ref()?
                    .get("projected_at_t_minus_8_to_12w")
                    .and_then(Value::as_object)
            })
    }

    pub fn actual_total(&self) -> Option<f64> {
        let squat = self.result_kg("squat_kg")?;
        let bench = self.result_kg("bench_kg")?;
        let deadlift = self.result_kg("deadlift_kg")?;
        if !(squat.is_finite()
            && bench.is_finite()
            && deadlift.is_finite()
            && squat > 0.0
            && bench > 0.0
            && deadlift > 0.0)
        {
            return None;
        }
        let total = squat + bench + deadlift;
        (total.is_finite() && total > 0.0).then_some(total)
    }

    pub fn uncalibrated_1w_total(&self) -> Option<f64> {
        let snap = self.snapshot_1w()?;
        let value = present(snap.get("uncalibrated_total_kg")).map(num)?;
        (value.is_finite() && value > 0.0).then_some(value)
    }

    pub fn gym_1w_total(&self) -> Option<f64> {
        self.uncalibrated_1w_total().or_else(|| {
            let snap = self.snapshot_1w()?;
            let value = present(snap.get("total_kg")).map(num)?;
            (value.is_finite() && value > 0.0).then_some(value)
        })
    }

    pub fn prr_total(&self) -> Option<f64> {
        if let (Some(actual), Some(baseline)) = (self.actual_total(), self.uncalibrated_1w_total()) {
            let ratio = actual / baseline;
            return (ratio.is_finite() && ratio > 0.0).then_some(ratio);
        }
        if let Some(prr) = self
            .results
            .as_ref()
            .and_then(|results| results.get("prr"))
            .and_then(Value::as_object)
            && let Some(value) = present(prr.get("total")).map(num)
            && value.is_finite()
            && value > 0.0
        {
            return Some(value);
        }
        if let (Some(actual), Some(snap_total)) = (self.actual_total(), self.gym_1w_total()) {
            let ratio = actual / snap_total;
            return (ratio.is_finite() && ratio > 0.0).then_some(ratio);
        }
        None
    }

    pub fn progression_ratio(&self, platform_multiplier: f64) -> Option<f64> {
        let snap = self.snapshot_long_horizon()?;
        let baseline = present(snap.get("baseline_total_kg")).map(num)?;
        let predicted_gain = present(snap.get("predicted_gain_kg")).map(num)?;
        if !baseline.is_finite()
            || baseline <= 0.0
            || !predicted_gain.is_finite()
            || predicted_gain < crate::calc::projection::MIN_PREDICTED_GAIN_KG
        {
            return None;
        }
        let realized_gym = if let Some(gym_1w) = self.gym_1w_total() {
            gym_1w
        } else {
            let actual = self.actual_total()?;
            let peak = present(snap.get("peak_factor"))
                .map(num)
                .filter(|value| value.is_finite() && *value > 0.0)
                .unwrap_or(1.0);
            let denom = peak * platform_multiplier;
            if !denom.is_finite() || denom <= 0.0 {
                return None;
            }
            actual / denom
        };
        let ratio = (realized_gym - baseline) / predicted_gain;
        ratio.is_finite().then_some(ratio)
    }

    pub fn qualifying_total(&self) -> Option<f64> {
        let totals = self.raw.get("qualifying_totals")?.as_object()?;
        let total = num_of(totals.get("total_kg"));
        (total > 0.0).then(|| crate::util::round(total, 1))
    }
}

#[derive(Debug, Default)]
pub struct LiftProfile {
    pub lift: String,
    pub stimulus_coefficient: Option<f64>,
    pub e1rm_multiplier: Option<f64>,
    pub recovery_half_life_days: Option<f64>,
    pub volume_tolerance: String,
    pub weekly_frequency: String,
    pub inol_low_threshold: Option<f64>,
    pub inol_high_threshold: Option<f64>,
}

impl LiftProfile {
    pub fn from_value(value: &Value) -> Option<Self> {
        let map = value.as_object()?;
        Some(Self {
            lift: text(map, "lift").to_lowercase().trim().to_owned(),
            stimulus_coefficient: present(map.get("stimulus_coefficient")).map(num),
            e1rm_multiplier: map.get("e1rm_multiplier").map(num),
            recovery_half_life_days: value
                .get("recovery_half_life_days")
                .and_then(Value::as_f64)
                .filter(|days| (1.0..=42.0).contains(days))
                .or_else(|| {
                    value
                        .pointer("/recovery_half_life_estimate/days")
                        .and_then(Value::as_f64)
                        .filter(|days| *days > 0.0)
                }),
            volume_tolerance: text(map, "volume_tolerance").to_owned(),
            weekly_frequency: value
                .pointer("/options/weekly_frequency")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            inol_low_threshold: present(map.get("inol_low_threshold")).map(num),
            inol_high_threshold: present(map.get("inol_high_threshold")).map(num),
        })
    }
}

#[derive(Debug)]
pub struct BlockMeta {
    pub id: String,
    pub status: String,
    pub start_date: String,
    pub completed_at: String,
    pub week_start_day: Option<String>,
}

#[derive(Debug, Default)]
pub struct Meta {
    pub map: Map<String, Value>,
    pub blocks: Vec<BlockMeta>,
}

impl Meta {
    pub fn from_value(value: Option<&Value>) -> Self {
        let map = value
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let blocks = map
            .get("blocks")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_object)
                    .map(|block| BlockMeta {
                        id: block_id(block),
                        status: text(block, "status"),
                        start_date: text(block, "start_date"),
                        completed_at: text(block, "completed_at"),
                        week_start_day: block
                            .get("week_start_day")
                            .and_then(Value::as_str)
                            .map(str::to_owned),
                    })
                    .collect()
            })
            .unwrap_or_default();
        Self { map, blocks }
    }

    pub fn program_start(&self) -> String {
        text(&self.map, "program_start")
    }

    pub fn get(&self, key: &str) -> Option<&Value> {
        self.map.get(key)
    }
}

fn block_id(block: &Map<String, Value>) -> String {
    let id = text(block, "id");
    if id.is_empty() {
        text(block, "block_id")
    } else {
        id
    }
}

#[derive(Debug, Default)]
pub struct Glossary {
    entries: HashMap<String, GlossaryEntry>,
    count: usize,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
pub struct LiftTransfer {
    pub squat: f64,
    pub bench: f64,
    pub deadlift: f64,
}

impl LiftTransfer {
    pub fn canonical(lift: Lift) -> Self {
        let mut transfer = Self::default();
        match lift {
            Lift::Squat => transfer.squat = 1.0,
            Lift::Bench => transfer.bench = 1.0,
            Lift::Deadlift => transfer.deadlift = 1.0,
        }
        transfer
    }

    pub fn get(self, lift: Lift) -> f64 {
        match lift {
            Lift::Squat => self.squat,
            Lift::Bench => self.bench,
            Lift::Deadlift => self.deadlift,
        }
    }

    pub fn strongest(self) -> Option<(Lift, f64)> {
        Lift::ALL
            .into_iter()
            .map(|lift| (lift, self.get(lift)))
            .filter(|(_, value)| *value > 0.0)
            .max_by(|a, b| a.1.total_cmp(&b.1))
    }

    pub fn max(self) -> f64 {
        self.strongest().map_or(0.0, |(_, value)| value)
    }

    fn from_map(map: &Map<String, Value>) -> Self {
        let read = |key: &str| num_of(map.get(key)).clamp(0.0, 1.0);
        Self {
            squat: read("squat"),
            bench: read("bench"),
            deadlift: read("deadlift"),
        }
    }
}

pub const NARROW_TRANSFER: f64 = 0.9;
pub const EVALUATION_VARIATION_TRANSFER: f64 = 0.5;

#[derive(Debug)]
pub struct GlossaryEntry {
    pub profile: Option<[f64; 4]>,
    pub e1rm: Option<f64>,
    pub category: String,
    pub equipment: String,
    pub fatigue_category: String,
    pub fatigue_profile_source: String,
    pub archived: bool,
    pub primary_muscles: Vec<String>,
    pub secondary_muscles: Vec<String>,
    pub tertiary_muscles: Vec<String>,
    pub lift_transfer: Option<LiftTransfer>,
    pub lift_transfer_source: String,
}

impl Glossary {
    pub fn from_values(items: &[Value]) -> Self {
        let mut glossary = Self {
            count: items.len(),
            ..Self::default()
        };
        for item in items.iter().filter_map(Value::as_object) {
            let key = normalize_name(&text(item, "name"));
            let entry = GlossaryEntry::from_map(item);
            match glossary.entries.get(&key) {
                Some(existing) if !existing.archived || entry.archived => {}
                _ => {
                    glossary.entries.insert(key, entry);
                }
            }
        }
        glossary
    }

    pub fn is_empty(&self) -> bool {
        self.count == 0
    }

    pub fn entry(&self, key: &str) -> Option<&GlossaryEntry> {
        self.entries.get(key)
    }

    pub fn entries(&self) -> impl Iterator<Item = (&str, &GlossaryEntry)> {
        self.entries
            .iter()
            .map(|(key, entry)| (key.as_str(), entry))
    }

    pub fn category(&self, key: &str) -> &str {
        self.entries
            .get(key)
            .map_or("", |entry| entry.category.as_str())
    }

    pub fn transfer(&self, key: &str) -> LiftTransfer {
        if let Some(lift) = Lift::from_name(key) {
            return LiftTransfer::canonical(lift);
        }
        let normalized = normalize_name(key);
        self.entries
            .get(&normalized)
            .and_then(|entry| entry.lift_transfer)
            .unwrap_or_else(|| accessory_transfer(&normalized))
    }

    pub fn narrow_lift(&self, key: &str) -> Option<Lift> {
        if let Some(lift) = Lift::from_name(key) {
            return Some(lift);
        }
        self.transfer(key)
            .strongest()
            .filter(|(_, value)| *value >= NARROW_TRANSFER)
            .map(|(lift, _)| lift)
    }

    pub fn evaluation_lift(&self, key: &str) -> Option<(Lift, f64)> {
        let transfer = self.transfer(key);
        let strength = transfer.max();
        if strength >= EVALUATION_VARIATION_TRANSFER {
            return Lift::ALL
                .into_iter()
                .find(|lift| transfer.get(*lift) == strength)
                .map(|lift| (lift, strength));
        }
        let entry = self.entry(key)?;
        if entry.lift_transfer.is_some() && entry.lift_transfer_source != "rule" {
            return None;
        }
        if key.split_whitespace().any(|word| word == "spoto") {
            return Some((Lift::Bench, 0.85));
        }
        let fallback = accessory_transfer(&normalize_name(key));
        if fallback.deadlift > 0.0 {
            return Some((Lift::Deadlift, fallback.deadlift));
        }
        Lift::from_name(&entry.category).map(|lift| (lift, 0.85))
    }
}

fn accessory_transfer(key: &str) -> LiftTransfer {
    let words = key.split_whitespace().collect::<Vec<_>>();
    let halting_pos = words.iter().position(|word| matches!(*word, "halting" | "haltin"));
    let is_halting = halting_pos.is_some_and(|start| {
        words[start + 1..]
            .iter()
            .any(|word| matches!(*word, "deadlift" | "deadlifts" | "dead" | "deads" | "dl"))
    });
    let is_rack_pull = words
        .windows(2)
        .any(|pair| matches!(pair, ["rack" | "ack", "pull" | "pulls"]));
    let deadlift = if is_halting {
        0.8
    } else if is_rack_pull {
        0.75
    } else {
        0.0
    };
    LiftTransfer {
        deadlift,
        ..LiftTransfer::default()
    }
}

fn string_list(map: &Map<String, Value>, key: &str) -> Vec<String> {
    map.get(key)
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(|item| item.trim().to_lowercase())
                .filter(|item| !item.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

impl GlossaryEntry {
    fn from_map(map: &Map<String, Value>) -> Self {
        let profile = map
            .get("fatigue_profile")
            .and_then(Value::as_object)
            .and_then(|profile| {
                Some([
                    num(profile.get("axial")?),
                    num(profile.get("neural")?),
                    num(profile.get("peripheral")?),
                    num(profile.get("systemic")?),
                ])
            });
        let raw = map.get("e1rm_estimate").or_else(|| map.get("e1rm"));
        let e1rm = raw.and_then(|value| match value {
            Value::Object(inner) => ["kg", "e1rm_kg", "estimate_kg", "value_kg"]
                .iter()
                .filter_map(|key| inner.get(*key))
                .find(|candidate| crate::util::truthy(candidate))
                .map(num),
            other => crate::util::truthy(other).then(|| num(other)),
        });
        let category = match map.get("category") {
            None => "isolation".to_owned(),
            Some(_) => text(map, "category"),
        };
        Self {
            profile,
            e1rm: e1rm.filter(|value| *value > 0.0),
            category,
            equipment: text(map, "equipment"),
            fatigue_category: text(map, "fatigue_category"),
            fatigue_profile_source: text(map, "fatigue_profile_source"),
            archived: truthy_of(map.get("archived")),
            primary_muscles: string_list(map, "primary_muscles"),
            secondary_muscles: string_list(map, "secondary_muscles"),
            tertiary_muscles: string_list(map, "tertiary_muscles"),
            lift_transfer: map
                .get("lift_transfer")
                .and_then(Value::as_object)
                .map(LiftTransfer::from_map),
            lift_transfer_source: map
                .get("lift_transfer")
                .and_then(Value::as_object)
                .map(|transfer| text(transfer, "source"))
                .unwrap_or_default(),
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct Maxes {
    pub squat: Option<f64>,
    pub bench: Option<f64>,
    pub deadlift: Option<f64>,
}

impl Maxes {
    pub fn is_empty(&self) -> bool {
        self.squat.is_none() && self.bench.is_none() && self.deadlift.is_none()
    }

    pub fn get(&self, lift: Lift) -> Option<f64> {
        match lift {
            Lift::Squat => self.squat,
            Lift::Bench => self.bench,
            Lift::Deadlift => self.deadlift,
        }
    }

    pub fn set(&mut self, lift: Lift, value: f64) {
        match lift {
            Lift::Squat => self.squat = Some(value),
            Lift::Bench => self.bench = Some(value),
            Lift::Deadlift => self.deadlift = Some(value),
        }
    }

    pub fn by_name(&self, key: &str) -> Option<f64> {
        Lift::from_name(key).and_then(|lift| self.get(lift))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Lift {
    Squat,
    Bench,
    Deadlift,
}

impl Lift {
    pub const ALL: [Self; 3] = [Self::Squat, Self::Bench, Self::Deadlift];

    pub fn from_name(key: &str) -> Option<Self> {
        match key {
            "squat" => Some(Self::Squat),
            "bench press" | "bench" => Some(Self::Bench),
            "deadlift" => Some(Self::Deadlift),
            _ => None,
        }
    }

    pub fn key(self) -> &'static str {
        match self {
            Self::Squat => "squat",
            Self::Bench => "bench",
            Self::Deadlift => "deadlift",
        }
    }
}

#[derive(Debug, Default)]
pub struct ProgramData {
    pub meta: Meta,
    pub phases: Vec<Phase>,
    pub competitions: Vec<Competition>,
    pub competition_history: Vec<Competition>,
    rpe_table: RpeTable,
    pub lift_profiles: Vec<LiftProfile>,
    pub sessions: Vec<Session>,
    pub history: Vec<Session>,
    pub settings_sex: String,
    pub root: Map<String, Value>,
}

static EMPTY: std::sync::LazyLock<ProgramData> = std::sync::LazyLock::new(ProgramData::default);

impl ProgramData {
    pub fn empty() -> &'static Self {
        &EMPTY
    }

    pub fn with_history(mut self, mut history: Vec<Session>) -> Self {
        let table = self.rpe_table();
        for session in &mut history {
            session.rpe_table = table;
        }
        self.history = history;
        self
    }

    pub fn all_sessions(&self) -> &[Session] {
        if self.history.is_empty() {
            &self.sessions
        } else {
            &self.history
        }
    }

    pub fn all_competitions(&self) -> &[Competition] {
        if self.competition_history.is_empty() {
            &self.competitions
        } else {
            &self.competition_history
        }
    }

    pub fn rpe_table(&self) -> RpeTable {
        self.rpe_table
    }

    pub fn from_value(program: &Value, mut sessions: Vec<Session>) -> Self {
        let table = RpeTable::for_program(program);
        for session in &mut sessions {
            session.rpe_table = table;
        }
        let list = |key: &str| {
            program
                .get(key)
                .and_then(Value::as_array)
                .map_or(&[][..], Vec::as_slice)
        };
        let settings_sex = program
            .get("settings")
            .and_then(Value::as_object)
            .map(|settings| text(settings, "sex"))
            .unwrap_or_default();
        Self {
            meta: Meta::from_value(program.get("meta")),
            phases: list("phases")
                .iter()
                .filter_map(Phase::from_value)
                .collect(),
            competition_history: Vec::new(),
            rpe_table: table,
            competitions: list("competitions")
                .iter()
                .cloned()
                .map(Competition::from_value)
                .collect(),
            lift_profiles: list("lift_profiles")
                .iter()
                .filter_map(LiftProfile::from_value)
                .collect(),
            sessions,
            history: Vec::new(),
            settings_sex,
            root: program.as_object().cloned().unwrap_or_default(),
        }
    }
}

#[cfg(test)]
mod prescription_tests {
    use super::{Glossary, Lift, Session};
    use serde_json::json;

    #[test]
    fn timed_work_stays_in_the_session_without_counting_as_lifted_reps() {
        let raw = json!({"exercises": [
            {"name":"Loaded carry","sets":2,"reps":30,"rep_unit":"seconds","kg":40},
            {"name":"Bike","sets":1,"reps":15,"rep_unit":"minutes"},
            {"name":"Bike","sets":1,"duration_minutes":15},
            {"name":"Squat","sets":2,"reps":5,"kg":100}
        ]});
        let session = Session::from_value(raw.clone());
        assert_eq!(session.raw, raw);
        assert_eq!(session.exercises.len(), 1);
        assert_eq!(session.exercises[0].executed_volume(), 1000.0);
    }

    #[test]
    fn glossary_fallback_matches_deadlift_accessory_aliases_without_false_positives() {
        let glossary = Glossary::default();
        for (key, expected) in [
            ("halting deadlift", 0.8),
            ("halting deadlift below knee", 0.8),
            ("halting deads", 0.8),
            ("haltin deads", 0.8),
            ("halting dl", 0.8),
            ("rack pull", 0.75),
            ("rack pull mid shin", 0.75),
            ("rack pulls", 0.75),
            ("ack pull", 0.75),
        ] {
            assert_eq!(glossary.transfer(key).get(Lift::Deadlift), expected, "{key}");
        }
        for key in ["halting row", "rack pullup", "acknowledgment pull"] {
            assert_eq!(glossary.transfer(key).get(Lift::Deadlift), 0.0, "{key}");
        }
    }
}
