# Formulas

Math-heavy breakdown of every deterministic formula in the portal. For each one:
the equation, the variables, the thresholds, **what's different from the textbook/
original version**, and the **pros and cons** of the chosen approach.

The canonical formula prose in the app lives in
`src/frontend/src/constants/formulaDescriptions.ts`. Where that prose and this doc
disagree, the code wins.

A guiding principle across all of these: **training logs are noisy**, and the
portal is **athlete-specific** rather than textbook-generic. Most customizations
exist to be robust to bad data or to avoid a one-size-fits-all assumption.

---

## Table of contents

1. [Estimated 1RM and current max selection](#1-estimated-1rm--current-max-selection)
2. [Deload detection and effective weeks](#2-deload-detection--effective-weeks)
3. [Progression rate](#3-progression-rate)
4. [Volume / intensity correlation](#4-volume--intensity-correlation)
5. [RPE drift](#5-rpe-drift)
6. [Fatigue model (4 dimensions)](#6-fatigue-model-4-dimensions)
7. [Fatigue index](#7-fatigue-index)
8. [Stimulus-adjusted INOL](#8-stimulus-adjusted-inol)
9. [ACWR](#9-acwr)
10. [Volume landmarks (MV / MEV / MAV / MRV)](#10-volume-landmarks)
11. [Specificity ratio](#11-specificity-ratio)
12. [Banister CTL / ATL / TSB, monotony, strain, taper quality](#12-banister-ctl--atl--tsb-monotony-strain-taper-quality)
13. [Relative intensity distribution](#13-relative-intensity-distribution)
14. [Readiness score](#14-readiness-score)
15. [Competition projection](#15-competition-projection)
16. [Projection calibration (PRR)](#16-projection-calibration-prr)
17. [Attempt selection](#17-attempt-selection)
18. [DOTS score](#18-dots-score)
19. [IPF GL score](#19-ipf-gl-score)
20. [Compliance](#20-compliance)
21. [Strength-fatigue decoupling](#21-strength-fatigue-decoupling)

---

## 1. Estimated 1RM and current max selection

Used by: backend current maxes, meet projection, INOL / ACWR / RI distribution,
and the frontend e1RM display. All use the selected athlete RPE table.

### Equation

```text
e1RM = weight / RPE_TABLE[(reps, resolved_RPE)]
resolved_RPE = set.rpe ?? exercise.rpe ?? session.session_rpe on the
  heaviest completed working set for that lift in the session
No RPE = RPE 10
```

### Selection rules

- ignore failed sets individually, retaining successful sets in the exercise
- session RPE applies only to the heaviest completed working set per lift
- take each lift's best qualifying estimate per session over the last **42 days**
  and select sorted index `min(floor(n * 0.9), n - 1)` (`p90_baseline`)
- at **10 or fewer sessions** in the 42-day window (typical for 1x/week deadlift
  or 1–1.5x/week squat), `floor(n * 0.9)` equals `n - 1`, so `p90_baseline`
  equals the **best session in the 42-day window**; it only skips the single
  highest session at **11+ sessions**
- typo and outlier protection relies on **failed-set exclusion** and the **>15%
  save-time confirmation prompt** rather than percentile filtering at low
  frequencies
- require at least **3 qualifying estimates** per lift
- require at least **2 lifts total** for a session-derived current-max object
- **real competition results override estimates** when available
- the athlete setting selects the full half-RPE `rts` or `helms` table, defaulting
  to `rts`

### Variables

| Name | Description |
|------|-------------|
| `weight` | Load lifted in kg |
| `reps` | Repetitions performed |
| `rpe` | Rate of Perceived Exertion (6-10) |
| `pct` | RPE-table % of 1RM (RPE 10 column when RPE is omitted) |

### What's different

Textbook e1RM (Epley, Brzycki, Lombardi) is a single closed-form equation fitted
to broad populations. Here it is **not used as the primary truth path**. Instead:

- a sourced 1-10 rep by RPE 6.0-10.0 table is used, including half-RPE steps
- `p90_baseline` uses `min(floor(n * 0.9), n - 1)` over per-session bests in the
  last 42 days (equal to the best session at `n <= 10`, skipping only the single
  highest session at `n >= 11`)
- failed-set exclusion and a >15% save-time confirmation prompt guard against
  logged typos and extreme outliers
- real meet results override estimates

### Pros

- More accurate for lifters who already log RPE (no need to back-fit an
  equation).
- Failed-set exclusion and the >15% save-time confirmation prompt catch unit
  mix-ups and typos immediately before they enter analytics.
- At high session frequencies (11+ sessions in 42 days), `p90_baseline` also
  skips the single highest session.
- Meet results are the ground truth and win when present.

### Cons

- Missing RPE uses the RPE 10 column.
- At typical squat/deadlift frequencies (10 or fewer sessions in 42 days),
  `p90_baseline` does **not** filter out one-off inflated completed sets on its
  own; it returns the best session in the window.
- The 3-estimate / 2-lift gates mean early in a program the card can be empty.

---

## 2. Deload detection and effective weeks

Used by: progression rate, effective training week count, projection logic, the
deload info block on the Analysis page.

### Rules

```text
A week is a BREAK if volume load == 0.

A week is a DELOAD if:
  1. weekly volume load is below a rolling median threshold, AND
  2. intensity confirms it was intentionally easy
```

### Thresholds

- Volume threshold **with** squat/deadlift present: less than `0.65 * median(previous
  rolling non-deload weeks)`
- Volume threshold **without** squat/deadlift: less than `0.75 * median(...)`
- Intensity confirmation (either):
  - all primary-lift RPEs at most 6, **or**
  - best primary-lift e1RM dropped at least 10% vs the previous two non-deload weeks
- **Stagnation alone does not count as a deload.**

### What's different

Most apps either (a) never detect deloads and let them flatten progression, or
(b) flag any low-volume week as a deload. This does neither:

- it requires **both** low volume **and** low intensity evidence
- it uses a **rolling median of prior non-deload weeks** (relative to *your*
  load, not a fixed cutoff)
- a week where you simply didn't progress is **not** labeled a deload

### Pros

- Deliberate easy weeks don't artificially flatten your progression slope.
- The intensity gate prevents a heavy low-volume week (e.g. a peaked single)
  from being misread as a deload.

### Cons

- Needs a few weeks of history before the rolling median is meaningful.
- The 10% e1RM drop is a heuristic; an off week could look like a deload.

---

## 3. Progression rate

Used by: per-lift breakdown, meet projection.

### Equation

```text
For each effective training week:
  best_weekly_e1RM = max(qualifying e1RMs in that week)

slope = Theil-Sen(best_weekly_e1RM ~ effective_week_index)
kendall_tau = KendallTau(effective_week_index, best_weekly_e1RM)
fit_quality = 1 - MAD(residuals) / MAD(series)
```

- Cutoff: last **90 days** of full program history, across blocks.
- Only completed/logged sessions count.
- Deload and break weeks are excluded (effective-week indexing).
- The weekly point uses the **best** qualifying set, not the average.
- Dashboard deltas divide change by elapsed calendar weeks between dates, so
  calendar-week display rates are distinct from this effective-week slope.

### Variables

| Name | Description |
|------|-------------|
| `e1RM` | Estimated 1RM per session |
| `effective_week` | Week index excluding deloads/breaks |
| `slope` | kg per week rate of change |
| `kendall_tau` | Rank correlation between effective week and e1RM (-1 to 1) |
| `fit_quality` | Normalized MAD fit quality (0-1) |

### What's different

Textbook progression is often a plain OLS (least-squares) slope on raw weeks.
This uses **Theil-Sen** (median of pairwise slopes) and **effective weeks**.

### Pros

- **Robust to outliers**: Theil-Sen ignores a single huge or terrible session.
- **Effective-week indexing** prevents deliberate deloads from flattening the
  slope.
- `kendall_tau` + `fit_quality` tell you whether the slope is trustworthy at all
  (a slope on noise is useless).

### Cons

- Theil-Sen is O(n^2): fine for 90 days of weeks, not for huge series.
- The "best set per week" point can still be noisy if a week has one fluke set;
  failed-set exclusion and the >15% save-time confirmation prompt help guard
  against logged outliers upstream (and `p90_baseline` only drops the single
  highest session at 11+ sessions in 42 days).

---

## 4. Volume / intensity correlation

Used by: per-lift volume and intensity percent-change display, accessory ROI
prior for the correlation AI.

### Equation

```text
weekly_volume = sum(sets * reps * kg) for the exercise in that week
weekly_avg_intensity = mean(kg) for that exercise in that week
pearson_r = corr(weekly_volume, weekly_avg_intensity)
```

- Requires at least **3 weeks** of data.

### What's different

Nothing structurally: this is a standard Pearson correlation. The customization
is that it's computed **per exercise per week** and feeds the AI's accessory ROI
analysis as a prior, rather than being a standalone verdict.

### Pros / cons

- Pro: cheap, interpretable, gives the AI a grounded signal.
- Con: Pearson is sensitive to outliers and assumes linearity; with only 3 weeks
  it's directional at best.

---

## 5. RPE drift

Used by: per-lift breakdown, readiness score, flags.

### Equation

```text
If phase target RPE ranges exist:
  residual = actual_session_rpe - phase_target_midpoint
  slope = Theil-Sen(residual ~ week)
Else:
  slope = Theil-Sen(actual_rpe ~ week)

kendall_tau = KendallTau(week, residual_or_raw_rpe)
fit_quality = 1 - MAD(residuals) / MAD(series)
```

### Thresholds

| Label | Condition | Meaning |
|-------|-----------|--------|
| Fatigue | `slope >= 0.1` | RPE rising at the same loads |
| Adaptation | `slope <= -0.1` | Getting stronger at the same loads |
| Stable | `abs(slope) < 0.1` | No significant trend |

### What's different

Textbook RPE tracking plots raw RPE over time. This compares RPE to the
**phase target midpoint** (`(target_rpe_min + target_rpe_max) / 2`), so it
measures drift against the *intended* difficulty, not absolute RPE.

### Pros

- Rising RPE at the same planned difficulty is a real fatigue signal: raw RPE
  trend can't distinguish that from a deliberately harder phase.
- Falls back to raw-RPE slope when no phase target exists.

### Cons

- Requires accurate phase target RPE ranges to be useful.
- The 0.1 RPE/week threshold is a heuristic.

---

## 6. Fatigue model (4 dimensions)

Used by: fatigue dimensions table, fatigue index spike path, ACWR.

### Equation

```text
I = weight / e1RM                       (intensity ratio)
phi(I) = 0                              if I <= 0.60
phi(I) = ((I - 0.60) / 0.40)^3         otherwise

F_axial      = profile.axial      * weight^1.30 * reps
F_neural     = profile.neural     * reps * phi(I) * sqrt(weight / 100)
F_peripheral = profile.peripheral * weight^1.15 * reps
F_systemic   = profile.systemic   * weight * reps * (1 + 0.30 * I)
```

### Implementation notes

- Exercise names go through one normalizer everywhere (lowercase, trim, strip
  parentheticals, singularize each word), the same one the frontend uses.
- Only squat, bench, deadlift get a direct current-max lookup for `I`.
- Non-SBD exercises use the glossary e1RM when present, then an RPE-based
  estimate, then a category default.
- Weekly totals multiply per-set values by `sets`.
- Missing glossary fatigue profiles fall back to category defaults.
- Each weekly total is also reported as `normalized`: the ratio to the athlete's
  chronic weekly baseline per dimension (median of the last 12 complete weeks of
  full history, all blocks). 1.0 is a typical week.

### What's different

Textbook fatigue is a single number (usually tonnage or training stress score).
This splits fatigue into **four dimensions** with **nonlinear** per-set scaling:

- `axial` and `peripheral` scale super-linearly with load (`^1.30`, `^1.15`)
- `neural` is **intensity-gated** by the cubic `phi(I)`: it's zero below 60%
  and ramps hard near-maximal
- `systemic` scales with load x reps x intensity

### Pros

- A heavy single and a high-rep accessory set produce *different kinds* of
  fatigue, not just different magnitudes.
- The neural gate means a light high-rep day doesn't read as "neurally fatiguing."

### Cons

- The per-dimension profile coefficients come from the glossary/AI estimation:
  quality depends on those inputs.
- The `^1.30` / `^1.15` exponents are tuned heuristics, not derived from
  physiology directly.

---

## 7. Fatigue index

Used by: the current fatigue state card.

### Equation

```text
R_d,t = R_d,t-1 * exp(-ln(2) / half_life_d) + Load_d,t
S_d,t = clamp((R_d,t / baseline_d - 1.0) / 0.75, 0, 1)
ReservoirStress = 0.60 * max(S_d) + 0.40 * weighted_mean(S_d)

FI = 0.10*fail + 0.12*spike + 0.15*rpe + 0.34*reservoir
   + 0.10*overload_streak + 0.10*intensity_density + 0.09*monotony
```

Each lift uses its manual `recovery_half_life_days` when set and its learned
half-life when available. The lift's load decays at that rate in each dimension.
Other load uses the dimension defaults. The lift profile labels manual overrides
and renders the uncertainty interval for learned estimates supplied by the
offline empirical estimation job.

### Thresholds

| State | Range |
|-------|-------|
| Low | less than 0.25 |
| Moderate | 0.25 - 0.44 |
| High | 0.45 - 0.64 |
| Very high / overreaching risk | at least 0.65 |

### What's different

Most fatigue indices are dominated by chronic load. This combines **seven
components** (failures, acute spikes, RPE, decaying reservoirs, overload streaks,
intensity-density, and monotony) and crucially the **reservoir** component uses
`max(S_d)` weighted at 0.60 so a **localized** dimension overload isn't diluted
away by quiet lifts in other dimensions.

### Pros

- A single blowout session or one overloaded fatigue dimension surfaces even if
  the rest of the week was easy.
- Half-life decay means recent work matters more than old work.

### Cons

- Many weights to tune; they're hand-set, not learned.
- Requires the 4-dimension per-set model above as input.

---

## 8. Stimulus-adjusted INOL

Used by: INOL card, AI paths.

### Equation

```text
raw_set_INOL = reps / (100 * sqrt((1 - min(intensity_ratio, 0.995))^2 + 0.02^2))
raw_weekly_INOL = sum(raw_set_INOL * sets)
stimulus_adjusted_INOL = raw_weekly_INOL * stimulus_coefficient
```

- `stimulus_coefficient` comes from the `LiftProfile` of the same lift. Positive
  finite profile values are clamped to `0.50–2.00` (with lift-profile mechanics
  estimation centered at `1.00` in `0.80–1.30`); when unset or non-positive, the
  coefficient defaults to `1.0` with source `default`.
- The lift of an exercise comes from the glossary `lift_transfer` (a transfer of
  at least 0.9 counts toward that lift; canonical SBD names are 1.0).
- Output per lift: `raw`, `adjusted`, `coefficient`, `coefficient_source`.
- Trend-pressure baselines (previous 4 weeks of volume and relative intensity)
  use the athlete's full history, not only the selected block.

### Thresholds

Only raw INOL is multiplied by the mechanical stimulus coefficient. Thresholds
are not multiplied by this coefficient. Recovery frequency and rep-range points
do not contribute to the mechanics coefficient.

| Label | Low | High |
|-------|-----|------|
| Underwork | below personal per-lift lower threshold | - |
| Sweet spot | at least lower threshold | at most upper threshold |
| Overreach | - | above personal per-lift upper threshold |

Hristov's generic reference ranges are
squat `1.6–3.5`, bench `2.0–5.0`, deadlift `1.0–2.5`. Empirical personal
ceilings require at least 12 adjacent lift-week outcomes, three recovery
observations below the ceiling, and three observations in a higher 0.5-INOL bin
with at least 60% strain. Otherwise `personal_ceiling_status` is
`insufficient_evidence`. Low-stimulus volume alerts are suppressed when that
lift already has strain signals.

Base personal floors default to 1.4 for squat, 1.5 for bench, and 0.9 for
deadlift. An explicit per-lift lower threshold replaces that default. Base
ceilings default to the generic upper bounds above, and an explicit per-lift
upper threshold replaces its corresponding default. Volume tolerance
(`low` 0.85, `moderate` 1.00, `high` 1.15) and recoverable weekly frequency
(1 day 0.90, 2 days 1.00, 3–4 days 1.10, 5+ days 1.20) scale the upper bound.
The result is clamped to at least the lower bound. A qualifying empirical
ceiling replaces the scaled upper bound. The phase multiplier then scales both
bounds.

### What's different

Standard INOL is a single formula for all lifts. This multiplies raw INOL by a
bounded, per-lift mechanical stimulus coefficient so the same work can reflect
individual lift mechanics. Personal thresholds are separate from that coefficient.

### Pros

- Acknowledges that lifters respond differently to volume on different lifts.
- The thresholds are per-lift, not global.

### Cons

- Depends on the athlete's mechanics profile.
- Adds a tuned parameter where INOL had none.

---

## 9. ACWR

Used by: fatigue/readiness.

The Analysis UI keeps ACWR secondary and explains the mathematical coupling
critique described by Impellizzeri et al. (2020). Interpret it as workload
context rather than an injury-risk prediction.

### Equation

```text
EWMA_acute_d,t   = 0.25 * load_d,t + 0.75 * EWMA_acute_d,t-1
EWMA_chronic_d,t = (2/29) * load_d,t + (27/29) * EWMA_chronic_d,t-1
ACWR_d           = EWMA_acute_d,t / EWMA_chronic_d,t
composite        = sum(w_d * ACWR_d) / sum(w_d)   (only dimensions with a ratio)
w                = axial 0.30, neural 0.30, peripheral 0.25, systemic 0.15
```

- Computed from the athlete's full session history (all blocks); the selected
  window only limits what is displayed.
- A dimension without a ratio (no chronic load) is excluded and the remaining
  weights are renormalised (`weights_used`).
- Each dimension exposes `acute`, `chronic` and `value` (the ratio).
- The "expected during planned overreach" suffix is added only to elevated zones
  (rapid increase, load spike), and only when the active phase of the block is
  explicitly tagged as overreach (phase name or intent contains "overreach").

### Thresholds

| Zone | ACWR |
|------|------|
| Detraining trend | below 0.80 |
| Steady load | 0.80 - 1.30 |
| Rapid increase | 1.30 - 1.50 |
| Load spike | above 1.50 |

### What's different

Nothing structurally: standard acute:chronic workload ratio. The customization
is that the *load* feeding it is the **4-dimension fatigue model** output, not
raw tonnage, so the ratio reflects stress dimensions rather than just volume.

### Pros / cons

- Pro: more physiologically meaningful than tonnage-based ACWR.
- Con: inherits the fatigue model's tuning and glossary-profile dependency.

---

## 10. Volume landmarks

Used by: volume landmarks card.

### Equation

```text
weekly_sets_bin = floor(weekly_sets / 2) * 2
MV  = first bin with delta_e1rm >= 0
MEV = first bin with delta_e1rm > 0
MAV = bin with max delta_e1rm
MRV = first bin above MAV where outcome-based recovery signals indicate strain
```

### Confidence by history length

| Confidence | Weeks |
|------------|-------|
| Low | 12 - 17 |
| Medium | 18 - 25 |
| High | 26+ |

### What's different

Textbook landmarks (Reinaro/Helms) are fixed heuristics. These are derived from
your own per-lift history. MRV is searched only above the productive
range and uses subsequent per-lift e1RM decline, rising RPE residual drift, or
failed-set rate. It does not use next-week fatigue/readiness as a circular gate.

### Pros

- Personalized to your response curve.
- Outcome signals avoid defining high volume from a fatigue score that itself
  depends on training volume.

### Cons

- Needs a lot of clean history (12+ weeks minimum).
- Binning into 2-set buckets is coarse for low-volume weeks.

---

## 11. Specificity ratio

Used by: peaking section, comp alignment.

### Equation

```text
SR_narrow = sets with lift_transfer >= 0.9 / total sets
SR_broad  = (narrow sets + sum(sets * lift_transfer) over the rest) / total sets
```

`lift_transfer` comes from the glossary (`{squat, bench, deadlift}`, 0 - 1; an
exercise's transfer is its largest value). Canonical SBD names are 1.0 and an
exercise with no `lift_transfer` is 0. Competition variants (pause, tempo,
spoto) count as narrow.

Only **executed** sets count.

### Expected bands by weeks-to-comp

| Weeks to comp | Narrow | Broad |
|---------------|--------|-------|
| 16+ | 0.30-0.50 | 0.60-0.75 |
| 12-16 | 0.40-0.55 | 0.65-0.80 |
| 8-12 | 0.50-0.65 | 0.75-0.85 |
| 4-8 | 0.60-0.75 | 0.80-0.90 |
| 0-4 | 0.70-0.85 | 0.85-0.95 |

### What's different

Textbook specificity is usually just "% of work that is competition lifts." This
adds a **broad** ratio (competition lifts and variants, plus accessories weighted
by how much they transfer to the lifts) and
**timeline-relative expected bands** so the ratio is judged against where you are
in the prep, not a flat target.

### Pros / cons

- Pro: the broad ratio credits close-grip bench / pause squats etc. without
  pretending they're competition lifts.
- Con: depends on the quality of the glossary `lift_transfer` estimates.

### Per-lift breakdown

`workload.per_lift` reports, for each main lift: `sets` and `volume` weighted by
transfer, `raw_sets` and `raw_volume` (exact SBD names), `frequency` (sessions per
week with narrow exposure), `exposure_frequency` (sessions with any transfer), and
the accessories with their transfer. High-transfer accessories (lunges to squat,
RDLs to deadlift, close-grip to bench) count at their transfer weight.

### Muscle volume

`workload.muscle_volume` reports weekly sets per muscle (primary 1, secondary
0.5, tertiary 0.25, from the glossary) against the MV / MEV / MAV / MRV landmarks
in `data/muscle_landmarks.json` (Renaissance Periodization; Schoenfeld, Ogborn and
Krieger 2017 corroborates MEV). Status per muscle: `below_mev` (below MEV),
`productive` (MEV to the top of MAV), `near_mrv` (above MAV, up to MRV),
`above_mrv`; muscles without a published landmark are `unrated`.

---

## 12. Banister CTL / ATL / TSB, monotony, strain, taper quality

Used by: peaking section.

### Equation

```text
load_t = 100 * (0.30*F_axial/B_axial + 0.30*F_neural/B_neural
              + 0.25*F_peripheral/B_peripheral + 0.15*F_systemic/B_systemic)
CTL_t  = (2/43) * load_t + (1 - 2/43) * CTL_t-1
ATL_t  = (2/8)  * load_t + (1 - 2/8)  * ATL_t-1
TSB_t  = CTL_t - ATL_t
CTL_0  = ATL_0 = mean(load first 14 days)

Monotony         = mean(daily_load) / max(SD(daily_load), 0.10*mean(daily_load), load_floor)
Monotony_display = min(Monotony, 7.0)
Strain           = weekly_load * Monotony_display
StrainIndex      = Strain / rolling_4wk_median(Strain)

TQS = 0.30 * V_reduction + 0.25 * I_maintained + 0.25 * F_trend + 0.20 * T_SB
```

- CTL, ATL, TSB and the monotony strain baseline are seeded from the full
  session history (all blocks); the series and weekly rows shown are restricted to
  the selected window.
- `daily_baseline` is the chronic weekly baseline per dimension (see section 6)
  divided by 7.
- Monotony and strain use the normalized load. A week with fewer than 7 observed
  days is flagged `partial`. `high_monotony` needs at least 3 training days.

### TSB labels

| Label | TSB |
|-------|-----|
| Deep overload | below -30 |
| Productive fatigue | -30 to -10 (shown as "Planned overreach" only when the current block's active phase is tagged overreach) |
| Building | -10 to +5 |
| Peaking window | +5 to +15 |
| Detraining risk | above +15 |

### Taper quality thresholds

| Label | Score |
|-------|-------|
| Poor | below 40 |
| Acceptable | 40 - 59 |
| Good | 60 - 79 |
| Excellent | at least 80 |

### What's different

Standard Banister model. The customization is the **taper quality** composite
score, which combines load reduction, monotony drop, and TSB rise into a single
0-100 grade rather than reporting them separately.

### Pros / cons

- Pro: one number for "is my taper going well."
- Con: the EWMA time constants and taper-quality weights are tuned heuristics.

---

## 13. Relative intensity distribution

Used by: RI distribution card.

### Equation

```text
RI = weight / E_now
Heavy:    RI > 0.85
Moderate: 0.70 <= RI <= 0.85
Light:    RI < 0.70
```

### What's different

Standard relative-intensity bucketing. The customization is that `E_now` is the
**conservative** e1RM from section 1 (not a generic max), so the buckets reflect
your *real* current strength.

### Pros / cons

- Pro: distribution is against your current capacity, not a stale or generic
  number.
- Con: if the e1RM estimate lags a real PR, you'll briefly over-bucket as heavy.

---

## 14. Readiness score

Used by: readiness card.

### Equation

```text
TrainingReadiness  = 100 * (1 - weighted_penalty(fatigue, rpe_drift, performance_trend))
ExternalReadiness  = 100 * (1 - weighted_penalty(wellness, bodyweight))
OverallReadiness   = 0.70*TrainingReadiness + 0.30*ExternalReadiness
```

- Missing data **re-weights** available components without penalizing.
- Performance trend only uses executed sets.

### Thresholds

| Label | Score |
|-------|-------|
| Green | above 75 (ready to train) |
| Yellow | 50 - 75 (proceed with caution) |
| Red | below 50 (recovery priority) |

### What's different

The training component uses fatigue `0.45`, RPE drift `0.30`, and performance
trend `0.25`. The external component uses wellness `0.60` and bodyweight `0.40`.
Each component reweights only the available inputs. Most readiness scores either
ignore missing data or penalize it. This
**re-weights** the available components so a day with no wellness log isn't a
zero: it just shifts weight to fatigue/RPE/trend. It also splits training vs
external readiness (70/30) so subjective context can't fully mask training
stress.

### Pros

- Doesn't punish you for not logging wellness one day.
- `readiness_confidence` (available/total weight) tells you how much to trust it.
- Training inner weights are fatigue `0.45`, RPE drift `0.30`, and performance
  trend `0.25`; external weights are wellness `0.60` and bodyweight `0.40`.

### Cons

- The 70/30 split is a fixed choice.
- More moving parts to tune than a single composite.

---

## 15. Competition projection

Used by: projection card, attempt selection.

### Equation

```text
For horizon <= 4 weeks:
  gym_projected = E_now
  projected = gym_projected * C_p   (clamped to upper ceiling only)

For horizon > 4 weeks:
  gain = delta_w * lambda * (1 - lambda^n) / (1 - lambda)
  lambda = min(lambda(DOTS), 0.995)   (never multiplied by PRR)
  gym_projected = max(E_now, (E_now + gain * C_g) * P)
  projected = min(gym_projected * C_p, E_now * (1 + ceiling_pct))
  ceiling_pct = min(20%, 10% + 0.5% * max(0, weeks_to_comp - 8))
  n = weeks_remaining - taper_weeks - planned_deloads
  P applies only to tapered meet projections
```

### Tiered decay and peak factors (by DOTS)

| DOTS | lambda (decay) | P (peak) |
|------|----------------|----------|
| DOTS 250 or lower | 0.96 | 1.01 |
| DOTS 350 | 0.90 | 1.03 |
| DOTS 450 or higher | 0.85 | 1.05 |
| Between breakpoints | Continuous piecewise-linear interpolation | Continuous piecewise-linear interpolation |

### What's different

Textbook projection is often a linear extrapolation of progression rate. This is
a **diminishing-returns geometric series** with separated gym-progression and
platform-translation calibration:

1. **Smooth DOTS interpolation**: lambda and P change continuously from 250 to
   450 DOTS, without distorting geometric decay with platform PRR.
2. **Option A — Platform calibration (`C_p`)** (section 16): applied to the
   final projection at all horizons (including `<= 4 weeks`) after the gym
   strength floor (`>= E_now`).
3. **Option B — Progression calibration (`C_g`)** (section 16): scales the
   predicted multi-week gym gain `gain` at horizons `> 4 weeks` using paired
   T-8w..12w baselines.
4. **Time-scaled ceiling**: the final projection is capped at
   `E_now * (1 + ceiling_pct)`, topping out at 20%.

### Pros

- Taper and planned deloads are subtracted from `n`, so peaking is realistic.
- Downward platform calibration is preserved at `<= 4 weeks` instead of being
  erased by the gym floor.
- Separating `C_p` and `C_g` avoids distorting multi-week decay and prevents
  double-counting platform translation as progression error.

### Cons

- Requires stored pre-meet snapshots before calibration kicks in.
- The DOTS-tier breakpoints are hand-set.

---

## 16. Projection calibration (Option A platform `C_p` + Option B progression `C_g`)

Used by: competition projection (automatically selects `baseline`, `platform`,
`progression`, or `combined` mode based on available historical snapshots).

### Equation

```text
Option A — Platform calibration (all horizons):
  PRR_i = Actual_i / E_{i, T-1w}   (uses uncalibrated_total_kg when available)
  C_p   = clamp(median(last 3 eligible PRR_i), 0.92, 1.05)   if >= 2 meets else 1.0

Option B — Progression calibration (horizons > 4 weeks):
  From idempotent T-8w..12w snapshot (E_snap = baseline_total_kg, G_snap = predicted_gain_kg):
    accept only when G_snap >= 10.0 kg and finite
    if paired T-1w uncalibrated gym estimate exists:
      R_g = (E_{T-1w} - E_snap) / G_snap
    else (actual result only, normalized onto gym basis):
      R_g = (Actual / (peak_factor * C_p) - E_snap) / G_snap

  alpha(k) = 0.0 (k=0), 0.25 (k=1), 0.40 (k=2), 0.50 (k=3..4), 0.65 (k>=5)
  C_g = clamp(1.0 + alpha(k) * (median(R_g) - 1.0), 0.75, 1.25)   if k >= 1 else 1.0
```

`lambda_multiplier` is deprecated and remains `null` because `lambda` is no
longer multiplied by PRR.

### Calibration scope

Meets marked `exclude_from_calibration` do not contribute. Both snapshot
windows persist `rpe_table` and uncalibrated gym estimates
(`uncalibrated_total_kg`) alongside displayed calibrated totals so repeated
identical outcomes never cause a feedback loop collapsing `PRR_i` toward `1.0`.
The T-8w..12w snapshot (`projected_at_t_minus_8_to_12w`) is captured
idempotently (earliest valid snapshot in the 56–84 day window is never
overwritten). Legacy `projected_at_t_minus_1w` snapshots without the new fields
continue to be read cleanly.

---

## 17. Attempt selection

Used by: attempt selection (computed; not currently rendered on the Analysis
page).

### Equation

```text
attempt_k = round_to_2.5(C_max * pct_k)
total = sum of all third attempts
round_to_2.5(v) = round(v / 2.5) * 2.5
```

### Defaults

| Attempt | % | Intent |
|---------|---|--------|
| Opener | 90% | Should feel easy under worst conditions |
| Second | 95.5% | A confident single, builds momentum |
| Third | 100% | Your projected max |

### What's different

Standard attempt-percentage model. The customization is that `C_max` is the
**calibrated competition projection** (sections 15/16), not a raw max, and the
percentages are user-configurable in program meta.

### Pros / cons

- Pro: attempts track the projection (and thus calibration) automatically.
- Con: rounding to 2.5 kg can mask small projection changes.

---

## 18. DOTS score

Used by: projection tiering, rankings.

### Equation

```text
DOTS = 500 * total / (a + b*bw + c*bw^2 + d*bw^3 + e*bw^4)
```

`total` and best e1RM per session only consider **executed sets**.

### What's different

Standard DOTS polynomial with sex-specific coefficients. The customization is
operational: only executed sets count, and it's computed consistently from the
same e1RM source as everything else.

### Pros / cons

- Pro: widely understood scoring coefficient; good for federation-agnostic
  comparison.
- Con: polynomial can over-reward extreme bodyweight edges; that's inherent to
  DOTS, not this implementation.

---

## 19. IPF GL score

Used by: scoring card, rankings.

### Equation

```text
GL = result * 100 / (A - B * e^(-C * bw))
```

`result` is the SBD total for classic powerlifting, or the bench result for
bench-only. Best results only consider executed sets.

### What's different

Standard IPF GL formula with sex- and discipline-specific coefficients. Like
DOTS, the customization is consistency: executed-sets-only and shared e1RM
source.

### Pros / cons

- Pro: IPF-recognized; better for IPF-affiliated meet planning than DOTS.
- Con: the exponential denominator is more sensitive at extreme bodyweights.

---

## 20. Compliance

Used by: compliance card.

### Equation

```text
session_compliance = (completed_sessions / planned_sessions) * 100
set_compliance      = (executed_sets / planned_sets) * 100
volume_compliance   = (executed_volume / planned_volume) * 100
```

### What's different

Textbook compliance often excludes deloads/breaks to flatter the number. Here,
**all weeks are counted**: deloads and programmed breaks are **not** excluded.
`completed` means `completed == true` or `status in ('logged', 'completed')`.
Executed sets = `completed` or `failed`.

### Pros

- An honest picture of adherence, not a curve-friendly one.
- Three angles (sessions / sets / volume) catch different kinds of non-
  compliance (skipped session vs skipped sets vs lighter loads).

### Cons

- A programmed deload that you followed will look like 100% session compliance
  but low set/volume compliance (by design, but can confuse a casual reader).
- No partial credit for a shortened session.

---

## 21. Strength-fatigue decoupling

Used by: fatigue/readiness trends and alerts.

### Equation

```text
e1RM_pct_slope = mean_over_lifts(Theil-Sen(e1RM_lift, 6wk) / median(e1RM_lift) * 100)
FI_slope       = Theil-Sen(FI, 6wk) * 100
Decoupling     = z(e1RM_pct_slope) - z(FI_slope)
```

- Requires at least **6 weekly training windows**.
- Evaluates squat, bench, and deadlift separately using weekly best completed
  e1RM, then averages their percentage slopes before z-standardizing across
  qualifying 6-week windows.

### Thresholds

| State | Condition | Meaning |
|-------|-----------|---------|
| Fatigue dominant | `Decoupling < 0` | Strength is not outpacing fatigue |
| Sustained negative | `Decoupling < 0` for 3 consecutive windows | Fatigue outpacing strength gains |

### What's different

Standard training logs inspect strength trend and fatigue trend in separate
charts. This puts both 6-week Theil-Sen slopes on the same z-score scale so a
flat or falling strength slope during rising fatigue triggers a clear signal.

### Pros / cons

- Pro: catches unproductive overreaching early, even when raw e1RM hasn't
  crashed yet.
- Con: requires 6+ weeks of continuous data before the z-standardized comparison
  stabilizes.

---

## Summary of design intent

Across all formulas, three themes repeat:

1. **Robust to noisy logs**: percentile selection, Theil-Sen, MAD fit quality,
  re-weighted readiness. A single bad entry shouldn't move the needle.
2. **Athlete-specific, not generic**: per-lift stimulus coefficients, derived
  volume landmarks, PRR-calibrated projection, phase-aware RPE drift.
3. **Honest over flattering**: compliance doesn't exclude deloads, fatigue
  doesn't let skips dilute real stress, errors are loud.

If you change any of these, update `formulaDescriptions.ts` and this doc at the
same time.
