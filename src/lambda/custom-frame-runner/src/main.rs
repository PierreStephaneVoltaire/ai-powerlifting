mod engine;
mod semantic;
mod spec;
mod stats;
#[cfg(test)]
mod templates;

use crate::engine::{FrameRequest, FrameResponse, execute_request};
use lambda_runtime::{Error, LambdaEvent, service_fn};
use serde_json::Value;
use std::io::Read;

async fn handle_event(event: LambdaEvent<Value>) -> Result<FrameResponse, Error> {
    let request: FrameRequest = match serde_json::from_value(event.payload) {
        Ok(req) => req,
        Err(err) => {
            return Ok(FrameResponse::err(
                400,
                "INVALID_PAYLOAD",
                format!("Invalid frame execution payload: {err}"),
            ));
        }
    };
    Ok(execute_request(&request))
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    if std::env::args().any(|arg| arg == "--stdin") {
        let mut raw = String::new();
        std::io::stdin().read_to_string(&mut raw)?;
        let response = match serde_json::from_str::<FrameRequest>(&raw) {
            Ok(req) => execute_request(&req),
            Err(err) => FrameResponse::err(
                400,
                "INVALID_PAYLOAD",
                format!("Invalid frame execution payload: {err}"),
            ),
        };
        println!("{}", serde_json::to_string(&response)?);
        return Ok(());
    }
    lambda_runtime::run(service_fn(handle_event)).await
}

#[cfg(test)]
mod tests {
    use super::engine::{FrameRequest, execute_request};
    use super::semantic::{SemanticSliceV1, SessionRow, SetRow, WeeklyLoadRow};
    use super::spec::{
        AggregationKind, DataSource, FormulaKind, FormulaTerm, FrameSpec, GroupBy, LiftFilter,
        NormalizeKind, TransformSpec,
    };
    use super::templates::{
        fatigue_index_template, inol_template, readiness_template, recovery_decay_template,
        rolling_progression_template,
    };
    use std::collections::BTreeMap;

    fn sample_slice() -> SemanticSliceV1 {
        let mut sets = Vec::new();
        let mut sessions = Vec::new();
        let mut weekly_loads = Vec::new();
        for w in 1..=6 {
            let e1rm = 200.0 + (w as f64) * 2.5;
            sets.push(SetRow {
                session_date: format!("2026-01-{:02}", w * 4),
                week_index: w,
                block_id: "b1".to_string(),
                lift: "squat".to_string(),
                exercise_name: "Competition Squat".to_string(),
                kg: 170.0 + (w as f64) * 2.5,
                reps: 4.0,
                rpe: Some(8.0),
                status: "completed".to_string(),
                e1rm_kg: Some(e1rm),
                rpe_table: "rts".to_string(),
            });
            sessions.push(SessionRow {
                session_id: format!("s-{w}"),
                session_date: format!("2026-01-{:02}", w * 4),
                week_index: w,
                block_id: "b1".to_string(),
                phase_name: "strength".to_string(),
                session_rpe: Some(8.0),
                body_weight_kg: Some(83.0),
                wellness_mean: Some(4.0),
                completed: true,
            });
            weekly_loads.push(WeeklyLoadRow {
                week_start: format!("2026-01-{:02}", w * 4),
                week_index: Some(w),
                axial: 55.0 + (w as f64) * 3.0,
                neural: 50.0 + (w as f64) * 2.0,
                peripheral: 48.0 + (w as f64) * 2.5,
                systemic: 52.0 + (w as f64) * 2.0,
                raw_inol_squat: 1.1,
                raw_inol_bench: 1.3,
                raw_inol_deadlift: 0.9,
                fi_score: 48.0 + (w as f64) * 4.0,
                tsb: 8.0 - (w as f64) * 1.5,
                acwr: 1.05,
                wellness_mean: Some(4.0),
                e1rm_total_kg: Some(580.0 + (w as f64) * 5.0),
            });
        }
        SemanticSliceV1 {
            sets,
            sessions,
            weekly_loads,
            competitions: Vec::new(),
            glossary_versions: Vec::new(),
        }
    }

    #[test]
    fn executes_all_five_builtin_declarative_templates() {
        let slice = sample_slice();
        let all = [
            inol_template(),
            fatigue_index_template(),
            readiness_template(),
            rolling_progression_template(),
            recovery_decay_template(),
        ];
        for (spec, param_specs) in all {
            let req = FrameRequest {
                spec,
                parameter_specs: param_specs,
                params: BTreeMap::new(),
                frames: slice.clone(),
                schema_version: "v1".to_string(),
                include_sensitivity: true,
                rpe_table: "rts".to_string(),
            };
            let res = execute_request(&req);
            assert_eq!(res.status_code, 200, "unexpected error: {:?}", res.error);
            let data = res.data.expect("missing data");
            assert_eq!(data.series.len(), 6);
            assert!(data.sensitivity.is_some());
            assert_eq!(data.quick_correlation.status, "ok");
        }
    }

    #[test]
    fn rejects_invalid_field_and_out_of_bounds_parameter() {
        let slice = sample_slice();
        let bad_spec = FrameSpec {
            schema_version: "v1".to_string(),
            source: DataSource::Sets,
            group_by: GroupBy::Week,
            lift_filter: LiftFilter::All,
            kind: FormulaKind::WeightedSum,
            terms: vec![FormulaTerm {
                label: "Bad".to_string(),
                field: "nonexistent_col".to_string(),
                agg: AggregationKind::Mean,
                weight: 1.0,
                weight_param: None,
                scale: 1.0,
                offset: 0.0,
                normalize: NormalizeKind::None,
            }],
            base_offset: 0.0,
            transform: TransformSpec::default(),
            zones: Vec::new(),
            inol_options: None,
        };
        let res = execute_request(&FrameRequest {
            spec: bad_spec,
            parameter_specs: Vec::new(),
            params: BTreeMap::new(),
            frames: slice.clone(),
            schema_version: "v1".to_string(),
            include_sensitivity: false,
            rpe_table: "rts".to_string(),
        });
        assert_eq!(res.status_code, 400);
        assert_eq!(res.error.unwrap().code, "INVALID_SPEC");

        let (inol_spec, inol_params) = inol_template();
        let mut bad_params = BTreeMap::new();
        bad_params.insert("stimulus_multiplier".to_string(), 99.0);
        let res2 = execute_request(&FrameRequest {
            spec: inol_spec,
            parameter_specs: inol_params,
            params: bad_params,
            frames: slice,
            schema_version: "v1".to_string(),
            include_sensitivity: false,
            rpe_table: "rts".to_string(),
        });
        assert_eq!(res2.status_code, 400);
        assert_eq!(res2.error.unwrap().code, "INVALID_PARAMETERS");
    }

    #[test]
    fn rolling_progression_recovers_exact_positive_slope() {
        let (spec, param_specs) = rolling_progression_template();
        let res = execute_request(&FrameRequest {
            spec,
            parameter_specs: param_specs,
            params: BTreeMap::new(),
            frames: sample_slice(),
            schema_version: "v1".to_string(),
            include_sensitivity: false,
            rpe_table: "rts".to_string(),
        });
        assert_eq!(res.status_code, 200);
        let data = res.data.unwrap();
        let latest = data.series.last().unwrap().value;
        assert!((latest - 2.5).abs() < 1e-3, "expected 2.5 kg/wk slope, got {latest}");
    }
}
