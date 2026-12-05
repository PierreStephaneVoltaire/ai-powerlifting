package service

import (
	"context"

	"powerlifting/export/internal/auth"
	"powerlifting/export/internal/report"
	"powerlifting/export/internal/scope"
	"powerlifting/export/internal/values"
	"powerlifting/export/internal/workbook"
)

func scopedEntries(raw []any, start, end string) []map[string]any {
	result := []map[string]any{}
	if start == "" || end == "" {
		return result
	}
	for _, value := range raw {
		entry, ok := value.(map[string]any)
		if !ok {
			continue
		}
		date := values.Str2(entry["date"])
		if len(date) > 10 {
			date = date[:10]
		}
		if start <= date && date <= end {
			result = append(result, entry)
		}
	}
	return result
}

func (s *Service) historyData(ctx context.Context, caller auth.Caller, program, access, window map[string]any, sessions []any, block string, start, end string) workbook.Context {
	result := workbook.Context{PK: caller.Athlete}
	athlete := caller.Athlete
	if s.Store != nil && hasPermission(access, "federation:read") {
		result.Federations, _ = s.Store.Get(ctx, athlete, "federations#v1")
	}
	if s.Store != nil && hasPermission(access, "weight-log:read") {
		item, err := s.Store.Get(ctx, athlete, "weight_log#current")
		if err == nil {
			entries, _ := item["entries"].([]any)
			entries = scope.Entries(entries, scope.Resolve(program, block), program, "weight_log")
			result.WeightLog = scopedEntries(entries, start, end)
		}
	}
	if s.Domain == nil {
		return result
	}
	if hasPermission(access, "goals:read") {
		item, err := s.Domain.Call(ctx, "goals", "goals_list", caller, map[string]any{"pk": athlete})
		if err == nil {
			program["goals"] = item["items"]
		}
	}
	if hasPermission(access, "performance:read") {
		item, err := s.Domain.Call(ctx, "performance", "max_history_get", caller, map[string]any{"pk": athlete})
		if err == nil {
			entries, _ := item["entries"].([]any)
			result.MaxHistory = scopedEntries(entries, start, end)
		}
	}
	if hasPermission(access, "analytics:read") {
		meta, _ := program["meta"].(map[string]any)
		bodyweight, _ := values.Float(meta["current_body_weight_kg"])
		equipment := values.Str2(meta["equipment"])
		if bodyweight > 0 && equipment != "" {
			sex := "M"
			if values.Str2(meta["sex"]) == "female" {
				sex = "F"
			}
			maxes, _ := program["current_maxes"].(map[string]any)
			if hasPermission(access, "performance:read") {
				if current, err := s.Domain.Call(ctx, "performance", "health_get_current_maxes", caller, map[string]any{"pk": athlete}); err == nil {
					maxes = current
				}
			}
			settings, _ := s.Domain.Call(ctx, "profile", "settings_get", caller, map[string]any{"pk": athlete})
			arguments := map[string]any{"pk": athlete, "bodyweight_kg": bodyweight, "sex_code": sex, "equipment": equipment}
			for _, field := range []string{"age_class", "ranking_country", "ranking_region"} {
				if value := settings[field]; value != nil && value != "" {
					name := field
					if field == "ranking_country" {
						name = "country"
					} else if field == "ranking_region" {
						name = "region"
					}
					arguments[name] = value
				}
			}
			for _, lift := range []string{"squat", "bench", "deadlift"} {
				if max := maxes[lift]; max != nil {
					arguments[lift+"_kg"] = max
				}
			}
			result.Ranking, _ = s.Domain.Call(ctx, "rankings", "powerlifting_ranking_percentile", caller, arguments)
		}
	}
	if hasPermission(access, "glossary:read") {
		item, err := s.Domain.Call(ctx, "glossary", "exercise_get_glossary", caller, map[string]any{"pk": athlete})
		if err == nil {
			result.Glossary = values.Maps(item["exercises"])
		}
	}
	sessionBlock := block
	if block == "current" || block == scope.CurrentBlockID(program) {
		sessionBlock = "current"
	}
	for _, operation := range report.CachedReports(sessionBlock, window, sessions, access) {
		item, err := s.Domain.Call(ctx, "analytics-ai", operation, caller, map[string]any{"pk": athlete, "blockKey": "current", "cacheOnly": true, "refresh": false})
		if err != nil || values.Truthy(item["cache_miss"]) {
			continue
		}
		if operation == "analytics.correlation" {
			result.Correlation = item
		} else {
			result.Evaluation = item
		}
	}
	return result
}
