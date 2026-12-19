package a2a

import (
	"context"
	"crypto/tls"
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
	var bodies []map[string]any
	litellm := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		headers = r.Header.Clone()
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		bodies = append(bodies, body)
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
			ID:        "msg-1",
			ContextID: "chat_42",
			Role:      a2a.MessageRoleUser,
			Parts:     a2a.ContentParts{a2a.NewTextPart("how is progression")},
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
	if headers.Get("x-litellm-session-id") != "chat_42" {
		t.Fatalf("x-litellm-session-id = %q, want chat_42", headers.Get("x-litellm-session-id"))
	}
	var sawChatMetadata bool
	for _, body := range bodies {
		metadata, _ := body["metadata"].(map[string]any)
		if metadata == nil {
			continue
		}
		if metadata["chat_id"] == "chat_42" && metadata["session_id"] == "chat_42" && metadata["conversation_id"] == nil {
			sawChatMetadata = true
		}
	}
	if !sawChatMetadata {
		t.Fatal("no LLM request carried metadata.chat_id/session_id = chat_42")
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
	tests := []struct {
		name          string
		publicURL     string
		requestHost   string
		requestHeader string
		requestTLS    bool
		wantEndpoint  string
		wantName      string
		wantDesc      string
	}{
		{
			name:          "PublicURL override",
			publicURL:     "https://assistant.example.test:8080",
			requestHost:   "ignored.example.test",
			requestHeader: "",
			requestTLS:    false,
			wantEndpoint:  "https://assistant.example.test:8080/a2a/analytics",
			wantName:      "pl-analytics",
			wantDesc:      "Analytics agent",
		},
		{
			name:          "X-Forwarded-Proto header",
			publicURL:     "",
			requestHost:   "assistant.example.test:8080",
			requestHeader: "https",
			requestTLS:    false,
			wantEndpoint:  "https://assistant.example.test:8080/a2a/analytics",
			wantName:      "pl-analytics",
			wantDesc:      "Analytics agent",
		},
		{
			name:          "X-Forwarded-Proto with comma",
			publicURL:     "",
			requestHost:   "assistant.example.test:8080",
			requestHeader: "http, https",
			requestTLS:    false,
			wantEndpoint:  "http://assistant.example.test:8080/a2a/analytics",
			wantName:      "pl-analytics",
			wantDesc:      "Analytics agent",
		},
		{
			name:          "TLS without header",
			publicURL:     "",
			requestHost:   "assistant.example.test:8080",
			requestHeader: "",
			requestTLS:    true,
			wantEndpoint:  "https://assistant.example.test:8080/a2a/analytics",
			wantName:      "pl-analytics",
			wantDesc:      "Analytics agent",
		},
		{
			name:          "HTTP without header or TLS",
			publicURL:     "",
			requestHost:   "assistant.example.test:8080",
			requestHeader: "",
			requestTLS:    false,
			wantEndpoint:  "http://assistant.example.test:8080/a2a/analytics",
			wantName:      "pl-analytics",
			wantDesc:      "Analytics agent",
		},
		{
			name:          "empty host falls back to relative path",
			publicURL:     "",
			requestHost:   "",
			requestHeader: "",
			requestTLS:    false,
			wantEndpoint:  "/a2a/analytics",
			wantName:      "pl-analytics",
			wantDesc:      "Analytics agent",
		},
		{
			name:          "empty spec name falls back to domain name",
			publicURL:     "",
			requestHost:   "assistant.example.test:8080",
			requestHeader: "",
			requestTLS:    false,
			wantEndpoint:  "http://assistant.example.test:8080/a2a/analytics",
			wantName:      "analytics",
			wantDesc:      "",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			agentName := "pl-analytics"
			agentDesc := "Analytics agent"
			if tt.wantName == "analytics" && tt.wantDesc == "" {
				agentName = ""
				agentDesc = ""
			}
			server := &Server{
				Agents: map[string]Agent{
					"analytics": {
						Name:        agentName,
						Description: agentDesc,
						Tags:        []string{"domain", "analytics"},
					},
				},
				BaseURL:   "http://litellm.invalid",
				AppName:   "pl-assistant",
				Sessions:  session.InMemoryService(),
				PublicURL: tt.publicURL,
			}
			for _, path := range []string{
				"/a2a/analytics/.well-known/agent-card.json",
				"/a2a/analytics/.well-known/agent.json",
			} {
				req := httptest.NewRequest(http.MethodGet, "http://"+tt.requestHost+path, nil)
				if tt.requestTLS {
					req.TLS = &tls.ConnectionState{}
				}
				if tt.requestHeader != "" {
					req.Header.Set("X-Forwarded-Proto", tt.requestHeader)
				}
				if tt.requestHost == "" {
					req.Host = ""
					req.URL.Scheme = ""
					req.URL.Host = ""
				}
				recorder := httptest.NewRecorder()
				server.Handler().ServeHTTP(recorder, req)
				if recorder.Code != http.StatusOK {
					t.Fatalf("%s: status = %d, want 200", path, recorder.Code)
				}
				var card a2a.AgentCard
				if err := json.Unmarshal(recorder.Body.Bytes(), &card); err != nil {
					t.Fatalf("%s: decode: %v", path, err)
				}
				if card.Name != tt.wantName {
					t.Fatalf("%s: name = %q, want %q", path, card.Name, tt.wantName)
				}
				if card.Description != tt.wantDesc {
					t.Fatalf("%s: description = %q, want %q", path, card.Description, tt.wantDesc)
				}
				if len(card.SupportedInterfaces) != 1 {
					t.Fatalf("%s: interfaces = %d, want 1", path, len(card.SupportedInterfaces))
				}
				iface := card.SupportedInterfaces[0]
				if iface.URL != tt.wantEndpoint {
					t.Fatalf("%s: url = %q, want %q", path, iface.URL, tt.wantEndpoint)
				}
				if iface.ProtocolVersion != a2a.Version {
					t.Fatalf("%s: protocolVersion = %q, want %q", path, iface.ProtocolVersion, a2a.Version)
				}
			}
		})
	}
}
