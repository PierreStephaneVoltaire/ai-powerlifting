package activities

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"powerlifting/mcp-facade/internal/llm"
	"powerlifting/mcp-facade/internal/s3vectors"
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

func TestReferenceLookupRejectsInconsistentCoverageAndRecitation(t *testing.T) {
	for _, test := range []struct {
		answer string
		want   string
	}{
		{`{"coverage":"full","finding":"A safe paraphrase.","gap":""}`, "full"},
		{`{"coverage":"partial","finding":"A safe paraphrase.","gap":""}`, "partial"},
		{`{"coverage":"full","finding":"A safe paraphrase.","gap":"Dose for the stated purpose"}`, "partial"},
		{`{"coverage":"none","finding":"A safe paraphrase.","gap":"unknown"}`, "none"},
		{`{"coverage":"full","finding":"The secret sentence contains several words that should never appear","gap":""}`, "none"},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if r.URL.Path == "/v1/embeddings" {
				if body["model"] != "pl-reference-embed" || body["no-log"] != true {
					t.Errorf("unexpected embed request: %+v", body)
				}
				fmt.Fprint(w, `{"data":[{"index":0,"embedding":[0.1,0.2]}]}`)
				return
			}
			if body["model"] != "pl-reference" || body["prompt_id"] != nil || body["no-log"] != true {
				t.Errorf("unexpected reader request: %+v", body)
			}
			msgs, _ := body["messages"].([]any)
			if len(msgs) != 2 {
				t.Errorf("expected system and user messages, got: %+v", msgs)
			}
			userMsg, _ := msgs[1].(map[string]any)
			userContent, _ := userMsg["content"].(string)
			if !strings.Contains(userContent, "rules?") || !strings.Contains(userContent, "Singlet") && !strings.Contains(userContent, "secret sentence") {
				t.Errorf("unexpected rendered user content: %q", userContent)
			}
			fmt.Fprintf(w, `{"choices":[{"message":{"content":%q}}]}`, test.answer)
		}))
		searcher := &stubVectorSearcher{
			hits: []s3vectors.Hit{{
				Text:        "The secret sentence contains several words that should never appear in durable results.",
				Edition:     "2026",
				EffectiveAt: "2026-01-01",
				SourceKey:   "references/federation-rules/ipf/2026.pdf",
			}},
		}
		deps := Deps{LLM: llm.New(server.URL, "key"), Vectors: searcher, Slots: make(chan struct{}, 1)}
		result, err := deps.ReferenceLookup(context.Background(), ReferenceLookupInput{Collection: "federations", Scope: "federation:ipf", EffectiveDate: "2026-06-01", Query: "rules?"})
		server.Close()
		if err != nil || result.Coverage != test.want {
			t.Fatalf("result: %+v, %v", result, err)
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

	t.Run("reader HTTP 500 fails at reader stage without leaking body", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/v1/embeddings" {
				fmt.Fprint(w, `{"data":[{"index":0,"embedding":[0.1]}]}`)
				return
			}
			w.WriteHeader(http.StatusInternalServerError)
			fmt.Fprint(w, "secret-history-marker")
		}))
		defer server.Close()
		var logs bytes.Buffer
		deps := Deps{
			LLM:     llm.New(server.URL, "key"),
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
