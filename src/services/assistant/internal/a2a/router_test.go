package a2a

import (
	"net/http"
	"net/http/httptest"
	"strings"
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

func TestEveryConfiguredDomainHasAnInstruction(t *testing.T) {
	domains := []string{"imports", "analytics", "templates", "glossary", "lift_profiles", "coach", "reference"}
	agents, err := DomainAgents(domains, "pl-coordinator")
	if err != nil {
		t.Fatalf("DomainAgents: %v", err)
	}
	if len(agents) != len(domains) {
		t.Fatalf("agents = %d, want %d", len(agents), len(domains))
	}
	for _, domain := range domains {
		agent, ok := agents[domain]
		if !ok {
			t.Fatalf("no agent for %q", domain)
		}
		if agent.Name != "pl-"+domain {
			t.Fatalf("name = %q, want pl-%s", agent.Name, domain)
		}
		if strings.TrimSpace(agent.Instruction) == "" {
			t.Fatalf("instruction for %q is empty", domain)
		}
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

func TestServerBuildsItsHandlerOnce(t *testing.T) {
	server := &Server{
		Agents:  map[string]Agent{"analytics": {Name: "pl-analytics", Instruction: "x", Model: "pl-coordinator"}},
		BaseURL: "http://litellm.invalid",
		APIKey:  "sk-test",
		AppName: "pl-assistant",
	}
	first := server.Handler()
	for range 5 {
		if got := server.Handler(); got != first {
			t.Fatal("Handler() rebuilt the mux on a later call")
		}
	}
	if server.Handler() != server.handler() {
		t.Fatal("Handler() and handler() disagree")
	}
}

func TestRepeatedRequestsReuseOneHandler(t *testing.T) {
	server := &Server{
		Agents:  map[string]Agent{"analytics": {Name: "pl-analytics", Instruction: "x", Model: "pl-coordinator"}},
		BaseURL: "http://litellm.invalid",
		APIKey:  "sk-test",
		AppName: "pl-assistant",
	}
	request := httptest.NewRequest(http.MethodPost, "/a2a/analytics", strings.NewReader("{}"))
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)

	first := server.handler()
	server.ServeHTTP(httptest.NewRecorder(), request)
	if server.handler() != first {
		t.Fatal("serving a request rebuilt the handler")
	}
}
