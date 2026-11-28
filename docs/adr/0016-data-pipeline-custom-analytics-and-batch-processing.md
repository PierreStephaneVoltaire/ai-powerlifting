# ADR 0016 — Cost-disciplined MLOps data pipeline, Spark batch validation, and RAG ingestion

**Status** Accepted (Pass 2 — Finalized for implementation) · **Date** 2026-11-28

**Target feature branch:** `feature/adr-0016-data-pipeline-mlops`

## Context

NoLift's goals extend beyond a personal training log: it serves as an authentic **MLOps / Data-DevOps** portfolio platform with real production training data (~442 completed sessions / 121 active weeks), ~3M+ rows of public OpenPowerlifting records already stored in `powerlifting-data-2b0f699b`, and an existing private reference RAG stack (`powerlifting-reference-documents` S3 bucket, `reference-litellm` embeddings, and Qdrant in `pl-prompt-cache`).

In Pass 1, we evaluated stack options against two hard constraints:
1. **Strict budget ceiling**: Target **`<$15–$20/month` total incremental cloud spend** (never `$25+/month`).
2. **MLOps / Data-DevOps relevance**: Prioritize high-signal production data/AI infrastructure (**Apache Spark**, **AWS Lambda CDC**, **self-hosted Kafka/Redpanda on EC2 Spot**, **Databricks Free Edition + MLflow**, optional hard-capped **Snowflake**, and automated **RAG knowledgebase ingestion & eval**) while skipping redundant tools that add ops/RAM overhead without career leverage (no DuckDB, no Dagster, no AWS MSK Serverless `$540+/mo`, no AWS Glue 2-DPU floor).

Custom interactive/batch user formulas and analytics frames are cleanly separated into **ADR 0017** (`feature/adr-0017-custom-analytics-frames`) so both ADRs can be implemented in parallel without merge conflicts.

---

## 1. Architecture & Verified Monthly Cost Budget (1-user scale)

| Layer | Selected technology | Deployment & IaC | Verified est. monthly cost |
|---|---|---|---|
| **CDC & Event Producer** | **AWS Lambda** (Python 3.12) on DynamoDB Streams (`if-sessions`, `if-health`, `if-powerlifting-glossary`) | Terraform (`terraform/modules/data_pipeline/`) | **$0/mo** (permanent Lambda free tier: 1M reqs + 400k GB-s/mo) |
| **Event Streaming** | **Self-hosted Kafka (Strimzi KRaft) or Redpanda Community** single-node broker | Argo CD (`deploy/argocd/pipeline/`) pinned to **`nolift.io/pool=aws-spot`** (zero home-node RAM) | **$0 extra license** (runs on existing EC2 Spot worker) |
| **Lakehouse Storage** | **S3 Partitioned Parquet** (`bronze/`, `silver/`, `gold/`, `glossary_scd2/`) in `powerlifting-data-2b0f699b` | Existing S3 bucket + lifecycle rules | **~$0.50–$1.50/mo** |
| **Automated AWS Spark** | **AWS EMR Serverless (Apache Spark, Flex tier, scale-to-zero)** | Terraform + GitHub Actions / EventBridge schedule | **~$1–$5/mo** (10–30 min/wk batch runtime, 1-min billing minimum) |
| **Experimentation & MLflow** | **Databricks Free Edition** running the same portable PySpark + MLflow notebooks on public OpenPowerlifting data | Portable `pipeline/notebooks/` + repo sync | **$0/mo** (non-commercial companion) |
| **Gold Warehouse (Optional)** | **Snowflake X-Small** (`AUTO_SUSPEND = 60`, hard Resource Monitor `CREDIT_QUOTA = 4` credits/mo, `SUSPEND_IMMEDIATE`) | Optional Terraform module (`snowflake_enabled = false` by default) | **$0/mo** off · **~$6–$12/mo** hard-capped when enabled |
| **RAG Knowledgebase ETL** | **S3 Event → Lambda / Kafka → `reference-litellm` embeddings → Qdrant** + automated retrieval eval gate | Reuses existing `powerlifting-reference-documents`, `reference-litellm`, and Qdrant | **$0/mo** infra (pennies in embedding tokens) |
| **Total incremental spend** | **Core MLOps pipeline** / **With hard-capped Snowflake** | — | **`~$2–$7/mo`** core · **`~$8–$18/mo`** with Snowflake (strictly `<$20/mo`) |

### Clarifying Databricks Free Edition (C5) vs. AWS EMR Serverless Flex (C1)

Web verification of **Databricks Free Edition** confirmed that C5 and C1 do **not** fully overlap:
- **Databricks Free Edition (`$0/mo`)** runs strictly on managed serverless compute with restricted outbound network access and **cannot attach custom AWS IAM roles or mount private external S3 buckets** for automated production pipelines. However, it provides free **Spark, Delta Lake, and managed MLflow tracking/evaluation**, making it ideal as a zero-cost experimentation and public OpenPowerlifting portfolio workspace.
- **AWS EMR Serverless Flex (`~$1–$5/mo`)** runs natively inside NoLift's AWS account (`ca-central-1`) via Terraform + IAM workload identity, reads/writes private S3 Bronze/Silver/Gold Parquet directly, and scales to zero when idle.

By structuring all Spark transforms in a **single portable PySpark Python package** (`pipeline/spark/`), EMR Serverless executes automated in-AWS jobs while Databricks Free Edition runs the same modules interactively with MLflow tracking.

---

## 2. Accepted pipeline workloads

### 2.1 CDC, SCD Type 2 versioning, and Spot-hosted Kafka/Redpanda

1. **DynamoDB Streams → Lambda CDC (`src/lambda/pipeline-cdc/`)**:
   - Enable `NEW_AND_OLD_IMAGES` streams on `if-sessions`, `if-health`, and `if-powerlifting-glossary`.
   - Lambda appends raw change records to `s3://<data-bucket>/bronze/<entity>/dt=YYYY-MM-DD/` as Parquet/NDJSON, writes **SCD Type 2** versioned rows for `glossary` (`effective_from`, `effective_to`, `is_current`, `record_hash`) and `lift_profiles`, and publishes structured CloudEvents to the Spot-hosted Kafka/Redpanda broker (`nolift.sessions.changed`, `nolift.glossary.changed`, `nolift.references.uploaded`).
2. **Spot-hosted Kafka / Redpanda (`deploy/argocd/pipeline/`)**:
   - Single-node **Redpanda Community** (or Strimzi KRaft Kafka) deployed via Argo CD with `nodeSelector: {nolift.io/pool: aws-spot}` and matching toleration (`NoSchedule`), keeping the home control plane's RAM untouched.
   - Because Spot instances can be reclaimed, Kafka/Redpanda is treated as a **replayable event bus** (state of record remains DynamoDB + S3 Bronze), with an idempotent backfill trigger from DynamoDB/S3 on cold start.

### 2.2 Portable PySpark batch jobs (`pipeline/spark/`)

1. **Silver & Gold Medallion transforms**:
   - Normalize Bronze CDC into typed **Silver Parquet** (`athletes`, `sessions`, `sets_exploded` expanding `sets_data`, `glossary_scd2`, `competitions`) and **Gold Parquet** (`weekly_metrics`, `feature_store`, `backtest_report_cards`).
2. **OpenPowerlifting Attempt ETL & `P(make)` Model**:
   - Extend OpenPowerlifting ingestion (currently stripping attempt columns in `pl-rankings`) to write year-partitioned Parquet retaining `Squat1Kg`–`Squat3Kg`, `Bench1Kg`–`Bench3Kg`, `Deadlift1Kg`–`Deadlift3Kg`, `Date`, `WeightClassKg`, `Equipment`, `Sex`, `AgeClass`, `Tested`.
   - Train a calibrated attempt-success probability model **`P(make | lift, attempt_num, jump_pct, sex, equipment, bw_class)`** and run Monte Carlo meet-day attempt simulations; export lightweight model artifacts (`p_make_model.json`) to S3 Gold (and log metrics/parameters in MLflow on Databricks Free Edition).
3. **Time-Blocked Backtest & Weight-Validation Harness (honoring ADR 0015 / `Q9` leakage rules)**:
   - Recomputes ADR 0015 metrics over full historical training weeks and scores every indicator against next-week outcomes (`delta_e1rm%`, RPE residual, failed-set occurrence).
   - **Strict out-of-sample protocol**:
     - Use **time-blocked cross-validation** across older training history only (never random K-fold).
     - Test whether increasing `rpe_stress` weight (which showed `rho = +0.535` on exploratory data) improves out-of-sample prediction, applying **L2 shrinkage toward the current hand-set weights** to prevent small-sample overfitting.
     - **Reserve the latest ~20 weeks** strictly from tuning, and evaluate final weight candidates on **newly logged future weeks** as a genuinely unseen test split.
   - Run the **±0.15 AI prior sensitivity sweep** across glossary `fatigue_profile` and `lift_transfer` values and publish a versioned **Backtest Report Card** JSON/Parquet to S3 Gold (read-only API/UI surface in `pl-analytics` or `pipeline`).
   - Run empirical **per-lift recovery half-life estimation** with bootstrap uncertainty intervals (feeding ADR 0015's uncertainty-labeled learned estimates).

### 2.3 MLOps RAG knowledgebase ingestion & evaluation (`pipeline/rag/`)

Extends NoLift's existing `powerlifting-reference-documents` S3 bucket (`references/supplements/*`, `references/federation-rules/*`), `reference-litellm` (`/v1/embeddings`), and Qdrant (`pl-prompt-cache`):
1. **Event-driven ingestion**: Uploading a new supplement evidence summary (e.g., licensed/user-curated Examine-style structured summaries) or official **federation rulebook PDF/Markdown** (IPF, CPU, WRPF, etc.) to S3 triggers a Lambda/Kafka ingestion job that:
   - Extracts clean sections/tables with deterministic metadata (`source`, `collection`, `federation_id`, `edition`, `effective_date`, `doc_hash`, `chunk_id`).
   - Generates embeddings via `reference-litellm` and upserts versioned points into Qdrant (replacing stale chunks by `doc_hash` atomically).
2. **Automated MLOps retrieval evaluation gate**:
   - Maintains a golden YAML/JSON eval set of domain Q&A queries (federation equipment/attempt rules + supplement dose/evidence questions) and runs `Recall@k` / citation-hit checks in CI / post-ingest before promoting a new collection alias, logging eval scores as versioned artifacts in S3 (and optionally MLflow).
3. **Compliance boundary**: Ingest only publicly published official federation rulebooks and authorized/user-owned evidence notes; never scrape paywalled content in violation of source terms.

### 2.4 Optional Snowflake Gold stage (`terraform/modules/snowflake_gold/`, default disabled)

- Provisioned cleanly via Terraform behind `var.snowflake_enabled = false` so the core branch deploys at `~$2–$7/mo` with zero external account setup required.
- When toggled on: creates an X-Small warehouse (`AUTO_SUSPEND = 60`, `AUTO_RESUME = TRUE`), a strict **Resource Monitor (`CREDIT_QUOTA = 4`, `SUSPEND_IMMEDIATE` at 100%)**, an S3 External Stage reading `s3://<data-bucket>/gold/`, and scheduled `COPY INTO` tasks for Gold tables.

---

## 3. File-ownership boundary (parallel branch isolation)

Owns exclusively:
- `pipeline/` (new top-level directory: `pipeline/spark/`, `pipeline/rag/`, `pipeline/notebooks/`, `pipeline/tests/`)
- `src/lambda/pipeline-cdc/` and `src/lambda/rag-ingest/` (new Lambdas)
- `terraform/modules/data_pipeline/` and `terraform/modules/snowflake_gold/` (new Terraform modules + additive root wiring)
- `deploy/argocd/pipeline/` (new Argo CD app for Spot-hosted Redpanda/Kafka)
- `docs/DATA_PIPELINE.md` (architecture + cost guardrails)

**Zero file overlap** with ADR 0013 (frontend SSR), ADR 0014 (security hardening), ADR 0015 (Rust formula fixes), or ADR 0017 (custom analytics frames Lambda & UI).

## Consequences

- Delivers high-signal **MLOps / Data-DevOps** artifacts (Terraform-managed EMR Serverless Spark, Spot-hosted Kafka/Redpanda on k3s via Argo CD, Lambda CDC with SCD Type 2, portable Databricks Free + MLflow notebooks, automated RAG ingestion + retrieval evals, and optional hard-capped Snowflake) well under the `$20/mo` ceiling.
- Provides a rigorous, leakage-free time-blocked validation harness to govern future ADR 0015 formula weight updates.
- Wave 3 app-capture features (structured meet-day debrief, session start time capture, weight-class cut projection, coach attention ranking) remain deferred to a follow-up ADR after ADRs 0013–0017 merge.
