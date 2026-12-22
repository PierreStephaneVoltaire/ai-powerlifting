package apply

import (
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"powerlifting/templates/internal/payload"
)

func TestConcretizeHandlesJSONNumbers(t *testing.T) {
	template := map[string]any{"sessions": []any{map[string]any{"week_number": json.Number("2"), "day_index": json.Number("2"), "exercises": []any{map[string]any{"name": "Squat", "glossary_id": "squat", "sets": json.Number("3"), "reps": json.Number("5"), "load_type": "percentage", "load_value": json.Number("0.75")}}}}}
	maxes := map[string]any{"squat": json.Number("200")}
	if missing := Missing(template, maxes, nil); len(missing) != 0 {
		t.Fatalf("missing %#v", missing)
	}
	sessions, err := Concretize(template, maxes, nil, time.Date(2026, 11, 23, 0, 0, 0, 0, time.UTC), "Monday")
	if err != nil {
		t.Fatal(err)
	}
	if sessions[0]["date"] != "2026-12-01" || sessions[0]["planned_exercises"].([]map[string]any)[0]["kg"] != 150.0 {
		t.Fatalf("sessions %#v", sessions)
	}
}

func TestConcretizeAndMissingMaxes(t *testing.T) {
	template := map[string]any{"sessions": []any{map[string]any{"week_number": 1, "day_of_week": "Tuesday", "exercises": []any{map[string]any{"name": "Squat", "glossary_id": "squat", "sets": 3, "reps": 5, "load_type": "percentage", "load_value": 0.8}}}}}
	if got := Missing(template, nil, nil); !reflect.DeepEqual(got, []string{"squat"}) {
		t.Fatalf("missing = %#v", got)
	}
	maxes := map[string]any{"squat": 200.0}
	if got := Missing(template, maxes, nil); len(got) != 0 {
		t.Fatalf("missing = %#v", got)
	}
	sessions, err := Concretize(template, maxes, nil, time.Date(2026, 11, 23, 0, 0, 0, 0, time.UTC), "Monday")
	if err != nil {
		t.Fatal(err)
	}
	if len(sessions) != 1 || sessions[0]["date"] != "2026-11-24" {
		t.Fatalf("sessions = %#v", sessions)
	}
	ex := sessions[0]["planned_exercises"].([]map[string]any)[0]
	if ex["kg"] != 160.0 {
		t.Fatalf("exercise = %#v", ex)
	}
}
func TestConcretizeTimedRPEAndRoundEven(t *testing.T) {
	template := map[string]any{"sessions": []any{map[string]any{"day_of_week": "Monday", "exercises": []any{map[string]any{"name": "Bike", "sets": 1, "reps": 90, "rep_unit": "seconds", "load_type": "rpe", "load_value": 7}}}}}
	sessions, err := Concretize(template, nil, nil, time.Date(2026, 11, 23, 0, 0, 0, 0, time.UTC), "Monday")
	if err != nil {
		t.Fatal(err)
	}
	ex := sessions[0]["planned_exercises"].([]map[string]any)[0]
	if ex["kg"] != nil || ex["rpe_target"] != float64(7) || ex["rep_unit"] != "seconds" {
		t.Fatalf("exercise = %#v", ex)
	}
}

func TestMissingRejectsEmptyExerciseEstimate(t *testing.T) {
	template := map[string]any{"sessions": []any{map[string]any{"exercises": []any{map[string]any{"glossary_id": "row", "load_type": "percentage"}}}}}
	glossary := []map[string]any{{"id": "row", "e1rm_estimate": map[string]any{}}}
	if got := Missing(template, nil, glossary); !reflect.DeepEqual(got, []string{"row"}) {
		t.Fatalf("missing = %#v", got)
	}
	glossary[0]["e1rm_estimate"] = map[string]any{"value_kg": 100}
	if got := Missing(template, nil, glossary); len(got) != 0 {
		t.Fatalf("missing = %#v", got)
	}
}

func TestConcretizeRespectsExplicitZeroMax(t *testing.T) {
	template := map[string]any{"sessions": []any{map[string]any{"day_of_week": "Monday", "exercises": []any{map[string]any{"name": "Squat", "glossary_id": "squat", "sets": 3, "reps": 5, "load_type": "rpe", "load_value": 8}}}}}
	glossary := []map[string]any{{"id": "squat", "e1rm_estimate": map[string]any{"value_kg": 200}}}
	start := time.Date(2026, 11, 23, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name     string
		maxes    map[string]any
		wantLoad bool
	}{{"explicit zero", map[string]any{"squat": 0}, false}, {"no max", nil, true}} {
		t.Run(tc.name, func(t *testing.T) {
			sessions, err := Concretize(template, tc.maxes, glossary, start, "Monday")
			if err != nil {
				t.Fatal(err)
			}
			exercise := sessions[0]["planned_exercises"].([]map[string]any)[0]
			if (exercise["kg"] != nil) != tc.wantLoad {
				t.Fatalf("exercise = %#v", exercise)
			}
		})
	}
}

func TestAlternativesConcretizeAndRoundTrip(t *testing.T) {
	input := map[string]any{"sessions": []any{map[string]any{
		"day_of_week": "Monday", "coach_notes": "Day cue", "session_notes": "Do not carry forward",
		"exercises": []any{map[string]any{
			"name": "Squat", "glossary_id": "squat", "load_type": "percentage", "load_value": 0.8,
			"notes": "Existing exercise note", "coach_notes": "Brace",
			"alternatives": []any{
				map[string]any{"name": "Box squat", "glossary_id": "box", "load_type": "percentage", "load_value": 0.7},
				map[string]any{"name": "Pause squat", "glossary_id": "pause", "load_type": "percentage", "load_value": 0.65},
			},
		}},
		"alternatives": []any{map[string]any{
			"id": "travel", "label": "Travel day", "coach_notes": "No rack needed",
			"exercises": []any{
				map[string]any{"name": "Row", "glossary_id": "row", "reps": 5, "load_type": "rpe", "load_value": 8},
				map[string]any{"name": "Timed hold", "reps": 30, "rep_unit": "seconds", "load_type": "absolute", "load_value": 20},
				map[string]any{"name": "AMRAP push-up", "rep_mode": "amrap", "load_type": "rpe", "rpe_target": 7},
			},
		}},
	}}}
	prepared, err := payload.Prepare(input, true)
	if err != nil {
		t.Fatal(err)
	}
	start := time.Date(2026, 11, 23, 0, 0, 0, 0, time.UTC)
	maxes := map[string]any{"squat": 200}
	glossary := []map[string]any{
		{"id": "box", "e1rm_estimate": map[string]any{"value_kg": 150}},
		{"id": "row", "e1rm_estimate": map[string]any{"value_kg": 100}},
	}
	if got := Missing(prepared, nil, glossary); !reflect.DeepEqual(got, []string{"squat"}) {
		t.Fatalf("missing = %v", got)
	}
	sessions, err := Concretize(prepared, maxes, glossary, start, "Monday")
	if err != nil {
		t.Fatal(err)
	}
	day := sessions[0]
	primary := maps(day["planned_exercises"])[0]
	if day["coach_notes"] != "Day cue" || day["session_notes"] != "" ||
		primary["coach_notes"] != "Brace" || primary["notes"] != "Existing exercise note" || primary["kg"] != 160.0 {
		t.Fatalf("bad primary plan: %v", day)
	}
	substitutes := maps(primary["alternatives"])
	if substitutes[0]["kg"] != 105.0 || substitutes[1]["kg"] != nil || substitutes[1]["load_source"] != "unresolvable" {
		t.Fatalf("bad substitute loads: %v", substitutes)
	}
	alternate := maps(day["alternatives"])[0]
	if alternate["id"] != "travel" || alternate["label"] != "Travel day" || alternate["coach_notes"] != "No rack needed" || alternate["exercises"] != nil {
		t.Fatalf("bad alternate session shape: %v", alternate)
	}
	plans := maps(alternate["planned_exercises"])
	if plans[0]["kg"] != 80.0 || plans[0]["load_source"] != "rpe_estimate" || plans[1]["rep_unit"] != "seconds" ||
		plans[1]["kg"] != 20.0 || plans[2]["rep_mode"] != "amrap" || plans[2]["rpe_target"] != 7.0 {
		t.Fatalf("bad alternate exercise prescriptions: %v", plans)
	}
	delete(plans[0], "load_type")
	delete(plans[0], "load_value")
	converted, err := Convert(map[string]any{"sessions": sessions}, nil)
	if err != nil {
		t.Fatal(err)
	}
	convertedAlt := maps(maps(converted["sessions"])[0]["alternatives"])[0]
	convertedRow := maps(convertedAlt["exercises"])[0]
	if convertedAlt["planned_exercises"] != nil || convertedRow["kg"] != nil ||
		convertedRow["load_type"] != "rpe" || convertedRow["load_value"] != 8.0 {
		t.Fatalf("bad converted alternate plan: %v", convertedAlt)
	}
	again, err := payload.Prepare(converted, true)
	if err != nil {
		t.Fatal(err)
	}
	maxes["pause"] = 200
	reapplied, err := Concretize(again, maxes, glossary, start, "Monday")
	if err != nil {
		t.Fatal(err)
	}
	plans[0]["load_type"], plans[0]["load_value"] = "rpe", 8.0
	if !reflect.DeepEqual(reapplied[0]["alternatives"], day["alternatives"]) {
		t.Fatalf("alternate session did not round trip: %v", reapplied)
	}
	restored := maps(maps(reapplied[0]["planned_exercises"])[0]["alternatives"])[1]
	if restored["kg"] != 130.0 || restored["load_source"] != "percentage" {
		t.Fatalf("prescription did not survive missing max: %v", restored)
	}
}
