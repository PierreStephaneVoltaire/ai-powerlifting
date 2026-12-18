# NoLift UX Design Guidelines and Page-by-Page Specification (ASD-STE100)

> [!IMPORTANT]
> Every sentence in this specification follows ASD-STE100 Simplified Technical English rules. Every procedural sentence uses the active voice and states **one single action**. Do not build custom controls when `@mantine/core` v9 (Web) or Expo SDK 58 (`@expo/ui`, `expo-router`, `expo-symbols`, `expo-glass-effect`) provides a built-in component.

---

## 1. Mid-Session Ergonomics and Small-Phone Viewport Rules

Athletes operate NoLift between heavy sets with chalky hands and short rest periods. Small phones (`360 px` to `390 px` width) run both the React web portal and the native Expo mobile app.

1. Keep Exercise 1 and Set 1 visible in the first viewport without vertical scrolling.
2. Set a minimum tap target of `44 x 44 px` on Web, `44 x 44 pt` on iOS, and `48 x 48 dp` on Android.
3. Move destructive controls (`Delete`, `Remove`, `Discard`) out of primary button rows into overflow menus.
4. Keep at least `55%` of vertical viewport height open for workout content when fixed bars appear.
5. Keep the active numeric input visible above the on-screen keyboard.
6. Keep the primary `Save` action visible above the on-screen keyboard.
7. Collapse completed pre-workout panels into single-row summaries during active lifting.
8. Display human-readable domain names instead of database UUIDs, partition keys, or raw i18n keys.

---

## 2. Color Theme and Typography Specification

Files main.tsx, index.css, and colors.ts define the NoLift dark-gym palette. Preserve this theme across all Web and Mobile screens.

### 2.1 Preserved Color Tokens

| Token Role | Dark Hex | Light Hex | Required Domain Scope |
| :--- | :--- | :--- | :--- |
| Base canvas (`--bg-base`) | `#090b10` | `#f6f8fb` | Root page background behind cards and lists. |
| Primary surface (`--bg-surface`) | `#111318` | `#ffffff` | Cards, grouped list rows, and navigation bars. |
| Elevated surface (`--bg-elevated`) | `#181b24` | `#f1f5f9` | Input wells, nested KPI tiles, and neutral pills. |
| Subtle border (`--border-subtle`) | `#1f2335` | `#e2e8f0` | Hairline dividers and Web card borders. |
| Primary accent (`--accent-blue`) | `#3b82f6` | `#3b82f6` | Primary CTAs, active tabs, and input focus rings. |
| Squat discipline (`--lift-squat`) | `#6366f1` | `#6366f1` | Every Squat dot, pill, progress bar, and chart series. |
| Bench discipline (`--lift-bench`) | `#3b82f6` | `#3b82f6` | Every Bench dot, pill, progress bar, and chart series. |
| Deadlift discipline (`--lift-deadlift`) | `#f97316` | `#f97316` | Every Deadlift dot, pill, progress bar, and chart series. |
| Fatigue low / mid / high | `#22c55e` / `#f59e0b` / `#ef4444` | `#22c55e` / `#f59e0b` / `#ef4444` | Readiness badges, ACWR thresholds, and set statuses. |

### 2.2 Color and Typography Instructions

1. Set the fallback `accent` hex in colors.ts to `#3b82f6` alongside `Color.ios.systemBlue` and `Color.android.dynamic.primary`.
2. Apply `IBM Plex Mono` with `font-variant-numeric: tabular-nums` (`.if-num`) to every number on Web.
3. Apply `fontVariant: ['tabular-nums']` (`tabularNums`) to every numeric `Text` and `TextInput` element on Mobile.
4. Round displayed weights to at most `1` decimal place (`0.1 kg` or `0.1 lb`).
5. Format chart X-axis dates as short month and day (`Nov 1`) instead of full ISO strings (`2026-11-01`).
6. Set `font-size: 16px` directly on mobile Web inputs (`max-width: 639px`) in index.css to stop iOS Safari auto-zoom.
7. Delete `transform: scale(0.875)` from index.css so inputs never distort grid alignment.
8. Delete `width: calc(100% / 0.875)` from index.css so inputs never overflow narrow flex cells.
9. Set `borderCurve: 'continuous'` on every non-capsule rounded container on Mobile.

---

## 3. Native Expo and Mantine Component Standards (Zero Hand-Rolling)

### 3.1 Mobile Native Component Contract (Expo SDK 58)

| UI Requirement | Required Expo Component | Prohibited Hand-Rolled Pattern |
| :--- | :--- | :--- |
| Root tab bar | `NativeTabs` and `NativeTabs.Trigger` from `expo-router/native-tabs` (`5` static tabs) | 4-tab bar with a `<Modal>` hamburger menu (main-menu.tsx) |
| Persistent rest timer | `NativeTabs.BottomAccessory` (iOS 26+) or `GlassSurface` floating bar (Android / older iOS) | Static timer strips bolted inside screen `ScrollView` views |
| Screen titles | `Stack.Screen` `options.title` (`headerLargeTitleEnabled: true` on root hubs) | Duplicate in-scroll `28 pt` `Text` headings |
| Header buttons & menus | `Stack.Toolbar` (`Stack.Toolbar.Button` / `Stack.Toolbar.Menu` on iOS; `Stack.Toolbar.View` wrapping `AppIcon` / `MenuView` on Android) | Reusing toolbar-share.png as a blue block for timer, add, toolkit, filter, and menu icons |
| Header search field | `Stack.SearchBar` from `expo-router` | Pinned `TextInput` and `Search` button bars |
| Bottom sheets | `@expo/ui` `Host` + `BottomSheet` (`isPresented`, `onDismiss`, `snapPoints`) or `Stack.Screen` `presentation: 'formSheet'` | React Native `<Modal transparent>` overlays (dropdown-select.tsx) |
| Short view switchers (`2–3` short labels) | `SegmentedControl` from `@expo/ui/community/segmented-control` (`<= 10` characters per label) | 4-segment bars with multi-line labels that wrap mid-word |
| Option & status pickers (`4+` or long labels) | `MenuView` from `@expo/ui/community/menu` or `@expo/ui` `Host` + `Picker` | Unlabeled pill clouds or custom modal option lists |
| Navigation hubs & short forms | `@expo/ui` `Host` + `List` + `ListItem` and `FieldGroup` | Separate bordered cards with `"Open ->"` text links |
| Collapsible disclosures | `@expo/ui` `Host` + `Collapsible` | Permanently expanded formula lists or anatomy diagrams |
| Toggle switches | `@expo/ui` `Host` (`matchContents`) + `Switch` (`label=""` when row renders external text) | Custom oval `<Pressable><View>` switches or double-labeled `ToggleRow` |
| Range & score inputs | `@expo/ui` `Host` (`matchContents`) + `Slider` | 25-button wellness grids or custom `[-]` `[+]` circle steppers |
| Date pickers | `DateTimePicker` from `@expo/ui/community/datetime-picker` | Raw `YYYY-MM-DD` `TextInput` fields |
| Virtualized catalogs (`20+` rows) | React Native `FlatList` or `SectionList` with `contentInsetAdjustmentBehavior="automatic"` and `RefreshControl` | Unvirtualized `@expo/ui` `List` on large catalogs or standalone `[Refresh]` buttons |
| Vector iconography | `SymbolView` from `expo-symbols` (`AppIcon` with SF Symbol on iOS and Material Symbol on Android) | Text-square badges (`[25]`, `[BW]`), ASCII symbols, or placeholder PNGs |
| Charts | `@expo/ui/swift-ui` `Chart` in `*.ios.tsx` and `react-native-svg` in `*.android.tsx` | Raw text dumps or 6-point sliced X-axis labels |

### 3.2 Web Component Contract (React 19 + Mantine v9)

| UI Requirement | Required Mantine v9 Component | Small-Phone Viewport Rule (`< 640 px`) |
| :--- | :--- | :--- |
| Application layout | `AppShell` (`Header`, `Navbar`, `Main`, `Footer`) | Hide `Footer` during `/onboarding` and shrink chrome height to `48 px` top / `56 px` bottom. |
| Multi-action toolbars | Primary `Button` + `Menu` (`Menu.Target`, `Menu.Dropdown`, `Menu.Item`) | Show at most `2` controls inline; place exports and batch AI jobs inside `Menu`. |
| Multi-column data tables | `Table` (`visibleFrom="md"`) + stacked `Paper` cards (`hiddenFrom="md"`) | Replace `5+` column tables with stacked cards below `768 px`. |
| Collapsible panels | `Accordion` or `Collapse` with summary `Badge` pills | Collapse non-lifting reference panels by default below `992 px`. |
| Workout auxiliary tools | `Drawer` (`position="bottom"`, `size="85%"` on `< 640 px`) | Present Toolkit, History, PRs, and Failed-Set Reasons within thumb reach. |
| Large video & card grids | `SimpleGrid` + `Pagination` (`24` items per page) | Render `1` or `2` columns and cap mounted cards at `24` per page. |

## 3.3 Visual Wireframe Mockups (Dashboard & Session Detail)

The four vector wireframe mockups below illustrate the target layout for Web Dashboard, Mobile Dashboard, Mobile Session Detail, and Web Session Detail (Desktop + `375 x 812` Small-Phone Browser). Each mockup preserves NoLift's dark color tokens and scopes controls strictly to supported NoLift features.

- Vector sources: wireframe-dashboard-web.svg · wireframe-dashboard-mobile.svg · wireframe-session-detail-mobile.svg · wireframe-session-detail-web.svg

````carousel
![Web Dashboard Wireframe (1440x900 single-viewport Athlete Hub)](/home/sirsimpalot/.gemini/antigravity-cli/brain/e53f211c-800d-421e-a9f3-315432d432ad/wireframe-dashboard-web.png)
<!-- slide -->
![Mobile Dashboard Wireframe (390x844 Expo SDK 58 layout)](/home/sirsimpalot/.gemini/antigravity-cli/brain/e53f211c-800d-421e-a9f3-315432d432ad/wireframe-dashboard-mobile.png)
<!-- slide -->
![Mobile Session Detail Wireframe (390x844 mid-session tracker)](/home/sirsimpalot/.gemini/antigravity-cli/brain/e53f211c-800d-421e-a9f3-315432d432ad/wireframe-session-detail-mobile.png)
<!-- slide -->
![Web Session Detail Wireframe (Desktop + 375x812 Small-Phone Browser)](/home/sirsimpalot/.gemini/antigravity-cli/brain/e53f211c-800d-421e-a9f3-315432d432ad/wireframe-session-detail-web.png)
````

---

## 4. App Shell, Navigation, and Rest Timer Architecture

```mermaid
flowchart TD
  subgraph Web["Web AppShell (Mantine v9)"]
    WTop["TopBar (48px on phone): Brand + Active Title + Unit + Assistant + Settings"]
    WMain["Main Viewport: Active Route Content"]
    WTimer["RestTimerBar: Slim 36px strip docked above bottom bar"]
    WFoot["Mobile Footer (56px): Dashboard | Sessions | Analysis | Log | More"]
    WTop --> WMain --> WTimer --> WFoot
  end

  subgraph Mobile["Mobile Shell (Expo Router SDK 58)"]
    MHeader["Native Stack Header: Large Title on hubs, inline title + Stack.Toolbar on detail"]
    MContent["ScrollView / FlatList / SectionList (contentInsetAdjustmentBehavior='automatic')"]
    MAccessory["NativeTabs.BottomAccessory (iOS 26+) or GlassSurface Bar (Android)"]
    MTabs["NativeTabs (5 static triggers): Dashboard | Sessions | Analysis | Log | More"]
    MHeader --> MContent --> MAccessory --> MTabs
  end
```

### 4.1 Web Shell (AppShell.tsx, Sidebar.tsx, TopBar.tsx)

**Observed defects in competitions.png, profile.png, and onboarding.png:**
- Function `isActiveItem` in Sidebar.tsx highlights both `Designer` and `Competitions` on `/designer/competitions`.
- Function `isActiveItem` highlights `Search` (`/profiles`) when an athlete opens their own profile via `/profiles/:nickname`.
- Component `TopBar` leaves the entire left side blank on mobile viewports.
- Component `AppShell` renders full sidebar navigation during `/onboarding` before the user completes step `3/3`.

**Instructions:**
1. Update `isActiveItem` in Sidebar.tsx to match only the single navigation item with the longest matching path prefix.
2. Highlight the `Profile` navigation item when `/profiles/:nickname` resolves to the signed-in athlete.
3. Hide `AppShell.Navbar` in AppShell.tsx when `!is_onboarded` on `/onboarding`.
4. Hide `AppShell.Footer` in AppShell.tsx when `!is_onboarded` on `/onboarding`.
5. Reduce `AppShell.Header` height to `48 px` on viewports narrower than `640 px`.
6. Reduce `AppShell.Footer` height to `56 px` on viewports narrower than `640 px`.
7. Render the NoLift brand mark and current section title on the left side of TopBar.tsx below `992 px` (`hiddenFrom="md"`).

### 4.2 Mobile Shell & Global Rest Timer ((app)/\_layout.tsx, (more)/\_layout.tsx, rest-timer-bar.tsx)

**Observed defects in dashboard.png, session-detail.png, and glossary.png:**
- Layout (app)/\_layout.tsx mounts only `4` `NativeTabs` triggers and omits the `More` tab, leaving `More` unreachable from `Dashboard` and `Sessions`.
- Android `Stack.Toolbar` buttons reuse toolbar-share.png, rendering solid blue rectangle blocks across `Dashboard`, `Sessions`, `Session Detail`, and `Search`.
- Map `TITLES` in (more)/\_layout.tsx labels `11` Designer sub-screens `"Designer"`, `3` Tools sub-screens `"Tools"`, and Lift Profiles `"Profile"`.

**Instructions:**
1. Move the `(more)` route stack inside `src/mobile/src/app/(app)/(more)/`.
2. Add the fifth static `NativeTabs.Trigger` (`name="(more)"`, `role="more"`, `sf="ellipsis.circle"`, `md="more_horiz"`) in (app)/\_layout.tsx.
3. Delete main-menu.tsx to eliminate the custom `<Modal>` navigation dropdown.
4. Group rows in more-view.tsx into three `@expo/ui` `List` sections (`Training & Design`, `Analytics & Tools`, `Account & Coaching`) with leading `Icon` symbols.
5. Delete every Android `require('.../toolbar-share.png')` icon assignment across `src/mobile/src/domains/`.
6. Render Android header actions inside `Stack.Toolbar.View` using `AppIcon` (`expo-symbols` `SymbolView`) and `MenuView` (`@expo/ui/community/menu`).
7. Keep `Stack.Toolbar.Button` and `Stack.Toolbar.Menu` with SF Symbol names on iOS.
8. Assign exact localized titles to every route entry in (more)/\_layout.tsx.
9. Set `hidden={true}` on `NativeTabs` while an active workout detail route (`/session/[date]` or `/list/[date]`) is focused.
10. Position `RestTimerFloatingBar` in rest-timer-bar.tsx above the active bottom inset so it never obscures tab triggers or `Save`.
11. Replace `@expo/ui/community/bottom-sheet` in rest-timer-bar.tsx with `@expo/ui` universal `Host` and `BottomSheet` (`isPresented`, `onDismiss`).
12. Replace `@expo/ui/community/slider` in rest-timer-bar.tsx with `@expo/ui` universal `Slider` inside `Host`.

---

## 5. Page-by-Page UX Audit and ASD-STE100 Instructions

### 5.1 Public Landing, Login, About, and Onboarding

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Public Landing | LandingPage.tsx · landing.png | landing-view.tsx · landing.png |
| Sign In | LoginPage.tsx · login.png | login-view.tsx |
| About | AboutPage.tsx | about-view.tsx · about.png |
| Onboarding | OnboardingPage.tsx · onboarding.png · dashboard-empty.png | onboarding-edit-view.tsx |

**Observed defects:**
- Web AboutPage.tsx and Mobile about-view.tsx expand all `18` mathematical formulas simultaneously, producing an unmanageable scroll wall on phones.
- Web onboarding.png displays redundant bottom pill tags (`YOUR ROLE | PROFILE | ATHLETE BASICS`) duplicating the top step indicator.
- Mobile landing.png builds a custom top row instead of using the native stack header and clips the fourth highlight row under the Android home indicator.

**Web Instructions:**
1. Wrap the `Target entry` table in LandingPage.tsx inside Mantine `Table.ScrollContainer` (`minWidth={320}`).
2. Replace the expanded formula `Paper` list in AboutPage.tsx with a Mantine `Accordion` grouped by formula family.
3. Replace the custom step circles in OnboardingPage.tsx with a Mantine `Stepper` (`size="sm"`).
4. Delete the duplicate bottom step badges (`YOUR ROLE`, `PROFILE`, `ATHLETE BASICS`) from OnboardingPage.tsx.

**Mobile Instructions:**
1. Move the `About` action from the body of landing-view.tsx into `Stack.Toolbar` (`placement="right"`) in `(public)/_layout.tsx`.
2. Set `contentInsetAdjustmentBehavior="automatic"` and `paddingBottom: 32` on the root `ScrollView` of landing-view.tsx.
3. Wrap each formula card in about-view.tsx inside `@expo/ui` `Host` (`matchContents`) and `Collapsible`.

---

### 5.2 Dashboard (Athlete Hub)

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Dashboard | Dashboard.tsx · dashboard.png | dashboard-view.tsx · dashboard.png · dashboard-2.png |

**Observed defects:**
- Web Row 1 stretches `NEXT WORKOUT` and `UPCOMING COMPETITIONS` to match `ANTHROPOMETRICS`, creating large empty black boxes.
- Web Row 2 wastes a fourth card box on a single static sentence (`"83kg class · last 3 years · deduplicated by lifter"`).
- Web top header renders three separate export buttons (`Excel`, `Markdown`, `PDF`) that crowd narrow phone screens.
- Mobile dashboard-2.png renders `6` identical truncated dates (`2026-10...`) across the `Body weight trend` X-axis.

**Web Instructions:**
1. Consolidate the `Excel`, `Markdown`, and `PDF` buttons in Dashboard.tsx into one Mantine `Menu` button labeled `Export`.
2. Replace the full-width `90 px` Profile banner in Dashboard.tsx with an inline header profile pill (`Display Name · Federation · Weight Class · Profile link`).
3. Set `alignItems: 'start'` on `.if-dashboard-row` in index.css so short cards do not stretch to match tall neighbors.
4. Pair `NEXT WORKOUT` and `UPCOMING COMPETITION` in a `2`-column top hero row (`1` column below `768 px`).
5. Add a primary Mantine `Button` (`Open Next Session`, `minHeight: 44`) inside `NEXT WORKOUT` (`Schedule Session` when no workout exists).
6. Merge each lift's actual/target max, e1RM trend, and OpenPowerlifting regional/national/world bars into three discipline cards (`Squat`, `Bench`, `Deadlift`) inside a `3`-column Mantine `SimpleGrid`.
7. Display `"83 kg class · last 3 years · deduplicated"` as a section subtitle above the `3`-column discipline grid instead of a separate fourth card.
8. Group `Fatigue State`, `Subjective Wellness`, `Body Weight`, and `Program Phases` into a balanced `4`-column KPI row (`2` columns on tablet, `1` column below `640 px`).
9. Wrap `Lift Style Profiles & Anthropometrics` in a Mantine `Accordion` item that defaults to collapsed below `1200 px`.
10. Wrap `Muscle workload (current block)` in a Mantine `Accordion` item with top-muscle summary pills in the header.

**Mobile Instructions:**
1. Move the `Weight unit: KG` pill from the scroll body of dashboard-view.tsx into `Stack.Toolbar`.
2. Replace the `RTS | HELMS` pill pair in `Anthropometrics` with `SegmentedControl` from `@expo/ui/community/segmented-control`.
3. Update X-axis tick selection in native-chart.android.tsx to pick `4` evenly spaced points across the full `series` length instead of `series.slice(0, 6)`.
4. Format X-axis date labels in `Body weight trend` as `MMM d` (`Oct 12`).
5. Wrap `Anthropometrics`, `Lift Style Profiles`, and `Muscle Workload` inside `@expo/ui` `Host` and `Collapsible` sections below the fold.

---

### 5.3 Sessions Hub (Agenda, Compact, and Month Views)

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Agenda & Month | CalendarPage.tsx · sessions.png | sessions-view.tsx · sessions.png |
| Compact View | ListPage.tsx · SessionsCompactView.tsx · list.png | sessions-compact.png · sessions-compact-expanded.png |

**Observed defects:**
- Web sessions.png prints literal `"RPE undefined"` on rows without a logged session RPE and omits the `+ Add Session` button in `Agenda` mode.
- Mobile sessions.png offers only `Calendar | Compact` (`Agenda` is missing) and lets the 6-row calendar grid push selected-day workouts off the bottom of the screen.
- Mobile sessions-compact-expanded.png wraps each day's green completion checkmark `(✓)` onto a new line directly above the next day's heading (`TUE`, `WED`).

**Web Instructions:**
1. Hide the RPE label (or print `"Planned"` for incomplete sessions) in CalendarPage.tsx whenever `session.session_rpe == null`.
2. Render the `+ Add Session` Mantine `Button` in the header toolbar across all three session views (`Agenda`, `Compact`, `Month`).
3. Scroll `Agenda` view automatically to the current training week on initial load when no `restoreScrollY` state exists.
4. Render `Month` view on viewports narrower than `640 px` as compact `44 px` day cells with phase dots above a selected-day session list.

**Mobile Instructions:**
1. Configure `SegmentedControl` (`@expo/ui/community/segmented-control`) in sessions-view.tsx with three segments: `Agenda`, `Compact`, and `Month`.
2. Move the `Current block` selector into `Stack.Toolbar` (`MenuView` on Android, `Stack.Toolbar.Menu` on iOS) next to the `+` Add Session button.
3. Reduce Month day-cell height to `42 dp` so the selected day's session card fits above the bottom tab bar without scrolling.
4. Align each expanded day row in `Compact` view as one non-wrapping horizontal flex row (`48 dp` date column, `flex: 1` phase + exercise summary, right-aligned metadata + `20 dp` status `AppIcon`).
5. Wrap each session row in `Link` from `expo-router` with `Link.Preview` and `Link.Menu` (`Open`, `Reschedule`, `Delete`).
6. Present the Add Session form inside `@expo/ui` `Host` and `BottomSheet` using `DateTimePicker` from `@expo/ui/community/datetime-picker`.

---

### 5.4 Active Workout Tracker — Session Detail (CRITICAL MID-SESSION SURFACE)

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Session Detail | SessionDetailPage.tsx · SessionDrawer.tsx · session-detail.png | session-detail-view.tsx · session-exercise-card.tsx · session-detail.png · session-detail-2.png · session-detail-3.png |

**Observed defects:**
- Web session-detail.png renders Mantine `Slider` marks (`1..5`) directly on top of the next slider's title (`Soreness`, `Mood`, `Stress`, `Energy`).
- Web and Mobile both keep `Subjective wellness` expanded (`280–340 px`), pushing Exercise `#1` off the first viewport mid-workout.
- Web SessionDrawer.tsx separates set inputs (`SET | REPS | KG | RPE`) from set completion circles (placed below `NOTES`), while Mobile orders columns `Set | kg | Reps | RPE | Status`.
- Web places a full-width red `Delete session` bar right above `Save` and stacks three fixed bottom bars (`184 px` total height) on mobile browsers.
- Mobile session-detail.png titles the screen `"Sessions"`, displays three identical blue blocks in the header, renders `25` hand-rolled wellness buttons, exposes `[-] 3 sets [+]` + `[Reps ▾]` programming chrome on every exercise card, and squeezes numeric inputs with a wide `"Completed"` text column.

**Web Instructions (High-Density Mid-Session Layout):**
1. Render a sticky top session bar in SessionDrawer.tsx containing `Back`, `DatePickerInput`, day/phase/week pills, manual `Timer`, `Plates` toolkit, session `•••` Mantine `Menu`, and primary `Save`.
2. Move `Delete session`, `Session Notes Helper`, and `Mark Complete / Incomplete` (on desktop) into the session `•••` Mantine `Menu` so `Delete session` never sits beside `Save`.
3. Collapse `Subjective wellness`, `Body Weight`, and `Session RPE` into a single `40 px` summary strip (`3 exercises · 7 sets | Wellness 3.8/5 | BW 74.3 kg | RPE 7.5 | Edit ▾`) above Exercise 1.
4. Remove `marks` from the five Mantine `Slider` controls inside the expandable Wellness panel so numbers never collide with adjacent labels.
5. Highlight the active exercise card (containing the focused input or next pending set) with a `1.5 px` `--accent-blue` (`#3b82f6`) border.
6. Add a trailing Mantine `ActionIcon` collapse chevron (`Collapse`) to each exercise card header so completed lifts fold out of view.
7. Remove the detached workout-wide `Planned` banner and per-exercise `Last time` banner in favor of an inline `Target / Last` column on every set row.
8. Standardize the per-set table columns in SessionDrawer.tsx to `Set | Target / Last | Kg | Reps | RPE | ✓`.
9. Group each set's `Kg`, `Reps`, and `RPE` `DraftNumberInput` fields inside a recessed `--bg-base` (`#090b10`) capsule with hairline cell dividers and a `#3b82f6` focus outline.
10. Place a `44 x 44 px` circular checkmark button in the `✓` column of every set row.
11. Mark a `pending` set `completed` (`#22c55e`) when the athlete clicks the circular `✓` button once.
12. Open the status Mantine `Menu` (`Completed`, `Failed`, `Skipped`, `Pending`) when the athlete clicks a non-pending `✓` button.
13. Remove the detached bottom `SETS` status-dot row when `Per set` layout is active.
14. Render a compact exercise card footer row containing `+ Add Set`, `History`, `PRs`, `Videos` count, `+ Note` toggle, and an exercise `•••` Mantine `Menu` (`Assistant`, `Plate Calculator`, `Rep Mode`, `Straight Sets / Per Set`, `Delete Exercise`).
15. Hide the `Exercise notes` `Textarea` unless the exercise already contains notes or the athlete clicks `+ Note`.
16. Start the rest timer only when the athlete manually activates `Timer`.
17. Dock `.if-rest-timer-bar` as a `34 px` strip attached to `.if-session-action-bar` on `< 640 px` viewports.
18. Open auxiliary workout modals (`Toolkit`, `History`, `PRs`, `Failed Reasons`) as bottom Mantine `Drawer` sheets (`size="85%"`) on `< 640 px` viewports.

**Mobile Instructions (High-Density Native Workout Layout):**
1. Hide `NativeTabs` (`hidden={true}`) on `/session/[date]` and `/list/[date]` so workout cards and the numeric keypad own the full vertical viewport.
2. Render a top utility strip in session-detail-view.tsx (`Stack.Toolbar` / compact header row) with `Back`, manual `Timer`, `Plates` toolkit, `Wellness` score trigger, `Videos` trigger, and a filled `#3b82f6` `Save` button.
3. Start the rest timer only when the athlete manually taps `Timer` (do not auto-start on set completion).
4. Replace the `110 dp` raw `TextInput` date box with a `2`-line `52 dp` session header: `Mon, Dec 7` + `STRENGTH` pill + `W9` + session `•••` `MenuView` on line 1, and tappable `3 exercises · 7 sets · BW 74.3 kg · RPE 7.5 ✎` summary on line 2.
5. Place `Mark Done / Incomplete`, `Reschedule` (opening `DateTimePicker` from `@expo/ui/community/datetime-picker`), `Session Notes Helper`, and destructive `Delete Session` inside the session `•••` `MenuView` (`@expo/ui/community/menu`).
6. Present `Subjective wellness` inside `@expo/ui` `Host` and `BottomSheet` (`snapPoints={['half']}`) using one `@expo/ui` `Switch` and five `@expo/ui` `Slider` controls (`1–5`, step `1`) when the athlete taps the `Wellness` utility button, keeping Exercise 1 and Exercise 2 visible in the first viewport.
7. Highlight the active exercise card in session-exercise-card.tsx with a `1.5 pt` `#3b82f6` border.
8. Wrap each exercise card body in `@expo/ui` `Host` (`matchContents`) and `Collapsible` with a trailing header chevron so completed lifts fold out of view.
9. Render a `6`-column tabular set grid (`Set | Target / Last | Kg | Reps | RPE | ✓`) on every exercise card.
10. Display each set's planned prescription or prior performance (`183.7 × 3 @8`) inside the `Target / Last` column.
11. Group `Kg`, `Reps`, and `RPE` `TextInput` cells inside a unified `#090b10` recessed capsule with `#3b82f6` active-row focus outline.
12. Render a `48 x 48 dp` circular checkmark trigger in the `✓` column wrapped in `MenuView` (`@expo/ui/community/menu`) with `shouldOpenOnLongPress={shownStatus === 'pending'}`.
13. Remove the `[-] N sets [+]` stepper, `DropdownSelect` rep-mode box, `Straight sets` link, and empty `Exercise notes` input from the main exercise card body.
14. Render a clean card footer row with `+ Add Set` and `History` on the left and an exercise `•••` `MenuView` (`Auto-regulate`, `Assistant`, `Plate Calculator`, `Rep Mode`, `Straight Sets / Per Set`, `Add/Edit Note`, `Move Up / Down`, `Remove Exercise`) on the right.
15. Replace every React Native `<Modal>` across `SessionToolkitModal`, `ExerciseHistoryView`, `FailedSetReasonsEditor`, `AutoRegulationView`, `SessionNotesHelperView`, and `AssistantView` with `@expo/ui` `Host` + `BottomSheet` or Expo Router `presentation: 'formSheet'`.

---

### 5.5 Analysis, Past Blocks, Lifetime Compare, Maxes, and Rankings

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Weekly Analysis | AnalysisPage.tsx · analysis-weekly.png · analysis-weekly-charts.png | analysis-view.tsx · analysis.png · analysis-2.png · analysis-3.png · analysis-4.png · analysis-tables.png · analysis-tables-2.png |
| Past Blocks & Compare | BlockAnalytics.tsx · analysis-blocks.png · analysis-compare.png | past-blocks-panel.tsx · lifetime-compare-panel.tsx |
| Maxes & Rankings | MaxesPage.tsx · RankingsPage.tsx · analysis-maxes.png | maxes-view.tsx · rankings-view.tsx · analysis-maxes.png · analysis-rankings.png |

**Observed defects:**
- Web analysis-weekly.png packs `6` controls into one horizontal toolbar.
- Web analysis-blocks.png crams `7` columns and `5` buttons per row, truncating `TRAINING ...` and `NOT...` even at `1440 px`.
- Web analysis-maxes.png prints `158.757kg` (`3` decimals) and colors Squat red and Deadlift green instead of `--lift-squat` and `--lift-deadlift`.
- Mobile analysis.png prints raw `narrow=0.252, expected_narrow=0.30-0.50`, stretches `Avg 42%` into a full-width bar, splits `CTL / ATL / TSB` into `3` separate charts with collided ISO dates (`2026-11-012026-11-02...`), and dumps raw `16_plus` keys plus `40` text lines in `Peaking timeline` (analysis-4.png).

**Web Instructions:**
1. Group `Export Excel`, `Export Markdown`, and `Export PDF` in AnalysisPage.tsx inside one Mantine `Menu` button labeled `Export`.
2. Move the `Table | Charts` Mantine `SegmentedControl` down into the `WeeklyData` panel header that it toggles.
3. Replace the `Refresh`, `Excel`, `Markdown`, and `PDF` row buttons in BlockAnalytics.tsx with one `ActionIcon` overflow `Menu` next to `View`.
4. Render `Past Blocks` as stacked Mantine `Paper` cards on viewports narrower than `768 px` (`hiddenFrom="md"`).
5. Hide the inner `Maxes` page heading when MaxesPage.tsx renders inside `AnalysisPage`.
6. Color the `Big 3 Distribution` chart slices in MaxesPage.tsx with `--lift-squat` (`#6366f1`), `--lift-bench` (`#3b82f6`), and `--lift-deadlift` (`#f97316`).
7. Round `Big 3 Distribution` chart labels to `1` decimal place (`158.8 kg`, `102.1 kg`).

**Mobile Instructions:**
1. Move `Rankings`, `Custom Metrics`, `Export`, and `Regenerate Weekly Analysis` out of the `WINDOW` card in analysis-view.tsx into `Stack.Toolbar`.
2. Format alert metrics in `Alerts` as human-readable badges (`Specificity 25% · Target 30–50% · 20 wks out`).
3. Render `Avg 42%` and `Peak 66%` inside a horizontal `flexDirection: 'row'` container with `alignSelf: 'flex-start'` so they size to their text content.
4. Add multi-series line support to `NativeChart` so `CTL`, `ATL`, and `TSB` render together on one `Fitness & Form` chart.
5. Remove the duplicate prefix `"Significant deviation: "` from the summary line in peaking-section.tsx.
6. Map raw specificity band keys (`16_plus`, `12_to_16`, `8_to_12`, `4_to_8`, `0_to_4`) to readable labels (`16+ weeks out`, `12–16 weeks out`, `8–12 weeks out`, `4–8 weeks out`, `0–4 weeks out`).
7. Render the TSB peaking curve in peaking-section.tsx with `<NativeChart type="line">`.
8. Place the daily TSB numeric rows in peaking-section.tsx inside an `@expo/ui` `Collapsible` disclosure.

---

### 5.6 Custom Metrics (Custom Analytics Frames)

| Page / Screen | Web Source | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Custom Metrics | CustomFramesPage.tsx | custom-frames-view.tsx · custom-frames.png · custom-frames-2.png |

**Observed defects:**
- Mobile custom-frames.png repeats the `Custom Metrics` title, renders a redundant `Back to Analysis` pill, clips the `Name` input text horizontally (`|OL (Custom Stimulus)`), and uses hand-rolled `[-]` `[+]` circle buttons for parameters (custom-frames-2.png).

**Web Instructions:**
1. Stack `FrameEditorPanel` above `PreviewChartPanel` in a single column on viewports narrower than `992 px` in CustomFramesPage.tsx.

**Mobile Instructions:**
1. Delete the duplicate in-scroll `Custom Metrics` heading and `Back to Analysis` button from custom-frames-view.tsx.
2. Wrap the `Templates` starter gallery inside an `@expo/ui` `Host` and `Collapsible` section with distinct bold title and muted subtitle lines.
3. Place field labels above full-width inputs in `Formula Builder` so long metric names never clip.
4. Replace the hand-rolled `[-]` `[+]` parameter steppers with `@expo/ui` `Host` (`matchContents`) and `Slider` controls.

---

### 5.7 Program Designer Hub, Phases, Sessions, Templates, and Import Wizard

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Designer Hub | DesignerLanding.tsx · designer.png | designer-view.tsx · designer.png · designer-2.png |
| Phase Design | DesignerPhases.tsx · designer-phases.png | phases-view.tsx · designer-phases.png |
| Session Design | DesignerPage.tsx | sessions-view.tsx · designer-sessions.png · designer-sessions-2.png |
| Templates | TemplateLibraryPage.tsx · templates.png | template-library-view.tsx · templates.png · templates-2.png |
| Import Wizard | ImportWizardPage.tsx | import-wizard-view.tsx · import.png · import-2.png |

**Observed defects:**
- Mobile designer.png duplicates the `Designer` heading, prints raw `block-0bec404...`, truncates two sibling buttons identically to `[Complete...]` and `[Complete...]`, and renders `8` `"Open Designer"` cards.
- Mobile designer-phases.png puts a giant solid-red `Delete` button on every phase card.
- Mobile designer-sessions.png stacks `4` rows of week selectors (`230 dp`) above the first planned workout.
- Web templates.png misaligns `View Detail` buttons across uneven title lengths and prints `"1 weeks"` / `"1 days/week"`; Mobile templates.png duplicates `Archived` chip + `Show archived` fake toggle + `[Refresh]` button.

**Web Instructions:**
1. Pin the `View Detail` button to the bottom of TemplateCard.tsx using flex-column layout with `mt="auto"`.
2. Format singular duration labels as `1 week` and `1 day/week` across Web and Mobile template cards.

**Mobile Instructions:**
1. Delete the duplicate in-scroll `Designer` title and raw `block-...` key from designer-view.tsx.
2. Render `Finish & Start Next Block` as the sole primary block CTA in designer-view.tsx.
3. Move `Rename Block` and `Finish Block` into a trailing `MenuView` (`@expo/ui/community/menu`) in designer-view.tsx.
4. Replace the `8` `"Open Designer"` cards in designer-view.tsx with `@expo/ui` `Host`, `List`, and `ListItem` rows grouped into `Current Block` and `Standards & Reference`.
5. Remove the inline red `Delete` button from phase cards in phases-view.tsx.
6. Move phase deletion into a trailing `MenuView` action on each phase card in phases-view.tsx.
7. Open `PhaseEditorModal` and `SessionEditorModal` using Expo Router `presentation: 'formSheet'` or `@expo/ui` `BottomSheet` instead of React Native `<Modal>`.
8. Collapse the `4`-row week selector in domains/designer/sessions-view.tsx into one compact bar (`[<]`, `MenuView` trigger `Week 9 · strength ▾`, `[>]`).
9. Move `Add session` on Designer Sessions and `Add phase` on Designer Phases into `Stack.Toolbar` (`+` action).
10. Replace the filter chips, fake `Show archived` switch, and `[Refresh]` button in template-library-view.tsx with `SegmentedControl` (`Published | Drafts | All`), pull-to-refresh `RefreshControl`, and `Stack.Toolbar` actions (`New`, `Import`, `Show Archived`).
11. Replace the cramped `6`-circle row in import-wizard-view.tsx with a compact `Step X of 6 · <Title>` header and thin progress bar.
12. Replace the two mode pills (`Reusable template`, `Dated workout log`) in import-wizard-view.tsx with `SegmentedControl` from `@expo/ui/community/segmented-control`.

---

### 5.8 Competitions, Goals, Federations, Glossary, and Lift Profiles

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Competitions | CompetitionsPage.tsx · competitions.png | competitions-view.tsx · competitions.png · competitions-2.png |
| Goals & Federations | GoalsPage.tsx · FederationsPage.tsx · goals.png | goals-view.tsx · federations-view.tsx · goals.png · federations.png · federations-2.png |
| Glossary | GlossaryPage.tsx · glossary.png | glossary-view.tsx · glossary.png · glossary-2.png |
| Lift Profiles | LiftProfilePage.tsx · lift-profile-squat.png | lift-profiles-view.tsx · lift-profile-squat.png · lift-profile-squat-2.png |

**Observed defects:**
- Web competitions.png places status badges inline at ragged horizontal positions; Mobile competitions.png styles `Completed`, `Skipped`, `Available`, and `Confirmed` in identical blue pills.
- Mobile glossary.png pins `240 dp` of search and button chrome over the viewport and expands `Muscle coverage` across the entire remaining screen.
- Web lift-profile-squat.png duplicates `Volume tolerance` twice and duplicates `Stimulus Coefficient` / `e1RM Multiplier` in two separate regions.
- Mobile lift-profile-squat.png orders lifts `Bench | Squat | Deadlift` and omits **all `11` field labels** under `TECHNIQUE`, leaving `45` anonymous pills.

**Web Instructions:**
1. Align competition status `Badge` elements to the trailing right edge of each row header in CompetitionsPage.tsx.
2. Group `Personalize Fatigue`, `Estimate Muscles`, and `Estimate e1RM` into one `AI Estimates` Mantine `Menu` in GlossaryPage.tsx.
3. Add a horizontal scrollable Mantine `Chip.Group` category jump bar (`All`, `Squat`, `Bench`, `Deadlift`, `Back`, `Chest`, `Arms`, `Legs`, `Core`, `Lower Back`) below the Glossary search bar.
4. Delete the duplicate `Volume tolerance` radio card from LiftProfileForm.tsx so `Volume Recovery Tolerance` exists in one single place.
5. Consolidate `Stimulus Coefficient` and `e1RM Multiplier` inputs into one calibration panel in LiftProfilePage.tsx with a sticky bottom `Save Profile` bar on `< 992 px`.

**Mobile Instructions:**
1. Assign distinct `StatusPill` tones in competition-entry-card.tsx (`Confirmed` → `accent`, `Completed` → `success`, `Skipped` → `muted`, `Available` → neutral outline).
2. Replace the sticky `Country` and `State` `TextInput` row in competitions-view.tsx with `Stack.SearchBar` and a location filter `BottomSheet` (`@expo/ui`).
3. Move `Add goal` in goals-view.tsx into `Stack.Toolbar` (`+`).
4. Add `Stack.SearchBar` to federations-view.tsx.
5. Replace the pinned `240 dp` search and button header in glossary-view.tsx with `Stack.SearchBar` and `Stack.Toolbar` (`+` button + AI actions menu).
6. Wrap `Muscle coverage` in glossary-view.tsx inside `@expo/ui` `Host` and `Collapsible` (collapsed by default).
7. Render the Glossary exercise list with React Native `SectionList` (`contentInsetAdjustmentBehavior="automatic"`).
8. Reorder the discipline `SegmentedControl` in lift-profiles-view.tsx to `Squat | Bench | Deadlift`.
9. Move `Save` and `AI suggestions` in lift-profiles-view.tsx into `Stack.Toolbar`.
10. Replace the `11` unlabeled technique pill groups in lift-profiles-view.tsx with labeled `@expo/ui` `Host` + `FieldGroup` rows using `MenuView` or `@expo/ui` `Picker` triggers.

---

### 5.9 Log, Notes, Supplements, Biometrics, and Videos

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Log Hub | LogPage.tsx | log-view.tsx · log.png |
| Notes | NotesPage.tsx · notes.png | notes-view.tsx · notes.png · notes-2.png |
| Supplements | SupplementsPage.tsx · supplements.png | supplements-view.tsx · supplements.png · supplements-2.png |
| Biometrics & Videos | BiometricsPage.tsx · VideosPage.tsx | biometrics-view.tsx · videos-view.tsx · biometrics.png · biometrics-2.png · videos.png |

**Observed defects:**
- Mobile log.png, notes.png, and biometrics.png render duplicate page titles.
- Mobile notes.png prints raw `Block: block-0bec4044ac6fc514`, uses a raw `YYYY-MM-DD` `TextInput`, and renders a hand-rolled oval switch for `Private`.
- Mobile biometrics-2.png renders an exposed red `Remove` button on every history row.

**Web Instructions:**
1. Paginate VideosPage.tsx to `24` items per page with Mantine `Pagination`.
2. Add `loading="lazy"` to every thumbnail `<img>` element inside VideoCard.tsx.
3. Set `.if-video-play` opacity to `0.85` inside `@media (hover: none)` in index.css so touch users see the play badge.

**Mobile Instructions:**
1. Delete the duplicate in-scroll headings from log-view.tsx, notes-view.tsx, and biometrics-view.tsx.
2. Render log-view.tsx as an `@expo/ui` `Host` + `List` + `ListItem` hub (`Notes`, `Supplements`, `Biometrics`, `Videos`) with leading `Icon` symbols.
3. Display the human-readable block title instead of `block-0bec4044ac6fc514` in notes-view.tsx.
4. Replace the raw `YYYY-MM-DD` date inputs in notes-view.tsx and biometrics-view.tsx with `DateTimePicker` from `@expo/ui/community/datetime-picker`.
5. Replace the hand-rolled `Private` switch in notes-view.tsx with `@expo/ui` `Host` (`matchContents`) and `Switch`.
6. Replace inline red `Delete` and `Remove` buttons in `Notes` and `Biometrics` with `SwipeToDeleteRow` (swipe-to-delete-row.tsx) and a trailing `MenuView` option.
7. Move `Upload video` and `Record video` in videos-view.tsx into `Stack.Toolbar` (`+` menu).
8. Render a centered `ActivityIndicator` below the filter bar during initial load in videos-view.tsx instead of floating `"Loading..."` above CTA buttons.

---

### 5.10 Mid-Session Calculators & Tools

| Page / Screen | Web Source | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Tools Hub | ToolsPage.tsx | tools-view.tsx · tools.png · tools-2.png |
| Plate, DOTS & Attempts | PlateCalculator.tsx · DotsCalculator.tsx · AttemptSelector.tsx | plate-tool-view.tsx · dots-tool-view.tsx · attempts-tool-view.tsx · tools-plate.png · tools-dots.png · tools-attempts.png |

**Observed defects:**
- Mobile tools-plate.png breaks capsule alignment on the `BAR WEIGHT` `SegmentedControl` because 2-line labels (`Standard (20kg)`) sit beside 1-line `Custom`.
- Mobile tools-plate.png and tools-dots.png repeat the screen title inside the top card.
- Mobile tools-attempts.png mounts hand-rolled oval switches and requires decimal fractions (`0.90`) for fields labeled `%`.

**Web Instructions:**
1. Add quick-add Mantine `Button` chips (`+2.5`, `+5`, `+10`, `Clear`) beneath `Target weight` in PlateCalculator.tsx for fast mid-session warm-up math.

**Mobile Instructions:**
1. Render tools-view.tsx with `@expo/ui` `Host`, `List`, and `ListItem` rows using vector `Icon` symbols instead of `"Open tool ->"` cards.
2. Delete the duplicate inner card headings (`Plate Calculator`, `DOTS`) in plate-tool-view.tsx and dots-tool-view.tsx.
3. Shorten `BAR WEIGHT` `SegmentedControl` labels in plate-tool-view.tsx to single-line weights (`20 kg`, `15 kg`, `25 kg`, `Custom`).
4. Wrap `Plate inventory` in plate-tool-view.tsx inside `@expo/ui` `Host` and `Collapsible` so the visual plate loadout stays in the top viewport.
5. Accept percentage values (`90`, `95.5`, `100`) instead of raw decimals (`0.90`) in attempts-tool-view.tsx.
6. Replace the hand-rolled `Incremental` switches in attempts-tool-view.tsx with `@expo/ui` `Host` (`matchContents`) and `Switch`.

---

### 5.11 Profile, Directory Search, Settings, Coaching Roster/Inbox, and Assistant

| Page / Screen | Web Source & Screenshot | Mobile Source & Screenshot |
| :--- | :--- | :--- |
| Own Profile & Search | ProfilePage.tsx · ProfilesPage.tsx · profile.png | own-profile-view.tsx · profile-search-view.tsx · profile.png · profile-2.png · search.png |
| Settings | SettingsPage.tsx · settings.png | settings-view.tsx · settings.png · settings-preferences.png · settings-account.png · settings-access.png |
| Roster & Inbox | RelationshipRoster.tsx · RelationshipInbox.tsx · coach-roster.png · coach-inbox.png | roster-view.tsx · inbox-view.tsx · roster.png · inbox.png |
| Assistant | AssistantConversationsPage.tsx · assistant.png | assistant-view.tsx · assistant.png |

**Observed defects:**
- Mobile settings.png wraps `"Preferences"` mid-word into `"Preference\ns"`, breaking the `SegmentedControl` height.
- Mobile profile.png prints `"Public training summary"` twice side-by-side (form-controls.tsx), mounts `24` expanded federation chips across `1.5` screens, and repeats the entire form inside `Settings -> Account`.
- Web profile.png mounts all `136` videos simultaneously (`7000 px` height) and stretches `+ Add tag` across `1100 px`.
- Web coach-inbox.png and Mobile settings-access.png expose raw UUID `9fe544ad-0edc-458c-b98b-d6dd13f57a7e`; Mobile labels every grant `"Shared user"`.
- Mobile assistant.png renders untranslated keys (`assistant.scope.session-design`).

**Web Instructions:**
1. Paginate `Lift videos` on ProfilePage.tsx to `24` cards per page with Mantine `Pagination`.
2. Remove `fullWidth` from `+ Add tag` in ProfileTags.tsx, `Refresh roster` and `Open Athlete` in RelationshipRoster.tsx, and `Remove access` in RelationshipInbox.tsx.
3. Resolve `Linked meets` UUIDs in RelationshipInbox.tsx and `GrantsPanel.tsx` to the competition name and date.
4. Collapse the `36`-item `Allowed sections` text wall in RelationshipInbox.tsx behind a summary `Badge` (`18 domains · Read/Write`) and Mantine `Collapse` toggle.
5. Collapse the left conversation thread column on AssistantConversationsPage.tsx into a Mantine `Drawer` on viewports narrower than `768 px`.

**Mobile Instructions:**
1. Replace the broken 4-segment bar in settings-view.tsx with an `@expo/ui` `Host` + `List` + `ListItem` hub that pushes dedicated `Profile & Privacy`, `Preferences`, `Shared Access`, and `Account` screens.
2. Pass `label=""` to `NativeSwitch` inside `ToggleRow` in form-controls.tsx so `@expo/ui` `Switch` does not print a second label.
3. Replace the `24`-chip `Federations` wall in own-profile-view.tsx with a summary row that opens a searchable `@expo/ui` `BottomSheet` multiselect list.
4. Add a `Save` button (`variant="done"`) to `Stack.Toolbar` on own-profile-view.tsx.
5. Remove the duplicate `Profile and federations` editor from the `Account` section of settings-view.tsx.
6. Add a navigation row in the `Account` section of settings-view.tsx that opens `/profile`.
7. Set `Stack.Screen` `options.title` to `Directory` on profile-search-view.tsx.
8. Attach `Stack.SearchBar` (`placeholder="Handle or display name"`) to profile-search-view.tsx.
9. Wrap each result item in profile-search-view.tsx inside an inset `SurfaceCard` with a trailing chevron and `Link.Preview`.
10. Display the grantee's `display_name` and `@nickname` instead of `"Shared user"` in the `Access` section of settings-view.tsx.
11. Resolve `Linked meets` UUIDs to competition names and dates in the `Access` section of settings-view.tsx.
12. Add localized labels for every `assistant.scope.*` key in strings.ts.
13. Move Assistant scope selection in assistant-view.tsx into a compact header `MenuView` (`@expo/ui/community/menu`).

---

## 6. Phased Implementation and Visual Verification Plan

> [!NOTE]
> Execute all UI branches under the `ui/*` prefix (for example, `ui/mid-session-ux` and `ui/mobile-native-polish`) so pull requests run workspace builds without triggering live cluster deployments.

1. Create branch `ui/phase1-mid-session-ux` for Section `4` and Section `5.4` (Shell, Rest Timer, Android `Stack.Toolbar` icons, and Session Detail on Web + Mobile).
2. Create branch `ui/phase2-hubs-and-calculators` for Section `5.2`, Section `5.3`, Section `5.7`, and Section `5.10` (Dashboard, Sessions Hub, Designer, Templates, and Plate Calculator).
3. Create branch `ui/phase3-analytics-and-profiles` for Section `5.1`, Section `5.5`, Section `5.6`, Section `5.8`, Section `5.9`, and Section `5.11` (Analysis charts, Lift Profiles, Glossary, Video pagination, Settings, Coaching, and Assistant).
4. Run `npm run typecheck` and `npm run build` in `src/` after each phase.
5. Run `npm run typecheck` and `npm run lint` in `src/mobile/` after each phase.
6. Capture desktop (`1440 x 900`) and small-phone (`375 x 812`) Web screenshots with `node utils/scripts/capture-web-screenshots.mjs` per ADR 0026.
7. Capture Android Pixel 7 screenshots with `bash utils/scripts/capture-android-screenshots.sh`.
8. Inspect every updated PNG in `utils/imgs/web/` and `utils/imgs/mobile/` before opening each pull request.
---

## 7. UI Input and Output Acceptance Criteria

Verify every input and output criterion below before merging each `ui/*` branch so layout, navigation, and component refactors do not introduce state, conversion, or permission regressions against `src/dependencies/types/index.ts`, `units.ts`, `DraftNumberInput.tsx`, and offline sync queues.

### 7.1 Global Shell, Navigation, RBAC, and Viewport Ergonomics

| Surface / Contract | Input Acceptance Criteria | Output & State Acceptance Criteria |
| :--- | :--- | :--- |
| Web `Sidebar.tsx` (`isActiveItem`) | Any route including nested paths (`/designer/competitions`, `/profiles/:nickname`). | Highlight exactly `1` navigation item using the longest matching path prefix. Highlight `Profile` (never `Search`) when `/profiles/:nickname` resolves to the signed-in athlete. |
| Web `AppShell.tsx` (`/onboarding`) | Auth state `is_onboarded === false` on `/onboarding`. | Hide `AppShell.Navbar` and `AppShell.Footer` completely. Set `Header` height to `48 px` and `Footer` height to `56 px` below `640 px`. Render the NoLift brand mark and section title on the left of `TopBar` below `992 px` (`hiddenFrom="md"`). |
| Mobile `NativeTabs` & `Stack.Toolbar` | Route transitions across `(app)/(more)/*` and active workout routes (`/session/[date]`, `/list/[date]`). | Mount exactly `5` static `NativeTabs` (`Dashboard`, `Sessions`, `Analysis`, `Log`, `More`). Set `NativeTabs` `hidden={true}` on active workout detail routes. Remove all references to `main-menu.tsx` and `toolbar-share.png`. Display exact localized titles for every `(more)` route. |
| Mobile Web Inputs (`index.css`) | Focus on any `<input>` or `<textarea>` at `max-width: 639px`. | Compute `font-size: 16px` directly to prevent iOS Safari auto-zoom. Ensure `transform: none` and remove `width: calc(100% / 0.875)` so inputs never clip or distort narrow flex cells. |
| RBAC / Coach Read-Only (`AccessContext`) | Coach viewing an athlete whose `permissions` or `competition_scope.write` omits write access for the active domain. | Disable or hide all mutating inputs, `Save`, `Delete`, and `+ Add` actions. Preserve every existing permission guard when moving actions into `•••` overflow menus. |

### 7.2 Active Workout Tracker — Session Detail (Section 5.4)

| Surface / Contract | Input Acceptance Criteria | Output & State Acceptance Criteria |
| :--- | :--- | :--- |
| Numeric Set Inputs (`DraftNumberInput` & Mobile `TextInput`) | Accept empty strings (emitting `null` only when `nullable=true`), valid decimals, and non-negative numbers. Reject `NaN`, `Infinity`, and negative `kg`/`reps`. Accept `null` or valid numeric `rpe` without overwriting the user's focused `draft` string. | Convert displayed weights via `toDisplayUnit`/`toDisplayWeight` rounded to `<= 1` decimal (`0.1 kg` / `0.1 lb`). Persist canonical `kg` via `fromDisplayUnit`/`fromDisplayWeight` (`KG_TO_LB = 2.20462` Web / `2.20462262185` Mobile) without drifting untouched sets on save. |
| 6-Column Set Grid (`Set | Target / Last | Kg | Reps | RPE | ✓`) | Single tap on `✓` when `status === 'pending'` transitions strictly to `'completed'` (`#22c55e`) without opening a menu. Tap on non-pending `✓` (Web) or long-press on `pending` / tap on non-pending (Mobile `MenuView` with `shouldOpenOnLongPress={shownStatus === 'pending'}`) opens the 4-state status menu (`completed`, `failed`, `skipped`, `pending`). | Selecting `'failed'` preserves `FailedSetReason` editing and emits only valid union values (`strength_failure`, `technical_failure`, `command_failure`, `grip`, `depth`, `pause`, `lockout`, `balance`, `pain`, `fatigue`, `misload_bad_attempt_selection`). Removing the detached bottom `SETS` row in `Per set` mode keeps status state synchronized when switching between `Per set` and `Straight sets`. |
| Subjective Wellness (`SessionWellness`) | Moving any of the `5` sliders (`sleep`, `soreness`, `mood`, `stress`, `energy`) snaps strictly to integer `WellnessScore` (`1 | 2 | 3 | 4 | 5`, step `1`). Toggling the Wellness `Switch` off clears or omits `wellness` cleanly without sending partial objects missing `recorded_at`. | Collapsed summary strip renders the mean of the `5` integer scores to `1` decimal (`3.8/5`) when recorded, or omits / displays `—` when unset. Web `Slider` components render without `marks` so adjacent labels never collide. |
| Manual-Only Rest Timer (`RestTimerBar`) | Marking any set `completed`, `failed`, or `skipped` never starts or resets the timer. Only explicit user activation of `Timer` starts, pauses, or updates duration via `@expo/ui` `Slider` in `BottomSheet` (Mobile) or the docked `34 px` strip (Web `< 640 px`). | Keep the timer bar above the active bottom inset so it never obscures `Save`, tab triggers, or the focused numeric input above the keyboard. |
| Reschedule & Offline Draft Persistence (`offline-store.ts` / `offlineQueue.ts`) | `DateTimePicker` (Mobile) and `DatePickerInput` (Web) always emit a valid `YYYY-MM-DD` string matching `Session.date`. | Persist edits to local drafts immediately. Enqueue offline `Save` payloads as fingerprinted `PendingMutation` entries scoped to the active `partition` (`person_pk`/`athlete_pk`) and replay on reconnect without duplicate writes or losing unsaved edits when collapsing an exercise card. |

### 7.3 Landing, Dashboard, and Sessions Hub (Sections 5.1–5.3)

| Area | Input Acceptance Criteria | Output & State Acceptance Criteria |
| :--- | :--- | :--- |
| Landing, About & Onboarding (§5.1) | Trim whitespace from `"Find lifters and coaches"` queries. Validate each `Stepper` step before advancing. | Wrap Web `Target entry` in Mantine `Table.ScrollContainer` (`minWidth={320}`) so columns swipe horizontally at `375 px` without wrapping numbers. Keep Mobile's 4th highlight row clear of the Android home bar (`contentInsetAdjustmentBehavior="automatic"`, `paddingBottom: 32`). Collapse `About` formulas by default (`Accordion` / `Collapsible`). |
| Dashboard (§5.2) | Switching `kg`/`lb` in Mobile `Stack.Toolbar` or toggling `RTS | HELMS` `SegmentedControl` recalculates displayed e1RM and weights immediately. | Prevent Row 1 card stretching (`alignItems: 'start'`). Route `Open Next Session` to the next planned `/session/[date]` (or render `Schedule Session` when none exists). Render `4` evenly spaced `MMM d` ticks across the full `series` length on `Body weight trend`. |
| Sessions Hub (§5.3) | Switching `Agenda | Compact | Month` preserves the active block filter. Submitting Add Session via `BottomSheet` + `DateTimePicker` validates `YYYY-MM-DD`. | Never render `"RPE undefined"` when `session.session_rpe == null` (display `"Planned"` or omit RPE). Expose `+ Add Session` in all `3` views. Keep Mobile `Compact` expanded rows on one non-wrapping horizontal row. Size `Month` day cells to `42 dp` (Mobile) / `44 px` (Web `< 640 px`). |

### 7.4 Analysis, Past Blocks, Maxes, and Custom Metrics (Sections 5.5–5.6)

| Area | Input Acceptance Criteria | Output & State Acceptance Criteria |
| :--- | :--- | :--- |
| Export Menu & View Toggles (§5.5) | Selecting `Excel`, `Markdown`, or `PDF` from the consolidated `Export` `Menu` (Web header or Past Blocks row `•••`) or Mobile `Stack.Toolbar` calls the exact export handler with the matching block ID. | Toggling `Table | Charts` inside `WeeklyData`'s header updates only `WeeklyData` without resetting the active Analysis tab or window filter. Render `Past Blocks` as stacked `Paper` cards below `768 px` (`hiddenFrom="md"`) and as an untruncated table at `>= 768 px` (`TRAINING`, `COMPLETED`, `NOT STARTED` never ellipsis-clip). |
| Charts, Specificity Keys & Alerts (§5.5) | Handle empty, single-point, and multi-week `series` arrays safely in `NativeChart` (`*.ios.tsx` and `*.android.tsx`). | Produce zero division-by-zero or `NaN` coordinates when `series.length < 4`. Render up to `4` evenly spaced `MMM d` X-axis ticks. Plot `CTL`, `ATL`, and `TSB` on one combined chart. Map `16_plus`, `12_to_16`, `8_to_12`, `4_to_8`, and `0_to_4` to `16+ weeks out` through `0–4 weeks out` (with a safe fallback formatter). Format `Alerts` as `Specificity 25% · Target 30–50% · 20 wks out`. Strip duplicate `"Significant deviation: "` prefixes in `peaking-section.tsx` and place daily TSB rows inside `@expo/ui` `Collapsible`. |
| Maxes & Custom Metrics (§5.5–§5.6) | Enforce min, max, and step bounds on every `@expo/ui` `Slider` parameter in `Custom Metrics` and update `PreviewChartPanel` live. | Suppress the inner `Maxes` heading when embedded in `AnalysisPage` (keep it when visited standalone). Color `Big 3 Distribution` with `#6366f1` (Squat), `#3b82f6` (Bench), and `#f97316` (Deadlift) with `1`-decimal labels (`158.8 kg`). Render full-width `Formula Builder` inputs below labels so `Name` never clips. |

### 7.5 Tools, Designer, Glossary, Lift Profiles, Log, Settings, and Assistant (Sections 5.7–5.11)

| Area | Input Acceptance Criteria | Output & State Acceptance Criteria |
| :--- | :--- | :--- |
| Attempts & Plate Calculators (§5.10) | Accept percentage values (`90`, `95.5`, `100`; valid range `> 0` and `<= 120`) in `attempts-tool-view.tsx` and divide by `100` before saving `ProgramMeta.attempt_pct` (`0.90`, `0.955`, `1.00`). | Multiply legacy stored ratios (`<= 1.5`) by `100` on load without double-scaling. Update target weight and plate loadout immediately when clicking Web quick-add chips (`+2.5`, `+5`, `+10`, `Clear`). Render `BAR WEIGHT` `SegmentedControl` with single-line labels (`20 kg`, `15 kg`, `25 kg`, `Custom`). |
| Designer, Templates & Import (§5.7) | Emit valid `BlockTransitionInput.action` values from `Finish & Start Next Block`, `Rename Block`, and `Finish Block` (`MenuView`). Switch between reusable template and dated workout log via `SegmentedControl`. | Never display raw `block-*` partition keys. Render singular labels as `1 week` and `1 day/week` (plural for `!== 1`). Require overflow `MenuView` confirmation for phase deletion. |
| Glossary & Lift Profiles (§5.8) | Emit `squat | bench | deadlift` in exact order from Mobile `LiftProfile` `SegmentedControl`. Bind all `11` technique pickers to their corresponding field keys. | Display an explicit visible label for every technique row. Bind Web `Volume Recovery Tolerance`, `Stimulus Coefficient`, and `e1RM Multiplier` to a single state source with zero duplicate inputs. Render Glossary via virtualized `SectionList` with `Muscle coverage` collapsed by default. |
| Log, Videos, Settings & Access (§5.9, §5.11) | Emit valid `YYYY-MM-DD` from `DateTimePicker`. Pass `label=""` to `NativeSwitch` inside `ToggleRow`. Paginate `VideosPage` and `ProfilePage` at `24` items/page (`1`-indexed, resetting to page `1` when filters change). | Never print duplicate switch labels. Resolve `Linked meets` UUIDs in `Access` and `RelationshipInbox` to competition name and date (falling back to `"Linked meet"`, never raw UUID). Display `display_name` and `@nickname` instead of `"Shared user"`. Resolve every `assistant.scope.*` key in `strings.ts` with zero raw i18n keys rendered. |
