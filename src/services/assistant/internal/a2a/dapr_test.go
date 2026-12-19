package a2a

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/json"
	"time"

	"net/http"
	"net/http/httptest"
	"powerlifting/assistant/internal/token"
	"strings"
	"testing"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"google.golang.org/adk/v2/session"

	"powerlifting/assistant/internal/workflow"
)

type fakeScheduler struct {
	scheduled []workflow.DomainInput
	output    workflow.DomainOutput
	err       error
}

func (f *fakeScheduler) ScheduleDomain(_ context.Context, _ string, input workflow.DomainInput) error {
	f.scheduled = append(f.scheduled, input)
	return nil
}

func (f *fakeScheduler) WaitDomain(context.Context, string) (workflow.DomainOutput, error) {
	if f.err != nil {
		return workflow.DomainOutput{}, f.err
	}
	return f.output, nil
}

func daprServer(t *testing.T, scheduler DomainScheduler) *Server {
	t.Helper()
	return &Server{
		Agents:   map[string]Agent{"analytics": {Name: "pl-analytics", Instruction: "x", Model: "pl-coordinator"}},
		BaseURL:  "http://litellm.invalid",
		APIKey:   "sk-test",
		AppName:  "pl-assistant",
		Sessions: session.InMemoryService(),
		Domain:   scheduler,
	}
}

func sendWith(t *testing.T, handler http.Handler, path string, assertion string) *httptest.ResponseRecorder {
	t.Helper()
	return sendWithContext(t, handler, path, assertion, "chat_42", map[string]any{})
}

func sendWithContext(t *testing.T, handler http.Handler, path, assertion, contextID string, metadata map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	if assertion != "" {
		metadata["caller_assertion"] = assertion
	}
	params, err := json.Marshal(a2a.SendMessageRequest{
		Message: &a2a.Message{ID: "m1", ContextID: contextID, Role: a2a.MessageRoleUser, Parts: a2a.ContentParts{a2a.NewTextPart("ping")}, Metadata: metadata},
	})
	if err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": json.RawMessage(params)})
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, path, strings.NewReader(string(body)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("A2A-Version", "1.0")
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func signingKey(t *testing.T) *ecdsa.PrivateKey {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func assertionFor(t *testing.T, key *ecdsa.PrivateKey, domain string) string {
	t.Helper()
	signer := &token.CallerSigner{Key: key, TTL: time.Minute, Now: time.Now}
	raw, err := signer.Mint(domain, nil, "person_1", "athlete_1")
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestDaprSchedulerIsUsedNotTheInProcessRunner(t *testing.T) {
	scheduler := &fakeScheduler{output: workflow.DomainOutput{Status: "succeeded", Reply: "durable reply"}}
	server := daprServer(t, scheduler)
	key := signingKey(t)
	server.Verifier = NewVerifier(&key.PublicKey)

	sendWith(t, server.Handler(), "/a2a/analytics", assertionFor(t, key, "analytics"))

	if len(scheduler.scheduled) != 1 {
		t.Fatalf("scheduled %d workflows, want 1 through Dapr", len(scheduler.scheduled))
	}
	if scheduler.scheduled[0].Domain != "analytics" {
		t.Fatalf("domain = %q, want analytics", scheduler.scheduled[0].Domain)
	}
}

func TestDaprSchedulerSeparatesChatAndConversationIDs(t *testing.T) {
	scheduler := &fakeScheduler{output: workflow.DomainOutput{Status: "succeeded", Reply: "durable reply"}}
	server := daprServer(t, scheduler)
	key := signingKey(t)
	server.Verifier = NewVerifier(&key.PublicKey)

	recorder := sendWithContext(t, server.Handler(), "/a2a/analytics", assertionFor(t, key, "analytics"), "chat_42", map[string]any{
		"conversation_id": "untrusted-conversation",
	})

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", recorder.Code, recorder.Body.String())
	}
	if len(scheduler.scheduled) != 1 {
		t.Fatalf("scheduled %d workflows, want 1", len(scheduler.scheduled))
	}
	input := scheduler.scheduled[0]
	if input.ChatID != "chat_42" {
		t.Fatalf("chat id = %q, want chat_42", input.ChatID)
	}
	if input.ConversationID != "" {
		t.Fatalf("conversation id = %q, want empty because contextId is not a stored conversation key", input.ConversationID)
	}
}

func TestDaprSchedulerReturnsTheWorkflowReply(t *testing.T) {
	scheduler := &fakeScheduler{output: workflow.DomainOutput{Status: "succeeded", Reply: "durable reply"}}
	server := daprServer(t, scheduler)
	key := signingKey(t)
	server.Verifier = NewVerifier(&key.PublicKey)
	recorder := sendWith(t, server.Handler(), "/a2a/analytics", assertionFor(t, key, "analytics"))

	if !strings.Contains(recorder.Body.String(), "durable reply") {
		t.Fatalf("body = %s, want the durable reply", recorder.Body.String())
	}
}

func TestDaprSchedulerFailureBecomesAnA2AError(t *testing.T) {
	scheduler := &fakeScheduler{err: context.DeadlineExceeded}
	server := daprServer(t, scheduler)
	key := signingKey(t)
	server.Verifier = NewVerifier(&key.PublicKey)
	recorder := sendWith(t, server.Handler(), "/a2a/analytics", assertionFor(t, key, "analytics"))

	if recorder.Code != 200 {
		t.Fatalf("status = %d, want 200 with a jsonrpc error", recorder.Code)
	}
	var envelope struct {
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode: %v (%s)", err, recorder.Body.String())
	}
	if envelope.Error == nil {
		t.Fatalf("want a jsonrpc error, got %s", recorder.Body.String())
	}
}

func TestWithoutASchedulerTheInProcessPathStillWorks(t *testing.T) {
	server := &Server{
		Agents:   map[string]Agent{"domain": {Name: "pl-domain", Instruction: "reply", Model: "pl-coordinator"}},
		BaseURL:  "http://litellm.invalid",
		AppName:  "pl-assistant",
		Sessions: session.InMemoryService(),
	}
	recorder := sendWith(t, server.Handler(), "/a2a/domain", "")
	if recorder.Code != 200 {
		t.Fatalf("status = %d, want 200", recorder.Code)
	}
}
