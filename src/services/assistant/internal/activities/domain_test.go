package activities

import (
	"context"
	"errors"
	"testing"

	"powerlifting/assistant/internal/adk"
)

type stubAgent struct {
	input adk.StepInput
	out   adk.StepOutput
	err   error
}

func (s *stubAgent) Run(_ context.Context, input adk.StepInput) (adk.StepOutput, error) {
	s.input = input
	return s.out, s.err
}

func TestADKRunnerPassesTheSubjectThrough(t *testing.T) {
	agent := &stubAgent{out: adk.StepOutput{Reply: "done"}}
	runner := NewADKRunner(agent)

	output, err := runner.Run(context.Background(), Subject{Person: "person_1", Athlete: "athlete_1", WorkflowID: "wf-1"}, DomainStepInput{
		Domain: "imports", Person: "person_1", Athlete: "athlete_1", WorkflowID: "wf-1", ChatID: "context-chat", ConversationID: "stored-conversation", Request: "parse this",
	})
	if err != nil {
		t.Fatal(err)
	}
	if output.Reply != "done" {
		t.Fatalf("reply = %q", output.Reply)
	}
	if agent.input.Domain != "imports" || agent.input.WorkflowID != "wf-1" {
		t.Fatalf("agent input = %+v", agent.input)
	}
	if agent.input.Person != "person_1" || agent.input.Athlete != "athlete_1" {
		t.Fatalf("agent input identity = %+v", agent.input)
	}
	if agent.input.ChatID != "context-chat" || agent.input.ConversationID != "stored-conversation" {
		t.Fatalf("agent input IDs = %+v, want separate chat and conversation IDs", agent.input)
	}
}

func TestADKRunnerConvertsConfirmations(t *testing.T) {
	agent := &stubAgent{out: adk.StepOutput{Confirmations: []adk.Confirmation{{
		ToolCallID: "call-1", Operation: "session_create", Arguments: map[string]any{"a": 1},
	}}}}
	output, err := NewADKRunner(agent).Run(context.Background(), Subject{}, DomainStepInput{Domain: "imports", Person: "p", Athlete: "a"})
	if err != nil {
		t.Fatal(err)
	}
	if len(output.Confirmations) != 1 {
		t.Fatalf("confirmations = %d, want 1", len(output.Confirmations))
	}
	if output.Confirmations[0].Operation != "session_create" {
		t.Fatalf("operation = %q", output.Confirmations[0].Operation)
	}
}

func TestADKRunnerConvertsDecisions(t *testing.T) {
	agent := &stubAgent{out: adk.StepOutput{Decisions: []adk.Decision{{Operation: "session_patch", Approved: true}}}}
	output, err := NewADKRunner(agent).Run(context.Background(), Subject{}, DomainStepInput{Domain: "imports", Person: "p", Athlete: "a"})
	if err != nil {
		t.Fatal(err)
	}
	if len(output.Decisions) != 1 || !output.Decisions[0].Approved {
		t.Fatalf("decisions = %+v", output.Decisions)
	}
}

func TestADKRunnerSurfacesTheAgentError(t *testing.T) {
	agent := &stubAgent{err: errors.New("model unavailable")}
	if _, err := NewADKRunner(agent).Run(context.Background(), Subject{}, DomainStepInput{Domain: "imports", Person: "p", Athlete: "a"}); err == nil {
		t.Fatal("want the agent error")
	}
}

func TestDomainStepRequiresAnIdentity(t *testing.T) {
	deps := &Deps{Domain: NewADKRunner(&stubAgent{})}
	if _, err := deps.DomainStep(context.Background(), DomainStepInput{Domain: "imports"}); !errors.Is(err, ErrDomainIdentityRequired) {
		t.Fatalf("error = %v, want ErrDomainIdentityRequired", err)
	}
}

func TestDomainStepRequiresARunner(t *testing.T) {
	deps := &Deps{}
	if _, err := deps.DomainStep(context.Background(), DomainStepInput{Domain: "imports", Person: "p", Athlete: "a"}); err == nil {
		t.Fatal("want an error without a runner")
	}
}

func TestDomainStepRequiresADomain(t *testing.T) {
	deps := &Deps{Domain: NewADKRunner(&stubAgent{})}
	if _, err := deps.DomainStep(context.Background(), DomainStepInput{Person: "p", Athlete: "a"}); err == nil {
		t.Fatal("want an error without a domain")
	}
}

func TestStaticResolverReturnsPermissions(t *testing.T) {
	resolver := adk.NewStaticResolver([]string{"sessions:read"})
	permissions, err := resolver.Permissions(context.Background(), "p", "a")
	if err != nil {
		t.Fatal(err)
	}
	if len(permissions) != 1 || permissions[0] != "sessions:read" {
		t.Fatalf("permissions = %v", permissions)
	}
}

func TestStaticResolverCopiesItsPermissions(t *testing.T) {
	resolver := adk.NewStaticResolver([]string{"sessions:read"})
	first, _ := resolver.Permissions(context.Background(), "p", "a")
	first[0] = "mutated"
	second, _ := resolver.Permissions(context.Background(), "p", "a")
	if second[0] != "sessions:read" {
		t.Fatal("the resolver leaked its internal slice")
	}
}
