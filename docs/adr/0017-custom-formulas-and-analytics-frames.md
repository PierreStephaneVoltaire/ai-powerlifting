# ADR 0017 — Hybrid custom formulas and analytics frames (Rust Lambda + Spark)

**Status** Accepted (Implemented) · **Date** 2026-11-28

**Target feature branch:** `feature/adr-0017-custom-analytics-frames`

## Context

Athletes and coaches want to customize training metrics, fork built-in formulas (INOL, Fatigue Index, Readiness, rolling progression, recovery decay), and test those definitions against real historical outcomes rather than guessing weights.

Athletes are lifters, not programmers — forcing them to learn a scripting language or write Python code is unacceptable. At the same time, user-defined metric evaluations must stay isolated from the Kubernetes mesh (ADR 0006) while delivering interactive previews and heavier cohort/backtest analytics within the `<$20/month` cost ceiling.

This ADR implements **Hybrid Path `P4`** on top of a **declarative `FrameSpec` v1 configuration** edited through a visual Formula Builder:
- **Tier 1 (Interactive / Single-Athlete Preview)**: Native **Rust AWS Lambda** container (`pl-custom-frame-runner`, built via **Packer** `deploy/docker/powerlifting-custom-frame-runner.pkr.hcl`) for sub-second interactive previews, ±10% parameter sensitivity sweeps, and quick next-week correlation checks (`$0/mo` within AWS Lambda Free Tier).
- **Tier 2 (Heavy Batch Backtest & Cohort Frames)**: **Apache Spark** on AWS EMR Serverless Flex (shared with ADR 0016, `~$0.50–$2/mo` scale-to-zero) evaluating the exact same declarative `FrameSpec` JSON for rolling-origin holdout backtests, ±0.15 AI prior sensitivity sweeps, and 3M-row OpenPowerlifting cohort comparisons.

---

## 1. Execution boundary (preserving ADR 0006)

Per ADR 0006, workloads inside namespace `powerlifting` with mesh caller grants can assert an acting `Person`. Therefore:

- **Custom metric evaluations never execute inside Kubernetes pods in `powerlifting`, and athletes never submit arbitrary code.**
- **Tier 1 (`powerlifting-custom-frames` Rust Lambda)** runs outside the cluster with:
  - A scoped IAM execution role (`${function_name}-role`, inline policy `${function_name}-policy`) granting CloudWatch Logs write access only — no DynamoDB, S3, SSM, or VPC/mesh access.
  - Pre-authorized input data passed strictly in the invocation payload, fetched beforehand by the Express backend under standard `access_context` + scope authorization (`analytics` scope in `src/backend/src/auth/scopes.ts`).
  - Hardware-isolated AWS Lambda execution with a 15-second timeout, 512 MB memory limit, 25,000 rows/table input cap, and 512 KB output cap.
- **Tier 2 (Spark Batch Backtest on EMR Serverless)** evaluates the identical declarative `FrameSpec` JSON (zero dynamic code execution) over a scoped per-job S3 input prefix containing only the authorized athlete's semantic slice + public OpenPowerlifting Gold Parquet, writing report cards exclusively to `s3://<data-bucket>/custom-frames-output/<athlete_pk>/<job_id>/`.

---

## 2. Architecture & Semantic Layer

### 2.1 Versioned Semantic Layer Contract

Both Tier 1 (Rust Lambda) and Tier 2 (Spark) consume the same versioned semantic schema (`schema_version: "v1"`), matching ADR 0016's Silver/Gold tables:
- `sets`: `(session_date, week_index, block_id, lift, exercise_name, kg, reps, rpe, status, e1rm_kg, rpe_table)`
- `sessions`: `(session_id, session_date, week_index, block_id, phase_name, session_rpe, body_weight_kg, wellness_mean, completed)`
- `weekly_loads`: `(week_start, axial, neural, peripheral, systemic, raw_inol_squat, raw_inol_bench, raw_inol_deadlift, fi_score, tsb, acwr)`
- `competitions`: `(comp_date, squat_kg, bench_kg, deadlift_kg, total_kg, bw_kg, dots, exclude_from_calibration)`
- `glossary_versions`: `(exercise_name, effective_from, effective_to, axial, neural, peripheral, systemic, lift_transfer)`

### 2.2 Declarative Formula Spec (`FrameSpec` v1) & Immutable Definition Store

Formulas are stored as structured JSON (`FrameSpec`), never source code:
- **Formula kinds**: `inol`, `weighted_sum`, `rolling_regression`, `recovery_decay`, `ratio`.
- **Configurable fields**: `dataset`, `group_by` (`week` | `date`), `lift_filter` (`all` | `squat` | `bench` | `deadlift`), `value_field`, weighted `terms[]` (field, weight/parameter binding, transform, scale/baseline), `rolling_window`, `decay_param`, `clamps`, `status_zones`, and bounded numeric `parameters[]` (`name`, `label`, `default`, `min`, `max`, `unit`).
- Stored in DynamoDB table `if-powerlifting-custom-frames` (`deploy/terraform/modules/custom_frames/`):
  - Fields: `metric_id`, `version` (monotonic int), `athlete_pk`, `name`, `description`, `forked_from`, `engine` (`"lambda_frame"` | `"spark_batch"`), `parameters`, `spec`, `definition_hash` (canonical SHA-256 of `spec` + `parameters` + `schema_version`), `schema_version`, `created_at`.
  - Saving changes creates a new immutable `version`; runs record `(metric_id, version, definition_hash, rpe_table)` for full reproducibility.

### 2.3 Tier 1 — Rust Lambda Frame Runner (`src/lambda/custom-frame-runner/`)

- **Runtime & Build**: Rust 1.94 (`edition = "2024"`, `lambda_runtime`) compiled statically into `cgr.dev/chainguard/wolfi-base:latest` via **Packer** (`deploy/docker/powerlifting-custom-frame-runner.pkr.hcl`) with non-root user `65532:65532`. Zero Dockerfiles.
- **Execution flow**:
  1. Authenticated caller invokes `POST /api/custom-frames/preview` or `POST /api/custom-frames/:metricId/run` via Express.
  2. Backend validates `FrameSpec` and bounded `parameters`, builds the authorized semantic slice from existing analytics/program/session/glossary reads, and invokes AWS Lambda `powerlifting-custom-frames` (`ca-central-1`).
  3. Rust evaluates the declarative `FrameSpec` natively over the athlete's slice, runs optional ±10% parameter sensitivity sweeps, computes single-athlete next-week correlation against `delta_e1rm%`, enforces the 512 KB response bound, and returns series + summary scalars.
  4. Five built-in starter formulas ship ready to fork and tune visually: **INOL**, **Fatigue Index**, **Readiness**, **Rolling Progression**, and **Recovery Decay**.

### 2.4 Tier 2 — Batch Backtest & Cohort Frames on Apache Spark (`src/pipeline/custom_frames/`)

- Triggered via `POST /api/custom-frames/:metricId/backtest`, returning a durable `job_id` polled via `GET /api/custom-frames/backtests/:jobId`.
- Submits a PySpark job to **AWS EMR Serverless Flex** using `src/pipeline/custom_frames/evaluator.py` (exact parity with the Rust `FrameSpec` evaluator):
  - Runs **time-blocked rolling-origin backtesting** against unseen next-week outcomes (`delta_e1rm%`, RPE drift, failed-set rate) with a latest ~20-week holdout split.
  - Runs **±0.15 AI glossary prior sensitivity sweeps** to grade metric stability.
  - Joins against the **OpenPowerlifting Gold cohort Parquet** for sex/equipment/weight-class/DOTS-band percentiles.
  - Writes a versioned **Backtest Report Card** JSON to S3 for the UI.

### 2.5 Visual Formula Builder UI (`src/frontend/src/pages/CustomFramesPage.tsx`)

- Additive route (`/analysis/custom-frames`, linked from the Analysis header).
- Built for lifters — zero code editor or scripting syntax:
  - Fork any of the 5 starter templates or compose a custom formula using dropdowns (formula type, dataset, grouping, lift filter), visual weighted-term rows, smoothing/clamp controls, and status zone cutoffs.
  - Interactive parameter sliders bound to `[min, max]` ranges with live Tier-1 Rust Lambda preview chart and ±10% sensitivity band.
  - **"Run Full Backtest (Spark)"** async workflow showing job status and the full Backtest Report Card.
  - Immutable version history selector with structured parameter/config diffs.

---

## 3. Cost summary (1-user scale)

- **Tier 1 (`powerlifting-custom-frames` Rust Lambda)**: **$0/month** (well within permanent AWS Lambda Free Tier).
- **Tier 2 (Spark Batch Backtests on EMR Serverless Flex)**: **~$0.50–$2/month** incremental (shared EMR Serverless application with ADR 0016; scale-to-zero when idle).
- **DynamoDB definition store (`if-powerlifting-custom-frames`)**: **$0/month** (`PAY_PER_REQUEST`).

---

## 4. File-ownership boundary

Owns:
- `src/lambda/custom-frame-runner/` (Rust Lambda binary, declarative `FrameSpec` engine, unit tests)
- `deploy/docker/powerlifting-custom-frame-runner.pkr.hcl` (Packer image build)
- `src/pipeline/custom_frames/` (Spark batch backtest job, declarative `FrameSpec` evaluator, unit tests)
- `deploy/terraform/modules/custom_frames/` (Lambda `powerlifting-custom-frames`, IAM role/policy, CloudWatch log group, DynamoDB table `if-powerlifting-custom-frames`)
- `src/backend/src/routes/customFrames.ts`, `src/backend/src/services/customFrames/*`, `src/backend/src/services/customFramesService.ts` (mounted in `server.ts`, scoped in `auth/scopes.ts`)
- `src/frontend/src/pages/CustomFramesPage.tsx`, `src/frontend/src/api/customFrames.ts`, `src/frontend/src/components/custom-frames/*` (route in `App.tsx`)

## Consequences

- Athletes tune and validate custom training formulas visually without learning any programming language.
- Keeps ADR 0006's Istio Ambient mesh boundary intact by evaluating all custom formulas in a CloudWatch-Logs-only Rust AWS Lambda and scoped EMR Serverless batch jobs.
- Uses Packer (`deploy/docker/powerlifting-custom-frame-runner.pkr.hcl`) and Rust consistently with the rest of the repository.
