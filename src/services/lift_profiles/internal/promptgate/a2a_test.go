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
	"sync/atomic"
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
		PollInterval:  time.Millisecond,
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
	if !strings.HasPrefix(convID, "domain:lift_profiles:athlete_1:suggest_profile:") || len(convID) > maxInboundIDLen {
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
}

func TestSendPollsMessagesAfterAsyncAckWithSignedGET(t *testing.T) {
	var polls atomic.Int32
	var sentMsgID, sentConvID string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.EscapedPath() == "/api/agent/webhooks/custom/bot%2Flift-profiles":
			raw, _ := io.ReadAll(r.Body)
			var payload map[string]any
			_ = json.Unmarshal(raw, &payload)
			msg := payload["message"].(map[string]any)
			sentMsgID, _ = msg["id"].(string)
			sentConvID, _ = msg["conversationId"].(string)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "webhook:direct:lp"})
		case r.Method == http.MethodGet && r.URL.EscapedPath() == "/api/agent/webhooks/custom/bot%2Flift-profiles/messages":
			if auth := r.Header.Get("Authorization"); auth != "" {
				t.Errorf("unexpected Authorization header: %q", auth)
			}
			ts := r.Header.Get(headerTimestamp)
			sig := r.Header.Get(headerSignature)
			search := "?" + r.URL.RawQuery
			wantSig := expectedSignature([]byte(r.URL.EscapedPath()+search), testSecret, ts)
			if sig != wantSig {
				t.Errorf("GET signature = %q, want %q", sig, wantSig)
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
					map[string]any{"id": "out_lp", "isBot": true, "content": "..."},
				}})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
				map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
				map[string]any{"id": "out_lp", "isBot": true, "content": `{"profile":"high-bar"}`},
			}})
		default:
			http.Error(w, "unexpected", http.StatusNotFound)
		}
	}))
	defer server.Close()

	object, err := gatewayFor(server).Send(context.Background(), "athlete_1", "suggest_profile", map[string]any{"lift": "squat"})
	if err != nil {
		t.Fatal(err)
	}
	if polls.Load() != 3 {
		t.Fatalf("polls = %d, want 3", polls.Load())
	}
	if object["profile"] != "high-bar" {
		t.Fatalf("object = %+v", object)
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
	msg := payload["message"].(map[string]any)
	user := msg["user"].(map[string]any)
	if user["id"] != defaultWebhookOwnerID || user["name"] != "system:lift_profiles" {
		t.Fatalf("user = %+v", user)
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

func TestSendTimesOutWhenAsyncReplyNeverArrives(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodPost {
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "webhook:direct:slow"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{}})
	}))
	defer server.Close()

	gw := NewAgentGateway(Config{
		BaseURL:       server.URL,
		BotID:         testBotID,
		WebhookSecret: testSecret,
		Timeout:       20 * time.Millisecond,
		PollInterval:  2 * time.Millisecond,
	})
	if _, err := gw.Send(context.Background(), "a", "p", nil); !errors.Is(err, ErrRunTimedOut) {
		t.Fatalf("err = %v, want ErrRunTimedOut", err)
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
	env["LOBEHUB_POLL_INTERVAL_MS"] = "300"
	env["LOBEHUB_WEBHOOK_OWNER_ID"] = "owner-override"
	gw = NewAgentGatewayFromEnv(func(k string) string { return env[k] })
	if gw.baseURL != "http://lobechat.local:3210" || gw.agentID != "agt_1" || gw.ownerID != "owner-override" || gw.timeout != 600*time.Second || gw.pollInterval != 300*time.Millisecond {
		t.Fatalf("unexpected env config: baseURL=%q agentID=%q ownerID=%q timeout=%v poll=%v", gw.baseURL, gw.agentID, gw.ownerID, gw.timeout, gw.pollInterval)
	}

	env["LOBEHUB_REQUEST_TIMEOUT_MS"] = "4500"
	gw = NewAgentGatewayFromEnv(func(k string) string { return env[k] })
	if gw.timeout != 4500*time.Millisecond {
		t.Fatalf("timeout = %v, want 4500ms", gw.timeout)
	}
}
