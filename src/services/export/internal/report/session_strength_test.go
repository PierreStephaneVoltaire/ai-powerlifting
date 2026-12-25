package report

import "testing"

func TestSessionLiftEstimatesUseSetRPEAndHeaviestFallback(t *testing.T) {
	session := map[string]any{
		"session_rpe": 6.0,
		"exercises": []any{
			map[string]any{"name": "Squat", "sets": 4.0, "sets_data": []any{
				map[string]any{"kg": 95.0, "reps": 1.0},
				map[string]any{"kg": 100.0, "reps": 1.0, "rpe": 10.0},
				map[string]any{"kg": 100.0, "reps": 1.0},
				map[string]any{"kg": 200.0, "reps": 1.0},
			}, "set_statuses": []any{"completed", "completed", "completed", "failed"}},
		},
	}
	if got := sessionLiftEstimates(session, "helms")["squat"]; got != 100.0 {
		t.Fatalf("got %v", got)
	}
	session["session_rpe"] = 8.5
	exercise := session["exercises"].([]any)[0].(map[string]any)
	exercise["sets_data"].([]any)[1].(map[string]any)["rpe"] = nil
	if got := sessionLiftEstimates(session, "helms")["squat"]; got != 107.5 {
		t.Fatalf("got %v", got)
	}
}

func TestSessionLiftEstimatesSkipDistanceCardio(t *testing.T) {
	session := map[string]any{"exercises": []any{map[string]any{"name": "Squat", "kg": 200.0, "reps": 2.0, "sets": 1.0, "sets_data": []any{map[string]any{"distance_km": 3.0}}}}}
	if got := sessionLiftEstimates(session); len(got) != 0 {
		t.Fatalf("got %v", got)
	}
}
