package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"powerlifting/analytics-ai/internal/apperr"
	"powerlifting/analytics-ai/internal/auth"
	"powerlifting/analytics-ai/internal/data"
	"powerlifting/analytics-ai/internal/generation"
)

var blockEvaluationAnswer = map[string]any{
	"summary": "Steady.", "what_is_working": []any{}, "what_is_not_working": []any{}, "key_takeaways": []any{},
	"conclusion": "Carry on.", "insufficient_data": false,
}

var correlationAnswer = map[string]any{
	"findings": []any{map[string]any{"exercise": "Leg Press", "lift": "squat", "correlation_direction": "positive", "strength": "moderate", "reasoning": "Quads.", "caveat": ""}},
	"summary":  "Leg press tracks squat.",
}

var comparisonAnswer = map[string]any{
	"overall_summary": "Blocks compared.", "similarities": []any{}, "differences": []any{}, "what_works": []any{}, "what_does_not_work": []any{},
	"lift_specific_insights": []any{}, "multi_block_exercise_roi": []any{}, "cross_block_correlations": []any{}, "pattern_detections": []any{},
	"volume_dose_response": []any{}, "bodyweight_relationships": []any{}, "training_day_frequency": []any{}, "best_value_blocks": []any{},
	"projection_accuracy": []any{}, "progress_dropoff_points": []any{}, "fatigue_patterns": []any{}, "data_limits": []any{},
}

func statusOf(t *testing.T, err error) int {
	t.Helper()
	var failure *apperr.Error
	if !errors.As(err, &failure) {
		t.Fatalf("expected apperr, got %v", err)
	}
	return failure.Status
}

func submitBlockCorrelation(t *testing.T, h *harness, extra map[string]any) (Response, map[string]any) {
	t.Helper()
	arguments := map[string]any{"pk": "athlete_1", "block_key": "block_1"}
	for key, value := range extra {
		arguments[key] = value
	}
	response, err := h.call(t, "block_correlation_analysis", arguments, person())
	if err != nil {
		t.Fatal(err)
	}
	return response, asMap(t, response.Body)
}

func TestDirectPromptCallCompletesTheGeneration(t *testing.T) {
	h := newHarness(t)
	h.gateway.answers = []map[string]any{correlationAnswer, correlationAnswer}
	response, body := submitBlockCorrelation(t, h, nil)
	if response.Status != http.StatusOK {
		t.Fatalf("unexpected response %+v", response)
	}

	call := h.gateway.last()
	if call.PromptID != "analytics-correlation" || call.Tool != "report_correlation_findings" {
		t.Fatalf("expected the correlation prompt and tool, got %+v", call)
	}
	if !strings.Contains(call.Payload, "## Weekly e1RM Estimates (kg)") {
		t.Fatal("prompt payload must carry the rendered correlation data")
	}

	if body["summary"] != "Leg press tracks squat." || body["cached"] != false || fmt.Sprint(body["weeks"]) != "8" || body["window_start"] != "2026-01-05" {
		t.Fatalf("unexpected completion %v", body)
	}

	r, err := h.svc.report(context.Background(), "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "block_1"}, data.Principal{Person: "person_1", Athlete: "athlete_1"}, auth.Access{"is_self": true, "permissions": []any{"analytics:read", "analytics:write"}})
	if err != nil {
		t.Fatal(err)
	}
	record, _ := h.svc.store("athlete_1").Get(context.Background(), r.id)
	if record == nil || record.Status != generation.StatusDone {
		t.Fatalf("generation must be persisted: %+v", record)
	}

	cachedResponse, cached := submitBlockCorrelation(t, h, map[string]any{"cache_only": true})
	if cachedResponse.Status != http.StatusOK || cached["cached"] != true || cached["summary"] != "Leg press tracks squat." {
		t.Fatalf("cache_only must serve the saved report: %v", cached)
	}

	status, err := h.svc.GenerationStatus(context.Background(), r.id, person())
	if err != nil || status["status"] != "succeeded" || asMap(t, status["result"])["summary"] != "Leg press tracks squat." {
		t.Fatalf("status: %v %v", status, err)
	}

	again, err := h.call(t, "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "block_1", "refresh": true}, person())
	if err != nil || again.Status != http.StatusOK || h.gateway.count() != 2 {
		t.Fatalf("refresh must start a new attempt: %v %v", again, err)
	}
}

func TestResubmitReturnsTheRunningGeneration(t *testing.T) {
	h := newHarness(t)
	r, err := h.svc.report(context.Background(), "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "block_1"}, data.Principal{Person: "person_1", Athlete: "athlete_1"}, auth.Access{"is_self": true, "permissions": []any{"analytics:read", "analytics:write"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := r.store.Reserve(context.Background(), r.id, "block_correlation_analysis", "person_1", false, r.identity["access_requirements"].(map[string]any)); err != nil {
		t.Fatal(err)
	}
	response, second := submitBlockCorrelation(t, h, nil)
	if h.gateway.count() != 0 || second["generation_id"] != r.id || second["status"] != "starting" || response.Status != http.StatusAccepted {
		t.Fatalf("a running generation must not be resubmitted: %+v", response)
	}
	miss, body := submitBlockCorrelation(t, h, map[string]any{"cache_only": true})
	if body["cache_miss"] != true || body["cached"] != false || body["status"] != "starting" || miss.Status != http.StatusAccepted {
		t.Fatalf("cache_only must report the pending generation: %v", body)
	}
}

func TestGatewayFailureFailsTheGeneration(t *testing.T) {
	h := newHarness(t)
	h.gateway.err = errors.New("litellm unavailable")
	if _, err := h.call(t, "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "block_1"}, person()); err == nil {
		t.Fatal("a failed gateway must surface an error")
	}
	r, err := h.svc.report(context.Background(), "block_correlation_analysis", map[string]any{"pk": "athlete_1", "block_key": "block_1"}, data.Principal{Person: "person_1", Athlete: "athlete_1"}, auth.Access{"is_self": true, "permissions": []any{"analytics:read", "analytics:write"}})
	if err != nil {
		t.Fatal(err)
	}
	record, _ := h.svc.store("athlete_1").Get(context.Background(), r.id)
	if record == nil || record.Status != "failed" {
		t.Fatalf("generation must fail when the gateway is unavailable: %+v", record)
	}
	if text, ok := record.Error.(string); !ok || !strings.Contains(text, "litellm unavailable") {
		t.Fatalf("generation must surface the gateway error: %+v", record)
	}
}

func TestInsufficientBlocksNeverReachTheGateway(t *testing.T) {
	h := newHarness(t)
	for name, check := range map[string]string{"analytics.correlation": "Insufficient data for correlation analysis.", "analytics.block_evaluation": "At least 4 completed weeks"} {
		response, err := h.call(t, name, map[string]any{"pk": "athlete_1", "blockKey": "block_short"}, person())
		if err != nil {
			t.Fatal(err)
		}
		body := asMap(t, response.Body)
		if body["insufficient_data"] != true || response.Status != http.StatusOK || !strings.Contains(body["summary"].(string)+body["insufficient_data_reason"].(string), check) {
			t.Fatalf("%s: %v", name, body)
		}
	}
	if h.gateway.count() != 0 {
		t.Fatal("insufficient data needs no inference")
	}
	if _, err := h.call(t, "analytics.correlation", map[string]any{"pk": "athlete_1", "blockKey": "nope"}, person()); statusOf(t, err) != http.StatusNotFound {
		t.Fatalf("unknown blocks must 404: %v", err)
	}
}

func TestBlockWrappersDelegateToTheGenerationFlow(t *testing.T) {
	h := newHarness(t)
	h.gateway.answers = []map[string]any{blockEvaluationAnswer}
	response, err := h.call(t, "analytics.block_evaluation", map[string]any{"pk": "athlete_1", "blockKey": "block_1"}, person())
	if err != nil || response.Status != http.StatusOK || asMap(t, response.Body)["summary"] != "Steady." {
		t.Fatalf("got %+v %v", response, err)
	}
	if h.gateway.calls[0].PromptID != "analytics-block-eval" {
		t.Fatalf("the wrapper must run the underlying prompt: %+v", h.gateway.calls[0])
	}
	miss, err := h.call(t, "analytics.correlation", map[string]any{"pk": "athlete_1", "blockKey": "block_1", "cacheOnly": true}, person())
	if err != nil || asMap(t, miss.Body)["cache_miss"] != true || h.gateway.count() != 1 {
		t.Fatalf("cacheOnly must not infer: %v %v", miss, err)
	}
}

func TestCompareAIReturnsTheDeterministicBodyAndReport(t *testing.T) {
	h := newHarness(t)
	h.gateway.answers = []map[string]any{comparisonAnswer}
	response, err := h.call(t, "analytics.compare_ai", map[string]any{"pk": "athlete_1"}, person())
	if err != nil || response.Status != http.StatusOK {
		t.Fatalf("got %+v %v", response, err)
	}
	body := asMap(t, response.Body)
	report := asMap(t, body["report"])
	if fmt.Sprint(body["schemaVersion"]) != "6" || report["overall_summary"] != "Blocks compared." || len(body["sourceFingerprint"].(string)) != 64 || len(body["selectedBlockKeys"].([]any)) != 2 {
		t.Fatalf("unexpected comparison %v", body)
	}
	if h.gateway.calls[0].PromptID != "analytics-multiblock" {
		t.Fatalf("got %+v", h.gateway.calls[0])
	}
	readOnly, err := h.call(t, "analytics.compare_ai", map[string]any{"pk": "athlete_1", "read_only": true, "refresh": true}, person())
	if err != nil || asMap(t, asMap(t, readOnly.Body)["report"])["cached"] != true || h.gateway.count() != 1 {
		t.Fatalf("read_only must serve cached report without refreshing: %v %v", readOnly, err)
	}
}

func runComparison(t *testing.T, h *harness, blockKeys []any) {
	t.Helper()
	h.gateway.answers = []map[string]any{comparisonAnswer}
	arguments := map[string]any{"pk": "athlete_1", "block_keys": blockKeys}
	if _, err := h.call(t, "multi_block_comparison_analysis", arguments, person()); err != nil {
		t.Fatal(err)
	}
	user := h.gateway.last().Payload
	if !strings.Contains(user, `"selected_block_keys"`) || strings.Contains(user, "generated_at") {
		t.Fatalf("payload must list the selected blocks without runtime markers: %s", user)
	}
	if h.gateway.last().PromptID != "analytics-multiblock" {
		t.Fatalf("expected the multi-block prompt, got %s", h.gateway.last().PromptID)
	}
}

func TestAllBlocksNarrativeIsSavedThroughExport(t *testing.T) {
	h := newHarness(t)
	runComparison(t, h, []any{})
	if len(h.exporter.reports) != 1 {
		t.Fatalf("expected one export, got %d", len(h.exporter.reports))
	}
	saved := h.exporter.reports[0]
	if saved.Narrative["overall_summary"] != "Blocks compared." || saved.Report["athlete"] != "athlete_1" || len(saved.BlockKeys) != 1 || saved.GeneratedAt == "" {
		t.Fatalf("unexpected export %+v", saved)
	}
}

func TestExplicitBlockSelectionIsNotExported(t *testing.T) {
	h := newHarness(t)
	runComparison(t, h, []any{"block_short"})
	if len(h.exporter.reports) != 0 {
		t.Fatal("only a selection of every stored past block feeds the lifetime report")
	}
}

func TestSavedReportsRequireCurrentAccess(t *testing.T) {
	h := newHarness(t)
	store := h.svc.store("athlete_1")
	if _, _, err := store.Reserve(context.Background(), "legacy", "block_correlation_analysis", "person_1", false, nil); err != nil {
		t.Fatal(err)
	}
	h.access.access = auth.Access{"is_self": false}
	if _, err := h.svc.GenerationStatus(context.Background(), "legacy", person()); statusOf(t, err) != http.StatusForbidden {
		t.Fatalf("records without requirements need regeneration for non-owners: %v", err)
	}
}

func TestRegenerateRefreshesBothReports(t *testing.T) {
	h := newHarness(t)
	h.gateway.answers = []map[string]any{correlationAnswer, blockEvaluationAnswer}
	correlation, evaluation := h.svc.Regenerate(context.Background(), person(), "block_1")
	if !correlation || !evaluation || h.gateway.count() != 2 {
		t.Fatalf("got %v %v with %d calls", correlation, evaluation, h.gateway.count())
	}
	if h.gateway.calls[0].PromptID != "analytics-correlation" || h.gateway.calls[1].PromptID != "analytics-block-eval" {
		t.Fatalf("got %+v", h.gateway.calls)
	}
	h.access.deny = http.StatusForbidden
	correlation, evaluation = h.svc.Regenerate(context.Background(), person(), "block_1")
	if correlation || evaluation {
		t.Fatal("denied access must be reported through the flags")
	}
}

func TestBlockEvaluationBuildsItsPayloadFromTheBlockData(t *testing.T) {
	h := newHarness(t)
	h.gateway.answers = []map[string]any{blockEvaluationAnswer}
	response, err := h.call(t, "analytics.block_evaluation", map[string]any{"pk": "athlete_1", "blockKey": "block_1"}, person())
	if err != nil {
		t.Fatal(err)
	}
	user := h.gateway.last().Payload
	var payload map[string]any
	if err := json.Unmarshal([]byte(user), &payload); err != nil {
		t.Fatalf("the evaluation payload is JSON: %v", err)
	}
	summary := asMap(t, payload["full_block_summary"])
	if summary["completed_sessions"] != float64(5) || len(payload["completed_sessions"].([]any)) != 5 || asMap(t, payload["weekly_analysis"])["fatigue_index"] != 1.5 {
		t.Fatalf("unexpected payload %v", payload)
	}
	if h.gateway.last().PromptID != "analytics-block-eval" {
		t.Fatalf("expected the block evaluation prompt, got %s", h.gateway.last().PromptID)
	}
	result := asMap(t, response.Body)
	if result["summary"] != "Steady." || result["conclusion"] != "Carry on." || result["window_start"] != "2026-01-05" || fmt.Sprint(result["weeks"]) != "5" {
		t.Fatalf("unexpected result %v", result)
	}
	cached, err := h.call(t, "analytics.block_evaluation", map[string]any{"pk": "athlete_1", "blockKey": "block_1", "cacheOnly": true}, person())
	if err != nil || asMap(t, cached.Body)["summary"] != "Steady." || cached.Status != http.StatusOK {
		t.Fatalf("the wrapper must serve the saved evaluation: %v %v", cached, err)
	}
}

func TestCrossReplicaServiceSharesGenerations(t *testing.T) {
	h := newHarness(t)
	h.gateway.answers = []map[string]any{blockEvaluationAnswer}
	podB := &Service{
		Registry: h.svc.Registry,
		Access:   h.svc.Access,
		Source:   h.svc.Source,
		Exporter: h.svc.Exporter,
		Backend:  h.svc.Backend,
		Infer:    h.svc.Infer,
		Now:      h.svc.Now,
	}

	response, err := h.call(t, "analytics.block_evaluation", map[string]any{"pk": "athlete_1", "blockKey": "block_1"}, person())
	if err != nil {
		t.Fatal(err)
	}
	result := asMap(t, response.Body)
	if result["summary"] != "Steady." || result["conclusion"] != "Carry on." {
		t.Fatalf("unexpected cross-replica result %v", result)
	}
	cached, err := podB.Call(context.Background(), "analytics.block_evaluation", map[string]any{"pk": "athlete_1", "blockKey": "block_1", "cacheOnly": true}, person())
	if err != nil || asMap(t, cached.Body)["summary"] != "Steady." {
		t.Fatalf("second replica failed to read saved report: %v %v", cached, err)
	}
}
