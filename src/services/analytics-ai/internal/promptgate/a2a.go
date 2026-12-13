package promptgate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	a2acall "powerlifting/a2acall"
)

const analyticsDomain = "analytics"

var ErrNoToolCall = errors.New("promptgate: the agent returned no structured output")

type AgentGateway struct {
	client    *a2acall.Client
	domain    string
	assertion a2acall.AssertionSigner
}

func NewAgentGateway(client *a2acall.Client, assertion a2acall.AssertionSigner) *AgentGateway {
	if assertion == nil {
		assertion = a2acall.NoSigner{}
	}
	return &AgentGateway{client: client, domain: analyticsDomain, assertion: assertion}
}

func (g AgentGateway) Prompt(ctx context.Context, promptID, payload string, tool map[string]any) (map[string]any, error) {
	scope, _ := ctx.Value(scopeKey{}).(Scope)
	assertion, err := g.assertion.Assertion(ctx, g.domain, scope.Athlete, scope.Athlete)
	if err != nil {
		return nil, err
	}
	request := a2acall.Request{
		Caller: a2acall.Caller{
			Domain:    g.domain,
			Person:    scope.Athlete,
			Athlete:   scope.Athlete,
			Assertion: assertion,
		},
		Text: promptRequest(promptID, payload, tool),
		Metadata: map[string]any{
			"prompt_id": promptID,
			"cache": map[string]any{
				"no-store": scope.Refresh,
				"no-cache": scope.Refresh,
			},
		},
	}
	if scope.Athlete != "" && !scope.Refresh {
		request.Caller.Person = scope.Athlete
	}
	result, err := g.client.Send(ctx, request)
	if err != nil {
		return nil, err
	}
	if result.State == "failed" {
		return nil, fmt.Errorf("promptgate: %s", result.Text)
	}
	return decodeOutput(result.Text)
}

func promptRequest(promptID, payload string, tool map[string]any) string {
	encoded, _ := json.Marshal(map[string]any{
		"prompt_id": promptID,
		"payload":   payload,
		"tool":      tool,
	})
	return string(encoded)
}

func decodeOutput(text string) (map[string]any, error) {
	trimmed := trimFence(text)
	if trimmed == "" {
		return nil, ErrNoToolCall
	}
	var object map[string]any
	if err := json.Unmarshal([]byte(trimmed), &object); err != nil {
		return nil, fmt.Errorf("promptgate: agent output is not JSON: %w", err)
	}
	return object, nil
}

func trimFence(text string) string {
	start := indexAfter(text, "```json")
	if start < 0 {
		start = indexAfter(text, "```")
	}
	if start < 0 {
		return text
	}
	end := lastIndex(text, "```")
	if end <= start {
		return text
	}
	return text[start:end]
}

func indexAfter(text, marker string) int {
	if at := indexOf(text, marker); at >= 0 {
		return at + len(marker)
	}
	return -1
}

func lastIndex(text, marker string) int {
	for i := len(text) - len(marker); i >= 0; i-- {
		if text[i:i+len(marker)] == marker {
			return i
		}
	}
	return -1
}

func indexOf(text, marker string) int {
	for i := 0; i+len(marker) <= len(text); i++ {
		if text[i:i+len(marker)] == marker {
			return i
		}
	}
	return -1
}

var _ = time.Second

type scopeKey struct{}

type Scope struct {
	Athlete string
	Refresh bool
}

func WithScope(ctx context.Context, athlete string, refresh bool) context.Context {
	return context.WithValue(ctx, scopeKey{}, Scope{Athlete: athlete, Refresh: refresh})
}
