package payload

import (
	"reflect"
	"testing"
)

func TestPrepareCreatesIndependentNormalizedTemplate(t *testing.T) {
	original := map[string]any{"sessions": []any{
		map[string]any{"week_number": 2, "day_of_week": "Thursday", "exercises": []any{
			map[string]any{"name": "Squat", "glossary_id": "g2", "load_type": "PERCENTAGE", "load_value": 80},
			map[string]any{"name": "Missing", "load_type": "invalid"},
		}},
		map[string]any{"week_number": 2, "day_index": 2, "exercises": []any{map[string]any{"glossary_id": "g1", "load_type": "rpe"}}},
	}}
	got, err := Prepare(original, true)
	if err != nil {
		t.Fatal(err)
	}
	meta := got["meta"].(map[string]any)
	if meta["estimated_weeks"] != 2 || meta["days_per_week"] != 2 || meta["name"] != "Imported Template" {
		t.Fatalf("unexpected metadata: %#v", meta)
	}
	sessions := got["sessions"].([]any)
	first := sessions[0].(map[string]any)
	if first["day_index"] != 4 || first["label"] != "W2D4" || len(first["id"].(string)) != 36 {
		t.Fatalf("unexpected session: %#v", first)
	}
	exercise := first["exercises"].([]any)[0].(map[string]any)
	if exercise["load_value"] != 0.8 || exercise["load_type"] != "percentage" {
		t.Fatalf("unexpected prescription: %#v", exercise)
	}
	if !reflect.DeepEqual(got["required_maxes"], []string{"g2"}) {
		t.Fatalf("unexpected maxes: %#v", got["required_maxes"])
	}
	resolution := got["glossary_resolution"].(map[string]any)
	if resolution["resolution_status"] != "partial" || !reflect.DeepEqual(resolution["unresolved"], []string{"Missing"}) {
		t.Fatalf("unexpected resolution: %#v", resolution)
	}
	if _, ok := original["meta"]; ok {
		t.Fatal("input mutated")
	}
}

func TestPrepareUpdateDoesNotInventMetadata(t *testing.T) {
	got, err := Prepare(map[string]any{"sessions": []any{map[string]any{"day_index": 12, "exercises": []any{map[string]any{"load_type": "percentage", "load_value": "bad"}}}}}, false)
	if err != nil {
		t.Fatal(err)
	}
	meta := got["meta"].(map[string]any)
	if _, ok := meta["name"]; ok {
		t.Fatal("update invented a name")
	}
	session := got["sessions"].([]any)[0].(map[string]any)
	if session["day_of_week"] != "Sunday" {
		t.Fatalf("unexpected weekday: %#v", session)
	}
	exercise := session["exercises"].([]any)[0].(map[string]any)
	if exercise["load_type"] != "unresolvable" || exercise["load_value"] != nil {
		t.Fatalf("unexpected prescription: %#v", exercise)
	}
}

func TestPrepareRetainsTimedPrescriptions(t *testing.T) {
	input := map[string]any{"sessions": []any{map[string]any{"exercises": []any{map[string]any{"name": "Bike", "rep_unit": "minutes", "reps": 15, "load_type": "duration"}}}}}
	got, err := Prepare(input, true)
	if err != nil {
		t.Fatal(err)
	}
	exercise := got["sessions"].([]any)[0].(map[string]any)["exercises"].([]any)[0].(map[string]any)
	if exercise["load_type"] != "duration" || exercise["rep_unit"] != "minutes" {
		t.Fatalf("exercise = %#v", exercise)
	}
}

func TestPrepareAlternativesDoNotGate(t *testing.T) {
	input := map[string]any{"sessions": []any{map[string]any{
		"coach_notes": "Day cue", "session_notes": "Athlete note",
		"exercises": []any{map[string]any{
			"name": "Squat", "glossary_id": "squat", "load_type": "percentage", "load_value": 80,
			"notes": "Athlete exercise note", "coach_notes": "Brace",
			"alternatives": []any{
				map[string]any{"name": "Box squat", "glossary_id": "box", "load_type": "percentage", "load_value": 70},
				map[string]any{"name": "Unmapped squat"},
			},
		}},
		"alternatives": []any{
			map[string]any{"exercises": []any{
				map[string]any{"name": "Bench", "glossary_id": "bench", "load_type": "percentage", "load_value": 75},
				map[string]any{"name": "Unmapped day exercise"},
			}},
			map[string]any{"id": "travel", "label": "Travel", "coach_notes": "Use dumbbells"},
		},
	}}}
	got, err := Prepare(input, true)
	if err != nil {
		t.Fatal(err)
	}
	resolution := got["glossary_resolution"].(map[string]any)
	if !reflect.DeepEqual(got["required_maxes"], []string{"squat"}) || len(resolution["unresolved"].([]string)) != 0 {
		t.Fatalf("unexpected gating: %v, %v", got["required_maxes"], resolution)
	}
	day := got["sessions"].([]any)[0].(map[string]any)
	primary := day["exercises"].([]any)[0].(map[string]any)
	if day["coach_notes"] != "Day cue" || day["session_notes"] != "Athlete note" ||
		primary["coach_notes"] != "Brace" || primary["notes"] != "Athlete exercise note" {
		t.Fatalf("notes not independent: %v", day)
	}
	substitute := primary["alternatives"].([]any)[0].(map[string]any)
	if substitute["coach_notes"] != "" || substitute["load_value"] != 0.7 {
		t.Fatalf("bad substitute defaults: %v", substitute)
	}
	days := day["alternatives"].([]any)
	first, second := days[0].(map[string]any), days[1].(map[string]any)
	if id := first["id"].(string); len(id) != 36 || id[14] != '4' {
		t.Fatalf("invalid generated UUID: %q", id)
	}
	if first["label"] != "Alternative 1" || first["coach_notes"] != "" ||
		second["id"] != "travel" || second["label"] != "Travel" || second["coach_notes"] != "Use dumbbells" {
		t.Fatalf("bad alternate days: %v", days)
	}
}
