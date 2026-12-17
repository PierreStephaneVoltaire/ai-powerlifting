# ADR 0027 — Custom Export Templates, Decision AI & Native Google Sheets Sync

**Status** Accepted · **Date** 2026-12-16 · **Supersedes** ADR 0019 (custom structured export designer, withdrawn)

## Context

NoLift's standard exports (`pl-export` `/xlsx`, `/markdown`, `/pdf`, and `pl-analytics-export`) produce opinionated, fixed-layout reports in NoLift's schema. Real coaching workflows — exemplified by `peaking_plan_v11.xlsx` (22 sheets: a formula-driven `Block` progression grid, `Graphs`, per-week training sheets `Week 1`–`Week 19` with per-day exercise blocks and set-balance formulas, and `Notes`) — require exporting training data into a coach- or athlete-supplied layout without overwriting formulas or formatting.

This ADR defines **Custom Exports**: a dedicated `/custom-exports` page (separate from existing standard exports and gated by the `ai:use` permission) where each user can:

1. Select datasets — **Sessions** (required) plus optional **Biometrics / Wellness**, **Supplements**, **Block & Diet Logs**, and **Weight Log**.
2. Either **visually map columns & preview** a slice of their live dataset (e.g., one sheet per week) **or upload a template** (`.xlsx`, `.csv`, `.md`, `.txt`) with natural-language formatting instructions.
3. Have a **Decision AI** (OpenRouter via LiteLLM) validate whether the template is safe and whether the selected NoLift datasets can be shaped to it, compiling a reusable declarative **`CustomExportSpec`**.
4. Run the export deterministically as a **file download** (`.xlsx`, `.csv`, `.md`, `.txt`) or push it to **their own connected Google Drive** as a **native Google Sheet** (`replace_sheet`, `add_sheet`, or `sync_missing_weeks`), tracking the remote `spreadsheetId` and per-week content hashes so subsequent runs inspect the existing sheet and only compute and write missing, active, or changed weeks.

---

## Decision

### 1. Dedicated Page, Ownership & `ai:use` Role Gating

- **Route & Nav**: Add `/custom-exports` (**Custom Exports**), completely separate from existing standard export buttons (`Export Excel`, `Export Markdown`, `Export PDF`).
- **Frontend Gating**: Add `if (path.startsWith('/custom-exports')) return 'ai:use'` to `routePermission(path)` in `src/dependencies/types/index.ts`. Both `Sidebar.tsx` and `App.tsx` enforce `routePermission`, hiding the nav link and blocking direct navigation for users without `ai:use`.
- **Server-Side `ai:use` Enforcement (No `is_self` Bypass)**:
  - `pl-export`'s existing `hasPermission` helper short-circuits to `true` when `access["is_self"] == true`, which would bypass `ai:use` for every athlete!
  - Add an explicit `hasExplicitPermission(access, "ai:use")` helper that checks `access["permissions"]` **without** the `is_self` shortcut, and register every `custom_export_*` operation in both `src/services/export/internal/contract/permissions.json` and `pl-profile`'s permission map.
  - **Exception for revocation**: `custom_export_gdrive_status` and `custom_export_gdrive_disconnect` bypass `ai:use` so a user whose `pro` group expires can still inspect and revoke their Google Drive connection.
  - **Per-dataset RBAC at run time**: `sessions:read` (required), `weight-log:read` (Weight Log / session bodyweight), `program:read` (Supplements, Block/Diet Logs, Biometrics/Wellness). Reuse `publication.ProgramView` / `sessionView` so non-self delegates and public-profile viewers never see `private: true` notes or out-of-scope blocks.
- **Person-Owned Definitions & Destinations**:
  - Store Custom Export definitions and Google Drive destinations under **`pk = <person_pk>`** (the acting user who created them and owns the Google Drive connection), NOT under `athlete_pk`.
  - This prevents coaches or public-profile viewers from writing into an athlete's partition, keeps each user's Google Drive destination aligned with their own OAuth token, and ensures `utils/scripts/clone_athlete_data.mjs` never clones private definitions or tokens across personas.

### 2. Service Placement: Extend `pl-export`

Extend the existing Go service `pl-export` (`src/services/export/`) instead of adding a new microservice:

- Written in Go 1.26 with `github.com/xuri/excelize/v2` (formula-preserving `.xlsx` inspection, sheet cloning, and cell patching).
- Already hydrates programs, sessions, supplements, diet notes, block notes, weight log, competitions, goals, and analytics under `pl-profile` `access_context`.
- Already holds DynamoDB IAM grants on `if-health` (`GetItem`, `PutItem`, `Query`, `Scan`).
- **Required IAM & Config Additions**:
  - Add `pl-export` to `workload_identity_s3`, `workload_identity_s3_actions` (`GetObject`, `PutObject`), and `workload_identity_s3_prefixes` (`custom-exports/*`) in `deploy/terraform/workload_identity.tf` (it does not currently have S3 access).
  - Add `pl-export` virtual key consumer in `deploy/argocd/app/litellm-keys.yaml` and allow `pl-export -> litellm:4000` in `mesh.yaml` and `network-policy.yaml`.
  - Keep `custom_export_gdrive_*` and `custom_export_run` excluded from MCP tool exposure (`serve/mcp.go`) so the AI assistant cannot autonomously mint OAuth tokens or write to a user's Google Drive.

### 3. Two-Phase Architecture (Decision AI at Design Time, Deterministic at Run Time)

```mermaid
flowchart TD
    UI["Custom Exports Page (/custom-exports)\nGated by ai:use + Google Picker"]
    API["Express Backend (/api/custom-exports)\nMulter upload + OAuth callback + proxy"]
    EXP["pl-export (Go Service)\nExplicit ai:use + per-dataset RBAC"]
    LLM["LiteLLM Proxy (http://litellm:4000)\nAlias: pl-export-designer (OpenRouter, no-cache)"]
    STORE["DynamoDB (if-health, person_pk)\nDefinitions + AES-GCM Tokens\n+ S3 (custom-exports/)"]
    GOOGLE["Google OAuth2 / Drive v3 / Sheets v4\nPer-user connection (drive.file scope)"]

    UI -->|"1. Upload template / visual config + instructions"| API
    API --> EXP
    EXP -->|"2. Sanitize & extract schema (sheets, day blocks, formulas)"| EXP
    EXP -->|"3. Validate feasibility & compile CustomExportSpec"| LLM
    LLM -->|"4. Verdict + CustomExportSpec JSON"| EXP
    EXP -->|"5. Store versioned template (S3) + spec (DDB)"| STORE
    UI -->|"6. Preview slice or Run Export"| API
    EXP -->|"7a. Deterministic file download (.xlsx/.csv/.md/.txt)"| UI
    UI -->|"7b. Pick existing Sheet or Create new Sheet (Google Picker)"| GOOGLE
    EXP -->|"8. spreadsheets.get + values.batchGet(FORMULA) -> atomic batchUpdate"| GOOGLE
```

#### Phase A — Template Sanitization, Decision AI & Spec Compilation

1. **Deterministic sanitization** (`internal/customexport/inspect.go`):
   - Enforce `<= 5 MB` upload limit, decompressed zip-size cap (zip-bomb guard for 512Mi pod), and magic-byte validation for `.xlsx`, `.csv`, `.md`, `.txt`.
   - Reject macro-enabled workbooks (`.xlsm`, `vbaProject.bin`), guard against XML entity expansion, and strip external workbook links.
   - Extract a compact structural schema: sheet names, dimensions, header rows, day-block layout hints, merged-cell ranges, sample rows (redacted/structural only), and **every formula cell coordinate** (including shared/array formulas).
2. **Decision AI via LiteLLM / OpenRouter** (`internal/customexport/designer.go`):
   - Add a dedicated LiteLLM alias `pl-export-designer` in `deploy/terraform/k8s/k8s.tfvars.example` (OpenRouter `google/gemini-4-neon`, with `data_collection: "deny"`, `turn_off_message_logging: true`, and fallback to a **different** provider/model such as `pl-standard` / `anthropic/claude-sonnet-5`).
   - Pass `cache: { "no-cache": true, "no-store": true }` on every designer call so LiteLLM's semantic cache (`0.9` similarity) can never leak a compiled spec across tenants.
   - Use a structured tool-calling schema (`report_export_decision`) returning:
     - `valid: boolean`, `confidence: "high" | "medium" | "low"`
     - `blockers: string[]`, `warnings: string[]`
     - `spec: CustomExportSpec | null`
3. **Static + Runtime Formula Guardrails**:
   - Statically validate `spec` against the strict JSON schema (bounded `start_row` + `max_rows` per mapping block, explicit `overflow_policy`: `truncate_with_warning` | `append_below` | `error`, only fields belonging to enabled datasets).
   - At runtime (both `.xlsx` and Google Sheets), check every target cell coordinate against live formula cells, array-formula spill ranges, and non-anchor merged cells — **never** overwriting a formula cell.
4. **Visual builder parity**:
   - Users can also build/edit a `CustomExportSpec` directly in the UI without uploading a file (selecting datasets, `one_sheet_per_week` vs `single_sheet`, `group_by` day/session/flat, `granularity` exercise/set/session, and column mappings) with a live data preview.

#### Phase B — Deterministic Execution & Preview

- **Preview** (`custom_export_preview`): Executes `CustomExportSpec` against a bounded slice of live data (first 2 weeks / 50 rows) and returns structured preview tables/text.
- **Run** (`custom_export_run`): Executes deterministically — exact weights/reps/RPEs, zero hallucination, `$0` LLM cost per run.
  - **Format-appropriate escaping**:
    - `.csv` / `.txt`: escape leading `=`, `+`, `-`, `@`, `\t`, `\r` to prevent spreadsheet formula injection when opened in Excel.
    - `.xlsx` (`excelize`): write strings literally with string cell types (no leading apostrophe corruption on `-5%` or negative numbers) and set `FullCalcOnLoad = true` so Excel recalculates dependent formulas on open.
    - Native Google Sheets: write typed `ExtendedValue` (`numberValue`, `stringValue`, `boolValue`) via `updateCells` (never `USER_ENTERED`, which corrupts strings like `"3-5"` or `"5/3/1"` into dates and misparses locale decimals!).

---

### 4. Per-User Google Drive & Native Google Sheets Connection Architecture

#### Direct Per-User Google OAuth 2.0 (Not Authentik Login Federation)

Authentik's upstream OAuth Source does not expose raw upstream Google refresh tokens to downstream services, and NoLift users may sign in via email/password, passkeys, or Discord. Therefore:

- **One app-level Google OAuth 2.0 Web Client + Picker API Key** is configured once for the NoLift deployment in OpenBao / Kubernetes Secret (`optional: true` on `export.yaml` so standard exports still run when unconfigured).
- **Each user connects their own Google account** via **"Connect Google Drive"** on `/custom-exports`.

#### Non-Sensitive `drive.file` Scope + Google Picker API

Request **only** non-sensitive scopes:
- `https://www.googleapis.com/auth/drive.file` (non-sensitive, per-file read/write)
- `openid email` (display connected Google account)

Avoids `https://www.googleapis.com/auth/spreadsheets` (sensitive) and `https://www.googleapis.com/auth/drive` (restricted).

#### OAuth2 Security Hardening

1. **Connect (`POST /api/custom-exports/integrations/google-drive/connect`)**:
   - Generates PKCE `code_verifier` (`S256`) + cryptographic `state` + browser-bound `HttpOnly; Secure; SameSite=Lax` nonce cookie.
   - Stores `{ code_verifier, person_pk, cookie_nonce, return_to }` in Valkey (`oauth:gdrive:state:<state>`, 10m TTL). `return_to` is restricted to a strict relative-path allowlist (`/custom-exports`).
   - Redirects to `https://accounts.google.com/o/oauth2/v2/auth` with `access_type=offline&prompt=consent`.
2. **Callback (`GET /api/custom-exports/integrations/google-drive/callback`)**:
   - Requires an authenticated NoLift session (explicitly rejects anonymous/demo fallback).
   - Atomically consumes single-use `state` from Valkey (`GETDEL`) and verifies **both** `state.person_pk == req.actor_mapped_pk` AND `state.cookie_nonce == cookie` (eliminates login-CSRF account-linking attacks).
   - Exchanges code at `https://oauth2.googleapis.com/token` and extracts connected `email` + `sub` from `id_token`.
   - Encrypts `refresh_token` with versioned **AES-256-GCM** (`kid` + `nonce`, `AAD = person_pk + "|integration#google_drive|" + kid`) using `GOOGLE_TOKEN_ENCRYPTION_KEY`, and stores under `pk = <person_pk>, sk = integration#google_drive`.
   - Handles missing `refresh_token` or `invalid_grant` on refresh by marking the connection `needs_reconnect` and prompting the user to re-authorize.
3. **Google Picker (`POST /api/custom-exports/integrations/google-drive/picker-token`, `Cache-Control: no-store`, excluded from pino logs)**:
   - Mints a short-lived user `access_token` (never exposing `refresh_token`) + `{ developer_key, app_id }` so the browser opens Google Picker (`ViewId.SPREADSHEETS` to pick an existing native Google Sheet, permanently authorizing that `spreadsheetId` under `drive.file`, or `Create New Sheet` directly via Drive/Sheets API).
   - Update edge CSP headers (before enforcement) to permit `script-src https://apis.google.com` and `frame-src https://docs.google.com`.
4. **Disconnect (`DELETE /api/custom-exports/integrations/google-drive`)**:
   - Calls `https://oauth2.googleapis.com/revoke` and overwrites the DynamoDB row with a tombstone (`status: "disconnected"`, ciphertext cleared) via `PutItem` (no `DeleteItem` IAM needed).

#### Atomic Native Google Sheets v4 Sync & Per-Week Content Hashing

Tracked destination stored on the person's Custom Export definition:

```json
{
  "provider": "google_sheets",
  "spreadsheet_id": "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
  "spreadsheet_title": "Peaking Plan v11",
  "spreadsheet_url": "https://docs.google.com/spreadsheets/d/1BxiMVs0.../edit",
  "write_mode": "sync_missing_weeks",
  "template_source_sheet": "Week Template",
  "week_hashes": { "1": "sha256:...", "2": "sha256:..." },
  "last_synced_at": "2026-12-16T08:00:00Z"
}
```

On sync (`internal/customexport/gdrive.go`):
1. **Inspect remote sheet**: Call `spreadsheets.get` (tab IDs, names, merged ranges, protected ranges) + `spreadsheets.values.batchGet(valueRenderOption=FORMULA)` on target ranges so formula protection always reflects the **live remote Google Sheet** (not a stale S3 `.xlsx`).
2. **Determine weeks to write**:
   - Compute deterministic SHA-256 content hash for each week in the selected block/range.
   - `sync_missing_weeks`: write any week whose tab is missing OR whose `week_hashes[week]` is absent/changed (handles pre-existing empty `Week 1`–`Week 19` tabs AND backfilled/edited past sessions!).
   - `replace_sheet`: overwrite all selected week/target tabs in place (non-formula cells only).
   - `add_sheet`: append new tab(s) with disambiguated names.
3. **Atomic write via single `spreadsheets.batchUpdate`**:
   - Combine `duplicateSheet` (with a deterministic client-supplied `newSheetId`, cloning from a pristine template tab or clearing data cells on clone) + typed `updateCells` (`ExtendedValue`) in **one atomic `spreadsheets.batchUpdate`** request, with exponential backoff on HTTP `429`/`503`.
   - Persist updated `week_hashes` using DynamoDB `PutItem` with a `ConditionExpression` on `updated_at` (optimistic concurrency guard across replicas).
4. **Layout drift reconciliation**: If remote tab headers drifted from `CustomExportSpec`, pass only the compact structural header/formula diff (no raw athlete notes) to `pl-export-designer` and return a preview for user confirmation before writing.

### 5. `CustomExportSpec` Schema (Expressive Enough for `peaking_plan_v11.xlsx`)

```json
{
  "version": 1,
  "format": "xlsx",
  "datasets": {
    "sessions": true,
    "biometrics": false,
    "supplements": false,
    "logs": false,
    "weight_log": false
  },
  "layout": {
    "mode": "one_sheet_per_week",
    "week_sheet_pattern": "Week {week}",
    "template_week_sheet": "Week 1",
    "summary_sheets": ["Block", "Notes"]
  },
  "protected_ranges": [
    { "sheet": "Block", "range": "A1:T130", "reason": "Master progression formulas" },
    { "sheet": "Week *", "range": "E16:E16", "reason": "Set balance formula" }
  ],
  "mappings": [
    {
      "dataset": "sessions",
      "sheet_target": "Week {week}",
      "granularity": "exercise",
      "group_by": "day_of_week",
      "overflow_policy": "truncate_with_warning",
      "blocks": [
        { "day": "Sat", "start_row": 4, "max_rows": 12 },
        { "day": "Sun", "start_row": 18, "max_rows": 10 },
        { "day": "Tue", "start_row": 30, "max_rows": 11 },
        { "day": "Thu", "start_row": 43, "max_rows": 10 }
      ],
      "columns": [
        { "col": "A", "header": "day", "field": "session.day_of_week", "first_row_only": true },
        { "col": "B", "header": "lift", "field": "exercise.name" },
        { "col": "C", "header": "weight (kg)", "field": "exercise.top_weight_kg" },
        { "col": "D", "header": "reps / time", "field": "exercise.reps_summary" },
        { "col": "E", "header": "sets", "field": "exercise.sets_count" }
      ]
    }
  ],
  "text_template": null
}
```

---

## Implementation Plan

### Component 1 — Shared Types & Route Gating
- **`src/dependencies/types/index.ts`**: Add `if (path.startsWith('/custom-exports')) return 'ai:use'` to `routePermission(path)` and export TypeScript types (`CustomExportDefinition`, `CustomExportSpec`, `CustomExportDatasets`, `CustomExportVerdict`, `CustomExportPreview`, `GoogleDriveConnection`, `GooglePickerToken`, `CustomExportDestination`).

### Component 2 — IAM, LiteLLM, K8s & Istio External Egress
- **`deploy/terraform/workload_identity.tf`**: Add `pl-export` to `workload_identity_s3`, `workload_identity_s3_actions` (`GetObject`, `PutObject`), and `workload_identity_s3_prefixes` (`custom-exports/*`).
- **`deploy/terraform/k8s/k8s.tfvars.example`**: Add `pl-export-designer` under `litellm_models` (`openrouter` / `google/gemini-4-neon`, `data_collection = "deny"`, `turn_off_message_logging = true`) and `pl-export-designer = ["pl-standard"]` under `litellm_fallbacks`.
- **`deploy/argocd/app/litellm-keys.yaml`**: Add `pl-export` virtual key consumer.
- **`deploy/argocd/app/export.yaml`**: Add `LITELLM_BASE_URL`, `LITELLM_API_KEY`, `PL_EXPORT_DESIGNER_MODEL`, `POWERLIFTING_S3_BUCKET`, and `optional: true` Google OAuth2 / Picker secret env vars (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_PICKER_API_KEY`, `GOOGLE_CLOUD_APP_ID`, `GOOGLE_TOKEN_ENCRYPTION_KEY`).
- **`deploy/argocd/app/external-egress.yaml`**: Add `ServiceEntry` + `AuthorizationPolicy` for `oauth2.googleapis.com`, `www.googleapis.com`, and `sheets.googleapis.com` scoped strictly to `cluster.local/ns/powerlifting/sa/pl-export`.
- **`deploy/argocd/app/mesh.yaml` & `deploy/argocd/app/network-policy.yaml`**: Allow `pl-export` to reach `litellm:4000` and Google API egress via waypoint.

### Component 3 — `pl-export` Go Service (`src/services/export/`)
- `internal/customexport/schema.go` — `CustomExportSpec` (with day-blocks, granularity, `max_rows`, `overflow_policy`), canonical field catalog across all 5 datasets, strict validation.
- `internal/customexport/inspect.go` — upload guardrails (`<= 5 MB`, decompressed zip cap, magic bytes, macro/XXE rejection) + structural schema, merged-cell & formula-coordinate extractor for `.xlsx`, `.csv`, `.md`, `.txt`.
- `internal/customexport/designer.go` — LiteLLM `pl-export-designer` client (`no-cache`, `no-store`) + static/runtime formula-overlap guardrail + remote header drift reconciliation.
- `internal/customexport/render.go` — deterministic hydration, explicit `ai:use` + per-dataset RBAC + private-note filtering, format-specific escaping (CSV-only formula prefixing; literal strings + `FullCalcOnLoad` in `excelize`), day-block + flat rendering, and bounded preview generator.
- `internal/customexport/gdrive.go` — Per-user Google OAuth2 + PKCE (`drive.file openid email`), Valkey single-use state + cookie nonce binding, versioned AES-256-GCM token encryption with AAD, short-lived Picker token minting, Drive v3 Sheet creation, and atomic Google Sheets v4 `spreadsheets.batchUpdate` (`duplicateSheet` + typed `updateCells`) with per-week SHA-256 content hashes and 429 backoff.
- `internal/store/s3.go` & `internal/store/store.go` — sanitized S3 template storage (`custom-exports/<safe_person_pk>/<export_id>/v<n>/...`) and DynamoDB helpers with optimistic concurrency (`ConditionExpression`).
- `internal/service/service.go`, `internal/service/export.go`, `internal/contract/operations.json`, `internal/contract/permissions.json`, `src/services/operations/export.json`, `internal/serve/mcp.go` — register `custom_export_*` operations, explicit `ai:use` check (except status/disconnect), exclude OAuth/Drive ops from MCP.

### Component 4 — Express Backend (`src/backend/`)
- `src/routes/customExports.ts` & `src/controllers/customExportsController.ts` — `multer` 5 MB upload (`.xlsx`, `.csv`, `.md`, `.txt`), CRUD, `/validate`, `/preview`, `/run` (download or Google Sheets sync), and `/integrations/google-drive/{status,connect,callback,picker-token,create-sheet,disconnect}` (with `Cache-Control: no-store` on picker-token, auth required on callback, cookie nonce validation).
- `src/server.ts` & `src/auth/scopes.ts` — mount `/api/custom-exports`, register route scope, mark read-only POST endpoints (`preview`, download-only `run`).

### Component 5 — React Frontend (`src/frontend/`)
- `src/api/customExports.ts` — typed API client + binary download helper.
- `src/pages/CustomExportsPage.tsx` + modular components under `src/components/custom-exports/`:
  - `DatasetSelector.tsx` (Sessions locked required; Biometrics, Supplements, Logs, Weight Log optional; block/week range)
  - `TemplateUploader.tsx` (`.xlsx`/`.csv`/`.md`/`.txt` upload + custom instructions + Validate with AI)
  - `DecisionVerdictCard.tsx` (AI verdict, blockers, warnings, protected formula ranges, compiled spec viewer)
  - `VisualColumnMapper.tsx` (`one_sheet_per_week` vs `single_sheet`, day-block/flat grouping, column mapper, live dataset preview)
  - `GoogleDrivePanel.tsx` (Per-user Connect/Disconnect Google Drive, Google Picker for existing Sheets, Create New Sheet, write mode `Replace sheet` / `Add sheet` / `Sync missing weeks`, synced weeks badge)
- `src/App.tsx` & `src/components/layout/navItems.ts` — wire `/custom-exports` route and nav link.
- `utils/scripts/capture-web-screenshots.mjs` — add `custom-exports` screen target.
- `docs/ARCHITECTURE.md` — reference ADR 0027 and drop the withdrawn ADR 0019.

---

## Cline Execution Plan (per `AGENTS.md`)

Executed in worktree `../ai-powerlifting-custom-exports` on branch `feature/custom-exports`, with Neon orchestrating and **Cline executing** (provider ladder: `openrouter-free` → `synthetic` → `opencode` → Neon):

1. **Wave 1 (Parallel)**:
   - Task 1: Shared types (`src/dependencies/types/index.ts`) + `pl-export` `schema.go` & `inspect.go` + unit tests (using committed testdata fixture modeled on `peaking_plan_v11.xlsx`).
   - Task 2: IAM (`workload_identity.tf`) + K8s / LiteLLM / mesh / egress manifests.
2. **Wave 2 (Parallel)**:
   - Task 3: `pl-export` `designer.go`, `render.go`, `store/s3.go` + unit tests.
   - Task 4: `pl-export` `gdrive.go` + mocked Google OAuth2 / Drive v3 / Sheets v4 unit tests.
3. **Wave 3**: Wire `pl-export` operations, `permissions.json`, MCP exclusion + Express backend routes/controllers + tests.
4. **Wave 4**: Frontend API client, Google Picker integration, modular components, `CustomExportsPage.tsx`, routing, nav, i18n, screenshot script target.
5. **Wave 5**: Full verification (`go test`, backend tests, `npm run typecheck`, `npm run build`, and `utils/imgs/web/custom-exports.png` screenshot inspection).

---

## Verification Plan

- **Go unit & fixture tests**: `cd src/services/export && go test ./...` — fixture test for multi-sheet peaking template (formula cells protected, day-block layout, week cloning, `FullCalcOnLoad`), explicit `ai:use` 403 enforcement (including `is_self == true` without `ai:use`!), disconnect allowed without `ai:use`, delegate private-note stripping, and mocked Google OAuth2 (PKCE + cookie nonce + AAD encryption) + atomic Sheets v4 `batchUpdate` (`replace_sheet`, `add_sheet`, `sync_missing_weeks` with per-week content hashes).
- **Backend tests**: `cd src/backend && node --test dist/**/*.test.js`
- **Build & typecheck**: `cd src && npm run typecheck && npm run build`
- **UI screenshot verification (mandatory per `AGENTS.md`)**: `node utils/scripts/capture-web-screenshots.mjs --screens custom-exports` → inspect `utils/imgs/web/custom-exports.png`, plus verify non-`ai:use` accounts cannot see or open `/custom-exports`.
- **Live Google Sheets E2E**: Once the deployment's Google OAuth Client + Picker API Key are configured in OpenBao, connect a personal Google account on `/custom-exports`, pick or create a native Google Sheet, run `sync_missing_weeks`, log a new week, and confirm only the new/changed week tabs are added/updated atomically while formulas and untouched weeks remain intact.

---

## Consequences

- Athletes and coaches with `ai:use` gain reusable, AI-validated custom exports (download or native Google Sheets) without modifying or breaking existing standard exports.
- Using `drive.file` + Google Picker keeps Google OAuth strictly non-sensitive, enabling any user to connect their own Google Drive with zero sensitive-scope audit burden.
- Person-owned definitions/tokens, atomic Sheets `batchUpdate` with typed `updateCells`, per-week content hashes, and explicit `ai:use` checks close the security and data-integrity gaps identified during ADR review.
- `pl-export` gains S3 (`custom-exports/*`), LiteLLM (`pl-export-designer`), and outbound Google API (`oauth2.googleapis.com`, `www.googleapis.com`, `sheets.googleapis.com`) access, tightly scoped by IAM, Istio `AuthorizationPolicy`, and Kubernetes `NetworkPolicy`.
