# ADR 0018 — Analytics PDF export

**Status** Accepted · **Date** 2026-11-28

**Target feature branch:** `feature/adr-0018-analytics-pdf-export`

## Context

The Analytics page and dashboard expose deterministic exports for training blocks and analytics reports in two formats today:

1. **Current-block analysis window** (`GET /api/export/{xlsx,markdown}` → `pl-export` operation `export_program_history`), covering program metadata, goals, max history, phases, sessions, competitions, biometrics, supplements, lift profiles, weekly analytics, and cached AI evaluation / ROI correlation reports.
2. **Stored past-block analysis** (`GET /api/analytics/blocks/:blockKey/export/{xlsx,markdown}` → `pl-analytics-export` operation `analytics.export`), covering historical summary, start/end strength, competition outcomes, weekly metrics, peaking/fatigue/INOL/ACWR/volume landmarks, exercise stats, sessions, and cached AI block analysis.
3. **Saved lifetime comparison report** (`pl-analytics-export` operation `analytics.lifetime_export`, persisted via `Exports.SaveLifetimeReport` gRPC from `pl-analytics-ai`), covering cross-block comparisons, correlations, current-vs-history signals, and AI narrative.

Excel (`.xlsx`) works well for spreadsheet analysis and Markdown (`.md`) works well for LLM/text tooling, but neither provides a portable, read-only, print-ready document that athletes can send to a coach, handler, or meet-day folder. Athletes need first-class **PDF (`.pdf`)** export parity alongside Excel and Markdown everywhere analytics exports appear.

## Options considered

1. **Headless Chromium / Playwright / WeasyPrint sidecar or Lambda** — Rejected. Adding a browser engine or Python/Cairo/Pango stack bloats container images by 300–500 MB, introduces 256–512 MB RAM spikes on the single-node k3s cluster, adds container CVE surface, and requires new Packer/Terraform plumbing solely to lay out structured tables and report text.
2. **Client-side `window.print()` or `jsPDF` in React** — Rejected as the export architecture. Violates ADR 0005 ("domain code lives in services"), cannot be invoked through typed HTTP/MCP operations, duplicates formatting and redaction logic in the browser, and breaks server-side consistency for filenames, `Content-Disposition`, PyCasbin authorization, and private-log-note filtering.
3. **Archived Go FPDF lineage (`jung-kurt/gofpdf`, `go-pdf/fpdf`)** — Rejected. Both `github.com/jung-kurt/gofpdf` (archived 2021) and `codeberg.org/go-pdf/fpdf` / `github.com/go-pdf/fpdf` (archived March 2025) are unmaintained read-only forks, adding unnecessary dependency and vulnerability triage risk.
4. **Zero-dependency pure-Go PDF 1.4 layout engine inside `pl-export` and `pl-analytics-export`** — **Selected**. Renders structured reports and tables directly using Go's standard library (`compress/zlib`, `bytes`, `fmt`, `strings`) with PDF standard Type 1 fonts (`Helvetica`, `Helvetica-Bold`, `Courier`), exact Adobe AFM glyph width tables, WinAnsi/ASCII typographic mapping, and FlateDecode stream compression.

## Decision

Add first-class PDF export support across the full analytics export stack using a zero-dependency pure-Go PDF 1.4 renderer compiled directly into `pl-export` and `pl-analytics-export`:

### 1. Document layout & typography

- **Page geometry**: Landscape Letter (`792 × 612 pt`) with consistent margins so multi-column powerlifting tables (`Sessions`, `Lift Metrics`, `Competitions`, `Block Comparison`, `Correlations`, `Peaking Timeline`) fit cleanly without truncation or awkward wrapping.
- **Visual hierarchy**:
  - Dark-slate report header banner with document title, subtitle/scope, and UTC generation timestamp.
  - Section headers (`H2` / `H3`) with subtle accent rules and orphan protection so headings never dangle at the bottom of a page.
  - Proportional column-width calculation for tables, automatic word wrapping within cells, dark header rows with bold white labels, repeating header rows when a table spans page breaks, subtle alternating row shading, and thin cell rules.
  - Clean support for prose paragraphs, key-value summary grids, bulleted lists, blockquotes/callouts, inline Markdown normalization (`**bold**`, `*italic*`, `` `code` ``), and Unicode-to-WinAnsi typographic mapping (`—`, `–`, `→`, `·`, `±`, `×`, `τ`, smart quotes).
  - Running page footer displaying the report title and `Page N of M`.
- **Single source of truth for data & authorization**:
  - `pl-export` renders PDF from the same permission-filtered, window-scoped Markdown report output (`markdown.Render`) produced by `export_program_history`, guaranteeing identical scope, window filtering, private-log-note redaction, and section coverage.
  - `pl-analytics-export` renders PDF directly from `block.tables()` (for past blocks) and `Lifetime.tables()` (for lifetime reports), guaranteeing 100% parity with Markdown and Excel exports.

### 2. Service & operation contracts

- **`src/services/pdfdoc` (shared Go module)**:
  - Zero-dependency pure-Go PDF 1.4 writer and Markdown-to-PDF layout engine referenced by both `src/services/export` and `src/services/analytics-export` via `replace powerlifting/pdfdoc => ../pdfdoc` (matching Packer's `/workspace/services:ro` build context; stripped from `deploy/docker/powerlifting-services.pkr.hcl`).
- **`src/services/export` (`pl-export`)**:
  - Update `src/services/operations/export.json` and embedded `internal/contract/operations.json` so `export_program_history` accepts `format: "pdf"` (alongside `"xlsx"` and `"md"`/`"markdown"`) and returns `format: "pdf"` with `.pdf` filename and base64 PDF payload.
  - Render the permission- and window-scoped Markdown report via `powerlifting/pdfdoc`.
- **`src/services/analytics-export` (`pl-analytics-export`)**:
  - Update `src/services/operations/analytics-export.json` and embedded `internal/contract/operations.json` so `analytics.export` and `analytics.lifetime_export` accept `format: "pdf"` alongside `"xlsx"` and `"markdown"`.
  - Add `internal/render/pdf.go` calling `powerlifting/pdfdoc` for `BlockPDF(bundle, now)`, `Lifetime.PDF()`, and `MarkdownPDF(title, subtitle, md)` fallback.
  - Persist `latest.pdf` and `<stamp>.pdf` in `grpcsrv.SaveLifetimeReport` without breaking the existing `export.proto` `SaveResult` schema (`markdown_key`, `xlsx_key`).
  - In `analytics.lifetime_export`, if `format == "pdf"` and `latest.pdf` does not yet exist in S3 (for reports saved prior to this change), fall back to reading `latest.md` and rendering the PDF on demand before returning `404`.

### 3. Express API routes

- **`src/backend/src/routes/export.ts`**: Extend `ExportFormat` with `'pdf'` (`application/pdf`, default filename `program_history.pdf`) and mount `GET /api/export/pdf` (inherits existing `program:read` route scope via `ROUTE_SCOPES.export`).
- **`src/backend/src/routes/analyticsService.ts` & `analyticsGateway.ts`**:
  - Extend `GET /api/analytics/blocks/:blockKey/export/:format` to accept `'pdf'`.
  - Add `'analytics.lifetime_export'` to `AnalyticsOperationName` and mount `GET /api/analytics/lifetime/export/:format` accepting `'xlsx' | 'markdown' | 'pdf'` (inherits existing `analytics:read` route scope via `ROUTE_SCOPES.analytics`).

### 4. Frontend UI

- **`src/frontend/src/api/analytics.ts`**: Extend `programExportUrl` and `blockAnalysisExportUrl` format unions to `'xlsx' | 'markdown' | 'pdf'`, and add `lifetimeExportUrl(format: 'xlsx' | 'markdown' | 'pdf')`.
- **Analytics page (`AnalysisPage.tsx`)**: Add `Export PDF` button alongside `Export Excel` and `Export Markdown` in the current-block analytics toolbar.
- **Past Blocks & Lifetime Compare (`BlockAnalytics.tsx`)**: Add `Export PDF` / `PDF` actions in the past-block detail header, each row of the past blocks table, and the Lifetime Compare header once a saved lifetime report is loaded (with `Export Excel`, `Export Markdown`, and `Export PDF`).
- **Dashboard (`Dashboard.tsx`)**: Add `PDF` link alongside `Excel` and `Markdown` in the quick-export toolbar.

## Cost & operational impact

- **Monthly cost**: **$0/month** (no new pods, sidecars, Lambdas, or third-party APIs).
- **Container & binary impact**: Zero changes required to `deploy/docker/powerlifting-export.pkr.hcl`, `deploy/docker/powerlifting-analytics-export.pkr.hcl`, ArgoCD manifests, NetworkPolicies, or Terraform — both remain `CGO_ENABLED=0` static Go binaries on `wolfi-base`.
- **Supply-chain impact**: Zero new Go module dependencies.

## Consequences

- Athletes and coaches get consistent one-click Excel, Markdown, and PDF downloads across current-block analytics, past-block analytics, lifetime comparison reports, and the dashboard.
- Custom user-designed export templates, section selection radios, and AI-assisted layout rules remain cleanly separated in **ADR 0027 (Custom Export Templates, Decision AI & Native Google Sheets Sync)** rather than overloading these standard deterministic exports.
