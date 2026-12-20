# Model Strike & Quota Log

Brief log of Cline executor strikes (3 strikes per task per 5-hour window) and provider quota limits. Keep entries short (one line per event).

## Strikes

| Time (UTC) | Provider | Model | Task | Strike | Reason |
|---|---|---|---|---|---|
| 2026-12-14 13:42 | synthetic | synthetic/deepseek-v4.1-flash-1017 | ux_design_spec Web | 1/3 | broken layout regressions (duplicate competition rows, TopBar left-aligned, sticky broken by overflowX:hidden, dropped target maxes edit) |
| 2026-12-14 13:42 | synthetic | synthetic/deepseek-v4.1-flash-1017 | ux_design_spec Web | 2/3 | broken CSS specificity (mobile inputs 13-15px instead of 16px, LiftProfile sticky Save hidden under footer) |
| 2026-12-14 13:42 | synthetic | synthetic/deepseek-v4.1-flash-1017 | ux_design_spec Mobile | 3/3 | incomplete/broken mobile spec items (Android multi-series chart missing ticks, raw Stack.Toolbar SF symbols in dashboard, #208AEF accent, community bottom-sheet left in §5.4/§5.7, non-Collapsible exercise card) |
| 2026-12-16 08:39 | openrouter-free | openrouter/nemotron-3-ultra-free | fix a2a hardcoded host | 1/3 | timed out at 180s with mismatched wantName in domain_test.go |
| 2026-12-16 10:42 | openrouter-free | openrouter/nemotron-3-ultra-free | custom-exports Wave 1B/2A | 2/3 | wrong LiteLLM cache keys (no_cache vs no-cache), syntax errors in designer.go, s3.go compile error, missed litellm_mcp.tf secret |
| 2026-12-16 10:47 | openrouter-free | openrouter/nemotron-3.5-super-vl-free | custom-exports Wave 3A | 1/3 | previewCustomExport dropped req.body, multipart JSON fields unparsed, wrong pk for athlete data |
| 2026-12-16 10:48 | openrouter-free | openrouter/nemotron-3.5-super-vl-free | custom-exports Wave 3B | 2/3 | called submit_and_exit before writing any code |
| 2026-12-16 10:59 | openrouter-free | openrouter/nemotron-3.5-super-vl-free | custom-exports Wave 4 | 3/3 | 4 API contract mismatches in customExports.ts (wrong envelope, PATCH vs PUT, /run vs /:id/run, GET vs POST picker-token) |
| 2026-12-16 18:05 | synthetic | synthetic/glm-5.3-flash | custom-exports mobile screen | 1/3 | placed screen directly under (app)/ instead of (app)/(more)/ causing status-bar overlap and stray bottom tab |
| 2026-12-17 10:18 | openrouter-free | openrouter/nemotron-3-ultra-free | custom-exports Wave 1 | 1/3 | incomplete video hydration (bundle.Videos/video_id never populated), wrong Drive multipart/related upload, skipped custom_export_test.go tests, extra S3 bucket PutObject |
| 2026-12-17 18:19 | synthetic | synthetic/deepseek-v4.1-flash-1017 | repo restructure docs | 1/3 | unrequested deletion of 3-line ffmpeg-layer comment in video_thumbnail_lambda module |
| 2026-12-20 02:06 | openrouter-free | openrouter/nemotron-3-ultra-free | LiteLLM Secret rollout | 1/3 | upstream Nvidia function degraded; invocation rejected before implementation |
| 2026-12-20 02:14 | openrouter-free | openrouter/nemotron-3.5-super-vl-free | LiteLLM Secret rollout | 2/3 | reverted orchestrator-owned strike log despite explicit instruction |

## Provider Quota Limits

| Time (UTC) | Provider | Event |
|---|---|---|
| 2026-12-17 16:13 | openrouter-free | stalled on parallel Wave 1 calls (openrouter/nemotron-3-ultra-free); escalated to synthetic + opencode |
| 2026-12-17 18:19 | synthetic | 429 'Too many concurrent requests' during 11 parallel doc-path rewrites; retried sequentially on same provider |
| 2026-12-20 02:10 | openrouter-free | openrouter/muse-ember-1.1-free returned 404 unavailable for free; escalated to openrouter/nemotron-3.5-super-vl-free |
