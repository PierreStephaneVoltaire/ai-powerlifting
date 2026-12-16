package a2a

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"google.golang.org/adk/v2/session"

	"powerlifting/assistant/internal/adk"
)

func TestServerRoutesDomainAgentAndForwardsIdentity(t *testing.T) {
	var headers http.Header
	litellm := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		headers = r.Header.Clone()
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		_ = body
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"resp-1","object":"chat.completion","created":0,"model":"pl-analytics","choices":[{"index":0,"finish_reason":"stop","message":{"role":"assistant","content":"analytics ready"}}]}`))
	}))
	defer litellm.Close()

	server := &Server{
		Agents: map[string]Agent{
			"analytics": {
				Name:        "pl-analytics",
				Description: "Analytics",
				Instruction: "Reply briefly.",
				Model:       "pl-analytics",
				Tags:        []string{"analytics"},
			},
		},
		Log:      slog.New(slog.NewTextHandler(io.Discard, nil)),
		BaseURL:  litellm.URL,
		APIKey:   "sk-test",
		AppName:  "pl-assistant",
		Sessions: session.InMemoryService(),
	}

	params, err := json.Marshal(a2a.SendMessageRequest{
		Message: &a2a.Message{
			ID:    "msg-1",
			Role:  a2a.MessageRoleUser,
			Parts: a2a.ContentParts{a2a.NewTextPart("how is progression")},
			Metadata: map[string]any{
				"person":  "person_1",
				"athlete": "athlete_1",
				"source":  "analytics-ai",
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": json.RawMessage(params)})
	if err != nil {
		t.Fatal(err)
	}

	request, err := http.NewRequest(http.MethodPost, "/a2a/analytics", strings.NewReader(string(body)))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("A2A-Version", "1.0")
	recorder := httptest.NewRecorder()
	server.Handler().ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.Code)
	}
	var envelope struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode: %v (%s)", err, recorder.Body.String())
	}
	if envelope.Error != nil {
		t.Fatalf("jsonrpc error: %s", envelope.Error.Message)
	}
	if headers.Get("x-litellm-customer-id") != "athlete_1" {
		t.Fatalf("x-litellm-customer-id = %q, want athlete_1", headers.Get("x-litellm-customer-id"))
	}
	if headers.Get("x-litellm-tags") == "" {
		t.Fatal("x-litellm-tags missing")
	}
}

func TestServerUnknownDomainIs404(t *testing.T) {
	server := &Server{Agents: map[string]Agent{}, Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	request := httptest.NewRequest(http.MethodPost, "/a2a/nope", strings.NewReader("{}"))
	recorder := httptest.NewRecorder()
	server.Handler().ServeHTTP(recorder, request)
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", recorder.Code)
	}
}

func TestServerWithoutModelReportsUnavailable(t *testing.T) {
	server := &Server{
		Agents:   map[string]Agent{"analytics": {Name: "pl-analytics"}},
		BaseURL:  "http://litellm.invalid",
		AppName:  "pl-assistant",
		Sessions: session.InMemoryService(),
	}
	request := httptest.NewRequest(http.MethodPost, "/a2a/analytics", strings.NewReader("{}"))
	recorder := httptest.NewRecorder()
	server.Handler().ServeHTTP(recorder, request)
	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", recorder.Code)
	}
}

func TestAgentSpecRejectsEmptyModel(t *testing.T) {
	if _, err := adk.NewAgent(context.Background(), adk.AgentSpec{Name: "pl-analytics"}, adk.AgentConfig{BaseURL: "http://litellm.invalid", APIKey: "sk"}); err == nil {
		t.Fatal("want error for empty model")
	}
}

func TestServerServesAgentCard(t *testing.T) {
	server := &Server{
		Agents: map[string]Agent{
			"analytics": {
				Name:        "pl-analytics",
				Description: "NoLift analytics domain agent",
				Tags:        []string{"domain", "analytics"},
			},
		},
		BaseURL:  "http://litellm.invalid",
		AppName:  "pl-assistant",
		Sessions: session.InMemoryService(),
	}
	for _, path := range []string{
		"/a2a/analytics/.well-known/agent-card.json",
		"/a2a/analytics/.well-known/agent.json",
	} {
		request := httptest.NewRequest(http.MethodGet, "http://pl-assistant.powerlifting.svc.cluster.local:8000"+path, nil)
		recorder := httptest.NewRecorder()
		server.Handler().ServeHTTP(recorder, request)
		if recorder.Code != http.StatusOK {
			t.Fatalf("%s: status = %d, want 200", path, recorder.Code)
		}
		var card a2a.AgentCard
		if err := json.Unmarshal(recorder.Body.Bytes(), &card); err != nil {
			t.Fatalf("%s: decode: %v", path, err)
		}
		if card.Name != "pl-analytics" {
			t.Fatalf("%s: name = %q, want pl-analytics", path, card.Name)
		}
		if len(card.SupportedInterfaces) != 1 {
			t.Fatalf("%s: interfaces = %d, want 1", path, len(card.SupportedInterfaces))
		}
		iface := card.SupportedInterfaces[0]
		if iface.URL != "http://pl-assistant.powerlifting.svc.cluster.local:8000/a2a/analytics" {
			t.Fatalf("%s: url = %q", path, iface.URL)
		}
		if iface.ProtocolVersion != a2a.Version {
			t.Fatalf("%s: protocolVersion = %q, want %q", path, iface.ProtocolVersion, a2a.Version)
		}
	}
}
