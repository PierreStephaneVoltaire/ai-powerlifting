package activities

import (
	"context"
	"strings"

	"powerlifting/assistant/internal/llm"
	"powerlifting/assistant/internal/security"
	"powerlifting/assistant/internal/store"
)

func securityVariables(in SecurityReviewInput) map[string]any {
	values := map[string]any{"triggers": strings.Join(in.Triggers, ", ")}
	if len(in.Signals) > 0 {
		values["signals"] = strings.Join(in.Signals, ", ")
	}
	if in.HistoryGap {
		values["history_gap"] = true
	}
	if in.Message != "" {
		values["message"] = in.Message
	}
	if in.Reason != "" {
		values["reason"] = in.Reason
	}
	if in.Operation != "" {
		values["operation"] = in.Operation
		values["summary"] = in.Summary
		values["arguments"] = in.Arguments
	}
	return values
}

func (d *Deps) SecurityReview(ctx context.Context, in SecurityReviewInput) (security.Assessment, error) {
	release, err := d.acquire(ctx)
	if err != nil {
		return security.Fallback(in.Triggers, "assessment slot unavailable"), nil
	}
	defer release()
	models := []string{d.Config.SecurityModel}
	if d.Config.SecurityModel != d.Config.CoordinatorModel {
		models = append(models, d.Config.CoordinatorModel)
	}
	messages, err := withEmbeddedInstruction("coach-security-review", nil, securityVariables(in))
	if err != nil {
		return security.Fallback(in.Triggers, "security instruction unavailable"), nil
	}
	assessment := security.Fallback(in.Triggers, "assessment model unavailable")
	for _, model := range models {
		response, err := d.LLM.Chat(ctx, llm.ChatRequest{
			Model:          model,
			Meta:           llm.Metadata{UserID: in.Person, ConversationID: in.ConversationID, WorkflowID: in.WorkflowID, Role: "security"},
			Messages:       messages,
			ResponseFormat: map[string]any{"type": "json_schema", "json_schema": map[string]any{"name": "security_assessment", "strict": true, "schema": security.Schema()}},
			MaxTokens:      400,
		})
		if err != nil {
			d.Log.Warn("security model failed", "model", model, "error", err)
			continue
		}
		assessment = security.Parse(response.Content, in.Triggers)
		break
	}
	_ = d.Audit.Orchestration(ctx, store.OrchestrationEvent{
		Kind: "security_assessment", PersonPK: in.Person, ConversationID: in.ConversationID, WorkflowID: in.WorkflowID,
		Outcome: string(assessment.Verdict), Detail: map[string]any{"triggers": in.Triggers, "risk": assessment.Risk, "reasons": assessment.Reasons, "source": assessment.Source, "operation": in.Operation},
	})
	return assessment, nil
}

func (d *Deps) Record(ctx context.Context, in RecordInput) (struct{}, error) {
	return struct{}{}, d.Audit.Orchestration(ctx, store.OrchestrationEvent{
		Kind: in.Kind, PersonPK: in.Person, ConversationID: in.ConversationID, WorkflowID: in.WorkflowID, Model: in.Model, Outcome: in.Outcome, Detail: in.Detail,
	})
}
