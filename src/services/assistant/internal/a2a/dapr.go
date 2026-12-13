package a2a

import (
	"context"
	"errors"
	"fmt"
	"iter"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"github.com/a2aproject/a2a-go/v2/a2asrv"
	"google.golang.org/adk/v2/runner"

	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/workflow"
)

func newDaprExecutor(s *Server, domain string, runnerConfig runner.Config) a2asrv.AgentExecutor {
	execute := func(ctx context.Context, execCtx *a2asrv.ExecutorContext) iter.Seq2[a2a.Event, error] {
		return func(yield func(a2a.Event, error) bool) {
			if s.Domain == nil {
				yield(nil, errors.New("no durable scheduler is configured"))
				return
			}
			ctx, err := s.callerContext(ctx, execCtx, domain)
			if err != nil {
				yield(nil, err)
				return
			}
			instance := instanceID(execCtx)
			if instance == "" {
				yield(nil, errors.New("a2a request carries no task or context id"))
				return
			}
			identity := adk.IdentityFrom(ctx)
			input := workflow.DomainInput{
				Domain:         domain,
				WorkflowID:     instance,
				TurnID:         instance,
				ConversationID: execCtx.ContextID,
				Person:         identity.Person,
				Athlete:        identity.Athlete,
				Request:        requestText(execCtx),
				Model:          s.DomainModelName(),
			}
			if err := s.Domain.ScheduleDomain(ctx, instance, input); err != nil {
				yield(nil, fmt.Errorf("schedule domain workflow: %w", err))
				return
			}
			output, err := s.Domain.WaitDomain(ctx, instance)
			if err != nil {
				yield(nil, fmt.Errorf("wait for domain workflow: %w", err))
				return
			}
			if output.Error != "" {
				yield(nil, errors.New(output.Error))
				return
			}
			reply := a2a.NewMessageForTask(a2a.MessageRoleAgent, execCtx, a2a.NewTextPart(output.Reply))
			if !yield(reply, nil) {
				return
			}
			yield(a2a.NewStatusUpdateEvent(execCtx, a2a.TaskStateCompleted, nil), nil)
		}
	}
	return a2asrv.AgentExecutorFunc(execute)
}

func instanceID(execCtx *a2asrv.ExecutorContext) string {
	if execCtx == nil {
		return ""
	}
	if execCtx.TaskID != "" {
		return string(execCtx.TaskID)
	}
	return execCtx.ContextID
}

func requestText(execCtx *a2asrv.ExecutorContext) string {
	if execCtx == nil || execCtx.Message == nil {
		return ""
	}
	var text string
	for _, part := range execCtx.Message.Parts {
		text += part.Text()
	}
	return text
}

var _ = adk.ErrCallerIdentityRequired
