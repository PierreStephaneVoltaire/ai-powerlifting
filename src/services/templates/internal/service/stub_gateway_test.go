package service

import (
	"context"
	"errors"

	"powerlifting/templates/internal/cache"
	"powerlifting/templates/internal/execution"
)

type stubGateway struct {
	arguments string
}

func (s stubGateway) For(athlete, operation string) execution.Inferer {
	return func(_ context.Context, request cache.Request) (map[string]any, error) {
		if request.PromptID == "" {
			return nil, errors.New("prompt id required")
		}
		return map[string]any{"choices": []any{map[string]any{"message": map[string]any{
			"tool_calls": []any{map[string]any{"function": map[string]any{"arguments": s.arguments}}},
		}}}}, nil
	}
}
