package a2a

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRouterKeepsAPIRoutesAndAddsA2A(t *testing.T) {
	api := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("api:" + r.URL.Path))
	})
	a2aServer := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("a2a:" + r.URL.Path))
	})
	handler := RouterWith(api, a2aServer)

	for _, check := range []struct{ path, want string }{
		{"/health", "api:/health"},
		{"/v1/conversations", "api:/v1/conversations"},
		{"/a2a/analytics", "a2a:/a2a/analytics"},
	} {
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, check.path, nil))
		if got := recorder.Body.String(); got != check.want {
			t.Fatalf("%s routed to %q, want %q", check.path, got, check.want)
		}
	}
}

func TestRouterWithoutA2AFallsBackToAPI(t *testing.T) {
	api := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("api")) })
	recorder := httptest.NewRecorder()
	Router(api).ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/a2a/analytics", nil))
	if recorder.Body.String() != "api" {
		t.Fatalf("body = %q, want api", recorder.Body.String())
	}
}

func TestDomainAgentsRequireEmbeddedInstructions(t *testing.T) {
	agents, err := DomainAgents([]string{"imports", "analytics"}, "pl-coordinator")
	if err != nil {
		t.Fatal(err)
	}
	if len(agents) != 2 {
		t.Fatalf("agents = %d, want 2", len(agents))
	}
	if agents["imports"].Name != "pl-imports" {
		t.Fatalf("name = %q, want pl-imports", agents["imports"].Name)
	}
	if agents["imports"].Instruction == "" {
		t.Fatal("imports instruction is empty")
	}
	if agents["imports"].Model != "pl-coordinator" {
		t.Fatalf("model = %q, want pl-coordinator", agents["imports"].Model)
	}

	if _, err := DomainAgents([]string{"does-not-exist"}, "pl-coordinator"); err == nil {
		t.Fatal("want error for a domain without an instruction")
	}
}
