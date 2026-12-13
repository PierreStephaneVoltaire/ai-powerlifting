package promptgate

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	a2acall "powerlifting/a2acall"
)

func serverFor(t *testing.T, state, text string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Method string `json:"method"`
		}
		_ = json.NewDecoder(r.Body).Decode(&envelope)
		w.Header().Set("Content-Type", "application/json")
		if envelope.Method == "GetTask" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": 1,
				"result": map[string]any{
					"id":        "t",
					"status":    map[string]any{"state": state},
					"artifacts": []map[string]any{{"parts": []map[string]any{{"text": text}}}},
				},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"jsonrpc": "2.0", "id": 1,
			"result": map[string]any{"task": map[string]any{"id": "t", "status": map[string]any{"state": "working"}}},
		})
	}))
}

func gatewayFor(server *httptest.Server) *AgentGateway {
	return NewAgentGateway(a2acall.New(a2acall.Config{BaseURL: server.URL, APIKey: "sk", PollEvery: time.Millisecond, Budget: time.Second}), nil)
}

func TestSendReturnsTheStructuredOutput(t *testing.T) {
	server := serverFor(t, "completed", `{"verdict":"allow"}`)
	defer server.Close()
	object, err := gatewayFor(server).Send(context.Background(), "athlete_1", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["verdict"] != "allow" {
		t.Fatalf("object = %+v", object)
	}
}

func TestSendUnwrapsAFencedReply(t *testing.T) {
	server := serverFor(t, "completed", "```json\n{\"risk\":\"low\"}\n```")
	defer server.Close()
	object, err := gatewayFor(server).Send(context.Background(), "a", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["risk"] != "low" {
		t.Fatalf("object = %+v", object)
	}
}

func TestSendRejectsNonJSON(t *testing.T) {
	server := serverFor(t, "completed", "nope")
	defer server.Close()
	if _, err := gatewayFor(server).Send(context.Background(), "a", "p", nil); err == nil {
		t.Fatal("want an error")
	}
}

func TestSendRejectsAFailedTask(t *testing.T) {
	server := serverFor(t, "failed", "down")
	defer server.Close()
	if _, err := gatewayFor(server).Send(context.Background(), "a", "p", nil); err == nil {
		t.Fatal("want an error")
	}
}

func TestSendRejectsAnEmptyReply(t *testing.T) {
	server := serverFor(t, "completed", "")
	defer server.Close()
	if _, err := gatewayFor(server).Send(context.Background(), "a", "p", nil); err == nil {
		t.Fatal("want an error")
	}
}
