package adk

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"google.golang.org/adk/v2/model"
	"google.golang.org/genai"
)

func TestNewModelForwardsIdentityThroughOpenAIMode(t *testing.T) {
	var headers http.Header
	var body map[string]any
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		headers = r.Header.Clone()
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"resp-1","object":"chat.completion","created":0,"model":"pl-analytics","choices":[{"index":0,"finish_reason":"stop","message":{"role":"assistant","content":"pong"}}]}`))
	}))
	defer upstream.Close()

	llm, err := NewModel(context.Background(), "pl-analytics", ModelConfig{BaseURL: upstream.URL, APIKey: "sk-test"})
	if err != nil {
		t.Fatal(err)
	}
	ctx := WithIdentity(context.Background(), "person_1", "athlete_1", "analytics-ai", "analytics")
	request := &model.LLMRequest{
		Model:    "pl-analytics",
		Contents: []*genai.Content{{Role: genai.RoleUser, Parts: []*genai.Part{{Text: "ping"}}}},
	}
	var text string
	for response, err := range llm.GenerateContent(ctx, request, false) {
		if err != nil {
			t.Fatal(err)
		}
		for _, part := range response.Content.Parts {
			text += part.Text
		}
	}
	if text != "pong" {
		t.Fatalf("reply = %q, want pong", text)
	}
	if got := headers.Get(headerCustomerID); got != "athlete_1" {
		t.Fatalf("%s = %q, want athlete_1", headerCustomerID, got)
	}
	if got := headers.Get(headerSessionID); got != "analytics-ai" {
		t.Fatalf("%s = %q, want analytics-ai", headerSessionID, got)
	}
	if got := body["user"]; got != "athlete_1" {
		t.Fatalf("user = %v, want athlete_1", got)
	}
}
