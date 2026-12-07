package workflow

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/dapr/durabletask-go/workflow"
	"powerlifting/assistant/internal/activities"
	"powerlifting/assistant/internal/llm"
)

var federationScope = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)

type referencePlan struct {
	Kind          string `json:"kind"`
	FederationID  string `json:"federation_id"`
	EffectiveDate string `json:"effective_date"`
	Query         string `json:"query"`
	NoWeb         bool   `json:"no_web"`
}

func parseReferencePlan(content string, message string, context RequestContext) (referencePlan, bool) {
	var plan referencePlan
	if json.Unmarshal([]byte(content), &plan) != nil || (plan.Kind != "none" && plan.Kind != "supplements" && plan.Kind != "federations") {
		return plan, false
	}
	plan.Query = strings.TrimSpace(plan.Query)
	if plan.Query == "" {
		plan.Query = message
	}
	if plan.Kind == "federations" {
		if context.FederationID != "" {
			plan.FederationID = context.FederationID
		}
		plan.FederationID = strings.ToLower(strings.TrimSpace(plan.FederationID))
		if plan.FederationID != "" && !federationScope.MatchString(plan.FederationID) {
			return plan, false
		}
		if context.MeetDate != "" {
			plan.EffectiveDate = context.MeetDate
		}
	}
	return plan, true
}

func referenceIntentVariables(history []llm.Message, message, surface string) map[string]any {
	var lines []string
	for _, item := range history {
		if item.Role == "user" || item.Role == "assistant" {
			lines = append(lines, item.Role+": "+item.Content)
		}
	}
	variables := map[string]any{"surface": surface, "message": message}
	if len(lines) > 0 {
		variables["history"] = strings.Join(lines, "\n")
	}
	return variables
}

func useWeb(needsWeb bool, _ string, reference activities.ReferenceLookupOutput) bool {
	return needsWeb && !reference.NoWeb && reference.Coverage != "full" && (reference.Coverage != "partial" || reference.Gap != "")
}

func hasSupplementFinding(reference activities.ReferenceLookupOutput) bool {
	return reference.Scope == "supplements" && !reference.Failed && reference.Finding != "" &&
		(reference.Coverage == "full" || reference.Coverage == "partial")
}

func (w *Workflows) lookupReference(ctx *workflow.WorkflowContext, params run, args map[string]any) string {
	raw, err := json.Marshal(args)
	if err != nil {
		return "error: invalid reference lookup"
	}
	plan, ok := parseReferencePlan(string(raw), params.Message, params.Context)
	if !ok || plan.Kind == "none" {
		return "error: choose supplements or federations"
	}
	if plan.Kind == "federations" && plan.FederationID == "" {
		return "error: ask which federation's rules to check"
	}
	scope := "supplements"
	if plan.Kind == "federations" {
		scope = "federation:" + plan.FederationID
		if plan.EffectiveDate == "" {
			plan.EffectiveDate = ctx.CurrentTimeUTC().Format("2006-01-02")
		}
	}
	context, _ := args["context"].(string)
	result, err := call[activities.ReferenceLookupOutput](ctx, activities.NameReferenceLookup, activities.ReferenceLookupInput{Collection: plan.Kind, Scope: scope, Query: plan.Query, EffectiveDate: plan.EffectiveDate, Context: context}, quickRetry)
	if err != nil {
		result = activities.ReferenceLookupOutput{Scope: scope, Coverage: "none", Gap: plan.Query, Failed: true}
	}
	result.NoWeb = params.State.Reference.NoWeb
	params.State.Reference = result
	params.State.ReferenceQuery = plan.Query
	params.State.ReferenceDate = plan.EffectiveDate
	encoded, _ := json.Marshal(result)
	return string(encoded)
}

func sameReferenceTask(reference activities.ReferenceLookupOutput, query, date string, plan referencePlan, task string) bool {
	scope := "supplements"
	if plan.Kind == "federations" {
		scope = "federation:" + plan.FederationID
	}
	if scope != reference.Scope || (plan.EffectiveDate != "" && plan.EffectiveDate != date) {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(query), strings.TrimSpace(plan.Query)) || strings.EqualFold(strings.TrimSpace(query), strings.TrimSpace(task)) || (reference.Coverage == "partial" && strings.EqualFold(strings.TrimSpace(reference.Gap), strings.TrimSpace(task)))
}
