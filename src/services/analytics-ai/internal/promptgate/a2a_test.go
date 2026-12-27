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
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const (
	testBotID  = "bot/analytics"
	testSecret = "whsec_analytics_test"
)

func expectedSignature(raw []byte, timestamp, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp + "." + string(raw)))
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

func gatewayFor(server *httptest.Server) *AgentGateway {
	return NewAgentGateway(Config{
		BaseURL:        server.URL,
		BotID:          testBotID,
		WebhookSecret:  testSecret,
		AgentID:        "agt_nolift",
		RequestTimeout: 2 * time.Second,
		RunTimeout:     2 * time.Second,
		PollInterval:   time.Millisecond,
		Now:            func() time.Time { return time.Unix(1700000000, 0) },
	})
}

func TestAgentGatewaySignsAndDispatchesSyncWebhook(t *testing.T) {
	var gotPath, gotSig, gotTS string
	var gotPayload map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		gotPath = r.URL.EscapedPath()
		gotSig = r.Header.Get("X-LobeHub-Signature")
		gotTS = r.Header.Get("X-LobeHub-Timestamp")
		if got := expectedSignature(raw, gotTS, testSecret); gotSig != got {
			t.Errorf("signature = %q, want %q", gotSig, got)
		}
		_ = json.Unmarshal(raw, &gotPayload)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status": "succeeded",
			"reply":  `{"verdict":"allow"}`,
		})
	}))
	defer server.Close()

	ctx := WithCallerScope(context.Background(), "person_1", "athlete_1", true)
	object, err := gatewayFor(server).Prompt(ctx, "analytics-block-eval", `{"block":"current"}`, map[string]any{"name": "report_block_evaluation"})
	if err != nil {
		t.Fatal(err)
	}
	if object["verdict"] != "allow" {
		t.Fatalf("object = %+v", object)
	}
	if gotPath != "/api/agent/webhooks/custom/bot%2Fanalytics" {
		t.Fatalf("path = %q", gotPath)
	}
	if gotTS != "1700000000" {
		t.Fatalf("timestamp = %q", gotTS)
	}
	if gotPayload["type"] != "message" || len(gotPayload) != 2 {
		t.Fatalf("payload envelope = %+v", gotPayload)
	}
	msg, ok := gotPayload["message"].(map[string]any)
	if !ok {
		t.Fatalf("missing message: %+v", gotPayload)
	}
	if msg["isDirect"] != true {
		t.Fatalf("isDirect = %+v", msg["isDirect"])
	}
	convID, _ := msg["conversationId"].(string)
	if !strings.HasPrefix(convID, "powerlifting:athlete_1:domain:analytics:") || len(convID) > maxInboundIDLen {
		t.Fatalf("conversationId = %q", convID)
	}
	msgID, _ := msg["id"].(string)
	if msgID == "" || len(msgID) > maxInboundIDLen {
		t.Fatalf("id = %q", msgID)
	}
	user, _ := msg["user"].(map[string]any)
	if user["id"] != DefaultWebhookOwnerID || user["name"] != "person_1" {
		t.Fatalf("user = %+v", user)
	}
	var text map[string]any
	if err := json.Unmarshal([]byte(msg["text"].(string)), &text); err != nil {
		t.Fatal(err)
	}
	if text["task"] != "analytics-block-eval" {
		t.Fatalf("text = %+v", text)
	}
}

func TestAgentGatewayHandlesAsyncMessagePollingWithSignedGET(t *testing.T) {
	var polls atomic.Int32
	var sentMsgID, sentConvID string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.EscapedPath() == "/api/agent/webhooks/custom/bot%2Fanalytics":
			raw, _ := io.ReadAll(r.Body)
			var payload map[string]any
			_ = json.Unmarshal(raw, &payload)
			msg := payload["message"].(map[string]any)
			sentMsgID, _ = msg["id"].(string)
			sentConvID, _ = msg["conversationId"].(string)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":       true,
				"threadId": "webhook:direct:" + url.QueryEscape(sentConvID),
			})
		case r.Method == http.MethodGet && r.URL.EscapedPath() == "/api/agent/webhooks/custom/bot%2Fanalytics/messages":
			if auth := r.Header.Get("Authorization"); auth != "" {
				t.Errorf("unexpected Authorization header: %q", auth)
			}
			ts := r.Header.Get("X-LobeHub-Timestamp")
			sig := r.Header.Get("X-LobeHub-Signature")
			search := "?" + r.URL.RawQuery
			wantSig := expectedSignature([]byte(r.URL.EscapedPath()+search), ts, testSecret)
			if sig != wantSig {
				t.Errorf("GET signature = %q, want %q (signed %q)", sig, wantSig, r.URL.EscapedPath()+search)
			}
			if r.URL.Query().Get("conversationId") != sentConvID || r.URL.Query().Get("isDirect") != "true" {
				t.Errorf("GET query = %q", r.URL.RawQuery)
			}
			n := polls.Add(1)
			if n == 1 {
				_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
					map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
					map[string]any{"role": "assistant", "status": "running", "text": "working..."},
				}})
				return
			}
			if n == 2 {
				_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
					map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
					map[string]any{"id": "out_1", "sender": "bot", "isBot": true, "text": "..."},
				}})
				return
			}
			if n == 3 {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
				map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
				map[string]any{"id": "out_1", "sender": "bot", "isBot": true, "text": "```json\n{\"summary\":\"ok\"}\n```"},
			}})
		default:
			http.Error(w, "unexpected "+r.Method+" "+r.URL.String(), http.StatusNotFound)
		}
	}))
	defer server.Close()

	ctx := WithScope(context.Background(), "athlete_async", false)
	object, err := gatewayFor(server).Prompt(ctx, "analytics-correlation", "{}", nil)
	if err != nil {
		t.Fatal(err)
	}
	if polls.Load() != 4 {
		t.Fatalf("polls = %d, want 4", polls.Load())
	}
	if object["summary"] != "ok" {
		t.Fatalf("object = %+v", object)
	}
}

func TestAgentGatewayParsesArrayMessagesResponse(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodPost {
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "webhook:direct:1"})
			return
		}
		_ = json.NewEncoder(w).Encode([]any{
			map[string]any{"role": "user", "content": "prompt"},
			map[string]any{"role": "assistant", "content": `{"ok":true}`},
		})
	}))
	defer server.Close()

	object, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["ok"] != true {
		t.Fatalf("object = %+v", object)
	}
}

func TestAgentGatewayUnwrapsResultContentAndFencedReply(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"result": map[string]any{"content": "```json\n{\"risk\":\"low\"}\n```"},
		})
	}))
	defer server.Close()

	object, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["risk"] != "low" {
		t.Fatalf("object = %+v", object)
	}
}

func TestAgentGatewayFailsClosedWhenUnconfigured(t *testing.T) {
	gw := NewAgentGateway(Config{BaseURL: "http://example.invalid"})
	if _, err := gw.Prompt(context.Background(), "p", "{}", nil); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("err = %v, want ErrNotConfigured", err)
	}
}

func TestAgentGatewaySurfacesPollAuthFailureImmediately(t *testing.T) {
	var polls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost:
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "webhook:direct:auth"})
		case r.Method == http.MethodGet:
			polls.Add(1)
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	defer server.Close()

	_, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil)
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("err = %v, want ErrUnavailable", err)
	}
	if polls.Load() != 1 {
		t.Fatalf("polls = %d, want 1", polls.Load())
	}
}

func TestAgentGatewayRejectsNonJSONAndEmptyAndFailedReplies(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   map[string]any
		want   error
	}{
		{"non_json", http.StatusOK, map[string]any{"reply": "not json"}, nil},
		{"empty_reply", http.StatusOK, map[string]any{"status": "succeeded", "reply": ""}, ErrNoToolCall},
		{"failed_status", http.StatusOK, map[string]any{"status": "failed", "error": "boom"}, nil},
		{"http_error", http.StatusBadGateway, map[string]any{"error": "bad gateway"}, ErrUnavailable},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(tc.status)
				_ = json.NewEncoder(w).Encode(tc.body)
			}))
			defer server.Close()
			_, err := gatewayFor(server).Prompt(context.Background(), "p", "{}", nil)
			if err == nil {
				t.Fatalf("want error for %s", tc.name)
			}
			if tc.want != nil && !errors.Is(err, tc.want) {
				t.Fatalf("err = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestAgentGatewayTimesOutAsyncRun(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.Method {
		case http.MethodPost:
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "webhook:direct:slow"})
		case http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{}})
		}
	}))
	defer server.Close()

	gw := NewAgentGateway(Config{
		BaseURL:       server.URL,
		BotID:         testBotID,
		WebhookSecret: testSecret,
		RunTimeout:    20 * time.Millisecond,
		PollInterval:  2 * time.Millisecond,
	})
	_, err := gw.Prompt(context.Background(), "p", "{}", nil)
	if !errors.Is(err, ErrRunTimedOut) {
		t.Fatalf("err = %v, want ErrRunTimedOut", err)
	}
}

func TestAgentGatewaySupportsOverTenMinuteDefaultRunTimeout(t *testing.T) {
	t.Setenv("LOBEHUB_RUN_TIMEOUT_SECONDS", "")
	t.Setenv("LOBEHUB_REQUEST_TIMEOUT_MS", "")
	t.Setenv("LOBEHUB_POLL_INTERVAL_MS", "")
	cfg := ConfigFromEnv()
	if cfg.RunTimeout < 10*time.Minute {
		t.Fatalf("default RunTimeout = %v, want >= 10m", cfg.RunTimeout)
	}
	t.Setenv("LOBEHUB_RUN_TIMEOUT_SECONDS", "900")
	t.Setenv("LOBEHUB_REQUEST_TIMEOUT_MS", "45000")
	t.Setenv("LOBEHUB_POLL_INTERVAL_MS", "1500")
	t.Setenv("LOBEHUB_WEBHOOK_OWNER_ID", "custom-owner")
	cfg = ConfigFromEnv()
	if cfg.RunTimeout != 15*time.Minute || cfg.RequestTimeout != 45*time.Second || cfg.PollInterval != 1500*time.Millisecond || cfg.WebhookOwnerID != "custom-owner" {
		t.Fatalf("parsed cfg = %+v", cfg)
	}
}

func TestAgentGatewayUsesCustomWebhookOwnerID(t *testing.T) {
	var user map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		_ = json.NewDecoder(r.Body).Decode(&payload)
		msg := payload["message"].(map[string]any)
		user, _ = msg["user"].(map[string]any)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"status": "succeeded", "reply": `{"ok":true}`})
	}))
	defer server.Close()
	gw := NewAgentGateway(Config{
		BaseURL:        server.URL,
		BotID:          testBotID,
		WebhookSecret:  testSecret,
		WebhookOwnerID: "owner-override",
	})
	if _, err := gw.Prompt(WithCallerScope(context.Background(), "person_2", "athlete_2", false), "p", "{}", nil); err != nil {
		t.Fatal(err)
	}
	if user["id"] != "owner-override" || user["name"] != "person_2" {
		t.Fatalf("user = %+v", user)
	}
}

func TestTrimFenceHandlesPlainReplies(t *testing.T) {
	if got := trimFence(`{"a":1}`); !strings.Contains(got, `"a"`) {
		t.Fatalf("trimFence = %q", got)
	}
}
