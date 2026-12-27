package service

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"

	"powerlifting/analytics-ai/internal/apperr"
	"powerlifting/analytics-ai/internal/data"
	"powerlifting/analytics-ai/internal/generation"
	"powerlifting/analytics-ai/internal/promptgate"
	"powerlifting/analytics-ai/internal/reports"
)

type report struct {
	id       string
	identity map[string]any
	store    generation.Store
}

func (s *Service) inputs(operation string, arguments map[string]any) map[string]any {
	inputs := map[string]any{"pk": arguments["pk"]}
	blockKey := func() any {
		if key, _ := arguments["block_key"].(string); key != "" {
			return key
		}
		return "current"
	}
	switch operation {
	case "correlation_analysis":
		inputs["weeks"] = jsonNumber(arguments["weeks"], "4")
		inputs["block"] = blockKey()
		if key, _ := arguments["block"].(string); key != "" {
			inputs["block"] = key
		}
	case "block_correlation_analysis", "block_program_evaluation":
		inputs["block_key"] = blockKey()
	case "multi_block_comparison_analysis":
		keys, _ := arguments["block_keys"].([]any)
		if keys == nil {
			keys = []any{}
		}
		inputs["block_keys"] = keys
	}
	return inputs
}

func (s *Service) identity(ctx context.Context, inputs map[string]any, principal data.Principal, access map[string]any) (map[string]any, error) {
	identity := map[string]any{
		"access_requirements": generation.ReadRequirements(access),
	}
	current := inputs["block_key"] == "current" || inputs["block"] == "current"
	if keys, multi := inputs["block_keys"].([]any); multi {
		for _, key := range keys {
			current = current || key == "current"
		}
	} else if inputs["block_key"] == nil && inputs["block"] == nil {
		current = true
	}
	if current {
		blocks, err := s.Source.Blocks(ctx, principal)
		if err != nil {
			return nil, err
		}
		entry, found := reports.FindBlock(blocks, "current")
		if !found {
			return nil, apperr.NotFound("Current block not found")
		}
		identity["current_block_start"] = entry.Start
	}
	return identity, nil
}

func (s *Service) report(ctx context.Context, operation string, arguments map[string]any, principal data.Principal, access map[string]any) (report, error) {
	inputs := s.inputs(operation, arguments)
	identity, err := s.identity(ctx, inputs, principal, access)
	if err != nil {
		return report{}, err
	}
	id, err := generation.Fingerprint(operation, inputs, identity)
	if err != nil {
		return report{}, apperr.Internal(err.Error())
	}
	return report{id: id, identity: identity, store: s.store(principal.Athlete)}, nil
}

func missing(id, status string) map[string]any {
	return map[string]any{"cached": false, "cache_miss": true, "generation_id": id, "status": status}
}

func (s *Service) cachedResult(ctx context.Context, r report, record *generation.Record) (any, error) {
	result, err := r.store.Result(ctx, record)
	if errors.Is(err, generation.ErrIncomplete) {
		return nil, apperr.Uncertain(err.Error())
	}
	return result, err
}

func (s *Service) submit(ctx context.Context, call request) (any, error) {
	response, err := s.runReport(ctx, call)
	if err != nil {
		return nil, err
	}
	return response.Body, nil
}

func nullable(text string) any {
	if text == "" {
		return nil
	}
	return text
}

func (s *Service) handler(operation string) (func(context.Context, reports.Env) (map[string]any, error), bool) {
	switch operation {
	case "correlation_analysis":
		return reports.Correlation, true
	case "block_correlation_analysis":
		return reports.BlockCorrelation, true
	case "program_evaluation":
		return reports.ProgramEvaluation, true
	case "block_program_evaluation":
		return reports.BlockEvaluation, true
	}
	return nil, false
}

func (s *Service) runReport(ctx context.Context, call request) (Response, error) {
	name := call.operation.Name
	person := call.caller.Person
	r, err := s.report(ctx, name, call.arguments, call.principal(), call.access)
	if err != nil {
		return Response{}, err
	}
	if truthy(call.arguments["cache_only"]) {
		record, err := r.store.Get(ctx, r.id)
		if err != nil {
			return Response{}, err
		}
		if record != nil && record.Status == generation.StatusDone {
			cached, err := s.cachedResult(ctx, r, record)
			if err != nil {
				return Response{}, err
			}
			return ok(cached), nil
		}
		status := "missing"
		if record != nil {
			status = record.Status
		}
		return submitted(missing(r.id, status)), nil
	}
	record, created, err := r.store.Reserve(ctx, r.id, name, person, truthy(call.arguments["refresh"]), r.identity["access_requirements"].(map[string]any))
	if err != nil {
		return Response{}, err
	}
	if !created {
		if record.Status == generation.StatusDone {
			cached, err := s.cachedResult(ctx, r, record)
			if err != nil {
				return Response{}, err
			}
			return ok(cached), nil
		}
		return submitted(map[string]any{"generation_id": r.id, "status": record.Status}), nil
	}
	result, selected, err := s.execute(ctx, call)
	if err != nil {
		_ = r.store.Update(context.WithoutCancel(ctx), r.id, record.Attempt, generation.Item{"status": "failed", "error": err.Error()})
		return Response{}, err
	}
	if err := r.store.Complete(ctx, r.id, result, record.Attempt); err != nil {
		_ = r.store.Update(context.WithoutCancel(ctx), r.id, record.Attempt, generation.Item{"status": "failed", "error": err.Error()})
		return Response{}, err
	}
	if name == "multi_block_comparison_analysis" {
		s.saveLifetime(ctx, call, result, selected)
	}
	return ok(result), nil
}

func (s *Service) execute(ctx context.Context, call request) (map[string]any, []string, error) {
	name := call.operation.Name
	ctx = promptgate.WithCallerScope(ctx, call.caller.Person, call.caller.Athlete, truthy(call.arguments["refresh"]))
	env := reports.Env{
		Principal: call.principal(), Source: s.Source, Infer: s.Infer, Now: s.Now, Args: call.arguments,
		Saved: s.saved(call),
	}
	var result map[string]any
	var selected []string
	var err error
	if name == "multi_block_comparison_analysis" {
		result, selected, err = reports.MultiBlock(ctx, env)
	} else {
		handle, _ := s.handler(name)
		result, err = handle(ctx, env)
	}
	if err != nil {
		return nil, nil, err
	}
	if err := call.operation.ValidateResult(result); err != nil {
		slog.WarnContext(ctx, "invalid result", "operation", name, "error", err.Error())
		return nil, nil, apperr.InvalidResult()
	}
	return result, selected, nil
}

func (s *Service) saved(call request) reports.SavedReport {
	return func(ctx context.Context, operation, blockKey string) map[string]any {
		arguments := map[string]any{"pk": call.caller.Athlete, "block_key": blockKey}
		r, err := s.report(ctx, operation, arguments, call.principal(), call.access)
		if err != nil {
			return nil
		}
		record, err := r.store.Get(ctx, r.id)
		if err != nil || record == nil || record.Status != generation.StatusDone {
			return nil
		}
		result, err := r.store.Result(ctx, record)
		if object, isObject := result.(map[string]any); err == nil && isObject {
			return object
		}
		return nil
	}
}

func jsonNumber(value any, fallback string) any {
	if value == nil {
		return json.Number(fallback)
	}
	return value
}
