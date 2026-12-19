package activities

import (
	"context"
	"errors"

	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/store"
)

type DomainStepInput struct {
	Domain         string           `json:"domain"`
	Task           string           `json:"task,omitempty"`
	TurnID         string           `json:"turn_id"`
	ConversationID string           `json:"conversation_id"`
	ChatID         string           `json:"chat_id,omitempty"`
	Person         string           `json:"person"`
	Athlete        string           `json:"athlete"`
	WorkflowID     string           `json:"workflow_id"`
	Request        string           `json:"request"`
	Model          string           `json:"model"`
	Scope          []string         `json:"scope"`
	Decisions      []string         `json:"decisions"`
	Resume         []DomainDecision `json:"resume,omitempty"`
	Cache          adk.CacheControl `json:"cache,omitempty"`
}

type DomainStepOutput struct {
	Reply         string           `json:"reply"`
	Confirmations []DomainConfirm  `json:"confirmations"`
	Decisions     []DomainDecision `json:"decisions"`
}

type DomainConfirm struct {
	ToolCallID string         `json:"tool_call_id"`
	Operation  string         `json:"operation"`
	Arguments  map[string]any `json:"arguments"`
	Summary    string         `json:"summary"`
	ReadOp     string         `json:"read_operation"`
	ReadArgs   map[string]any `json:"read_arguments"`
	TargetID   string         `json:"target_id"`
}

type DomainDecision struct {
	ToolCallID string `json:"tool_call_id,omitempty"`
	Operation  string `json:"operation"`
	Approved   bool   `json:"approved"`
}

type DomainApprovalInput struct {
	ProposalID string `json:"proposal_id"`
	WorkflowID string `json:"workflow_id"`
}

type DomainApprovalOutput struct {
	Approved bool        `json:"approved"`
	State    store.State `json:"state"`
}

var (
	ErrDomainProposalUnknown  = errors.New("domain proposal is unknown")
	ErrDomainIdentityRequired = errors.New("domain step requires a person and athlete")
)

type DomainRunner interface {
	Run(ctx context.Context, subject Subject, in DomainStepInput) (DomainStepOutput, error)
}

func (d *Deps) DomainStep(ctx context.Context, in DomainStepInput) (DomainStepOutput, error) {
	if in.Person == "" || in.Athlete == "" {
		return DomainStepOutput{}, ErrDomainIdentityRequired
	}
	if in.Domain == "" {
		return DomainStepOutput{}, errors.New("domain step requires a domain")
	}
	if d.Domain == nil {
		return DomainStepOutput{}, errors.New("no domain runner is configured")
	}
	release, err := d.acquire(ctx)
	if err != nil {
		return DomainStepOutput{}, err
	}
	defer release()

	subject := Subject{
		Person: in.Person, Athlete: in.Athlete,
		ConversationID: in.ConversationID, WorkflowID: in.WorkflowID, Scope: in.Scope,
	}
	return d.Domain.Run(ctx, subject, in)
}

func (d *Deps) DomainApproval(ctx context.Context, in DomainApprovalInput) (DomainApprovalOutput, error) {
	if in.ProposalID == "" {
		return DomainApprovalOutput{}, ErrDomainProposalUnknown
	}
	proposal, err := d.Store.Proposal(ctx, in.ProposalID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return DomainApprovalOutput{}, ErrDomainProposalUnknown
		}
		return DomainApprovalOutput{}, err
	}
	return DomainApprovalOutput{
		Approved: proposal.State == store.StateApproved || proposal.State == store.StateCommitting || proposal.State == store.StateCommitted,
		State:    proposal.State,
	}, nil
}

type ADKRunner struct {
	runner DomainAgent
}

type DomainAgent interface {
	Run(ctx context.Context, input adk.StepInput) (adk.StepOutput, error)
}

func NewADKRunner(agent DomainAgent) *ADKRunner {
	return &ADKRunner{runner: agent}
}

func (r *ADKRunner) Run(ctx context.Context, subject Subject, in DomainStepInput) (DomainStepOutput, error) {
	if r.runner == nil {
		return DomainStepOutput{}, errors.New("no domain agent is configured")
	}
	resume := make([]adk.Decision, 0, len(in.Resume))
	for _, decision := range in.Resume {
		resume = append(resume, adk.Decision{
			ToolCallID: decision.ToolCallID,
			Operation:  decision.Operation,
			Approved:   decision.Approved,
		})
	}
	output, err := r.runner.Run(ctx, adk.StepInput{
		Domain:         in.Domain,
		Task:           in.Task,
		Person:         in.Person,
		Athlete:        in.Athlete,
		ConversationID: in.ConversationID,
		ChatID:         in.ChatID,
		WorkflowID:     in.WorkflowID,
		Request:        in.Request,
		Model:          in.Model,
		Scope:          in.Scope,
		Decisions:      in.Decisions,
		Resume:         resume,
		Cache:          in.Cache,
	})
	if err != nil {
		return DomainStepOutput{}, err
	}
	converted := DomainStepOutput{Reply: output.Reply}
	for _, confirmation := range output.Confirmations {
		converted.Confirmations = append(converted.Confirmations, DomainConfirm{
			ToolCallID: confirmation.ToolCallID,
			Operation:  confirmation.Operation,
			Arguments:  confirmation.Arguments,
			Summary:    confirmation.Summary,
			ReadOp:     confirmation.ReadOp,
			ReadArgs:   confirmation.ReadArgs,
			TargetID:   confirmation.TargetID,
		})
	}
	for _, decision := range output.Decisions {
		converted.Decisions = append(converted.Decisions, DomainDecision{Operation: decision.Operation, Approved: decision.Approved})
	}
	return converted, nil
}
