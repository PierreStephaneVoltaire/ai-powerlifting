package promptgate

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"powerlifting/liftprofiles/internal/cache"
	"powerlifting/liftprofiles/internal/execution"
	litellm "powerlifting/prompts"
)

type VersionReader interface {
	AnalysisVersion(ctx context.Context, athlete string) string
}

type Gateway struct {
	client   litellm.Client
	versions VersionReader
}

func New(client litellm.Client, versions VersionReader) *Gateway {
	return &Gateway{client: client, versions: versions}
}

func (g *Gateway) For(athlete, operation string) execution.Inferer {
	return func(ctx context.Context, request cache.Request) (map[string]any, error) {
		started := time.Now()
		req := call(request)
		req.User = athlete
		req.Cache = g.cacheControl(ctx, athlete, operation)
		response, err := g.client.Complete(ctx, req)
		if err != nil {
			return nil, err
		}
		if len(response.ToolCalls) == 0 {
			return nil, fmt.Errorf("no tool call for prompt %s", request.PromptID)
		}

		wrapped := wrap(response)
		slog.Info("prompt_request", "operation", operation, "athlete", athlete, "prompt_id", request.PromptID, "latency_ms", time.Since(started).Milliseconds())
		return wrapped, nil
	}
}

func (g *Gateway) cacheControl(ctx context.Context, athlete, operation string) map[string]any {
	if athlete == "" {
		return map[string]any{"no-cache": true, "no-store": true}
	}
	version := "0"
	if g.versions != nil {
		version = g.versions.AnalysisVersion(ctx, athlete)
	}
	return map[string]any{"namespace": fmt.Sprintf("lift-profiles:%s:%s:%s", athlete, operation, version)}
}

func call(request cache.Request) litellm.Request {
	tools := []litellm.ToolDef{}
	for _, raw := range request.Tools {
		definition, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		encoded, err := json.Marshal(definition["function"])
		if err != nil {
			continue
		}
		var function litellm.ToolFunction
		if err := json.Unmarshal(encoded, &function); err != nil {
			continue
		}
		tools = append(tools, litellm.ToolDef{Type: "function", Function: function})
	}
	return litellm.Request{PromptID: request.PromptID, Variables: variables(request), Tools: tools}
}

func variables(request cache.Request) map[string]any {
	return request.Variables
}

func wrap(response litellm.Response) map[string]any {
	calls := []any{}
	for _, call := range response.ToolCalls {
		calls = append(calls, map[string]any{
			"id":       call.ID,
			"type":     "function",
			"function": map[string]any{"name": call.Function.Name, "arguments": call.Function.Arguments},
		})
	}
	return map[string]any{
		"choices": []any{map[string]any{
			"message":       map[string]any{"content": response.Content, "tool_calls": calls},
			"finish_reason": response.FinishReason,
		}},
	}
}
