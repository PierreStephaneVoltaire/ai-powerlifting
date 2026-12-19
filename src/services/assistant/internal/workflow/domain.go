package workflow

import (
	"time"

	"github.com/dapr/durabletask-go/workflow"

	"powerlifting/assistant/internal/activities"
	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/agent"
)

const NameDomainAgent = "DomainAgent"

type DomainInput struct {
	Domain         string           `json:"domain"`
	Task           string           `json:"task,omitempty"`
	TurnID         string           `json:"turn_id"`
	ConversationID string           `json:"conversation_id"`
	ChatID         string           `json:"chat_id,omitempty"`
	WorkflowID     string           `json:"workflow_id"`
	Person         string           `json:"person"`
	Athlete        string           `json:"athlete"`
	Request        string           `json:"request"`
	Model          string           `json:"model"`
	Scope          []string         `json:"scope"`
	Permissions    []string         `json:"permissions"`
	Cache          adk.CacheControl `json:"cache,omitempty"`
}

type DomainOutput struct {
	Status    string   `json:"status"`
	Reply     string   `json:"reply"`
	Error     string   `json:"error,omitempty"`
	Proposals []string `json:"proposals,omitempty"`
}

type DomainStepInput = activities.DomainStepInput

type DomainStepOutput = activities.DomainStepOutput

type DomainConfirm = activities.DomainConfirm

type DomainDecision = activities.DomainDecision

type DomainApprovalOutput = activities.DomainApprovalOutput

const (
	maxDomainSteps = 8
	approvalWait   = 0 * time.Second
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
	var pendingResume []DomainDecision
	for step := 0; step < maxDomainSteps; step++ {
		result, err := call[DomainStepOutput](ctx, activities.NameDomainStep, DomainStepInput{
			Domain: input.Domain, Task: input.Task, TurnID: input.TurnID, ConversationID: input.ConversationID, ChatID: input.ChatID,
			Person: input.Person, Athlete: input.Athlete, Request: input.Request,
			Model: input.Model, Scope: input.Scope, Decisions: decisionKeys(approved),
			Resume: pendingResume, Cache: input.Cache, WorkflowID: input.WorkflowID,
		}, modelRetry)
		if err != nil {
			return nil, err
		}
		approved = append(approved, result.Decisions...)
		pendingResume = nil

		if len(result.Confirmations) == 0 {
			return DomainOutput{Status: statusSucceeded, Reply: result.Reply}, nil
		}

		for _, confirmation := range result.Confirmations {
			decision, err := w.awaitDomainApproval(ctx, input, confirmation)
			if err != nil {
				return nil, err
			}
			approved = append(approved, decision)
			pendingResume = append(pendingResume, decision)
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
	decision, err := call[DomainApprovalOutput](ctx, activities.NameDomainApproval, DomainApprovalInput{
		ProposalID: view.ID, WorkflowID: input.WorkflowID,
	}, quickRetry)
	if err != nil {
		return DomainDecision{}, err
	}
	return DomainDecision{ToolCallID: confirmation.ToolCallID, Operation: confirmation.Operation, Approved: decision.Approved}, nil
}

type DomainApprovalInput = activities.DomainApprovalInput
