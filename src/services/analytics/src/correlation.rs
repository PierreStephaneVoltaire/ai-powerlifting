use std::collections::BTreeMap;

use crate::calc::e1rm;
use crate::model::{Lift, Session};

const BIG_LIFTS: [&str; 4] = ["squat", "bench", "bench press", "deadlift"];

#[derive(Debug, Default)]
pub struct Inputs {
    pub weekly_e1rm: BTreeMap<i64, [Option<f64>; 3]>,
    pub weekly_accessory: BTreeMap<i64, Vec<(String, f64)>>,
}

pub fn build(sessions: &[Session], cutoff: &str) -> Inputs {
    let mut inputs = Inputs::default();
    for session in sessions {
        if !session.completed || session.date_text.as_str() < cutoff {
            continue;
        }
        let Some(week) = session.week_number.filter(|week| *week > 0) else {
            continue;
        };
        let estimates = e1rm::session_bests(session);
        for lift in Lift::ALL {
            if let Some(value) = estimates.get(lift) {
                let item = &mut inputs.weekly_e1rm.entry(week).or_default()[lift as usize];
                *item = Some(item.map_or(value, |current| current.max(value)));
            }
        }
        for exercise in &session.exercises {
            let sets = exercise.executed_sets();
            let name_lower = exercise.key.as_str();
            if BIG_LIFTS.contains(&name_lower.trim()) {
                continue;
            }
            let volume = sets * exercise.reps * exercise.kg;
            if volume <= 0.0 {
                continue;
            }
            let week_entry = inputs.weekly_accessory.entry(week).or_default();
            match week_entry
                .iter_mut()
                .find(|(name, _)| *name == exercise.name)
            {
                Some(slot) => slot.1 += volume,
                None => week_entry.push((exercise.name.clone(), volume)),
            }
        }
    }
    inputs
}
