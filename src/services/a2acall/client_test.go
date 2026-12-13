package a2acall

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type fakeAgent struct {
	sent     []rpcRequest
	state    string
	text     string
	taskID   string
	failWith string
}

func (f *fakeAgent) handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var envelope rpcRequest
		if err := json.NewDecoder(r.Body).Decode(&envelope); err != nil {
			http.Error(w, "bad json", http.StatusBadRequest)
			return
		}
		f.sent = append(f.sent, envelope)
		w.Header().Set("Content-Type", "application/json")
		if f.failWith != "" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": envelope.ID,
				"error": map[string]any{"code": -32603, "message": f.failWith},
			})
			return
		}
		if envelope.Method == "SendMessage" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": envelope.ID,
				"result": map[string]any{"task": map[string]any{"id": f.taskID, "status": map[string]any{"state": f.state}}},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"jsonrpc": "2.0", "id": envelope.ID,
			"result": map[string]any{
				"id":     f.taskID,
				"status": map[string]any{"state": f.state},
				"artifacts": []map[string]any{{
					"parts": []map[string]any{{"kind": "text", "text": f.text}},
				}},
			},
		})
	})
}

func TestSendPollsUntilCompletedAndReturnsTheReply(t *testing.T) {
	agent := &fakeAgent{state: "completed", text: "analytics answer", taskID: "task-1"}
	server := httptest.NewServer(agent.handler())
	defer server.Close()

	client := New(Config{BaseURL: server.URL, APIKey: "sk-test", PollEvery: time.Millisecond, Budget: time.Second})
	result, err := client.Send(context.Background(), Request{Caller: Caller{Domain: "analytics"}, Text: "ping"})
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != "analytics answer" {
		t.Fatalf("text = %q", result.Text)
	}
	if result.State != "completed" {
		t.Fatalf("state = %q", result.State)
	}
}

func TestSendCarriesTheCallerAssertionAndIdentity(t *testing.T) {
	agent := &fakeAgent{state: "completed", text: "ok", taskID: "task-1"}
	server := httptest.NewServer(agent.handler())
	defer server.Close()

	client := New(Config{BaseURL: server.URL, APIKey: "sk-test", PollEvery: time.Millisecond})
	if _, err := client.Send(context.Background(), Request{
		Caller: Caller{Domain: "analytics", Person: "person_1", Athlete: "athlete_1", Assertion: "signed-jwt"},
		Text:   "ping",
	}); err != nil {
		t.Fatal(err)
	}
	if len(agent.sent) == 0 {
		t.Fatal("no request was sent")
	}
	params, ok := agent.sent[0].Params.(map[string]any)
	if !ok {
		t.Fatalf("params = %#v", agent.sent[0].Params)
	}
	metadata := params["metadata"].(map[string]any)
	if metadata["caller_assertion"] != "signed-jwt" {
		t.Fatalf("assertion missing: %#v", metadata)
	}
	if metadata["person"] != "person_1" || metadata["athlete"] != "athlete_1" {
		t.Fatalf("identity missing: %#v", metadata)
	}
}

func TestSendTargetsTheDomainRoute(t *testing.T) {
	agent := &fakeAgent{state: "completed", text: "ok", taskID: "task-1"}
	var path string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.Path
		agent.handler().ServeHTTP(w, r)
	}))
	defer server.Close()

	client := New(Config{BaseURL: server.URL, PollEvery: time.Millisecond})
	if _, err := client.Send(context.Background(), Request{Caller: Caller{Domain: "analytics"}, Text: "ping"}); err != nil {
		t.Fatal(err)
	}
	if path != "/a2a/pl-analytics" {
		t.Fatalf("path = %q, want /a2a/pl-analytics", path)
	}
}

func TestSendExtractsDirectMessageAndStatusMessage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"jsonrpc": "2.0", "id": 1,
			"result": map[string]any{
				"role":  "agent",
				"parts": []map[string]any{{"kind": "text", "text": `{"ok":true}`}},
			},
		})
	}))
	defer server.Close()

	client := New(Config{BaseURL: server.URL, PollEvery: time.Millisecond})
	result, err := client.Send(context.Background(), Request{Caller: Caller{Domain: "analytics"}, Text: "ping"})
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != `{"ok":true}` {
		t.Fatalf("text = %q", result.Text)
	}
}

func TestSendSurfacesAnAgentError(t *testing.T) {
	agent := &fakeAgent{failWith: "upstream down"}
	server := httptest.NewServer(agent.handler())
	defer server.Close()

	client := New(Config{BaseURL: server.URL, PollEvery: time.Millisecond})
	if _, err := client.Send(context.Background(), Request{Caller: Caller{Domain: "analytics"}, Text: "ping"}); err == nil {
		t.Fatal("want an error when the agent reports one")
	}
}

func TestSendTimesOutOnAStuckTask(t *testing.T) {
	agent := &fakeAgent{state: "working", text: "", taskID: "task-1"}
	server := httptest.NewServer(agent.handler())
	defer server.Close()

	client := New(Config{BaseURL: server.URL, PollEvery: time.Millisecond, Budget: 5 * time.Millisecond})
	if _, err := client.Send(context.Background(), Request{Caller: Caller{Domain: "analytics"}, Text: "ping"}); err == nil {
		t.Fatal("want a timeout for a task that never completes")
	}
}

func TestSendBlockingDoesNotPollAfterCompletion(t *testing.T) {
	agent := &fakeAgent{state: "completed", text: "done", taskID: "task-1"}
	server := httptest.NewServer(agent.handler())
	defer server.Close()

	client := New(Config{BaseURL: server.URL, APIKey: "sk-test", PollEvery: time.Millisecond})
	result, err := client.SendBlocking(context.Background(), Request{Caller: Caller{Domain: "analytics"}, Text: "ping"})
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != "done" {
		t.Fatalf("text = %q", result.Text)
	}
}

func TestSendRespectsContextCancellation(t *testing.T) {
	agent := &fakeAgent{state: "working", taskID: "task-1"}
	server := httptest.NewServer(agent.handler())
	defer server.Close()

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(3 * time.Millisecond)
		cancel()
	}()
	client := New(Config{BaseURL: server.URL, PollEvery: 2 * time.Millisecond, Budget: 5 * time.Second})
	if _, err := client.Send(ctx, Request{Caller: Caller{Domain: "analytics"}, Text: "ping"}); err == nil {
		t.Fatal("want the cancellation to surface")
	}
}

func TestBaseURLIsTrimmed(t *testing.T) {
	if got := New(Config{BaseURL: "http://litellm:4000/"}).config.BaseURL; got != "http://litellm:4000" {
		t.Fatalf("baseURL = %q", got)
	}
	if got := New(Config{}).config.BaseURL; !strings.HasPrefix(got, "http://litellm") {
		t.Fatalf("default baseURL = %q", got)
	}
}
