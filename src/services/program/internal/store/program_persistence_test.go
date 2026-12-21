package store

import (
	"reflect"
	"testing"

	"powerlifting/program/internal/pyval"
)

func TestProgramRoundTripPreservesSessionPlan(t *testing.T) {
	ctx := t.Context()
	const athlete = "a"
	programs := New(NewMemory(), Tables{Health: "h", Sessions: "s"}, fixedEnv())

	travelSubstitution := map[string]any{
		"name":        "Dumbbell row",
		"glossary_id": "dumbbell-row",
		"reps":        int64(8),
		"kg":          22.5,
		"coach_notes": "",
	}
	session := map[string]any{
		"id":            "squat-day",
		"date":          "2026-01-05",
		"coach_notes":   "Keep the main work at RPE 7",
		"session_notes": "Athlete reported stiff hips",
		"planned_exercises": []any{map[string]any{
			"name":        "Squat",
			"glossary_id": "squat",
			"sets":        int64(3),
			"reps":        int64(5),
			"kg":          122.5,
			"notes":       "Use the competition rack",
			"coach_notes": "Brace before each rep",
			"alternatives": []any{map[string]any{
				"name":        "Pause squat",
				"glossary_id": "pause-squat",
				"sets":        int64(3),
				"reps":        int64(4),
				"kg":          102.5,
				"coach_notes": "Pause for two counts",
			}},
		}},
		"alternatives": []any{map[string]any{
			"id":          "travel",
			"label":       "Travel day",
			"coach_notes": "Use the hotel gym",
			"planned_exercises": []any{map[string]any{
				"name":         "Cable row",
				"glossary_id":  "cable-row",
				"sets":         int64(3),
				"reps":         int64(10),
				"rpe_target":   7.5,
				"coach_notes":  "Hold the top position",
				"alternatives": []any{travelSubstitution},
			}},
		}},
	}
	want := pyval.CopyMap(session)
	delete(travelSubstitution, "coach_notes")

	program := map[string]any{"sessions": []any{session}}
	sk, err := programs.WriteInitial(ctx, athlete, program)
	if err != nil {
		t.Fatalf("write program: %v", err)
	}
	loaded, err := programs.Load(ctx, athlete, true)
	if err != nil {
		t.Fatalf("load program: %v", err)
	}
	if loaded.SK != sk {
		t.Fatalf("loaded program key = %q, want %q", loaded.SK, sk)
	}
	sessions, ok := loaded.Program["sessions"].([]any)
	if !ok || len(sessions) != 1 {
		t.Fatalf("loaded sessions = %#v, want one session", loaded.Program["sessions"])
	}
	got, ok := sessions[0].(map[string]any)
	if !ok {
		t.Fatalf("loaded session = %#v, want a session object", sessions[0])
	}
	for key, value := range want {
		if !reflect.DeepEqual(got[key], value) {
			t.Errorf("session %s = %#v, want %#v", key, got[key], value)
		}
	}
}
