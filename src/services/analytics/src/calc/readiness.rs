use chrono::{Duration, NaiveDate};
use serde::Serialize;

use super::{Env, Sessions, e1rm, fatigue};
use crate::model::{Competition, Lift, Maxes, ProgramData, Session};
use crate::util::{clamp, mean, num_of, round, theil_sen};

#[derive(Debug, Serialize)]
pub struct ReadinessComponents {
    pub fatigue_norm: Option<f64>,
    pub rpe_drift: Option<f64>,
    pub wellness: Option<f64>,
    pub performance_trend: Option<f64>,
    pub bw_deviation: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct Readiness {
    pub score: f64,
    pub training_score: f64,
    pub external_score: f64,
    pub zone: &'static str,
    pub components: ReadinessComponents,
    pub readiness_confidence: f64,
    pub training_readiness_confidence: f64,
    pub external_readiness_confidence: f64,
}

fn wellness_penalty(sessions: Sessions<'_>, days: i64, reference: NaiveDate) -> Option<f64> {
    let cutoff = reference - Duration::days(days);
    let values: Vec<f64> = sessions
        .iter()
        .filter(|session| {
            session
                .date
                .is_some_and(|date| cutoff <= date && date <= reference)
        })
        .flat_map(|session| session.wellness.iter().copied())
        .collect();
    (!values.is_empty()).then(|| round(clamp(1.0 - mean(&values) / 5.0, 0.0, 1.0), 3))
}

fn performance_penalty(
    sessions: Sessions<'_>,
    maxes: &Maxes,
    days: i64,
    reference: NaiveDate,
) -> Option<f64> {
    let cutoff = reference - Duration::days(days);
    let mut by_lift: [std::collections::BTreeMap<NaiveDate, f64>; 3] = Default::default();
    for session in sessions.iter().filter(|session| session.completed) {
        let Some(date) = session
            .date
            .filter(|date| cutoff <= *date && *date <= reference)
        else {
            continue;
        };
        let bests = e1rm::session_bests(session);
        for lift in Lift::ALL {
            if let Some(value) = bests.get(lift) {
                let best = by_lift[lift as usize].entry(date).or_default();
                *best = best.max(value);
            }
        }
    }
    let slopes: Vec<f64> = Lift::ALL
        .into_iter()
        .filter_map(|lift| {
            let points = &by_lift[lift as usize];
            if points.len() < 2 {
                return None;
            }
            let start = *points.first_key_value()?.0;
            let xs: Vec<f64> = points
                .keys()
                .map(|date| (*date - start).num_days() as f64 / 7.0)
                .collect();
            let ys: Vec<f64> = points.values().copied().collect();
            let baseline = maxes
                .get(lift)
                .filter(|max| *max > 0.0)
                .unwrap_or_else(|| mean(&ys));
            Some(theil_sen(&ys, &xs).slope / baseline)
        })
        .collect();
    (!slopes.is_empty()).then(|| round(clamp(-mean(&slopes) / 0.01, 0.0, 1.0), 3))
}

pub fn next_competition<'a>(
    competitions: &[&'a Competition],
    reference: NaiveDate,
) -> Option<&'a Competition> {
    let mut ordered: Vec<&Competition> = competitions.to_vec();
    ordered.sort_by(|a, b| a.date_text.cmp(&b.date_text));
    ordered.into_iter().find(|competition| {
        competition.status == "confirmed" && competition.date.is_some_and(|date| date > reference)
    })
}

fn bodyweight_penalty(
    sessions: Sessions<'_>,
    program: &ProgramData,
    days: i64,
    reference: NaiveDate,
) -> Option<f64> {
    let cutoff = reference - Duration::days(days);
    let mut entries: Vec<(NaiveDate, f64)> = sessions
        .iter()
        .filter_map(|session| {
            let date = session
                .date
                .filter(|date| cutoff <= *date && *date <= reference)?;
            Some((date, session.body_weight_kg.filter(|weight| *weight > 0.0)?))
        })
        .collect();
    entries.sort_by_key(|(date, _)| *date);
    if entries.len() < 2 || entries.first()?.0 == entries.last()?.0 {
        return None;
    }
    let recent = &entries[entries.len() - entries.len().min(7)..];
    let xs: Vec<f64> = recent
        .iter()
        .map(|(date, _)| (*date - recent[0].0).num_days() as f64 / 7.0)
        .collect();
    let ys: Vec<f64> = recent.iter().map(|(_, value)| *value).collect();
    let actual = theil_sen(&ys, &xs).slope;
    let weight_class = num_of(program.meta.get("weight_class_kg"));
    let current = recent[recent.len() - 1].1;
    let competitions: Vec<&Competition> = program.competitions.iter().collect();
    if let Some(upcoming) = next_competition(&competitions, reference)
        && let Some(date) = upcoming.date
        && weight_class > 0.0
        && current > weight_class
    {
        let weeks = ((date - reference).num_days() as f64 / 7.0).max(1.0 / 7.0);
        if weeks <= 6.0 {
            let expected = (weight_class - current) / weeks;
            return Some(round(clamp((actual - expected).abs() / 0.5, 0.0, 1.0), 3));
        }
    }
    let center = mean(&ys);
    if center <= 0.0 {
        return None;
    }
    let cv = (ys.iter().map(|value| (value - center).powi(2)).sum::<f64>() / ys.len() as f64)
        .sqrt()
        / center;
    Some(round(clamp(cv / 0.03, 0.0, 1.0), 3))
}

fn score_from(components: &[(f64, f64)]) -> (f64, f64) {
    let available: f64 = components.iter().map(|(weight, _)| weight).sum();
    if available <= 0.0 {
        return (50.0, 0.0);
    }
    let penalty = components
        .iter()
        .map(|(weight, value)| weight * value)
        .sum::<f64>()
        / available;
    (
        round(clamp((1.0 - penalty) * 100.0, 0.0, 100.0), 1),
        round(available, 2),
    )
}

pub fn compute(
    env: Env<'_>,
    sessions: Sessions<'_>,
    program: &ProgramData,
    program_start: &str,
    reference: Option<NaiveDate>,
    target_rpe: Option<f64>,
) -> Readiness {
    let owned_start;
    let program_start = if program_start.is_empty() {
        owned_start = program.meta.program_start();
        owned_start.as_str()
    } else {
        program_start
    };
    let reference = reference.unwrap_or(env.today);
    let eligible: Vec<&Session> = sessions
        .iter()
        .copied()
        .filter(|session| session.date.is_some_and(|date| date <= reference))
        .collect();
    let maxes = e1rm::p90_baseline(&eligible, 42, reference);
    let fatigue_score = fatigue::fatigue_index(
        env,
        &eligible,
        fatigue::FatigueWindow {
            profiles: &program.lift_profiles,
            days: 14,
            reference: Some(reference),
            ..Default::default()
        },
        &maxes,
        program_start,
    )
    .ready()
    .map(|result| result.score);

    let cutoff = reference - Duration::days(14);
    let rpes: Vec<f64> = eligible
        .iter()
        .filter(|session| {
            session
                .date
                .is_some_and(|date| cutoff <= date && date <= reference)
                && session.completed
        })
        .filter_map(|session| session.session_rpe)
        .collect();
    let target = target_rpe.unwrap_or(7.5);
    let rpe_penalty = (!rpes.is_empty()).then(|| clamp((mean(&rpes) - target) / 2.0, 0.0, 1.0));

    let wellness = wellness_penalty(&eligible, 14, reference);
    let performance = performance_penalty(&eligible, &maxes, 14, reference);
    let bodyweight = bodyweight_penalty(&eligible, program, 14, reference);

    let mut training = Vec::new();
    if let Some(score) = fatigue_score {
        training.push((0.45, score));
    }
    if let Some(penalty) = rpe_penalty {
        training.push((0.30, penalty));
    }
    if let Some(penalty) = performance {
        training.push((0.25, penalty));
    }
    let external: Vec<_> = [(0.60, wellness), (0.40, bodyweight)]
        .into_iter()
        .filter_map(|(weight, value)| Some((weight, value?)))
        .collect();
    let (training_score, training_confidence) = score_from(&training);
    let (external_score, external_confidence) = score_from(&external);
    let score = match (training_confidence > 0.0, external_confidence > 0.0) {
        (true, true) => round(0.70 * training_score + 0.30 * external_score, 1),
        (true, false) => training_score,
        (false, true) => external_score,
        (false, false) => 50.0,
    };
    let confidence = round(0.70 * training_confidence + 0.30 * external_confidence, 2);
    Readiness {
        score,
        training_score,
        external_score,
        zone: if score > 75.0 {
            "green"
        } else if score >= 50.0 {
            "yellow"
        } else {
            "red"
        },
        components: ReadinessComponents {
            fatigue_norm: fatigue_score.map(|value| round(value, 3)),
            rpe_drift: rpe_penalty.map(|value| round(value, 3)),
            wellness,
            performance_trend: performance,
            bw_deviation: bodyweight,
        },
        readiness_confidence: confidence,
        training_readiness_confidence: training_confidence,
        external_readiness_confidence: external_confidence,
    }
}
