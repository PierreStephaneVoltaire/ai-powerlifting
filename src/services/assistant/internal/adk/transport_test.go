package adk

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPassthroughSendsLiteLLMHeadersAndBodyIdentity(t *testing.T) {
	var headers http.Header
	var body map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		headers = r.Header.Clone()
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer server.Close()

	ctx := WithIdentity(context.Background(), "person_1", "athlete_1", "analytics-ai", "analytics")
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, server.URL, strings.NewReader(`{"model":"pl-analytics"}`))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := (&Passthrough{}).RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()

	if got := headers.Get(headerCustomerID); got != "athlete_1" {
		t.Fatalf("%s = %q, want athlete_1", headerCustomerID, got)
	}
	if got := headers.Get(headerSessionID); got != "analytics-ai" {
		t.Fatalf("%s = %q, want analytics-ai", headerSessionID, got)
	}
	if got := headers.Get(headerTags); !strings.Contains(got, "role:analytics") {
		t.Fatalf("%s = %q, want role:analytics", headerTags, got)
	}
	if got := body["user"]; got != "athlete_1" {
		t.Fatalf("user = %v, want athlete_1", got)
	}
	metadata, ok := body["metadata"].(map[string]any)
	if !ok {
		t.Fatalf("metadata = %#v, want object", body["metadata"])
	}
	if metadata["person"] != "person_1" {
		t.Fatalf("metadata.person = %v, want person_1", metadata["person"])
	}
}

func TestPassthroughLeavesRequestAloneWithoutIdentity(t *testing.T) {
	var sawIdentity bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sawIdentity = r.Header.Get(headerCustomerID) != ""
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	request, err := http.NewRequest(http.MethodPost, server.URL, strings.NewReader(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := (&Passthrough{}).RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()

	if sawIdentity {
		t.Fatal("identity header sent without a caller identity")
	}
}
