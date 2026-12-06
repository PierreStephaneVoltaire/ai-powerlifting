export interface AboutContentItem {
  title: string
  body: string
}

export const ABOUT_WHAT_THIS_IS =
  'A personal performance portal focused on one question: will the current block put the athlete on the platform ready to hit a planned total? It ingests planned and logged sessions (sets, reps, kilograms, RPE, failed sets), per-session bodyweight, pre-session wellness, competition attempts and results, per-lift style profiles, and athlete body metrics. From those, it computes e1RM trajectories, DOTS progression, fatigue dimensions, Banister form, weekly monotony/strain, decoupling, projection calibration, volume landmarks, specificity bands, taper quality, readiness, and attempt selection for the upcoming meet.'

export const ABOUT_SIGNAL_OVER_FRICTION =
  'Per-meal macros, per-night sleep scores, continuous heart rate, and minute-level HRV are intentionally not required. The portal tracks averages and periodic snapshots (bodyweight per session, diet notes, RPE) because the signal in daily micro-tracking rarely justifies the logging burden for a working athlete.'

export const ABOUT_HOW_BUILT_INTRO = 'The analysis runs in two layers:'

export const ABOUT_HOW_BUILT_LAYERS: AboutContentItem[] = [
  {
    title: 'Statistical engine.',
    body:
      'Performance math: e1RM, DOTS, INOL, EWMA ACWR, current fatigue state, Theil-Sen progression with fit quality, diminishing-returns projection, PRR calibration, volume landmarks, specificity bands, attempt selection, and split readiness.',
  },
  {
    title: 'AI reasoning layer.',
    body:
      'Seven focused entry points: fatigue-profile estimation; lift-profile review, rewrite, and stimulus estimation; accessory-to-lift correlation analysis; block-level program evaluation; accessory e1RM estimates; template evaluation; and spreadsheet import. Each is fed the relevant subset of the program and athlete data — nothing else.',
  },
]

export const ABOUT_METHODOLOGY =
  'Every number surfaced in the portal comes from one of the formulas below. They fall into five families: scoring (DOTS, estimated 1RM), progression (Theil-Sen regression on effective weeks, diminishing-returns projection, fit quality), stress (phase-adjusted INOL, EWMA ACWR, current fatigue state, RPE drift), quality (specificity ratio, relative-intensity distribution, compliance), and peaking (Banister fitness-fatigue, monotony/strain, decoupling, taper quality, attempt selection, readiness score).'

export const ABOUT_THRESHOLDS_NOTE =
  'The selected week filter narrows window summaries such as exercise stats, INOL, RI distribution, and specificity. Current fatigue state, ACWR, Banister, readiness, and alerts use full history up to the selected end date. Monotony uses a denominator floor and display cap, Banister projections use normalized future load, specificity prefers primary-goal competitions, and readiness is split into training, external, and overall scores.'

export const ABOUT_LIMITATIONS_INTRO =
  'The portal is honest about what it does not measure. The list below is the current set of known blind spots — not a claim that any of them are unimportant.'

export const ABOUT_LIMITATIONS: AboutContentItem[] = [
  {
    title: 'Chronobiology',
    body:
      'Training typically happens in the evening; meets typically run in the morning. The model does not adjust e1RM or readiness for time-of-day performance differences or for meet-flight timing.',
  },
  {
    title: 'Supplementation',
    body:
      'Supplement stacks and doses are stored and summarized for program evaluation, but they are still too coarse to drive mathematical formulas. The planned Examine.com integration will map each item to its evidence base before exposing it to the models.',
  },
  {
    title: 'Diet and sleep granularity',
    body:
      'Calories, macros, sleep, and water are tracked as averages per note window — never per meal or per night — because that level of logging is untenable in real training. Future Examine.com-backed reasoning will interpret these averages against progress and fatigue signals.',
  },
  {
    title: 'Biometric precision',
    body:
      'While we capture limb lengths, this data is currently NOT accounted for in the rigid fatigue profile formulas. It is passed to the AI as context, meaning fatigue index values lack this granularity, and its existence during evaluations is at the discretion of the AI reasoning layer.',
  },
  {
    title: 'No video analysis',
    body:
      'Bar path, rep consistency, and technical regressions are not captured. Velocity loss is inferred indirectly from RPE and failed-set patterns. Computer vision is out of scope for cost and complexity reasons.',
  },
  {
    title: 'Single-athlete scope',
    body:
      'Every calibration, phase definition, and attempt-selection default is tuned for one athlete. Population-level normalization (age, sex-curves, federation norms) is a separate roadmap item, not a current feature.',
  },
]

export const ABOUT_ROADMAP: AboutContentItem[] = [
  {
    title: 'Excel workout import',
    body:
      'Upload a filled training log (Excel) and get the same statistical and AI analysis the portal runs on natively-entered data. Targets athletes who track in spreadsheets and don\'t want to re-enter history to get access to the analytics.',
  },
  {
    title: 'Excel program import',
    body:
      'Upload a program spreadsheet (phases, session templates, per-day exercises) to set up a new block without manual entry. Pairs with the workout import so a full block can be set up and filled in one pass.',
  },
  {
    title: 'Examine.com supplements',
    body:
      'Evidence-backed supplement reasoning. Map each logged supplement against Examine.com\'s research base, then let the AI tools factor the substantiated effects (on fatigue, recovery, or progress) into their interpretation instead of inferring from raw names.',
  },
  {
    title: 'Examine.com nutrition',
    body:
      'Evidence-backed macro / sleep / water reasoning. Same approach as supplements — use published research to translate average calorie, macro, sleep, and water trends into concrete effects on progress and fatigue, rather than leaving them to guesswork.',
  },
  {
    title: 'OpenPowerlifting',
    body:
      'Comparative benchmarking. Score readiness and projected totals against regional, national, and global populations over recent years, filtered by federation, weight class, age, and sex.',
  },
  {
    title: 'Demographics',
    body:
      'Age and sex normalization. Adjust e1RM and DOTS trajectories against age-graded performance curves and sex-specific recovery profiles, so year-over-year comparisons don\'t reward or penalize aging.',
  },
  {
    title: 'In-session adjustments',
    body:
      'Mid-session corrections. Suggest load or set changes during a session based on acute fatigue, failed sets, or injury flags — rather than waiting until the next block evaluation to react.',
  },
]

export const ABOUT_DATA_INTRO =
  'Everything below is either a direct input to a formula, a direct input to an AI reasoning tool, or context that changes how an output is interpreted. Fields the athlete would have to log obsessively to keep fresh are deliberately kept out.'

export const ABOUT_DATA_ITEMS: AboutContentItem[] = [
  {
    title: 'Sessions & planned work',
    body:
      'Planned exercises (sets, reps or rep ranges, target load, RPE target, load source) alongside executed logs (per-set reps, kilograms, RPE, completed/failed/skipped statuses, failure reasons, optional pain log). Also captures session bodyweight, subjective session RPE, notes, and attached lift videos.',
  },
  {
    title: 'Subjective wellness',
    body:
      'A compact 1-5 pre-session capture of sleep, soreness, mood, stress, and energy. Optional and fast to skip; feeds the external readiness score whenever present.',
  },
  {
    title: 'Programs, blocks, phases & notes',
    body:
      'Named training blocks, block-local phases with training intent, week ranges, days per week, and target RPE bands, plus dated block notes and change-log entries. Individual block notes can be private so only the Athlete (and their own AI/exports) sees them — never Coaches, Handlers, or public profiles.',
  },
  {
    title: 'Competitions & post-meet reports',
    body:
      'Sanctioned meet directory details (federation, dates, venue, testing and registration status) paired with per-athlete entries: weight class, weigh-in bodyweight, targets, attempt selections, actual results, T-1 week projection snapshots for PRR calibration, competition-day protocols, between-comp plans, and post-meet debriefs (per-attempt outcomes and miss reasons, sleep, travel, warm-up timing, fueling, equipment issues, and attempt-selection grade).',
  },
  {
    title: 'Goals & federations',
    body:
      'Structured athlete goals (hit total, qualify for federation, peak for meet, conservative PR, competition exposure, DOTS or IPF GL targets) with priority, target dates, linked meets, weight classes, and age class — alongside federation directories, membership dates/costs, and qualification standards.',
  },
  {
    title: 'Lift profiles & form videos',
    body:
      'Per-lift (squat, bench, deadlift) technique options, sticking points, primary muscle dominance, volume tolerance, manual e1RM multiplier, AI-tuned stimulus coefficient (with reasoning and confidence), custom INOL thresholds, and optional front, side, and diagonal form videos.',
  },
  {
    title: 'Exercise glossary',
    body:
      'Canonical and custom exercise definitions: category, equipment, primary/secondary/tertiary muscle groups, instructions, 4-dimensional fatigue profiles (axial, neural, peripheral, systemic; generic or personalized), lift-transfer weights to squat/bench/deadlift, and accessory e1RM estimates.',
  },
  {
    title: 'Body metrics, weight log & max history',
    body:
      'Height, arm wingspan, leg length, body-fat range, sex, IPF age class, country/region, a dated bodyweight log, manual/session/competition maxes, and dated max history entries. Limb lengths and proportions give AI evaluations leverage context without forcing rigid assumptions into the math formulas.',
  },
  {
    title: 'Diet notes (averages only)',
    body:
      'Windowed daily averages for calories, protein, carbs, fat, sleep hours, water intake, and a consistency flag. Recorded per note window — never per meal or per night — so evaluations can explain bodyweight trends and recovery confounders without micro-tracking burden.',
  },
  {
    title: 'Supplement phases',
    body:
      'Block-scoped supplement protocols by week range, breaking combination products into active compounds and total daily doses alongside dose-range assessments, effectiveness notes, WADA-prohibited flags, and peak-week protocols.',
  },
  {
    title: 'Templates, spreadsheet imports & rankings',
    body:
      'Reusable program templates (phases, sessions, required maxes, lineage back to source blocks or spreadsheets, and AI evaluations), staged Excel workout/program import jobs with glossary resolution and conflict choices, and OpenPowerlifting comparative rankings.',
  },
  {
    title: 'Profiles, roles & sharing',
    body:
      'Person roles (Athlete, Coach, Handler), public profile fields (handle, display name, avatar, bio, federations, approved profile tags), per-section publication settings controlling what is publicly readable, competition-tied Coach and Handler access, teammate view access, and private favorites.',
  },
  {
    title: 'AI assistant & change history',
    body:
      'In-app and Discord assistant conversation history, reviewable change previews, and a saved history of applied edits. The assistant never changes training records without explicit user approval.',
  },
]

export const ABOUT_FOOTER =
  'Developed for statistical analysis of peaking programs. Data is strictly used for performance modeling and visualization.'