use chrono::NaiveDate;
use pl_analytics::calc::e1rm::{p90_baseline, session_bests};
use pl_analytics::constants::RpeTable;
use pl_analytics::model::{Lift, Session};
use serde_json::json;

#[test]
fn set_rpe_precedence_excludes_failures_and_preserves_warmups() {
    let mut session = Session::from_value(json!({
        "date": "2026-11-20",
        "completed": true,
        "session_rpe": 8,
        "exercises": [{
            "name": "Squat",
            "sets": 4,
            "reps": 1,
            "kg": 80,
            "sets_data": [
                {"kg": 80, "reps": 1},
                {"kg": 100, "reps": 1},
                {"kg": 110, "reps": 1, "rpe": 9},
                {"kg": 140, "reps": 1, "rpe": 10}
            ],
            "set_statuses": ["completed", "completed", "completed", "failed"]
        }, {
            "name": "Bench Press",
            "sets": 2,
            "reps": 1,
            "kg": 100,
            "sets_data": [{"kg": 90}, {"kg": 100}],
            "set_statuses": ["completed", "completed"]
        }]
    }));
    let squat = session_bests(&session).get(Lift::Squat).unwrap();
    assert!((squat - 110.0 / 0.955).abs() < 1e-8);
    let bench = session_bests(&session).get(Lift::Bench).unwrap();
    assert!((bench - 100.0 / 0.922).abs() < 1e-8);
    session.rpe_table = RpeTable::Helms;
    let helms = session_bests(&session).get(Lift::Squat).unwrap();
    assert!((helms - 110.0 / 0.95).abs() < 1e-8);
}

#[test]
fn baseline_uses_one_best_per_lift_per_session() {
    let sessions: Vec<Session> = [80, 90, 100]
        .into_iter()
        .enumerate()
        .map(|(index, weight)| {
            Session::from_value(json!({
                "date": format!("2026-11-{}", 10 + index),
                "completed": true,
                "exercises": [{"name": "Bench Press", "sets": 2, "reps": 1,
                    "kg": weight, "sets_data": [{"kg": 20}, {"kg": weight}],
                    "set_statuses": ["completed", "completed"]}]
            }))
        })
        .collect();
    let references: Vec<&Session> = sessions.iter().collect();
    let reference = NaiveDate::from_ymd_opt(2026, 11, 20).unwrap();
    let baseline = p90_baseline(&references, 42, reference);
    assert_eq!(baseline.get(Lift::Bench), Some(100.0));
}
