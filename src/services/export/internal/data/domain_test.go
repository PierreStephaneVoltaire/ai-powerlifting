package data

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"powerlifting/export/internal/auth"
)

func TestDomainClientWrapsArrayResults(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`[{"title":"Goal"}]`))
	}))
	defer server.Close()
	result, err := (DomainClient{URLTemplate: server.URL + "/{domain}"}).Call(context.Background(), "goals", "goals_list", auth.Caller{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	items, ok := result["items"].([]any)
	if !ok || len(items) != 1 || items[0].(map[string]any)["title"] != "Goal" {
		t.Fatalf("unexpected array result: %#v", result)
	}
}
