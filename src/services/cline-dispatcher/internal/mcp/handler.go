package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"unicode"

	"github.com/google/uuid"

	"powerlifting/cline-dispatcher/internal/store"
)

const (
	protocolVersion = "2025-03-26"
	jsonrpcVersion  = "2.0"
	serverName      = "cline-dispatcher"
	serverVersion   = "1.0.0"
	defaultMode     = "implement"
	maxBodyBytes    = 1 << 20
)

const (
	codeParseError     = -32700
	codeInvalidRequest = -32600
	codeMethodNotFound = -32601
	codeInvalidParams  = -32602
	codeInternalError  = -32603
)

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcErrorBody struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *rpcErrorBody   `json:"error,omitempty"`
}

type toolDefinition struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

type toolsListResult struct {
	Tools []toolDefinition `json:"tools"`
}

type toolCallParams struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
}

type toolContent struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type toolResult struct {
	Content []toolContent `json:"content"`
	IsError bool          `json:"isError,omitempty"`
}

type dispatchOutput struct {
	JobID       string `json:"job_id"`
	Status      string `json:"status"`
	Branch      string `json:"branch"`
	IssueNumber int    `json:"issue_number"`
}

type dispatchArgs struct {
	Prompt      string `json:"prompt"`
	IssueNumber int    `json:"issue_number"`
	Branch      string `json:"branch"`
	Mode        string `json:"mode"`
}

type statusArgs struct {
	JobID string `json:"job_id"`
}

type listArgs struct {
	Status string `json:"status"`
}

type Handler struct {
	jobs store.Store
	log  *slog.Logger
}

func NewHandler(jobs store.Store, log *slog.Logger) http.Handler {
	if log == nil {
		log = slog.Default()
	}
	return &Handler{jobs: jobs, log: log}
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBodyBytes))
	if err != nil {
		h.log.Warn("mcp body read failed", "error", err)
		writeRPC(w, http.StatusBadRequest, errorResponse(nil, codeParseError, "failed to read request body"))
		return
	}
	var req rpcRequest
	if err := json.Unmarshal(body, &req); err != nil {
		h.log.Warn("mcp invalid json", "error", err)
		writeRPC(w, http.StatusBadRequest, errorResponse(nil, codeParseError, "invalid JSON"))
		return
	}
	if req.Method == "" {
		writeRPC(w, http.StatusBadRequest, errorResponse(req.ID, codeInvalidRequest, "missing method"))
		return
	}
	if req.Method == "notifications/initialized" || len(req.ID) == 0 {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	result, rpcErr := h.handle(r.Context(), req)
	if rpcErr != nil {
		writeRPC(w, http.StatusOK, errorResponse(req.ID, rpcErr.Code, rpcErr.Message))
		return
	}
	writeRPC(w, http.StatusOK, rpcResponse{JSONRPC: jsonrpcVersion, ID: req.ID, Result: result})
}

func (h *Handler) handle(ctx context.Context, req rpcRequest) (json.RawMessage, *rpcErrorBody) {
	switch req.Method {
	case "initialize":
		return marshalResult(initializeResult())
	case "ping":
		return json.RawMessage(`{}`), nil
	case "tools/list":
		return marshalResult(toolsListResult{Tools: toolDefinitions()})
	case "tools/call":
		return h.handleToolCall(ctx, req.Params)
	default:
		return nil, &rpcErrorBody{Code: codeMethodNotFound, Message: fmt.Sprintf("method not found: %s", req.Method)}
	}
}

func initializeResult() map[string]any {
	return map[string]any{
		"protocolVersion": protocolVersion,
		"capabilities": map[string]any{
			"tools": map[string]any{},
		},
		"serverInfo": map[string]any{
			"name":    serverName,
			"version": serverVersion,
		},
	}
}

func toolDefinitions() []toolDefinition {
	return []toolDefinition{
		{
			Name:        "dispatch_cline_task",
			Description: "Queue a Cline implementation task in its own git worktree and return the job id.",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"prompt": map[string]any{
						"type":        "string",
						"description": "Task instructions for Cline.",
					},
					"issue_number": map[string]any{
						"type":        "integer",
						"description": "GitHub issue number to reference.",
					},
					"branch": map[string]any{
						"type":        "string",
						"description": "Branch name to create for the worktree.",
					},
					"mode": map[string]any{
						"type":        "string",
						"description": "Execution mode for the task.",
						"default":     defaultMode,
					},
				},
				"required": []string{"prompt"},
			},
		},
		{
			Name:        "get_task_status",
			Description: "Fetch the latest state of a dispatched Cline task.",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"job_id": map[string]any{
						"type":        "string",
						"description": "Job identifier returned by dispatch_cline_task.",
					},
				},
				"required": []string{"job_id"},
			},
		},
		{
			Name:        "list_worktrees",
			Description: "List dispatched tasks and their worktrees, optionally filtered by status.",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"status": map[string]any{
						"type": "string",
						"enum": []string{
							store.StatusQueued,
							store.StatusRunning,
							store.StatusPROpened,
							store.StatusFailed,
						},
					},
				},
			},
		},
	}
}

func (h *Handler) handleToolCall(ctx context.Context, rawParams json.RawMessage) (json.RawMessage, *rpcErrorBody) {
	if len(rawParams) == 0 || string(rawParams) == "null" {
		return nil, &rpcErrorBody{Code: codeInvalidParams, Message: "missing tool call params"}
	}
	var params toolCallParams
	if err := json.Unmarshal(rawParams, &params); err != nil {
		return nil, &rpcErrorBody{Code: codeInvalidParams, Message: fmt.Sprintf("invalid tool call params: %v", err)}
	}
	switch params.Name {
	case "dispatch_cline_task":
		return marshalResult(h.dispatchTask(ctx, params.Arguments))
	case "get_task_status":
		return marshalResult(h.getTaskStatus(ctx, params.Arguments))
	case "list_worktrees":
		return marshalResult(h.listWorktrees(ctx, params.Arguments))
	default:
		return nil, &rpcErrorBody{Code: codeInvalidParams, Message: fmt.Sprintf("unknown tool: %s", params.Name)}
	}
}

func (h *Handler) dispatchTask(ctx context.Context, raw json.RawMessage) toolResult {
	var args dispatchArgs
	if err := decodeArgs(raw, &args); err != nil {
		return errorResult(fmt.Sprintf("invalid arguments: %v", err))
	}
	prompt := strings.TrimSpace(args.Prompt)
	if prompt == "" {
		return errorResult("prompt is required")
	}
	mode := strings.TrimSpace(args.Mode)
	if mode == "" {
		mode = defaultMode
	}
	branch, err := resolveBranch(args.Branch, args.IssueNumber)
	if err != nil {
		return errorResult(err.Error())
	}
	job, err := h.jobs.CreateJob(ctx, &store.Job{
		Prompt:      prompt,
		IssueNumber: args.IssueNumber,
		Branch:      branch,
		Mode:        mode,
	})
	if err != nil {
		return errorResult(fmt.Sprintf("failed to create job: %v", err))
	}
	return jsonResult(dispatchOutput{
		JobID:       job.ID,
		Status:      job.Status,
		Branch:      job.Branch,
		IssueNumber: job.IssueNumber,
	})
}

func (h *Handler) getTaskStatus(ctx context.Context, raw json.RawMessage) toolResult {
	var args statusArgs
	if err := decodeArgs(raw, &args); err != nil {
		return errorResult(fmt.Sprintf("invalid arguments: %v", err))
	}
	jobID := strings.TrimSpace(args.JobID)
	if jobID == "" {
		return errorResult("job_id is required")
	}
	job, err := h.jobs.GetJob(ctx, jobID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return errorResult(fmt.Sprintf("job not found: %s", jobID))
		}
		return errorResult(fmt.Sprintf("failed to get job: %v", err))
	}
	return jsonResult(job)
}

func (h *Handler) listWorktrees(ctx context.Context, raw json.RawMessage) toolResult {
	var args listArgs
	if err := decodeArgs(raw, &args); err != nil {
		return errorResult(fmt.Sprintf("invalid arguments: %v", err))
	}
	status := strings.TrimSpace(args.Status)
	if status != "" && !validStatus(status) {
		return errorResult(fmt.Sprintf("invalid status: %s", status))
	}
	jobs, err := h.jobs.ListJobs(ctx)
	if err != nil {
		return errorResult(fmt.Sprintf("failed to list jobs: %v", err))
	}
	filtered := make([]*store.Job, 0, len(jobs))
	for _, job := range jobs {
		if status != "" && job.Status != status {
			continue
		}
		filtered = append(filtered, job)
	}
	return jsonResult(filtered)
}

func resolveBranch(branch string, issueNumber int) (string, error) {
	candidate := branch
	if candidate == "" {
		if issueNumber > 0 {
			candidate = fmt.Sprintf("fix/issue-%d", issueNumber)
		} else {
			candidate = "chore/cline-task-" + shortUUID()
		}
	}
	if err := validateBranch(candidate); err != nil {
		return "", err
	}
	return candidate, nil
}

func shortUUID() string {
	return strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
}

func validateBranch(branch string) error {
	if branch == "master" || branch == "main" {
		return fmt.Errorf("branch %q is not allowed", branch)
	}
	if strings.HasPrefix(branch, "-") {
		return fmt.Errorf("branch %q must not start with '-'", branch)
	}
	if strings.Contains(branch, "..") {
		return fmt.Errorf("branch %q must not contain '..'", branch)
	}
	for _, r := range branch {
		if unicode.IsSpace(r) || unicode.IsControl(r) {
			return fmt.Errorf("branch %q must not contain whitespace or control characters", branch)
		}
	}
	return nil
}

func validStatus(status string) bool {
	switch status {
	case store.StatusQueued, store.StatusRunning, store.StatusPROpened, store.StatusFailed:
		return true
	default:
		return false
	}
}

func decodeArgs(raw json.RawMessage, target any) error {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	return json.Unmarshal(raw, target)
}

func marshalResult(value any) (json.RawMessage, *rpcErrorBody) {
	data, err := json.Marshal(value)
	if err != nil {
		return nil, &rpcErrorBody{Code: codeInternalError, Message: fmt.Sprintf("failed to encode result: %v", err)}
	}
	return data, nil
}

func textResult(text string) toolResult {
	return toolResult{Content: []toolContent{{Type: "text", Text: text}}}
}

func errorResult(text string) toolResult {
	return toolResult{Content: []toolContent{{Type: "text", Text: text}}, IsError: true}
}

func jsonResult(value any) toolResult {
	data, err := json.Marshal(value)
	if err != nil {
		return errorResult(fmt.Sprintf("failed to encode result: %v", err))
	}
	return textResult(string(data))
}

func errorResponse(id json.RawMessage, code int, message string) rpcResponse {
	if len(id) == 0 {
		id = json.RawMessage("null")
	}
	return rpcResponse{
		JSONRPC: jsonrpcVersion,
		ID:      id,
		Error:   &rpcErrorBody{Code: code, Message: message},
	}
}

func writeRPC(w http.ResponseWriter, status int, resp rpcResponse) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(resp)
}
