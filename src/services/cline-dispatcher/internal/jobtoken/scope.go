package jobtoken

import (
	"errors"
	"fmt"
	"sort"
)

var ErrOperationNotReadOnly = errors.New("operation is not read-only")

var readOnlyOperations = map[string]struct{}{
	"access_context":                  {},
	"analytics.blocks_list":           {},
	"analytics.compare":               {},
	"analytics.export":                {},
	"analytics.lifetime":              {},
	"analytics.lifetime_export":       {},
	"analytics.manifest":              {},
	"analytics.sections_get":          {},
	"analytics.weekly":                {},
	"analyze_powerlifting_stats":      {},
	"analyze_progression":             {},
	"analyze_rpe_drift":               {},
	"block_notes_get":                 {},
	"calculate_attempts":              {},
	"calculate_dots":                  {},
	"custom_export_gdrive_status":     {},
	"days_until":                      {},
	"estimate_1rm":                    {},
	"exercise_get_glossary":           {},
	"export_program_history":          {},
	"export_program_markdown":         {},
	"favorites":                       {},
	"federation_master_list":          {},
	"federation_user_library_get":     {},
	"generation_status":               {},
	"goals_list":                      {},
	"grant_check":                     {},
	"grant_list":                      {},
	"handler_context":                 {},
	"health_get_current_maxes":        {},
	"health_get_diet_notes":           {},
	"health_get_sessions_range":       {},
	"health_get_supplements":          {},
	"health_list_competitions":        {},
	"health_setup_status":             {},
	"import_get_pending":              {},
	"import_list":                     {},
	"import_list_pending":             {},
	"ipf_weight_classes":              {},
	"kg_to_lb":                        {},
	"lb_to_kg":                        {},
	"max_history_get":                 {},
	"max_target_get":                  {},
	"notifications":                   {},
	"onboarding_status":               {},
	"pct_of_max":                      {},
	"powerlifting_filter_categories":  {},
	"powerlifting_ranking_percentile": {},
	"profile_get":                     {},
	"profile_get_current":             {},
	"profile_media_resolve":           {},
	"profile_search":                  {},
	"program_get":                     {},
	"relationship_history":            {},
	"relationship_list":               {},
	"session_exercise_history":        {},
	"session_exercise_prs":            {},
	"session_get":                     {},
	"session_list":                    {},
	"session_list_full":               {},
	"settings_get":                    {},
	"settings_publication_get":        {},
	"tag_catalog_get":                 {},
	"template_get":                    {},
	"template_list":                   {},
	"template_report":                 {},
	"video_library_get":               {},
	"video_media_resolve":             {},
	"weekly_analysis":                 {},
	"weight_log_get":                  {},
}

func IsReadOnly(operation string) bool {
	_, ok := readOnlyOperations[operation]
	return ok
}

func ReadOnlyScope(requested []string) ([]string, error) {
	if len(requested) == 0 {
		return nil, errors.New("scope required")
	}
	unique := map[string]struct{}{}
	for _, operation := range requested {
		if _, ok := readOnlyOperations[operation]; !ok {
			return nil, fmt.Errorf("%w: %s", ErrOperationNotReadOnly, operation)
		}
		unique[operation] = struct{}{}
	}
	scope := make([]string, 0, len(unique))
	for operation := range unique {
		scope = append(scope, operation)
	}
	sort.Strings(scope)
	return scope, nil
}

func AllReadOnlyScope() []string {
	scope := make([]string, 0, len(readOnlyOperations))
	for operation := range readOnlyOperations {
		scope = append(scope, operation)
	}
	sort.Strings(scope)
	return scope
}
