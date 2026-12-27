package promptgate

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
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
	if payload["event"] != "message.created" || payload["botId"] != testBotID {
		t.Fatalf("payload = %+v", payload)
	}
	metadata, _ := payload["metadata"].(map[string]any)
	if metadata["domain"] != "templates" || metadata["kind"] != "domain" || metadata["task"] != "template-evaluate" || metadata["athlete"] != "athlete_1" || metadata["person"] != "athlete_1" {
		t.Fatalf("metadata = %+v", metadata)
	}
	if _, hasTools := payload["tools"]; hasTools {
		t.Fatalf("webhook payload must leave tools attached to LobeHub agent: %+v", payload)
	}
	var prompt map[string]any
	text, _ := payload["text"].(string)
	if err := json.Unmarshal([]byte(text), &prompt); err != nil {
		t.Fatalf("prompt text not JSON: %v", err)
	}
	if prompt["task"] != "template-evaluate" {
		t.Fatalf("prompt = %+v", prompt)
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

	ackOnly := webhookServer(t, http.StatusAccepted, `{"ok":true,"topicId":"topic-42"}`, nil)
	defer ackOnly.Close()
	if _, err := gatewayFor(ackOnly).Send(context.Background(), "a", "p", nil); !errors.Is(err, ErrNoToolCall) {
		t.Fatalf("want ErrNoToolCall for ack-only body, got %v", err)
	}
}

func TestSendRejectsFailedNonTerminalAndHTTPErrors(t *testing.T) {
	failed := webhookServer(t, http.StatusOK, `{"status":"failed","error":"down"}`, nil)
	defer failed.Close()
	if _, err := gatewayFor(failed).Send(context.Background(), "a", "p", nil); err == nil || !strings.Contains(err.Error(), "down") {
		t.Fatalf("want failure error containing 'down', got %v", err)
	}

	pending := webhookServer(t, http.StatusAccepted, `{"status":"queued"}`, nil)
	defer pending.Close()
	if _, err := gatewayFor(pending).Send(context.Background(), "a", "p", nil); err == nil {
		t.Fatal("want error for non-terminal status")
	}

	badStatus := webhookServer(t, http.StatusBadGateway, `{"error":"gateway unavailable"}`, nil)
	defer badStatus.Close()
	if _, err := gatewayFor(badStatus).Send(context.Background(), "a", "p", nil); err == nil || !strings.Contains(err.Error(), "502") {
		t.Fatalf("want HTTP 502 error, got %v", err)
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
	}
	gateway := NewAgentGatewayFromEnv(func(key string) string { return envMap[key] })
	if gateway.baseURL != "http://lobechat.local:3210" || gateway.botID != "coach-bot" || gateway.secret != "env-secret" || gateway.timeout != 2500*time.Millisecond {
		t.Fatalf("unexpected gateway config: %+v", gateway)
	}
}
