package activities

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"powerlifting/assistant/internal/llm"
)

func capturedChatRequest(t *testing.T, in ModelCallInput) llm.ChatRequest {
	t.Helper()
	var captured llm.ChatRequest
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			http.Error(w, "unexpected path", http.StatusNotFound)
			return
		}
		if err := json.NewDecoder(r.Body).Decode(&captured); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1}}`))
	}))
	defer server.Close()
	deps := &Deps{LLM: llm.New(server.URL, "test-key"), Slots: make(chan struct{}, 1)}
	if _, err := deps.modelCall(context.Background(), in); err != nil {
		t.Fatalf("modelCall: %v", err)
	}
	return captured
}

func TestModelCallForwardsModelAndReasoningEffort(t *testing.T) {
	in := ModelCallInput{
		Model:           "pl-strong",
		ReasoningEffort: "high",
		Meta:            llm.Metadata{UserID: "person", ConversationID: "conversation", WorkflowID: "workflow"},
		Messages:        []llm.Message{{Role: "user", Content: "plan the week"}},
	}
	got := capturedChatRequest(t, in)
	if got.Model != "pl-strong" {
		t.Errorf("ChatRequest.Model = %q, want %q", got.Model, "pl-strong")
	}
	if got.ReasoningEffort != "high" {
		t.Errorf("ChatRequest.ReasoningEffort = %q, want %q", got.ReasoningEffort, "high")
	}
}

func TestModelCallOmitsReasoningEffortWhenEmpty(t *testing.T) {
	got := capturedChatRequest(t, ModelCallInput{
		Model:    "pl-light",
		Meta:     llm.Metadata{UserID: "person"},
		Messages: []llm.Message{{Role: "user", Content: "hello"}},
	})
	if got.ReasoningEffort != "" {
		t.Errorf("ChatRequest.ReasoningEffort = %q, want empty", got.ReasoningEffort)
	}
}
