package callbacks

import (
	"google.golang.org/adk/v2/agent"
	"google.golang.org/genai"

	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/adk/shape"
)

func BeforeAgent(channel string, resolver Resolver) []agent.BeforeAgentCallback {
	return []agent.BeforeAgentCallback{
		Identity(resolver),
		SeedPermissions(channel),
	}
}

func SeedPermissions(channel string) agent.BeforeAgentCallback {
	return func(ctx agent.Context) (*genai.Content, error) {
		identity := adk.IdentityFrom(ctx)
		if identity.Source == "" {
			identity.Source = channel
		}
		if channel == "" {
			return nil, nil
		}
		if adk.AgentFrom(ctx) == "" {
			adk.SetPermissions(ctx, nil)
		}
		return nil, nil
	}
}

func AfterAgentShape(channel string, schema map[string]any, passages []Passage) agent.AfterAgentCallback {
	shaper := shape.For(channel)
	return func(ctx agent.Context) (*genai.Content, error) {
		content, err := AfterAgent(schema, passages)(ctx)
		if err != nil || content != nil {
			return content, err
		}
		last := lastModelContent(ctx)
		if last == nil {
			return nil, nil
		}
		shaped := shaper.Shape(partsOf(last))
		parts := make([]*genai.Part, 0, len(shaped))
		for _, text := range shaped {
			parts = append(parts, &genai.Part{Text: text})
		}
		return &genai.Content{Role: last.Role, Parts: parts}, nil
	}
}

func partsOf(content *genai.Content) []string {
	var parts []string
	for _, part := range content.Parts {
		parts = append(parts, part.Text)
	}
	return parts
}
