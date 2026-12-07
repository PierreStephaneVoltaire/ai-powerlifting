package service

import (
	"context"
	"net/http"
	"testing"

	"powerlifting/analytics-ai/internal/auth"
	"powerlifting/analytics-ai/internal/data"
)

func TestSavedBlockReportSurvivesTrainingChanges(t *testing.T) {
	h := newHarness(t)
	if _, err := h.call(t, "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "block_1"}, person()); err != nil {
		t.Fatal(err)
	}
	if err := h.redis.Set("pl:analysis-version:athlete_1", "1"); err != nil {
		t.Fatal(err)
	}
	response, body := submitBlockCorrelation(t, h, map[string]any{"cache_only": true})
	if response.Status != http.StatusOK || body["cached"] != true || body["summary"] != correlationAnswer["summary"] {
		t.Fatalf("returning to the block must serve the saved report after training changes: %v", body)
	}
	if h.gateway.count() != 1 {
		t.Fatal("reading a saved report must not start another paid generation")
	}
}

func TestAnalysisReportsStaySavedUntilExplicitRefresh(t *testing.T) {
	for _, tc := range []struct {
		operation string
		answer    map[string]any
		field     string
	}{
		{"correlation_analysis", correlationAnswer, "summary"},
		{"block_correlation_analysis", correlationAnswer, "summary"},
		{"program_evaluation", blockEvaluationAnswer, "summary"},
		{"block_program_evaluation", blockEvaluationAnswer, "summary"},
		{"multi_block_comparison_analysis", comparisonAnswer, "overall_summary"},
	} {
		t.Run(tc.operation, func(t *testing.T) {
			h := newHarness(t)
			h.gateway.answers = []map[string]any{tc.answer, tc.answer}
			for week := 1; week <= 5; week++ {
				date := h.clock.AddDate(0, 0, -7*(6-week)).Format("2006-01-02")
				h.source.snapshot.Sessions = append(h.source.snapshot.Sessions, mustStruct(map[string]any{"date": date, "week_number": float64(week), "completed": true, "exercises": []any{map[string]any{"name": "Squat", "sets": float64(3), "reps": float64(5), "kg": float64(150)}}}))
			}
			args := map[string]any{"pk": "athlete_1"}
			switch tc.operation {
			case "correlation_analysis":
				args["block"], args["weeks"] = "current", 4
			case "block_correlation_analysis", "block_program_evaluation":
				args["block_key"] = "current"
			case "multi_block_comparison_analysis":
				args["block_keys"] = []any{"block_1", "current"}
			}
			first, err := h.call(t, tc.operation, args, person())
			if err != nil || first.Status != http.StatusOK {
				t.Fatalf("initial run failed: %+v %v", first, err)
			}
			for _, change := range []func(){
				func() { _ = h.redis.Set("pl:analysis-version:athlete_1", "12") },
				func() { *h.clock = h.clock.AddDate(0, 0, 30) },
			} {
				change()
				for _, cacheOnly := range []bool{true, false} {
					args["cache_only"] = cacheOnly
					response, err := h.call(t, tc.operation, args, person())
					if err != nil {
						t.Fatal(err)
					}
					body := asMap(t, response.Body)
					if response.Status != http.StatusOK || body["cached"] != true || body[tc.field] != tc.answer[tc.field] || h.gateway.count() != 1 {
						t.Fatalf("data changes and time must not invalidate an analysis: %v (%d calls)", body, h.gateway.count())
					}
				}
			}
			args["cache_only"] = false
			args["refresh"] = true
			refreshed, err := h.call(t, tc.operation, args, person())
			if err != nil || refreshed.Status != http.StatusOK || h.gateway.count() != 2 {
				t.Fatalf("explicit refresh must regenerate the saved report: %+v %v (calls=%d)", refreshed, err, h.gateway.count())
			}
			miss, err := h.call(t, tc.operation, map[string]any{"pk": "athlete_1", "cache_only": true, "block": "current", "weeks": 4, "block_key": "current", "block_keys": []any{"block_1", "current"}}, person())
			if err != nil || miss.Status != http.StatusOK {
				t.Fatalf("refreshed report must be persisted: %+v %v", miss, err)
			}
		})
	}
}

func TestTrainingChangesDoNotDuplicateRunningAnalysis(t *testing.T) {
	h := newHarness(t)
	r, err := h.svc.report(context.Background(), "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "block_1"}, data.Principal{Person: "person_1", Athlete: "athlete_1"}, auth.Access{"is_self": true, "permissions": []any{"analytics:read", "analytics:write"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := r.store.Reserve(context.Background(), r.id, "block_correlation_analysis", "person_1", false, r.identity["access_requirements"].(map[string]any)); err != nil {
		t.Fatal(err)
	}
	_ = h.redis.Set("pl:analysis-version:athlete_1", "1")
	response, body := submitBlockCorrelation(t, h, nil)
	if response.Status != http.StatusAccepted || body["generation_id"] != r.id || body["status"] != "starting" || h.gateway.count() != 0 {
		t.Fatalf("a data update must not duplicate paid work already running: %+v", response)
	}
}

func TestSavedAnalysisDoesNotLeakAcrossBlocksOrAccessScopes(t *testing.T) {
	for _, change := range []string{"new block", "reduced access", "revoked access", "different athlete"} {
		t.Run(change, func(t *testing.T) {
			h := newHarness(t)
			if _, err := h.call(t, "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "current"}, person()); err != nil {
				t.Fatal(err)
			}
			caller := person()
			switch change {
			case "new block":
				h.source.blocks[2]["startDate"] = "2026-12-01"
			case "reduced access":
				h.access.access = map[string]any{"permissions": []any{}}
			case "revoked access":
				h.access.deny = http.StatusForbidden
			case "different athlete":
				caller.Athlete = "athlete_2"
			}
			response, err := h.call(t, "block_correlation_analysis", map[string]any{
				"pk": caller.Athlete, "block_key": "current", "cache_only": true,
			}, caller)
			if change == "revoked access" {
				if statusOf(t, err) != http.StatusForbidden {
					t.Fatalf("revoked access must deny cached reads: %v", err)
				}
			} else if err != nil || asMap(t, response.Body)["cache_miss"] != true {
				t.Fatalf("must not return another scope's saved report: %v %v", response, err)
			}
			if h.gateway.count() != 1 {
				t.Fatal("a cache-only miss must not generate a report")
			}
		})
	}
}
