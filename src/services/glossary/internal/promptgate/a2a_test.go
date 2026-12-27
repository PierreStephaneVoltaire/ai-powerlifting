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
		Now:           fixedNow,
	})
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
		gotPath = r.URL.Path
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
	mac := hmac.New(sha256.New, []byte(testSecret))
	mac.Write([]byte(wantTS + "." + string(gotBody)))
	wantSig := "v1=" + hex.EncodeToString(mac.Sum(nil))
	if gotSig != wantSig {
		t.Fatalf("signature = %q, want %q", gotSig, wantSig)
	}

	var payload map[string]any
	if err := json.Unmarshal(gotBody, &payload); err != nil {
		t.Fatal(err)
	}
	if payload["event"] != "message.created" || payload["botId"] != testBotID {
		t.Fatalf("payload = %+v", payload)
	}
	meta, ok := payload["metadata"].(map[string]any)
	if !ok {
		t.Fatalf("missing metadata: %+v", payload)
	}
	if meta["athlete"] != "athlete_1" || meta["person"] != "athlete_1" || meta["domain"] != "glossary" || meta["kind"] != "domain" || meta["task"] != "batch_exercises" {
		t.Fatalf("metadata = %+v", meta)
	}
	if meta["jobId"] == "" {
		t.Fatalf("missing jobId: %+v", meta)
	}
	var text map[string]any
	if err := json.Unmarshal([]byte(payload["text"].(string)), &text); err != nil {
		t.Fatal(err)
	}
	if text["task"] != "batch_exercises" {
		t.Fatalf("text = %+v", text)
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
	var meta map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		_ = json.NewDecoder(r.Body).Decode(&payload)
		meta, _ = payload["metadata"].(map[string]any)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"reply": `{"ok":true}`})
	}))
	defer server.Close()
	if _, err := gatewayFor(server).Send(context.Background(), "", "generic", nil); err != nil {
		t.Fatal(err)
	}
	if meta["athlete"] != "system:glossary" || meta["person"] != "system:glossary" {
		t.Fatalf("meta = %+v", meta)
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
		{"queued without reply", http.StatusAccepted, map[string]any{"status": "queued"}},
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
	cfg := ConfigFromEnv()
	if !strings.HasPrefix(cfg.BaseURL, "http://lobechat.powerlifting.svc.cluster.local:3210") {
		t.Fatalf("baseURL = %q", cfg.BaseURL)
	}
	if cfg.BotID != "bot_1" || cfg.WebhookSecret != "sec_1" {
		t.Fatalf("cfg = %+v", cfg)
	}
}
