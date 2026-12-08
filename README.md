# NoLift — A powerlifting meet-prep portal

Powerlifting is just a hobby for me. I got frustrated with my lack of progress,
so I decided to pull together all my historical training data and actually look
at what works.

Over six years of lifting I've had mixed experiences with coaches — some really
great, some providing cookie-cutter coaching. I came to the conclusion that my
bad experiences came down to a lack of communication. It's hard to explain six
years of training history to someone over a couple of sessions. This platform
exists to fix that: it puts everything — past workouts, fatigue profile,
competition history, and lift videos — in one place an athlete can share with
their coach.

This is a **competition-geared** notebook, not a free-form workout tracker. The
assumption is that the athlete is preparing for a meet, because meets give you
real dates, rules, and standards to anchor training around.

> This isn't meant to replace coaching. It's a notebook where athletes and
> coaches can use math and AI to collaborate on meet prep.

---

## Why I'm building it

I'm testing the app by being its first user. I use it for my own training and
meet prep and change things whenever I hit a gap or annoyance.

### My numbers

My last completed meet:

|                                               | Squat  | Bench  | Deadlift | **Total**  | Bodyweight |
| --------------------------------------------- | ------ | ------ | -------- | ---------- | ---------- |
| **Ottawa Open & Bench Press** CPU, 2025-10-04 | 185 kg | 115 kg | 220 kg   | **520 kg** | 78.2 kg    |

The projection at T‑1 week had me at 546.4 kg (total Projection-to-Result Ratio
of 0.952). My own notes from that day: _"sandbagged deadlifts: had at least
10 kg in me."_ Closing that gap between projected and actual is what the
projection-calibration math is for.

My goal for 2026 is a **550 kg total** and to try different federations.

### A learning tool, too

I'm also using this as a sandbox to work with distributed services, data
pipelines, AI tooling, and Kubernetes in a real system I actually rely on — so
yes, it's intentionally over-engineered for one lifter.

---

## Features

- **Dashboard** — current program state, maxes, upcoming meets, ranking
  percentiles, and full history exports (Excel, Markdown, PDF).
- **Sessions** — Month / Agenda / Compact calendar, planned vs logged sets,
  per-set statuses and miss reasons, RPE, wellness, pain log, rest timer, and
  video attachments.
- **Analysis** — Weekly overview, Past Blocks (with Excel / Markdown / PDF
  exports), Lifetime Compare, Maxes history, and a visual Custom Formulas
  builder with live previews and backtesting.
- **Designer** — training phases, drag-and-drop session builder, goals,
  federations, competitions, and exercise glossary.
- **Templates** — template library, block-to-template conversion, AI
  evaluation, and import jobs.
- **Import wizard** — AI-assisted spreadsheet import (classify, parse, resolve
  glossary, review, apply).
- **Glossary** — canonical exercise list, muscle mapping, fatigue profiles, and
  accessory e1RM estimates.
- **Lift profiles** — per-lift style notes, sticking points, stimulus
  coefficient, INOL thresholds, and e1RM multiplier.
- **Tools** — DOTS calculator, attempt selector, unit converter, percent table,
  plate calculator, and weight tracker.
- **Videos** — S3-backed lift video library with auto-generated thumbnails and
  signed CloudFront playback.
- **Rankings** — compare totals and DOTS against the OpenPowerlifting dataset.
- **Profiles** — public lifter profiles, search directory, and per-section
  privacy/publication controls.
- **Log** — supplement phases, biometrics/diet notes, and dated program notes.
- **Assistant & MCP** — global chat in the web app, Discord bot, and typed MCP
  tools over the same training data so nothing is locked behind the UI. In a
  private web chat, use `/compact` to continue from a summary or `/clear`
  to start with an empty conversation.

---

## Calculations

Deterministic analytics are the backbone — none of it is textbook-generic, every
formula was tuned for meet prep on noisy real-world training logs.

Highlights (full math and reasoning in [`docs/FORMULAS.md`](docs/FORMULAS.md)):

- **Conservative e1RM** — RPE-table / conservative-percent estimate, 90th
  percentile of executed sets over 6 weeks. No Epley/Brzycki.
- **Progression rate** — Theil-Sen regression on best weekly e1RM with
  deload-aware week indexing.
- **Meet projection & calibration (PRR)** — diminishing-returns curve with
  DOTS-scaled decay and peaking factors, re-calibrated from actual meet results.
- **4-dimensional fatigue & fatigue index** — axial, neural, peripheral, and
  systemic load tracking across failures, spikes, RPE, intensity density,
  monotony, and decaying reservoirs.
- **Stimulus-adjusted INOL** — weekly INOL adjusted by each lifter's per-lift
  stimulus coefficient.
- **Phase-aware RPE drift & readiness** — residual against phase targets and
  missing-data-aware readiness scoring.
- **Volume landmarks** — MV / MEV / MAV / MRV derived from training history.
- **Specificity, Banister CTL/ATL/TSB, taper quality, DOTS, and IPF GL**.

---

## AI components

The AI is narrow and tool-scoped. Neither the browser nor the domain services
talk to a model directly — conversational chat and domain AI jobs go through the
**Assistant** (`pl-assistant`, Go on Dapr durable workflows) and **LiteLLM**,
where model aliases and provider fallbacks live as config rather than app code.

Where AI shows up:

- Exercise **ROI correlation**, **program evaluation**, and **multi-block
  comparison** reports
- **Template evaluation** and **spreadsheet import** (classify, parse, map
  exercises)
- **Lift-profile** suggestions, **stimulus-coefficient** estimation, and
  **accessory e1RM** backfill
- **Glossary** cues, muscle-group mapping, and fatigue-profile estimation
- **Session note drafting**, **auto-regulation** suggestions, and the
  **Assistant** (web drawer + Discord)

### AI gateway (LiteLLM)

- **Model routing** — logical aliases (`pl-coordinator`, `pl-strong`, `pl-light`, etc.) with weighted routing and automatic fallbacks across ChatGPT, OpenRouter, and OpenAI-compatible providers.
- **Centralized control** — SSM-backed provider keys, MCP tool registration, and Authentik SSO for the admin UI.
- **Prompt caching** — exact cache in **Valkey** plus semantic lookup in **Qdrant** for domain AI calls.

### Keeping it honest

Every structured AI response is validated against a JSON schema before anything
uses it; bad output gets retried with the validation error and fails cleanly
after three misses instead of sneaking half-valid data through.

Valid JSON still doesn't mean good advice, so I keep a few hard rules:

- **Numbers come from code, not the model.** Fatigue trends, specificity,
  volume, and %1RM are all computed deterministically and handed to the model.
- **Closed choices and clamped ranges.** Suggestions pick from known options and
  muscles, and numeric outputs are bounded in code.
- **Nothing changes without you.** Imports wait for review, suggestions only
  prefill forms, and the Assistant can only propose diffs that you explicitly
  approve before anything writes.
- **No silent retries.** Interrupted jobs are surfaced so you can see what
  happened instead of silently re-running.

---

## Data pipeline

- **AWS EMR Serverless (Apache Spark)** — runs batch backtests for Custom
  Analytics Frames against historical holdouts and OpenPowerlifting cohorts,
  writing versioned report cards to S3.

---

## Kubernetes platform

- **OIDC & workload identity** — k3s ServiceAccount JWTs federated with AWS IAM
  (no static keys), plus **Authentik** + **OAuth2 Proxy** for user/admin SSO.
- **Scheduling & Spot workers** — bare-metal **k3s** paired with tainted private
  **EC2 Spot** workers over **Tailscale**, scheduled Auto Scaling, and graceful
  interruption draining.
- **Scale-to-zero** — **KEDA** + HTTP Add-on scales idle services to zero and
  wakes them on HTTP traffic or queued assistant jobs.
- **Service mesh & edge** — **Istio Ambient** (sidecarless STRICT mTLS + L7
  waypoint authorization), Kubernetes `NetworkPolicy`, **Cloudflare Tunnel**,
  and **NGINX Gateway Fabric**.
- **Monitoring & logging** — **Prometheus**, **Loki**, **Promtail**,
  `kube-state-metrics`, and **Grafana**.
- **GitOps & delivery** — **Packer** images to ECR, **Argo CD** + **Image
  Updater**, and modular **Terraform** stacks via an in-cluster runner.

---

## Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    UI["React PWA + SSR<br/>Vite · Mantine · Node"]
    Discord["Discord"]
  end

  subgraph Edge["Edge"]
    CF["Cloudflare Tunnel"] --> NGX["NGINX Gateway"]
  end

  subgraph Cluster["k3s + EC2 Spot · Istio Ambient Mesh"]
    FE["Frontend<br/>Node SSR + PWA"]
    Auth["Authentik + OAuth2 Proxy<br/>CNPG Postgres"]
    BE["Express API"]
    Valkey[("Valkey<br/>sessions + cache")]
    Services["19 Domain Services<br/>Rust · Go · Python<br/>HTTP + MCP"]
    Assistant["pl-assistant<br/>Go · Dapr · pgvector"]
    LLM["LiteLLM + Qdrant<br/>model aliases + prompt cache"]
    Obs["Prometheus · Loki · Grafana"]
  end

  subgraph AWS["AWS"]
    DDB[("DynamoDB")]
    S3[("S3 + CloudFront")]
    Lambdas["AWS Lambdas<br/>Rust · Go · Python"]
    Spark["EMR Serverless<br/>Apache Spark"]
  end

  UI --> CF
  NGX --> FE & Auth
  Auth --> BE --> Valkey
  BE --> Services & Assistant
  Discord <--> Assistant
  Assistant --> LLM
  Services --> DDB & S3
  BE --> Lambdas & Spark
  S3 --> UI
```

What tech I'm using and where it fits:

- **Frontend** — React 19, TypeScript, Vite, Mantine, Zustand, PWA offline
  caching, plus a lightweight Node server for server-rendered public pages and
  dynamic sitemaps.
- **API & Microservices** — Express gateway over 19 domain services split by
  concern: **Rust** for compute-heavy services (`analytics`, `rankings`,
  `imports`), **Go** for exports, AI report orchestration, lift profiles, and
  core domain services, and **Python** for the remaining domain handlers. Every
  service exposes typed HTTP and MCP operations over an **Istio Ambient** mTLS
  mesh.
- **Auth & Caching** — **Authentik** (with Discord OIDC) and **OAuth2 Proxy**
  for login, **Valkey** for sessions and deterministic/report caching, and
  **Qdrant** + Valkey for exact/semantic domain prompt caching.
- **AI & Durable Workflows** — `pl-assistant` in **Go** on **Dapr Workflows**
  backed by **CNPG Postgres + pgvector**, calling models and MCP tools through
  **LiteLLM**.
- **Data & AWS** — **DynamoDB** for training records and saved Custom Analytics
  Frames, **S3 + CloudFront** for videos/reports/datasets, **AWS Lambdas**
  (Rust for custom formula previews,
  Python/FFmpeg for video thumbnails and directory sync), and **EMR Serverless
  (Apache Spark)** for batch backtests.
- **Infra & Delivery** — **Packer** for all container images, **Terraform**
  (AWS, Cloudflare, and cluster stacks), **Argo CD + Image Updater** on a
  bare-metal **k3s** node with optional private **EC2 Spot** workers over
  Tailscale, and **Prometheus / Loki / Grafana** for monitoring.

For request flows, data model, caching, auth, and deployment details, see
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Roadmap

1. **Finish athlete features, pull in more data, and deepen custom insights**
   - Round out the remaining athlete training and meet-prep workflows.
   - Pull in more training, competition, and reference data through automated
     analytics pipelines.
   - Expand custom metrics, backtesting, and custom structured exports (upload
     your own templates and formatting rules for coach check-ins or spreadsheets).
2. **Coach & handler collaboration**
   - Two-way discovery and management: coaches and handlers can find, onboard,
     and manage athletes, and athletes can find a coach or handler and share
     their complete training notebook with them.

---

## Repository map

```
ai-powerlifting/
├── src/
│   ├── backend/              Express API gateway
│   ├── frontend/             React 19 + Vite PWA and public SSR server
│   ├── services/             Typed HTTP/MCP domain services (Rust, Go, Python)
│   ├── lambda/               AWS Lambdas (Rust, Go, Python)
│   ├── pipeline/             Apache Spark batch jobs
│   └── dependencies/types/   Shared TypeScript types
├── docker/                   Packer image templates (*.pkr.hcl)
├── deploy/argocd/            Kubernetes manifests tracked by Argo CD
├── terraform/                AWS, Cloudflare, and k3s Terraform stacks
└── docs/                     Architecture and formulas documentation
```

Deep dives: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and
[`docs/FORMULAS.md`](docs/FORMULAS.md).
