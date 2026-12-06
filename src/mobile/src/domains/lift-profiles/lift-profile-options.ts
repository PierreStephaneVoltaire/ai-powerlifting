export interface LiftProfileOptionChoice {
  value: string
  label: string
}

export interface LiftProfileFieldDefinition {
  key: string
  label: string
  options: LiftProfileOptionChoice[]
  legacy?: Record<string, string | null>
  locked?: { when: Record<string, string>; value: string }
}

export type LiftProfileDiscipline = 'bench' | 'squat' | 'deadlift'

export const LIFT_PROFILE_DISCIPLINES: LiftProfileDiscipline[] = ['bench', 'squat', 'deadlift']

export const VOLUME_TOLERANCE_OPTIONS: LiftProfileOptionChoice[] = [
  { value: "low", label: "Low" },
  { value: "moderate", label: "Moderate" },
  { value: "high", label: "High" },
]

const benchFields: LiftProfileFieldDefinition[] = [
  { key: "grip_width", label: "Grip width", options: [
    { value: "close", label: "Close (inside rings)" },
    { value: "medium", label: "Medium" },
    { value: "wide", label: "Wide" },
    { value: "max_legal", label: "Max legal (index on ring)" },
  ], },
  { key: "bar_in_hand", label: "Bar in hand", options: [
    { value: "low_palm_thumb_wrapped", label: "Low in palm, thumb wrapped" },
    { value: "over_forearm_thumbless", label: "Over forearm, thumbless" },
    { value: "high_toward_fingers", label: "High toward fingers" },
  ], },
  { key: "touch_point", label: "Touch point", options: [
    { value: "upper_chest", label: "Upper chest" },
    { value: "mid_chest", label: "Mid chest" },
    { value: "lower_chest", label: "Lower chest" },
    { value: "below_chest", label: "Below chest (ribs)" },
  ], },
  { key: "arch", label: "Arch", options: [
    { value: "flat", label: "Flat" },
    { value: "minimal", label: "Minimal" },
    { value: "moderate", label: "Moderate" },
    { value: "max", label: "Max" },
  ], },
  { key: "elbows_descent", label: "Elbows on descent", options: [
    { value: "tucked", label: "Tucked" },
    { value: "45_degrees", label: "~45\u00b0" },
    { value: "flared", label: "Flared" },
  ], },
  { key: "feet", label: "Feet", options: [
    { value: "heels_down", label: "Heels down" },
    { value: "heels_up", label: "Heels up" },
  ], },
  { key: "leg_drive", label: "Leg drive", options: [
    { value: "none", label: "None" },
    { value: "constant", label: "Constant" },
    { value: "timed", label: "Timed with the press" },
  ], },
  { key: "descent_speed", label: "Descent speed", options: [
    { value: "fast", label: "Fast" },
    { value: "controlled", label: "Controlled" },
    { value: "slow", label: "Slow" },
  ], },
  { key: "at_chest", label: "At chest", options: [
    { value: "sink", label: "Sink" },
    { value: "float", label: "Float" },
  ], },
  { key: "bar_path", label: "Bar path", options: [
    { value: "straight", label: "Straight up" },
    { value: "j_curve", label: "J-curve back toward face" },
  ], },
  { key: "sticking_point", label: "Sticking point", options: [
    { value: "off_chest", label: "Off chest" },
    { value: "few_inches_up", label: "A few inches up" },
    { value: "mid_range", label: "Mid-range" },
    { value: "lockout", label: "Lockout" },
  ], },
  { key: "dominant_muscle", label: "Dominant muscle", options: [
    { value: "chest", label: "Chest" },
    { value: "balanced", label: "Balanced" },
    { value: "triceps", label: "Triceps" },
  ], },
  { key: "weekly_frequency", label: "Days a week you recover from", options: [
    { value: "1", label: "1 day a week" },
    { value: "2", label: "2 days a week" },
    { value: "3_4", label: "3 to 4 days a week" },
    { value: "5_plus", label: "5 or more days a week" },
  ], },
  { key: "rep_range", label: "Rep range you recover from", options: [
    { value: "low", label: "1 to 3 reps only" },
    { value: "mid", label: "Up to 6 reps" },
    { value: "high", label: "6 or more reps" },
  ], },
]
const squatFields: LiftProfileFieldDefinition[] = [
  { key: "bar_position", label: "Bar position", options: [
    { value: "high", label: "High" },
    { value: "low", label: "Low" },
  ], },
  { key: "hand_width", label: "Hand width", options: [
    { value: "narrow", label: "Narrow (hands near shoulders)" },
    { value: "medium", label: "Medium" },
    { value: "wide", label: "Wide" },
  ], },
  { key: "stance", label: "Stance", options: [
    { value: "hip_width", label: "Hip width" },
    { value: "slightly_inside_shoulder", label: "Slightly inside shoulder width" },
    { value: "shoulder_width", label: "Shoulder width" },
    { value: "slightly_outside_shoulder", label: "Slightly outside shoulder width" },
    { value: "wide", label: "Wide (well outside shoulders)" },
  ], legacy: {"narrow": null}, },
  { key: "toe_angle", label: "Toe angle", options: [
    { value: "forward", label: "Forward (0 to 10 degrees)" },
    { value: "slight_out", label: "Slightly out (10 to 30 degrees)" },
    { value: "wide_out", label: "Wide out (over 30 degrees)" },
  ], },
  { key: "torso_angle", label: "Torso angle", options: [
    { value: "upright", label: "Upright (chest stays up)" },
    { value: "moderate_lean", label: "Moderate forward lean" },
    { value: "pronounced_lean", label: "Pronounced forward lean (hip hinge)" },
  ], },
  { key: "dominant_muscle", label: "Dominant muscle", options: [
    { value: "quads", label: "Quads" },
    { value: "balanced", label: "Balanced" },
    { value: "posterior_chain", label: "Posterior chain (glutes, hamstrings, back)" },
  ], },
  { key: "descent", label: "Descent", options: [
    { value: "controlled_no_bounce", label: "Controlled, no bounce" },
    { value: "controlled_bounce", label: "Controlled, bounce" },
    { value: "controlled_accelerate", label: "Controlled, then accelerate into the hole" },
    { value: "dive_bomb", label: "Dive bomb" },
  ], },
  { key: "knee_gear", label: "Knee gear", options: [
    { value: "none", label: "None" },
    { value: "soft_sleeves", label: "Soft sleeves" },
    { value: "stiff_sleeves", label: "Stiff sleeves" },
    { value: "wraps", label: "Wraps" },
  ], },
  { key: "sticking_point", label: "Sticking point", options: [
    { value: "out_of_hole", label: "Out of the hole" },
    { value: "mid_range", label: "Mid-range" },
    { value: "near_lockout", label: "Near lockout" },
  ], },
  { key: "weekly_frequency", label: "Days a week you recover from", options: [
    { value: "1", label: "1 day a week" },
    { value: "2", label: "2 days a week" },
    { value: "3_4", label: "3 to 4 days a week" },
    { value: "5_plus", label: "5 or more days a week" },
  ], },
  { key: "rep_range", label: "Rep range you recover from", options: [
    { value: "low", label: "1 to 3 reps only" },
    { value: "mid", label: "Up to 6 reps" },
    { value: "high", label: "6 or more reps" },
  ], },
]

const deadliftFields: LiftProfileFieldDefinition[] = [
  { key: "stance", label: "Stance", options: [
    { value: "feet_together", label: "Feet together" },
    { value: "hip_width", label: "Hip width" },
    { value: "slightly_inside_shoulder", label: "Slightly inside shoulder width" },
    { value: "shoulder_width", label: "Shoulder width" },
    { value: "semi_sumo", label: "Semi-sumo" },
    { value: "sumo", label: "Sumo" },
  ], legacy: {"conventional_hip_width": "hip_width", "conventional_narrow": null}, },
  { key: "toe_angle", label: "Toe angle", options: [
    { value: "forward", label: "Forward (0 to 10 degrees)" },
    { value: "slight_out", label: "Slightly out (10 to 30 degrees)" },
    { value: "wide_out", label: "Wide out (over 30 degrees)" },
  ], },
  { key: "grip", label: "Grip", options: [
    { value: "double_overhand", label: "Double overhand" },
    { value: "mixed", label: "Mixed" },
    { value: "hook", label: "Hook" },
    { value: "straps", label: "Straps" },
  ], },
  { key: "start", label: "Start", options: [
    { value: "dynamic", label: "Dynamic (drop hips and pull)" },
    { value: "static_no_wedge", label: "Static, no wedge" },
    { value: "static_full_wedge", label: "Static, full wedge (slack pulled, hips set)" },
  ], legacy: {"static_wedge": "static_full_wedge"}, },
  { key: "hip_height", label: "Hip height", options: [
    { value: "low", label: "Low (thighs near parallel, squat-like)" },
    { value: "mid", label: "Mid" },
    { value: "high", label: "High (hips well above knees)" },
    { value: "near_stiff_leg", label: "Near stiff-leg (knees barely bent)" },
  ], locked: { when: {"stance": "sumo"}, value: "low" }, },
  { key: "dominant_muscle", label: "Dominant muscle", options: [
    { value: "legs", label: "Legs (quads)" },
    { value: "balanced", label: "Balanced" },
    { value: "back", label: "Back (erectors, upper back)" },
    { value: "hamstrings", label: "Hamstrings" },
  ], },
  { key: "sticking_point", label: "Sticking point", options: [
    { value: "off_floor", label: "Off the floor" },
    { value: "below_knee", label: "Below knee" },
    { value: "at_knee", label: "At knee" },
    { value: "lockout", label: "Lockout" },
  ], },
  { key: "weekly_frequency", label: "Days a week you recover from", options: [
    { value: "1", label: "1 day a week" },
    { value: "2", label: "2 days a week" },
    { value: "3_4", label: "3 to 4 days a week" },
    { value: "5_plus", label: "5 or more days a week" },
  ], },
  { key: "rep_range", label: "Rep range you recover from", options: [
    { value: "low", label: "1 to 3 reps only" },
    { value: "mid", label: "Up to 6 reps" },
    { value: "high", label: "6 or more reps" },
  ], },
]

export const LIFT_PROFILE_FIELDS: Record<LiftProfileDiscipline, LiftProfileFieldDefinition[]> = {
  bench: benchFields,
  squat: squatFields,
  deadlift: deadliftFields,
}
