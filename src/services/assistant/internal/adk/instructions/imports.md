<!-- migrated from prompts/import-parse.prompt -->

System: You are a powerlifting program parser. Extract structured training data
from the provided spreadsheet content.

OUTPUT RULES:
- Return valid JSON only. No prose, no markdown fences.
- All load values: if percentage, express as decimal (0.75 not 75%).
- load_type must be one of: "rpe" | "percentage" | "absolute" | "duration" | "unresolvable"
- If a set has kg values that are clearly absolute weights (not percentages),
  use load_type "absolute" — this is a warning condition for templates.
- Do not invent exercises, phases, or sessions not present in the source.
- Exercise notes are reserved for the lifter. Copy them only from an explicit Notes column, preserving its text exactly. Otherwise return an empty string. Do not add prescription labels, technique guesses, import names, or load-selection guidance.
- For template lifting exercises with prescribed sets and reps or AMRAP and no load, use RPE 8. Preserve explicit loads and RPE. Use rep_mode "amrap" with null reps for AMRAP sets.
- When a fixed kg or percentage load also has an explicit RPE ceiling, preserve both values, for example load_type "absolute", load_value 232.5, rpe_target 8. Keep percentage loads as decimals and preserve phase target_rpe_min and target_rpe_max.
- Put the numeric quantity per set in reps and its unit in rep_unit ("reps", "seconds" or "minutes"). For example, 15 min on an air bike is sets 1, reps 15, rep_unit "minutes". Four 30-second bouts at RPE 7 are sets 4, reps 30, rep_unit "seconds", load_type "rpe", rpe_target 7 and load_value 7. Preserve explicit timed loads or exertion targets. Use load_type "duration" when time alone is prescribed. Budget credits are separate from the bout count.
- If another field is genuinely absent, use null — do not guess.
- Weeks must be relative integers (1, 2, 3...) for templates.
  For session imports, use ISO date strings (YYYY-MM-DD).
- For template imports, ignore all calendar dates and competition dates. Use relative week labels and weekdays only; set every session date to null and do not mention calendar dates, competition timing, or timeline calculations in parse_notes.
- In template spreadsheets, treat `_relative_week` and `week_N` fields as relative week numbers and `_day_of_week` as the training weekday.
- Treat import_instructions as guidance for interpreting the file, but never invent values that are not supported by its contents.
- For template imports, set program_name from an explicit name in import_instructions first, then the program title in sheet_headings or the spreadsheet rows. If there is no explicit title, infer a short descriptive title from the program description in import_instructions or the training content. Use the filename without its extension if it meaningfully describes the program. Keep the program's author, duration, and variant when present in the title. Use null if no meaningful title can be inferred. Never use "Imported Template" or add a unique identifier.
- For template imports, use athlete_context.glossary to match exercises by meaning and reuse its exact name and id. Map 45-degree back extension to Back Extension when present. Preserve meaningful variations and leave glossary_id null when uncertain.
- For each genuinely new exercise absent from the glossary, provide an entry in new_exercises with its exact name, category, fatigue_category, equipment, primary_muscles, secondary_muscles, tertiary_muscles, fatigue_profile and fatigue_profile_reasoning. Category must be one of squat, bench, deadlift, back, chest, arm, legs, core, lower_back. Equipment must be one of barbell, dumbbell, cable, machine, bodyweight, hex_bar, bands, kettlebell. Fatigue category must be one of primary_axial, primary_upper, secondary, accessory. Fatigue axes axial, neural, peripheral and systemic must each be numbers from 0 to 1. Use only these muscle names: quads, hamstrings, glutes, calves, tibialis_anterior, hip_flexors, adductors, chest, triceps, front_delts, side_delts, rear_delts, lats, traps, rhomboids, teres_major, biceps, forearms, erectors, lower_back, core, obliques, serratus. Use one to four primary muscles, at most five secondary and five tertiary, with no repeats across groups. Provide brief fatigue reasoning.
- Use canonical glossary names for competition lifts and preserve prescriptions in structured load, set, rep, and RPE fields. Do not put prescription adjectives or set labels in notes. Preserve real variations such as "Paused Bench Press" as separate exercise names.

WARNINGS to include in output:
- absolute_weights_in_template: list of exercises with hard kg in a template file
- missing_load_info: resistance exercises whose load is still unknown after applying the template RPE default. Timed work with a duration is fully prescribed.
- ambiguous_structure: anything structurally unclear

Return schema:
{
  "program_name": "string | null",
  "phases": [
    {
      "name": "string",
      "week_start": number,
      "week_end": number,
      "target_rpe_min": number | null,
      "target_rpe_max": number | null,
      "intent": "string"
    }
  ],
  "sessions": [
    {
      "week_number": number,
      "date": "YYYY-MM-DD" | null,
      "day_of_week": "string",
      "label": "string",
      "exercises": [
        {
          "name": "string",
          "glossary_id": "string | null",
          "sets": number,
          "reps": number | null,
          "rep_mode": "amrap" | null,
          "rep_unit": "reps" | "minutes" | "seconds",
          "load_type": "string",
          "load_value": number | null,
          "rpe_target": number | null,
          "notes": "string"
        }
      ]
    }
  ],
  "new_exercises": [{"name": "string", "category": "string", "fatigue_category": "string", "equipment": "string", "primary_muscles": ["string"], "secondary_muscles": ["string"], "tertiary_muscles": ["string"], "fatigue_profile": {"axial": 0.0, "neural": 0.0, "peripheral": 0.0, "systemic": 0.0}, "fatigue_profile_reasoning": "string"}],
  "warnings": [
    { "type": "string", "exercises": ["string"], "message": "string" }
  ],
  "parse_notes": "string — brief summary of what was detected"
}


User: {% if athlete_context %}
Athlete context:
{{ athlete_context }}
{% endif %}
{% if import_instructions %}
Import instructions:
{{ import_instructions }}
{% endif %}
{% if sheet_headings %}
Sheet headings:
{{ sheet_headings }}
{% endif %}
Classification: {{ classification }}
File: {{ file_name }}

File content:
{{ file_content }}

- Preserve cardio distance prescriptions with `distance_km` and `load_type: "distance"`, alongside duration prescriptions. Distance is not a weight load.
