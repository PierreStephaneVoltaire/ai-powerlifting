# Bug Log

## Frontend build fails: workbox precache size limit

- Date found: 2026-12-19
- Command: `cd src && npm run build`
- Failure: `vite-plugin-pwa` workbox generation errors. `assets/index-BvCJRgOv.js` is 5.31 MB, over the default 2 MiB `maximumFileSizeToCacheInBytes`.
- Scope: `src/frontend` only. Pre-existing on `master`; unrelated to the LiteLLM secret-rollout change (that branch touches no `src/` files).
- Suggested fix: raise `workbox.maximumFileSizeToCacheInBytes` in the frontend Vite PWA config, or split the oversized chunk.