package promptgate

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"powerlifting/liftprofiles/internal/cache"
)

const (
	testBotID   = "bot/lift-profiles"
	testSecret  = "test-webhook-secret"
	testAgentID = "agt_nolift_main"
)

var fixedNow = time.Unix(1760000000, 0)

type capturedRequest struct {
	method      string
	rawPath     string
	contentType string
	signature   string
	timestamp   string
	body        []byte
}

func webhookServer(t *testing.T, statusCode int, responseBody string, captured *capturedRequest) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if captured != nil {
			captured.method = r.Method
			captured.rawPath = r.URL.EscapedPath()
			captured.contentType = r.Header.Get("Content-Type")
			captured.signature = r.Header.Get(headerSignature)
			captured.timestamp = r.Header.Get(headerTimestamp)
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
		AgentID:       testAgentID,
		Timeout:       2 * time.Second,
		Now:           func() time.Time { return fixedNow },
	})
}

func expectedSignature(rawBody []byte, secret, timestamp string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

func TestSendSignsWebhookAndReturnsStructuredOutput(t *testing.T) {
	var got capturedRequest
	server := webhookServer(t, http.StatusOK, `{"reply":"{\"verdict\":\"allow\"}"}`, &got)
	defer server.Close()

	vars := map[string]any{"lift": "squat"}
	object, err := gatewayFor(server).Send(context.Background(), "athlete_1", "suggest_profile", vars)
	if err != nil {
		t.Fatal(err)
	}
	if object["verdict"] != "allow" {
		t.Fatalf("object = %+v", object)
	}
	if got.method != http.MethodPost {
		t.Fatalf("method = %q, want POST", got.method)
	}
	if got.rawPath != "/api/agent/webhooks/custom/bot%2Flift-profiles" {
		t.Fatalf("rawPath = %q", got.rawPath)
	}
	if got.contentType != "application/json" {
		t.Fatalf("contentType = %q", got.contentType)
	}
	if got.timestamp != "1760000000" {
		t.Fatalf("timestamp = %q", got.timestamp)
	}
	wantSig := expectedSignature(got.body, testSecret, got.timestamp)
	if got.signature != wantSig {
		t.Fatalf("signature = %q, want %q", got.signature, wantSig)
	}

	var payload map[string]any
	if err := json.Unmarshal(got.body, &payload); err != nil {
		t.Fatalf("unmarshal payload: %v", err)
	}
	if payload["event"] != "message.created" || payload["botId"] != testBotID {
		t.Fatalf("payload envelope = %+v", payload)
	}
	wantConvID := "domain:lift_profiles:athlete_1:suggest_profile"
	if payload["conversationId"] != wantConvID || payload["topicId"] != wantConvID {
		t.Fatalf("conversation/topic = %+v", payload)
	}
	meta, ok := payload["metadata"].(map[string]any)
	if !ok {
		t.Fatalf("metadata missing: %+v", payload)
	}
	if meta["domain"] != "lift_profiles" || meta["scope"] != "lift_profiles" || meta["kind"] != "domain" {
		t.Fatalf("metadata domain fields = %+v", meta)
	}
	if meta["athlete"] != "athlete_1" || meta["person"] != "athlete_1" || meta["task"] != "suggest_profile" {
		t.Fatalf("metadata caller fields = %+v", meta)
	}
	if meta["agentId"] != testAgentID {
		t.Fatalf("metadata agentId = %+v", meta["agentId"])
	}
}

func TestSendUsesSystemSubjectFallbackWhenAthleteEmpty(t *testing.T) {
	var got capturedRequest
	server := webhookServer(t, http.StatusOK, `{"ok":true,"result":{"score":0.8}}`, &got)
	defer server.Close()

	object, err := gatewayFor(server).Send(context.Background(), "  ", "estimate_stimulus", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["score"] != 0.8 {
		t.Fatalf("object = %+v", object)
	}
	var payload map[string]any
	if err := json.Unmarshal(got.body, &payload); err != nil {
		t.Fatal(err)
	}
	meta := payload["metadata"].(map[string]any)
	if meta["athlete"] != "system:lift_profiles" || meta["person"] != "system:lift_profiles" {
		t.Fatalf("metadata = %+v", meta)
	}
}

func TestSendUnwrapsFencedAndNestedReplies(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
	}{
		{name: "fenced reply", body: `{"reply":"` + "```json\\n{\\\"risk\\\":\\\"low\\\"}\\n```" + `"}`, want: "low"},
		{name: "content string", body: `{"content":"{\"risk\":\"med\"}"}`, want: "med"},
		{name: "text string", body: `{"text":"{\"risk\":\"high\"}"}`, want: "high"},
		{name: "result content", body: `{"result":{"content":"{\"risk\":\"nested\"}"}}`, want: "nested"},
		{name: "direct object", body: `{"risk":"direct"}`, want: "direct"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := webhookServer(t, http.StatusOK, tc.body, nil)
			defer server.Close()
			object, err := gatewayFor(server).Send(context.Background(), "a", "p", nil)
			if err != nil {
				t.Fatal(err)
			}
			if object["risk"] != tc.want {
				t.Fatalf("risk = %v, want %q", object["risk"], tc.want)
			}
		})
	}
}

func TestForDispatchesThroughSend(t *testing.T) {
	var got capturedRequest
	server := webhookServer(t, http.StatusOK, `{"result":"{\"accepted\":true}"}`, &got)
	defer server.Close()

	infer := gatewayFor(server).For("athlete_2", "lift_profile_suggest")
	object, err := infer(context.Background(), cache.Request{
		PromptID:  "lift_profile_suggest",
		Variables: map[string]any{"exercise": "deadlift"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if object["accepted"] != true {
		t.Fatalf("object = %+v", object)
	}
	if !strings.Contains(string(got.body), "deadlift") {
		t.Fatalf("body missing variables: %s", string(got.body))
	}
}

func TestSendRejectsInvalidAndFailureResponses(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
		want   error
	}{
		{name: "http 502", status: http.StatusBadGateway, body: `{"error":"upstream down"}`},
		{name: "non-json response", status: http.StatusOK, body: `not-json`},
		{name: "empty response", status: http.StatusOK, body: ``, want: ErrNoToolCall},
		{name: "ack only response", status: http.StatusAccepted, body: `{"ok":true,"status":"ok","topicId":"t1"}`, want: ErrNoToolCall},
		{name: "queued pending status", status: http.StatusAccepted, body: `{"status":"queued","topicId":"t1"}`},
		{name: "failed status", status: http.StatusOK, body: `{"status":"failed","error":"agent crashed"}`},
		{name: "error object field", status: http.StatusOK, body: `{"error":{"message":"tool denied"}}`},
		{name: "empty inner reply", status: http.StatusOK, body: `{"reply":""}`, want: ErrNoToolCall},
		{name: "non-json inner reply", status: http.StatusOK, body: `{"reply":"nope"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := webhookServer(t, tc.status, tc.body, nil)
			defer server.Close()
			_, err := gatewayFor(server).Send(context.Background(), "a", "p", nil)
			if err == nil {
				t.Fatal("want an error")
			}
			if tc.want != nil && !errors.Is(err, tc.want) {
				t.Fatalf("err = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestSendFailsClosedWhenUnconfigured(t *testing.T) {
	gw := NewAgentGateway(Config{BaseURL: "http://example.invalid", BotID: "", WebhookSecret: "sec"})
	if _, err := gw.Send(context.Background(), "a", "p", nil); !errors.Is(err, ErrWebhookDisabled) {
		t.Fatalf("missing botID err = %v, want %v", err, ErrWebhookDisabled)
	}
	gw = NewAgentGateway(Config{BaseURL: "http://example.invalid", BotID: "bot_1", WebhookSecret: ""})
	if _, err := gw.Send(context.Background(), "a", "p", nil); !errors.Is(err, ErrWebhookDisabled) {
		t.Fatalf("missing secret err = %v, want %v", err, ErrWebhookDisabled)
	}
}

func TestNewAgentGatewayFromEnvDefaultsAndOverrides(t *testing.T) {
	env := map[string]string{
		"LOBEHUB_BOT_ID":         "bot_1",
		"LOBEHUB_WEBHOOK_SECRET": "sec_1",
	}
	gw := NewAgentGatewayFromEnv(func(k string) string { return env[k] })
	if gw.baseURL != defaultBaseURL {
		t.Fatalf("baseURL = %q, want %q", gw.baseURL, defaultBaseURL)
	}
	if gw.timeout != defaultTimeout {
		t.Fatalf("timeout = %v, want %v", gw.timeout, defaultTimeout)
	}

	env["LOBEHUB_BASE_URL"] = "http://lobechat.local:3210/"
	env["LOBEHUB_AGENT_ID"] = "agt_1"
	env["LOBEHUB_RUN_TIMEOUT_SECONDS"] = "600"
	gw = NewAgentGatewayFromEnv(func(k string) string { return env[k] })
	if gw.baseURL != "http://lobechat.local:3210" || gw.agentID != "agt_1" || gw.timeout != 600*time.Second {
		t.Fatalf("unexpected env config: baseURL=%q agentID=%q timeout=%v", gw.baseURL, gw.agentID, gw.timeout)
	}

	env["LOBEHUB_REQUEST_TIMEOUT_MS"] = "4500"
	gw = NewAgentGatewayFromEnv(func(k string) string { return env[k] })
	if gw.timeout != 4500*time.Millisecond {
		t.Fatalf("timeout = %v, want 4500ms", gw.timeout)
	}
}
