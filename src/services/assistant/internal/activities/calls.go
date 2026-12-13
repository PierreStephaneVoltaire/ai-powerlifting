package activities

import (
	"context"
	"errors"
	"fmt"
	"powerlifting/assistant/internal/adk"
	"slices"
	"strings"

	"powerlifting/assistant/internal/llm"
	"powerlifting/assistant/internal/tools"
)

type ModelCallOutput struct {
	llm.ChatResponse
	Limit string `json:"limit,omitempty"`
}

func (d *Deps) ModelCall(ctx context.Context, in ModelCallInput) (ModelCallOutput, error) {
	response, err := d.modelCall(ctx, in)
	var limit *llm.LimitError
	if errors.As(err, &limit) {
		return ModelCallOutput{Limit: limit.Error()}, nil
	}
	if err == nil && (response.FinishReason == "length" || response.FinishReason == "max_tokens") {
		return ModelCallOutput{Limit: "Model output token limit reached; incomplete response discarded."}, nil
	}
	return ModelCallOutput{ChatResponse: response}, err
}

func (d *Deps) modelCall(ctx context.Context, in ModelCallInput) (llm.ChatResponse, error) {
	messages, err := withEmbeddedInstruction(in.PromptID, in.Messages, in.Variables)
	if err != nil {
		return llm.ChatResponse{}, err
	}
	request := llm.ChatRequest{Model: in.Model, Meta: in.Meta, Messages: messages, Tools: in.Tools, MaxTokens: in.MaxTokens}
	if in.Meta.TurnID == "" || d.Store == nil {
		return d.Chat(ctx, request)
	}
	release, err := d.acquire(ctx)
	if err != nil {
		return llm.ChatResponse{}, err
	}
	defer release()
	stream := newProgressStream(ctx, d.Store, in.Meta.TurnID, in.Meta.Role+" · "+in.Model)
	response, err := d.LLM.ChatStream(ctx, request, stream.Add)
	stream.Flush()
	return response, err
}

func (d *Deps) Chat(ctx context.Context, request llm.ChatRequest) (llm.ChatResponse, error) {
	release, err := d.acquire(ctx)
	if err != nil {
		return llm.ChatResponse{}, err
	}
	defer release()
	return d.LLM.Chat(ctx, request)
}

func (d *Deps) ListTools(ctx context.Context, in ListToolsInput) (ListToolsOutput, error) {
	if len(in.Subject.Scope) == 0 {
		return ListToolsOutput{}, nil
	}
	issued, err := d.bearer(in.Subject)
	if err != nil {
		return ListToolsOutput{}, err
	}
	listed, err := d.MCP.List(ctx, issued.Token)
	if err != nil {
		return ListToolsOutput{}, err
	}
	var allowed []tools.Tool
	for _, tool := range listed {
		if slices.Contains(in.Subject.Scope, tool.Name) {
			allowed = append(allowed, tool)
		}
	}
	return ListToolsOutput{Tools: allowed}, nil
}

func (d *Deps) ToolCall(ctx context.Context, in ToolCallInput) (ToolCallOutput, error) {
	subject := in.Subject
	deny := func(reason string) (ToolCallOutput, error) {
		_ = d.Audit.Tool(ctx, subject.Person, subject.Athlete, subject.ConversationID, subject.WorkflowID, "", in.Name, "deny", map[string]any{"reason": reason})
		return ToolCallOutput{Denied: true, IsError: true, Text: "tool not permitted: " + reason}, nil
	}
	if !slices.Contains(subject.Scope, in.Name) {
		return deny("outside the allowed scope")
	}
	if tools.IsMutating(in.Name) && !in.AllowMutation {
		return deny("writes require an approved proposal")
	}
	issued, err := d.bearer(subject)
	if err != nil {
		return ToolCallOutput{}, err
	}
	release, err := d.acquire(ctx)
	if err != nil {
		return ToolCallOutput{}, err
	}
	defer release()
	result, err := d.MCP.Call(ctx, issued.Token, in.Name, in.Arguments)
	if err != nil {
		_ = d.Audit.Tool(ctx, subject.Person, subject.Athlete, subject.ConversationID, subject.WorkflowID, issued.JTI, in.Name, "error", map[string]any{"error": err.Error()})
		return ToolCallOutput{}, err
	}
	decision := "ok"
	if result.IsError {
		decision = "tool_error"
	}
	if err := d.Audit.Tool(ctx, subject.Person, subject.Athlete, subject.ConversationID, subject.WorkflowID, issued.JTI, in.Name, decision, nil); err != nil {
		return ToolCallOutput{}, errors.Join(errors.New("audit write failed"), err)
	}
	return ToolCallOutput{Text: result.Text, IsError: result.IsError, JTI: issued.JTI}, nil
}

func withEmbeddedInstruction(promptID string, messages []llm.Message, variables map[string]any) ([]llm.Message, error) {
	if strings.TrimSpace(promptID) == "" {
		return messages, nil
	}
	instruction := adk.InstructionFor(promptID)
	if instruction == "" {
		return nil, fmt.Errorf("no embedded instruction for prompt %q", promptID)
	}
	return append([]llm.Message{{Role: "system", Content: renderInstruction(instruction, variables)}}, messages...), nil
}

func renderInstruction(instruction string, variables map[string]any) string {
	rendered := instruction
	for name, value := range variables {
		rendered = strings.ReplaceAll(rendered, "{"+name+"}", fmt.Sprint(value))
	}
	return rendered
}
