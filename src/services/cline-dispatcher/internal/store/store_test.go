package store

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeDapr struct {
	mu          sync.Mutex
	values      map[string]json.RawMessage
	requests    []string
	failStatus  int
	failMethod  string
	indexPrefix string
}

func (f *fakeDapr) setFailure(method string, status int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.failMethod = method
	f.failStatus = status
}

func newFakeDapr() *fakeDapr {
	return &fakeDapr{values: map[string]json.RawMessage{}, indexPrefix: "/v1.0/state/cline-dispatcher-state"}
}

func (f *fakeDapr) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.requests = append(f.requests, request.Method+" "+request.URL.Path)
	if f.failStatus != 0 && (f.failMethod == "" || f.failMethod == request.Method) {
		writer.WriteHeader(f.failStatus)
		return
	}
	if !strings.HasPrefix(request.URL.Path, f.indexPrefix) {
		writer.WriteHeader(http.StatusNotFound)
		return
	}
	key := strings.TrimPrefix(strings.TrimPrefix(request.URL.Path, f.indexPrefix), "/")
	switch request.Method {
	case http.MethodGet:
		if key == "" {
			writer.WriteHeader(http.StatusNotFound)
			return
		}
		value, ok := f.values[key]
		if !ok {
			writer.WriteHeader(http.StatusNoContent)
			return
		}
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write(value)
	case http.MethodPost:
		if key != "" {
			writer.WriteHeader(http.StatusNotFound)
			return
		}
		var entries []struct {
			Key   string          `json:"key"`
			Value json.RawMessage `json:"value"`
		}
		if err := json.NewDecoder(request.Body).Decode(&entries); err != nil {
			writer.WriteHeader(http.StatusBadRequest)
			return
		}
		for _, entry := range entries {
			f.values[entry.Key] = entry.Value
		}
		writer.WriteHeader(http.StatusNoContent)
	default:
		writer.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (f *fakeDapr) storedKeys() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	keys := make([]string, 0, len(f.values))
	for key := range f.values {
		keys = append(keys, key)
	}
	return keys
}

func (f *fakeDapr) storedValues() map[string]json.RawMessage {
	f.mu.Lock()
	defer f.mu.Unlock()
	copied := make(map[string]json.RawMessage, len(f.values))
	for key, value := range f.values {
		copied[key] = append(json.RawMessage(nil), value...)
	}
	return copied
}

func (f *fakeDapr) requestLog() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.requests...)
}

type storeBuilder func(t *testing.T, now func() time.Time) Store

func memoryBuilder(t *testing.T, now func() time.Time) Store {
	t.Helper()
	memory := NewMemoryStore()
	memory.now = now
	return memory
}

func daprBuilder(t *testing.T, now func() time.Time) Store {
	t.Helper()
	fake := newFakeDapr()
	server := httptest.NewServer(fake)
	t.Cleanup(server.Close)
	return &DaprStore{
		baseURL: server.URL + "/v1.0/state/cline-dispatcher-state",
		client:  server.Client(),
		now:     now,
	}
}

func TestStoreContract(t *testing.T) {
	for _, testCase := range []struct {
		name  string
		build storeBuilder
	}{
		{name: "memory", build: memoryBuilder},
		{name: "dapr", build: daprBuilder},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			runStoreContract(t, testCase.build)
		})
	}
}

func runStoreContract(t *testing.T, build storeBuilder) {
	t.Helper()
	ctx := context.Background()
	current := time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
	clock := func() time.Time { return current }
	store := build(t, clock)

	first, err := store.CreateJob(ctx, &Job{IssueNumber: 11, Branch: "fix/issue-11", Prompt: "fix eleven", Mode: "code"})
	if err != nil {
		t.Fatal(err)
	}
	if first.ID == "" || first.Status != StatusQueued || !first.CreatedAt.Equal(current) || !first.UpdatedAt.Equal(current) || !first.LeaseExpiresAt.IsZero() {
		t.Fatalf("unexpected created job: %+v", first)
	}

	current = current.Add(time.Second)
	second, err := store.CreateJob(ctx, &Job{ID: "job-2", IssueNumber: 12, Branch: "fix/issue-12", Prompt: "fix twelve", Mode: "code"})
	if err != nil {
		t.Fatal(err)
	}
	if second.ID != "job-2" || !second.CreatedAt.Equal(current) {
		t.Fatalf("unexpected second job: %+v", second)
	}
	if _, err := store.CreateJob(ctx, &Job{ID: "job-2"}); !errors.Is(err, ErrAlreadyExists) {
		t.Fatalf("duplicate create error = %v", err)
	}

	fetched, err := store.GetJob(ctx, first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if fetched.Branch != "fix/issue-11" || fetched.IssueNumber != 11 || fetched.Prompt != "fix eleven" {
		t.Fatalf("unexpected fetched job: %+v", fetched)
	}
	if _, err := store.GetJob(ctx, "missing"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing get error = %v", err)
	}

	listed, err := store.ListJobs(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(listed) != 2 || listed[0].ID != first.ID || listed[1].ID != second.ID {
		t.Fatalf("unexpected list: %+v", listed)
	}

	current = current.Add(time.Second)
	claimed, err := store.ClaimNextJob(ctx, "worker-a", 10*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if claimed == nil || claimed.ID != first.ID || claimed.Status != StatusRunning || claimed.WorkerID != "worker-a" {
		t.Fatalf("unexpected first claim: %+v", claimed)
	}
	if !claimed.LeaseExpiresAt.Equal(current.Add(10*time.Minute)) || !claimed.UpdatedAt.Equal(current) {
		t.Fatalf("unexpected first claim lease: %+v", claimed)
	}

	claimedSecond, err := store.ClaimNextJob(ctx, "worker-b", 10*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if claimedSecond == nil || claimedSecond.ID != "job-2" || claimedSecond.WorkerID != "worker-b" {
		t.Fatalf("unexpected second claim: %+v", claimedSecond)
	}
	empty, err := store.ClaimNextJob(ctx, "worker-c", 10*time.Minute)
	if err != nil || empty != nil {
		t.Fatalf("expected no claimable job, got %+v err=%v", empty, err)
	}
	current = current.Add(time.Minute)
	heartbeat, err := store.Heartbeat(ctx, "job-2", "worker-b", "/worktrees/wt-12", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if heartbeat.WorktreePath != "/worktrees/wt-12" || !heartbeat.LeaseExpiresAt.Equal(current.Add(15*time.Minute)) || !heartbeat.UpdatedAt.Equal(current) {
		t.Fatalf("unexpected heartbeat: %+v", heartbeat)
	}
	if _, err := store.Heartbeat(ctx, "job-2", "worker-a", "/wrong", time.Minute); !errors.Is(err, ErrLeaseConflict) {
		t.Fatalf("wrong worker heartbeat error = %v", err)
	}
	if _, err := store.Heartbeat(ctx, "missing", "worker-a", "", time.Minute); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing heartbeat error = %v", err)
	}

	current = time.Date(2026, 12, 17, 12, 12, 1, 0, time.UTC)
	reclaimed, err := store.ClaimNextJob(ctx, "worker-c", 30*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if reclaimed == nil || reclaimed.ID != first.ID || reclaimed.WorkerID != "worker-c" || reclaimed.WorktreePath != "" || reclaimed.Status != StatusRunning {
		t.Fatalf("unexpected reclaimed job: %+v", reclaimed)
	}
	if !reclaimed.LeaseExpiresAt.Equal(current.Add(30 * time.Minute)) {
		t.Fatalf("unexpected reclaimed lease: %+v", reclaimed)
	}
	if _, err := store.Heartbeat(ctx, first.ID, "worker-a", "", time.Minute); !errors.Is(err, ErrLeaseConflict) {
		t.Fatalf("expired worker heartbeat error = %v", err)
	}

	current = current.Add(7 * time.Minute)
	reclaimedSecond, err := store.ClaimNextJob(ctx, "worker-d", 10*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if reclaimedSecond == nil || reclaimedSecond.ID != "job-2" || reclaimedSecond.WorkerID != "worker-d" || reclaimedSecond.WorktreePath != "" {
		t.Fatalf("unexpected second reclaimed job: %+v", reclaimedSecond)
	}

	if _, err := store.CompleteJob(ctx, first.ID, "worker-c", "bogus", "", "", ""); !errors.Is(err, ErrInvalidStatus) {
		t.Fatalf("invalid complete status error = %v", err)
	}
	if _, err := store.CompleteJob(ctx, first.ID, "worker-a", StatusPROpened, "https://example.test/pr/1", "done", ""); !errors.Is(err, ErrLeaseConflict) {
		t.Fatalf("wrong worker complete error = %v", err)
	}
	if _, err := store.CompleteJob(ctx, "missing", "worker-c", StatusPROpened, "", "", ""); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing complete error = %v", err)
	}
	completed, err := store.CompleteJob(ctx, first.ID, "worker-c", StatusPROpened, "https://example.test/pr/1", "opened draft pr", "")
	if err != nil {
		t.Fatal(err)
	}
	if completed.Status != StatusPROpened || completed.PRURL != "https://example.test/pr/1" || completed.Summary != "opened draft pr" || completed.Error != "" || !completed.LeaseExpiresAt.IsZero() || !completed.UpdatedAt.Equal(current) {
		t.Fatalf("unexpected completed job: %+v", completed)
	}
	failed, err := store.CompleteJob(ctx, "job-2", "worker-d", StatusFailed, "", "attempted", "cline failed")
	if err != nil {
		t.Fatal(err)
	}
	if failed.Status != StatusFailed || failed.Error != "cline failed" || failed.PRURL != "" || !failed.LeaseExpiresAt.IsZero() {
		t.Fatalf("unexpected failed job: %+v", failed)
	}
	none, err := store.ClaimNextJob(ctx, "worker-e", time.Minute)
	if err != nil || none != nil {
		t.Fatalf("expected no claimable job after completion, got %+v err=%v", none, err)
	}

	current = current.Add(time.Minute)
	expiring, err := store.CreateJob(ctx, &Job{ID: "job-expiring", Branch: "fix/expired", Prompt: "expire", Mode: "code"})
	if err != nil {
		t.Fatal(err)
	}
	claimedExpiring, err := store.ClaimNextJob(ctx, "worker-f", time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if claimedExpiring == nil || claimedExpiring.ID != expiring.ID {
		t.Fatalf("unexpected expiring claim: %+v", claimedExpiring)
	}
	current = current.Add(2 * time.Minute)
	if _, err := store.Heartbeat(ctx, expiring.ID, "worker-f", "", time.Minute); !errors.Is(err, ErrLeaseConflict) {
		t.Fatalf("expired heartbeat error = %v", err)
	}
	if _, err := store.CompleteJob(ctx, expiring.ID, "worker-f", StatusPROpened, "https://example.test/pr/2", "done", ""); !errors.Is(err, ErrLeaseConflict) {
		t.Fatalf("expired complete error = %v", err)
	}
	reclaimedExpiring, err := store.ClaimNextJob(ctx, "worker-g", 5*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if reclaimedExpiring == nil || reclaimedExpiring.ID != expiring.ID || reclaimedExpiring.WorkerID != "worker-g" {
		t.Fatalf("unexpected expired reclaim: %+v", reclaimedExpiring)
	}
	finished, err := store.CompleteJob(ctx, expiring.ID, "worker-g", StatusPROpened, "https://example.test/pr/2", "recovered", "")
	if err != nil {
		t.Fatal(err)
	}
	if finished.Status != StatusPROpened || finished.Summary != "recovered" {
		t.Fatalf("unexpected recovered job: %+v", finished)
	}
}

func TestNewDaprStoreBuildsStateURL(t *testing.T) {
	store := NewDaprStore("3500", "cline-dispatcher-state")
	if store.baseURL != "http://127.0.0.1:3500/v1.0/state/cline-dispatcher-state" {
		t.Fatalf("unexpected base url: %s", store.baseURL)
	}
	if store.client == nil || store.client.Timeout != daprHTTPTimeout {
		t.Fatalf("unexpected client: %+v", store.client)
	}
}

func TestDaprStoreUsesIndexAndJobKeys(t *testing.T) {
	fake := newFakeDapr()
	server := httptest.NewServer(fake)
	defer server.Close()
	now := time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
	store := &DaprStore{
		baseURL: server.URL + "/v1.0/state/cline-dispatcher-state",
		client:  server.Client(),
		now:     func() time.Time { return now },
	}
	ctx := context.Background()
	created, err := store.CreateJob(ctx, &Job{ID: "job-key", Branch: "fix/x", Prompt: "p", Mode: "code"})
	if err != nil {
		t.Fatal(err)
	}
	if created.Status != StatusQueued {
		t.Fatalf("unexpected status: %s", created.Status)
	}
	values := fake.storedValues()
	if len(values) != 2 {
		t.Fatalf("expected exactly job and index keys, got %v", fake.storedKeys())
	}
	var stored Job
	if err := json.Unmarshal(values["job:job-key"], &stored); err != nil {
		t.Fatal(err)
	}
	if stored.ID != "job-key" || stored.Branch != "fix/x" || stored.Status != StatusQueued {
		t.Fatalf("unexpected stored job: %+v", stored)
	}
	var index []string
	if err := json.Unmarshal(values["job-index"], &index); err != nil {
		t.Fatal(err)
	}
	if len(index) != 1 || index[0] != "job-key" {
		t.Fatalf("unexpected index: %v", index)
	}
	if _, err := store.GetJob(ctx, "job-key"); err != nil {
		t.Fatal(err)
	}
	var sawIndexGet, sawJobGet, sawPost bool
	for _, request := range fake.requestLog() {
		switch {
		case request == "GET /v1.0/state/cline-dispatcher-state/job-index":
			sawIndexGet = true
		case strings.HasPrefix(request, "GET /v1.0/state/cline-dispatcher-state/job:job-key"):
			sawJobGet = true
		case request == "POST /v1.0/state/cline-dispatcher-state":
			sawPost = true
		}
	}
	if !sawIndexGet || !sawJobGet || !sawPost {
		t.Fatalf("missing state API calls: index=%v job=%v post=%v log=%v", sawIndexGet, sawJobGet, sawPost, fake.requestLog())
	}
}

func TestDaprStoreMissingIndexAndGhostEntries(t *testing.T) {
	fake := newFakeDapr()
	server := httptest.NewServer(fake)
	defer server.Close()
	store := &DaprStore{baseURL: server.URL + "/v1.0/state/cline-dispatcher-state", client: server.Client(), now: time.Now}
	ctx := context.Background()
	listed, err := store.ListJobs(ctx)
	if err != nil || len(listed) != 0 {
		t.Fatalf("expected empty list, got %+v err=%v", listed, err)
	}
	if _, err := store.GetJob(ctx, "ghost"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing job error = %v", err)
	}
	fake.mu.Lock()
	fake.values["job-index"] = json.RawMessage(`["ghost"]`)
	fake.mu.Unlock()
	listed, err = store.ListJobs(ctx)
	if err != nil || len(listed) != 0 {
		t.Fatalf("expected ghost entry skipped, got %+v err=%v", listed, err)
	}
	claimed, err := store.ClaimNextJob(ctx, "worker-a", time.Minute)
	if err != nil || claimed != nil {
		t.Fatalf("expected no claim from ghost index, got %+v err=%v", claimed, err)
	}
}

func TestDaprStoreHTTPFailureSurfacesErrors(t *testing.T) {
	fake := newFakeDapr()
	server := httptest.NewServer(fake)
	defer server.Close()
	store := &DaprStore{baseURL: server.URL + "/v1.0/state/cline-dispatcher-state", client: server.Client(), now: time.Now}
	ctx := context.Background()

	fake.setFailure(http.MethodGet, http.StatusInternalServerError)
	if _, err := store.ListJobs(ctx); err == nil {
		t.Fatal("expected list error")
	}
	if _, err := store.GetJob(ctx, "job-1"); err == nil {
		t.Fatal("expected get error")
	}
	if _, err := store.CreateJob(ctx, &Job{Branch: "fix/x"}); err == nil {
		t.Fatal("expected create index read error")
	}
	if _, err := store.ClaimNextJob(ctx, "worker-a", time.Minute); err == nil {
		t.Fatal("expected claim error")
	}

	fake.setFailure("", 0)
	if _, err := store.CreateJob(ctx, &Job{ID: "job-1", Branch: "fix/x"}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.ClaimNextJob(ctx, "worker-a", time.Minute); err != nil {
		t.Fatal(err)
	}

	fake.setFailure(http.MethodPost, http.StatusInternalServerError)
	if _, err := store.CreateJob(ctx, &Job{ID: "job-2", Branch: "fix/y"}); err == nil {
		t.Fatal("expected create write error")
	}
	if _, err := store.Heartbeat(ctx, "job-1", "worker-a", "/wt", time.Minute); err == nil {
		t.Fatal("expected heartbeat write error")
	}
	if _, err := store.CompleteJob(ctx, "job-1", "worker-a", StatusPROpened, "https://example.test/pr/1", "done", ""); err == nil {
		t.Fatal("expected complete write error")
	}
}

func TestMemoryStoreIsolatesCallers(t *testing.T) {
	ctx := context.Background()
	store := NewMemoryStore()
	created, err := store.CreateJob(ctx, &Job{Branch: "fix/x"})
	if err != nil {
		t.Fatal(err)
	}
	created.Status = StatusFailed
	created.Branch = "mutated"
	fetched, err := store.GetJob(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if fetched.Status != StatusQueued || fetched.Branch != "fix/x" {
		t.Fatalf("caller mutation leaked into store: %+v", fetched)
	}
	fetched.Branch = "again"
	again, err := store.GetJob(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if again.Branch != "fix/x" {
		t.Fatalf("get mutation leaked into store: %+v", again)
	}
}
