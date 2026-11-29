use crate::spec::{
    AggregationKind, DataSource, FormulaKind, FormulaTerm, FrameSpec, GroupBy, InolOptions,
    LiftFilter, NormalizeKind, ParameterSpec, TransformKind, TransformSpec, ZoneRule,
};

pub fn inol_template() -> (FrameSpec, Vec<ParameterSpec>) {
    (
        FrameSpec {
            schema_version: "v1".to_string(),
            source: DataSource::Sets,
            group_by: GroupBy::Week,
            lift_filter: LiftFilter::All,
            kind: FormulaKind::Inol,
            terms: Vec::new(),
            base_offset: 0.0,
            transform: TransformSpec::default(),
            zones: vec![
                ZoneRule {
                    label: "low".to_string(),
                    max: Some(0.8),
                    max_param: None,
                },
                ZoneRule {
                    label: "productive".to_string(),
                    max: None,
                    max_param: Some("cap_threshold".to_string()),
                },
                ZoneRule {
                    label: "high".to_string(),
                    max: None,
                    max_param: None,
                },
            ],
            inol_options: Some(InolOptions {
                stimulus_multiplier_param: Some("stimulus_multiplier".to_string()),
                min_rpe_param: Some("min_rpe".to_string()),
                cap_threshold_param: Some("cap_threshold".to_string()),
            }),
        },
        vec![
            ParameterSpec {
                name: "stimulus_multiplier".to_string(),
                label: "Stimulus multiplier".to_string(),
                default: 1.0,
                min: 0.5,
                max: 2.0,
                step: 0.05,
                unit: "x".to_string(),
            },
            ParameterSpec {
                name: "min_rpe".to_string(),
                label: "Minimum working RPE".to_string(),
                default: 6.0,
                min: 5.0,
                max: 9.0,
                step: 0.5,
                unit: "RPE".to_string(),
            },
            ParameterSpec {
                name: "cap_threshold".to_string(),
                label: "Upper weekly INOL cap".to_string(),
                default: 3.0,
                min: 1.5,
                max: 5.0,
                step: 0.1,
                unit: "INOL".to_string(),
            },
        ],
    )
}

pub fn fatigue_index_template() -> (FrameSpec, Vec<ParameterSpec>) {
    (
        FrameSpec {
            schema_version: "v1".to_string(),
            source: DataSource::WeeklyLoads,
            group_by: GroupBy::Week,
            lift_filter: LiftFilter::All,
            kind: FormulaKind::WeightedSum,
            terms: vec![
                FormulaTerm {
                    label: "Axial fatigue".to_string(),
                    field: "axial".to_string(),
                    agg: AggregationKind::Mean,
                    weight: 0.35,
                    weight_param: Some("axial_weight".to_string()),
                    scale: 1.0,
                    offset: 0.0,
                    normalize: NormalizeKind::None,
                },
                FormulaTerm {
                    label: "Neural fatigue".to_string(),
                    field: "neural".to_string(),
                    agg: AggregationKind::Mean,
                    weight: 0.30,
                    weight_param: Some("neural_weight".to_string()),
                    scale: 1.0,
                    offset: 0.0,
                    normalize: NormalizeKind::None,
                },
                FormulaTerm {
                    label: "Peripheral fatigue".to_string(),
                    field: "peripheral".to_string(),
                    agg: AggregationKind::Mean,
                    weight: 0.20,
                    weight_param: Some("peripheral_weight".to_string()),
                    scale: 1.0,
                    offset: 0.0,
                    normalize: NormalizeKind::None,
                },
                FormulaTerm {
                    label: "Systemic fatigue".to_string(),
                    field: "systemic".to_string(),
                    agg: AggregationKind::Mean,
                    weight: 0.15,
                    weight_param: Some("systemic_weight".to_string()),
                    scale: 1.0,
                    offset: 0.0,
                    normalize: NormalizeKind::None,
                },
            ],
            base_offset: 0.0,
            transform: TransformSpec {
                kind: TransformKind::Ewma,
                alpha: Some(0.4),
                alpha_param: Some("smoothing_alpha".to_string()),
                clamp_min: Some(0.0),
                clamp_max: Some(100.0),
                ..TransformSpec::default()
            },
            zones: vec![
                ZoneRule {
                    label: "fresh".to_string(),
                    max: Some(40.0),
                    max_param: None,
                },
                ZoneRule {
                    label: "productive".to_string(),
                    max: Some(75.0),
                    max_param: None,
                },
                ZoneRule {
                    label: "overreaching".to_string(),
                    max: None,
                    max_param: None,
                },
            ],
            inol_options: None,
        },
        vec![
            ParameterSpec {
                name: "axial_weight".to_string(),
                label: "Axial weight".to_string(),
                default: 0.35,
                min: 0.0,
                max: 1.0,
                step: 0.05,
                unit: "w".to_string(),
            },
            ParameterSpec {
                name: "neural_weight".to_string(),
                label: "Neural weight".to_string(),
                default: 0.30,
                min: 0.0,
                max: 1.0,
                step: 0.05,
                unit: "w".to_string(),
            },
            ParameterSpec {
                name: "peripheral_weight".to_string(),
                label: "Peripheral weight".to_string(),
                default: 0.20,
                min: 0.0,
                max: 1.0,
                step: 0.05,
                unit: "w".to_string(),
            },
            ParameterSpec {
                name: "systemic_weight".to_string(),
                label: "Systemic weight".to_string(),
                default: 0.15,
                min: 0.0,
                max: 1.0,
                step: 0.05,
                unit: "w".to_string(),
            },
            ParameterSpec {
                name: "smoothing_alpha".to_string(),
                label: "EWMA smoothing".to_string(),
                default: 0.40,
                min: 0.1,
                max: 1.0,
                step: 0.05,
                unit: "alpha".to_string(),
            },
        ],
    )
}

pub fn readiness_template() -> (FrameSpec, Vec<ParameterSpec>) {
    (
        FrameSpec {
            schema_version: "v1".to_string(),
            source: DataSource::WeeklyLoads,
            group_by: GroupBy::Week,
            lift_filter: LiftFilter::All,
            kind: FormulaKind::WeightedSum,
            terms: vec![
                FormulaTerm {
                    label: "Training Stress Balance".to_string(),
                    field: "tsb".to_string(),
                    agg: AggregationKind::Mean,
                    weight: 1.0,
                    weight_param: Some("tsb_weight".to_string()),
                    scale: 1.0,
                    offset: 0.0,
                    normalize: NormalizeKind::None,
                },
                FormulaTerm {
                    label: "Fatigue load penalty".to_string(),
                    field: "fi_score".to_string(),
                    agg: AggregationKind::Mean,
                    weight: -0.5,
                    weight_param: Some("fatigue_penalty".to_string()),
                    scale: 1.0,
                    offset: 0.0,
                    normalize: NormalizeKind::None,
                },
                FormulaTerm {
                    label: "Wellness score".to_string(),
                    field: "wellness_mean".to_string(),
                    agg: AggregationKind::Mean,
                    weight: 8.0,
                    weight_param: Some("wellness_weight".to_string()),
                    scale: 1.0,
                    offset: 0.0,
                    normalize: NormalizeKind::None,
                },
            ],
            base_offset: 50.0,
            transform: TransformSpec {
                kind: TransformKind::None,
                clamp_min: Some(0.0),
                clamp_max: Some(100.0),
                ..TransformSpec::default()
            },
            zones: vec![
                ZoneRule {
                    label: "fatigued".to_string(),
                    max: Some(45.0),
                    max_param: None,
                },
                ZoneRule {
                    label: "ready".to_string(),
                    max: Some(75.0),
                    max_param: None,
                },
                ZoneRule {
                    label: "peaked".to_string(),
                    max: None,
                    max_param: None,
                },
            ],
            inol_options: None,
        },
        vec![
            ParameterSpec {
                name: "tsb_weight".to_string(),
                label: "TSB weight".to_string(),
                default: 1.0,
                min: 0.0,
                max: 3.0,
                step: 0.1,
                unit: "x".to_string(),
            },
            ParameterSpec {
                name: "fatigue_penalty".to_string(),
                label: "Fatigue penalty".to_string(),
                default: -0.5,
                min: -2.0,
                max: 0.0,
                step: 0.1,
                unit: "x".to_string(),
            },
            ParameterSpec {
                name: "wellness_weight".to_string(),
                label: "Wellness weight".to_string(),
                default: 8.0,
                min: 0.0,
                max: 15.0,
                step: 0.5,
                unit: "pts".to_string(),
            },
        ],
    )
}

pub fn rolling_progression_template() -> (FrameSpec, Vec<ParameterSpec>) {
    (
        FrameSpec {
            schema_version: "v1".to_string(),
            source: DataSource::Sets,
            group_by: GroupBy::Week,
            lift_filter: LiftFilter::Squat,
            kind: FormulaKind::RollingRegression,
            terms: vec![FormulaTerm {
                label: "Weekly top e1RM".to_string(),
                field: "e1rm_kg".to_string(),
                agg: AggregationKind::Max,
                weight: 1.0,
                weight_param: None,
                scale: 1.0,
                offset: 0.0,
                normalize: NormalizeKind::None,
            }],
            base_offset: 0.0,
            transform: TransformSpec {
                kind: TransformKind::RollingSlope,
                window: Some(4),
                window_param: Some("window_weeks".to_string()),
                ..TransformSpec::default()
            },
            zones: vec![
                ZoneRule {
                    label: "regressing".to_string(),
                    max: Some(-0.25),
                    max_param: None,
                },
                ZoneRule {
                    label: "maintaining".to_string(),
                    max: Some(0.25),
                    max_param: None,
                },
                ZoneRule {
                    label: "progressing".to_string(),
                    max: None,
                    max_param: None,
                },
            ],
            inol_options: None,
        },
        vec![ParameterSpec {
            name: "window_weeks".to_string(),
            label: "Rolling window".to_string(),
            default: 4.0,
            min: 2.0,
            max: 12.0,
            step: 1.0,
            unit: "wks".to_string(),
        }],
    )
}

pub fn recovery_decay_template() -> (FrameSpec, Vec<ParameterSpec>) {
    (
        FrameSpec {
            schema_version: "v1".to_string(),
            source: DataSource::WeeklyLoads,
            group_by: GroupBy::Week,
            lift_filter: LiftFilter::All,
            kind: FormulaKind::RecoveryDecay,
            terms: vec![FormulaTerm {
                label: "Systemic load".to_string(),
                field: "fi_score".to_string(),
                agg: AggregationKind::Mean,
                weight: 1.0,
                weight_param: Some("load_scale".to_string()),
                scale: 1.0,
                offset: 0.0,
                normalize: NormalizeKind::None,
            }],
            base_offset: 0.0,
            transform: TransformSpec {
                kind: TransformKind::ExponentialDecay,
                half_life_days: Some(5.0),
                half_life_param: Some("half_life_days".to_string()),
                ..TransformSpec::default()
            },
            zones: vec![
                ZoneRule {
                    label: "recovered".to_string(),
                    max: Some(45.0),
                    max_param: None,
                },
                ZoneRule {
                    label: "accumulating".to_string(),
                    max: Some(85.0),
                    max_param: None,
                },
                ZoneRule {
                    label: "saturated".to_string(),
                    max: None,
                    max_param: None,
                },
            ],
            inol_options: None,
        },
        vec![
            ParameterSpec {
                name: "half_life_days".to_string(),
                label: "Recovery half-life".to_string(),
                default: 5.0,
                min: 2.0,
                max: 14.0,
                step: 0.5,
                unit: "days".to_string(),
            },
            ParameterSpec {
                name: "load_scale".to_string(),
                label: "Load scale".to_string(),
                default: 1.0,
                min: 0.25,
                max: 2.0,
                step: 0.05,
                unit: "x".to_string(),
            },
        ],
    )
}
