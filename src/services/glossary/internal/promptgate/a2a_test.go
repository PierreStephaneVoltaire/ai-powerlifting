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
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const (
	testBotID  = "bot_glossary_1"
	testSecret = "whsec_test_secret"
)

func fixedNow() time.Time {
	return time.Unix(1766800000, 0)
}

func serverForResponse(t *testing.T, status int, response any) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(response)
	}))
}

func gatewayFor(server *httptest.Server) *AgentGateway {
	return NewAgentGateway(Config{
		BaseURL:       server.URL,
		BotID:         testBotID,
		WebhookSecret: testSecret,
		Timeout:       time.Second,
		PollInterval:  time.Millisecond,
		Now:           fixedNow,
	})
}

func expectedSig(body []byte, ts, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "." + string(body)))
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

func TestSendSignsAndDispatchesCustomWebhook(t *testing.T) {
	var gotPath string
	var gotMethod string
	var gotContentType string
	var gotSig string
	var gotTS string
	var gotBody []byte

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		gotPath = r.URL.EscapedPath()
		gotContentType = r.Header.Get("Content-Type")
		gotSig = r.Header.Get(headerSignature)
		gotTS = r.Header.Get(headerTimestamp)
		gotBody, _ = io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status": "succeeded",
			"reply":  `{"verdict":"allow"}`,
		})
	}))
	defer server.Close()

	object, err := gatewayFor(server).Send(context.Background(), "athlete_1", "batch_exercises", map[string]any{"items": []string{"squat"}})
	if err != nil {
		t.Fatal(err)
	}
	if object["verdict"] != "allow" {
		t.Fatalf("object = %+v", object)
	}
	if gotMethod != http.MethodPost {
		t.Fatalf("method = %q", gotMethod)
	}
	if gotPath != "/api/agent/webhooks/custom/"+testBotID {
		t.Fatalf("path = %q", gotPath)
	}
	if gotContentType != "application/json" {
		t.Fatalf("content-type = %q", gotContentType)
	}
	wantTS := strconv.FormatInt(fixedNow().Unix(), 10)
	if gotTS != wantTS {
		t.Fatalf("timestamp = %q, want %q", gotTS, wantTS)
	}
	if gotSig != expectedSig(gotBody, wantTS, testSecret) {
		t.Fatalf("signature = %q, want %q", gotSig, expectedSig(gotBody, wantTS, testSecret))
	}

	var payload map[string]any
	if err := json.Unmarshal(gotBody, &payload); err != nil {
		t.Fatal(err)
	}
	if payload["type"] != "message" || len(payload) != 2 {
		t.Fatalf("payload envelope = %+v", payload)
	}
	msg, ok := payload["message"].(map[string]any)
	if !ok {
		t.Fatalf("missing message: %+v", payload)
	}
	if msg["isDirect"] != true {
		t.Fatalf("isDirect = %+v", msg["isDirect"])
	}
	convID, _ := msg["conversationId"].(string)
	if !strings.HasPrefix(convID, "domain:glossary:athlete_1:batch_exercises:") || len(convID) > maxInboundIDLen {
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
	var text map[string]any
	if err := json.Unmarshal([]byte(msg["text"].(string)), &text); err != nil {
		t.Fatal(err)
	}
	if text["task"] != "batch_exercises" {
		t.Fatalf("text = %+v", text)
	}
}

func TestSendPollsMessagesAfterAsyncAck(t *testing.T) {
	var polls atomic.Int32
	var sentMsgID, sentConvID string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.EscapedPath() == "/api/agent/webhooks/custom/"+testBotID:
			raw, _ := io.ReadAll(r.Body)
			var payload map[string]any
			_ = json.Unmarshal(raw, &payload)
			msg := payload["message"].(map[string]any)
			sentMsgID, _ = msg["id"].(string)
			sentConvID, _ = msg["conversationId"].(string)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "webhook:direct:t1"})
		case r.Method == http.MethodGet && r.URL.EscapedPath() == "/api/agent/webhooks/custom/"+testBotID+"/messages":
			if auth := r.Header.Get("Authorization"); auth != "" {
				t.Errorf("unexpected Authorization header: %q", auth)
			}
			ts := r.Header.Get(headerTimestamp)
			sig := r.Header.Get(headerSignature)
			search := "?" + r.URL.RawQuery
			want := expectedSig([]byte(r.URL.EscapedPath()+search), ts, testSecret)
			if sig != want {
				t.Errorf("GET signature = %q, want %q", sig, want)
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
					map[string]any{"id": "out_1", "role": "assistant", "text": " ... "},
				}})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
				map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
				map[string]any{"id": "out_1", "role": "assistant", "text": `{"terms":["squat"]}`},
			}})
		default:
			http.Error(w, "unexpected", http.StatusNotFound)
		}
	}))
	defer server.Close()

	object, err := gatewayFor(server).Send(context.Background(), "athlete_1", "batch_exercises", nil)
	if err != nil {
		t.Fatal(err)
	}
	if polls.Load() != 3 {
		t.Fatalf("polls = %d, want 3", polls.Load())
	}
	if _, ok := object["terms"]; !ok {
		t.Fatalf("object = %+v", object)
	}
}

func TestSendUnwrapsAFencedReply(t *testing.T) {
	server := serverForResponse(t, http.StatusOK, map[string]any{
		"status":  "succeeded",
		"content": "```json\n{\"risk\":\"low\"}\n```",
	})
	defer server.Close()
	object, err := gatewayFor(server).Send(context.Background(), "a", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["risk"] != "low" {
		t.Fatalf("object = %+v", object)
	}
}

func TestSendAcceptsNestedResultContentAndObject(t *testing.T) {
	server := serverForResponse(t, http.StatusOK, map[string]any{
		"status": "succeeded",
		"result": map[string]any{"content": `{"ok":true}`},
	})
	defer server.Close()
	object, err := gatewayFor(server).Send(context.Background(), "", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if object["ok"] != true {
		t.Fatalf("object = %+v", object)
	}

	direct := serverForResponse(t, http.StatusOK, map[string]any{
		"status": "succeeded",
		"result": map[string]any{"estimates": []any{}},
	})
	defer direct.Close()
	object, err = gatewayFor(direct).Send(context.Background(), "", "p", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := object["estimates"]; !ok {
		t.Fatalf("object = %+v", object)
	}
}

func TestSendUsesSystemGlossarySubjectWhenAthleteEmpty(t *testing.T) {
	var user map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		_ = json.NewDecoder(r.Body).Decode(&payload)
		msg := payload["message"].(map[string]any)
		user, _ = msg["user"].(map[string]any)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"reply": `{"ok":true}`})
	}))
	defer server.Close()
	if _, err := gatewayFor(server).Send(context.Background(), "", "generic", nil); err != nil {
		t.Fatal(err)
	}
	if user["id"] != defaultWebhookOwnerID || user["name"] != "system:glossary" {
		t.Fatalf("user = %+v", user)
	}
}

func TestSendRejectsNonJSONAndErrors(t *testing.T) {
	cases := []struct {
		name     string
		status   int
		response any
	}{
		{"non-json reply", http.StatusOK, map[string]any{"reply": "nope"}},
		{"failed status", http.StatusOK, map[string]any{"status": "failed", "error": "down"}},
		{"error object", http.StatusOK, map[string]any{"error": map[string]any{"message": "boom"}}},
		{"empty reply", http.StatusOK, map[string]any{"status": "succeeded", "reply": ""}},
		{"http error", http.StatusBadGateway, map[string]any{"error": "bad gateway"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := serverForResponse(t, tc.status, tc.response)
			defer server.Close()
			if _, err := gatewayFor(server).Send(context.Background(), "a", "p", nil); err == nil {
				t.Fatalf("expected error for %s", tc.name)
			}
		})
	}
}

func TestSendTimesOutWhenAsyncReplyNeverArrives(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodPost {
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "status": "queued"})
			return
		}
		_ = json.NewEncoder(w).Encode([]any{})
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
	gw := NewAgentGateway(Config{BaseURL: "http://example.invalid"})
	_, err := gw.Send(context.Background(), "a", "p", nil)
	if !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("err = %v, want ErrNotConfigured", err)
	}
}

func TestConfigFromEnvDefaults(t *testing.T) {
	t.Setenv("LOBEHUB_BASE_URL", "")
	t.Setenv("LOBEHUB_BOT_ID", "bot_1")
	t.Setenv("LOBEHUB_WEBHOOK_SECRET", "sec_1")
	t.Setenv("LOBEHUB_POLL_INTERVAL_MS", "250")
	t.Setenv("LOBEHUB_WEBHOOK_OWNER_ID", "owner-override")
	cfg := ConfigFromEnv()
	if !strings.HasPrefix(cfg.BaseURL, "http://lobechat.powerlifting.svc.cluster.local:3210") {
		t.Fatalf("baseURL = %q", cfg.BaseURL)
	}
	if cfg.BotID != "bot_1" || cfg.WebhookSecret != "sec_1" || cfg.PollInterval != 250*time.Millisecond || cfg.WebhookOwnerID != "owner-override" {
		t.Fatalf("cfg = %+v", cfg)
	}
}
