package adk

import (
	"context"
	"errors"
	"testing"

	"google.golang.org/adk/v2/session"
)

func testRunner(t *testing.T, permissions []string) *Runner {
	t.Helper()
	runner, err := NewRunner(RunnerConfig{
		AppName:  "pl-assistant",
		Sessions: session.InMemoryService(),
		BaseURL:  "http://litellm.invalid",
		APIKey:   "sk-test",
		Resolver: NewStaticResolver(permissions),
	})
	if err != nil {
		t.Fatal(err)
	}
	return runner
}

func TestRunnerRequiresASessionService(t *testing.T) {
	if _, err := NewRunner(RunnerConfig{Resolver: NewStaticResolver(nil)}); err == nil {
		t.Fatal("want an error without a session service")
	}
}

func TestRunnerRequiresAPermissionResolver(t *testing.T) {
	if _, err := NewRunner(RunnerConfig{Sessions: session.InMemoryService()}); err == nil {
		t.Fatal("want an error without a permission resolver")
	}
}

func TestRunnerRejectsAMissingDomain(t *testing.T) {
	_, err := testRunner(t, nil).Run(context.Background(), StepInput{Person: "p", Athlete: "a"})
	if !errors.Is(err, ErrDomainRequired) {
		t.Fatalf("error = %v, want ErrDomainRequired", err)
	}
}

func TestRunnerRejectsAMissingCaller(t *testing.T) {
	_, err := testRunner(t, nil).Run(context.Background(), StepInput{Domain: "imports"})
	if !errors.Is(err, ErrCallerIdentityRequired) {
		t.Fatalf("error = %v, want ErrCallerIdentityRequired", err)
	}
}

func TestRunnerRejectsADomainWithoutAnInstruction(t *testing.T) {
	_, err := testRunner(t, nil).Run(context.Background(), StepInput{
		Domain: "no-such-domain", Person: "p", Athlete: "a",
	})
	if !errors.Is(err, ErrInstructionMissing) {
		t.Fatalf("error = %v, want ErrInstructionMissing", err)
	}
}

func TestRunnerSurfacesAResolverFailure(t *testing.T) {
	failing, err := NewRunner(RunnerConfig{
		AppName: "pl-assistant", Sessions: session.InMemoryService(),
		BaseURL: "http://litellm.invalid", APIKey: "sk-test",
		Resolver: NewFailingResolver(ErrIdentityUnavailable),
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = failing.Run(context.Background(), StepInput{Domain: "imports", Person: "p", Athlete: "a"})
	if !errors.Is(err, ErrIdentityUnavailable) {
		t.Fatalf("error = %v, want the resolver failure", err)
	}
}

func TestRunnerUsesTheDefaultModel(t *testing.T) {
	if DefaultModel != "pl-coordinator" {
		t.Fatalf("default model = %q", DefaultModel)
	}
}

func TestChatIdentityPrefersA2AContextOverWorkflowAndConversation(t *testing.T) {
	input := StepInput{ChatID: "context-chat", ConversationID: "stored-conversation", WorkflowID: "workflow"}
	if got := IdentityFrom(WithChatIdentity(context.Background(), "p", "a", "analytics", "analytics", input.ChatID)).ChatID; got != "context-chat" {
		t.Fatalf("chat id = %q, want context-chat", got)
	}
	if got := sessionIDFor(input); got != "workflow" {
		t.Fatalf("ADK session id = %q, want workflow", got)
	}
}

func TestSessionIDPrefersTheWorkflow(t *testing.T) {
	if got := sessionIDFor(StepInput{WorkflowID: "wf", ConversationID: "conv"}); got != "wf" {
		t.Fatalf("session id = %q", got)
	}
	if got := sessionIDFor(StepInput{ConversationID: "conv"}); got != "conv" {
		t.Fatalf("session id = %q", got)
	}
	if got := sessionIDFor(StepInput{ChatID: "chat", ConversationID: "conv"}); got != "chat" {
		t.Fatalf("session id = %q, want chat", got)
	}
	if got := sessionIDFor(StepInput{Person: "p", Athlete: "a"}); got != "p:a" {
		t.Fatalf("session id = %q", got)
	}
}

func TestInstructionForEveryDomainResolves(t *testing.T) {
	for _, domain := range []string{"imports", "analytics", "templates", "glossary", "lift_profiles", "coach", "reference"} {
		if InstructionFor(domain) == "" {
			t.Fatalf("no instruction for %q", domain)
		}
	}
	if InstructionFor("missing") != "" {
		t.Fatal("an unknown domain must not resolve")
	}
	if len(Domains()) < 7 {
		t.Fatalf("domains = %v", Domains())
	}
}
