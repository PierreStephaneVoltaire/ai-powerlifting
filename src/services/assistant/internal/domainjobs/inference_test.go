package domainjobs

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"powerlifting/assistant/internal/llm"
)

func TestCompletionTextExtractsFencedBlockWithProse(t *testing.T) {
	raw := "Here is the parsed program:\n```json\n{\"program_name\":\"Peak\",\"sessions\":[]}\n```\nDone."
	got := completionText(raw)
	if got != `{"program_name":"Peak","sessions":[]}` {
		t.Fatalf("unexpected extraction: %q", got)
	}
}

func TestInferReturnsClearTimeoutMessage(t *testing.T) {
	svc := &Service{
		Chat: func(context.Context, llm.ChatRequest) (llm.ChatResponse, error) {
			return llm.ChatResponse{}, context.DeadlineExceeded
		},
	}
	_, err := svc.infer(context.Background(), Model{Model: "pl-documents", Effort: "high"}, "job1", "person1", continuation{
		Messages: []llm.Message{{Role: "user", Content: "parse"}},
	}, "")
	var infErr *inferenceError
	if !errors.As(err, &infErr) {
		t.Fatalf("expected inferenceError, got %T: %v", err, err)
	}
	if !strings.Contains(infErr.userMessage, "timed out") {
		t.Fatalf("expected timeout user message, got %q", infErr.userMessage)
	}
}

func TestInferReturnsClearTruncationMessage(t *testing.T) {
	svc := &Service{
		Chat: func(context.Context, llm.ChatRequest) (llm.ChatResponse, error) {
			return llm.ChatResponse{Content: `{"program_name":"Peak"`, FinishReason: "length"}, nil
		},
	}
	_, err := svc.infer(context.Background(), Model{Model: "pl-documents", Effort: "high"}, "job1", "person1", continuation{
		Messages: []llm.Message{{Role: "user", Content: "parse"}},
		Tools: []llm.ToolDef{{
			Type: "function",
			Function: llm.FunctionDef{
				Name:       "report_parse_result",
				Parameters: json.RawMessage(`{"type":"object","properties":{"program_name":{"type":"string"}},"required":["program_name"]}`),
			},
		}},
	}, "")
	var infErr *inferenceError
	if !errors.As(err, &infErr) {
		t.Fatalf("expected inferenceError, got %T: %v", err, err)
	}
	if !strings.Contains(infErr.userMessage, "cut off") {
		t.Fatalf("expected cut-off user message, got %q", infErr.userMessage)
	}
}

func TestInferRetriesWithValidationErrorAndSucceeds(t *testing.T) {
	calls := 0
	var secondUserMsg string
	svc := &Service{
		Chat: func(_ context.Context, req llm.ChatRequest) (llm.ChatResponse, error) {
			calls++
			if calls == 1 {
				return llm.ChatResponse{Content: `{}`, FinishReason: "stop"}, nil
			}
			secondUserMsg = req.Messages[len(req.Messages)-1].Content
			return llm.ChatResponse{Content: "```json\n{\"program_name\":\"Peak\"}\n```", FinishReason: "stop"}, nil
		},
	}
	out, err := svc.infer(context.Background(), Model{Model: "pl-documents", Effort: "high"}, "job1", "person1", continuation{
		Messages: []llm.Message{{Role: "user", Content: "parse"}},
		Tools: []llm.ToolDef{{
			Type: "function",
			Function: llm.FunctionDef{
				Name:       "report_parse_result",
				Parameters: json.RawMessage(`{"type":"object","properties":{"program_name":{"type":"string"}},"required":["program_name"]}`),
			},
		}},
	}, "")
	if err != nil {
		t.Fatalf("expected success on retry, got %v", err)
	}
	if string(out) != `{"program_name":"Peak"}` {
		t.Fatalf("unexpected output: %s", out)
	}
	if !strings.Contains(secondUserMsg, "program_name") {
		t.Fatalf("expected retry prompt to include validation error, got %q", secondUserMsg)
	}
}
