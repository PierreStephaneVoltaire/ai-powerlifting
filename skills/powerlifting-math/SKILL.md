---
name: powerlifting-math
description: Enforce NoLift's deterministic calculation MCP routing and exact formula semantics for e1RM, plate rounding, DOTS, IPF GL, INOL, specificity, 4D fatigue, ACWR, Banister CTL/ATL/TSB, readiness, competition projections, attempts, and compliance.
---

# Powerlifting Deterministic Math & Formulas

## 1. Mandatory MCP Calculation Routing

ALWAYS call deterministic MCP tools instead of performing mental arithmetic or manual conversions:
- `pl-calculations`:
  - `estimate_1rm(weight_kg, reps, rpe?, rpe_table?)` — `reps` 1-10, `rpe` 6.0-10.0 in 0.5 steps (omitted assumes RPE 10), `rpe_table`: `"rts"` (default) or `"helms"`.
  - `pct_of_max(max_kg, pct)` — `pct` in `0-150` (not `0-1`); returns `raw_kg`, `rounded_2_5_kg`, and `lb`.
  - `calculate_dots(total_kg, bodyweight_kg, sex)` — `sex`: `"male"` or `"female"`.
  - `lb_to_kg(lb)` and `kg_to_lb(kg)` — exact weight unit conversions.
  - `ipf_weight_classes(sex)` — `sex`: `"M"` or `"F"`.
  - `days_until(target_date, label?)` — ISO-8601 `YYYY-MM-DD` countdown.
- `pl-competition`:
  - `calculate_attempts(lift, opener_kg, j1_override?, j2_override?, last_felt?)` — meet-day 2nd/3rd attempt jump calculator.

Note parameter conventions: `ipf_weight_classes` uses `"M" | "F"`, whereas `calculate_dots` uses `"male" | "female"`.

## 2. Exact NoLift Formula Semantics

### Estimated 1RM (e1RM)
- **Primary path**: `e1RM = weight / pct(reps, resolved_RPE)` using the athlete's `rts` (default) or `helms` lookup table (`1-10` reps, `RPE 6.0-10.0` in `0.5` steps; `RIR = 10 - RPE`).
- **Resolution order**: `set.rpe ?? exercise.rpe ?? session.session_rpe` (`session_rpe` applies only to the heaviest completed working set per lift). Omitted RPE defaults to `RPE 10`. Failed sets are ignored individually.
- **Epley fallback**: `weight * (1 + reps / 30)` is ONLY used in non-SBD fatigue intensity resolution when glossary `e1RM` and RPE are unavailable (or `> 10` reps), clamped by category: main/competition `[0.60, 0.95]`, variation `[0.55, 0.90]`, machine/compound `[0.50, 0.85]`, other `[0.45, 0.80]`. Never describe Epley as NoLift's primary e1RM formula.

### Plate & Percentage Rounding (`pct_of_max`)
- `raw_kg = max_kg * pct / 100`
- `rounded_2_5_kg = math.RoundToEven(raw_kg / 2.5) * 2.5` (half-to-even 2.5 kg plate rounding)
- `lb = raw_kg * 2.20462`

### Scoring: DOTS vs. IPF GL vs. Wilks
- **DOTS**: `500 * total / (a + b*bw + c*bw^2 + d*bw^3 + e*bw^4)`
  - Male: `a=-307.75076, b=24.0900756, c=-0.1918759221, d=0.0007391293, e=-1.093e-06`
  - Female: `a=-57.96288, b=13.6175032, c=-0.1126655495, d=0.0005158568, e=-1.0706e-06`
- **IPF GL**: `result * 100 / (A - B * e^(-C * bw))` (`result` = SBD total for classic powerlifting, bench for classic bench):
  - `classic_powerlifting` male: `A=1199.72839, B=1025.18162, C=0.00921`
  - `classic_powerlifting` female: `A=610.32796, B=1045.59282, C=0.03048`
  - `classic_bench` male: `A=320.98041, B=281.40258, C=0.01008`
  - `classic_bench` female: `A=142.40398, B=442.52671, C=0.04724`
- **No Wilks**: NoLift analytics and `pl-rankings` use **DOTS** and **IPF GL**, not Wilks.

### Tonnage, Relative Intensity, Specificity & Muscle Volume
- **Tonnage**: `sum(executed_sets * reps * kg)`.
- **Relative Intensity (RI)**: `RI = weight / E_now` (or ramped/glossary max in template/block evaluation). Buckets: **Heavy** `RI > 0.85`, **Moderate** `0.70 <= RI <= 0.85`, **Light** `RI < 0.70`.
- **Specificity Ratio** (executed sets only):
  - `SR_narrow = sets(lift_transfer >= 0.9) / total_sets` (canonical SBD = `1.0`, pause/tempo/spoto comp variants `>= 0.9`).
  - `SR_broad = (narrow_sets + sum(sets * lift_transfer for remaining sets)) / total_sets`.
  - Block evaluation comp+variations counts transfer `>= 0.50` (missing rule fallbacks: Spoto Press `0.85`, Rack Pull `0.75`, glossary S/B/D category `0.85`).
  - Timeline expected bands (`weeks_to_comp`): `16+` (`0.30-0.50` narrow / `0.60-0.75` broad), `12-16` (`0.40-0.55` / `0.65-0.80`), `8-12` (`0.50-0.65` / `0.75-0.85`), `4-8` (`0.60-0.75` / `0.80-0.90`), `0-4` (`0.70-0.85` / `0.85-0.95`).
- **Weekly muscle sets**: `sum(executed_sets * tier_weight)` with primary `1.0`, secondary `0.5`, tertiary `0.25` (status vs. landmarks: `below_mev`, `productive`, `near_mrv`, `above_mrv`, `unrated`).

### Stimulus-Adjusted INOL
- `raw_set_INOL = sets * reps * transfer / (100 * sqrt((1 - min(I, 0.995))^2 + 0.02^2))` (`transfer = 1.0` for main-lift direct sums).
- `stimulus_adjusted_INOL = raw_INOL * stimulus_coefficient` (default `1.0`; profile override bounded `[0.50, 2.00]` in `calc/inol.rs`, prose range `[0.80, 1.30]`).
- Base personal floors: Squat `1.4`, Bench `1.5`, Deadlift `0.9`. Base ceilings: Squat `3.5`, Bench `5.0`, Deadlift `2.5` (Hristov reference: Squat `1.6-3.5`, Bench `2.0-5.0`, Deadlift `1.0-2.5`).
- Modifiers: **tolerance** (`low 0.85`, `moderate 1.00`, `high 1.15`) and **weekly frequency** (`1d 0.90`, `2d 1.00`, `3-4d 1.10`, `5+d 1.20`) scale **only the ceiling** (clamped `>= floor`); **phase multiplier** (`deload 0.45`, `taper/peak 0.65`, `overreach or RPE >=8.5-9.5 1.25`, `hypertrophy/volume/accumulation 1.10`, `strength 1.00`, early effective weeks `<=2` `0.70`) scales both bounds.

### 4D Fatigue, Fatigue Index, ACWR, Banister, Monotony & Readiness
- **4D per-set fatigue** (default profile `0.3 / 0.3 / 0.5 / 0.3`; `I = min(kg / E_now, 1.0)`, `M = 1 + 0.20 * clamp((RPE - 7) / 3, 0, 1)` when exertion known else `1.0`, `phi(I) = 0` for `I <= 0.60` else `((I - 0.60) / 0.395)^3`):
  - `F_axial = c_axial * kg^1.30 * reps`
  - `F_neural = c_neural * reps * phi(I) * sqrt(kg / 100) * M`
  - `F_peripheral = c_peripheral * kg^1.15 * reps * M`
  - `F_systemic = c_systemic * kg * reps * (1 + 0.30 * I) * M`
  - Weekly normalized ratio divides by chronic 12-week median baseline (`1.0` = typical week).
- **Fatigue Index (FI)**: decaying reservoirs `R_d,t = R_d,t-1 * exp(-ln(2)/half_life_d) + Load_d,t` (defaults `5/6/4/2` days for axial/neural/peripheral/systemic or lift override/learned half-life), `S_d,t = clamp((R_d,t / baseline_d - 1.0) / 0.75, 0, 1)`, `ReservoirStress = 0.60*max(S_d) + 0.40*weighted_mean(S_d)`.
  - `FI = 0.10*fail + 0.12*spike + 0.15*rpe + 0.34*reservoir + 0.10*overload_streak + 0.10*intensity_density + 0.09*monotony`.
  - Zones: Low `< 0.25`, Moderate `0.25-0.44`, High `0.45-0.64`, Very High `>= 0.65`.
- **EWMA ACWR (secondary context, not injury prediction)**: `EWMA_7d / EWMA_28d` per dimension, composite weights `axial 0.30, neural 0.30, peripheral 0.25, systemic 0.15` (renormalized over available dimensions). Zones: `< 0.80` under-training/detraining, `0.80-1.30` steady/sweet spot, `1.30-1.50` rapid increase, `> 1.50` load spike.
- **Banister CTL / ATL / TSB & Taper Quality**: `load_t = 100 * sum(w_d * F_d / B_d)`, `CTL` (42d EWMA), `ATL` (7d EWMA), `TSB = CTL - ATL`.
  - TSB: `< -30` Deep overload, `-30 to -10` Productive fatigue ("Planned overreach" only when active phase is tagged overreach), `-10 to +5` Building, `+5 to +15` Peaking window, `> +15` Detraining risk.
  - Taper Quality (`0-100`): Poor `< 40`, Serviceable `40-59`, Good `60-79`, Excellent `>= 80`.
- **Foster Monotony & Strain**: `Monotony = mean(daily_load) / max(SD(daily_load), 0.10*mean, load_floor)` capped at `7.0` (`> 2.0` high monotony, needs `>= 3` training days; `< 7` observed days flagged `partial`); `Strain = weekly_load * Monotony` (spike `> 1.5 * 4-wk median`).
- **Readiness (70/30)**: `Overall = 0.70*TrainingReadiness + 0.30*ExternalReadiness`; Training inner weights (`0.45*fatigue, 0.30*rpe_drift, 0.25*performance_trend`), External (`0.60*wellness, 0.40*bodyweight`). Missing inputs re-weight available components without penalty (`readiness_confidence`). Thresholds: Green `> 75`, Yellow `50-75`, Red `< 50`.

### Competition Projection, Attempts & Compliance
- **Projection**:
  - Horizon `<= 4 weeks`: `E_now` with explicit uncertainty band.
  - Horizon `> 4 weeks`: `C_max = [E_now + delta_w * lambda_effective * (1 - lambda_effective^n) / (1 - lambda_effective)] * P` (`P` applies only to tapered meet projections; `n = weeks_remaining - taper_weeks - planned_deloads`), `lambda_effective = min(lambda(DOTS) * lambda_multiplier, 0.995)`, clamped to `[E_now, E_now * (1 + ceiling_pct)]` with `ceiling_pct = min(20%, 10% + 0.5% * max(0, weeks_to_comp - 8))`.
  - DOTS breakpoints (piecewise-linear between): `<=250` (`lambda=0.96, P=1.01`), `350` (`0.90, 1.03`), `>=450` (`0.85, 1.05`).
- **PRR Calibration**: `PRR_total = actual_total / projected_total` (all 3 lifts valid; skips `exclude_from_calibration`); `lambda_multiplier = clamp(median(last 3 PRR_total), 0.92, 1.05)` when `>= 2` qualifying meets exist.
- **Attempt Selection**:
  - Meet-day jump calculator (`calculate_attempts`): `attempt_2 = toPlate(opener + j1)` and `attempt_3 = toPlate(attempt_2 + j2)` using `math.RoundToEven(v/2.5)*2.5`; default jumps `10 kg` (or `operator_prefs.attempt_jumps`), halving `j2` rounded to 2.5 kg if `last_felt == "hard"`; warns if `opener < 0.70 * current_max` or `attempt_3 > current_max`.
  - Block-projection attempts: `attempt_k = round_to_2.5(C_max * pct_k)` with defaults Opener `90%`, Second `95.5%`, Third `100%`.
- **Compliance**: `session_compliance = completed_sessions / planned_sessions * 100`, `set_compliance = executed_sets / planned_sets * 100`, `volume_compliance = executed_volume / planned_volume * 100`. **All weeks count** — deloads and programmed breaks are NOT excluded.
