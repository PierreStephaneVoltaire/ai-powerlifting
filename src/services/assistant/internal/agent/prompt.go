package agent

import (
	"fmt"
	"strings"

	"powerlifting/assistant/internal/security"
	"powerlifting/assistant/internal/tools"
)

type ReferenceLookupOutput struct {
	Scope    string `json:"scope,omitempty"`
	Coverage string `json:"coverage,omitempty"`
	Finding  string `json:"finding,omitempty"`
	Gap      string `json:"gap,omitempty"`
	Failed   bool   `json:"failed,omitempty"`
	NoWeb    bool   `json:"no_web,omitempty"`
}

type PromptContext struct {
	Orchestrator  bool
	Profile       tools.Profile
	SessionDate   string
	SessionIndex  *int
	ExerciseIndex *int
	TemplateSK    string
	Area          string
	Task          string
	Signals       []string
	HistoryGap    bool
	HistoryBefore string
	SharedWith    string
	Assessment    *security.Assessment
	Reference     ReferenceLookupOutput
}

func SystemVariables(context PromptContext) map[string]any {
	variables := map[string]any{}
	set := func(key, value string) {
		if value != "" {
			variables[key] = value
		}
	}
	set("history_before", context.HistoryBefore)
	set("surface_hint", context.Profile.Hint)
	set("task", context.Task)
	set("shared_with", context.SharedWith)
	if context.Orchestrator && context.Profile.DefaultDelegate != "" {
		variables["delegate"] = context.Profile.DefaultDelegate
	}
	var pinned []string
	if context.SessionDate != "" {
		pinned = append(pinned, "session_date="+context.SessionDate)
	}
	if context.SessionIndex != nil {
		pinned = append(pinned, fmt.Sprintf("session_index=%d", *context.SessionIndex))
	}
	if context.ExerciseIndex != nil {
		pinned = append(pinned, fmt.Sprintf("exercise_index=%d", *context.ExerciseIndex))
	}
	if context.TemplateSK != "" {
		pinned = append(pinned, "template_sk="+context.TemplateSK)
	}
	if context.Area != "" {
		pinned = append(pinned, "area="+context.Area)
	}
	if len(pinned) > 0 {
		variables["opened_from"] = strings.Join(pinned, ", ")
	}
	if len(context.Signals) > 0 {
		variables["signals"] = strings.Join(context.Signals, ", ")
	}
	if context.Assessment != nil && context.Assessment.Verdict != security.Allow {
		variables["assessment"] = fmt.Sprintf("Security assessment (%s, risk %s): %s", context.Assessment.Verdict, context.Assessment.Risk, strings.Join(context.Assessment.Reasons, "; "))
	}
	if context.HistoryGap {
		variables["history_rules"] = true
	}
	if context.Reference.Coverage != "" {
		reference := "Private reference lookup (paraphrased): scope=" + context.Reference.Scope + ", coverage=" + context.Reference.Coverage + "."
		if context.Reference.Finding != "" {
			reference += " Primary evidence for the covered claims: " + context.Reference.Finding
		}
		if context.Reference.Gap != "" {
			reference += " Unresolved gap: " + context.Reference.Gap
		}
		variables["reference"] = reference
	}
	return variables
}
