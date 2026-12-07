package prompts

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type recorded struct {
	promptID   string
	variables  map[string]any
	tools      []string
	model      string
	authorized bool
}

func newServer(t *testing.T, status int, body string, seen *recorded) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != requestPath {
			t.Errorf("unexpected path %s", request.URL.Path)
		}
		seen.authorized = strings.HasPrefix(request.Header.Get("Authorization"), "Bearer ")
		var payload map[string]any
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			t.Errorf("decode request: %v", err)
		}
		seen.promptID, _ = payload["prompt_id"].(string)
		seen.model, _ = payload["model"].(string)
		if variables, ok := payload["prompt_variables"].(map[string]any); ok {
			seen.variables = variables
		}
		if tools, ok := payload["tools"].([]any); ok {
			for _, tool := range tools {
				if object, ok := tool.(map[string]any); ok {
					if function, ok := object["function"].(map[string]any); ok {
						if name, ok := function["name"].(string); ok {
							seen.tools = append(seen.tools, name)
						}
					}
				}
			}
		}
		writer.WriteHeader(status)
		_, _ = writer.Write([]byte(body))
	}))
}

const completion = `{"choices":[{"message":{"content":"answer","tool_calls":[{"id":"call_1","type":"function","function":{"name":"report","arguments":"{\"ok\":true}"}}]},"finish_reason":"tool_calls"}]}`

func TestCompleteSendsPromptIDAndVariables(t *testing.T) {
	seen := &recorded{}
	server := newServer(t, http.StatusOK, completion, seen)
	defer server.Close()

	client := New(Config{BaseURL: server.URL + "/", APIKey: "key", Model: "pl-analysis", HTTP: server.Client()})
	response, err := client.Complete(context.Background(), Request{
		PromptID:  "analytics-correlation",
		Variables: map[string]any{"payload": "data"},
		Tools:     []ToolDef{{Type: "function", Function: ToolFunction{Name: "report_correlation_findings"}}},
	})
	if err != nil {
		t.Fatal(err)
	}

	if seen.promptID != "analytics-correlation" || seen.model != "pl-analysis" {
		t.Fatalf("unexpected request %+v", seen)
	}
	if !seen.authorized || len(seen.tools) != 1 || seen.tools[0] != "report_correlation_findings" {
		t.Fatalf("unexpected request %+v", seen)
	}
	if response.Content != "answer" || len(response.ToolCalls) != 1 || response.FinishReason != "tool_calls" {
		t.Fatalf("unexpected response %+v", response)
	}
	if string(response.ToolCalls[0].Function.Arguments) != `{"ok":true}` {
		t.Fatalf("unexpected arguments %+v", response.ToolCalls[0])
	}
}

func TestCompleteRejectsMissingPromptAndModel(t *testing.T) {
	client := New(Config{BaseURL: "http://litellm.invalid"})
	if _, err := client.Complete(context.Background(), Request{}); err == nil || !strings.Contains(err.Error(), "prompt_id") {
		t.Fatalf("expected prompt_id error, got %v", err)
	}
	if _, err := client.Complete(context.Background(), Request{PromptID: "coach-base"}); err == nil || !strings.Contains(err.Error(), "model") {
		t.Fatalf("expected model error, got %v", err)
	}
}

func TestCompleteSurfacesUpstreamFailure(t *testing.T) {
	seen := &recorded{}
	server := newServer(t, http.StatusTooManyRequests, `{"error":"rate limited"}`, seen)
	defer server.Close()

	client := New(Config{BaseURL: server.URL, APIKey: "key", Model: "pl-light", HTTP: server.Client()})
	_, err := client.Complete(context.Background(), Request{PromptID: "glossary-fatigue"})
	if err == nil || !strings.Contains(err.Error(), "429") {
		t.Fatalf("expected status error, got %v", err)
	}
}

func TestCompleteRejectsEmptyChoices(t *testing.T) {
	seen := &recorded{}
	server := newServer(t, http.StatusOK, `{"choices":[]}`, seen)
	defer server.Close()

	client := New(Config{BaseURL: server.URL, Model: "pl-light", HTTP: server.Client()})
	if _, err := client.Complete(context.Background(), Request{PromptID: "glossary-text"}); err == nil || !strings.Contains(err.Error(), "no choices") {
		t.Fatalf("expected empty choice error, got %v", err)
	}
}

func TestFromEnvReadsKeyAndOverridesBaseURL(t *testing.T) {
	t.Setenv(APIKeyEnv, "scoped-key")
	t.Setenv(baseURLEnv, "http://litellm.test:4000/")

	client := FromEnv("pl-analysis")
	if client.Model() != "pl-analysis" || client.apiKey != "scoped-key" || client.baseURL != "http://litellm.test:4000" {
		t.Fatalf("unexpected client %+v", client)
	}
}
