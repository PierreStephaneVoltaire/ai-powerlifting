package main

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"powerlifting/cline-dispatcher/internal/config"
	"powerlifting/cline-dispatcher/internal/store"
)

const testWorkerToken = "worker-secret-token"

type rpcEnvelope struct {
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

type toolCallResult struct {
	Content []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content"`
	IsError bool `json:"isError"`
}

type dispatchResult struct {
	JobID  string `json:"job_id"`
	Status string `json:"status"`
	Branch string `json:"branch"`
}

func doRequest(t *testing.T, client *http.Client, method, url, token string, body any) (*http.Response, []byte) {
	t.Helper()
	var reader *bytes.Reader
	if body != nil {
		payload, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(payload)
	} else {
		reader = bytes.NewReader(nil)
	}
	req, err := http.NewRequest(method, url, reader)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, url, err)
	}
	defer resp.Body.Close()
	var buf bytes.Buffer
	if _, err := buf.ReadFrom(resp.Body); err != nil {
		t.Fatalf("read response body: %v", err)
	}
	return resp, buf.Bytes()
}

func callTool(t *testing.T, client *http.Client, baseURL, name string, args any) toolCallResult {
	t.Helper()
	payload := map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "tools/call",
		"params": map[string]any{
			"name":      name,
			"arguments": args,
		},
	}
	resp, body := doRequest(t, client, http.MethodPost, baseURL+"/mcp", "", payload)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("mcp %s status = %d, want 200, body = %s", name, resp.StatusCode, body)
	}
	var env rpcEnvelope
	if err := json.Unmarshal(body, &env); err != nil {
		t.Fatalf("decode rpc response: %v, body = %s", err, body)
	}
	if env.Error != nil {
		t.Fatalf("mcp %s rpc error: %+v", name, *env.Error)
	}
	var result toolCallResult
	if err := json.Unmarshal(env.Result, &result); err != nil {
		t.Fatalf("decode tool result: %v, raw = %s", err, env.Result)
	}
	if result.IsError {
		t.Fatalf("mcp %s tool error: %+v", name, result.Content)
	}
	if len(result.Content) != 1 || result.Content[0].Type != "text" {
		t.Fatalf("unexpected tool content: %+v", result.Content)
	}
	return result
}

func decodeJob(t *testing.T, body []byte) store.Job {
	t.Helper()
	var job store.Job
	if err := json.Unmarshal(body, &job); err != nil {
		t.Fatalf("decode job: %v, body = %s", err, body)
	}
	return job
}

func TestHealthEndpoint(t *testing.T) {
	jobs := store.NewMemoryStore()
	cfg := config.Config{ClineWorkerToken: testWorkerToken, LeaseTTL: time.Minute}
	server := httptest.NewServer(newMux(jobs, cfg, nil, slog.New(slog.DiscardHandler)))
	defer server.Close()

	resp, body := doRequest(t, server.Client(), http.MethodGet, server.URL+"/health", "", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	var payload map[string]string
	if err := json.Unmarshal(body, &payload); err != nil {
		t.Fatalf("decode health body: %v, body = %s", err, body)
	}
	if payload["status"] != "ok" {
		t.Fatalf("health = %v, want status ok", payload)
	}
}

func TestDispatchWorkerLifecycle(t *testing.T) {
	jobs := store.NewMemoryStore()
	cfg := config.Config{ClineWorkerToken: testWorkerToken, LeaseTTL: time.Minute}
	server := httptest.NewServer(newMux(jobs, cfg, nil, slog.New(slog.DiscardHandler)))
	defer server.Close()

	dispatch := callTool(t, server.Client(), server.URL, "dispatch_cline_task", map[string]any{
		"prompt":       "implement the fix",
		"issue_number": 42,
	})
	var dispatched dispatchResult
	if err := json.Unmarshal([]byte(dispatch.Content[0].Text), &dispatched); err != nil {
		t.Fatalf("decode dispatch result: %v, text = %s", err, dispatch.Content[0].Text)
	}
	if dispatched.JobID == "" {
		t.Fatalf("job_id missing: %+v", dispatched)
	}
	if dispatched.Status != store.StatusQueued {
		t.Fatalf("dispatch status = %q, want %q", dispatched.Status, store.StatusQueued)
	}

	resp, body := doRequest(t, server.Client(), http.MethodPost, server.URL+"/worker/claim", testWorkerToken, map[string]string{
		"worker_id": "worker-1",
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("claim status = %d, want 200, body = %s", resp.StatusCode, body)
	}
	claimed := decodeJob(t, body)
	if claimed.ID != dispatched.JobID || claimed.Status != store.StatusRunning || claimed.WorkerID != "worker-1" {
		t.Fatalf("claimed job = %+v", claimed)
	}

	resp, body = doRequest(t, server.Client(), http.MethodPost, server.URL+"/worker/heartbeat", testWorkerToken, map[string]string{
		"job_id":        dispatched.JobID,
		"worker_id":     "worker-1",
		"worktree_path": "/tmp/wt-issue-42",
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("heartbeat status = %d, want 200, body = %s", resp.StatusCode, body)
	}
	heartbeat := decodeJob(t, body)
	if heartbeat.WorktreePath != "/tmp/wt-issue-42" {
		t.Fatalf("worktree_path = %q, want /tmp/wt-issue-42", heartbeat.WorktreePath)
	}

	resp, body = doRequest(t, server.Client(), http.MethodPost, server.URL+"/worker/complete", testWorkerToken, map[string]string{
		"job_id":    dispatched.JobID,
		"worker_id": "worker-1",
		"status":    store.StatusPROpened,
		"pr_url":    "https://github.com/example/repo/pull/7",
		"summary":   "opened draft PR",
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("complete status = %d, want 200, body = %s", resp.StatusCode, body)
	}
	completed := decodeJob(t, body)
	if completed.Status != store.StatusPROpened {
		t.Fatalf("completed status = %q, want %q", completed.Status, store.StatusPROpened)
	}
	if completed.PRURL != "https://github.com/example/repo/pull/7" {
		t.Fatalf("completed pr_url = %q", completed.PRURL)
	}

	status := callTool(t, server.Client(), server.URL, "get_task_status", map[string]any{
		"job_id": dispatched.JobID,
	})
	var final store.Job
	if err := json.Unmarshal([]byte(status.Content[0].Text), &final); err != nil {
		t.Fatalf("decode task status: %v, text = %s", err, status.Content[0].Text)
	}
	if final.Status != store.StatusPROpened {
		t.Fatalf("final status = %q, want %q", final.Status, store.StatusPROpened)
	}
	if final.PRURL != "https://github.com/example/repo/pull/7" {
		t.Fatalf("final pr_url = %q, want https://github.com/example/repo/pull/7", final.PRURL)
	}
}

func TestWorkerRequiresBearerToken(t *testing.T) {
	jobs := store.NewMemoryStore()
	cfg := config.Config{ClineWorkerToken: testWorkerToken, LeaseTTL: time.Minute}
	server := httptest.NewServer(newMux(jobs, cfg, nil, slog.New(slog.DiscardHandler)))
	defer server.Close()

	resp, body := doRequest(t, server.Client(), http.MethodPost, server.URL+"/worker/claim", "", map[string]string{
		"worker_id": "worker-1",
	})
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401, body = %s", resp.StatusCode, body)
	}
}
