use chrono::{Duration, NaiveDate};
use pl_analytics::calc::Env;
use pl_analytics::calc::projection::{calibration, meet_projection};
use pl_analytics::model::{Competition, Glossary, ProgramData, Session};
use serde_json::json;

fn comp_prr(date: &str, total_prr: f64) -> Competition {
    Competition::from_value(json!({
        "date": date,
        "status": "completed",
        "results": {"prr": {"total": total_prr}}
    }))
}

fn comp_uncalibrated(date: &str, uncalibrated: f64, displayed: f64, actual_total: f64) -> Competition {
    let lift = actual_total / 3.0;
    Competition::from_value(json!({
        "date": date,
        "status": "completed",
        "projected_at_t_minus_1w": {
            "total_kg": displayed,
            "uncalibrated_total_kg": uncalibrated
        },
        "results": {
            "squat_kg": lift,
            "bench_kg": lift,
            "deadlift_kg": lift
        }
    }))
}

fn comp_long_horizon(
    date: &str,
    baseline_total: f64,
    predicted_gain: f64,
    peak_factor: f64,
    gym_1w: Option<f64>,
    actual_total: Option<f64>,
) -> Competition {
    let mut raw = json!({
        "date": date,
        "status": "completed",
        "projected_at_t_minus_8_to_12w": {
            "baseline_total_kg": baseline_total,
            "predicted_gain_kg": predicted_gain,
            "peak_factor": peak_factor
        }
    });
    if let Some(gym) = gym_1w {
        raw["projected_at_t_minus_1w"] = json!({"uncalibrated_total_kg": gym, "total_kg": gym});
    }
    if let Some(actual) = actual_total {
        let lift = actual / 3.0;
        raw["results"] = json!({"squat_kg": lift, "bench_kg": lift, "deadlift_kg": lift});
    }
    Competition::from_value(raw)
}

fn build_program(reference: NaiveDate, competitions: Vec<Competition>, squat_kg: f64, bench_kg: f64, deadlift_kg: f64, slope: f64) -> ProgramData {
    let sessions: Vec<Session> = (0..6)
        .map(|week| {
            let delta = (5 - week) as f64 * slope;
            Session::from_value(json!({
                "date": (reference - Duration::days((5 - week) * 7)).to_string(),
                "week_number": week + 1,
                "completed": true,
                "exercises": [
                    {"name": "Squat", "sets": 1, "reps": 1, "kg": squat_kg - delta, "rpe": 10},
                    {"name": "Bench Press", "sets": 1, "reps": 1, "kg": bench_kg - delta, "rpe": 10},
                    {"name": "Deadlift", "sets": 1, "reps": 1, "kg": deadlift_kg - delta, "rpe": 10}
                ]
            }))
        })
        .collect();
    let mut program = ProgramData::from_value(
        &json!({
            "meta": {
                "program_start": (reference - Duration::days(35)).to_string(),
                "current_body_weight_kg": 90.0,
                "sex": "male"
            }
        }),
        sessions,
    );
    program.competitions = competitions;
    program
}

#[test]
fn prr_clamp_boundaries_and_lambda_not_distorted() {
    let reference = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    for (input, want) in [
        (0.88, 0.92),
        (0.95, 0.95),
        (1.00, 1.00),
        (1.03, 1.03),
        (1.09, 1.05),
    ] {
        let cal = calibration(&[comp_prr("2026-06-01", input), comp_prr("2026-09-01", input)], reference);
        assert!(cal.calibrated);
        assert_eq!(cal.mode, "platform");
        assert_eq!(cal.lambda_multiplier, None);
        assert_eq!(cal.platform_multiplier, Some(want));
        assert_eq!(cal.progression_multiplier, None);
        assert_eq!(cal.effective_progression_multiplier(), 1.0);
    }
}

#[test]
fn downward_platform_calibration_applies_at_all_horizons_including_short() {
    let reference = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    let glossary = Glossary::default();
    let env = Env {
        today: reference,
        glossary: &glossary,
    };
    let comps = vec![comp_prr("2026-06-01", 0.95), comp_prr("2026-09-01", 0.95)];
    let base_program = build_program(reference, vec![], 220.0, 140.0, 240.0, 0.0);
    let cal_program = build_program(reference, comps, 220.0, 140.0, 240.0, 0.0);

    for days in [7_i64, 28, 29, 56, 84] {
        let target = (reference + Duration::days(days)).to_string();
        let base_refs: Vec<&Session> = base_program.sessions.iter().collect();
        let cal_refs: Vec<&Session> = cal_program.sessions.iter().collect();
        let base = meet_projection(env, &base_program, &base_refs, &target, reference)
            .into_ready()
            .unwrap();
        let cal = meet_projection(env, &cal_program, &cal_refs, &target, reference)
            .into_ready()
            .unwrap();
        if days <= 28 {
            assert_eq!(base.total, 600.0);
            assert_eq!(cal.total, 570.0);
            assert_eq!(cal.uncalibrated_total, 600.0);
        } else {
            assert!((cal.total - base.total * 0.95).abs() <= 0.2);
            assert_eq!(cal.uncalibrated_total, base.uncalibrated_total);
        }
    }

    let slope_base_prog = build_program(reference, vec![], 220.0, 140.0, 240.0, 2.0);
    let slope_cal_prog = build_program(
        reference,
        vec![comp_prr("2026-06-01", 0.95), comp_prr("2026-09-01", 0.95)],
        220.0,
        140.0,
        240.0,
        2.0,
    );
    let target_12w = (reference + Duration::days(84)).to_string();
    let slope_base_refs: Vec<&Session> = slope_base_prog.sessions.iter().collect();
    let slope_cal_refs: Vec<&Session> = slope_cal_prog.sessions.iter().collect();
    let slope_base = meet_projection(env, &slope_base_prog, &slope_base_refs, &target_12w, reference)
        .into_ready()
        .unwrap();
    let slope_cal = meet_projection(env, &slope_cal_prog, &slope_cal_refs, &target_12w, reference)
        .into_ready()
        .unwrap();
    assert!(slope_base.predicted_gain_kg > 10.0);
    assert_eq!(slope_cal.predicted_gain_kg, slope_base.predicted_gain_kg);
    assert_eq!(slope_cal.uncalibrated_total, slope_base.uncalibrated_total);
    assert!((slope_cal.total - slope_base.total * 0.95).abs() <= 0.2);
}

#[test]
fn progression_predicted_gain_boundary_and_invalid_inputs() {
    let reference = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    let rejected = comp_long_horizon("2026-09-01", 550.0, 9.99, 1.03, Some(570.0), None);
    let zero_gain = comp_long_horizon("2026-09-02", 550.0, 0.0, 1.03, Some(570.0), None);
    let neg_gain = comp_long_horizon("2026-09-03", 550.0, -5.0, 1.03, Some(570.0), None);
    let bad_baseline = comp_long_horizon("2026-09-04", 0.0, 20.0, 1.03, Some(570.0), None);
    let nan_gain = Competition::from_value(json!({
        "date": "2026-09-05",
        "status": "completed",
        "projected_at_t_minus_8_to_12w": {"baseline_total_kg": 550.0, "predicted_gain_kg": "NaN", "peak_factor": 1.03},
        "projected_at_t_minus_1w": {"uncalibrated_total_kg": 570.0}
    }));
    let cal_rejected = calibration(&[rejected, zero_gain, neg_gain, bad_baseline, nan_gain], reference);
    assert!(!cal_rejected.calibrated);
    assert_eq!(cal_rejected.progression_meets, 0);
    assert_eq!(cal_rejected.progression_alpha, 0.0);
    assert_eq!(cal_rejected.progression_multiplier, None);
    assert_eq!(cal_rejected.mode, "baseline");

    let accepted = comp_long_horizon("2026-09-01", 550.0, 10.0, 1.03, Some(554.0), None);
    let cal_accepted = calibration(&[accepted], reference);
    assert!(cal_accepted.calibrated);
    assert_eq!(cal_accepted.progression_meets, 1);
    assert_eq!(cal_accepted.progression_alpha, 0.25);
    assert_eq!(cal_accepted.median_progression_ratio, Some(0.4));
    assert_eq!(cal_accepted.progression_multiplier, Some(0.85));
    assert_eq!(cal_accepted.mode, "progression");
}

#[test]
fn progression_damping_alpha_and_clamping() {
    let reference = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    for (count, want_alpha) in [(0, 0.0), (1, 0.25), (2, 0.40), (3, 0.50), (4, 0.50), (5, 0.65), (6, 0.65)] {
        let comps: Vec<Competition> = (0..count)
            .map(|i| comp_long_horizon(&format!("2026-0{:01}-01", i + 1), 500.0, 20.0, 1.03, Some(510.0), None))
            .collect();
        let cal = calibration(&comps, reference);
        assert_eq!(cal.progression_meets, count);
        assert_eq!(cal.progression_alpha, want_alpha);
        if count > 0 {
            let raw = (1.0_f64 + want_alpha * (0.5 - 1.0)).clamp(0.75, 1.25);
            let expected = (raw * 1000.0).round() / 1000.0;
            assert_eq!(cal.progression_multiplier, Some(expected));
        }
    }

    let low_comps: Vec<Competition> = (0..5)
        .map(|i| comp_long_horizon(&format!("2026-0{}-01", i + 1), 500.0, 20.0, 1.03, Some(480.0), None))
        .collect();
    assert_eq!(calibration(&low_comps, reference).progression_multiplier, Some(0.75));

    let high_comps: Vec<Competition> = (0..5)
        .map(|i| comp_long_horizon(&format!("2026-0{}-01", i + 1), 500.0, 20.0, 1.03, Some(560.0), None))
        .collect();
    assert_eq!(calibration(&high_comps, reference).progression_multiplier, Some(1.25));
}

#[test]
fn combined_calibration_avoids_feedback_loop_and_double_counting() {
    let reference = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    let meet1 = comp_uncalibrated("2026-06-01", 600.0, 600.0, 570.0);
    let meet2 = comp_uncalibrated("2026-09-01", 600.0, 570.0, 570.0);
    let meet3 = comp_long_horizon("2026-11-01", 570.0, 30.0, 1.03, Some(582.0), Some(570.0));
    let cal = calibration(&[meet1, meet2, meet3], reference);
    assert_eq!(cal.mode, "combined");
    assert_eq!(cal.platform_multiplier, Some(0.95));
    assert_eq!(cal.median_prr, Some(0.95));
    assert_eq!(cal.progression_meets, 1);
    assert_eq!(cal.median_progression_ratio, Some(0.4));
    assert_eq!(cal.progression_multiplier, Some(0.85));

    let combined = (600.0 + 30.0 * cal.effective_progression_multiplier()) * 1.03 * cal.effective_platform_multiplier();
    assert!((combined - 612.05175).abs() < 1e-6);

    let fallback_only = comp_long_horizon("2026-11-01", 570.0, 30.0, 1.03, None, Some(570.0 * 1.03 * 0.95 + 15.0 * 1.03 * 0.95));
    let cal_fallback = calibration(&[comp_prr("2026-06-01", 0.95), comp_prr("2026-09-01", 0.95), fallback_only], reference);
    assert_eq!(cal_fallback.median_progression_ratio, Some(0.5));
}

#[test]
fn legacy_prr_snapshots_remain_compatible() {
    let reference = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    let legacy1 = Competition::from_value(json!({
        "date": "2026-06-01",
        "status": "completed",
        "projected_at_t_minus_1w": {"total_kg": 600.0},
        "results": {"squat_kg": 200.0, "bench_kg": 130.0, "deadlift_kg": 240.0}
    }));
    let legacy2 = comp_prr("2026-09-01", 0.95);
    let cal = calibration(&[legacy1, legacy2], reference);
    assert_eq!(cal.mode, "platform");
    assert_eq!(cal.meets, 2);
    assert_eq!(cal.platform_multiplier, Some(0.95));
}
