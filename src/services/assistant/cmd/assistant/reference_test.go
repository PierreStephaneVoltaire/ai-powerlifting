package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"powerlifting/assistant/internal/llm"
)

func TestPrivateEmbeddingsAlwaysSetZDRNoLogAndNoCache(t *testing.T) {
	calls := 0
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		cache, _ := body["cache"].(map[string]any)
		if body["no-log"] != true || cache["no-cache"] != true || cache["no-store"] != true {
			t.Fatalf("missing ZDR isolation flags: %+v", body)
		}
		fmt.Fprint(w, `{"data":[{"index":0,"embedding":[1]}]}`)
	}))
	defer gateway.Close()

	client := llm.New(gateway.URL, "key")
	if _, err := client.EmbedPrivate(context.Background(), "pl-reference-embed", "secret"); err != nil {
		t.Fatal(err)
	}
	if _, err := client.EmbedPrivateBatch(context.Background(), "pl-reference-embed", []string{"secret"}); err != nil {
		t.Fatal(err)
	}
	if calls != 2 {
		t.Fatalf("expected 2 private embed calls, got %d", calls)
	}
}
