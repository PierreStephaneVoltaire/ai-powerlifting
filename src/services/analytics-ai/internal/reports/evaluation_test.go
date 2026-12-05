package reports

import "testing"

func TestSessionSummaryUsesPlannedPrescription(t *testing.T) {
	session := map[string]any{
		"status": "planned",
		"planned_exercises": []any{map[string]any{
			"name": "Deadlift", "sets": 1, "reps": 1,
			"kg": 232.5, "load_source": "absolute", "rpe_target": 8,
		}},
	}
	summary := sessionSummary(session)
	exercise := summary["exercises"].([]any)[0].(map[string]any)
	if exercise["kg"] != 232.5 || exercise["rpe_target"] != 8 || exercise["rpe"] != nil {
		t.Fatalf("planned exercise = %#v", exercise)
	}
}
