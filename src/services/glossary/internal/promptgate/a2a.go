package promptgate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	a2acall "powerlifting/a2acall"
	"powerlifting/glossary/internal/cache"
	"powerlifting/glossary/internal/execution"
)

const domain = "glossary"

var ErrNoToolCall = errors.New("promptgate: the agent returned no structured output")

type AgentGateway struct {
	client *a2acall.Client
	signer a2acall.AssertionSigner
}

func NewAgentGateway(client *a2acall.Client, signer a2acall.AssertionSigner) *AgentGateway {
	if signer == nil {
		signer = a2acall.NoSigner{}
	}
	return &AgentGateway{client: client, signer: signer}
}

func (g *AgentGateway) Send(ctx context.Context, athlete, promptID string, variables map[string]any) (map[string]any, error) {
	subject := athlete
	if subject == "" {
		subject = "system:glossary"
	}
	assertion, err := g.signer.Assertion(ctx, domain, subject, subject)
	if err != nil {
		return nil, err
	}
	payload, _ := json.Marshal(map[string]any{"task": promptID, "variables": variables})
	result, err := g.client.Send(ctx, a2acall.Request{
		Caller:   a2acall.Caller{Domain: domain, Person: subject, Athlete: subject, Assertion: assertion},
		Text:     string(payload),
		Metadata: map[string]any{"task": promptID, "athlete": subject},
	})
	if err != nil {
		return nil, err
	}
	if result.State == "failed" {
		return nil, fmt.Errorf("promptgate: %s", result.Text)
	}
	return decodeOutput(result.Text)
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

func (g *AgentGateway) For(athlete, operation string) execution.Inferer {
	return func(ctx context.Context, request cache.Request) (map[string]any, error) {
		return g.Send(ctx, athlete, request.PromptID, request.Variables)
	}
}
