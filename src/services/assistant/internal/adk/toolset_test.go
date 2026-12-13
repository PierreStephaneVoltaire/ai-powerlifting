package adk

import (
	"context"
	"testing"

	"powerlifting/assistant/internal/tools"
)

type stubMCP struct {
	listed  []tools.Tool
	called  []string
	token   string
	listErr error
}

func (s *stubMCP) List(context.Context, string) ([]tools.Tool, error) {
	return s.listed, s.listErr
}

func (s *stubMCP) Call(_ context.Context, _, name string, _ map[string]any) (tools.CallResult, error) {
	s.called = append(s.called, name)
	return tools.CallResult{Text: "ok"}, nil
}

func (s *stubMCP) Bearer(context.Context, Caller) (string, error) {
	return s.token, nil
}

func TestPermittedUsesCatalogPermissions(t *testing.T) {
	if !Permitted([]string{"sessions:read"}, "sessions-session_get", []string{"sessions"}, "-") {
		t.Fatal("a namespaced read tool should be permitted")
	}
	if !Permitted([]string{"sessions:read"}, "session_get", []string{"sessions"}, "-") {
		t.Fatal("an unnamespaced read tool should be permitted")
	}
	if Permitted([]string{"sessions:read"}, "session_create", []string{"sessions"}, "-") {
		t.Fatal("a write tool must not be permitted by a read permission")
	}
	if Permitted(nil, "session_get", nil, "-") {
		t.Fatal("no permissions must permit nothing")
	}
	if Permitted([]string{"sessions:read"}, "not_a_real_tool", nil, "-") {
		t.Fatal("an unknown tool must not be permitted")
	}
}

func TestToolsetExposesOnlyPermittedTools(t *testing.T) {
	client := &stubMCP{token: "jwt", listed: []tools.Tool{
		{Name: "session_get", Namespaced: "sessions-session_get"},
		{Name: "session_create", Namespaced: "sessions-session_create"},
	}}
	set := NewToolset(client, Caller{Person: "p", Athlete: "a", Permissions: []string{"sessions:read"}}, []string{"sessions"}, "-")

	exposed, err := set.Tools(nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(exposed) != 1 {
		t.Fatalf("exposed %d tools, want 1", len(exposed))
	}
	if exposed[0].Name() != "sessions-session_get" {
		t.Fatalf("name = %q", exposed[0].Name())
	}
}

func TestToolsetWithoutAClientIsEmpty(t *testing.T) {
	exposed, err := NewToolset(nil, Caller{}, nil, "-").Tools(nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(exposed) != 0 {
		t.Fatalf("exposed %d tools, want 0", len(exposed))
	}
}

func TestToolsetNameAndDescriptionComeFromTheCatalog(t *testing.T) {
	client := &stubMCP{token: "jwt", listed: []tools.Tool{
		{Name: "session_get", Namespaced: "sessions-session_get", Description: "read a session"},
	}}
	set := NewToolset(client, Caller{Permissions: []string{"sessions:read"}}, []string{"sessions"}, "-")

	exposed, err := set.Tools(nil)
	if err != nil {
		t.Fatal(err)
	}
	if exposed[0].Description() != "read a session" {
		t.Fatalf("description = %q", exposed[0].Description())
	}
}
