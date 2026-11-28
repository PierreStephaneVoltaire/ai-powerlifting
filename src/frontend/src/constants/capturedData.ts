export interface CapturedDataItem {
  title: string
  description: string
}

export const CAPTURED_DATA_ITEMS: CapturedDataItem[] = [
  {
    title: 'Sessions & planned work',
    description:
      'Planned exercises (sets, reps or rep ranges, target load, RPE target, load source) alongside executed logs (per-set reps, kilograms, RPE, completed/failed/skipped statuses, failure reasons, optional pain log). Also captures session bodyweight, subjective session RPE, notes, and attached lift videos. These are the raw inputs to e1RM, INOL, volume, EWMA ACWR, fatigue index, RPE drift, compliance, and readiness.',
  },
  {
    title: 'Subjective wellness',
    description:
      'A compact 1-5 pre-session capture of sleep, soreness, mood, stress, and energy. Optional and fast to skip; feeds the external readiness score whenever present.',
  },
  {
    title: 'Programs, blocks, phases & notes',
    description:
      'Named training blocks, block-local phases with training intent, week ranges, days per week, and target RPE bands, plus dated block notes and change-log entries. Athletes can mark individual block notes as private log notes so only the Athlete (and their own AI/exports) sees them—never Coaches, Handlers, or public profiles.',
  },
  {
    title: 'Competitions & post-meet reports',
    description:
      'Sanctioned meet directory details (federation, dates, venue, testing and registration status) paired with per-athlete entries: weight class, weigh-in bodyweight, targets, attempt selections, actual results, T-1 week projection snapshots for PRR calibration, competition-day protocols (caffeine sequence, carbs, L-theanine), between-comp plans, and post-meet debriefs (per-attempt outcomes and miss reasons, sleep, travel, warm-up timing, fueling, equipment issues, and attempt-selection grade).',
  },
  {
    title: 'Goals & federations',
    description:
      'Structured athlete goals (hit total, qualify for federation, peak for meet, conservative PR, competition exposure, DOTS or IPF GL targets) with priority, target dates, linked meets, weight classes, and age class—alongside federation directories, membership dates/costs, and qualification standards.',
  },
  {
    title: 'Lift profiles & form videos',
    description:
      'Per-lift (squat, bench, deadlift) technique options, sticking points, primary muscle dominance, volume tolerance, manual e1RM multiplier, AI-tuned stimulus coefficient (with reasoning and confidence), custom INOL thresholds, and optional front, side, and diagonal form videos.',
  },
  {
    title: 'Exercise glossary',
    description:
      'Canonical and custom exercise definitions: category, equipment, primary/secondary/tertiary muscle groups, instructions, 4-dimensional fatigue profiles (axial, neural, peripheral, systemic; generic or personalized), lift-transfer weights to squat/bench/deadlift, and accessory e1RM estimates.',
  },
  {
    title: 'Body metrics, weight log & max history',
    description:
      'Height, arm wingspan, leg length, body-fat range, sex, IPF age class, country/region, a dated bodyweight log, manual/session/competition maxes, and dated max history entries. Limb lengths and proportions give AI evaluations leverage context without forcing rigid assumptions into deterministic formulas.',
  },
  {
    title: 'Diet notes (averages only)',
    description:
      'Windowed daily averages for calories, protein, carbs, fat, sleep hours, water intake, and a consistency flag. Recorded per note window—never per meal or per night—so evaluations can explain bodyweight trends and recovery confounders without micro-tracking burden.',
  },
  {
    title: 'Supplement phases',
    description:
      'Block-scoped supplement protocols by week range, breaking combination products into active compounds and total daily doses alongside dose-range assessments, effectiveness notes, WADA-prohibited flags, and peak-week protocols.',
  },
  {
    title: 'Templates, spreadsheet imports & rankings',
    description:
      'Reusable program templates (phases, sessions, required maxes, lineage back to source blocks or spreadsheets, and AI evaluations), staged Excel workout/program import jobs with glossary resolution and conflict choices, and OpenPowerlifting comparative rankings.',
  },
  {
    title: 'Profiles, roles & sharing (grants)',
    description:
      'Person roles (Athlete, Coach, Handler), public profile fields (handle, display name, avatar, bio, federations, approved profile tags), per-domain publication settings controlling what is publicly readable, competition-tied Coach and Handler grants, peer read grants, and private favorites.',
  },
  {
    title: 'AI assistant & audit history',
    description:
      'In-app and Discord assistant conversation history, approval-gated change proposals with structured diffs, and an append-only commit audit trail. The assistant never mutates training records without explicit user approval.',
  },
]
