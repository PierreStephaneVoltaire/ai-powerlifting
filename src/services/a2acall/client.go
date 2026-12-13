package a2acall

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const (
	maxBodyBytes  = 8 << 20
	defaultPoll   = 250 * time.Millisecond
	defaultBudget = 60 * time.Second
)

var (
	ErrUnavailable = errors.New("a2a agent is unavailable")
	ErrBadResponse = errors.New("a2a agent returned an invalid response")
	ErrTimedOut    = errors.New("a2a agent did not finish in time")
)

type Caller struct {
	Domain    string
	Person    string
	Athlete   string
	Assertion string
}

type Config struct {
	BaseURL   string
	APIKey    string
	HTTP      *http.Client
	PollEvery time.Duration
	Budget    time.Duration
	Now       func() time.Time
}

type Client struct {
	config Config
}

func New(config Config) *Client {
	if config.BaseURL == "" {
		config.BaseURL = "http://litellm:4000"
	}
	config.BaseURL = strings.TrimRight(config.BaseURL, "/")
	if config.HTTP == nil {
		config.HTTP = &http.Client{Timeout: 120 * time.Second}
	}
	if config.PollEvery <= 0 {
		config.PollEvery = defaultPoll
	}
	if config.Budget <= 0 {
		config.Budget = defaultBudget
	}
	if config.Now == nil {
		config.Now = time.Now
	}
	return &Client{config: config}
}

type Request struct {
	Caller   Caller
	Text     string
	Metadata map[string]any
	TaskID   string
}

type Result struct {
	State     string
	Text      string
	Data      map[string]any
	TaskID    string
	Artifacts []string
}

type rpcRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int    `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params"`
}

type rpcResponse struct {
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

func (c *Client) Send(ctx context.Context, request Request) (Result, error) {
	taskID, err := c.send(ctx, request, false)
	if err != nil {
		return Result{}, err
	}
	if taskID == "" {
		return Result{State: "completed"}, nil
	}
	deadline := c.config.Now().Add(c.config.Budget)
	for {
		task, err := c.getTask(ctx, request.Caller, taskID)
		if err != nil {
			return Result{}, err
		}
		switch task.State {
		case "completed", "failed", "canceled", "rejected":
			return task, nil
		case "input-required":
			return task, nil
		}
		if c.config.Now().After(deadline) {
			return Result{}, ErrTimedOut
		}
		timer := time.NewTimer(c.config.PollEvery)
		select {
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
			return Result{}, ctx.Err()
		}
	}
}

func (c *Client) SendBlocking(ctx context.Context, request Request) (Result, error) {
	taskID, err := c.send(ctx, request, true)
	if err != nil {
		return Result{}, err
	}
	if taskID == "" {
		return Result{State: "completed"}, nil
	}
	deadline := c.config.Now().Add(c.config.Budget)
	for {
		task, err := c.getTask(ctx, request.Caller, taskID)
		if err != nil {
			return Result{}, err
		}
		if task.State == "" || task.State == "completed" || task.State == "failed" {
			return task, nil
		}
		if c.config.Now().After(deadline) {
			return Result{}, ErrTimedOut
		}
		timer := time.NewTimer(c.config.PollEvery)
		select {
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
			return Result{}, ctx.Err()
		}
	}
}

func (c *Client) send(ctx context.Context, request Request, blocking bool) (string, error) {
	params := map[string]any{
		"message": map[string]any{
			"role":  "user",
			"parts": []map[string]any{{"kind": "text", "text": request.Text}},
		},
	}
	if request.TaskID != "" {
		params["message"].(map[string]any)["taskId"] = request.TaskID
	}
	metadata := map[string]any{}
	for key, value := range request.Metadata {
		metadata[key] = value
	}
	metadata["domain"] = request.Caller.Domain
	metadata["person"] = request.Caller.Person
	metadata["athlete"] = request.Caller.Athlete
	if request.Caller.Assertion != "" {
		metadata["caller_assertion"] = request.Caller.Assertion
	}
	params["metadata"] = metadata
	if blocking {
		params["configuration"] = map[string]any{"blocking": true}
	}

	payload, err := json.Marshal(rpcRequest{JSONRPC: "2.0", ID: 1, Method: "SendMessage", Params: params})
	if err != nil {
		return "", err
	}
	body, err := c.post(ctx, c.endpoint(request.Caller.Domain), payload)
	if err != nil {
		return "", err
	}
	var envelope rpcResponse
	if err := json.Unmarshal(body, &envelope); err != nil {
		return "", ErrBadResponse
	}
	if envelope.Error != nil {
		return "", fmt.Errorf("%w: %s", ErrUnavailable, envelope.Error.Message)
	}
	return taskFromResult(envelope.Result)
}

func (c *Client) getTask(ctx context.Context, caller Caller, taskID string) (Result, error) {
	payload, err := json.Marshal(rpcRequest{
		JSONRPC: "2.0", ID: 1, Method: "GetTask",
		Params: map[string]any{"id": taskID},
	})
	if err != nil {
		return Result{}, err
	}
	body, err := c.post(ctx, c.endpoint(caller.Domain), payload)
	if err != nil {
		return Result{}, err
	}
	var envelope rpcResponse
	if err := json.Unmarshal(body, &envelope); err != nil {
		return Result{}, ErrBadResponse
	}
	if envelope.Error != nil {
		return Result{}, fmt.Errorf("%w: %s", ErrUnavailable, envelope.Error.Message)
	}
	return resultFromTask(envelope.Result, taskID)
}

func (c *Client) endpoint(domain string) string {
	return c.config.BaseURL + "/a2a/" + strings.TrimPrefix(domain, "pl-")
}

func (c *Client) post(ctx context.Context, url string, payload []byte) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("A2A-Version", "1.0")
	if c.config.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.config.APIKey)
	}
	response, err := c.config.HTTP.Do(req)
	if err != nil {
		return nil, ErrUnavailable
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, maxBodyBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxBodyBytes {
		return nil, fmt.Errorf("a2a response exceeds %d bytes", maxBodyBytes)
	}
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%w: status %d", ErrUnavailable, response.StatusCode)
	}
	return body, nil
}

func taskFromResult(raw json.RawMessage) (string, error) {
	var direct struct {
		Task   *taskShape `json:"task"`
		Status *struct {
			State string `json:"state"`
		} `json:"status"`
		ID string `json:"id"`
	}
	if err := json.Unmarshal(raw, &direct); err != nil {
		return "", ErrBadResponse
	}
	if direct.Task != nil {
		return direct.Task.ID, nil
	}
	if direct.Status != nil && direct.Status.State != "" {
		return direct.ID, nil
	}
	return "", nil
}

type taskShape struct {
	ID     string `json:"id"`
	Status struct {
		State string `json:"state"`
	} `json:"status"`
	Artifacts []struct {
		Parts []struct {
			Text string `json:"text"`
		} `json:"parts"`
	} `json:"artifacts"`
}

func resultFromTask(raw json.RawMessage, fallback string) (Result, error) {
	task := &taskShape{}
	if err := json.Unmarshal(raw, task); err != nil {
		return Result{}, ErrBadResponse
	}
	result := Result{State: task.Status.State, TaskID: fallback}
	if task.ID != "" {
		result.TaskID = task.ID
	}
	for _, artifact := range task.Artifacts {
		for _, part := range artifact.Parts {
			result.Text += part.Text
			result.Artifacts = append(result.Artifacts, part.Text)
		}
	}
	return result, nil
}
