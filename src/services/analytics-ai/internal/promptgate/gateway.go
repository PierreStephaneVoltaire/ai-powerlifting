package promptgate

import (
	"context"
	"encoding/json"
	"fmt"

	"powerlifting/analytics-ai/internal/pyjson"
	litellm "powerlifting/prompts"
)

type ToolDefinition = litellm.ToolFunction

type scopeKey struct{}

type Scope struct {
	Athlete string
	Refresh bool
}

func WithScope(ctx context.Context, athlete string, refresh bool) context.Context {
	return context.WithValue(ctx, scopeKey{}, Scope{Athlete: athlete, Refresh: refresh})
}

type VersionReader interface {
	AnalysisVersion(ctx context.Context, athlete string) string
}

type Gateway struct {
	client   litellm.Client
	versions VersionReader
}

func New(client litellm.Client, versions VersionReader) Gateway {
	return Gateway{client: client, versions: versions}
}

func (g Gateway) Prompt(ctx context.Context, promptID, payload string, tool map[string]any) (map[string]any, error) {
	definition, err := toolDefinition(tool)
	if err != nil {
		return nil, err
	}
	req := litellm.Request{
		PromptID:  promptID,
		Variables: map[string]any{"payload": payload},
		Tools:     []litellm.ToolDef{{Type: "function", Function: definition}},
	}
	if scope, ok := ctx.Value(scopeKey{}).(Scope); ok && scope.Athlete != "" && !scope.Refresh {
		version := "0"
		if g.versions != nil {
			version = g.versions.AnalysisVersion(ctx, scope.Athlete)
		}
		req.User = scope.Athlete
		req.Cache = map[string]any{"namespace": fmt.Sprintf("analytics-ai:%s:%s:%s", scope.Athlete, promptID, version)}
	} else {
		req.Cache = map[string]any{"no-cache": true, "no-store": true}
	}
	response, err := g.client.Complete(ctx, req)
	if err != nil {
		return nil, err
	}
	if len(response.ToolCalls) == 0 {
		return nil, fmt.Errorf("no tool call for prompt %s", promptID)
	}
	if response.ToolCalls[0].Function.Name != definition.Name {
		return nil, fmt.Errorf("prompt %s called %s instead of %s", promptID, response.ToolCalls[0].Function.Name, definition.Name)
	}
	decoded, err := pyjson.Decode([]byte(response.ToolCalls[0].Function.Arguments))
	if err != nil {
		return nil, fmt.Errorf("tool arguments: %w", err)
	}
	object, ok := decoded.(map[string]any)
	if !ok {
		return nil, fmt.Errorf("tool arguments are not an object")
	}
	return object, nil
}

func toolDefinition(tool map[string]any) (ToolDefinition, error) {
	if tool == nil {
		return ToolDefinition{}, fmt.Errorf("tool schema is required")
	}
	function, ok := tool["function"].(map[string]any)
	if !ok {
		return ToolDefinition{}, fmt.Errorf("tool schema has no function")
	}
	name, _ := function["name"].(string)
	if name == "" {
		return ToolDefinition{}, fmt.Errorf("tool schema has no name")
	}
	description, _ := function["description"].(string)
	encoded, err := json.Marshal(function["parameters"])
	if err != nil {
		return ToolDefinition{}, err
	}
	return ToolDefinition{Name: name, Description: description, Parameters: encoded}, nil
}
