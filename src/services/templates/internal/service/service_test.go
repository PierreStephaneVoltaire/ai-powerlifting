package service

import (
	"context"
	"testing"

	"powerlifting/templates/internal/auth"
	"powerlifting/templates/internal/library"
)

type blockSource struct{}

func (blockSource) ProgramContext(context.Context, string) (map[string]any, error) { return nil, nil }
func (blockSource) Glossary(context.Context, string) ([]map[string]any, error)     { return nil, nil }
func (blockSource) Program(context.Context, string) (map[string]any, error) {
	return map[string]any{"sk": "program#1", "current_maxes": map[string]any{"Squat": 100}, "sessions": []any{map[string]any{
		"date": "2026-11-23", "day": "Monday", "week_number": 1, "planned_exercises": []any{map[string]any{"name": "Squat", "glossary_id": "squat", "sets": 3, "reps": 5, "kg": 80}},
	}}}, nil
}

type templateBackend struct{ item map[string]any }

func (b *templateBackend) Get(context.Context, string, string) (map[string]any, error) {
	return b.item, nil
}
func (b *templateBackend) Commit(_ context.Context, item map[string]any, _ bool, _ *library.ImportClaim, _ map[string]any, _ string) error {
	b.item = item
	return nil
}

type applyingDomain struct {
	operation string
	args      map[string]any
}

func (d *applyingDomain) Call(_ context.Context, _ string, operation string, args map[string]any, _ auth.Caller) (map[string]any, error) {
	d.operation, d.args = operation, args
	return map[string]any{"status": "applied"}, nil
}

func TestApplyExistingBlockDelegatesSessionMutation(t *testing.T) {
	for _, target := range []string{"append", "replace_incomplete"} {
		t.Run(target, func(t *testing.T) {
			domain := &applyingDomain{}
			backend := &templateBackend{item: map[string]any{"sessions": []any{map[string]any{"week_number": 1, "day_of_week": "Monday", "exercises": []any{}}}}}
			s := &Service{Sources: blockSource{}, Domain: domain, Library: library.Library{Backend: backend}}
			result, err := s.confirmTemplate(context.Background(), map[string]any{"sk": "template#1", "target": target, "block_id": "block#1", "start_date": "2026-11-23"}, auth.Caller{Athlete: "athlete"}, nil)
			if err != nil {
				t.Fatal(err)
			}
			if domain.operation != "template_apply_sessions" || domain.args["target"] != target || domain.args["block_id"] != "block#1" || result.(map[string]any)["status"] != "applied" {
				t.Fatalf("operation %s args %#v result %#v", domain.operation, domain.args, result)
			}
			sessions, ok := domain.args["sessions"].([]map[string]any)
			if !ok || len(sessions) != 1 || sessions[0]["date"] != "2026-11-23" {
				t.Fatalf("sessions %#v", domain.args["sessions"])
			}
		})
	}
}

func TestCreateFromBlockPreparesResolutionMetadata(t *testing.T) {
	backend := &templateBackend{}
	s := &Service{Sources: blockSource{}, Library: library.Library{Backend: backend}}
	_, err := s.call(context.Background(), "template_create_from_block", map[string]any{"name": "Block"}, auth.Caller{Person: "alice", Athlete: "alice"}, []string{"alice"})
	if err != nil {
		t.Fatal(err)
	}
	maxes, ok := backend.item["required_maxes"].([]string)
	if !ok || len(maxes) != 1 || maxes[0] != "squat" {
		t.Fatalf("required maxes: %#v", backend.item["required_maxes"])
	}
	resolution, ok := backend.item["glossary_resolution"].(map[string]any)
	if !ok || resolution["resolution_status"] != "resolved" {
		t.Fatalf("resolution: %#v", backend.item["glossary_resolution"])
	}
}

func TestCreateBlankPreparesMetadataAndUsesAuthor(t *testing.T) {
	backend := &templateBackend{}
	s := &Service{Library: library.Library{Backend: backend}}
	_, err := s.call(context.Background(), "template_create_blank", map[string]any{"name": "Blank", "author": "Coach"}, auth.Caller{Person: "alice"}, []string{"alice"})
	if err != nil {
		t.Fatal(err)
	}
	meta := backend.item["meta"].(map[string]any)
	resolution := backend.item["glossary_resolution"].(map[string]any)
	if meta["author"] != "Coach" || resolution["resolution_status"] != "resolved" || len(backend.item["required_maxes"].([]string)) != 0 {
		t.Fatalf("template: %#v", backend.item)
	}
}

func TestTemplateGetDoesNotReturnSharedEvaluation(t *testing.T) {
	item := map[string]any{"sk": "template#1", "meta": map[string]any{"author_pk": "author", "ai_evaluation": map[string]any{"summary": "private"}}}
	s := &Service{Library: library.Library{Backend: &templateBackend{item: item}}}
	result, err := s.call(context.Background(), "template_get", map[string]any{"sk": "template#1"}, auth.Caller{Person: "viewer"}, []string{"viewer"})
	if err != nil {
		t.Fatal(err)
	}
	got := result.(map[string]any)["meta"].(map[string]any)
	if _, exists := got["ai_evaluation"]; exists {
		t.Fatalf("shared evaluation leaked: %#v", got)
	}
	if _, exists := item["meta"].(map[string]any)["ai_evaluation"]; !exists {
		t.Fatal("template storage was mutated")
	}
}

type legacyBlockSource struct{}

func (legacyBlockSource) ProgramContext(context.Context, string) (map[string]any, error) {
	return nil, nil
}
func (legacyBlockSource) Glossary(context.Context, string) ([]map[string]any, error) {
	return nil, nil
}
func (legacyBlockSource) Program(context.Context, string) (map[string]any, error) {
	return map[string]any{
		"sk":            "program#1",
		"current_maxes": map[string]any{"squat": 200, "bench": 125, "deadlift": 230},
		"meta": map[string]any{
			"current_block_id": nil,
			"blocks": []any{
				map[string]any{"id": "b1", "status": "completed", "archived": true},
				map[string]any{"id": "legacy-block", "name": "Legacy Block"},
			},
		},
	}, nil
}

func TestApplyNewBlockTreatsLegacyBlocksWithoutStatusAsCompleted(t *testing.T) {
	domain := &applyingDomain{}
	backend := &templateBackend{item: map[string]any{
		"sessions": []any{map[string]any{"week_number": 1, "day_of_week": "Saturday", "exercises": []any{}}},
		"phases":   []any{},
	}}
	s := &Service{Sources: legacyBlockSource{}, Domain: domain, Library: library.Library{Backend: backend}}
	_, err := s.confirmTemplate(context.Background(), map[string]any{
		"sk":             "template#1",
		"target":         "new_block",
		"block_name":     "Peaking",
		"start_date":     "2026-12-19",
		"week_start_day": "Saturday",
	}, auth.Caller{Athlete: "athlete"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if domain.operation != "block_transition" || domain.args["action"] != "start_next" {
		t.Fatalf("expected start_next, got operation=%s args=%#v", domain.operation, domain.args)
	}
}

func TestApplyPreviewAndConfirmIgnoreAlternativeGates(t *testing.T) {
	ctx := context.Background()
	caller := auth.Caller{Athlete: "athlete"}
	backend := &templateBackend{item: map[string]any{"sessions": []any{map[string]any{
		"coach_notes": "Primary day",
		"exercises": []any{map[string]any{
			"name": "Squat", "glossary_id": "squat", "load_type": "percentage", "load_value": 0.8,
			"alternatives": []any{map[string]any{"name": "Box squat", "glossary_id": "box", "load_type": "percentage", "load_value": 0.7}},
		}},
		"alternatives": []any{map[string]any{
			"id": "travel", "label": "Travel", "coach_notes": "Use the hotel gym",
			"exercises": []any{map[string]any{"name": "Unmapped squat", "load_type": "percentage", "load_value": 0.75}},
		}},
	}}}}
	domain := &applyingDomain{}
	s := &Service{Sources: blockSource{}, Domain: domain, Library: library.Library{Backend: backend}}
	args := map[string]any{"sk": "template#1", "target": "append", "start_date": "2026-11-23"}
	preview, err := s.call(ctx, "template_apply", args, caller, nil)
	if err != nil || preview.(map[string]any)["status"] != "gate_blocked" {
		t.Fatalf("primary max should block preview: %v, %v", preview, err)
	}
	if _, err := s.call(ctx, "template_apply_confirm", args, caller, nil); err == nil || domain.operation != "" {
		t.Fatalf("primary max should block confirm: %v, operation %q", err, domain.operation)
	}
	args["backfilled_maxes"] = map[string]any{"squat": 200}
	s.Sources = applySource{blockSource: blockSource{}, maxes: args["backfilled_maxes"].(map[string]any)}
	preview, err = s.call(ctx, "template_apply", args, caller, nil)
	if err != nil || preview.(map[string]any)["status"] != "ready" {
		t.Fatalf("optional prescriptions blocked preview: %v, %v", preview, err)
	}
	if _, err := s.call(ctx, "template_apply_confirm", args, caller, nil); err != nil {
		t.Fatal(err)
	}
	if domain.operation != "template_apply_sessions" {
		t.Fatalf("did not request session write: %v", domain)
	}
	for name, sessions := range map[string]any{
		"preview": preview.(map[string]any)["preview_sessions"], "confirm": domain.args["sessions"],
	} {
		day := sessions.([]map[string]any)[0]
		alternative := day["alternatives"].([]map[string]any)[0]
		exercise := alternative["planned_exercises"].([]map[string]any)[0]
		if day["coach_notes"] != "Primary day" || alternative["coach_notes"] != "Use the hotel gym" ||
			exercise["load_source"] != "unresolvable" || exercise["kg"] != nil {
			t.Fatalf("%s lost alternative data: %v", name, day)
		}
	}
}

type applySource struct {
	blockSource
	maxes map[string]any
}

func (s applySource) ProgramContext(context.Context, string) (map[string]any, error) {
	return map[string]any{"current_maxes": s.maxes}, nil
}
