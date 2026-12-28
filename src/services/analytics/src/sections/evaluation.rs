use std::collections::BTreeMap;

use serde_json::{Value, json};

use super::Context;
use crate::calc::intensity::{Counts, buckets};
use crate::calc::{Dims, fatigue, inol, muscle_volume};
use crate::model::{Exercise, Lift, Session};
use crate::util::{num_of, round};

const FORMULAS: &str = include_str!("evaluation_formulas.txt");

fn positive(value: Option<&Value>) -> Option<f64> {
    let value = num_of(value);
    (value.is_finite() && value > 0.0).then_some(value)
}

#[derive(Clone, Copy)]
struct Baseline {
    current: Option<f64>,
    gym: Option<f64>,
    competition: Option<f64>,
}

impl Baseline {
    fn goal(self) -> Option<f64> {
        self.gym.or(self.competition)
    }

    fn projected(self, fraction: f64) -> Option<f64> {
        self.current
            .map(|current| current + (self.goal().unwrap_or(current) - current).max(0.0) * fraction)
    }

    fn delta_pct(self) -> Option<f64> {
        Some((self.goal()? / self.current? - 1.0) * 100.0)
    }

    fn priority(self) -> &'static str {
        match self.delta_pct() {
            None => "unknown",
            Some(delta) if round(delta, 4) >= 6.0 => "aggressive_progression",
            Some(delta) if round(delta, 4) <= 1.5 => "maintenance",
            Some(_) => "moderate_progression",
        }
    }

    fn intensity(self, kg: f64, fraction: f64) -> Value {
        let percent = |max: Option<f64>| max.map(|max| round(100.0 * kg / max, 1));
        json!({
            "kg": kg,
            "pct_of_current_max": percent(self.current),
            "pct_of_goal_max": percent(self.goal()),
            "pct_of_ramped_e1rm": percent(self.projected(fraction)),
            "ramped_e1rm_kg": self.projected(fraction).map(|max| round(max, 2)),
        })
    }
}

#[derive(Default)]
struct Week {
    inol: BTreeMap<&'static str, (f64, f64)>,
    intensity: BTreeMap<&'static str, Counts>,
    muscles: BTreeMap<String, f64>,
    fatigue: Dims,
    weighted_sets: f64,
}

fn breakdown(weeks: BTreeMap<i64, Week>, total_sets: &BTreeMap<i64, f64>) -> Value {
    let mut inol = BTreeMap::new();
    let mut ri_distribution = BTreeMap::new();
    let mut muscle_volume = BTreeMap::new();
    let mut fatigue_dimensions = BTreeMap::new();
    let mut specificity_ratio = BTreeMap::new();
    for (week, row) in weeks {
        inol.insert(
            week,
            row.inol
                .into_iter()
                .map(|(lift, (raw, adjusted))| {
                    (
                        lift,
                        json!({"raw": round(raw, 2), "stimulus_adjusted": round(adjusted, 2)}),
                    )
                })
                .collect::<BTreeMap<_, _>>(),
        );
        ri_distribution.insert(
            week,
            row.intensity
                .into_iter()
                .map(|(lift, counts)| (lift, buckets(counts, counts.total())))
                .collect::<BTreeMap<_, _>>(),
        );
        muscle_volume.insert(
            week,
            row.muscles
                .into_iter()
                .map(|(muscle, sets)| (muscle, round(sets, 2)))
                .collect::<BTreeMap<_, _>>(),
        );
        fatigue_dimensions.insert(week, row.fatigue.map(|value| round(value, 1)));
        specificity_ratio.insert(week, round(row.weighted_sets / total_sets[&week], 3));
    }
    json!({
        "inol": inol, "ri_distribution": ri_distribution, "muscle_volume": muscle_volume,
        "fatigue_dimensions": fatigue_dimensions, "specificity_ratio": specificity_ratio,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calc::Env;
    use crate::model::{Glossary, ProgramData};
    use crate::sections::{Params, compute_with_evaluation};
    use crate::util::parse_date;

    #[test]
    fn weekly_evaluation_attributes_variations_and_ground_peaks_in_targets() {
        let raw = json!({
            "meta": {"program_start": "2026-01-05", "target_squat_kg": 212.5, "target_bench_kg": 103, "target_dl_kg": 235},
            "current_maxes": {"squat": 210, "bench": 100, "deadlift": 220},
            "competitions": [{"start_date": "2026-05-10", "status": "confirmed",
                "targets": {"bench_kg": 105}, "attempt_selection": {"bench": [92.5, 100, 105]}}],
            "lift_profiles": [{"lift": "bench", "stimulus_coefficient": 1.2, "volume_tolerance": "high", "weekly_frequency": "5_plus"}]
        });
        let first = Session::from_value(json!({
            "date": "2026-01-05", "week_number": 1, "completed": true, "exercises": [
                {"name": "Bench Press", "sets": 3, "reps": 5, "kg": 75},
                {"name": "Deadlift", "sets": 1, "reps": 2, "kg": 200}
            ]
        }));
        let saturday = Session::from_value(json!({
            "date": "2026-01-10", "week_number": 1, "completed": true, "exercises": [
                {"name": "Spoto Press", "sets": 3, "reps": 5, "kg": 68, "rpe": 8},
                {"name": "Rack Pull", "sets": 1, "reps": 2, "kg": 250, "rpe": 8}
            ]
        }));
        let peak = Session::from_value(json!({
            "date": "2026-04-20", "week_number": 16, "completed": true, "exercises": [
                {"name": "Deadlift", "sets": 1, "reps": 1, "kg": 232.5, "rpe_target": 8}
            ],
            "planned_exercises": [{"name": "Deadlift", "kg": 232.5}]
        }));
        let glossary = Glossary::from_values(&[
            json!({"name": "Bench Press", "primary_muscles": ["chest"]}),
            json!({"name": "Spoto Press", "primary_muscles": ["chest"], "equipment": "barbell", "lift_transfer": {"bench": 0.15, "source": "rule"}}),
            json!({"name": "Deadlift", "fatigue_profile": {"axial": 1.0, "neural": 0.5, "peripheral": 0.5, "systemic": 0.5}}),
            json!({"name": "Rack Pull", "lift_transfer": {"deadlift": 0.75},
                "fatigue_profile": {"axial": 0.2, "neural": 0.3, "peripheral": 0.5, "systemic": 0.3}}),
        ]);
        let program = ProgramData::from_value(&raw, vec![first, saturday, peak]);
        let env = Env {
            today: parse_date("2026-04-20").unwrap(),
            glossary: &glossary,
        };
        let params = Params {
            week_start: Some(1),
            week_end: Some(16),
            ..Params::default()
        };
        let report = compute_with_evaluation(env, &program, &params, None).unwrap();
        let evidence = &report["evaluation"];
        let comp = &evidence["comp_only"];
        let combined = &evidence["comp_plus_variations"];
        let expected_comp = inol::set_inol(75.0, 100.0, 5, 3.0);
        let spoto_pct = program.rpe_table().percent(5, 8.0).unwrap();
        let expected_combined = expected_comp + inol::set_inol(spoto_pct, 1.0, 5, 3.0) * 0.85;
        assert_eq!(comp["inol"]["1"]["bench"]["raw"], round(expected_comp, 2));
        assert_eq!(
            combined["inol"]["1"]["bench"]["raw"],
            round(expected_combined, 2)
        );
        assert_eq!(
            combined["inol"]["1"]["bench"]["stimulus_adjusted"],
            round(expected_combined * 1.2, 2)
        );
        assert_eq!(comp["muscle_volume"]["1"]["chest"], 3.0);
        assert_eq!(combined["muscle_volume"]["1"]["chest"], 6.0);
        let rack_axial = 0.2 * 250_f64.powf(1.30) * 2.0;
        let spoto_axial = 0.3 * 68_f64.powf(1.30) * 5.0 * 3.0;
        let comp_axial = comp["fatigue_dimensions"]["1"]["axial"].as_f64().unwrap();
        let combined_axial = combined["fatigue_dimensions"]["1"]["axial"]
            .as_f64()
            .unwrap();
        assert!((combined_axial - comp_axial - rack_axial - spoto_axial).abs() < 0.2);
        assert_eq!(
            evidence["glossary_metadata"]["rack pull"]["partial_rom"],
            true
        );
        assert_eq!(
            evidence["glossary_metadata"]["spoto press"]["equipment"],
            "barbell"
        );
        assert_eq!(evidence["base_inol_thresholds"]["bench"]["low"], 1.5);
        assert_eq!(
            evidence["lift_goals"]["squat"]["priority_tier"],
            "maintenance"
        );
        assert_eq!(
            evidence["lift_goals"]["bench"]["priority_tier"],
            "moderate_progression"
        );
        assert_eq!(
            evidence["lift_goals"]["bench"]["competition_target_kg"],
            105.0
        );
        assert_eq!(
            evidence["lift_goals"]["deadlift"]["priority_tier"],
            "aggressive_progression"
        );
        let top = &evidence["top_set_intensity_by_week"]["16"]["deadlift"];
        assert_eq!(top["pct_of_current_max"], 105.7);
        assert_eq!(top["pct_of_goal_max"], 98.9);
        assert_eq!(top["pct_of_ramped_e1rm"], 98.9);
        assert_eq!(
            evidence["planned_top_set_intensity_by_week"]["16"]["deadlift"],
            *top
        );
        assert_eq!(
            comp["ri_distribution"]["16"]["deadlift"]["heavy"]["count"],
            1
        );
        assert!(
            evidence["formula_definitions"]
                .as_str()
                .unwrap()
                .contains("0.995")
        );
        let future = Session::from_value(json!({
            "date": "2026-05-04", "week_number": 18,
            "planned_exercises": [{"name": "Deadlift", "kg": 232.5, "set_plan": [{"kg": 235, "rpe_target": 8}]}]
        }));
        let mut plan: Vec<_> = program.sessions.iter().collect();
        plan.push(&future);
        let report = compute_with_evaluation(env, &program, &params, Some(&plan)).unwrap();
        let evidence = &report["evaluation"];
        assert_eq!(
            evidence["planned_top_set_intensity_by_week"]["18"]["deadlift"]["pct_of_ramped_e1rm"],
            100.0
        );
        assert!(evidence["top_set_intensity_by_week"]["18"].is_null());
    }
}

fn variation_intensity(
    context: &Context<'_>,
    exercise: &Exercise,
    session: &Session,
    index: usize,
    parent_max: Option<f64>,
    transfer: f64,
) -> Option<f64> {
    let reps = exercise.reps_int();
    let kg = exercise.kg;
    let rpe = session.exercise_rpe(index);
    let glossary = context.env.glossary;
    if let Some(max) = glossary.entry(&exercise.key).and_then(|entry| entry.e1rm) {
        return Some(kg / max);
    }
    if let Some(intensity) = rpe.and_then(|rpe| session.rpe_table.percent(reps, rpe)) {
        return Some(intensity);
    }
    if let Some(max) = parent_max.map(|max| max * transfer).filter(|max| kg < *max) {
        return Some(kg / max);
    }
    Some(fatigue::resolve_intensity(
        context.env,
        &exercise.key,
        kg,
        reps,
        None,
        &context.maxes,
    ))
}

pub(super) fn build(context: &Context<'_>, planned_sessions: &[&Session]) -> Value {
    let program = context.program;
    let meet = program
        .competitions
        .iter()
        .filter(|meet| !matches!(meet.status.as_str(), "skipped" | "cancelled"))
        .filter(|meet| {
            meet.results.is_none() && meet.date.is_some_and(|date| date >= context.env.today)
        })
        .filter(|meet| {
            meet.raw.get("targets").is_some_and(Value::is_object)
                || meet
                    .raw
                    .get("attempt_selection")
                    .is_some_and(Value::is_object)
        })
        .min_by_key(|meet| meet.date);
    let baselines: BTreeMap<_, _> = Lift::ALL
        .into_iter()
        .map(|lift| {
            let key = lift.key();
            let (gym, comp) = match lift {
                Lift::Squat => ("target_squat_kg", "squat_kg"),
                Lift::Bench => ("target_bench_kg", "bench_kg"),
                Lift::Deadlift => ("target_dl_kg", "deadlift_kg"),
            };
            let stored_max = |raw: Option<&Value>| positive(raw.and_then(|value| value.get(key)));
            let baseline = Baseline {
                current: stored_max(program.root.get("current_maxes"))
                    .or_else(|| stored_max(program.meta.get("manual_maxes")))
                    .or_else(|| context.maxes.get(lift)),
                gym: positive(program.meta.get(gym)),
                competition: positive(
                    meet.and_then(|meet| meet.raw.get("targets"))
                        .and_then(|targets| targets.get(comp)),
                ),
            };
            (key, baseline)
        })
        .collect();
    let first = planned_sessions
        .iter()
        .filter_map(|session| session.week(&context.program_start))
        .filter(|week| *week > 0)
        .min()
        .unwrap_or(1);
    let last = planned_sessions
        .iter()
        .filter_map(|session| session.week(&context.program_start))
        .max()
        .unwrap_or(first);
    let fraction = |week: i64| {
        (week - first).clamp(0, (last - first).max(0)) as f64 / (last - first).max(1) as f64
    };
    let glossary = context.env.glossary;
    let mut metadata = BTreeMap::new();
    let mut total_sets = BTreeMap::new();
    let mut comp = BTreeMap::<i64, Week>::new();
    let mut combined = BTreeMap::<i64, Week>::new();
    let mut tops = BTreeMap::<i64, BTreeMap<&str, f64>>::new();
    let mut planned_tops = BTreeMap::<i64, BTreeMap<&str, f64>>::new();
    for session in planned_sessions {
        let Some(week) = session.week(&context.program_start) else {
            continue;
        };
        for exercise in session.planned_exercises() {
            if crate::model::non_strength_exercise(exercise) {
                continue;
            }
            let key = crate::util::normalize_name(
                exercise
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or_default(),
            );
            let kg = exercise
                .get("set_plan")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|set| positive(set.get("kg")))
                .chain(positive(exercise.get("kg")))
                .reduce(f64::max);
            if let (Some(lift), Some(kg)) = (Lift::from_name(&key), kg) {
                let top = planned_tops
                    .entry(week)
                    .or_default()
                    .entry(lift.key())
                    .or_default();
                *top = top.max(kg);
            }
        }
    }
    for session in &context.completed_in_window {
        let Some(week) = session.week(&context.program_start) else {
            continue;
        };
        for (index, exercise) in session.exercises.iter().enumerate() {
            let sets = exercise.executed_sets();
            if sets <= 0.0 {
                continue;
            }
            *total_sets.entry(week).or_insert(0.0) += sets;
            let entry = glossary.entry(&exercise.key);
            let parent = glossary.evaluation_lift(&exercise.key);
            let canonical = Lift::from_name(&exercise.key);
            let profile = fatigue::profile_for(context.env, &exercise.key);
            metadata.entry(&exercise.key).or_insert_with(|| json!({
                "category": entry.map(|entry| &entry.category),
                "equipment": entry.map(|entry| &entry.equipment),
                "primary_muscles": entry.map(|entry| &entry.primary_muscles),
                "secondary_muscles": entry.map(|entry| &entry.secondary_muscles),
                "tertiary_muscles": entry.map(|entry| &entry.tertiary_muscles),
                "fatigue_profile": profile,
                "fatigue_profile_source": entry.filter(|entry| entry.profile.is_some()).map_or("default", |entry| entry.fatigue_profile_source.as_str()),
                "lift_transfer": glossary.transfer(&exercise.key),
                "parent_lift": parent.map(|(lift, _)| lift.key()),
                "specificity_weight": parent.map(|(_, weight)| weight),
                "partial_rom": canonical.is_none() && ["rack pull", "ack pull", "block pull", "halting", "haltin", "board press", "pin press", "half squat"].iter().any(|pattern| exercise.key.contains(pattern)),
            }));
            let comp_week = comp.entry(week).or_default();
            let combined_week = combined.entry(week).or_default();
            let Some((lift, transfer)) = parent else {
                continue;
            };
            let key = lift.key();
            let reps = exercise.reps_int();
            let kg = exercise.kg;
            let valid_load = kg > 0.0 && reps > 0;
            let maximum = baselines[key].projected(fraction(week));
            let intensity = if !valid_load {
                None
            } else if canonical.is_some() {
                maximum.map(|max| kg / max)
            } else {
                variation_intensity(context, exercise, session, index, maximum, transfer)
            };
            if valid_load && canonical.is_some() && exercise.completed_sets() > 0.0 {
                let top = tops.entry(week).or_default().entry(key).or_default();
                *top = top.max(kg);
            }
            for (row, weight) in std::iter::once((combined_week, transfer))
                .chain(canonical.map(|_| (comp_week, 1.0)))
            {
                row.weighted_sets += sets * weight;
                if let Some(entry) = entry {
                    for (muscles, tier) in muscle_volume::tiers(entry) {
                        for muscle in muscles {
                            *row.muscles.entry(muscle.clone()).or_default() += sets * tier;
                        }
                    }
                }
                if valid_load {
                    let ri = intensity.unwrap_or_else(|| {
                        fatigue::resolve_intensity(
                            context.env,
                            &exercise.key,
                            kg,
                            reps,
                            session.exercise_rpe(index),
                            &context.maxes,
                        )
                    });
                    row.fatigue.add(
                        fatigue::per_set(
                            kg,
                            reps,
                            profile,
                            ri.min(1.0),
                            session.exercise_rpe(index),
                        ),
                        sets,
                    );
                }
                if let Some(ri) = intensity.filter(|ri| *ri > 0.0) {
                    let raw = inol::set_inol(ri, 1.0, reps, exercise.completed_sets()) * weight;
                    let value = row.inol.entry(key).or_default();
                    value.0 += raw;
                    value.1 += raw * inol::stimulus_coefficient(&program.lift_profiles, lift).value;
                    if exercise.sets_int() > 0 {
                        row.intensity
                            .entry(key)
                            .or_default()
                            .add(ri, exercise.sets_int());
                    }
                }
            }
        }
    }
    let convert_tops = |tops: BTreeMap<i64, BTreeMap<&str, f64>>| {
        tops.into_iter()
            .map(|(week, lifts)| {
                (
                    week,
                    lifts
                        .into_iter()
                        .map(|(lift, kg)| {
                            (
                                lift.to_owned(),
                                baselines[lift].intensity(kg, fraction(week)),
                            )
                        })
                        .collect::<BTreeMap<_, _>>(),
                )
            })
            .collect::<BTreeMap<_, _>>()
    };
    let goals = baselines
        .iter()
        .map(|(lift, baseline)| {
            (
                *lift,
                json!({
                    "current_max_kg": baseline.current,
                    "goal_max_kg": baseline.goal(),
                    "gym_target_kg": baseline.gym,
                    "competition_target_kg": baseline.competition,
                    "delta_pct": baseline.delta_pct().map(|delta| round(delta, 2)),
                    "priority_tier": baseline.priority(),
                }),
            )
        })
        .collect::<BTreeMap<_, _>>();
    let floors = Lift::ALL
        .into_iter()
        .map(|lift| (lift.key(), inol::thresholds(&program.lift_profiles, lift)))
        .collect::<BTreeMap<_, _>>();
    json!({
        "formula_definitions": FORMULAS,
        "lift_goals": goals,
        "competition_attempt_targets": meet.and_then(|meet| meet.raw.get("attempt_selection")),
        "glossary_metadata": metadata,
        "comp_only": breakdown(comp, &total_sets),
        "comp_plus_variations": breakdown(combined, &total_sets),
        "top_set_intensity_by_week": convert_tops(tops),
        "planned_top_set_intensity_by_week": convert_tops(planned_tops),
        "base_inol_thresholds": floors,
    })
}
