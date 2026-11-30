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

#[test]
fn rpe_table_handles_deload_rpe_five_and_weekly_grouping_keeps_full_week_together() {
    use pl_analytics::calc::Env;
    use pl_analytics::model::{Glossary, ProgramData};
    use pl_analytics::sections::{self, Params};

    let at_6 = RpeTable::Rts.percent(5, 6.0).unwrap();
    let at_55 = RpeTable::Rts.percent(5, 5.5).unwrap();
    let at_5 = RpeTable::Rts.percent(5, 5.0).unwrap();
    assert!(at_5 < at_55 && at_55 < at_6);

    let sessions = vec![
        Session::from_value(json!({
            "date": "2026-11-23",
            "week_number": 7,
            "block": "current",
            "completed": true,
            "exercises": [{"name": "Deadlift", "sets": 1, "reps": 5, "kg": 156.5, "rpe": 7.5}]
        })),
        Session::from_value(json!({
            "date": "2026-11-26",
            "week_number": 7,
            "block": "current",
            "completed": true,
            "exercises": [{"name": "Bench Press", "sets": 1, "reps": 5, "kg": 93.0, "rpe": 8.5}]
        })),
        Session::from_value(json!({
            "date": "2026-11-27",
            "week_number": 7,
            "block": "current",
            "completed": true,
            "exercises": [{"name": "Squat", "sets": 1, "reps": 5, "kg": 147.4, "rpe": 8.0}]
        })),
    ];
    let program = ProgramData::from_value(
        &json!({"meta": {"program_start": "2026-10-06", "current_body_weight_kg": 78.0, "sex": "male"}}),
        sessions,
    );
    let glossary = Glossary::default();
    let env = Env {
        today: NaiveDate::from_ymd_opt(2026, 11, 29).unwrap(),
        glossary: &glossary,
    };
    let params = Params {
        weeks: 7,
        block: Some("current".to_owned()),
        window_start: Some("2026-10-06".to_owned()),
        window_end: Some("2026-11-29".to_owned()),
        ref_date: Some("2026-11-29".to_owned()),
        week_start: Some(1),
        week_end: Some(7),
        ..Params::default()
    };
    let overview = sections::compute(env, &program, "overview", &params).unwrap();
    let weekly = overview["e1rm"]["weekly"].as_array().unwrap();
    assert_eq!(weekly.len(), 1);
    assert_eq!(weekly[0]["week"], 7);
    assert_eq!(weekly[0]["date"], "2026-11-27");
    assert!(weekly[0]["squat"].is_number());
    assert!(weekly[0]["bench"].is_number());
    assert!(weekly[0]["deadlift"].is_number());
}

#[test]
fn display_e1rm_prior_and_estimated_dots_fill_missing_lifts_from_recent_history() {
    use pl_analytics::calc::Env;
    use pl_analytics::model::{Glossary, ProgramData};
    use pl_analytics::sections::{self, Params};

    let history = vec![
        Session::from_value(json!({
            "date": "2026-06-27",
            "week_number": 20,
            "block": "stale-block",
            "completed": true,
            "exercises": [
                {"name": "Deadlift", "sets": 1, "reps": 1, "kg": 240.0, "rpe": 10.0}
            ]
        })),
        Session::from_value(json!({
            "date": "2026-10-01",
            "week_number": 1,
            "block": "prior-block",
            "completed": true,
            "exercises": [
                {"name": "Squat", "sets": 1, "reps": 1, "kg": 180.0, "rpe": 10.0},
                {"name": "Bench Press", "sets": 1, "reps": 1, "kg": 115.0, "rpe": 10.0}
            ]
        })),
        Session::from_value(json!({
            "date": "2026-10-03",
            "week_number": 1,
            "block": "prior-block",
            "completed": true,
            "exercises": [
                {"name": "Squat", "sets": 1, "reps": 1, "kg": 150.0, "rpe": 10.0}
            ]
        })),
        Session::from_value(json!({
            "date": "2026-10-10",
            "week_number": 1,
            "block": "current",
            "completed": true,
            "exercises": [
                {"name": "Deadlift", "sets": 1, "reps": 1, "kg": 200.0, "rpe": 10.0}
            ]
        })),
        Session::from_value(json!({
            "date": "2026-10-15",
            "week_number": 2,
            "block": "current",
            "completed": true,
            "exercises": [
                {"name": "Squat", "sets": 1, "reps": 1, "kg": 175.0, "rpe": 10.0},
                {"name": "Bench Press", "sets": 1, "reps": 1, "kg": 117.5, "rpe": 10.0}
            ]
        })),
    ];
    let current_sessions: Vec<Session> = history[3..]
        .iter()
        .map(|session| Session::from_value(session.raw.clone()))
        .collect();
    let program = ProgramData::from_value(
        &json!({"meta": {"program_start": "2026-10-06", "current_body_weight_kg": 80.0, "sex": "male"}}),
        current_sessions,
    )
    .with_history(history);
    let glossary = Glossary::default();
    let env = Env {
        today: NaiveDate::from_ymd_opt(2026, 10, 20).unwrap(),
        glossary: &glossary,
    };
    let params = Params {
        weeks: 2,
        block: Some("current".to_owned()),
        window_start: Some("2026-10-06".to_owned()),
        window_end: Some("2026-10-20".to_owned()),
        ref_date: Some("2026-10-20".to_owned()),
        week_start: Some(1),
        week_end: Some(2),
        ..Params::default()
    };
    let overview = sections::compute(env, &program, "overview", &params).unwrap();
    assert_eq!(overview["e1rm"]["prior"]["squat"], 180.0);
    assert_eq!(overview["e1rm"]["prior"]["bench"], 115.0);
    assert!(overview["e1rm"]["prior"]["deadlift"].is_null());
    assert!(overview["estimated_dots"].as_f64().unwrap() > 300.0);
}
