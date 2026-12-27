package activities

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"powerlifting/mcp-facade/internal/llm"
	"powerlifting/mcp-facade/internal/s3vectors"
)

const (
	testRefBotID  = "If-coach"
	testRefSecret = "whsec_ref_test"
)

type stubVectorSearcher struct {
	hits       []s3vectors.Hit
	err        error
	lastFilter map[string]any
}

func (s *stubVectorSearcher) Query(_ context.Context, _ []float32, filter map[string]any, _ int) ([]s3vectors.Hit, error) {
	s.lastFilter = filter
	return s.hits, s.err
}

func expectedRefSig(raw []byte, ts, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "." + string(raw)))
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

func TestReferenceLookupRejectsInconsistentCoverageAndRecitation(t *testing.T) {
	for _, tc := range []struct {
		answer string
		want   string
	}{
		{`{"coverage":"full","finding":"A safe paraphrase.","gap":""}`, "full"},
		{`{"coverage":"partial","finding":"A safe paraphrase.","gap":""}`, "partial"},
		{`{"coverage":"full","finding":"A safe paraphrase.","gap":"Dose for the stated purpose"}`, "partial"},
		{`{"coverage":"none","finding":"A safe paraphrase.","gap":"unknown"}`, "none"},
		{`{"coverage":"full","finding":"The secret sentence contains several words that should never appear","gap":""}`, "none"},
	} {
		llmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if r.URL.Path != "/v1/embeddings" || body["model"] != "pl-embed" || body["no-log"] != true {
				t.Errorf("unexpected embed request: %s %+v", r.URL.Path, body)
			}
			fmt.Fprint(w, `{"data":[{"index":0,"embedding":[0.1,0.2]}]}`)
		}))
		var polls atomic.Int32
		var sentMsgID, sentConvID string
		webhookServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.Method {
			case http.MethodPost:
				raw, _ := io.ReadAll(r.Body)
				if want := expectedRefSig(raw, r.Header.Get(headerTimestamp), testRefSecret); r.Header.Get(headerSignature) != want {
					t.Errorf("bad POST signature")
				}
				var payload map[string]any
				_ = json.Unmarshal(raw, &payload)
				msg := payload["message"].(map[string]any)
				sentMsgID = msg["id"].(string)
				sentConvID = msg["conversationId"].(string)
				user := msg["user"].(map[string]any)
				if user["id"] != "nolift-portal" {
					t.Errorf("user.id = %v, want nolift-portal", user["id"])
				}
				text := msg["text"].(string)
				if !strings.Contains(text, "rules?") || !strings.Contains(text, "secret sentence") {
					t.Errorf("unexpected prompt text: %q", text)
				}
				w.WriteHeader(http.StatusAccepted)
				_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "t-ref"})
			case http.MethodGet:
				search := "?" + r.URL.RawQuery
				want := expectedRefSig([]byte(r.URL.EscapedPath()+search), r.Header.Get(headerTimestamp), testRefSecret)
				if r.Header.Get(headerSignature) != want {
					t.Errorf("bad GET signature")
				}
				if r.URL.Query().Get("conversationId") != sentConvID {
					t.Errorf("conversationId = %q, want %q", r.URL.Query().Get("conversationId"), sentConvID)
				}
				if polls.Add(1) == 1 {
					_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
						map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
						map[string]any{"id": "out-1", "role": "assistant", "text": "..."},
					}})
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
					map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
					map[string]any{"id": "out-1", "role": "assistant", "text": "```json\n" + tc.answer + "\n```"},
				}})
			}
		}))
		searcher := &stubVectorSearcher{
			hits: []s3vectors.Hit{{
				Text:        "The secret sentence contains several words that should never appear in durable results.",
				Edition:     "2026",
				EffectiveAt: "2026-01-01",
				SourceKey:   "references/federation-rules/ipf/2026.pdf",
			}},
		}
		deps := Deps{
			Config: Config{
				LobeHubBaseURL: webhookServer.URL,
				LobeHubBotID:   testRefBotID,
				LobeHubSecret:  testRefSecret,
				PollInterval:   time.Millisecond,
				RunTimeout:     2 * time.Second,
				Now:            func() time.Time { return time.Unix(1700000000, 0) },
			},
			LLM:     llm.New(llmServer.URL, "key"),
			Vectors: searcher,
			Slots:   make(chan struct{}, 1),
		}
		result, err := deps.ReferenceLookup(context.Background(), ReferenceLookupInput{Collection: "federations", Scope: "federation:ipf", EffectiveDate: "2026-06-01", Query: "rules?"})
		llmServer.Close()
		webhookServer.Close()
		if err != nil || result.Coverage != tc.want {
			t.Fatalf("result: %+v, %v (polls=%d)", result, err, polls.Load())
		}
		if polls.Load() != 2 {
			t.Fatalf("polls = %d, want 2", polls.Load())
		}
		encodedFilter, _ := json.Marshal(searcher.lastFilter)
		if !strings.Contains(string(encodedFilter), `"effective_date_epoch":{"$lte":`) {
			t.Fatalf("missing effective_date_epoch filter: %s", encodedFilter)
		}
	}
}

func TestReferenceSearchMissAndReaderFailureDoNotLeakSecrets(t *testing.T) {
	t.Run("zero hits returns clean search miss", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/v1/embeddings" {
				fmt.Fprint(w, `{"data":[{"index":0,"embedding":[0.1]}]}`)
				return
			}
			t.Error("reader should not be called on empty search")
		}))
		defer server.Close()
		var logs bytes.Buffer
		deps := Deps{LLM: llm.New(server.URL, "key"), Vectors: &stubVectorSearcher{}, Slots: make(chan struct{}, 1), Log: slog.New(slog.NewJSONHandler(&logs, nil))}
		result, err := deps.ReferenceLookup(context.Background(), ReferenceLookupInput{Collection: "supplements", Scope: "supplements", Query: "Is creatine useful?", Context: "secret-history-marker"})
		if err != nil || result.Failed || result.Gap != "Is creatine useful?" || strings.Contains(fmt.Sprint(result), "secret-history-marker") {
			t.Fatalf("unsafe miss: %+v %v", result, err)
		}
		if output := logs.String(); !strings.Contains(output, `"failed":false,"stage":"search"`) || strings.Contains(output, "secret-history-marker") || strings.Contains(output, "Is creatine useful?") {
			t.Fatalf("unsafe log: %s", output)
		}
	})

	t.Run("reader webhook HTTP 500 fails at reader stage without leaking body", func(t *testing.T) {
		llmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, `{"data":[{"index":0,"embedding":[0.1]}]}`)
		}))
		defer llmServer.Close()
		webhookServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
			fmt.Fprint(w, "secret-history-marker")
		}))
		defer webhookServer.Close()
		var logs bytes.Buffer
		deps := Deps{
			Config: Config{
				LobeHubBaseURL: webhookServer.URL,
				LobeHubBotID:   testRefBotID,
				LobeHubSecret:  testRefSecret,
				LobeHubOwnerID: "custom-owner",
			},
			LLM:     llm.New(llmServer.URL, "key"),
			Vectors: &stubVectorSearcher{hits: []s3vectors.Hit{{Text: "reference text"}}},
			Slots:   make(chan struct{}, 1),
			Log:     slog.New(slog.NewJSONHandler(&logs, nil)),
		}
		result, err := deps.ReferenceLookup(context.Background(), ReferenceLookupInput{Collection: "supplements", Scope: "supplements", Query: "Is creatine useful?", Context: "secret-history-marker"})
		if err != nil || !result.Failed || result.Gap != "Is creatine useful?" || strings.Contains(fmt.Sprint(result), "secret-history-marker") {
			t.Fatalf("unsafe reader error: %+v %v", result, err)
		}
		if output := logs.String(); !strings.Contains(output, `"failed":true,"stage":"reader"`) || strings.Contains(output, "reference text") || strings.Contains(output, "secret-history-marker") || strings.Contains(output, "Is creatine useful?") {
			t.Fatalf("unsafe log: %s", output)
		}
	})
}

func TestPassageRecitationRequiresWholeWords(t *testing.T) {
	passages := []s3vectors.Hit{{Text: "eight distinct words are checked against each response"}}
	if containsPassageRecitation("freight distinct words are checked against each response", passages) {
		t.Fatal("a word ending in the source word must not count as a verbatim match")
	}
	if !containsPassageRecitation("Eight distinct words are checked against each response.", passages) {
		t.Fatal("a verbatim passage must still be rejected")
	}
}
