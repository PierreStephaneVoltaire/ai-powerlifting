package service

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"powerlifting/liftprofiles/internal/apperr"
	"powerlifting/liftprofiles/internal/auth"
	"powerlifting/liftprofiles/internal/cache"
	"powerlifting/liftprofiles/internal/contract"
	"powerlifting/liftprofiles/internal/execution"
	"powerlifting/liftprofiles/internal/profile"
)

type allowAccess struct{}

func (allowAccess) Fetch(_ context.Context, _ string, _ map[string]any, caller auth.Caller) (map[string]any, error) {
	if caller.Person == "" || caller.Athlete == "" {
		return nil, apperr.Forbidden("scope required")
	}
	return map[string]any{"athlete_sex": "female"}, nil
}

func noFactory(string, string) execution.Inferer {
	return func(context.Context, cache.Request) (map[string]any, error) {
		return nil, errors.New("inference unavailable")
	}
}

func TestAIPromptResultIsAcceptedForTheRequestedAthlete(t *testing.T) {
	registry, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	defs, err := profile.Defaults()
	if err != nil {
		t.Fatal(err)
	}
	answer := map[string]any{}
	for _, field := range defs["bench"] {
		answer[field.Key] = nil
	}
	answer["grip_width"] = "wide"
	answer["volume_tolerance"] = nil
	encoded, err := json.Marshal(answer)
	if err != nil {
		t.Fatal(err)
	}
	svc := Service{Registry: registry, Access: allowAccess{}, Prompter: stubGateway{arguments: string(encoded)}, Handlers: map[string]func(context.Context, map[string]any, execution.Inferer) (any, error){"lift_profile_suggest": Suggest(defs)}}
	caller := auth.Caller{Person: "person", Athlete: "athlete", TurnID: "job"}
	response, err := svc.Call(context.Background(), "lift_profile_suggest", map[string]any{"lift": "bench", "description": "wide"}, caller)
	if err != nil {
		t.Fatal(err)
	}
	body := response.Body.(map[string]any)
	if body["options"].(map[string]any)["grip_width"] != "wide" {
		t.Fatalf("got %#v", body)
	}
}

func TestStimulusContractAllowsSubUnitCoefficient(t *testing.T) {
	registry, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	op, found := registry.Get("lift_profile_estimate_stimulus")
	if !found {
		t.Fatal("operation missing")
	}
	result := map[string]any{
		"lift":                            "bench",
		"stimulus_coefficient":            0.85,
		"stimulus_coefficient_confidence": "high",
		"stimulus_coefficient_reasoning":  "advantaged leverage",
		"stimulus_coefficient_updated_at": "2026-11-28T00:00:00Z",
	}
	if err := op.ValidateResult(result); err != nil {
		t.Fatalf("expected 0.85 to pass contract validation: %v", err)
	}
	result["stimulus_coefficient"] = 1.4
	if err := op.ValidateResult(result); err == nil {
		t.Fatal("expected 1.4 to fail result contract validation")
	}
}
