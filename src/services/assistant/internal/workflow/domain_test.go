package workflow

import (
	"context"
	"testing"
	"time"

	"github.com/dapr/durabletask-go/api"
	"github.com/dapr/durabletask-go/backend"
	"github.com/dapr/durabletask-go/backend/sqlite"
	"github.com/dapr/durabletask-go/task"
)

func startDomainHub(t *testing.T, registry *task.TaskRegistry) backend.TaskHubClient {
	t.Helper()
	hub := sqlite.NewSqliteBackend(sqlite.NewSqliteOptions(""), backend.DefaultLogger())
	executor := task.NewTaskExecutor(registry)
	workflowWorker := backend.NewWorkflowWorker(backend.WorkflowWorkerOptions{
		Backend: hub, Executor: executor, Logger: backend.DefaultLogger(), AppID: "pl-assistant-test",
	})
	activityWorker := backend.NewActivityTaskWorker(hub, executor, backend.DefaultLogger())
	taskHub := backend.NewTaskHubWorker(hub, workflowWorker, activityWorker, backend.DefaultLogger())
	if err := taskHub.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = taskHub.Shutdown(context.Background()) })
	return backend.NewTaskHubClient(hub)
}

func domainOrchestration(steps func(*task.OrchestrationContext) (any, error)) *task.TaskRegistry {
	registry := task.NewTaskRegistry()
	if err := registry.AddOrchestratorN(NameDomainAgent, func(ctx *task.WorkflowContext) (any, error) {
		return steps(ctx)
	}); err != nil {
		panic(err)
	}
	return registry
}

func TestDomainAgentWaitsForApprovalAndResumes(t *testing.T) {
	ctx := t.Context()
	client := startDomainHub(t, domainOrchestration(func(ctx *task.WorkflowContext) (any, error) {
		waiting := ctx.WaitForSingleEvent("proposal-call-1", 30*time.Second)
		var payload any
		if err := waiting.Await(&payload); err != nil {
			return nil, err
		}
		return DomainOutput{Status: statusSucceeded, Reply: "approved after resume"}, nil
	}))

	id, err := client.ScheduleNewWorkflow(ctx, NameDomainAgent, api.WithInput(DomainInput{
		Domain: "analytics", Person: "person_1", Athlete: "athlete_1", Request: "update my maxes",
	}))
	if err != nil {
		t.Fatal(err)
	}

	select {
	case <-time.After(2 * time.Second):
	case <-ctx.Done():
	}

	if err := client.RaiseEvent(ctx, id, "proposal-call-1"); err != nil {
		t.Fatal(err)
	}

	metadata, err := client.WaitForWorkflowCompletion(ctx, id)
	if err != nil {
		t.Fatalf("workflow failed: %v", err)
	}
	if metadata.RuntimeStatus != api.RUNTIME_STATUS_COMPLETED {
		t.Fatalf("runtime status = %v, want completed", metadata.RuntimeStatus)
	}
}

func TestDomainAgentStaysWaitingUntilRaised(t *testing.T) {
	ctx := t.Context()
	client := startDomainHub(t, domainOrchestration(func(ctx *task.WorkflowContext) (any, error) {
		waiting := ctx.WaitForSingleEvent("never-raised", 20*time.Second)
		var payload any
		if err := waiting.Await(&payload); err != nil {
			return nil, err
		}
		return DomainOutput{Status: statusSucceeded}, nil
	}))

	id, err := client.ScheduleNewWorkflow(ctx, NameDomainAgent, api.WithInput(DomainInput{
		Domain: "analytics", Person: "person_1", Athlete: "athlete_1",
	}))
	if err != nil {
		t.Fatal(err)
	}

	metadata, err := client.WaitForWorkflowStart(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if metadata.RuntimeStatus != api.RUNTIME_STATUS_RUNNING {
		t.Fatalf("runtime status = %v, want running while waiting", metadata.RuntimeStatus)
	}
}
