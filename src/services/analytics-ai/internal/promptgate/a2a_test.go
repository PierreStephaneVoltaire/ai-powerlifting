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
)

const (
	testBotID  = "bot/analytics"
	testSecret = "whsec_analytics_test"
	testAPIKey = "lh_api_test"
)

func expectedSignature(raw []byte, timestamp, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp + "." + string(raw)))
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

func gatewayFor(server *httptest.Server, apiKey string) *AgentGateway {
	return NewAgentGateway(Config{
		BaseURL:        server.URL,
		BotID:          testBotID,
		WebhookSecret:  testSecret,
		APIKey:         apiKey,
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
	object, err := gatewayFor(server, "").Prompt(ctx, "analytics-block-eval", `{"block":"current"}`, map[string]any{"name": "report_block_evaluation"})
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
	if gotPayload["event"] != "message.created" || gotPayload["botId"] != testBotID {
		t.Fatalf("payload = %+v", gotPayload)
	}
	meta, _ := gotPayload["metadata"].(map[string]any)
	if meta["domain"] != "analytics" || meta["scope"] != "analytics" || meta["kind"] != "domain" {
		t.Fatalf("metadata routing = %+v", meta)
	}
	if meta["person"] != "person_1" || meta["athlete"] != "athlete_1" || meta["task"] != "analytics-block-eval" {
		t.Fatalf("metadata caller = %+v", meta)
	}
	if meta["agentId"] != "agt_nolift" {
		t.Fatalf("metadata agentId = %+v", meta["agentId"])
	}
	cache, _ := meta["cache"].(map[string]any)
	if cache["no-store"] != true || cache["no-cache"] != true {
		t.Fatalf("metadata cache = %+v", cache)
	}
	oauth, _ := meta["oauth"].(map[string]any)
	if oauth["provider"] != "nolift-mcp" || oauth["refresh"] != true {
		t.Fatalf("metadata oauth = %+v", oauth)
	}
}

func TestAgentGatewayHandlesAsyncTopicPollingWithTransientRetry(t *testing.T) {
	var polls atomic.Int32
	var createdTopic bool
	var sentJobID string
	var authSeen string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/topics":
			createdTopic = true
			authSeen = r.Header.Get("Authorization")
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"topicId": "tpc_123"}})
		case r.Method == http.MethodPost && strings.HasPrefix(r.URL.EscapedPath(), "/api/agent/webhooks/custom/"):
			var payload map[string]any
			_ = json.NewDecoder(r.Body).Decode(&payload)
			if payload["topicId"] != "tpc_123" {
				t.Errorf("topicId = %+v, want tpc_123", payload["topicId"])
			}
			meta, _ := payload["metadata"].(map[string]any)
			sentJobID, _ = meta["jobId"].(string)
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"topicId": "tpc_123", "status": "queued"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/topics/tpc_123/messages":
			n := polls.Add(1)
			if n == 1 {
				_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
					map[string]any{"role": "assistant", "status": "running", "content": "working...", "metadata": map[string]any{"jobId": sentJobID}},
				}})
				return
			}
			if n == 2 {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
				map[string]any{"role": "user", "content": "prompt"},
				map[string]any{"role": "assistant", "status": "succeeded", "content": "```json\n{\"summary\":\"ok\"}\n```", "metadata": map[string]any{"jobId": sentJobID}},
			}})
		default:
			http.Error(w, "unexpected", http.StatusNotFound)
		}
	}))
	defer server.Close()

	ctx := WithScope(context.Background(), "athlete_async", false)
	object, err := gatewayFor(server, testAPIKey).Prompt(ctx, "analytics-correlation", "{}", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !createdTopic || authSeen != "Bearer "+testAPIKey {
		t.Fatalf("createdTopic=%v authSeen=%q", createdTopic, authSeen)
	}
	if polls.Load() != 3 {
		t.Fatalf("polls = %d, want 3", polls.Load())
	}
	if object["summary"] != "ok" {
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

	object, err := gatewayFor(server, "").Prompt(context.Background(), "p", "{}", nil)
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

func TestAgentGatewayRejectsAsyncWithoutAPIKey(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		_ = json.NewEncoder(w).Encode(map[string]any{"topicId": "tpc_1", "status": "queued"})
	}))
	defer server.Close()

	if _, err := gatewayFor(server, "").Prompt(context.Background(), "p", "{}", nil); !errors.Is(err, ErrAsyncUnavailable) {
		t.Fatalf("err = %v, want ErrAsyncUnavailable", err)
	}
}

func TestAgentGatewaySurfacesPollAuthFailureImmediately(t *testing.T) {
	var polls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/topics":
			_ = json.NewEncoder(w).Encode(map[string]any{"topicId": "tpc_auth"})
		case r.Method == http.MethodPost:
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "running"})
		case r.Method == http.MethodGet:
			polls.Add(1)
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	defer server.Close()

	_, err := gatewayFor(server, testAPIKey).Prompt(context.Background(), "p", "{}", nil)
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
			_, err := gatewayFor(server, "").Prompt(context.Background(), "p", "{}", nil)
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
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/topics":
			_ = json.NewEncoder(w).Encode(map[string]any{"topicId": "tpc_slow"})
		case r.Method == http.MethodPost:
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"status": "queued"})
		case r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{}})
		}
	}))
	defer server.Close()

	gw := NewAgentGateway(Config{
		BaseURL:       server.URL,
		BotID:         testBotID,
		WebhookSecret: testSecret,
		APIKey:        testAPIKey,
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
	cfg = ConfigFromEnv()
	if cfg.RunTimeout != 15*time.Minute || cfg.RequestTimeout != 45*time.Second || cfg.PollInterval != 1500*time.Millisecond {
		t.Fatalf("parsed cfg = %+v", cfg)
	}
}

func TestTrimFenceHandlesPlainReplies(t *testing.T) {
	if got := trimFence(`{"a":1}`); !strings.Contains(got, `"a"`) {
		t.Fatalf("trimFence = %q", got)
	}
}
