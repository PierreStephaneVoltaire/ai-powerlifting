package promptgate

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const (
	testBotID  = "bot/templates"
	testSecret = "test-webhook-secret"
)

var fixedNow = time.Unix(1760000000, 0)

type capturedRequest struct {
	path      string
	rawPath   string
	signature string
	timestamp string
	body      []byte
}

func webhookServer(t *testing.T, statusCode int, responseBody string, captured *capturedRequest) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if captured != nil {
			captured.path = r.URL.Path
			captured.rawPath = r.URL.EscapedPath()
			captured.signature = r.Header.Get(signatureHeader)
			captured.timestamp = r.Header.Get(timestampHeader)
			captured.body = body
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(statusCode)
		_, _ = io.WriteString(w, responseBody)
	}))
}

func gatewayFor(server *httptest.Server) *AgentGateway {
	return NewAgentGateway(Config{
		BaseURL:       server.URL,
		BotID:         testBotID,
		WebhookSecret: testSecret,
		Timeout:       time.Second,
		PollInterval:  time.Millisecond,
		Now:           func() time.Time { return fixedNow },
	})
}

func TestSendPostsSignedWebhookAndReturnsStructuredOutput(t *testing.T) {
	var captured capturedRequest
	server := webhookServer(t, http.StatusOK, `{"status":"succeeded","reply":"{\"verdict\":\"allow\"}"}`, &captured)
	defer server.Close()

	vars := map[string]any{"template": "hypertrophy"}
	object, err := gatewayFor(server).Send(context.Background(), "athlete_1", "template-evaluate", vars)
	if err != nil {
		t.Fatal(err)
	}
	if object["verdict"] != "allow" {
		t.Fatalf("object = %+v", object)
	}
	if captured.rawPath != "/api/agent/webhooks/custom/bot%2Ftemplates" {
		t.Fatalf("rawPath = %q", captured.rawPath)
	}
	wantSig, wantTS := SignWebhook(captured.body, testSecret, fixedNow)
	if captured.signature != wantSig || captured.timestamp != wantTS {
		t.Fatalf("headers = (%q, %q), want (%q, %q)", captured.signature, captured.timestamp, wantSig, wantTS)
	}
	if !strings.HasPrefix(captured.signature, "v1=") {
		t.Fatalf("signature missing v1= prefix: %q", captured.signature)
	}
	var payload map[string]any
	if err := json.Unmarshal(captured.body, &payload); err != nil {
		t.Fatal(err)
	}
	if payload["type"] != "message" || len(payload) != 2 {
		t.Fatalf("payload envelope = %+v", payload)
	}
	msg, ok := payload["message"].(map[string]any)
	if !ok {
		t.Fatalf("message missing: %+v", payload)
	}
	if msg["isDirect"] != true {
		t.Fatalf("isDirect = %+v", msg["isDirect"])
	}
	convID, _ := msg["conversationId"].(string)
	if !strings.HasPrefix(convID, "templates:athlete_1:template-evaluate:") || len(convID) > maxInboundIDLen {
		t.Fatalf("conversationId = %q", convID)
	}
	msgID, _ := msg["id"].(string)
	if msgID == "" || len(msgID) > maxInboundIDLen {
		t.Fatalf("id = %q", msgID)
	}
	user, _ := msg["user"].(map[string]any)
	if user["id"] != defaultWebhookOwnerID || user["name"] != "athlete_1" {
		t.Fatalf("user = %+v", user)
	}
	var prompt map[string]any
	text, _ := msg["text"].(string)
	if err := json.Unmarshal([]byte(text), &prompt); err != nil {
		t.Fatalf("prompt text not JSON: %v", err)
	}
	if prompt["task"] != "template-evaluate" {
		t.Fatalf("prompt = %+v", prompt)
	}
}

func TestSendPollsMessagesAfterAsyncAckWithSignedGET(t *testing.T) {
	var polls atomic.Int32
	var sentMsgID, sentConvID string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.EscapedPath() == "/api/agent/webhooks/custom/bot%2Ftemplates":
			raw, _ := io.ReadAll(r.Body)
			var payload map[string]any
			_ = json.Unmarshal(raw, &payload)
			msg := payload["message"].(map[string]any)
			sentMsgID, _ = msg["id"].(string)
			sentConvID, _ = msg["conversationId"].(string)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "webhook:direct:tpl"})
		case r.Method == http.MethodGet && r.URL.EscapedPath() == "/api/agent/webhooks/custom/bot%2Ftemplates/messages":
			if auth := r.Header.Get("Authorization"); auth != "" {
				t.Errorf("unexpected Authorization header: %q", auth)
			}
			search := "?" + r.URL.RawQuery
			wantSig, wantTS := SignWebhook([]byte(r.URL.EscapedPath()+search), testSecret, fixedNow)
			if r.Header.Get(signatureHeader) != wantSig || r.Header.Get(timestampHeader) != wantTS {
				t.Errorf("GET headers = (%q, %q), want (%q, %q)", r.Header.Get(signatureHeader), r.Header.Get(timestampHeader), wantSig, wantTS)
			}
			if r.URL.Query().Get("conversationId") != sentConvID || r.URL.Query().Get("isDirect") != "true" {
				t.Errorf("GET query = %q", r.URL.RawQuery)
			}
			n := polls.Add(1)
			if n == 1 {
				_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
					map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
				}})
				return
			}
			if n == 2 {
				_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
					map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
					map[string]any{"id": "out_tpl", "sender": "assistant", "text": "..."},
				}})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
				map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
				map[string]any{"id": "out_tpl", "sender": "assistant", "text": `{"stance":"approve"}`},
			}})
		default:
			http.Error(w, "unexpected", http.StatusNotFound)
		}
	}))
	defer server.Close()

	object, err := gatewayFor(server).Send(context.Background(), "athlete_1", "template-evaluate", nil)
	if err != nil {
		t.Fatal(err)
	}
	if polls.Load() != 3 {
		t.Fatalf("polls = %d, want 3", polls.Load())
	}
	if object["stance"] != "approve" {
		t.Fatalf("object = %+v", object)
	}
}

func TestSendUnwrapsAFencedReply(t *testing.T) {
	server := webhookServer(t, http.StatusOK, `{"content":"`+"```json\\n{\\\"risk\\\":\\\"low\\\"}\\n```"+`"}`, nil)
	defer server.Close()
	object, err := gatewayFor(server).Send(context.Background(), "a", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["risk"] != "low" {
		t.Fatalf("object = %+v", object)
	}
}

func TestSendReadsNestedResultContentAndDirectObject(t *testing.T) {
	nested := webhookServer(t, http.StatusOK, `{"result":{"content":"{\"stance\":\"continue\"}"}}`, nil)
	defer nested.Close()
	object, err := gatewayFor(nested).Send(context.Background(), "a", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["stance"] != "continue" {
		t.Fatalf("nested object = %+v", object)
	}

	direct := webhookServer(t, http.StatusOK, `{"stance":"monitor"}`, nil)
	defer direct.Close()
	object, err = gatewayFor(direct).Send(context.Background(), "a", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["stance"] != "monitor" {
		t.Fatalf("direct object = %+v", object)
	}
}

func TestSendRejectsNonJSONAndInvalidBodies(t *testing.T) {
	nonJSON := webhookServer(t, http.StatusOK, `{"reply":"nope"}`, nil)
	defer nonJSON.Close()
	if _, err := gatewayFor(nonJSON).Send(context.Background(), "a", "p", nil); err == nil {
		t.Fatal("want an error for non-JSON reply")
	}

	empty := webhookServer(t, http.StatusOK, "", nil)
	defer empty.Close()
	if _, err := gatewayFor(empty).Send(context.Background(), "a", "p", nil); !errors.Is(err, ErrNoToolCall) {
		t.Fatalf("want ErrNoToolCall for empty body, got %v", err)
	}
}

func TestSendRejectsFailedAndHTTPErrors(t *testing.T) {
	failed := webhookServer(t, http.StatusOK, `{"status":"failed","error":"down"}`, nil)
	defer failed.Close()
	if _, err := gatewayFor(failed).Send(context.Background(), "a", "p", nil); err == nil || !strings.Contains(err.Error(), "down") {
		t.Fatalf("want failure error containing 'down', got %v", err)
	}

	badStatus := webhookServer(t, http.StatusBadGateway, `{"error":"gateway unavailable"}`, nil)
	defer badStatus.Close()
	if _, err := gatewayFor(badStatus).Send(context.Background(), "a", "p", nil); err == nil || !strings.Contains(err.Error(), "502") {
		t.Fatalf("want HTTP 502 error, got %v", err)
	}
}

func TestSendTimesOutWhenAsyncReplyNeverArrives(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodPost {
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "queued"})
			return
		}
		_ = json.NewEncoder(w).Encode([]any{})
	}))
	defer server.Close()

	gateway := NewAgentGateway(Config{
		BaseURL:       server.URL,
		BotID:         testBotID,
		WebhookSecret: testSecret,
		Timeout:       20 * time.Millisecond,
		PollInterval:  2 * time.Millisecond,
	})
	if _, err := gateway.Send(context.Background(), "a", "p", nil); !errors.Is(err, ErrRunTimedOut) {
		t.Fatalf("err = %v, want ErrRunTimedOut", err)
	}
}

func TestSendFailsClosedWhenUnconfigured(t *testing.T) {
	gateway := NewAgentGateway(Config{BaseURL: "http://example.test"})
	if _, err := gateway.Send(context.Background(), "a", "p", nil); !errors.Is(err, ErrWebhookDisabled) {
		t.Fatalf("want ErrWebhookDisabled, got %v", err)
	}
}

func TestNewAgentGatewayFromEnv(t *testing.T) {
	envMap := map[string]string{
		"LOBEHUB_BASE_URL":           "http://lobechat.local:3210/",
		"LOBEHUB_BOT_ID":             "coach-bot",
		"LOBEHUB_WEBHOOK_SECRET":     "env-secret",
		"LOBEHUB_REQUEST_TIMEOUT_MS": "2500",
		"LOBEHUB_POLL_INTERVAL_MS":   "350",
		"LOBEHUB_WEBHOOK_OWNER_ID":   "owner-override",
	}
	gateway := NewAgentGatewayFromEnv(func(key string) string { return envMap[key] })
	if gateway.baseURL != "http://lobechat.local:3210" || gateway.botID != "coach-bot" || gateway.secret != "env-secret" || gateway.ownerID != "owner-override" || gateway.timeout != 2500*time.Millisecond || gateway.pollInterval != 350*time.Millisecond {
		t.Fatalf("unexpected gateway config: %+v", gateway)
	}
}
