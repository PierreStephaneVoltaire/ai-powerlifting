package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"powerlifting/assistant/internal/access"
	"powerlifting/assistant/internal/activities"
	"powerlifting/assistant/internal/store"
	"powerlifting/assistant/internal/workflow"
)

type captureStore struct {
	mu       map[string]struct{}
	lastTurn store.Turn
	turnErr  error
}

func newCaptureStore() *captureStore {
	return &captureStore{mu: map[string]struct{}{}}
}

func (c *captureStore) EnsureConversation(context.Context, store.ConversationRef, string) error {
	return nil
}
func (c *captureStore) InsertTurn(ctx context.Context, turn store.Turn) error {
	if turn.ID == "" {
		return errors.New("empty turn id")
	}
	if _, dup := c.mu[turn.ID]; dup {
		return store.ErrConversationBusy
	}
	c.mu[turn.ID] = struct{}{}
	c.lastTurn = turn
	return nil
}
func (c *captureStore) Turn(context.Context, string) (store.Turn, error) {
	return c.lastTurn, c.turnErr
}
func (c *captureStore) Ping(context.Context) error { return nil }
func (c *captureStore) Advance(context.Context, string, store.Event, string, json.RawMessage) (store.Proposal, error) {
	return store.Proposal{}, nil
}
func (c *captureStore) CancelTurn(context.Context, string) error                  { return nil }
func (c *captureStore) ClearHistory(context.Context, store.ConversationRef) error { return nil }
func (c *captureStore) CompleteTurn(context.Context, store.Completion) error      { return nil }
func (c *captureStore) History(context.Context, store.HistoryQuery) ([]store.HistoryTurn, error) {
	return nil, nil
}
func (c *captureStore) IsParticipant(context.Context, string, string) (bool, error) { return true, nil }
func (c *captureStore) ListGeneralConversations(context.Context, string, string, []string) ([]store.ConversationSummary, error) {
	return nil, nil
}
func (c *captureStore) Progress(context.Context, string) (*store.Progress, error) { return nil, nil }
func (c *captureStore) Proposal(context.Context, string) (store.Proposal, error) {
	return store.Proposal{}, nil
}
func (c *captureStore) ProposalsForTurn(context.Context, string) ([]store.Proposal, error) {
	return nil, nil
}
func (c *captureStore) RecentActivity(context.Context, string, string, int) ([]store.ActivityEvent, error) {
	return nil, nil
}

type captureEngine struct {
	input workflow.TurnInput
	err   error
}

func (e *captureEngine) Schedule(_ context.Context, _ string, input workflow.TurnInput) error {
	e.input = input
	return e.err
}
func (e *captureEngine) Status(context.Context, string) (workflow.EngineStatus, error) {
	return workflow.EngineStatus{Status: "queued"}, nil
}
func (e *captureEngine) Terminate(context.Context, string) error { return nil }
func (e *captureEngine) RaiseApproval(context.Context, string, string, activities.ApprovalEvent) error {
	return nil
}

func accessProfile(t *testing.T) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"permissions":["sessions:read","ai:use"]}`))
	}))
}

func newTestServer(t *testing.T, engine *captureEngine) *Server {
	t.Helper()
	return &Server{Store: newCaptureStore(), Access: access.New(accessProfile(t).URL), Engine: engine, AllowedCallers: []string{"backend"}, Log: slog.Default(), Now: time.Now}
}

func postTurn(t *testing.T, srv *Server, model, effort string) *httptest.ResponseRecorder {
	t.Helper()
	body := `{"messages":[{"role":"user","content":"hello"}],"model":"` + model + `","reasoning_effort":"` + effort + `"}`
	req := httptest.NewRequest("POST", "/v1/conversations/powerlifting:athlete:web:person:general/turns", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-PL-Source-Principal", "spiffe://cluster.local/ns/powerlifting/sa/backend")
	req.Header.Set("X-Person-Pk", "person")
	req.Header.Set("X-Athlete-Pk", "athlete")
	response := httptest.NewRecorder()
	srv.Handler().ServeHTTP(response, req)
	return response
}

func TestTurnAcceptsModelAndReasoningOverrides(t *testing.T) {
	cases := []struct {
		name    string
		model   string
		effort  string
		wantM   string
		wantEff string
	}{
		{"pl-light", "pl-light", "none", "pl-light", "none"},
		{"pl-standard", "pl-standard", "low", "pl-standard", "low"},
		{"pl-strong", "pl-strong", "medium", "pl-strong", "medium"},
		{"effort-high", "", "high", "", "high"},
		{"auto-defaults", "", "", "", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			engine := &captureEngine{}
			srv := newTestServer(t, engine)
			response := postTurn(t, srv, tc.model, tc.effort)
			if response.Code != http.StatusAccepted {
				t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
			}
			if engine.input.Model != tc.wantM {
				t.Errorf("model = %q, want %q", engine.input.Model, tc.wantM)
			}
			if engine.input.ReasoningEffort != tc.wantEff {
				t.Errorf("reasoning_effort = %q, want %q", engine.input.ReasoningEffort, tc.wantEff)
			}
		})
	}
}

func TestTurnRejectsInvalidModelOverride(t *testing.T) {
	engine := &captureEngine{}
	srv := newTestServer(t, engine)
	for _, model := range []string{"gpt-4", "openrouter/fable-5.2", "claude-3-sonnet"} {
		response := postTurn(t, srv, model, "")
		if response.Code != http.StatusUnprocessableEntity {
			t.Fatalf("model %q: status = %d, body = %s", model, response.Code, response.Body.String())
		}
	}
}

func TestTurnRejectsInvalidReasoningEffort(t *testing.T) {
	engine := &captureEngine{}
	srv := newTestServer(t, engine)
	response := postTurn(t, srv, "", "ultra")
	if response.Code != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
}

func TestTurnRequiresAIEntitlement(t *testing.T) {
	profile := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"permissions":["sessions:read"]}`))
	}))
	defer profile.Close()
	server := &Server{Access: access.New(profile.URL), AllowedCallers: []string{"backend"}}
	req := httptest.NewRequest("POST", "/v1/conversations/powerlifting:athlete:web:person:general/turns", strings.NewReader(`{"messages":[{"role":"user","content":"hello"}]}`))
	req.Header.Set("X-PL-Source-Principal", "spiffe://cluster.local/ns/powerlifting/sa/backend")
	req.Header.Set("X-Person-Pk", "person")
	req.Header.Set("X-Athlete-Pk", "athlete")
	response := httptest.NewRecorder()
	server.Handler().ServeHTTP(response, req)
	if response.Code != http.StatusForbidden {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
}

func TestClearRejectsOtherConversations(t *testing.T) {
	server := &Server{AllowedCallers: []string{"backend"}}
	for _, ref := range []string{"powerlifting:other:web:person:general", "powerlifting:athlete:web:peer:general", "powerlifting:athlete:discord:channel"} {
		req := httptest.NewRequest("POST", "/v1/conversations/"+ref+"/clear", nil)
		req.Header.Set("X-PL-Source-Principal", "spiffe://cluster.local/ns/powerlifting/sa/backend")
		req.Header.Set("X-Person-Pk", "person")
		req.Header.Set("X-Athlete-Pk", "athlete")
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, req)
		if response.Code != http.StatusForbidden {
			t.Fatalf("%s: %d", ref, response.Code)
		}
	}
}
