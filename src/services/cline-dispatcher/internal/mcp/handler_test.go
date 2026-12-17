package mcp

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"powerlifting/cline-dispatcher/internal/store"
)

type rpcErrorEnvelope struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type rpcEnvelope struct {
	JSONRPC string            `json:"jsonrpc"`
	ID      json.RawMessage   `json:"id"`
	Result  json.RawMessage   `json:"result"`
	Error   *rpcErrorEnvelope `json:"error"`
}

type toolCallOutput struct {
	Content []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content"`
	IsError bool `json:"isError"`
}

func newTestHandler(t *testing.T) (http.Handler, *store.MemoryStore) {
	t.Helper()
	mem := store.NewMemoryStore()
	logger := slog.New(slog.DiscardHandler)
	return NewHandler(mem, logger), mem
}

func postRaw(t *testing.T, handler http.Handler, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func callRaw(t *testing.T, handler http.Handler, method string, params any) rpcEnvelope {
	t.Helper()
	payload := map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  method,
	}
	if params != nil {
		payload["params"] = params
	}
	body, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal request: %v", err)
	}
	rec := postRaw(t, handler, string(body))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}
	var env rpcEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("decode response: %v, body = %s", err, rec.Body.String())
	}
	if env.JSONRPC != "2.0" {
		t.Fatalf("jsonrpc = %q, want 2.0", env.JSONRPC)
	}
	return env
}

func callTool(t *testing.T, handler http.Handler, name string, args any) toolCallOutput {
	t.Helper()
	params := map[string]any{"name": name}
	if args != nil {
		params["arguments"] = args
	}
	env := callRaw(t, handler, "tools/call", params)
	if env.Error != nil {
		t.Fatalf("tool %s returned rpc error: %+v", name, *env.Error)
	}
	var out toolCallOutput
	if err := json.Unmarshal(env.Result, &out); err != nil {
		t.Fatalf("decode tool result: %v, raw = %s", err, string(env.Result))
	}
	if len(out.Content) != 1 || out.Content[0].Type != "text" {
		t.Fatalf("unexpected content: %+v", out.Content)
	}
	return out
}

func TestMethodNotAllowed(t *testing.T) {
	handler, _ := newTestHandler(t)
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete, http.MethodPatch} {
		req := httptest.NewRequest(method, "/mcp", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusMethodNotAllowed {
			t.Fatalf("%s status = %d, want 405", method, rec.Code)
		}
		if got := rec.Header().Get("Allow"); got != http.MethodPost {
			t.Fatalf("%s Allow = %q, want POST", method, got)
		}
	}
}

func TestInvalidJSON(t *testing.T) {
	handler, _ := newTestHandler(t)
	rec := postRaw(t, handler, "{not json")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	var env rpcEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if env.Error == nil || env.Error.Code != codeParseError {
		t.Fatalf("error = %+v, want code %d", env.Error, codeParseError)
	}
	if string(env.ID) != "null" {
		t.Fatalf("id = %s, want null", string(env.ID))
	}
}

func TestMissingMethod(t *testing.T) {
	handler, _ := newTestHandler(t)
	rec := postRaw(t, handler, `{"jsonrpc":"2.0","id":7}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	var env rpcEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if env.Error == nil || env.Error.Code != codeInvalidRequest {
		t.Fatalf("error = %+v, want code %d", env.Error, codeInvalidRequest)
	}
}

func TestInitialize(t *testing.T) {
	handler, _ := newTestHandler(t)
	env := callRaw(t, handler, "initialize", map[string]any{
		"protocolVersion": "2025-03-26",
		"capabilities":    map[string]any{},
		"clientInfo":      map[string]any{"name": "test", "version": "0.1.0"},
	})
	if env.Error != nil {
		t.Fatalf("unexpected error: %+v", *env.Error)
	}
	var result struct {
		ProtocolVersion string `json:"protocolVersion"`
		Capabilities    struct {
			Tools *map[string]any `json:"tools"`
		} `json:"capabilities"`
		ServerInfo struct {
			Name    string `json:"name"`
			Version string `json:"version"`
		} `json:"serverInfo"`
	}
	if err := json.Unmarshal(env.Result, &result); err != nil {
		t.Fatalf("decode result: %v", err)
	}
	if result.ProtocolVersion != "2025-03-26" {
		t.Fatalf("protocolVersion = %q", result.ProtocolVersion)
	}
	if result.Capabilities.Tools == nil {
		t.Fatalf("capabilities.tools missing")
	}
	if result.ServerInfo.Name != "cline-dispatcher" || result.ServerInfo.Version != "1.0.0" {
		t.Fatalf("serverInfo = %+v", result.ServerInfo)
	}
}

func TestNotificationsInitialized(t *testing.T) {
	handler, _ := newTestHandler(t)
	rec := postRaw(t, handler, `{"jsonrpc":"2.0","method":"notifications/initialized"}`)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("status = %d, want 202", rec.Code)
	}
	if rec.Body.Len() != 0 {
		t.Fatalf("body = %q, want empty", rec.Body.String())
	}
}

func TestPing(t *testing.T) {
	handler, _ := newTestHandler(t)
	env := callRaw(t, handler, "ping", nil)
	if env.Error != nil {
		t.Fatalf("unexpected error: %+v", *env.Error)
	}
	var result map[string]any
	if err := json.Unmarshal(env.Result, &result); err != nil {
		t.Fatalf("decode result: %v", err)
	}
	if result == nil || len(result) != 0 {
		t.Fatalf("ping result = %s, want empty object", string(env.Result))
	}
}

func TestToolsList(t *testing.T) {
	handler, _ := newTestHandler(t)
	env := callRaw(t, handler, "tools/list", nil)
	if env.Error != nil {
		t.Fatalf("unexpected error: %+v", *env.Error)
	}
	var result struct {
		Tools []struct {
			Name        string         `json:"name"`
			Description string         `json:"description"`
			InputSchema map[string]any `json:"inputSchema"`
		} `json:"tools"`
	}
	if err := json.Unmarshal(env.Result, &result); err != nil {
		t.Fatalf("decode result: %v", err)
	}
	if len(result.Tools) != 3 {
		t.Fatalf("tool count = %d, want 3", len(result.Tools))
	}
	byName := map[string]map[string]any{}
	for _, tool := range result.Tools {
		byName[tool.Name] = tool.InputSchema
	}
	dispatchSchema, ok := byName["dispatch_cline_task"]
	if !ok {
		t.Fatalf("dispatch_cline_task missing")
	}
	required, ok := dispatchSchema["required"].([]any)
	if !ok || len(required) != 1 || required[0] != "prompt" {
		t.Fatalf("dispatch_cline_task required = %v", dispatchSchema["required"])
	}
	props := dispatchSchema["properties"].(map[string]any)
	if props["prompt"].(map[string]any)["type"] != "string" {
		t.Fatalf("prompt schema = %v", props["prompt"])
	}
	if props["issue_number"].(map[string]any)["type"] != "integer" {
		t.Fatalf("issue_number schema = %v", props["issue_number"])
	}
	if props["branch"].(map[string]any)["type"] != "string" {
		t.Fatalf("branch schema = %v", props["branch"])
	}
	if props["mode"].(map[string]any)["default"] != "implement" {
		t.Fatalf("mode schema = %v", props["mode"])
	}
	statusSchema, ok := byName["get_task_status"]
	if !ok {
		t.Fatalf("get_task_status missing")
	}
	statusRequired := statusSchema["required"].([]any)
	if len(statusRequired) != 1 || statusRequired[0] != "job_id" {
		t.Fatalf("get_task_status required = %v", statusSchema["required"])
	}
	listSchema, ok := byName["list_worktrees"]
	if !ok {
		t.Fatalf("list_worktrees missing")
	}
	listProps := listSchema["properties"].(map[string]any)
	enumRaw := listProps["status"].(map[string]any)["enum"].([]any)
	if len(enumRaw) != 4 {
		t.Fatalf("list_worktrees enum = %v", enumRaw)
	}
}

type dispatchResponse struct {
	JobID       string `json:"job_id"`
	Status      string `json:"status"`
	Branch      string `json:"branch"`
	IssueNumber int    `json:"issue_number"`
}

func dispatch(t *testing.T, handler http.Handler, args map[string]any) (toolCallOutput, dispatchResponse) {
	t.Helper()
	out := callTool(t, handler, "dispatch_cline_task", args)
	if out.IsError {
		return out, dispatchResponse{}
	}
	var resp dispatchResponse
	if err := json.Unmarshal([]byte(out.Content[0].Text), &resp); err != nil {
		t.Fatalf("decode dispatch response: %v, text = %s", err, out.Content[0].Text)
	}
	return out, resp
}

func TestDispatchDefaultBranchWithIssue(t *testing.T) {
	handler, mem := newTestHandler(t)
	out, resp := dispatch(t, handler, map[string]any{
		"prompt":       "implement the fix",
		"issue_number": 42,
	})
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	if resp.JobID == "" {
		t.Fatalf("job_id missing")
	}
	if resp.Status != store.StatusQueued {
		t.Fatalf("status = %q, want queued", resp.Status)
	}
	if resp.Branch != "fix/issue-42" {
		t.Fatalf("branch = %q, want fix/issue-42", resp.Branch)
	}
	if resp.IssueNumber != 42 {
		t.Fatalf("issue_number = %d, want 42", resp.IssueNumber)
	}
	job, err := mem.GetJob(context.Background(), resp.JobID)
	if err != nil {
		t.Fatalf("get job: %v", err)
	}
	if job.Prompt != "implement the fix" || job.Mode != "implement" || job.Status != store.StatusQueued {
		t.Fatalf("stored job = %+v", job)
	}
}

func TestDispatchDefaultBranchChore(t *testing.T) {
	handler, mem := newTestHandler(t)
	out, resp := dispatch(t, handler, map[string]any{"prompt": "small chore"})
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	if !strings.HasPrefix(resp.Branch, "chore/cline-task-") {
		t.Fatalf("branch = %q, want chore/cline-task- prefix", resp.Branch)
	}
	suffix := strings.TrimPrefix(resp.Branch, "chore/cline-task-")
	if len(suffix) != 12 {
		t.Fatalf("suffix = %q, want 12 chars", suffix)
	}
	if resp.IssueNumber != 0 {
		t.Fatalf("issue_number = %d, want 0", resp.IssueNumber)
	}
	job, err := mem.GetJob(context.Background(), resp.JobID)
	if err != nil {
		t.Fatalf("get job: %v", err)
	}
	if job.Branch != resp.Branch {
		t.Fatalf("stored branch = %q, want %q", job.Branch, resp.Branch)
	}
}

func TestDispatchExplicitBranchAndMode(t *testing.T) {
	handler, mem := newTestHandler(t)
	out, resp := dispatch(t, handler, map[string]any{
		"prompt":       "do the thing",
		"branch":       "fix/custom-branch",
		"mode":         "plan",
		"issue_number": 7,
	})
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	if resp.Branch != "fix/custom-branch" {
		t.Fatalf("branch = %q", resp.Branch)
	}
	job, err := mem.GetJob(context.Background(), resp.JobID)
	if err != nil {
		t.Fatalf("get job: %v", err)
	}
	if job.Branch != "fix/custom-branch" || job.Mode != "plan" || job.IssueNumber != 7 {
		t.Fatalf("stored job = %+v", job)
	}
}

func TestDispatchRejectedBranches(t *testing.T) {
	cases := []string{
		"master",
		"main",
		"-dangerous",
		"feat..ure",
		"has space",
		"tab\tbranch",
		"control\x01char",
		"trailing\nnewline",
	}
	for _, branch := range cases {
		t.Run(branch, func(t *testing.T) {
			handler, mem := newTestHandler(t)
			out, _ := dispatch(t, handler, map[string]any{
				"prompt": "task",
				"branch": branch,
			})
			if !out.IsError {
				t.Fatalf("branch %q was accepted", branch)
			}
			jobs, err := mem.ListJobs(context.Background())
			if err != nil {
				t.Fatalf("list jobs: %v", err)
			}
			if len(jobs) != 0 {
				t.Fatalf("job created for rejected branch %q", branch)
			}
		})
	}
}

func TestDispatchMissingPrompt(t *testing.T) {
	handler, mem := newTestHandler(t)
	out := callTool(t, handler, "dispatch_cline_task", map[string]any{"issue_number": 3})
	if !out.IsError {
		t.Fatalf("expected isError for missing prompt")
	}
	out = callTool(t, handler, "dispatch_cline_task", map[string]any{"prompt": "   "})
	if !out.IsError {
		t.Fatalf("expected isError for blank prompt")
	}
	jobs, err := mem.ListJobs(context.Background())
	if err != nil {
		t.Fatalf("list jobs: %v", err)
	}
	if len(jobs) != 0 {
		t.Fatalf("jobs created = %d, want 0", len(jobs))
	}
}

func TestGetTaskStatusFound(t *testing.T) {
	handler, mem := newTestHandler(t)
	created, err := mem.CreateJob(context.Background(), &store.Job{
		IssueNumber: 99,
		Branch:      "fix/issue-99",
		Prompt:      "fix it",
		Mode:        "implement",
	})
	if err != nil {
		t.Fatalf("create job: %v", err)
	}
	out := callTool(t, handler, "get_task_status", map[string]any{"job_id": created.ID})
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	var job store.Job
	if err := json.Unmarshal([]byte(out.Content[0].Text), &job); err != nil {
		t.Fatalf("decode job: %v", err)
	}
	if job.ID != created.ID || job.Status != store.StatusQueued || job.Branch != "fix/issue-99" || job.IssueNumber != 99 {
		t.Fatalf("job = %+v", job)
	}
}

func TestGetTaskStatusNotFound(t *testing.T) {
	handler, _ := newTestHandler(t)
	out := callTool(t, handler, "get_task_status", map[string]any{"job_id": "missing-id"})
	if !out.IsError {
		t.Fatalf("expected isError for missing job")
	}
	if !strings.Contains(out.Content[0].Text, "not found") {
		t.Fatalf("text = %q, want not found", out.Content[0].Text)
	}
	out = callTool(t, handler, "get_task_status", map[string]any{})
	if !out.IsError {
		t.Fatalf("expected isError for missing job_id")
	}
}

func seedJob(t *testing.T, mem *store.MemoryStore, prompt string, status string) *store.Job {
	t.Helper()
	ctx := context.Background()
	job, err := mem.CreateJob(ctx, &store.Job{Prompt: prompt, Branch: "fix/seed-" + prompt, Mode: "implement"})
	if err != nil {
		t.Fatalf("create job: %v", err)
	}
	if status == store.StatusQueued {
		return job
	}
	claimed, err := mem.ClaimNextJob(ctx, "worker-1", time.Minute)
	if err != nil {
		t.Fatalf("claim job: %v", err)
	}
	if claimed == nil {
		t.Fatalf("no job claimed")
	}
	if status == store.StatusRunning {
		return claimed
	}
	completed, err := mem.CompleteJob(ctx, claimed.ID, "worker-1", status, "https://example.test/pr/1", "done", "")
	if err != nil {
		t.Fatalf("complete job: %v", err)
	}
	return completed
}

func TestListWorktreesAll(t *testing.T) {
	handler, mem := newTestHandler(t)
	first := seedJob(t, mem, "first", store.StatusPROpened)
	second, err := mem.CreateJob(context.Background(), &store.Job{Prompt: "second", Branch: "fix/second", Mode: "implement"})
	if err != nil {
		t.Fatalf("create second job: %v", err)
	}
	out := callTool(t, handler, "list_worktrees", nil)
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	var jobs []store.Job
	if err := json.Unmarshal([]byte(out.Content[0].Text), &jobs); err != nil {
		t.Fatalf("decode jobs: %v", err)
	}
	if len(jobs) != 2 {
		t.Fatalf("job count = %d, want 2", len(jobs))
	}
	ids := map[string]string{}
	for _, job := range jobs {
		ids[job.ID] = job.Status
	}
	if ids[first.ID] != store.StatusPROpened || ids[second.ID] != store.StatusQueued {
		t.Fatalf("jobs = %+v", ids)
	}
}

func TestListWorktreesFiltered(t *testing.T) {
	handler, mem := newTestHandler(t)
	opened := seedJob(t, mem, "opened", store.StatusPROpened)
	queued, err := mem.CreateJob(context.Background(), &store.Job{Prompt: "queued", Branch: "fix/queued", Mode: "implement"})
	if err != nil {
		t.Fatalf("create queued job: %v", err)
	}
	out := callTool(t, handler, "list_worktrees", map[string]any{"status": store.StatusQueued})
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	var jobs []store.Job
	if err := json.Unmarshal([]byte(out.Content[0].Text), &jobs); err != nil {
		t.Fatalf("decode jobs: %v", err)
	}
	if len(jobs) != 1 || jobs[0].ID != queued.ID {
		t.Fatalf("filtered jobs = %+v", jobs)
	}
	out = callTool(t, handler, "list_worktrees", map[string]any{"status": store.StatusPROpened})
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	if err := json.Unmarshal([]byte(out.Content[0].Text), &jobs); err != nil {
		t.Fatalf("decode jobs: %v", err)
	}
	if len(jobs) != 1 || jobs[0].ID != opened.ID {
		t.Fatalf("filtered jobs = %+v", jobs)
	}
	out = callTool(t, handler, "list_worktrees", map[string]any{"status": "bogus"})
	if !out.IsError {
		t.Fatalf("expected isError for invalid status")
	}
}

func TestListWorktreesEmpty(t *testing.T) {
	handler, _ := newTestHandler(t)
	out := callTool(t, handler, "list_worktrees", map[string]any{})
	if out.IsError {
		t.Fatalf("unexpected tool error: %s", out.Content[0].Text)
	}
	if strings.TrimSpace(out.Content[0].Text) != "[]" {
		t.Fatalf("text = %q, want []", out.Content[0].Text)
	}
}

func TestUnknownTool(t *testing.T) {
	handler, _ := newTestHandler(t)
	env := callRaw(t, handler, "tools/call", map[string]any{"name": "no_such_tool", "arguments": map[string]any{}})
	if env.Error == nil {
		t.Fatalf("expected rpc error for unknown tool")
	}
	if env.Error.Code != codeInvalidParams {
		t.Fatalf("error code = %d, want %d", env.Error.Code, codeInvalidParams)
	}
}

func TestUnknownMethod(t *testing.T) {
	handler, _ := newTestHandler(t)
	env := callRaw(t, handler, "bogus/method", nil)
	if env.Error == nil {
		t.Fatalf("expected rpc error for unknown method")
	}
	if env.Error.Code != codeMethodNotFound {
		t.Fatalf("error code = %d, want %d", env.Error.Code, codeMethodNotFound)
	}
}

func TestToolCallInvalidArguments(t *testing.T) {
	handler, _ := newTestHandler(t)
	out := callTool(t, handler, "dispatch_cline_task", map[string]any{"prompt": 123})
	if !out.IsError {
		t.Fatalf("expected isError for wrong argument type")
	}
	env := callRaw(t, handler, "tools/call", map[string]any{})
	if env.Error == nil || env.Error.Code != codeInvalidParams {
		t.Fatalf("error = %+v, want invalid params", env.Error)
	}
}

func TestNilLoggerUsesDefault(t *testing.T) {
	mem := store.NewMemoryStore()
	handler := NewHandler(mem, nil)
	env := callRaw(t, handler, "ping", nil)
	if env.Error != nil {
		t.Fatalf("unexpected error: %+v", *env.Error)
	}
}
