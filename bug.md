# Bug Log

## Frontend build fails: workbox precache size limit

- Date found: 2026-12-19
- Command: `cd src && npm run build`
- Failure: `vite-plugin-pwa` workbox generation errors. `assets/index-BvCJRgOv.js` is 5.31 MB, over the default 2 MiB `maximumFileSizeToCacheInBytes`.
- Scope: `src/frontend` only. Pre-existing on `master`; unrelated to the LiteLLM secret-rollout change (that branch touches no `src/` files).
- Suggested fix: raise `workbox.maximumFileSizeToCacheInBytes` in the frontend Vite PWA config, or split the oversized chunk.

## GET /api/programs/current 503 during nolift-idle-gate cold wake

- Date found: 2026-12-20
- Failure: `GET /api/programs/current` returns `503 upstream connect error or disconnect/reset before headers` during `nolift-idle-gate` cold wake before the upstream pod finishes waking and accepting connections.
- Scope: `nolift-idle-gate` cold-wake / upstream readiness handling in `powerlifting`.
- Next step: Ensure `nolift-idle-gate` waits for upstream readiness or retries transient connect/reset errors before returning 503 to clients.