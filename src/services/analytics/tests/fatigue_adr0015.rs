use chrono::{Duration, NaiveDate};
use pl_analytics::calc::Env;
use pl_analytics::calc::fatigue::{FatigueWindow, fatigue_index, reservoir_series};
use pl_analytics::calc::inol::{self, InolInput};
use pl_analytics::calc::projection::{calibration, meet_projection};
use pl_analytics::calc::readiness;
use pl_analytics::model::{Competition, Glossary, Lift, LiftProfile, Maxes, ProgramData, Session};
use serde_json::json;

#[test]
fn recovery_override_changes_only_its_lift_reservoir() {
    let glossary = Glossary::default();
    let today = NaiveDate::from_ymd_opt(2026, 11, 9).unwrap();
    let env = Env {
        today,
        glossary: &glossary,
    };
    let squat = Session::from_value(json!({"date": "2026-11-02", "completed": true,
        "exercises": [{"name": "Squat", "sets": 1, "kg": 100, "reps": 3}]}));
    let bench = Session::from_value(json!({"date": "2026-11-02", "completed": true,
        "exercises": [{"name": "Bench", "sets": 1, "kg": 100, "reps": 3}]}));
    let maxes = Maxes::default();
    let profile =
        LiftProfile::from_value(&json!({"lift": "squat", "recovery_half_life_days": 14})).unwrap();
    let result = |session: &Session, profiles: &[LiftProfile]| {
        reservoir_series(env, &[session], "2026-11-02", &maxes, today, profiles)
            .last()
            .unwrap()
            .dims
            .axial
    };
    let profiles = [profile];
    assert!(result(&squat, &profiles) > result(&squat, &[]));
    assert!((result(&bench, &profiles) - result(&bench, &[])).abs() < 1e-8);
}

#[test]
fn fatigue_keeps_reset_block_week_numbers_in_separate_calendar_weeks() {
    let glossary = Glossary::default();
    let today = NaiveDate::from_ymd_opt(2026, 11, 23).unwrap();
    let env = Env {
        today,
        glossary: &glossary,
    };
    let old = Session::from_value(json!({"date": "2026-11-02", "week_number": 1,
        "completed": true, "session_rpe": 10,
        "exercises": [{"name": "Squat", "sets": 1, "kg": 100, "reps": 3,
            "set_statuses": ["failed"]}]}));
    let current = Session::from_value(json!({"date": "2026-11-23", "week_number": 1,
        "completed": true, "session_rpe": 6,
        "exercises": [{"name": "Squat", "sets": 1, "kg": 100, "reps": 3,
            "set_statuses": ["completed"]}]}));
    let fatigue = fatigue_index(
        env,
        &[&old, &current],
        FatigueWindow {
            days: 7,
            reference: Some(today),
            start: Some("2026-11-23"),
            end: Some("2026-11-23"),
            ..Default::default()
        },
        &Maxes::default(),
        "2026-11-23",
    )
    .into_ready()
    .unwrap();
    assert_eq!(fatigue.components.failed_compound_ratio, 0.0);
    assert_eq!(fatigue.components.rpe_stress, 0.0);
    assert!(fatigue.components.fatigue_context_weeks_used > 0);
}

#[test]
fn inol_applies_leverage_once_and_suppresses_low_stimulus_under_strain() {
    let glossary = Glossary::default();
    let today = NaiveDate::from_ymd_opt(2026, 11, 29).unwrap();
    let mut maxes = Maxes::default();
    maxes.set(Lift::Squat, 200.0);
    let profile = LiftProfile::from_value(&json!({
        "lift": "squat",
        "stimulus_coefficient": 1.25,
        "volume_tolerance": "high",
        "options": {"weekly_frequency": "3_4"}
    }))
    .unwrap();
    let sessions: Vec<Session> = [
        ("2026-11-02", 1, 160.0, vec!["completed", "completed"]),
        ("2026-11-09", 2, 160.0, vec!["completed", "completed"]),
        ("2026-11-16", 3, 160.0, vec!["completed", "completed"]),
        ("2026-11-23", 4, 160.0, vec!["completed", "failed"]),
    ]
    .into_iter()
    .map(|(date, week, kg, statuses)| {
        Session::from_value(json!({
            "date": date,
            "week_number": week,
            "completed": true,
            "exercises": [{
                "name": "Squat",
                "sets": statuses.len(),
                "reps": 3,
                "kg": kg,
                "set_statuses": statuses
            }]
        }))
    })
    .collect();
    let all: Vec<&Session> = sessions.iter().collect();
    let latest = vec![all[3]];
    let result = inol::compute(InolInput {
        glossary: &glossary,
        sessions: &latest,
        history: &all,
        seed: &all,
        program_start: "2026-11-02",
        maxes: &maxes,
        profiles: &[profile],
        phases: &[],
        selected_weeks: 4,
        reference: Some(today),
        today,
    })
    .into_ready()
    .unwrap();
    let squat = result.lifts.get(Lift::Squat).unwrap();
    assert!((squat.adjusted - squat.raw * 1.25).abs() <= 0.02);
    let bounds = result.thresholds.get(Lift::Squat).unwrap();
    assert_eq!(bounds.low, 1.4);
    assert!(squat.adjusted < bounds.low);
    assert_eq!(bounds.high, 4.43);
    assert_eq!(
        result.personal_ceiling_status.get(Lift::Squat),
        Some(&"insufficient_evidence")
    );
    assert_eq!(result.recovery_strain.get(Lift::Squat), Some(&true));
    assert!(!result.flags.contains(&"low_stimulus_squat".to_owned()));
}

#[test]
fn readiness_reweights_missing_external_and_avoids_cross_lift_crash() {
    let glossary = Glossary::default();
    let today = NaiveDate::from_ymd_opt(2026, 11, 20).unwrap();
    let env = Env {
        today,
        glossary: &glossary,
    };
    let sessions: Vec<Session> = vec![
        Session::from_value(json!({
            "date": "2026-11-10",
            "completed": true,
            "session_rpe": 7.5,
            "exercises": [{"name": "Squat", "sets": 1, "reps": 1, "kg": 200.0, "rpe": 10}]
        })),
        Session::from_value(json!({
            "date": "2026-11-12",
            "completed": true,
            "session_rpe": 7.5,
            "exercises": [{"name": "Bench Press", "sets": 1, "reps": 1, "kg": 100.0, "rpe": 10}]
        })),
        Session::from_value(json!({
            "date": "2026-11-17",
            "completed": true,
            "session_rpe": 7.5,
            "exercises": [{"name": "Squat", "sets": 1, "reps": 1, "kg": 205.0, "rpe": 10}]
        })),
        Session::from_value(json!({
            "date": "2026-11-19",
            "completed": true,
            "session_rpe": 7.5,
            "exercises": [{"name": "Bench Press", "sets": 1, "reps": 1, "kg": 102.5, "rpe": 10}]
        })),
    ];
    let refs: Vec<&Session> = sessions.iter().collect();
    let program = ProgramData::empty();
    let score = readiness::compute(env, &refs, program, "2026-11-10", Some(today), Some(7.5));
    assert_eq!(score.components.wellness, None);
    assert_eq!(score.components.bw_deviation, None);
    assert_eq!(score.components.performance_trend, Some(0.0));
    assert_eq!(score.external_readiness_confidence, 0.0);
    assert_eq!(score.score, score.training_score);
}

#[test]
fn projection_short_horizon_and_calibration_exclusion() {
    let reference = NaiveDate::from_ymd_opt(2026, 11, 20).unwrap();
    let comps = vec![
        Competition::from_value(json!({
            "date": "2026-06-01",
            "status": "completed",
            "results": {"prr": {"total": 1.00}}
        })),
        Competition::from_value(json!({
            "date": "2026-08-01",
            "status": "completed",
            "results": {"prr": {"total": 1.02}}
        })),
        Competition::from_value(json!({
            "date": "2026-10-01",
            "status": "completed",
            "exclude_from_calibration": true,
            "results": {"prr": {"total": 0.70}}
        })),
    ];
    let cal = calibration(&comps, reference);
    assert!(cal.calibrated);
    assert_eq!(cal.meets, 2);
    assert_eq!(cal.median_prr, Some(1.01));

    let glossary = Glossary::default();
    let env = Env {
        today: reference,
        glossary: &glossary,
    };
    let sessions: Vec<Session> = (0..5)
        .map(|week| {
            Session::from_value(json!({
                "date": (reference - Duration::days((4 - week) * 7)).to_string(),
                "week_number": week + 1,
                "completed": true,
                "exercises": [
                    {"name": "Squat", "sets": 1, "reps": 1, "kg": 180.0 + week as f64 * 2.5, "rpe": 10},
                    {"name": "Bench Press", "sets": 1, "reps": 1, "kg": 120.0 + week as f64 * 1.25, "rpe": 10},
                    {"name": "Deadlift", "sets": 1, "reps": 1, "kg": 220.0 + week as f64 * 2.5, "rpe": 10}
                ]
            }))
        })
        .collect();
    let program = ProgramData::from_value(
        &json!({
            "meta": {
                "program_start": (reference - Duration::days(28)).to_string(),
                "current_body_weight_kg": 83.0,
                "sex": "male"
            }
        }),
        sessions,
    );
    let refs: Vec<&Session> = program.sessions.iter().collect();
    let near = meet_projection(env, &program, &refs, "2026-12-10", reference)
        .into_ready()
        .unwrap();
    let far = meet_projection(env, &program, &refs, "2027-02-20", reference)
        .into_ready()
        .unwrap();
    let squat_near = near.lifts.get("squat").unwrap();
    assert_eq!(squat_near.projected, squat_near.current);
    assert!(near.uncertainty_low < near.total && near.total < near.uncertainty_high);
    assert!(far.total > near.total);
}

#[test]
fn inol_honors_high_profile_coefficients_and_strength_phase_multiplier() {
    use pl_analytics::model::Phase;

    let glossary = Glossary::default();
    let today = NaiveDate::from_ymd_opt(2026, 11, 29).unwrap();
    let mut maxes = Maxes::default();
    maxes.set(Lift::Squat, 184.0);
    maxes.set(Lift::Deadlift, 222.5);
    let profiles = vec![
        LiftProfile::from_value(&json!({"lift": "squat", "stimulus_coefficient": 1.75})).unwrap(),
        LiftProfile::from_value(&json!({"lift": "deadlift", "stimulus_coefficient": 1.85}))
            .unwrap(),
    ];
    let phases = vec![
        Phase::from_value(&json!({
            "name": "Strength",
            "start_week": 1,
            "end_week": 12,
            "target_rpe_min": 7.0,
            "target_rpe_max": 9.5
        }))
        .unwrap(),
    ];
    let session = Session::from_value(json!({
        "date": "2026-11-27",
        "week_number": 7,
        "completed": true,
        "exercises": [
            {"name": "Squat", "sets": 3, "reps": 5, "kg": 147.4, "rpe": 8.0},
            {"name": "Deadlift", "sets": 3, "reps": 5, "kg": 156.5, "rpe": 7.5}
        ]
    }));
    let refs = vec![&session];
    let result = inol::compute(InolInput {
        glossary: &glossary,
        sessions: &refs,
        history: &refs,
        seed: &refs,
        program_start: "2026-10-06",
        maxes: &maxes,
        profiles: &profiles,
        phases: &phases,
        selected_weeks: 7,
        reference: Some(today),
        today,
    })
    .into_ready()
    .unwrap();
    let squat = result.lifts.get(Lift::Squat).unwrap();
    let deadlift = result.lifts.get(Lift::Deadlift).unwrap();
    assert_eq!(squat.coefficient, 1.75);
    assert_eq!(squat.coefficient_source, "profile");
    assert_eq!(deadlift.coefficient, 1.85);
    assert_eq!(deadlift.coefficient_source, "profile");
    assert!(squat.adjusted > 1.0);
    assert_eq!(
        result
            .phase_adjusted_thresholds
            .get(Lift::Squat)
            .unwrap()
            .phase_multiplier,
        1.0
    );
}

#[test]
fn windows_clamp_end_to_as_of_and_keep_latest_logged_week() {
    use pl_analytics::windows::{self, WindowKey};

    let sessions = vec![
        Session::from_value(json!({
            "date": "2026-11-27",
            "week_number": 7,
            "completed": true,
            "block": "current",
            "exercises": [{"name": "Squat", "sets": 3, "reps": 5, "kg": 147.4, "rpe": 8.0}]
        })),
    ];
    let program = ProgramData::from_value(
        &json!({
            "meta": {
                "program_start": "2026-10-06",
                "current_block_id": "block-active",
                "blocks": [{
                    "id": "block-active",
                    "status": "active",
                    "start_date": "2026-10-06",
                    "week_start_day": "Sunday"
                }]
            }
        }),
        sessions,
    );
    let as_of = NaiveDate::from_ymd_opt(2026, 11, 29).unwrap();
    let built = windows::build(&program, as_of).unwrap();
    let block = &built[&WindowKey::Block];
    assert_eq!(block.current_week, 7);
    assert!(block.end.as_str() <= "2026-11-29");
    let current = &built[&WindowKey::Current];
    assert_eq!(current.week_start, 7);
    assert_eq!(current.week_end, 7);
    assert!(current.end.as_str() <= "2026-11-29");
}
