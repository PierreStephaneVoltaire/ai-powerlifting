use chrono::{Duration, NaiveDate};

use super::Sessions;
use crate::constants::RpeTable;
use crate::model::{Competition, Lift, Maxes, Session};

pub fn estimate(weight: f64, reps: i64, rpe: Option<f64>) -> Option<f64> {
    estimate_with(RpeTable::default(), weight, reps, rpe)
}

pub fn estimate_with(table: RpeTable, weight: f64, reps: i64, rpe: Option<f64>) -> Option<f64> {
    if !weight.is_finite() || weight <= 0.0 {
        return None;
    }
    table
        .percent(reps, rpe.unwrap_or(10.0))
        .map(|pct| weight / pct)
}

pub fn exercise_estimate(session: &Session, index: usize) -> Option<f64> {
    let exercise = &session.exercises[index];
    if exercise.completed_sets() <= 0.0 || exercise.reps.fract() != 0.0 {
        return None;
    }
    estimate_with(
        session.rpe_table,
        exercise.kg,
        exercise.reps_int(),
        session.exercise_rpe(index),
    )
}

pub fn session_bests(session: &Session) -> Maxes {
    let mut best = Maxes::default();
    for (index, exercise) in session.exercises.iter().enumerate() {
        if let Some(lift) = Lift::from_name(&exercise.key)
            && let Some(value) = exercise_estimate(session, index)
            && best.get(lift).is_none_or(|current| value > current)
        {
            best.set(lift, value);
        }
    }
    best
}

pub fn window_bests(sessions: Sessions<'_>) -> Maxes {
    let mut best = Maxes::default();
    for session in sessions {
        let estimates = session_bests(session);
        for lift in Lift::ALL {
            if let Some(value) = estimates.get(lift)
                && best.get(lift).is_none_or(|current| value > current)
            {
                best.set(lift, value);
            }
        }
    }
    best
}

pub fn from_competitions(competitions: &[&Competition], reference: NaiveDate) -> Maxes {
    let mut ordered: Vec<&&Competition> = competitions.iter().collect();
    ordered.sort_by(|a, b| b.date_text.cmp(&a.date_text));
    for competition in ordered {
        if competition.status == "skipped" {
            continue;
        }
        if competition.date.is_none_or(|date| date > reference) {
            continue;
        }
        if competition
            .results
            .as_ref()
            .is_none_or(|results| results.is_empty())
        {
            continue;
        }
        let mut best = Maxes::default();
        for (lift, key) in [
            (Lift::Squat, "squat_kg"),
            (Lift::Bench, "bench_kg"),
            (Lift::Deadlift, "deadlift_kg"),
        ] {
            if let Some(value) = competition.result_kg(key) {
                best.set(lift, value);
            }
        }
        if !best.is_empty() {
            return best;
        }
    }
    Maxes::default()
}

pub fn p90_baseline(sessions: Sessions<'_>, lookback_days: i64, reference: NaiveDate) -> Maxes {
    let cutoff = reference - Duration::days(lookback_days);
    let mut estimates: [Vec<f64>; 3] = Default::default();
    for session in sessions {
        if session
            .date
            .is_none_or(|date| date < cutoff || date > reference)
            || matches!(session.status.as_deref(), Some("planned" | "skipped"))
        {
            continue;
        }
        let best = session_bests(session);
        for lift in Lift::ALL {
            if let Some(value) = best.get(lift) {
                estimates[lift as usize].push(value);
            }
        }
    }
    let mut maxes = Maxes::default();
    for lift in Lift::ALL {
        let values = &mut estimates[lift as usize];
        if values.len() >= 3 {
            values.sort_by(f64::total_cmp);
            let index = ((values.len() as f64 * 0.9) as usize).min(values.len() - 1);
            maxes.set(lift, values[index]);
        }
    }
    maxes
}

pub fn from_sessions(sessions: Sessions<'_>, lookback_days: i64, reference: NaiveDate) -> Maxes {
    let maxes = p90_baseline(sessions, lookback_days, reference);
    if Lift::ALL
        .into_iter()
        .filter(|lift| maxes.get(*lift).is_some())
        .count()
        >= 2
    {
        maxes
    } else {
        Maxes::default()
    }
}

pub fn from_sessions_default(sessions: Sessions<'_>, reference: NaiveDate) -> Maxes {
    from_sessions(sessions, 42, reference)
}
