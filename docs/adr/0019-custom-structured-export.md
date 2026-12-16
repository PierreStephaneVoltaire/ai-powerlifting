# ADR 0019 — Custom structured export designer

**Status** Superseded by [ADR 0027](0027-custom-export-templates-and-google-drive.md) · **Date** 2026-11-28

> **Roadmap item only.** This ADR captures the initial product vision, architectural options, and open elaboration questions for **Custom Export**. Do not implement until the elaboration questions in Section 5 are resolved and this ADR is promoted to Accepted.

## Context

Standard exports (`pl-export`, `pl-analytics-export`, and ADR 0018's PDF export) produce NoLift's fixed full-report layouts in Excel, Markdown, and PDF. Those exports are intentionally opinionated and one-click: they include the full structured dataset for a block or window in NoLift's schema.

In practice, powerlifting athletes and coaches frequently need **custom structured exports** tailored to an external workflow:

- A coach maintains a personal Excel check-in workbook with custom tabs, column ordering, conditional formatting, and pre-built summary formulas, and expects the athlete to fill specific columns/rows each week without overwriting formulas.
- A handler wants a concise, meet-week one-page PDF or Markdown packet containing only competition attempts, warm-up progressions, bodyweight trend, and selected session notes — excluding unrelated training history.
- An athlete wants to feed a custom subset of training weeks and metrics into an external tracker or AI prompt using a reusable layout they control.

Today, athletes must manually copy-paste data out of NoLift's standard Excel/Markdown exports into their coach's spreadsheet or document. We want a dedicated **Custom Export** feature — explicitly separate from standard one-click exports — where an athlete can design, version, and run structured exports using their own namespaced template files, declarative section/range/format controls, and natural-language formatting rules.

---

## 1. Proposed product experience (Custom Export page)

A dedicated **Custom Export** page (separate from the standard `Export Excel` / `Export Markdown` / `Export PDF` buttons on the Analytics page and Dashboard) where users configure and run reusable export profiles:

### 1.1 Declarative selection controls

- **Sections & data radios / selectors**: Explicit radio groups and toggles controlling *what* data is exported and at what granularity, for example:
  - **Training sessions**: Off / Session summaries only / Top sets only / Full set-by-set log (with optional planned vs actual toggle).
  - **Weekly analytics**: Off / Core strength & compliance / Full fatigue, readiness, INOL & volume landmarks / Peaking & meet projections.
  - **Bodyweight & biometrics**: Off / Bodyweight log only / Bodyweight + nutrition, sleep & wellness.
  - **Competitions & goals**: Off / Upcoming target meet only / Full competition history, attempts & qualification standards.
  - **Lift profiles & glossary**: Off / Lift style profiles / Full exercise glossary & fatigue profiles.
  - **AI reports**: Off / Cached Program Evaluation / Cached ROI Correlation / Both.
  - **Notes visibility**: Exclude private log notes (mandatory for delegates) vs include athlete-owned private notes (self only).
- **Data range selector**:
  - Active block, specific past block(s), custom calendar date range (`start_date` to `end_date`), or block-local week range (`W1`–`W8`, last `N` weeks).
- **Output format radio (3 formats)**:
  - **Excel (`.xlsx`)**
  - **Markdown (`.md`)**
  - **PDF (`.pdf`)**

### 1.2 Namespaced template file upload & versioning

- Users can upload and update a **namespaced template file** (for example, a coach's `.xlsx` check-in sheet or a `.md` skeleton) attached to a Custom Export definition.
- Templates are strictly namespaced per athlete (e.g., `s3://<data-bucket>/custom-exports/<athlete_pk>/<export_id>/templates/v<n>/<filename>`) with metadata and versions recorded in DynamoDB (`CUSTOM_EXPORT#<export_id>`).
- Uploading a revised template creates a new immutable version (`v1`, `v2`, ...) so athletes can roll back if a coach changes workbook columns mid-prep.
- Users can also create a Custom Export *without* uploading a file — letting the AI generate a starter template from their formatting instructions and selected sections.

### 1.3 Formatting instructions & AI-assisted template design

- Alongside the uploaded template and section radios, the user supplies **formatting instructions / rules** in plain language (for example: *"Populate the `Weekly Check-In` tab starting at row 5: Col A = Date, Col B = Lift, Col C = Top Set (kg x reps @ RPE), Col D = e1RM, Col F = Morning BW. Never overwrite columns G–J because they hold my coach's formulas. Leave summary rows blank when a session was skipped."*).
- Rather than regenerating every cell via an LLM on each download, the proposed architecture splits **AI design time** from **deterministic execution time**:
  1. **Design / Compile step (AI-assisted)**: When the user uploads/updates a template or edits formatting rules, an AI compiler inspects the sanitized template schema (sheet names, header rows, named ranges, formula-cell coordinates, placeholder tokens) plus the user's rules and selected data sections, and emits an inspectable **Structured Export Mapping Specification** (declarative JSON/YAML mapping: target sheets/sections, cell/row placement rules, grouping/sorting/aggregation expressions, unit formatting, protected formula ranges, and optional narrative slot definitions).
  2. **Preview & validation step**: The UI shows the compiled mapping plan (which cells/columns/sections will be written, which formula cells are protected, sample rows from the selected range) so the athlete can verify or refine rules before saving.
  3. **Run / Download step (Deterministic)**: Clicking **Run Custom Export** executes the saved Mapping Specification deterministically against the athlete's live authorized data slice for the chosen range and format — ensuring zero hallucinated weights/RPEs, sub-second latency, reproducible output, and `$0` incremental LLM cost per run (except optional narrative slots explicitly enabled by the athlete).

---

## 2. Security, privacy & isolation requirements

1. **Strict athlete namespacing & RBAC (ADR 0003, ADR 0006)**:
   - Every Custom Export definition, uploaded template, compiled mapping spec, and generated output is partitioned by `athlete_pk` and gated by PyCasbin `access_context`.
   - Each selected data section is fetched strictly under the acting Person's granted permissions (e.g., `sessions:read`, `weight-log:read`, `analytics:read`, `program:read`, `competition:read`, `lift-profiles:read`).
   - Private block notes (`private: true`) are stripped for all non-self callers (Coaches, Handlers, viewers).
2. **Untrusted template file hardening**:
   - Strict upload size limits (e.g., `<= 5 MB`), magic-byte + ZIP-structure validation, explicit rejection of macro-enabled workbooks (`.xlsm`, VBA blobs), XML entity expansion (XXE) / zip-bomb guards, and stripping external workbook links.
   - CSV/Excel formula-injection defense: athlete/session text fields starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are escaped when written to data cells so user notes cannot execute unintended spreadsheet formulas.
   - Template inspection and Excel/PDF population should never execute arbitrary user code inside `powerlifting` Kubernetes pods (consistent with ADR 0006 and ADR 0017's Lambda isolation boundary if programmable transforms are ever supported).

---

## 3. Architectural options to evaluate during elaboration

| Dimension | Option A (Recommended Baseline) | Option B (Heavier / Flexible) |
| :--- | :--- | :--- |
| **Rule Execution** | **Two-phase**: LLM compiles template + rules into a declarative JSON Mapping Spec; deterministic engine executes every run (`$0` LLM per export, exact numbers). | **Direct LLM generation** at export time (risk of numeric drift/hallucination, slow, cannot safely patch binary `.xlsx` preserving formulas/styles). |
| **Excel Template Filling** | **Formula-preserving `.xlsx` patcher** (`excelize` in Go or `openpyxl` in an isolated Python Lambda) writing only non-formula target cells while preserving styles, charts, and coach formulas. | **Fresh workbook generation** matching the template's column headers (simpler, but drops coach styling, charts, and embedded formulas). |
| **PDF Output** | Render structured custom sections/tables through ADR 0018's pure-Go PDF engine (`$0/mo`, static binary). | Render HTML/CSS custom layouts via isolated Lambda / Playwright (richer visual branding, heavier packaging). |
| **Service Placement** | Extend `pl-export` for deterministic execution + reuse `pl-analytics-ai` / prompt-cache for AI spec compilation + S3 bucket prefix for namespaced templates. | New standalone `pl-custom-export` service + dedicated DynamoDB table + isolated Lambda runner. |

---

## 4. Target cost guardrails

- **Storage**: S3 namespaced templates + DynamoDB `PAY_PER_REQUEST` definitions (**$0/month** at 1-user / small-team scale).
- **Compute**: Deterministic run-time execution inside existing services or free-tier Lambda (**$0/month**); LLM token spend incurred only when creating/updating a template mapping spec (cached via `prompt-cache`).

---

## 5. Open questions for elaboration (Pass 2)

Before moving ADR 0019 from **Proposed** to **Accepted**, the following design decisions need operator clarification:

1. **Q1 — Two-phase compiled mapping vs live AI formatting**: Confirm the two-phase model (AI generates an inspectable deterministic mapping spec once per template edit; downloads execute deterministically with exact numbers), plus whether optional AI narrative summary slots should also be supported.
2. **Q2 — Excel template fidelity & overflow behavior**: When filling an uploaded coach `.xlsx` template, must existing styles, merged cells, conditional formatting, charts, and formulas be preserved in place? When exported rows exceed the template's pre-formatted row block, should the engine insert rows (shifting downstream formulas), append to the end, or fail with a clear warning?
3. **Q3 — Template-free AI generation**: Should users be able to design a Custom Export *without* uploading a file (AI generates a starter layout spec from instructions + radio selections alone), or require an uploaded template file?
4. **Q4 — Scope of selectable sections & granularity**: Which exact radio groups should ship in v1 (e.g., Sessions granularity, Analytics subsections, Biometrics/Weight Log, Competitions/Attempts, Lift Profiles/Glossary, AI Evaluation/Correlation), and should custom computed columns (linking with ADR 0017 Custom Frames) be in scope or deferred to v2?
5. **Q5 — Dry-run preview UX**: Should the Custom Export page include an interactive preview step (showing cell-to-field mappings, protected formula cells, and sample rendered output) before saving/downloading?
6. **Q6 — Coach-shared templates vs strictly per-athlete**: Should v1 keep template namespaces strictly per-Athlete, or allow a Coach (under an active Coach grant) to publish a reusable check-in template that their granted athletes can run against their own data?
7. **Q7 — PDF styling expectations for Custom Export**: Is clean tabular/editorial PDF output via ADR 0018's pure-Go PDF engine sufficient for custom PDFs, or do custom PDF templates require custom HTML/CSS/logo branding?

## Consequences (Deferred)

- Captured on the project roadmap (`README.md`) as a planned next-phase export capability.
- No code, routes, infrastructure, or schemas are implemented by this ADR until Pass 2 elaboration resolves Sections 3 and 5.
