use std::collections::{BTreeMap, BTreeSet};

use chrono::NaiveDate;
use serde::Serialize;

use super::{Computed, Env, Sessions, deload, e1rm};
use crate::model::{Lift, Maxes, Session};
use crate::util::round;

const MIN_WEEKS: usize = 12;
const MAX_SINGLE_WEEK_SWING: f64 = 0.25;

#[derive(Debug, Serialize)]
pub struct Landmark {
    pub mv: Option<f64>,
    pub mev: Option<f64>,
    pub mav: Option<f64>,
    pub mrv: Option<f64>,
    pub confidence: &'static str,
    pub history_weeks_used: usize,
}

#[derive(Debug, Serialize)]
pub struct Landmarks {
    pub squat: Computed<Landmark>,
    pub bench: Computed<Landmark>,
    pub deadlift: Computed<Landmark>,
}

struct Delta {
    sets: f64,
    delta: f64,
    rpe_drift: Option<f64>,
    failure_rate: Option<f64>,
}

struct Summary {
    avg_sets: f64,
    median_delta: f64,
    prob_negative: f64,
    median_rpe_drift: Option<f64>,
    median_failure_rate: Option<f64>,
    count: usize,
}

fn lacking(lift: Lift) -> Computed<Landmark> {
    Computed::insufficient(format!(
        "Need at least {MIN_WEEKS} weeks of {} data",
        lift.key()
    ))
}

fn upper_median(mut values: Vec<f64>) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    values.sort_by(f64::total_cmp);
    Some(values[values.len() / 2])
}

fn synonyms(lift: Lift) -> &'static [&'static str] {
    match lift {
        Lift::Squat => &["squat"],
        Lift::Bench => &["bench press", "bench"],
        Lift::Deadlift => &["deadlift"],
    }
}

fn is_deload_phase(session: &Session) -> bool {
    let phase_name = session
        .raw
        .get("phase")
        .and_then(|phase| phase.get("name"))
        .and_then(serde_json::Value::as_str)
        .or_else(|| {
            session
                .raw
                .get("phase_name")
                .and_then(serde_json::Value::as_str)
        })
        .unwrap_or_default()
        .to_lowercase();
    phase_name.contains("deload") || phase_name.contains("taper")
}

pub fn compute(
    _env: Env<'_>,
    sessions: Sessions<'_>,
    _maxes: &Maxes,
    _program_start: &str,
    reference: NaiveDate,
) -> Landmarks {
    let eligible: Vec<&Session> = sessions
        .iter()
        .copied()
        .filter(|session| session.completed && session.date.is_some_and(|date| date <= reference))
        .collect();
    if eligible.is_empty() {
        return Landmarks {
            squat: lacking(Lift::Squat),
            bench: lacking(Lift::Bench),
            deadlift: lacking(Lift::Deadlift),
        };
    }
    Landmarks {
        squat: lift_landmark(&eligible, Lift::Squat),
        bench: lift_landmark(&eligible, Lift::Bench),
        deadlift: lift_landmark(&eligible, Lift::Deadlift),
    }
}

fn lift_landmark(eligible: &[&Session], lift: Lift) -> Computed<Landmark> {
    let names = synonyms(lift);
    let Some(start) = eligible.iter().filter_map(|session| session.date).min() else {
        return lacking(lift);
    };
    let week_of = |session: &Session| {
        session
            .date
            .map(|date| (date - start).num_days().div_euclid(7) + 1)
    };
    let mut excluded: BTreeSet<i64> = deload::detect_by(eligible, week_of)
        .into_iter()
        .filter(|load| load.excluded())
        .map(|load| load.week)
        .collect();
    let mut by_week: BTreeMap<i64, Vec<&Session>> = BTreeMap::new();
    for session in eligible.iter().copied().filter(|session| {
        session
            .exercises
            .iter()
            .any(|exercise| names.contains(&exercise.key.as_str()))
    }) {
        if let Some(week) = week_of(session) {
            by_week.entry(week).or_default().push(session);
        }
    }
    for (week, members) in &by_week {
        if members.iter().all(|session| is_deload_phase(session)) {
            excluded.insert(*week);
        }
    }
    if by_week.is_empty() {
        return lacking(lift);
    }
    let mut weeks: BTreeMap<i64, (f64, Option<f64>)> = BTreeMap::new();
    for (week, members) in &by_week {
        if excluded.contains(week) {
            continue;
        }
        let sets: f64 = members
            .iter()
            .flat_map(|session| &session.exercises)
            .filter(|exercise| {
                names.contains(&exercise.key.as_str()) && exercise.kg > 0.0 && exercise.reps > 0.0
            })
            .map(|exercise| exercise.executed_sets())
            .sum();
        weeks.insert(*week, (sets, e1rm::window_bests(members).get(lift)));
    }
    let history_weeks = weeks.len();
    if history_weeks < MIN_WEEKS {
        return lacking(lift);
    }
    let mut records: Vec<Delta> = Vec::new();
    for (week, (sets, best)) in &weeks {
        let (Some(best), Some((_, Some(next_best))), Some(current), Some(next)) = (
            best,
            weeks.get(&(week + 1)),
            by_week.get(week),
            by_week.get(&(week + 1)),
        ) else {
            continue;
        };
        if *best <= 0.0 || (next_best - best).abs() / best > MAX_SINGLE_WEEK_SWING {
            continue;
        }
        let mut drifts = Vec::new();
        let mut failed = 0.0;
        let mut executed = 0.0;
        for next_session in next {
            for (next_index, next_exercise) in next_session.exercises.iter().enumerate() {
                if !names.contains(&next_exercise.key.as_str()) {
                    continue;
                }
                failed += next_exercise.failed_sets() as f64;
                executed += next_exercise.executed_sets();
                let Some(next_rpe) = next_session.exercise_rpe(next_index) else {
                    continue;
                };
                for session in current {
                    for (index, exercise) in session.exercises.iter().enumerate() {
                        if names.contains(&exercise.key.as_str())
                            && exercise.completed_sets() > 0.0
                            && next_exercise.completed_sets() > 0.0
                            && exercise.reps_int() == next_exercise.reps_int()
                            && exercise.kg > 0.0
                            && (exercise.kg - next_exercise.kg).abs() / exercise.kg <= 0.025
                            && let Some(rpe) = session.exercise_rpe(index)
                        {
                            drifts.push(next_rpe - rpe);
                        }
                    }
                }
            }
        }
        records.push(Delta {
            sets: *sets,
            delta: next_best - best,
            rpe_drift: upper_median(drifts),
            failure_rate: (executed > 0.0).then_some(failed / executed),
        });
    }
    if records.is_empty() {
        return lacking(lift);
    }
    let mut bins: Vec<(i64, Vec<&Delta>)> = Vec::new();
    for record in &records {
        let key = ((record.sets / 2.0).floor() * 2.0) as i64;
        match bins.iter_mut().find(|(bin, _)| *bin == key) {
            Some((_, rows)) => rows.push(record),
            None => bins.push((key, vec![record])),
        }
    }
    let mut summaries: Vec<Summary> = bins
        .iter()
        .map(|(_, rows)| {
            let count = rows.len();
            let deltas: Vec<f64> = rows.iter().map(|row| row.delta).collect();
            let median_delta = upper_median(deltas.clone()).unwrap_or(0.0);
            Summary {
                avg_sets: round(
                    rows.iter().map(|row| row.sets).sum::<f64>() / count as f64,
                    1,
                ),
                median_delta: round(median_delta, 3),
                prob_negative: deltas.iter().filter(|delta| **delta < 0.0).count() as f64
                    / deltas.len() as f64,
                median_rpe_drift: upper_median(
                    rows.iter().filter_map(|row| row.rpe_drift).collect(),
                ),
                median_failure_rate: upper_median(
                    rows.iter().filter_map(|row| row.failure_rate).collect(),
                ),
                count,
            }
        })
        .collect();
    summaries.sort_by(|a, b| a.avg_sets.total_cmp(&b.avg_sets));
    let reliable: Vec<&Summary> = summaries.iter().filter(|row| row.count >= 3).collect();
    let pool: Vec<&Summary> = if reliable.len() >= 2 {
        reliable
    } else {
        let fallback: Vec<&Summary> = summaries.iter().filter(|row| row.count >= 2).collect();
        if fallback.is_empty() {
            summaries.iter().collect()
        } else {
            fallback
        }
    };
    let mv = pool
        .iter()
        .copied()
        .find(|row| row.median_delta >= 0.0)
        .map(|row| row.avg_sets);
    let mev = pool
        .iter()
        .copied()
        .find(|row| row.median_delta > 0.0)
        .map(|row| row.avg_sets);
    let mav = pool
        .iter()
        .copied()
        .filter(|row| row.median_delta > 0.0)
        .fold(None::<&Summary>, |best, row| match best {
            Some(best) if best.median_delta >= row.median_delta => Some(best),
            _ => Some(row),
        })
        .map(|row| row.avg_sets);
    let mrv = mav.or(mev).and_then(|productive| {
        summaries
            .iter()
            .find(|row| {
                row.avg_sets > productive
                    && row.count >= 3
                    && (row.prob_negative >= 0.60
                        || row.median_failure_rate.is_some_and(|rate| rate >= 0.10)
                        || (row.median_delta < 0.0
                            && row.median_rpe_drift.is_some_and(|drift| drift >= 0.5)))
            })
            .map(|row| row.avg_sets)
    });
    Computed::Ready(Landmark {
        mv: mv.map(|value| round(value, 1)),
        mev: mev.map(|value| round(value, 1)),
        mav: mav.map(|value| round(value, 1)),
        mrv: mrv.map(|value| round(value, 1)),
        confidence: if history_weeks <= 17 {
            "low"
        } else if history_weeks <= 25 {
            "medium"
        } else {
            "high"
        },
        history_weeks_used: history_weeks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;
    use serde_json::json;

    #[test]
    fn landmark_uses_lift_specific_history_across_block_week_resets() {
        let start = NaiveDate::from_ymd_opt(2025, 1, 1).unwrap();
        let sessions: Vec<Session> = (0..18)
            .map(|week| {
                Session::from_value(json!({
                    "date": (start + Duration::days(week * 7)).to_string(),
                    "week_number": week % 4 + 1,
                    "completed": true,
                    "exercises": [
                        {"name": "bench press", "kg": 80.0 + week as f64, "reps": 5, "sets": 3, "rpe": 8},
                        {"name": "squat", "kg": 200.0 - week as f64 * 4.0, "reps": 5, "sets": 4, "rpe": 8}
                    ]
                }))
            })
            .collect();
        let refs: Vec<&Session> = sessions.iter().collect();
        let result = lift_landmark(&refs, Lift::Bench).into_ready().unwrap();
        assert_eq!(result.history_weeks_used, 18);
        assert_eq!(result.mv, Some(3.0));
        assert_eq!(result.mev, Some(3.0));
        assert_eq!(result.mrv, None);
    }
}
