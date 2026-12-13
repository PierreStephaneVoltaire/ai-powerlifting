package promptgate

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	a2acall "powerlifting/a2acall"
)

func agentServer(t *testing.T, state, text string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
		}
		if err := json.NewDecoder(r.Body).Decode(&envelope); err != nil {
			http.Error(w, "bad", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if envelope.Method == "GetTask" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": 1,
				"result": map[string]any{
					"id":     "task-1",
					"status": map[string]any{"state": state},
					"artifacts": []map[string]any{{
						"parts": []map[string]any{{"kind": "text", "text": text}},
					}},
				},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"jsonrpc": "2.0", "id": 1,
			"result": map[string]any{"task": map[string]any{"id": "task-1", "status": map[string]any{"state": "working"}}},
		})
	}))
}

func gatewayFor(server *httptest.Server) *AgentGateway {
	return NewAgentGateway(a2acall.New(a2acall.Config{
		BaseURL: server.URL, APIKey: "sk-test", PollEvery: time.Millisecond, Budget: time.Second,
	}), nil)
}

func TestAgentGatewayReturnsTheStructuredOutput(t *testing.T) {
	server := agentServer(t, "completed", `{"verdict":"allow"}`)
	defer server.Close()

	object, err := gatewayFor(server).Prompt(context.Background(), "analytics-block-eval", "{}", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["verdict"] != "allow" {
		t.Fatalf("object = %+v", object)
	}
}

func TestAgentGatewayUnwrapsAFencedReply(t *testing.T) {
	server := agentServer(t, "completed", "```json\n{\"risk\":\"low\"}\n```")
	defer server.Close()

	object, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["risk"] != "low" {
		t.Fatalf("object = %+v", object)
	}
}

func TestAgentGatewayRejectsNonJSON(t *testing.T) {
	server := agentServer(t, "completed", "I could not evaluate this")
	defer server.Close()

	if _, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil); err == nil {
		t.Fatal("want an error for a non-JSON reply")
	}
}

func TestAgentGatewayRejectsAnEmptyReply(t *testing.T) {
	server := agentServer(t, "completed", "")
	defer server.Close()

	if _, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil); err == nil {
		t.Fatal("want an error for an empty reply")
	}
}

func TestAgentGatewaySurfacesAFailedTask(t *testing.T) {
	server := agentServer(t, "failed", "model unavailable")
	defer server.Close()

	if _, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil); err == nil {
		t.Fatal("want an error for a failed task")
	}
}

func TestAgentGatewayTargetsTheAnalyticsAgent(t *testing.T) {
	var path string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.Path
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"jsonrpc": "2.0", "id": 1,
			"result":    map[string]any{"task": map[string]any{"id": "task-1", "status": map[string]any{"state": "completed"}}},
			"artifacts": []map[string]any{{"parts": []map[string]any{{"text": "{}"}}}},
		})
	}))
	defer server.Close()

	_, _ = gatewayFor(server).Prompt(context.Background(), "p", "{}", nil)
	if path != "/a2a/analytics" {
		t.Fatalf("path = %q, want /a2a/analytics", path)
	}
}

func TestAgentGatewayNamesThePromptInMetadata(t *testing.T) {
	var seen string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Method string `json:"method"`
			Params struct {
				Metadata map[string]any `json:"metadata"`
			} `json:"params"`
		}
		_ = json.NewDecoder(r.Body).Decode(&envelope)
		if metadata, ok := envelope.Params.Metadata["prompt_id"].(string); ok {
			seen = metadata
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"jsonrpc": "2.0", "id": 1,
			"result": map[string]any{"task": map[string]any{"id": "t", "status": map[string]any{"state": "completed"}}},
		})
	}))
	defer server.Close()

	_, _ = gatewayFor(server).Prompt(context.Background(), "analytics-weekly", "{}", nil)
	if seen != "analytics-weekly" {
		t.Fatalf("prompt_id = %q", seen)
	}
}

func TestTrimFenceHandlesPlainReplies(t *testing.T) {
	if got := trimFence(`{"a":1}`); !strings.Contains(got, `"a"`) {
		t.Fatalf("trimFence = %q", got)
	}
}
