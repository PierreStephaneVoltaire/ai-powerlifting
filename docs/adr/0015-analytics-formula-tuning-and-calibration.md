# ADR 0015 — Sourced analytics formula tuning and bug remediation

**Status** Accepted (Pass 2 — Finalized for implementation) · **Date** 2026-11-28

**Target feature branch:** `feature/adr-0015-formula-tuning`

## Context

`docs/nolift-review-brief.md` (Section 1) raised 16 formula critiques from documentation and frontend files without auditing the Rust analytics engine (`src/services/analytics/src/calc/*.rs`). Direct code inspection plus an empirical backtest against real production training data (**n = 442 completed sessions / 121 active weeks** and live cached reports) confirmed the core mathematical issues and uncovered **eight additional deterministic bugs (`NEW-1`–`NEW-8`)** in production.

Every formula adjustment below is grounded in primary peer-reviewed sports-science or anthropometric literature and calibrated against real historical training behavior. Out-of-sample weight optimization is intentionally deferred to ADR 0016's time-blocked validation harness to avoid overfitting to the 121-week exploration dataset.

---

## 1. Verified production bugs fixed unconditionally (`NEW-1`–`NEW-8`)

| ID | Bug & location | Observed production impact | Required fix |
|---|---|---|---|
| **NEW-1** | `src/services/runtime/calculation_constants.json:3,13,23,33,43`, `util.rs:56`, `calculations.ts:9`: all 1-rep singles (`1-6`..`1-10`) map to `1.0`, and half-RPEs (`6.5`–`9.5`) truncate to integers | 65 logged 2025–2026 submax singles underestimated by `-10.9 kg` (RTS) to `-13.0 kg` (Helms); same-day RPE 8 & 9 singles diverged by 5+ kg | Replace with full sourced 0.5-RPE lookup tables (`rts` default, `helms` selectable); key explicitly by half-RPE without integer truncation |
| **NEW-2** | `src/services/analytics/src/calc/landmarks.rs:157,175-198`, `sections/fatigue_readiness.rs:149`: mixes S/B/D via `deload::best_primary_e1rm`, starves `fatigue_index`/`readiness` with 1-week slices, and passes block-only `completed_history` instead of `full_history` | Live cached reports returned `"Need at least 12 weeks"` despite 121 real weeks; cross-lift mixing skewed Bench MV/MEV (`4.5 → 6.2`) | Pass `full_history` from `sections/fatigue_readiness.rs`; filter weekly e1RM strictly per target `lift` |
| **NEW-3** | `src/services/analytics/src/calc/readiness.rs:40,93,155,266-267`: missing wellness, bodyweight, and performance return literal `0.5` penalty instead of re-weighting | Distorted **82.6%** of historical weeks by mean **6.3 pts** (max 12.9 pts); fixing re-weighting improved next-week RPE (`-0.217 → -0.294`) and failure (`-0.158 → -0.215`) correlations | Return `Option<f64>` from all 3 helpers so missing components re-weight cleanly and `readiness_confidence` reflects actual coverage |
| **NEW-4** | `e1rm.rs:80`, `deload.rs:38`, `readiness.rs:75`, `banister.rs:312-331`: ignore per-set/exercise RPE; `weekly_sbd_total` counts failed sets and sums partial-lift weeks | **39.3%** of active weeks omit ≥1 lift, causing live cached decoupling swings of `+36.0%/wk → -38.5%/wk` (38.5% extreme windows) | Resolve RPE via `set.rpe → ex.rpe → heaviest-set session_rpe`; exclude failed sets; compute 6-week Theil-Sen per-lift `%` slopes + z-standardization (drops extreme decoupling windows `38.5% → 1.8%`) |
| **NEW-5** | `src/services/analytics/src/model.rs:18-89`: `Exercise::from_value` ignores per-set `sets_data` arrays | 92 production exercises (30 non-straight top-set + backoff records) flattened to top-set `kg × reps × sets` | Expand `sets_data` into per-set execution rows (respecting per-set `set_statuses`, `kg`, `reps`, `rpe`) for e1RM, volume, INOL, and 4D fatigue |
| **NEW-6** | `src/services/analytics/src/calc/landmarks.rs:258-266`: `MRV` scans ascending from bin `0` upward | 1-set detraining weeks (`prob_negative >= 0.60`) labeled `MRV = 1.0` (`< MV = 4.4`) on squat history | Search `MRV` strictly among bins **above the productive volume range** (`> MAV` or `>= MEV`) |
| **NEW-7** | `src/services/analytics/src/calc/readiness.rs:85-101`: `performance_penalty` averages raw kg across whichever lifts occurred on each day | Bench-only day following a Squat/Deadlift day regressed as a `-100 kg` crash, pinning live cached `performance_trend = 1.0` (100% penalty) | Compute per-lift normalized Theil-Sen slopes over available days for each lift separately, then average |
| **NEW-8** | `src/services/analytics/src/sections/fatigue_readiness.rs:43,59,105`: `fatigue_index` receives block-only `completed_history` while `acwr`/`banister` receive `full_history` | Live cache simultaneously flagged `ACWR = 0.514 (detraining_trend)` + `TSB = +53.9 (Detraining risk)` alongside `FI = 0.475 (high_chronic_load + sustained_overload)` | Seed `fatigue::fatigue_index` (and `readiness::compute` fatigue subcall) from `full_history` consistently across all sections |

---

## 2. Accepted sourced formula decisions

### 2.1 Dual RPE-to-%1RM tables, warmup protection, and unified e1RM display

**Primary sources**:
- Tuchscherer, M. / Reactive Training Systems (RTS) Standard RPE Chart (1–10 reps × RPE 6.0–10.0 in 0.5 increments; 1 rep = `100.0% @10, 97.8% @9.5, 95.5% @9, 93.9% @8.5, 92.2% @8, 90.7% @7.5, 89.2% @7, 87.8% @6.5, 86.3% @6`).
- Zourdos, M. C. et al. (2016), *Journal of Strength and Conditioning Research*, 30(1), 267–275; Helms, E. R. et al. (2016), *Strength and Conditioning Journal*, 38(4), 42–49 (Table 2: RIR-based RPE vs. %1RM across 0.5 RPE steps; 1 rep = `100% @10, 97% @9.5, 95% @9, 93% @8.5, 91% @8, 89% @7.5, 87% @7`, linearly extended to RPE 6.0–6.5 and reps 9–10).

**Implementation specification**:
1. Store both full 0.5-increment tables (`"rts"` and `"helms"`) in `src/services/runtime/calculation_constants.json`.
2. Add an athlete preference **`e1rm_rpe_table: "rts" | "helms"`** (default `"rts"`) in user/program settings.
3. **RPE precedence & warmup protection**:
   - Ignore failed sets individually (do not drop an entire multi-set exercise if earlier sets succeeded).
   - Resolve set RPE in strict order: `set.rpe` → `exercise.rpe` → apply `session.session_rpe` **only to the heaviest completed working set of each lift in that session** (never to lighter warmup sets).
   - Take the **best qualifying e1RM estimate per lift per session** before computing the 42-day P90 baseline (preventing warmup rows from dragging down P90).
4. **Unified single-source display (`CONTEXT.md` invariant)**:
   - Route `AnalysisPage.tsx` weekly e1RM trend and summary cards through the backend-computed estimates (removing divergent frontend substring matching).
   - Display **both** metrics clearly labeled from those same backend estimates: **"Best set in selected window"** and **"42-day baseline (P90)"**.
5. **Reproducibility & cache keys**:
   - Switching `e1rm_rpe_table` recalculates displayed history immediately.
   - Include `e1rm_rpe_table` in all `if-powerlifting-analysis-cache` keys and persist `rpe_table` on saved `projected_at_t_minus_1w` snapshots so post-meet PRR calibration can always reproduce the original estimate.

### 2.2 Stimulus-adjusted INOL & individualized per-lift thresholds

**Primary source**:
- Hristov, H. (2005), *How to Design Strength Training Programs using Prilepin's Table* (base weekly per-lift ranges: `<2.0` light/deload, `2.0–3.0` optimal, `3.0–4.0` shock/overreach, `>4.0` excessive; NoLift per-lift reference ranges: Squat `1.6–3.5`, Bench `2.0–5.0`, Deadlift `1.0–2.5`).

**Implementation specification**:
1. **Fix algebraic cancellation (`inol.rs`)**: Multiply **only** raw INOL by the mechanical leverage coefficient (`adjusted_INOL = raw_INOL * stimulus_coefficient`), and **do not** multiply thresholds by `stimulus_coefficient`.
2. **Re-center mechanical leverage coefficient (`stimulus_prompt.txt`, `stimulus.go`)**:
   - Center `stimulus_coefficient` around **`1.00`** with bounds **`0.80–1.30`** (average mechanics = `1.00`, mechanically harder ROM/leverage `> 1.00`, shorter/advantaged leverage `< 1.00`).
   - **Count recovery frequency once**: Remove recovery frequency/rep-range points from the mechanical leverage coefficient so they are not double-counted.
3. **Separate per-lift personal thresholds (`inol.rs`)**:
   - Derive per-lift (`squat`, `bench`, `deadlift`) personal lower and upper INOL bounds separately from the athlete's reported **`volume_tolerance`** (`low` / `moderate` / `high`) and **recoverable weekly frequency** (`weekly_frequency`), scaled by `phase_multiplier`.
   - Always surface Hristov's **generic reference range** alongside the athlete's personal thresholds in the API payload and UI.
   - Refine personal ceiling/thresholds against per-lift outcomes (rising RPE at comparable loads, failed sets, declining per-lift e1RM). Until sufficient lift-specific history exists to support an empirical ceiling, explicitly report `personal_ceiling_status: "insufficient_evidence"`.
4. **Recovery-aware low-stimulus guardrail**:
   - Suppress `low_stimulus_<lift>` ("add volume") alerts when a lift's INOL sits below the generic reference range **if** recovery signals already indicate strain for that lift (rising RPE drift, elevated lift failure rate, or declining per-lift e1RM).

### 2.3 Landmark-matched ANSUR II anthropometric baselines & profile wiring

**Primary source**:
- Gordon, C. C. et al. (2014), *2012 Anthropometric Survey of U.S. Army Personnel: Methods and Summary Statistics* (**ANSUR II**, Technical Report **NATICK/TR-15/007**, n = 4,082 men, n = 1,986 women):
  - **Crotch height / stature (inseam)**: `0.482` (male, SD ≈ 0.014) / `0.480` (female, SD ≈ 0.015) — replaces unsourced `0.45`.
  - **Trochanterion height / stature (hip-to-floor)**: `0.515` (male) / `0.520` (female).
  - **Span / stature (ape index)**: `1.035` (male) / `1.010` (female) — replaces unisex `1.02`.

**Implementation specification**:
1. Add `leg_length_landmark: "inseam" | "trochanterion" | null` alongside `leg_length_cm` in athlete metadata and UI (`Dashboard.tsx` / settings), displaying clear measurement instructions for both **Inseam (crotch to floor)** and **Hip-to-floor (greater trochanter to floor)**.
2. Keep existing pre-migration `leg_length_cm` values (where `leg_length_landmark` is `null`) marked **pending landmark confirmation**; do not silently compare an unconfirmed measurement against inseam `0.482`.
3. Fix `src/services/lift_profiles/internal/profile/estimate.go` and `service/stimulus.go` so **`sex`** (falling back to the canonical `pl-profile` athlete record when `program.meta.sex` is null, mirroring `pl-analytics` `with_default_sex`) and **`body_fat_range`** are verified and passed reliably into `stimulus_prompt.txt`.

### 2.4 Smooth competition projection, non-circular landmarks, fatigue & recovery

**Primary sources**:
- Pritchard, H. et al. (2015), *Strength Cond J* 37(2):72–83 & Pritchard et al. (2016), *J Strength Cond Res* 30(7):1796–1804 (powerlifting taper: 30–70% volume reduction, intensity maintained >80–85% 1RM, typical 2–5% peaking gain).
- Foster, C. (1998), *Med Sci Sports Exerc* 30(7):1164–1168 (Monotony & Strain).
- Banister, E. W. et al. (1975) & Busso, T. (2003), *Med Sci Sports Exerc* 35(7):1188–1195 (Fitness-Fatigue Model).
- Williams, S. et al. (2017), *BJSM* 51(3):209–210 (EWMA ACWR) & Impellizzeri, F. M. et al. (2020), *IJSPP* 15(6):907–913 (mathematical coupling critique).

**Implementation specification**:
1. **Competition projection (`projection.rs`)**:
   - **Horizons `<= 4 weeks`**: Project from **`E_now` with an explicit uncertainty band** (empirically validated: `E_now` beat extrapolated models at `+4w`, MAE `18.6 kg` vs `20.8–27.8 kg`).
   - **Horizons `> 4 weeks`**: Apply geometric diminishing-returns decay with **continuous piecewise-linear DOTS interpolation (`250 → 450`)** (`lambda` `0.96 → 0.85`, `P` `1.01 → 1.05`, clamped at endpoints).
   - Compute 90-day progression slopes over **`full_history`** (damping early-block Week 1–4 ramp-up spikes that previously produced `+10–12 kg/wk` slopes).
   - Reserve peaking multiplier **`P`** strictly for **tapered meet projections** (never unpeaked gym horizons).
   - Add **`exclude_from_calibration: boolean`** on Competition Entries (to exclude meets with sandbagged or bombed lifts). Keep PRR **global** (`PRR_total`) and fix `docs/FORMULAS.md` to match code.
2. **Volume landmarks (`landmarks.rs`)**:
   - Use full per-lift history (`NEW-2`) and search `MRV` strictly above the productive volume range (`NEW-6`).
   - Replace circular volume-derived `next_week_fi >= 0.55` MRV gating with **outcome-based non-circular signals**: subsequent per-lift e1RM decline (`prob_negative >= 0.60`), rising per-lift RPE residual drift, and failed-set rate.
   - Defer fractional indirect/accessory set counting to a future iteration.
3. **Fatigue, ACWR, recovery overrides, and UI clarity**:
   - Keep absolute-load scaling (`weight^1.30`, `weight^1.15`) and align history windows across `fatigue_index`, `acwr`, and `banister` (`NEW-8`).
   - De-emphasize **ACWR** in the Analysis UI (secondary/collapsible detail with Impellizzeri et al. 2020 coupling note, reflecting `ACWR ↔ TSB r = -0.79`).
   - Add an optional per-lift **`recovery_half_life_days`** override on `LiftProfile`; label manual overrides explicitly (`source: "manual_override"`) and render uncertainty intervals on empirically learned estimates.
   - Fix `AnalysisPage.tsx` per-week deltas (DOTS, IPF GL, bodyweight, sleep, nutrition) to divide by elapsed calendar weeks `(lastDate - firstDate) / 7`.
   - Reconcile `docs/FORMULAS.md` and `src/frontend/src/constants/formulaDescriptions.ts` (including exact readiness inner weights).
4. **Statistical validation handoff to ADR 0016**:
   - Empirical weight tuning (specifically testing higher weight on `rpe_stress`, which showed `rho = +0.535` with next-week failures) will be evaluated in ADR 0016 using **time-blocked cross-validation** with L2 shrinkage toward current weights, holding out the **latest ~20 weeks** from further tuning and reserving newly logged future weeks as a genuinely unseen out-of-sample test set.

---

## 3. File-ownership boundary (parallel branch isolation)

Owns exclusively:
- `src/services/runtime/calculation_constants.json`
- `src/services/analytics/src/{model.rs,util.rs,analysis.rs,sections/fatigue_readiness.rs,sections/overview.rs,sections/peaking.rs,calc/*}` + Rust unit/parity/snapshot tests
- `src/services/lift_profiles/internal/{profile/estimate.go,service/stimulus.go,service/stimulus_prompt.txt}`
- `src/frontend/src/{utils/calculations.ts,utils/rpe.ts,constants/formulaDescriptions.ts,pages/AnalysisPage.tsx,pages/Dashboard.tsx,components/analysis/*}`
- `docs/FORMULAS.md`

**Zero file overlap** with ADR 0013 (frontend SSR server), ADR 0014 (security hardening), ADR 0016 (data pipeline / MLOps), or ADR 0017 (custom analytics frames).
