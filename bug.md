# Unrelated Bugs Observed

## Mobile UI visual design & layout parity (`src/mobile/`)

**Status:** Scoped into **ADR 0022 — Task 6.5** (`docs/adr/0022-native-mobile-portal.md`), right after Task 6 wiring lands and before Task 7 device QA.

**Problem:**
Current mobile screens render as flat, unstyled wireframe stacks of identical 1px bordered `<View>` / `<Text>` boxes and hand-rolled `<Pressable>` / `<Modal>` controls, retaining almost nothing from the webapp's visual design system or layout structure.

**Concrete gaps observed:**
- **Missing shared visual system (`src/mobile/src/theme/colors.ts` + no `src/mobile/src/ui/` kit):** Missing lift color tokens (`--lift-squat`, `--lift-bench`, `--lift-deadlift`), semantic badges, iconographic callouts, tabular metric/table rows, card elevation/surface hierarchy, and iconography (`expo-symbols` / platform icons).
- **Landing page (`src/mobile/src/domains/landing/landing-view.tsx` vs `src/frontend/src/pages/LandingPage.tsx`):** Missing branded NoLift header/mark, the color-coded Squat/Bench/Deadlift Target Entry attempt-plan table (`e1RM`, `1st`, `2nd`, `3rd`, `83 kg · Raw · BW 82.6 kg`), primary Sign up / Sign in hero hierarchy, and inline lifter search bar.
- **About page (`src/mobile/src/domains/about/about-view.tsx` vs `src/frontend/src/pages/AboutPage.tsx`):** Plain text boxes with no icons, no colored iconographic callouts, no formula cards (equations, variables, thresholds from `FORMULA_DESCRIPTIONS`), and no structured tables/badges.
- **Native component adoption:** Most screens in Tasks 1–6 fall back to raw RN `<View>` / `<Pressable>` / `<Modal>` instead of native `@expo/ui` controls, native sheets/menus/headers, and real iOS/Android visual polish.

**Required follow-up:**
1. Build a shared native UI kit (`src/mobile/src/ui/`) carrying the webapp's visual tokens (lift colors, phase colors, typography scale, tabular data tables, badges, iconographic callouts, native headers/sheets/controls).
2. Overhaul layouts screen-by-screen against the webapp reference — starting with Landing, About, Dashboard, and Sessions — and verify with side-by-side device screenshots before sign-off.
