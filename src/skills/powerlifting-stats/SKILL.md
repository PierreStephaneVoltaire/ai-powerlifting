---
name: powerlifting-stats
description: Interpret NoLift powerlifting analytics, progression trends, RPE drift, strength-fatigue decoupling, accessory ROI, cross-block correlations, and OpenPowerlifting cohort percentiles without recalculating deterministic outputs or misreading noisy logs.
---

# Powerlifting Statistical Analysis & Interpretation

Always ground statistical claims in NoLift's deterministic MCP outputs. Never recompute regressions, correlations, percentiles, INOL, fatigue, or projections in prose.

## 1. Deterministic MCP Routing

Consume these tools directly instead of manual math:
- `analytics.weekly`: window e1RM baselines, deload flags, INOL, specificity, 4D fatigue, Fatigue Index, ACWR, Banister CTL/ATL/TSB, monotony/strain, decoupling, readiness, compliance, and meet projection.
- `analytics.lifetime`: cross-block Kendall `tau-b`, Spearman `rho`, tertile tolerance bands, `worked` / `did_not_work` signals, and `current_vs_history`.
- `analytics.compare`: side-by-side block metrics and deltas.
- `analyze_progression`: 90-day effective-week Theil-Sen slope, Kendall `tau`, and MAD `fit_quality` for an exercise or lift.
- `analyze_rpe_drift`: Theil-Sen slope of `actual_rpe - phase_target_midpoint` (or raw RPE fallback).
- `analyze_powerlifting_stats`: cohort rank, `beat`, `tied`, `percentile`, `pct_of_max`, `pct_of_mean`, `median`, `mean`, `max`, and `dataset_size`.
- `powerlifting_ranking_percentile`: recent 2-year empirical percentiles (`global`, `national`, `regional`), `weight_class_label`, and `meta` sample counts (`global_n`, `national_n`, `regional_n`).

If a tool returns `insufficient_data` or omits a metric because an operational gate is unmet, state the missing gate explicitly instead of guessing or interpolating.

## 2. Noisy-Log & Periodization Hygiene

- **Gaps and rotation are normal**: missing weeks, dashes (`-`), 1-2x/week or biweekly frequencies, rotating accessories, and partial boundary weeks are standard periodization. Never call a program "sporadic", "inconsistent", "random", or "unstructured", and never treat gaps as data corruption.
- **Executed vs. planned sets**: only executed sets (`completed` or `failed` in completed/logged sessions) count toward volume, INOL, specificity, fatigue, and compliance; failed sets are excluded individually when computing qualifying e1RMs.
- **Planned `load_type` rules**:
  - `load_type: "rpe"`: intensity-regulated prescription. NEVER treat as `0 kg`. Use deterministic relative intensity when provided, otherwise cite prescribed RPE.
  - `load_type: "absolute"`: use `kg` directly.
  - `load_type: "unspecified"`: count sets only; treat load-based intensity and tonnage as missing.
  - Do not sum `absolute` and `rpe` prescriptions into one tonnage figure unless both resolve to the same intensity basis. Respect fixed-load RPE ceilings as readiness caps, not observed exertion.
- **Deload vs. break vs. stagnation**:
  - Break week: `volume_load == 0`.
  - Deload week: requires BOTH low volume (`< 0.65 *` 4-week rolling non-deload median when SBD present; `< 0.75 *` without SBD) AND low intensity confirmation (all primary RPEs `<= 6.0` OR best primary e1RM down `>= 10%` vs. prior 2 non-deload weeks). Stagnation alone is never a deload.
- **Operational sample gates**:
  - Current e1RM baseline: `>= 3` qualifying estimates per lift in 42 days, and `>= 2` lifts for session-derived maxes.
  - Block evaluation: `>= 2` completed sessions (set `insufficient_data` only below 2).
  - Progression rate: `>= 2` effective training weeks.
  - RPE drift: `>= 3` completed sessions with RPE data.
  - Cross-block correlation (`analytics.lifetime`): `MIN_PAIRS = 3` blocks (`LOW_N < 5`); `worked`/`did_not_work` signals require `n >= 4` and `|tau| >= 0.3`.
  - Volume landmarks (MV/MEV/MAV/MRV) and empirical INOL ceiling: `>= 12` clean history weeks (confidence: `12-17` low, `18-25` medium, `26+` high).
  - Strength-fatigue decoupling: `>= 6` weekly windows.

## 3. Non-Parametric Trends & Baselines

- **Progression rate**: Theil-Sen median slope (`kg/week`) of weekly best qualifying e1RM over **effective weeks** (90-day cutoff across blocks, deload/break weeks excluded). Always inspect `kendall_tau` (`-1` to `1`) and normalized MAD `fit_quality` (`1 - MAD(residuals) / MAD(series)`, `0` to `1`) alongside `slope_kg_per_week`; a large slope with low `fit_quality` or near-zero `tau` is noise. Calendar-week dashboard rates divide by elapsed calendar weeks and differ from effective-week slopes.
- **RPE drift**: Theil-Sen slope of `actual_rpe - phase_target_midpoint` (raw RPE when no phase target exists), paired with `kendall_tau` and `fit_quality`:
  - `slope >= +0.1/wk`: **fatigue** (RPE rising at intended loads).
  - `slope <= -0.1/wk`: **adaptation** (getting stronger at intended loads).
  - `|slope| < 0.1/wk`: **stable**.
- **Outlier-resistant 42-day P90 baseline**: current maxes take the **90th percentile** of qualifying session-best e1RMs over the last 42 days to dampen one-off inflated sets; real competition results override estimates when present.
- **Strength-fatigue decoupling**: trailing 6-week z-standardized divergence `Decoupling = z(e1RM_pct_slope) - z(FI_slope)`. Values `< 0` indicate fatigue-dominant conditions; `< 0` for **3 consecutive windows** triggers `decoupling_fatigue_dominant` (fatigue outpacing strength gains).

## 4. Correlation, Multiplicity & Confounding

- **Within-block Accessory ROI**: Pearson `r` between weekly accessory volume and next-week competition lift `delta_e1RM` (`>= 3` paired weeks).
  - `|r| >= 0.60` with `>= 4` weeks observed: **strong** statistical signal.
  - `0.30 <= |r| < 0.60`: **moderate** (supporting evidence only).
  - `|r| < 0.30` or `< 3` weeks: **weak / noisy**.
- **Cross-block `analytics.lifetime`**:
  - Kendall `tau-b` (`MIN_PAIRS = 3`, `LOW_N < 5`): `|tau| >= 0.6` **strong** (signals also treat `p < 0.05` as strong), `0.4 <= |tau| < 0.6` **moderate**, `< 0.4` **weak**; direction is `positive` (`tau > 0.1`), `negative` (`tau < -0.1`), or `none` (`|tau| <= 0.1`). Reported alongside Spearman `rho` (`t`-test p-value).
  - Tertile tolerance bands split block exposures into `low`, `mid`, and `high` thirds (for `n >= 3`) and identify `stall_onset` where stalled or regressed blocks appear above `positive_range.max`.
- **Plausibility & confound gates (mandatory)**:
  1. **Anatomical plausibility**: require `lift_transfer` or primary/significant secondary muscle overlap with the target lift. Any high `r`/`tau` on an anatomically unrelated exercise is a false positive — reject it.
  2. **Temporal precedence & session placement**: check whether accessory dose changes precede `delta_e1RM`, and whether the accessory sits before vs. after the main lift in the same session.
  3. **Main-lift & prior-48h confounds**: always check whether the competition lift's own volume/intensity rose simultaneously and whether prior-48h fatigue or overlapping muscle sets explain RPE or e1RM shifts.
  4. **External context**: diet/caloric deficit (maintenance during a cut is a win), bodyweight shifts, sleep, session comments, and chronological program notes explain variance without overriding coherent training metrics.
  5. **Multiplicity**: treat single-block or `low_n` (`< 5`) correlations as directional priors, not causal proof; do not repeat generic "correlation is not causation" boilerplate.

## 5. Cohort Percentiles (`pl-rankings`)

- Empirical percentile formula: `round_half_even(strictly_below / n * 100)` (`rank = n - beat`).
- `powerlifting_ranking_percentile` restricts to the most recent 2-year window, requires `MIN_POOL = 10` per metric pool (`pool.len() >= 10`), and reports `top10_mean_*` (computed as top-quartile mean when `n >= 10`).
- Always cite the exact cohort filters (`sex` / `sex_code`, `weight_class_label`, `equipment`, `age_class`, `federation`, `country`, `region`, `year`, `event_type`, `min_dots`) and exact sample counts (`dataset_size`, `n`, `global_n`, `national_n`, `regional_n`).
