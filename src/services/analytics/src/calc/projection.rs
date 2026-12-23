use std::collections::BTreeMap;

use chrono::NaiveDate;
use serde::Serialize;
use serde_json::{Map, Value};

use super::weeks::{current_week, infer_program_start};
use super::{Computed, Env, Sessions, deload, e1rm, progression, scoring};
use crate::model::{Competition, Lift, Maxes, ProgramData};
use crate::util::{clamp, median, num, num_of, present, round, round_even};

const MIN_MULTIPLIER: f64 = 0.92;
const MAX_MULTIPLIER: f64 = 1.05;
const MIN_CALIBRATED_MEETS: usize = 2;
const MIN_PROGRESSION_MULTIPLIER: f64 = 0.75;
const MAX_PROGRESSION_MULTIPLIER: f64 = 1.25;
pub const MIN_PREDICTED_GAIN_KG: f64 = 10.0;

fn progression_alpha(meets: usize) -> f64 {
    match meets {
        0 => 0.0,
        1 => 0.25,
        2 => 0.40,
        3 | 4 => 0.50,
        _ => 0.65,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Calibration {
    pub calibrated: bool,
    pub meets: usize,
    pub median_prr: Option<f64>,
    pub lambda_multiplier: Option<f64>,
    pub platform_multiplier: Option<f64>,
    pub progression_meets: usize,
    pub median_progression_ratio: Option<f64>,
    pub progression_alpha: f64,
    pub progression_multiplier: Option<f64>,
    pub mode: &'static str,
}

impl Calibration {
    pub fn effective_platform_multiplier(&self) -> f64 {
        self.platform_multiplier
            .filter(|value| value.is_finite() && *value > 0.0)
            .unwrap_or(1.0)
    }

    pub fn effective_progression_multiplier(&self) -> f64 {
        self.progression_multiplier
            .filter(|value| value.is_finite() && *value > 0.0)
            .unwrap_or(1.0)
    }
}

pub fn calibration(competitions: &[Competition], reference: NaiveDate) -> Calibration {
    let mut ordered: Vec<&Competition> = competitions.iter().collect();
    ordered.sort_by(|a, b| b.date_text.cmp(&a.date_text));
    let eligible: Vec<&Competition> = ordered
        .into_iter()
        .filter(|competition| competition.date.is_some_and(|date| date <= reference))
        .filter(|competition| competition.status == "completed")
        .filter(|competition| competition.raw["exclude_from_calibration"].as_bool() != Some(true))
        .collect();
    let totals: Vec<f64> = eligible
        .iter()
        .copied()
        .filter_map(Competition::prr_total)
        .filter(|total| total.is_finite() && *total > 0.0)
        .collect();
    let meets = totals.len();
    let median_prr = (!totals.is_empty()).then(|| round(median(&totals[..totals.len().min(3)]), 3));
    let platform_calibrated = meets >= MIN_CALIBRATED_MEETS && median_prr.is_some();
    let platform_multiplier = median_prr
        .filter(|_| platform_calibrated)
        .map(|value| round(clamp(value, MIN_MULTIPLIER, MAX_MULTIPLIER), 3));
    let effective_cp = platform_multiplier.unwrap_or(1.0);
    let ratios: Vec<f64> = eligible
        .iter()
        .copied()
        .filter_map(|competition| competition.progression_ratio(effective_cp))
        .filter(|ratio| ratio.is_finite())
        .collect();
    let progression_meets = ratios.len();
    let alpha = progression_alpha(progression_meets);
    let median_progression_ratio = (!ratios.is_empty()).then(|| round(median(&ratios), 3));
    let progression_multiplier = (!ratios.is_empty()).then(|| {
        let raw_median = median(&ratios);
        round(
            clamp(
                1.0 + alpha * (raw_median - 1.0),
                MIN_PROGRESSION_MULTIPLIER,
                MAX_PROGRESSION_MULTIPLIER,
            ),
            3,
        )
    });
    let mode = match (
        platform_multiplier.is_some(),
        progression_multiplier.is_some(),
    ) {
        (true, true) => "combined",
        (true, false) => "platform",
        (false, true) => "progression",
        (false, false) => "baseline",
    };
    Calibration {
        calibrated: platform_calibrated || progression_meets > 0,
        meets,
        median_prr,
        lambda_multiplier: None,
        platform_multiplier,
        progression_meets,
        median_progression_ratio,
        progression_alpha: alpha,
        progression_multiplier,
        mode,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LiftProjection {
    pub current: f64,
    pub projected: f64,
    pub uncalibrated_projected: f64,
    pub slope_kg_per_week: f64,
    pub confidence: f64,
    pub ceiling_clamped: bool,
    pub uncertainty_low: f64,
    pub uncertainty_high: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Projection {
    pub total: f64,
    pub baseline_total: f64,
    pub uncalibrated_total: f64,
    pub predicted_gain_kg: f64,
    pub peak_factor: f64,
    pub uncertainty_low: f64,
    pub uncertainty_high: f64,
    pub confidence: f64,
    pub weeks_to_comp: f64,
    pub method: &'static str,
    pub lifts: BTreeMap<&'static str, LiftProjection>,
    pub projection_calibration: Calibration,
}

pub fn meet_projection(
    env: Env<'_>,
    program: &ProgramData,
    sessions: Sessions<'_>,
    comp_date: &str,
    reference: NaiveDate,
) -> Computed<Projection> {
    if comp_date.is_empty() {
        return Computed::insufficient("No competition date set");
    }
    let Some(comp) = crate::util::parse_date(comp_date) else {
        return Computed::insufficient(format!("Invalid competition date: {comp_date}"));
    };
    if comp <= reference {
        return Computed::insufficient("Competition date is in the past");
    }
    let weeks_to_comp = (comp - reference).num_days() as f64 / 7.0;
    let meta = &program.meta;
    let history: Vec<_> = program
        .all_sessions()
        .iter()
        .filter(|session| session.completed && session.date.is_some_and(|date| date <= reference))
        .collect();
    let earliest = history.iter().filter_map(|session| session.date).min();
    let calendar_sessions: Vec<crate::model::Session> = history
        .iter()
        .map(|session| {
            let mut raw = session.raw.clone();
            if let (Some(first), Some(date), Some(map)) =
                (earliest, session.date, raw.as_object_mut())
            {
                map.insert(
                    "week_number".to_owned(),
                    serde_json::json!((date - first).num_days().div_euclid(7) + 1),
                );
            }
            let mut normalized = crate::model::Session::from_value(raw);
            normalized.rpe_table = session.rpe_table;
            normalized
        })
        .collect();
    let calendar_refs: Vec<&crate::model::Session> = calendar_sessions.iter().collect();
    let owned_start;
    let program_start = {
        let configured = meta.program_start();
        if configured.is_empty() {
            owned_start = infer_program_start(sessions);
            owned_start.as_str()
        } else {
            owned_start = configured;
            owned_start.as_str()
        }
    };
    let competitions: Vec<&Competition> = program.all_competitions().iter().collect();
    let meet_maxes = e1rm::from_competitions(&competitions, reference);
    let mut maxes = e1rm::p90_baseline(&history, 42, reference);
    for lift in Lift::ALL {
        if maxes.get(lift).is_none()
            && let Some(meet_max) = meet_maxes.get(lift)
        {
            maxes.set(lift, meet_max);
        }
    }
    if maxes.is_empty() {
        return Computed::insufficient("No session data to estimate maxes from");
    }
    let calibration = calibration(program.all_competitions(), reference);
    let bodyweight = first_number(&meta.map, &["current_body_weight_kg", "bodyweight_kg"]);
    let sex = meta
        .get("sex")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .unwrap_or(&program.settings_sex)
        .to_lowercase();
    let total_now: f64 = Lift::ALL
        .iter()
        .map(|lift| maxes.get(*lift).unwrap_or(0.0))
        .sum();
    let dots_now = if bodyweight > 0.0 && total_now > 0.0 {
        scoring::dots(total_now, bodyweight, &sex).unwrap_or(0.0)
    } else {
        0.0
    };
    let (base_lambda, peak_factor) = projection_factors(dots_now);
    let lambda = base_lambda.min(0.995);
    let platform_multiplier = calibration.effective_platform_multiplier();
    let progression_multiplier = calibration.effective_progression_multiplier();
    let taper = if weeks_to_comp >= 12.0 {
        3.0
    } else if weeks_to_comp >= 8.0 {
        2.0
    } else {
        1.0
    };
    let to_reference: Vec<_> = sessions
        .iter()
        .copied()
        .filter(|session| session.date.is_some_and(|date| date <= reference))
        .collect();
    let week_now = current_week(program_start, &to_reference, reference);
    let comp_week = week_now as f64 + weeks_to_comp;
    let remaining = deload::detect(sessions, program_start)
        .iter()
        .filter(|load| load.is_deload && week_now <= load.week && (load.week as f64) <= comp_week)
        .count() as f64;
    let planned_deloads = if remaining == 0.0 && weeks_to_comp > 4.0 {
        (weeks_to_comp / 4.0).floor()
    } else {
        remaining
    };
    let n_t = (weeks_to_comp - taper - planned_deloads).max(0.0);
    let ceiling_pct = 0.20_f64.min(0.10 + 0.005 * (weeks_to_comp - 8.0).max(0.0));

    let mut lifts: BTreeMap<&'static str, LiftProjection> = BTreeMap::new();
    let mut has_progression = false;
    let mut total_predicted_gain = 0.0;
    for lift in Lift::ALL {
        let Some(current) = maxes.get(lift) else {
            continue;
        };
        let progression = progression::lift_progression_rate(
            &calendar_refs,
            lift,
            env.glossary,
            program_start,
            reference,
        );
        let (slope, fit) = match &progression {
            Computed::Ready(result) => {
                has_progression = true;
                (result.slope_kg_per_week, result.fit_quality)
            }
            Computed::Insufficient(_) => (0.0, 0.0),
        };
        let gain = if n_t > 0.0 && slope > 0.0 {
            if lambda < 0.999999 {
                slope * lambda * (1.0 - lambda.powf(n_t)) / (1.0 - lambda)
            } else {
                slope * n_t
            }
        } else {
            0.0
        };
        if weeks_to_comp > 4.0 {
            total_predicted_gain += gain;
        }
        let mut gym_projected = if weeks_to_comp <= 4.0 {
            current
        } else {
            (current + gain * progression_multiplier) * peak_factor
        };
        gym_projected = gym_projected.max(current);
        let ceiling = current * (1.0 + ceiling_pct);
        let uncalibrated_projected = gym_projected.min(ceiling);
        let mut projected = gym_projected * platform_multiplier;
        let clamped = projected > ceiling;
        if clamped {
            projected = ceiling;
        }
        lifts.insert(
            lift.key(),
            LiftProjection {
                current: round(current, 1),
                projected: round(projected, 1),
                uncalibrated_projected: round(uncalibrated_projected, 1),
                slope_kg_per_week: slope,
                confidence: round(clamp(fit, 0.0, 1.0), 2),
                ceiling_clamped: clamped,
                uncertainty_low: round(projected * 0.95, 1),
                uncertainty_high: round(projected * 1.05, 1),
            },
        );
    }
    if lifts.is_empty() {
        return Computed::insufficient("No lift maxes found (squat, bench, deadlift)");
    }
    if !has_progression && weeks_to_comp > 4.0 {
        return Computed::insufficient("Insufficient session data to estimate progression");
    }
    let total = lifts.values().map(|lift| lift.projected).sum::<f64>();
    let baseline_total = lifts.values().map(|lift| lift.current).sum::<f64>();
    let uncalibrated_total = lifts
        .values()
        .map(|lift| lift.uncalibrated_projected)
        .sum::<f64>();
    let confidence = lifts.values().map(|lift| lift.confidence).sum::<f64>() / lifts.len() as f64;
    Computed::Ready(Projection {
        total: round(total, 1),
        baseline_total: round(baseline_total, 1),
        uncalibrated_total: round(uncalibrated_total, 1),
        predicted_gain_kg: round(total_predicted_gain, 1),
        peak_factor: round(peak_factor, 4),
        uncertainty_low: round(lifts.values().map(|lift| lift.uncertainty_low).sum(), 1),
        uncertainty_high: round(lifts.values().map(|lift| lift.uncertainty_high).sum(), 1),
        confidence: round(confidence, 2),
        weeks_to_comp: round(weeks_to_comp, 1),
        method: "session_estimated",
        lifts,
        projection_calibration: calibration,
    })
}

fn projection_factors(dots: f64) -> (f64, f64) {
    if dots <= 250.0 {
        return (0.96, 1.01);
    }
    if dots >= 450.0 {
        return (0.85, 1.05);
    }
    if dots <= 350.0 {
        let fraction = (dots - 250.0) / 100.0;
        return (0.96 - 0.06 * fraction, 1.01 + 0.02 * fraction);
    }
    let fraction = (dots - 350.0) / 100.0;
    (0.90 - 0.05 * fraction, 1.03 + 0.02 * fraction)
}

pub fn first_number(map: &Map<String, Value>, keys: &[&str]) -> f64 {
    keys.iter().find_map(|key| map.get(*key)).map_or(0.0, num)
}

#[derive(Debug, Serialize)]
pub struct Attempts {
    pub opener: f64,
    pub second: f64,
    pub third: f64,
}

#[derive(Debug, Serialize)]
pub struct AttemptPercents {
    pub opener: f64,
    pub second: f64,
    pub third: f64,
}

#[derive(Debug, Serialize)]
pub struct AttemptSelection {
    #[serde(flatten)]
    pub lifts: BTreeMap<&'static str, Attempts>,
    pub total: f64,
    pub attempt_pct_used: AttemptPercents,
}

fn to_plate(value: f64) -> f64 {
    round_even(value / 2.5) * 2.5
}

pub fn attempt_selection(
    projected: &Maxes,
    attempt_pct: Option<&Map<String, Value>>,
) -> Option<AttemptSelection> {
    if projected.is_empty() {
        return None;
    }
    let raw = attempt_pct.filter(|map| !map.is_empty());
    let pick =
        |key: &str, default: f64| raw.map_or(default, |map| map.get(key).map_or(default, num));
    let percents = AttemptPercents {
        opener: pick("opener", 0.90),
        second: pick("second", 0.955),
        third: pick("third", 1.00),
    };
    let mut lifts = BTreeMap::new();
    let mut third_total = 0.0;
    for lift in Lift::ALL {
        let Some(max) = projected.get(lift) else {
            continue;
        };
        let attempts = Attempts {
            opener: to_plate(max * percents.opener),
            second: to_plate(max * percents.second),
            third: to_plate(max * percents.third),
        };
        third_total += attempts.third;
        lifts.insert(lift.key(), attempts);
    }
    Some(AttemptSelection {
        lifts,
        total: round(third_total, 1),
        attempt_pct_used: percents,
    })
}

#[derive(Debug, Serialize)]
pub struct MultiplierSuggestion {
    pub lift: &'static str,
    pub suggested_multiplier: f64,
    pub current_multiplier: f64,
    pub difference: f64,
    pub basis: String,
    pub sample_size: usize,
}

#[derive(Debug, Serialize)]
pub struct MultiplierSuggestions {
    pub squat: Option<MultiplierSuggestion>,
    pub bench: Option<MultiplierSuggestion>,
    pub deadlift: Option<MultiplierSuggestion>,
}

struct Actual {
    date: NaiveDate,
    source: String,
    kg: [f64; 3],
}

pub fn multiplier_suggestions(
    program: &ProgramData,
    sessions: Sessions<'_>,
    max_history: &[Value],
    reference: NaiveDate,
) -> MultiplierSuggestions {
    let mut current = [1.0_f64; 3];
    for profile in &program.lift_profiles {
        if let Some(lift) = Lift::from_name(&profile.lift) {
            let value = profile.e1rm_multiplier.unwrap_or(1.0);
            if value > 0.0 {
                current[lift as usize] = value;
            }
        }
    }
    let mut actuals: Vec<Actual> = program
        .competitions
        .iter()
        .filter(|competition| competition.status == "completed")
        .filter_map(|competition| {
            let date = competition.date?;
            let results = competition.results.as_ref()?;
            Some(Actual {
                date,
                source: format!(
                    "Competition: {}",
                    competition
                        .name
                        .clone()
                        .unwrap_or_else(|| "None".to_owned())
                ),
                kg: [
                    num_of(results.get("squat_kg")),
                    num_of(results.get("bench_kg")),
                    num_of(results.get("deadlift_kg")),
                ],
            })
        })
        .collect();
    for entry in max_history.iter().filter_map(Value::as_object) {
        let Some(date) = crate::util::parse_date(&crate::util::text(entry, "date")) else {
            continue;
        };
        let context = present(entry.get("context")).map_or_else(
            || "Manual".to_owned(),
            |value| {
                value
                    .as_str()
                    .map_or_else(|| value.to_string(), str::to_owned)
            },
        );
        actuals.push(Actual {
            date,
            source: format!("Max History: {context}"),
            kg: [
                num_of(entry.get("squat_kg")),
                num_of(entry.get("bench_kg")),
                num_of(entry.get("deadlift_kg")),
            ],
        });
    }
    actuals.sort_by(|a, b| b.date.cmp(&a.date));
    let mut ratios: [Vec<f64>; 3] = Default::default();
    let mut sources: [Vec<String>; 3] = Default::default();
    for actual in actuals.iter().filter(|actual| actual.date <= reference) {
        let raw = e1rm::from_sessions(sessions, 42, actual.date);
        for lift in Lift::ALL {
            let given = actual.kg[lift as usize];
            let estimated = raw.get(lift).unwrap_or(0.0);
            if given > 0.0 && estimated > 0.0 {
                let ratio = given / estimated;
                if (0.80..=1.15).contains(&ratio) {
                    ratios[lift as usize].push(ratio);
                    sources[lift as usize].push(actual.source.clone());
                }
            }
        }
    }
    let suggest = |lift: Lift| {
        let index = lift as usize;
        if ratios[index].is_empty() {
            return None;
        }
        let clamped = round(clamp(median(&ratios[index]), 0.85, 1.10), 2);
        let mut unique = sources[index].clone();
        unique.sort();
        unique.dedup();
        let mut basis = format!("Based on {} comparison point(s) from ", ratios[index].len());
        if unique.len() > 2 {
            basis.push_str(&format!(
                "{}, {}, and {} more.",
                unique[0],
                unique[1],
                unique.len() - 2
            ));
        } else {
            basis.push_str(&unique.join(" and "));
            basis.push('.');
        }
        Some(MultiplierSuggestion {
            lift: lift.key(),
            suggested_multiplier: clamped,
            current_multiplier: current[index],
            difference: round(clamped - current[index], 2),
            basis,
            sample_size: ratios[index].len(),
        })
    };
    MultiplierSuggestions {
        squat: suggest(Lift::Squat),
        bench: suggest(Lift::Bench),
        deadlift: suggest(Lift::Deadlift),
    }
}
