package adk

import (
	"context"
	"fmt"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/runner"
	"google.golang.org/adk/v2/session"
	"google.golang.org/genai"
)

func (r *Runner) drive(ctx context.Context, domainRunner *runner.Runner, input StepInput, permissions []string) (StepOutput, error) {
	sessionID := sessionIDFor(input)
	message := buildStepMessage(input)

	var reply string
	for step := 0; step < r.maxSteps; step++ {
		paused, text, confirmations, err := r.step(ctx, domainRunner, input.Person, sessionID, message)
		if err != nil {
			return StepOutput{}, err
		}
		if text != "" {
			reply = text
		}
		if !paused {
			return StepOutput{Reply: reply, Decisions: decisionsFor(input.Decisions)}, nil
		}
		if len(confirmations) == 0 {
			return StepOutput{Reply: reply}, nil
		}
		return StepOutput{Reply: reply, Confirmations: confirmations}, nil
	}
	return StepOutput{}, fmt.Errorf("adk: domain agent exceeded %d steps", r.maxSteps)
}

func buildStepMessage(input StepInput) *genai.Content {
	var parts []*genai.Part
	for _, decision := range input.Resume {
		if decision.ToolCallID == "" {
			continue
		}
		parts = append(parts, &genai.Part{
			FunctionResponse: &genai.FunctionResponse{
				ID:       decision.ToolCallID,
				Name:     decision.Operation,
				Response: map[string]any{"approved": decision.Approved},
			},
		})
	}
	if len(parts) > 0 {
		return &genai.Content{Role: genai.RoleUser, Parts: parts}
	}
	return &genai.Content{Role: genai.RoleUser, Parts: []*genai.Part{{Text: input.Request}}}
}

func (r *Runner) step(ctx context.Context, domainRunner *runner.Runner, userID, sessionID string, message *genai.Content) (bool, string, []Confirmation, error) {
	paused := false
	var text string
	var confirmations []Confirmation
	for event, err := range domainRunner.Run(ctx, userID, sessionID, message, agent.RunConfig{}) {
		if err != nil {
			return paused, text, confirmations, err
		}
		if len(event.LongRunningToolIDs) > 0 {
			paused = true
			for _, call := range functionCalls(event) {
				confirmations = append(confirmations, Confirmation{
					ToolCallID: call.ID,
					Operation:  unnamespace(call.Name, nil, ""),
					Arguments:  call.Args,
				})
			}
		}
		text += textOf(event)
	}
	return paused, text, confirmations, nil
}

func decisionsFor(approved []string) []Decision {
	decisions := make([]Decision, 0, len(approved))
	for _, operation := range approved {
		decisions = append(decisions, Decision{Operation: operation, Approved: true})
	}
	return decisions
}

func textOf(event *session.Event) string {
	if event == nil || event.LLMResponse.Content == nil {
		return ""
	}
	var text string
	for _, part := range event.LLMResponse.Content.Parts {
		if part.Text != "" {
			text += part.Text
		}
	}
	return text
}

func functionCalls(event *session.Event) []*genai.FunctionCall {
	if event == nil || event.LLMResponse.Content == nil {
		return nil
	}
	var calls []*genai.FunctionCall
	for _, part := range event.LLMResponse.Content.Parts {
		if part.FunctionCall != nil {
			calls = append(calls, part.FunctionCall)
		}
	}
	return calls
}
