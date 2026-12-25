package report

import "testing"

func TestExpandSessionSetsCarriesPerSetDistance(t *testing.T) {
	sessions := []any{map[string]any{"exercises": []any{map[string]any{"name": "Run", "sets_data": []any{map[string]any{"distance_km": 1.2}, map[string]any{"distance_km": 2.4}}}}}}
	got := ExpandSessionSets(sessions)[0].(map[string]any)["exercises"].([]any)
	if got[0].(map[string]any)["distance_km"] != 1.2 || got[1].(map[string]any)["distance_km"] != 2.4 {
		t.Fatalf("distances not carried: %#v", got)
	}
}
