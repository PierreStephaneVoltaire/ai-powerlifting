# ADR 0017 — Hybrid custom formulas and analytics frames (Lambda + Spark)

**Status** Accepted (Pass 2 — Finalized for implementation) · **Date** 2026-11-28

**Target feature branch:** `feature/adr-0017-custom-analytics-frames`

## Context

Athletes and coaches want to test custom training metrics, fork built-in formulas (INOL, Fatigue Index, Readiness, custom rolling regressions, recovery curves), and score those custom definitions against real historical outcomes rather than blindly toggling opaque weights.

In Pass 1, we evaluated four execution architectures (`P1` restricted DSL, `P2` AWS Lambda Python frames, `P3` Spark batch frames, and `P4` Hybrid Lambda + Spark) against ADR 0006's mesh security boundary, interactive latency expectations, MLOps/Data-Engineering portfolio value, and the `<$20/month` total cost ceiling.

This ADR splits the **Custom Formulas & Analytics Frames** subsystem into its own independent feature branch (per `Q13: W3`) implementing **Hybrid Path `P4`**:
- **Tier 1 (Interactive / Single-Athlete Frames)**: Hardware-isolated **AWS Lambda** Python frames (`$0/mo` free tier, Firecracker microVM sandboxing, 0.5–3s async preview over 10k–20k set rows).
- **Tier 2 (Heavy Batch Backtest & Cohort Frames)**: **Apache Spark** on AWS EMR Serverless Flex (shared with ADR 0016, `~$1–$5/mo` scale-to-zero) for multi-year rolling-origin backtests, ±0.15 AI prior sensitivity sweeps, and 3M-row OpenPowerlifting cohort joins.

---

## 1. Security-first boundary (preserving ADR 0006)

Per ADR 0006, any workload running inside namespace `powerlifting` that is allowed to call domain services can assert an acting `Person`. Therefore:

- **Custom user-authored or AI-drafted formula/frame code MUST NEVER execute inside any Kubernetes pod in `powerlifting`.**
- **Tier 1 (`pl-custom-frame-runner` AWS Lambda)** runs with:
  - A **zero-privilege IAM execution role** (CloudWatch Logs write only — zero DynamoDB, zero S3, zero SSM, zero VPC/mesh connectivity).
  - Pre-authorized input data passed strictly in the invocation payload (fetched beforehand by `pl-analytics` / backend under normal PyCasbin + `access_context` authorization for the acting Person and selected Athlete).
  - AWS Firecracker microVM hardware isolation, hard 15-second timeout, 512 MB memory cap, read-only `/var/task`, and a static Python AST allowlist rejecting `os`, `subprocess`, `socket`, `urllib`, `eval`, `exec`, and `__import__` outside approved data libraries (`polars`, `numpy`, `scipy.stats`, `math`, `statistics`).
- **Tier 2 (Spark Batch Frame Job on EMR Serverless)** runs with a scoped per-job S3 input prefix containing only the authorized athlete's exported semantic slice + public OpenPowerlifting Gold Parquet, writing results exclusively to `s3://<data-bucket>/custom-frames-output/<athlete_pk>/<job_id>/`.

---

## 2. Architecture & Semantic Layer

### 2.1 Versioned Semantic Layer Contract

Both Tier 1 (Lambda) and Tier 2 (Spark) expose the exact same documented DataFrame/table contract (`schema_version: "v1"`), matching ADR 0016's Silver/Gold schemas:
- `sets`: `(session_date, week_index, block_id, lift, exercise_name, kg, reps, rpe, status, e1rm_kg, rpe_table)`
- `sessions`: `(session_id, session_date, week_index, block_id, phase_name, session_rpe, body_weight_kg, wellness_mean, completed)`
- `weekly_loads`: `(week_start, axial, neural, peripheral, systemic, raw_inol_squat, raw_inol_bench, raw_inol_deadlift, fi_score, tsb, acwr)`
- `competitions`: `(comp_date, squat_kg, bench_kg, deadlift_kg, total_kg, bw_kg, dots, exclude_from_calibration)`
- `glossary_versions`: `(exercise_name, effective_from, effective_to, axial, neural, peripheral, systemic, lift_transfer)`

### 2.2 Immutable Metric Definition Store

Add a dedicated DynamoDB store (or `CUSTOM_METRIC#<metric_id>#v<version>` partition items in a scoped table managed by `terraform/modules/custom_frames/`):
- Fields: `metric_id`, `version` (monotonic int), `athlete_pk`, `name`, `description`, `forked_from` (optional built-in formula ID), `engine` (`"lambda_frame"` | `"spark_batch"`), `parameters` (typed bounded parameter schema: `name`, `default`, `min`, `max`, `unit`), `source_code`, `definition_hash` (SHA-256), `schema_version`, `created_at`.
- Editing a formula creates a new immutable `version`; historical runs always record `(metric_id, version, definition_hash, rpe_table)` so any displayed chart or report card is reproducible.

### 2.3 Tier 1 — Interactive / Single-Athlete Lambda Frame Runner (`src/lambda/custom-frame-runner/`)

- **Runtime**: Containerized Python 3.12 Lambda (`polars`, `numpy`, `scipy`) built via Packer/Docker and deployed to ECR + Lambda via Terraform.
- **Entrypoint contract**: User/forked frame defines `def compute(frames: dict, params: dict) -> dict` returning a bounded time series (`date`/`week`, `value`, optional `label`/`zone`) and summary scalars.
- **Execution flow**:
  1. Authenticated caller invokes `POST /api/custom-frames/preview` (or `POST /api/custom-frames/:id/run`) via Express → backend fetches the authorized athlete's semantic slice (reusing existing `pl-analytics` read operations) and invokes `pl-custom-frame-runner` asynchronously (or sync with 15s timeout).
  2. Lambda validates AST allowlist, runs `compute(frames, params)` on the athlete's ~10k–20k rows (typical warm latency **0.5–2 seconds**), enforces output size caps (`<= 512 KB`), and returns series + optional parameter sensitivity sweep (`±10%` parameter perturbation) + lightweight single-athlete next-week correlation check.
  3. Built-in starter templates ship pre-forked for **INOL**, **Fatigue Index**, **Readiness**, **Rolling Progression**, and **Custom Recovery Decay** so users start from real documented formulas and bounded parameters.

### 2.4 Tier 2 — Batch Backtest & Cohort Frames on Apache Spark (`pipeline/custom_frames/`)

- Triggered via `POST /api/custom-frames/:id/backtest`, returning a durable `job_id` polled through the existing Express/frontend job-polling pattern (`pollJob`).
- Submits a portable PySpark job to **AWS EMR Serverless Flex** (reusing the application provisioned by ADR 0016, or standalone if deployed independently):
  - Runs **time-blocked rolling-origin backtesting** of the custom metric against unseen next-week outcomes (`delta_e1rm%`, RPE drift, failed-set rate), respecting ADR 0015/0016's latest ~20-week holdout split.
  - Runs **±0.15 AI glossary prior sensitivity sweeps** to measure metric stability.
  - Optionally joins the athlete's custom metric output against the **OpenPowerlifting 3M-row Gold cohort Parquet** (e.g., percentile comparison by sex, equipment, weight class, and DOTS band).
  - Writes a versioned **Backtest Report Card** JSON to S3 for the Workbook UI to display alongside the metric definition.

### 2.5 Workbook UI (`src/frontend/src/pages/CustomFramesPage.tsx` + `src/frontend/src/api/customFrames.ts`)

- Additive route (`/analysis/custom-frames`, linked from the Analysis header without modifying `AnalysisPage.tsx` internals to keep zero conflict with ADR 0015).
- Features:
  - Fork a built-in metric or create a new frame over the documented semantic layer schema.
  - Parameter sliders/inputs bound to declared `[min, max]` ranges with live Tier-1 Lambda preview chart (0.5–3s).
  - **"Run Full Backtest (Spark)"** async button displaying job status and the resulting Backtest Report Card (next-week hit rate, Spearman `rho`, sensitivity band, and holdout warning).
  - Version history selector showing immutable `v1`, `v2`, ... definitions and diffs.

---

## 3. Cost summary (1-user scale)

- **Tier 1 (`pl-custom-frame-runner` Lambda)**: **$0/month** (fits well inside permanent AWS Lambda Free Tier).
- **Tier 2 (Spark Batch Backtests on EMR Serverless Flex)**: **~$0.50–$2/month** incremental (shared EMR Serverless application with ADR 0016; scale-to-zero when idle).
- **DynamoDB definition store**: **$0/month** (`PAY_PER_REQUEST`, negligible writes/reads).

---

## 4. File-ownership boundary (parallel branch isolation)

Owns exclusively:
- `src/lambda/custom-frame-runner/` (new Lambda + Dockerfile + AST sandbox + unit tests)
- `pipeline/custom_frames/` (new Spark batch backtest entrypoint for custom frames)
- `terraform/modules/custom_frames/` (new Lambda, zero-priv IAM role, DynamoDB definitions table)
- `src/backend/src/routes/customFrames.ts` and `src/backend/src/controllers/customFramesController.ts` (additive route mounted cleanly in `server.ts`)
- `src/frontend/src/pages/CustomFramesPage.tsx`, `src/frontend/src/api/customFrames.ts`, and `src/frontend/src/components/custom-frames/*` (additive route in `App.tsx`)

**Minimal coordination note**: Only adding one route line in `src/backend/src/server.ts` and `src/frontend/src/App.tsx` (strictly additive, zero overlap with ADR 0013, 0014, 0015, or 0016!).

## Consequences

- Delivers genuine product utility (interactive custom metrics + quantitative backtesting replacing blind constant toggling) **and** a standout MLOps/Serverless+Spark architecture (Firecracker-isolated Python Lambda frames + EMR Serverless Spark batch backtesting) for **~$0–$2/month** incremental cost.
- Completely protects ADR 0006's Istio Ambient mesh boundary by keeping all user-defined code execution outside Kubernetes in zero-privilege AWS Firecracker microVMs and isolated Spark batch containers.
- Cleanly decoupled from ADR 0016 so both can be built in parallel on separate feature branches and merged independently.
