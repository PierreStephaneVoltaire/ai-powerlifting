# Model Strike & Quota Log

Brief log of Cline executor strikes (3 strikes per task per 5-hour window) and provider quota limits. Keep entries short (one line per event).

## Strikes

| Time (UTC) | Provider | Model | Task | Strike | Reason |
|---|---|---|---|---|---|
| 2026-12-14 13:42 | synthetic | synthetic/deepseek-v4.1-flash-1017 | ux_design_spec Web | 1/3 | broken layout regressions (duplicate competition rows, TopBar left-aligned, sticky broken by overflowX:hidden, dropped target maxes edit) |
| 2026-12-14 13:42 | synthetic | synthetic/deepseek-v4.1-flash-1017 | ux_design_spec Web | 2/3 | broken CSS specificity (mobile inputs 13-15px instead of 16px, LiftProfile sticky Save hidden under footer) |
| 2026-12-14 13:42 | synthetic | synthetic/deepseek-v4.1-flash-1017 | ux_design_spec Mobile | 3/3 | incomplete/broken mobile spec items (Android multi-series chart missing ticks, raw Stack.Toolbar SF symbols in dashboard, #208AEF accent, community bottom-sheet left in §5.4/§5.7, non-Collapsible exercise card) |

## Provider Quota Limits

| Time (UTC) | Provider | Event |
|---|---|---|
