package service

import (
	"context"
	"time"

	"powerlifting/templates/internal/apperr"
	"powerlifting/templates/internal/auth"
	"powerlifting/templates/internal/metrics"
)

func (s *Service) report(ctx context.Context, sk string, args map[string]any, caller auth.Caller, owners []string, includeEvaluation bool) (map[string]any, error) {
	template, err := s.Library.Get(ctx, sk, owners)
	if err != nil {
		return nil, err
	}
	if s.Sources == nil || s.Domain == nil {
		return nil, apperr.Upstream("Sources unavailable")
	}
	pk := value(args["pk"])
	program, err := s.Sources.ProgramContext(ctx, pk)
	if err != nil {
		return nil, apperr.Upstream("Program service unavailable")
	}
	entries, err := s.Sources.Glossary(ctx, pk)
	if err != nil {
		return nil, apperr.Upstream("Glossary service unavailable")
	}
	maxes, _ := program["current_maxes"].(map[string]any)
	profiles, _ := program["lift_profiles"].([]any)
	projected, summary, err := metrics.Program(template, entries, maxes, profiles, time.Now())
	if err != nil {
		return nil, apperr.Validation(err.Error())
	}
	projectedMeta := projected["meta"].(map[string]any)
	targets, _ := program["meta"].(map[string]any)
	for key, target := range targets {
		projectedMeta[key] = target
	}
	computed, err := metrics.Result(projected, summary, func(input map[string]any) (map[string]any, error) {
		input["pk"] = pk
		input["use_saved_competition_targets"] = true
		return s.Domain.Call(ctx, "analytics", "weekly_analysis", input, caller)
	})
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	meta, _ := template["meta"].(map[string]any)
	context := value(meta["program_context"])
	var saved map[string]any
	if includeEvaluation && s.Evaluations != nil {
		var found bool
		saved, found, err = s.Evaluations.Get(ctx, caller.Person, sk)
		if err != nil {
			return nil, apperr.Upstream("Evaluation storage unavailable")
		}
		if !found {
			saved = nil
		}
	}
	return map[string]any{"sk": sk, "name": meta["name"], "program_context": context, "evaluation": saved["evaluation"], "metrics": computed}, nil
}
