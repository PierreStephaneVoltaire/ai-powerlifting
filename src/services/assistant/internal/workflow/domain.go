package workflow

import (
	"time"

	"github.com/dapr/durabletask-go/workflow"

	"powerlifting/assistant/internal/agent"

	"powerlifting/assistant/internal/activities"
)

const NameDomainAgent = "DomainAgent"

type DomainInput struct {
	Domain         string   `json:"domain"`
	TurnID         string   `json:"turn_id"`
	ConversationID string   `json:"conversation_id"`
	WorkflowID     string   `json:"workflow_id"`
	Person         string   `json:"person"`
	Athlete        string   `json:"athlete"`
	Request        string   `json:"request"`
	Model          string   `json:"model"`
	Scope          []string `json:"scope"`
	Permissions    []string `json:"permissions"`
}

type DomainOutput struct {
	Status    string   `json:"status"`
	Reply     string   `json:"reply"`
	Error     string   `json:"error,omitempty"`
	Proposals []string `json:"proposals,omitempty"`
}

type DomainStepInput struct {
	Domain         string   `json:"domain"`
	TurnID         string   `json:"turn_id"`
	ConversationID string   `json:"conversation_id"`
	Person         string   `json:"person"`
	Athlete        string   `json:"athlete"`
	Request        string   `json:"request"`
	Model          string   `json:"model"`
	Scope          []string `json:"scope"`
	Decisions      []string `json:"decisions"`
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
	Operation string `json:"operation"`
	Approved  bool   `json:"approved"`
}

const (
	maxDomainSteps = 8
	approvalWait   = 0 * time.Second
)

const (
	NameDomainStep     = "DomainStep"
	NameDomainApproval = "DomainApproval"
)

func decisionKeys(decisions []DomainDecision) []string {
	keys := make([]string, 0, len(decisions))
	for _, decision := range decisions {
		keys = append(keys, decision.Operation)
	}
	return keys
}

func (w *Workflows) DomainAgent(ctx *workflow.WorkflowContext) (any, error) {
	var input DomainInput
	if err := ctx.GetInput(&input); err != nil {
		return nil, err
	}
	if input.Person == "" || input.Athlete == "" {
		return DomainOutput{Status: statusFailed, Error: forbiddenReply}, nil
	}

	var approved []DomainDecision
	for step := 0; step < maxDomainSteps; step++ {
		result, err := call[DomainStepOutput](ctx, NameDomainStep, DomainStepInput{
			Domain: input.Domain, TurnID: input.TurnID, ConversationID: input.ConversationID,
			Person: input.Person, Athlete: input.Athlete, Request: input.Request,
			Model: input.Model, Scope: input.Scope, Decisions: decisionKeys(approved),
		}, modelRetry)
		if err != nil {
			return nil, err
		}
		approved = append(approved, result.Decisions...)

		if len(result.Confirmations) == 0 {
			return DomainOutput{Status: statusSucceeded, Reply: result.Reply}, nil
		}

		for _, confirmation := range result.Confirmations {
			decision, err := w.awaitDomainApproval(ctx, input, confirmation)
			if err != nil {
				return nil, err
			}
			approved = append(approved, decision)
		}
	}
	return DomainOutput{Status: statusFailed, Error: "domain agent exceeded the step budget"}, nil
}

func (w *Workflows) awaitDomainApproval(ctx *workflow.WorkflowContext, input DomainInput, confirmation DomainConfirm) (DomainDecision, error) {
	view, err := call[activities.ProposalView](ctx, activities.NamePropose, activities.ProposeInput{
		ID:      confirmation.ToolCallID,
		TurnID:  input.TurnID,
		Subject: activities.Subject{Person: input.Person, Athlete: input.Athlete, ConversationID: input.ConversationID, WorkflowID: input.WorkflowID, Scope: input.Scope},
		Request: agent.ProposalRequest{
			Operation:     confirmation.Operation,
			Arguments:     confirmation.Arguments,
			Summary:       confirmation.Summary,
			TargetID:      confirmation.TargetID,
			ReadOperation: confirmation.ReadOp,
			ReadArguments: confirmation.ReadArgs,
		},
	}, quickRetry)
	if err != nil {
		return DomainDecision{}, err
	}

	waiting := ctx.WaitForExternalEvent(activities.ApprovalEventName(confirmation.ToolCallID), approvalWait)
	if err := waiting.Await(nil); err != nil {
		return DomainDecision{}, err
	}
	decision, err := call[DomainApprovalOutput](ctx, NameDomainApproval, DomainApprovalInput{
		ProposalID: view.ID, WorkflowID: input.WorkflowID,
	}, quickRetry)
	if err != nil {
		return DomainDecision{}, err
	}
	return DomainDecision{Operation: confirmation.Operation, Approved: decision.Approved}, nil
}

type DomainApprovalInput struct {
	ProposalID string `json:"proposal_id"`
	WorkflowID string `json:"workflow_id"`
}

type DomainApprovalOutput struct {
	Approved bool `json:"approved"`
}
