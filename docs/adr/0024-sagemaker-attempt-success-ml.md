# ADR 0024 — Calibrated Attempt-Success Probability (`P(make)`) on AWS SageMaker

**Status** Accepted · **Date** 2026-12-06 · **Supersedes** [ADR 0016](0016-data-pipeline-custom-analytics-and-batch-processing.md) §2.2 (`OpenPowerlifting Attempt ETL & P(make) Model`)

## Context

NoLift's existing analytics and attempt math ([docs/FORMULAS.md](../FORMULAS.md)) are strictly deterministic:
- `pl-competition` (`calculate_attempts` in `src/services/competition/internal/attempts/attempts.go`) computes 2nd and 3rd attempts from an opener and configured jumps (`j1`, `j2`), with simple threshold warnings (`opener < 0.70 * max`, `attempt_3 > max`).
- `pl-analytics` (`src/services/analytics/src/calc/projection.rs`) computes deterministic meet projections calibrated via `median_prr` over the athlete's last 3 completed meets.

Deterministic formulas keep training numbers auditable, but cannot directly answer probabilistic meet-day questions such as:
- *"Given my sex, bodyweight, equipment class, federation, prior attempt outcome, and jump size, how likely is this 2nd or 3rd attempt to succeed?"*
- *"How aggressive is a 232.5 kg third deadlift after hitting 220 kg on my second compared to 227.5 kg?"*

At the same time, NoLift already stores ~3M+ rows of the public **OpenPowerlifting** dataset in S3 (`s3://powerlifting-data-2b0f699b/datasets/openpowerlifting-*.csv` in `ca-central-1`). While `pl-rankings` strips individual attempt columns (`Squat1Kg`–`Deadlift3Kg`) when generating its slim rankings Parquet, the raw CSV retains millions of labeled competition attempts with sign-encoded hit/miss outcomes (`> 0` make, `< 0` miss).

[ADR 0016](0016-data-pipeline-custom-analytics-and-batch-processing.md) previously proposed training a `P(make)` model on EMR Serverless Spark, but that pipeline was never implemented (`src/pipeline/` contains only ADR 0017's `custom_frames`, and `deploy/terraform/modules/` has no `data_pipeline` module).

### Explicit scope boundary (why personalized PRR ML is deferred)

Personalized meet-day **PRR residual calibration** (predicting over/under-performance from block CTL/ATL/TSB and RPE drift) is a distinct problem with a completely different data shape: OpenPowerlifting has zero training-log features, so a single lifter only has ~2–15 completed meets—far too few rows for gradient-boosted trees without severe overfitting. ADR 0024 therefore scopes exclusively to the **OpenPowerlifting-backed `P(make)` classifier (+ expected-value jump scoring)** on AWS SageMaker, leaving `pl-analytics`'s deterministic `median_prr` intact and deferring personalized PRR/training-residual ML to a future ADR once multi-athlete meet-pair volume warrants it.

---

## Decision

Build an end-to-end, cost-disciplined **AWS SageMaker MLOps pipeline** (`ca-central-1`) that trains, calibrates, evaluates, registers, and serves a **single unified calibrated XGBoost binary classifier** for **2nd and 3rd competition attempts across Squat, Bench, and Deadlift**, hosted on **SageMaker Serverless Inference (`$0/mo` idle)** and exposed through a new typed operation **`predict_attempt_success`** on **`pl-analytics` (Rust)** for authenticated Persons (Web/Mobile Attempt Selector and `pl-assistant` via LiteLLM MCP).

Numbers still come from code/models—never from the LLM. When an athlete or coach asks `pl-assistant` about attempt strategy, the assistant combines deterministic e1RM/fatigue numbers with grounded `P(make)` probabilities returned by `predict_attempt_success`.

```mermaid
flowchart TB
  subgraph Trigger["Training & Promotion (Manual / Quarterly)"]
    GHA["GitHub Actions<br/>workflow_dispatch / quarterly"]
    TF["Terraform CI<br/>deploy/terraform/modules/attempt_ml/"]
  end

  subgraph Pipeline["AWS SageMaker Pipeline (ca-central-1, Spot CPU)"]
    RAW[("S3 Raw CSV<br/>datasets/openpowerlifting-*.csv")]
    PROC["ProcessingStep (Spot)<br/>Clean, engineer features,<br/>time-ordered train/val/test split"]
    TRAIN["TrainingStep (Managed Spot)<br/>Built-in XGBoost binary:logistic"]
    EVAL["Calibration & Eval Step (Spot)<br/>Fit calibrator, evaluate test split,<br/>bundle model.tar.gz"]
    GATE{"ConditionStep<br/>AUC / Brier / ECE gate"}
    REG["SageMaker Model Registry<br/>nolift-attempt-pmake<br/>(PendingManualApproval)"]
    ART[("S3 Artifacts<br/>ml/attempt-pmake/")]
  end

  subgraph Serving["Live Inference ($0/mo idle)"]
    EP["SageMaker Serverless Endpoint<br/>2048 MB CPU · MaxConcurrency=2<br/>Script Mode inference.py"]
  end

  subgraph Portal["NoLift Cluster (powerlifting)"]
    UI["Web & Mobile<br/>Tools -> Attempt Selector<br/>(Check Hit Probability button)"]
    ASST["pl-assistant<br/>(Web / Mobile / Discord)"]
    LLM["LiteLLM MCP Gateway<br/>(analytics server + ES256 JWT)"]
    ANA["pl-analytics (Rust)<br/>predict_attempt_success<br/>IRSA + 6s timeout + rate limit"]
    VAL[("pl-valkey<br/>24h prediction cache")]
    DDB[("DynamoDB<br/>if-health & competitions")]
  end

  GHA --> PROC
  RAW --> PROC --> TRAIN --> EVAL --> GATE --> REG
  PROC & TRAIN & EVAL <--> ART
  REG -->|"Approved ARN pinned in tfvars"| TF
  TF --> EP
  UI -->|"Explicit click"| ANA
  ASST --> LLM -->|"x-mcp-analytics-authorization"| ANA
  ANA <--> VAL
  ANA <--> DDB
  ANA -->|"Batched JSON InvokeEndpoint"| EP
```

---

### 1. Model Formulation, Features & Calibration

- **Target:** Binary attempt outcome `y ∈ {0, 1}` (`1` = good lift, `0` = missed lift) for **`Attempt 2` and `Attempt 3`** across **`squat`, `bench`, and `deadlift`** in a **single unified XGBoost classifier** (`objective = binary:logistic`).
  - **Opener (`Attempt 1`) is explicitly out of scope** for OpenPowerlifting ML because the public dataset lacks training e1RM; opener sanity checks remain deterministic in `pl-competition` (`calculate_attempts`).
- **Feature contract (`feature_spec.json`, shared between training and serving):**

| Feature | Type | Source at inference (`pl-analytics`) |
|---|---|---|
| `lift` | categorical (`squat`, `bench`, `deadlift`) | Request input |
| `attempt_num` | integer (`2` or `3`) | Request input |
| `opener_kg` | float | Request input |
| `prev_attempt_kg` | float (`opener_kg` for att 2; `attempt_2_kg` for att 3) | Request input |
| `target_attempt_kg` | float (`attempt_2_kg` or `attempt_3_kg`) | Request input |
| `jump_kg` | float (`target_attempt_kg - prev_attempt_kg`) | Computed |
| `jump_pct` | float (`jump_kg / prev_attempt_kg`) | Computed |
| `cum_jump_pct` | float (`(target_attempt_kg - opener_kg) / opener_kg`) | Computed |
| `opener_made` | binary (`0`/`1`, default `1` unless overridden) | Request override (what-if) |
| `prev_attempt_made` | binary (`0`/`1`, equals `opener_made` for att 2) | Request override (what-if) |
| `opener_bw_ratio` | float (`opener_kg / bodyweight_kg`) | Computed (nullable if BW missing) |
| `sex` | categorical (`M`, `F`, `Mx`, `unknown`) | Athlete profile / request override |
| `bodyweight_kg` | float (nullable) | Latest weight log / profile / override |
| `equipment` | categorical (`Raw`, `Wraps`, `Single-ply`, `Multi-ply`, `Straps`, `unknown`) | Athlete profile / override |
| `tested` | categorical (`Yes`, `No`, `unknown`) | Target competition / override |
| `age_class` | categorical (IPF/OPL age brackets + `unknown`) | Athlete profile / override |
| `federation` | categorical (Top-N federations by row volume + `Other`) | Target competition / override |
| `prior_meet_miss_rate` | float `[0, 1]` (nullable; XGBoost handles missing natively) | Historical lifters in OPL (strictly prior dates only to prevent leakage); athlete's own completed `if-powerlifting-user-competitions` at inference |

- **Leakage-free splitting & calibration:**
  - Split strictly by meet **`Date`** (e.g., older meets → train, penultimate 12 months → calibration/validation, most recent 12 months → unseen test). Never use random K-fold across meets or lifters.
  - Compute `prior_meet_miss_rate` strictly using earlier meet dates per lifter (`Name`) to prevent future leakage.
  - Fit a post-hoc probability calibrator (**Isotonic Regression**, with Platt/sigmoid fallback if validation slice is smaller) on the time-ordered validation split, and evaluate on the unseen future test split across **ROC-AUC**, **Brier score**, **Expected Calibration Error (ECE)**, and **per-lift (`squat`/`bench`/`deadlift`) + per-attempt (`2`/`3`) calibration slices**.

---

### 2. Inference Packaging & Serverless Serving (Zero Train/Serve Skew)

- **Managed container in Script Mode:** Use AWS's official managed **`sagemaker-xgboost`** container in `ca-central-1` (no custom Dockerfile or ECR repo to build/patch/scan).
- **Self-contained `model.tar.gz`:** Produced by the Pipeline's Evaluation/Packaging step, bundling:
  1. `xgboost-model` (trained booster)
  2. `calibrator.joblib` (fitted calibrator)
  3. `feature_spec.json` (ordered feature list, top-N federation map, category encodings, `model_version`, training cutoff date)
  4. `code/inference.py` (`model_fn`, `input_fn`, `predict_fn`, `output_fn`)
- **Batched typed JSON contract:** `inference.py` accepts `{"instances": [{...}, ...]}` and returns `{"model_version": "...", "predictions": [{"p_make": 0.74, "raw_p": 0.77, "band": "balanced"}, ...]}`.
  - All 6 attempts (`S2, S3, B2, B3, D2, D3`) or an entire candidate jump grid for one lift are scored in **one single `InvokeEndpoint` call**.
  - `pl-analytics` (Rust) sends typed JSON without duplicating categorical encoding or calibration curves in Rust.
- **Serverless Endpoint configuration (`deploy/terraform/modules/attempt_ml/`):**
  - Endpoint name: `nolift-attempt-pmake`
  - Memory: **`2048 MB` CPU** (fast vCPU allocation for ~5–50 MB model + Python cold start in ~1–3s)
  - **`MaxConcurrency = 2`** (hard AWS blast-radius ceiling)
  - Idle cost: **`$0/mo`** (bills per second of active invocation only).

---

### 3. MLOps Pipeline, Model Registry & GitOps Promotion (`src/ml/attempt_pmake/`)

- **Pipeline definition (SageMaker Pipelines, Python SDK):**
  1. **`ProcessingStep` (`ml.m5.xlarge` or `ml.c5.xlarge` Spot):** Reads `s3://powerlifting-data-2b0f699b/datasets/openpowerlifting-*.csv`, filters valid powerlifting meets/attempts, computes leakage-free `prior_meet_miss_rate` and jump features, writes `train.parquet`, `val.parquet`, `test.parquet`, and `feature_spec.json` to `s3://powerlifting-data-2b0f699b/ml/attempt-pmake/processed/<run_id>/`.
  2. **`TrainingStep` (Managed Spot, `use_spot_instances=True`, `ml.m5.xlarge` / `ml.c5.xlarge` + S3 checkpointing):** Trains built-in XGBoost with early stopping on validation logloss (~70% Spot discount; completes in minutes).
  3. **`CalibrationEvalStep` (`ProcessingStep`, Spot CPU):** Fits calibrator on `val.parquet`, evaluates calibrated predictions on unseen `test.parquet`, writes `evaluation.json` (overall + per-lift/per-attempt ROC-AUC, Brier, ECE, reliability curve bins) to `ml/attempt-pmake/eval/<run_id>/`, and repacks `model.tar.gz` with booster + calibrator + `feature_spec.json` + `code/inference.py`.
  4. **`ConditionStep` (Automated Quality Gate):** Blocks registration unless `test_roc_auc >= 0.72`, `test_brier < base_rate_brier`, and `test_ece <= 0.02`.
  5. **`RegisterModel`:** Registers passing artifacts into SageMaker Model Package Group `nolift-attempt-pmake` with status **`PendingManualApproval`** and attached `evaluation.json` metrics.
- **Triggering:** Dedicated GitHub Actions workflow (`.github/workflows/ml-attempt-pmake.yml`) supporting **`workflow_dispatch`** (with optional `dataset_key` / hyperparameter inputs) and an optional **quarterly schedule** (matching OpenPowerlifting refresh cadence).
- **Promotion & Rollback:** After inspecting `evaluation.json`, the operator approves the Model Package in SageMaker Model Registry and pins `attempt_pmake_model_package_arn` in `deploy/terraform/` (applied by CI). Updating the Serverless EndpointConfig is declarative in Terraform with zero IaC drift and one-line rollback to any prior approved Model Package ARN.

---

### 4. `pl-analytics` Integration, Auth & MCP Exposure

- **New operation `predict_attempt_success` in `pl-analytics` (Rust):**
  - Manifest entry in `src/services/operations/analytics.json` (`domain: "analytics"`, `ownership: "athlete"`, permission: `analytics:read`).
  - **Authenticated Persons only:** Reject unauthenticated/public callers even when a public profile enables `public_training_summary_enabled` (bots/crawlers must never wake a paid AWS endpoint).
  - **Inputs:** Supports either `attempts: [...]` (batch of 1–12 candidate attempts across Squat/Bench/Deadlift with `lift`, `attempt_num`, `opener_kg`, `prev_attempt_kg`, `target_attempt_kg`, optional `opener_made`, `prev_attempt_made`) or a `jump_grid` mode (auto-generates conservative/balanced/aggressive candidate jumps around an opener or 2nd attempt and returns expected kg added = `target_kg * p_make` or `jump_kg * p_make`).
  - **Auto-enrichment:** Reads the selected Athlete's `sex`, `bodyweight_kg`, `equipment`, `age_class`, target `federation` / `tested`, and `prior_meet_miss_rate` from DynamoDB (`if-health` + `if-powerlifting-user-competitions`), allowing request-level overrides for what-if coaching questions.
  - **Rust AWS SDK & resilience:** Add `aws-sdk-sagemakerruntime` to `src/services/analytics/Cargo.toml`, grant `pl-analytics`'s IRSA role (`deploy/terraform/workload_identity.tf`) `sagemaker:InvokeEndpoint` scoped exclusively to `nolift-attempt-pmake`, enforce a **`6s` client timeout**, fail soft with a structured `unavailable` reason if the endpoint times out/errors, and enforce a per-Person rate limit (**20 uncached invocations/min** in `pl-valkey`).
  - **Valkey caching:** Cache predictions in `pl-valkey` for **24 hours** keyed by `ml:pmake:<model_version>:<sha256(rounded_feature_tuple)>` so repeat clicks and identical jump checks return in `<15ms` without touching SageMaker.
  - **Observability:** Emit OTel spans and metrics (`ml.pmake.cache_hit`, `ml.pmake.invoke_ms`, `ml.pmake.model_version`, `ml.pmake.error`) to the cluster OTel collector.
- **MCP + ADR 0008 wiring for `pl-analytics`:**
  - `pl-analytics` already serves `POST /mcp` (`src/services/analytics/src/mcp.rs`), but `src/services/analytics/src/caller.rs` currently reads mesh headers only and `"analytics"` is not yet in `litellm_mcp_domains` (`deploy/terraform/k8s/app/litellm_mcp.tf`).
  - Add ADR 0008 ES256 job-token verification (`Authorization: Bearer <jwt>`, checking signature against `PL_JOB_TOKEN_PUBLIC_KEY`, `aud`, `exp`, and allowed operation scope before running `access_context`) to `pl-analytics`, add `"analytics"` to `litellm_mcp_domains`, and register `predict_attempt_success` (`analytics:read`) in `src/services/assistant/internal/tools/catalog.go`.
  - Keep `pl-competition`'s `calculate_attempts` completely untouched (`<10ms`, pure deterministic).

---

### 5. Web & Mobile UI Behavior (`Tools → Attempt Selector`)

- **Explicit invocation only (no auto-call on load or keystroke):**
  - Deterministic attempt weights continue to update live at `0ms` as the lifter/coach/handler edits maxes, percentages, or increments.
  - Add an explicit **"Check Hit Probability"** button (visible to authenticated users with `analytics:read`) that sends one batched `predict_attempt_success` call for all currently configured 2nd and 3rd attempts (`S2, S3, B2, B3, D2, D3`).
  - While waiting (1–3s on cold start, `<15ms` on Valkey hit), show an inline loading state on the probability slot only—never blocking edits or saving.
  - Render calibrated `P(make)` percentages with clear aggressiveness bands (e.g., `>= 80%` Conservative, `60–79%` Balanced, `< 60%` Aggressive) and model version tooltip/footnote. Clear stale badges when attempt weights change until re-checked.

---

### 6. Cost Guardrails & Billing Hygiene

- **Expected monthly AWS spend:** **`~$0–$3/mo`** at personal/small-group scale (pennies per quarterly Spot Processing + Spot Training run; `$0/mo` Serverless idle; pennies for active invocations).
- **Hard Terraform guardrails (`deploy/terraform/modules/attempt_ml/`):**
  - `MaxConcurrency = 2` on the Serverless EndpointConfig.
  - AWS Budgets / CloudWatch billing alarm scoped to SageMaker at **`$5/mo`**.
  - S3 lifecycle policy on `ml/attempt-pmake/processed/` expiring intermediate Parquet splits after **30–90 days** while retaining registered `models/` and `eval/` artifacts.
- **Operational hygiene (enforced policy):**
  - **Zero** SageMaker Studio domains/notebooks, **zero** managed MLflow tracking servers, and **zero** persistent SageMaker EBS volumes. All ML code lives in `src/ml/attempt_pmake/`, is developed locally, and executes only as ephemeral Spot Processing/Training jobs via SageMaker Pipelines.

---

## Phased Implementation Plan

| Phase | Scope | Exit Bar / Verification |
|---|---|---|
| **Phase 1 — Terraform Infra & SageMaker Pipeline (`deploy/terraform/modules/attempt_ml/`, `src/ml/attempt_pmake/`)** | Provision SageMaker execution IAM role, S3 prefixes + lifecycle, Model Package Group `nolift-attempt-pmake`, `$5/mo` budget alarm, and GitHub Actions workflow `.github/workflows/ml-attempt-pmake.yml`. Build Processing, Spot Training, Calibration/Eval, and `inference.py` scripts with unit tests on fixture CSV rows. | First end-to-end Pipeline run succeeds on live OpenPowerlifting CSV in `ca-central-1`; `evaluation.json` passes `AUC >= 0.72`, `Brier < base_rate`, `ECE <= 0.02`; Model Package registered as `PendingManualApproval`. |
| **Phase 2 — Approve & Provision Serverless Endpoint** | Approve Model Package in Registry, pin ARN in Terraform, CI applies Serverless Endpoint (`2048 MB`, `MaxConcurrency = 2`). | Live `aws sagemaker-runtime invoke-endpoint` test returns calibrated JSON predictions for batched Squat/Bench/Deadlift 2nd & 3rd attempts within cold/warm SLA; verified zero Studio/MLflow/EBS resources exist. |
| **Phase 3 — `pl-analytics` Endpoint, Valkey Cache & MCP/ADR 0008 Wiring** | Add `aws-sdk-sagemakerruntime` + IRSA `InvokeEndpoint` on `pl-analytics`; implement `predict_attempt_success` with DynamoDB enrichment, Valkey 24h cache, `6s` timeout, 20/min uncached rate limit, authenticated-only check, and OTel metrics; add ES256 job-token verification to `pl-analytics` and register `"analytics"` in `litellm_mcp_domains` + `catalog.go`. | Rust unit/integration tests pass; live API check verifies unauthenticated denial, Valkey cache hit (`<15ms`), soft failure on simulated timeout, and `pl-assistant` MCP tool call answering attempt-aggressiveness questions with grounded numbers. |
| **Phase 4 — Web & Mobile Attempt Selector UI** | Add explicit **"Check Hit Probability"** button + calibrated `P(make)` / aggressiveness badges (EN/FR i18n) to Web (`src/frontend/`) and Mobile (`src/mobile/src/domains/tools/attempts-tool-view.tsx`) Attempt Selector screens. | Web & mobile builds/typecheck/lint pass; verified zero calls fire on page load or typing, and button click renders all 6 attempt probabilities cleanly (and degrades gracefully on timeout). |

---

## Considered Alternatives (Rejected)

- **EMR Serverless Spark `P(make)` (ADR 0016 §2.2):** Superseded — SageMaker Processing + Managed Spot XGBoost + Model Registry + Serverless Inference delivers tighter tabular ML tooling, native calibration packaging, and lower idle/run complexity without standing up Spark.
- **Training XGBoost on personal meet-day PRR residuals today:** Rejected due to extreme small-sample overfitting (~2–15 completed meets per lifter; OpenPowerlifting has no training logs). Deterministic `median_prr` in `pl-analytics` remains active until multi-athlete meet-pair volume justifies a follow-up ADR.
- **SageMaker Batch Transform lookup tables or in-process Rust XGBoost:** Rejected — Batch Transform forces coarse feature bucketing and skips live endpoint serving; in-process Rust scoring duplicates inference runtime/hot-reloading outside SageMaker.
- **Placing `predict_attempt_success` inside `pl-competition` or inside `calculate_attempts`:** Rejected to keep `calculate_attempts` pure, instant, and deterministic and to consolidate statistical/probabilistic models under `pl-analytics`.
- **Auto-scoring on Attempt Selector load/edit or exposing to anonymous traffic:** Rejected to eliminate accidental Serverless cold starts and prevent bots/crawlers from triggering paid AWS invocations.
- **Vanilla built-in XGBoost CSV serving without `inference.py`:** Rejected to eliminate train/serve feature-encoding skew and keep post-hoc calibration bundled atomically with the booster.

---

## Consequences

### Positive
- **Grounded probabilistic attempt selection:** Lifters, coaches, handlers, and `pl-assistant` get calibrated, data-backed 2nd/3rd attempt hit probabilities derived from ~3M+ competition rows without breaking deterministic formula invariants.
- **Authentic production MLOps at ~$0–$3/mo:** Exercises SageMaker Pipelines, Spot Processing, Managed Spot Training, Model Registry approval gates, Terraform-pinned Serverless Inference, Valkey caching, and OTel observability with hard billing guardrails.
- **Zero train/serve skew & clean rollback:** Booster, calibrator, and `feature_spec.json` ship atomically in `model.tar.gz`, and rolling back is a one-line Model Package ARN revert in Terraform.

### Negative / Risks
- **1–3s cold start on uncached first click:** Mitigated by explicit button trigger (expected latency on click), `2048 MB` CPU sizing, batched 6-attempt scoring in one RPC, 24h Valkey cache, and `6s` fail-soft timeout.
- **Population vs. individual calibration gap:** OpenPowerlifting reflects broad competition lifters; while `prior_meet_miss_rate`, `equipment`, `federation`, and `bodyweight_kg` personalize predictions, edge-case lifters (e.g., aggressive weight cuts or extreme injury comeback) can still diverge from population averages—UI copy should label probabilities clearly as historical competition estimates, not guarantees.
- **Additional MCP onboarding work on `pl-analytics`:** Exposing `predict_attempt_success` to `pl-assistant` requires adding ADR 0008 ES256 job-token verification to `pl-analytics` and registering `"analytics"` in `litellm_mcp_domains` (also unlocking future analytics MCP tools cleanly).
