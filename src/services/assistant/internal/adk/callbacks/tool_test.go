package callbacks

import (
	"context"
	"errors"
	"testing"

	"google.golang.org/adk/v2/agent"

	"powerlifting/assistant/internal/access"
	"powerlifting/assistant/internal/adk"
)

type namedTool string

func (n namedTool) Name() string        { return string(n) }
func (n namedTool) Description() string { return "" }
func (n namedTool) IsLongRunning() bool { return false }

type stubResolver struct {
	identity access.Identity
	err      error
}

func (r stubResolver) Resolve(ctx context.Context, person, athlete string) (access.Identity, error) {
	return r.identity, r.err
}

func mockContext(ctx context.Context) agent.Context {
	mock := agent.NewStrictContextMock(ctx)
	return &mock
}

func TestAllowsUsesCatalogPermissions(t *testing.T) {
	if !Allows([]string{"sessions:read"}, "session_get") {
		t.Fatal("sessions:read should allow session_get")
	}
	if !Allows([]string{"sessions:read"}, "session_list") {
		t.Fatal("sessions:read should allow session_list")
	}
	if Allows([]string{"sessions:read"}, "session_create") {
		t.Fatal("sessions:read must not allow the mutating session_create")
	}
	if Allows(nil, "session_get") {
		t.Fatal("no permissions must allow nothing")
	}
}

func TestBeforeToolRefusesToolOutsideScope(t *testing.T) {
	readOnly := mockContext(adk.SetPermissions(context.Background(), []string{"sessions:read"}))
	if _, err := BeforeTool()(readOnly, namedTool("session_create"), map[string]any{}); !errors.Is(err, ErrToolNotAllowed) {
		t.Fatalf("error = %v, want ErrToolNotAllowed", err)
	}
	args, err := BeforeTool()(readOnly, namedTool("session_get"), map[string]any{"a": 1})
	if err != nil {
		t.Fatalf("in-scope call failed: %v", err)
	}
	if args["a"] != 1 {
		t.Fatal("arguments were not passed through")
	}
}

func TestBeforeToolRefusesDestructiveWithoutConfirmation(t *testing.T) {
	writer := mockContext(adk.SetPermissions(context.Background(), []string{"sessions:write"}))
	if _, err := BeforeTool()(writer, namedTool("session_delete"), map[string]any{}); !errors.Is(err, adk.ErrConfirmationRequired) {
		t.Fatalf("error = %v, want ErrConfirmationRequired", err)
	}
}

func TestBeforeToolWithoutPermissionsRefusesEverything(t *testing.T) {
	if _, err := BeforeTool()(nil, namedTool("session_get"), map[string]any{}); !errors.Is(err, ErrToolNotAllowed) {
		t.Fatalf("error = %v, want ErrToolNotAllowed", err)
	}
}

func TestIdentityRejectsMissingCaller(t *testing.T) {
	if _, err := Identity(stubResolver{})(mockContext(context.Background())); !errors.Is(err, adk.ErrCallerIdentityRequired) {
		t.Fatalf("error = %v, want ErrCallerIdentityRequired", err)
	}
}

func TestIdentityDeniesDeniedCaller(t *testing.T) {
	resolver := stubResolver{err: access.ErrDenied}
	ctx := mockContext(adk.WithIdentity(context.Background(), "person_1", "athlete_1", "analytics", "analytics"))
	if _, err := Identity(resolver)(ctx); !errors.Is(err, adk.ErrCallerDenied) {
		t.Fatalf("error = %v, want ErrCallerDenied", err)
	}
}

func TestAllowsMatchesLiveCatalogScope(t *testing.T) {
	resolved := stubResolver{identity: access.Identity{Permissions: []string{"performance:read"}}}
	if !Allows(resolved.identity.Permissions, "max_target_get") {
		t.Fatal("performance:read should allow max_target_get")
	}
	if Allows(resolved.identity.Permissions, "goals_replace") {
		t.Fatal("performance:read must not allow goals_replace")
	}
}
