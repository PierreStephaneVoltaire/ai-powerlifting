# NoLift A powerlifting meet-prep portal

Powerlifting is just a hobby for me. I got frustrated with my lack of progress,
so I decided to pull together all my historical training data and actually look
at what works.

Over six years of lifting I've had mixed experiences with coaches some really
great, some providing cookie-cutter coaching. I came to the conclusion that my
bad experiences came down to a lack of communication. But it's hard to explain
six years of training history to someone over a couple of sessions. This
platform exists to fix that: it aggregates everything past workouts, fatigue
profile, even past competition performance and lift videos into one
place an athlete can share with their coach so they can collaborate on training.

This is a **competition-geared** notebook, not a free-form workout tracker. The
assumption is that the athlete is preparing for a meet, because meets provide the
guidelines and standards an athlete must adhere to a much better anchor for a
training app than open-ended logging.

> This is not meant to replace coaching. It's a notebook where coaches and
> athletes can use formulas and AI to collaborate on their meet-prep journey.

---

## Why I'm building it

I'm testing the app by being its first user. I use it for my own training and
comp prep and adjust it based on perceived needs or bugs I run into.

### My numbers

My last completed meet:

|                                               | Squat  | Bench  | Deadlift | **Total**  | Bodyweight |
| --------------------------------------------- | ------ | ------ | -------- | ---------- | ---------- |
| **Ottawa Open & Bench Press** CPU, 2025-10-04 | 185 kg | 115 kg | 220 kg   | **520 kg** | 78.2 kg    |

The projection at T‑1 week had me at 546.4 kg (total Projection-to-Result Ratio
of 0.952). My own notes from that day: _"sandbagged deadlifts: had at least
10 kg in me."_ That gap between projected and actual is exactly what the
projection-calibration math is designed to close over future meets.

My goal for 2026 is a **550 kg total** and to explore different federations. I
haven't locked down which meet I'm running yet, so the current program targets
aren't shown here they shift as I decide.

### A learning tool, too

I'm also using this project as a learning tool to play with AI prompting
techniques, tools, and AI-specific architecture, and to keep my software-design
skills fresh. Expect the AI side to evolve fast.

---

## Features

The portal is split into athlete-facing features today, with social features on
the roadmap.

### Training

- **Dashboard** the main hub summarizing the current program state.
- **Sessions** calendar (Month / Agenda / Compact views), full session editor
  with planned vs logged work, per-set statuses, failure reasons, RPE, wellness,
  pain log, and video attachments.
- **Analysis** the analytics hub with four tabs:
  - **Weekly** current maxes, compliance, fatigue, readiness, peaking,
    workload, alerts, and AI correlation + program evaluation.
  - **Blocks** per-block deterministic analytics, AI evaluation, and Excel / Markdown / PDF exports ([ADR 0018](docs/adr/0018-analytics-pdf-export.md)).
  - **Compare** cross-block and lifetime comparison (deterministic + AI).
  - **Maxes** all-time and windowed max history.
  - **Custom Frames** visual Formula Builder (no coding required) to fork and
    tune training metrics (INOL, Fatigue Index, Readiness, Rolling Progression,
    Recovery Decay) with live Rust Lambda previews and Spark batch backtesting
    ([ADR 0017](docs/adr/0017-custom-formulas-and-analytics-frames.md)).
- **Designer** phase CRUD, drag-and-drop session design, goals, federations,
  competitions, glossary.
- **Templates** library, creation, block-to-template conversion, AI
  evaluation, import jobs.
- **Import wizard** AI-assisted spreadsheet import (classification → parse →
  glossary resolution → apply).
- **Glossary** canonical exercise definitions, muscle mapping, generated
  exercise text, fatigue profiles, accessory e1RM estimates.
- **Lift profiles** per-lift (squat/bench/deadlift) style notes, sticking
  points, stimulus coefficient, INOL thresholds, e1RM multiplier.
- **Tools** DOTS calculator, attempt selector, unit converter, percent table,
  plate calculator, weight tracker.
- **Videos** S3-backed lift video library with auto-generated thumbnails.
- **Rankings** compare your totals/DOTS against the OpenPowerlifting dataset.
- **Profiles** public lifter profile search and your own profile management.
- **Supplements / Biometrics / Notes** supplement phases, diet & recovery
  notes, dated program notes.

### The UI is just one interface

The portal is one way in. The same training data is available through the
**Discord bot** and the in-app assistant, and through **MCP**:
every domain operation is a typed tool. The backend is a thin transport layer
over those same operations, so nothing is locked behind the UI.

---

## Calculations

The deterministic analytics are the backbone. None of it is textbook-generic
every formula was customized for meet prep on real (noisy) training logs.

Highlights (full math and reasoning in [`docs/FORMULAS.md`](docs/FORMULAS.md)):

- **Conservative e1RM** RPE-table / conservative-percent estimate, 90th
  percentile of executed sets over 6 weeks. No Epley/Brzycki.
- **Progression rate** Theil-Sen regression on best weekly e1RM, deload-aware
  effective-week indexing.
- **Meet projection** diminishing-returns curve, DOTS-gated decay & peak
  factors, taper- and deload-aware, clamped ceiling.
- **Projection calibration (PRR)** post-meet re-tuning of the decay factor
  from actual-vs-projected ratios.
- **4-dimensional fatigue** axial / neural / peripheral / systemic, nonlinear
  per-set load scaling.
- **Fatigue index** failures, acute spikes, RPE, intensity density, monotony,
  and decaying reservoirs; skip-rate isn't allowed to dilute real fatigue.
- **Stimulus-adjusted INOL** INOL modulated by per-lift stimulus coefficient.
- **Phase-aware RPE drift & readiness** residual against phase target midpoint,
  missing-data-aware re-weighted readiness score.
- **Volume landmarks** MV / MEV / MAV / MRV from whole-program history.
- **Specificity ratio** narrow & broad SBD specificity with weeks-to-comp
  bands.
- **Banister CTL/ATL/TSB**, taper quality, **DOTS** and **IPF GL** scoring.

## AI components

The AI is narrow and tool-scoped. The browser never talks to a model, and
neither do the domain services. There are two paths. Conversational help goes
through the **Assistant** (`pl-assistant`), a Go service on Dapr durable
workflows. Analytics reports and imports use the domain job API. The Assistant
runs those jobs as Dapr workflows through the same LiteLLM gateway.

Models are only ever named by LiteLLM alias, and providers are registered once
in LiteLLM. Right now the subscription-backed aliases run on my ChatGPT
subscription. `pl-analysis` uses Gemini 4 Hydrogen through OpenRouter, and
LiteLLM also registers Gemini 4 Carbon, Neon, and Argon. The model and fallback
configuration lives in the LiteLLM registry. The
heavier reviews (program evaluation, multi-block comparison, template
evaluation) run at high effort; everything else runs at medium.

Where the AI shows up:

- Exercise **ROI correlation** analysis
- **Program evaluation** (full-block, structured stance/strengths/strategy)
- **Multi-block lifetime comparison**
- **Template evaluation** against what the program is meant to do
- **Lift-profile** option suggestions and stimulus-coefficient estimation
- **Accessory e1RM backfill**
- **Spreadsheet import** (classify / parse / glossary-resolve)
- **Glossary text generation**, muscle-group and fatigue-profile estimation
- **Session note drafting** and **auto-regulation** suggestions
- The **Assistant**: chat in the web drawer and in Discord, with proposed
  changes you approve

### AI access

AI features are gated by the Authentik **`pro`** group.

### The Assistant

Each conversation turn is a Dapr workflow. Model calls, tool calls and
proposals are checkpointed activities stored in a Postgres cluster
(`assistant-postgres`, pgvector), so a turn resumes on another replica if a pod
dies. History is held on the server; a request carries only the new message.
The turn loads recent turns you may see, plus similar snippets from other
conversations, with the permission filter applied before similarity ranking.
Discord uses one shared conversation per athlete and channel, with
speaker-labelled history, and a reply is only delivered if every participant
is still allowed to see it.

There is no classifier step in front. A coordinator model answers directly or
delegates to a responder subagent at a low, medium or high complexity tier
(optionally with web research), reviews what comes back, and can escalate to a
stronger tier. A security subagent can only tighten what's allowed. Every
decision is recorded as an orchestration event. The model aliases are
`pl-coordinator`, `pl-responder-fast`, `pl-strong`, `pl-web` (web research
only), `pl-light` (security) and `pl-embed`.

Tool calls never carry a model-chosen identity. Each call gets a short-lived
signed job token (person, athlete, conversation, workflow, scope) that every
domain service verifies, forwarded through the LiteLLM MCP gateway with a
per-consumer virtual key. Unknown operations and bad tokens are denied.

The assistant can't write directly. It can only propose a change, which is
validated against the operation's input schema, stored with a structured diff
and the target version, and committed after you approve it (buttons in the web
drawer, a reply in Discord). The commit re-checks the version, is idempotent,
and reports any failure back to you. Everything is written to an append-only
audit table. The global assistant drawer opens from the top bar on any page,
alongside scoped drawers in sessions, goals, supplements, biometrics and
templates, streams the model's text as it's produced, and has a Stop button that
terminates the workflow. See ADR-0007 and ADR-0008.

### How a request runs

This is the path for analytics reports and imports, which still use the Coach.

The domain code does the real work. It loads the data, computes the numbers,
and only stops when it needs the model to interpret them. At that point it
hands the Coach a prompt and the exact JSON shape it expects back, waits for
the answer, then picks up where it left off. The frontend just polls until the
job is done.

```mermaid
sequenceDiagram
  participant UI as Browser
  participant BE as Express backend
  participant SVC as Domain service
  participant C as Coach
  participant M as LiteLLM
  UI->>BE: request an AI feature
  BE->>SVC: run the operation
  SVC->>C: start a job
  SVC-->>C: needs the model (prompt + JSON shape)
  C->>M: prompt, by model alias
  M-->>C: JSON
  C->>C: validate, retry up to 3 times
  C->>SVC: resume with the answer
  SVC-->>C: result
  BE->>C: poll for the result
  C-->>BE: result
  BE-->>UI: result
```

The analysis reports are cached. If nothing about the data changed, you get
the stored report, and two people opening the same report share one job.

### Keeping it honest

Every answer is checked against its JSON schema before anything uses it. A bad
answer is sent back to the model with the error, and after three misses the
job fails instead of passing on something half-valid.

The shape being right doesn't make the content right, so the rest of the
guard rails are about keeping the model away from making things up:

- **Numbers come from the app, not the model.** Specificity, fatigue trends,
  sets per muscle and % of max are all computed in code and handed over.
- **Closed answers where possible.** Lift-profile suggestions can only pick
  from the form's options, and muscle estimates can only name known muscles.
- **Ranges are clamped in code**, like the 1.0–2.0 stimulus coefficient.
  Fatigue estimates aren't bounded yet.
- **Nothing is saved without you.** Suggestions pre-fill the form, imports are
  staged for review, and the Assistant only proposes changes you approve.
- **No silent retries.** If a job is interrupted, it's flagged so you can
  check what happened instead of being re-run.

What's not checked is whether a valid answer is a _good_ one. The reports are
advice, they cite the numbers they were given, and you can regenerate them.

### Running things in parallel

Each provider has its own limit on how many calls run at once; extra jobs
just wait their turn. The ChatGPT subscription throttles at about two
concurrent requests per account, so it stays at 2 and the Coach stays at one
pod while it's in use. API-key providers can go higher.

---

## Architecture

Public routes (`/`, `/about`, `/profiles` and `/profiles/:nickname`) return
semantic HTML on the first response. Home and About content is rendered at
build time from the page components. The profile directory and profiles are
rendered per request from anonymous public API reads through OAuth2 Proxy.
Public profile HTML and `/sitemap.xml` are cached for 60 seconds in the frontend.
Authenticated routes receive the SPA shell. See [ADR 0013](docs/adr/0013-public-page-html-rendering.md)
and the [architecture guide](docs/ARCHITECTURE.md#public-page-rendering).

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    UI["React PWA<br/>Vite + Mantine"]
    DiscordApp["Discord"]
  end

  subgraph Edge["Edge"]
    CF["Cloudflare<br/>DNS + tunnel"]
  end

  subgraph Cluster["k3s cluster"]
    Tunnel["cloudflared"]
    Gateway["NGINX Gateway Fabric"]
    FE["Frontend Node server<br/>public HTML + Vite PWA"]
    Proxy["OAuth2 Proxy<br/>login + sessions"]
    BE["Express API<br/>auth context + cache"]
    Valkey[("Valkey<br/>cache + sessions")]
    Services["19 typed domain services<br/>HTTP + MCP"]
    Analytics["pl-analytics<br/>Rust"]
    AnalyticsAI["pl-analytics-ai<br/>Go, AI reports"]
    AnalyticsExport["pl-analytics-export<br/>Go, exports"]
    Rankings["pl-rankings<br/>Rust, OpenPowerlifting data"]
    Assistant["pl-assistant<br/>Go, Dapr workflows"]
    AssistantDB[("assistant-postgres<br/>pgvector")]
    Bot["pl-coach-discord<br/>gateway bot"]
    LiteLLM["LiteLLM<br/>model aliases + fallbacks"]
    Runner["Actions runner<br/>applies k8s stacks"]
    Auth["Authentik + Discord OAuth"]
    Postgres[("Postgres<br/>CNPG, Authentik data")]
    Monitoring["Prometheus, Loki,<br/>Grafana"]
  end

  subgraph AWS["AWS"]
    STS["STS<br/>workload role sessions"]
    Discovery["S3 OIDC issuer<br/>discovery + public keys"]
    DDB[("DynamoDB")]
    S3[("S3<br/>videos, media, dataset")]
    CDN["CloudFront<br/>signed media"]
    Sync["Lambda<br/>master-sync"]
    Thumbs["Lambda<br/>video thumbnails"]
    CustomFrames["Lambda (Rust)<br/>custom-frames preview"]
    EMR["EMR Serverless<br/>Spark backtests"]
  end

  UI --> CF --> Tunnel --> Gateway
  Tunnel -->|"auth host"| Auth
  Auth --> Postgres
  Gateway -->|"/"| FE
  Gateway -->|"/api and /oauth2"| Proxy
  FE -->|"anonymous public API reads"| Proxy
  Proxy -->|"API requests"| BE
  Proxy -->|"OIDC"| Auth
  Proxy -->|"sessions"| Valkey
  BE --> Valkey
  BE -->|"typed operations"| Services
  Services --- Analytics
  Analytics <-->|"gRPC"| AnalyticsAI
  AnalyticsAI -->|"gRPC"| AnalyticsExport
  AnalyticsAI -->|"domain jobs"| Assistant
  Services --- Rankings
  Services <-->|"domain jobs and continuations"| Assistant
  DiscordApp <-->|"websocket"| Bot
  BE -->|"chat and jobs"| Assistant
  Bot --> Assistant
  Assistant --> AssistantDB
  Assistant -->|"model calls + MCP tools"| LiteLLM
  Tunnel -->|"llm host"| LiteLLM
  Services -->|"projected service-account token"| STS
  STS -->|"verify issuer and keys"| Discovery
  STS -->|"temporary role credentials"| Services
  Services --> DDB
  Services --> S3
  BE -->|"custom frames"| CustomFrames
  BE -->|"batch backtests"| EMR --> S3
  Rankings --> S3
  S3 --> CDN --> UI
  S3 -->|"upload event"| Thumbs --> DDB
  DDB -->|"stream"| Sync --> DDB
  Runner -.->|"terraform"| Cluster
```

The stack runs on a **bare-metal k3s** node to keep costs down, behind a
Cloudflare tunnel so nothing is exposed directly. Each domain (sessions,
program, templates, analytics, rankings and so on) is its own small service, so
something heavy like loading the OpenPowerlifting dataset for rankings can't
take the rest down with it. Only the heavy compute (analytics and rankings) is
Rust; the AI reports and exports split off from it are small Go services. AWS
holds the data, plus three Lambdas: `master-sync` (copies the competition
directory to every athlete), `video-thumbnail` (FFmpeg thumbnails), and
`powerlifting-custom-frames` (a Packer-built Rust Lambda evaluating declarative
custom formulas for Tier 1 live previews, paired with optional EMR Serverless
Spark batch backtests; see [ADR 0017](docs/adr/0017-custom-formulas-and-analytics-frames.md)).

Every model call goes through LiteLLM at `llm.nolift.training`. The ChatGPT
subscription is logged in there once instead of in each pod, and the app only
asks for an alias like `pl-coordinator`, so I can group providers and set
fallbacks (OpenRouter and so on) without touching the app.

Logins go through Authentik with Discord as the identity source, backed by a
CNPG Postgres cluster in the same k3s node. Prometheus, Loki and Grafana watch
the cluster; Grafana is reached by port-forward on `localhost:3000`.

AWS-using workloads receive a projected Kubernetes service-account token and
exchange it with AWS STS for a dedicated IAM role session. IAM trusts the
service account's namespace, name and STS audience. AWS reads the k3s issuer's
public OIDC discovery document and signing keys from S3. The deployment pipeline
publishes these documents and configures the issuer before rolling out workloads.
See [AWS workload identity](docs/ARCHITECTURE.md#aws-workload-identity)
and [ADR 0010](docs/adr/0010-aws-workload-identity-and-network-hardening.md).

Optional EC2 Spot workers in private subnets join the k3s cluster over
Tailscale. They have no public IPs or direct inbound access; one ARM64 fck-nat
instance provides IPv4 egress. Workers are tainted so workloads remain on the
home node unless explicitly opted in.
Worker interruption handling drains nodes before termination. See
[ADR 0011](docs/adr/0011-argocd-mutation-injection-and-spot-workers.md).

CI provisions AWS, Cloudflare and the cluster platform. Argo CD tracks the
portal, Coach and gateway manifests on `master`. Terraform injects the
deployment-specific values into three Argo Applications. After the initial
handoff, Image Updater follows the ECR digest behind each repository’s
`latest` tag. [Deployment workflow](.github/workflows/build-images.yml)

For more on the request flow, data model and caching, see
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

### Target release form

A **PWA** for quick validation and testing installable, offline-capable, and
fast to iterate on.

---

## Roadmap

Right now the focus is **athlete-specific features**. Planned social features:

```mermaid
erDiagram
  ATHLETE ||--o{ GOAL : "sets"
  ATHLETE ||--|| COACH : "has at most 1"
  ATHLETE ||--|| HANDLER : "has at most 1"
  COACH ||--o{ ATHLETE : "coaches (1-to-many)"
  HANDLER ||--o{ ATHLETE : "handles (1-to-many)"
  ATHLETE ||--o{ SESSION : "logs"
  ATHLETE ||--o{ COMPETITION : "prepares for"
  COACH ||--o{ PROGRAM_NOTE : "collaborates on"
  ATHLETE ||--o{ PROGRAM_NOTE : "collaborates on"
```

- **Custom structured exports** ([ADR 0019](docs/adr/0019-custom-structured-export.md), Proposed): a dedicated Custom Export designer (separate from standard one-click exports) where athletes upload/update namespaced template files, select data sections, ranges, and formats (Excel, Markdown, PDF) via radios, and define AI-assisted formatting rules (e.g., populating a coach's Excel check-in workbook while preserving formulas).
- **Profiles** for athletes, handlers, and coaches.
- **Coach / athlete relationships** one-to-many: a coach can have multiple
  athletes; to avoid complexity, an athlete can only have **one coach** and
  **one handler**.
- **Handler matching** same one-to-many rule for handlers.
- **Forums** for like-minded lifters.
- More **cloud portability** (NFS-backed cross-cloud workloads) and additional
  typed service operations.

This isn't meant to replace coaching it's a shared notebook where coaches and
athletes use the formulas and AI above to collaborate on the meet-prep journey.

---

## Repository map

```
powerlifting-app/
├── src/
│   ├── backend/              Express API (thin transport → typed services)
│   ├── frontend/             React 19 + Vite PWA
│   ├── services/             One folder per typed HTTP/MCP domain service, shared `runtime/`, and operation manifests
│   ├── lambda/               AWS Lambdas: master-sync, video-thumbnail, and Rust custom-frame-runner (Packer)
│   ├── pipeline/             Apache Spark (EMR Serverless) batch jobs (custom analytics frames backtesting)
│   └── dependencies/types/   Shared TypeScript types
├── docker/         Packer image builds (`*.pkr.hcl`)
├── deploy/argocd/  Portal, Coach and network Kubernetes manifests
├── terraform/      AWS, Cloudflare and Kubernetes platform stacks
└── docs/           Architecture, formulas, and the implementation reference
```

Lift profiles run as a Go service with their own image. Export, imports,
templates and videos currently use the shared service image.

See [`PROJECT_STRUCTURE.md`](PROJECT_STRUCTURE.md) for the annotated tree and
[`AGENTS.md`](AGENTS.md) for the guidelines agents and contributors must follow
when working in this repo.
