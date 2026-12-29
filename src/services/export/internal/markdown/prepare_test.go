package markdown

import (
	"testing"
	"time"
)

func sessionDateOffset(offset int) string {
	return time.Now().UTC().AddDate(0, 0, offset).Format("2006-01-02")
}

func TestResolveSessionBodyweightUsesOnlyEarlierDates(t *testing.T) {
	target := sessionDateOffset(-5)
	sessions := []M{
		{"date": sessionDateOffset(-6), "body_weight_kg": 81.0},
		{"date": target},
		{"date": sessionDateOffset(-4), "body_weight_kg": 92.0},
	}
	weightLog := []M{
		{"date": sessionDateOffset(-4), "kg": 93.0},
		{"date": sessionDateOffset(-6), "kg": 80.0},
	}

	weight, source := resolveSessionBodyweight(sessions, 1, weightLog, M{"current_body_weight_kg": 95.0})
	if weight != 81.0 || source != "previous session" {
		t.Fatalf("bodyweight = %#v from %q, want 81 from previous session", weight, source)
	}

	weight, source = resolveSessionBodyweight([]M{{"date": target}}, 0, weightLog[:1], nil)
	if weight != 0.0 || source != "fallback" {
		t.Fatalf("future-only weight log fallback = %#v from %q, want zero fallback", weight, source)
	}
}

func TestResolveFutureSessionBodyweightStaysBlank(t *testing.T) {
	sessions := []M{
		{"date": sessionDateOffset(-1), "body_weight_kg": 81.0},
		{"date": sessionDateOffset(1)},
	}
	weight, source := resolveSessionBodyweight(sessions, 1, []M{{"date": sessionDateOffset(2), "kg": 90.0}}, M{"current_body_weight_kg": 95.0})
	if weight != "" || source != "fallback" {
		t.Fatalf("future bodyweight = %#v from %q, want blank fallback", weight, source)
	}

	weight, source = resolveDateBodyweight(sessionDateOffset(1), sessions, []M{{"date": sessionDateOffset(0), "kg": 90.0}}, M{"current_body_weight_kg": 95.0})
	if weight != "" || source != "fallback" {
		t.Fatalf("future date bodyweight = %#v from %q, want blank fallback", weight, source)
	}

	weight, source = resolveDateBodyweight(sessionDateOffset(1), []M{{"date": sessionDateOffset(1), "body_weight_kg": 84.5}}, nil, M{"current_body_weight_kg": 95.0})
	if weight != 84.5 || source != "session" {
		t.Fatalf("recorded future date bodyweight = %#v from %q, want recorded 84.5 from session", weight, source)
	}
}

func TestResolveSessionBodyweightPreservesRecordedValue(t *testing.T) {
	sessions := []M{{"date": sessionDateOffset(1), "body_weight_kg": 84.5}}
	weight, source := resolveSessionBodyweight(sessions, 0, nil, M{"current_body_weight_kg": 95.0})
	if weight != 84.5 || source != "session" {
		t.Fatalf("bodyweight = %#v from %q, want recorded 84.5 from session", weight, source)
	}
}
