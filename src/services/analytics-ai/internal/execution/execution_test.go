package execution

import (
	"context"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"

	"powerlifting/analytics-ai/internal/apperr"
	"powerlifting/analytics-ai/internal/cache"
)

func testDeps(t *testing.T) (cache.Prompts, Store) {
	t.Helper()
	server := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: server.Addr()})
	t.Cleanup(func() { _ = client.Close() })
	return cache.Prompts{KV: cache.Redis{Client: client}}, RedisStore{Client: client}
}

func TestCrossReplicaPollAndResumeAfterStartReturnsRunning(t *testing.T) {
	prompts, shared := testDeps(t)
	podA := NewWithStore(prompts, shared)
	podB := NewWithStore(prompts, shared)
	podA.PollWindow = 30 * time.Millisecond
	podB.PollWindow = 500 * time.Millisecond

	releaseFetch := make(chan struct{})
	meta := Meta{JobID: "job_1", Athlete: "athlete_1", Person: "person_1", Operation: "block_program_evaluation"}
	var mu sync.Mutex
	var finishedResult any

	makeRun := func(waitForGate bool) Run {
		return func(ctx context.Context, infer Inferer) (any, error) {
			if waitForGate {
				<-releaseFetch
			}
			reply, err := infer(ctx, cache.Request{
				Messages: []any{map[string]any{"role": "user", "content": "evaluate"}},
			})
			if err != nil {
				return nil, err
			}
			return map[string]any{"reply": reply}, nil
		}
	}
	finish := func(_ context.Context, _ Meta, result any, _ error) {
		mu.Lock()
		finishedResult = result
		mu.Unlock()
	}

	outcome, err := podA.Start(context.Background(), meta, makeRun(true), finish)
	if err != nil {
		t.Fatalf("start failed: %v", err)
	}
	if outcome.Status != StatusRunning || outcome.ExecutionID == "" {
		t.Fatalf("expected running outcome, got %+v", outcome)
	}

	close(releaseFetch)

	factory := func(_ Meta) (Run, Finish, error) {
		return makeRun(false), finish, nil
	}
	polled, err := podB.Resume(context.Background(), outcome.ExecutionID, "job_1", "athlete_1", "", nil, factory)
	if err != nil {
		t.Fatalf("poll on pod B failed: %v", err)
	}
	if polled.Status != StatusNeedsInference || polled.Challenge == nil {
		t.Fatalf("expected needs_inference on pod B, got %+v", polled)
	}

	resumed, err := podB.Resume(context.Background(), outcome.ExecutionID, "job_1", "athlete_1", polled.Challenge.ID, map[string]any{"ok": true}, factory)
	if err != nil {
		t.Fatalf("resume on pod B failed: %v", err)
	}
	mu.Lock()
	gotFinished := finishedResult
	mu.Unlock()
	if resumed.Status != StatusSucceeded || resumed.Result == nil || gotFinished == nil {
		t.Fatalf("expected succeeded outcome on pod B, got %+v", resumed)
	}
}

func TestCrossReplicaResumeSurvivesPodLossAndRejectsDuplicateAnswer(t *testing.T) {
	prompts, shared := testDeps(t)
	podA := NewWithStore(prompts, shared)
	podB := NewWithStore(prompts, shared)
	podC := NewWithStore(prompts, shared)

	meta := Meta{JobID: "job_2", Athlete: "athlete_1", Person: "person_1", Operation: "block_correlation_analysis"}
	run := func(ctx context.Context, infer Inferer) (any, error) {
		reply, err := infer(ctx, cache.Request{
			Messages: []any{map[string]any{"role": "user", "content": "correlate"}},
		})
		if err != nil {
			return nil, err
		}
		return map[string]any{"done": true, "reply": reply}, nil
	}
	finish := func(_ context.Context, _ Meta, _ any, _ error) {}
	factory := func(_ Meta) (Run, Finish, error) { return run, finish, nil }

	started, err := podA.Start(context.Background(), meta, run, finish)
	if err != nil || started.Status != StatusNeedsInference || started.Challenge == nil {
		t.Fatalf("expected needs_inference from pod A, got %+v %v", started, err)
	}

	podA = nil

	if lookedUp, found := podB.Lookup(context.Background(), started.ExecutionID); !found || lookedUp.Operation != meta.Operation {
		t.Fatalf("pod B failed to look up execution after pod A loss: %+v %v", lookedUp, found)
	}

	var wg sync.WaitGroup
	results := make(chan error, 2)
	for _, pod := range []*Manager{podB, podC} {
		wg.Add(1)
		go func(m *Manager) {
			defer wg.Done()
			_, callErr := m.Resume(context.Background(), started.ExecutionID, "job_2", "athlete_1", started.Challenge.ID, map[string]any{"summary": "ok"}, factory)
			results <- callErr
		}(pod)
	}
	wg.Wait()
	close(results)

	succeeded, conflicted := 0, 0
	for callErr := range results {
		if callErr == nil {
			succeeded++
			continue
		}
		if appErr, ok := callErr.(*apperr.Error); ok && appErr.Status == http.StatusConflict {
			conflicted++
			continue
		}
		t.Fatalf("unexpected concurrent resume error: %v", callErr)
	}
	if succeeded != 1 || conflicted != 1 {
		t.Fatalf("expected 1 success and 1 conflict, got succeeded=%d conflicted=%d", succeeded, conflicted)
	}
}
