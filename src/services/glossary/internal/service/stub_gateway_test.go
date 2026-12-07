package service

import (
	"context"
	"encoding/json"
	"sync"

	"powerlifting/glossary/internal/cache"
	"powerlifting/glossary/internal/execution"
)

type promptCall struct {
	PromptID  string
	Variables map[string]any
	Tool      string
}

type stubGateway struct {
	mu      sync.Mutex
	calls   []promptCall
	answers []map[string]any
	err     error
}

func (s *stubGateway) For(athlete, operation string) execution.Inferer {
	return func(_ context.Context, request cache.Request) (map[string]any, error) {
		s.mu.Lock()
		defer s.mu.Unlock()

		name := ""
		if len(request.Tools) > 0 {
			definition, _ := request.Tools[0].(map[string]any)
			function, _ := definition["function"].(map[string]any)
			name, _ = function["name"].(string)
		}
		s.calls = append(s.calls, promptCall{PromptID: request.PromptID, Variables: request.Variables, Tool: name})
		if s.err != nil {
			return nil, s.err
		}
		if len(s.answers) == 0 {
			return map[string]any{"choices": []any{map[string]any{"message": map[string]any{
				"tool_calls": []any{map[string]any{"function": map[string]any{"arguments": `{"results":[]}`}}},
			}}}}, nil
		}
		answer := s.answers[0]
		if len(s.answers) > 1 {
			s.answers = s.answers[1:]
		} else {
			s.answers = nil
		}
		encoded, err := json.Marshal(answer)
		if err != nil {
			return nil, err
		}
		return map[string]any{"choices": []any{map[string]any{"message": map[string]any{
			"tool_calls": []any{map[string]any{"function": map[string]any{"arguments": string(encoded)}}},
		}}}}, nil
	}
}

func (s *stubGateway) last() promptCall {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.calls) == 0 {
		return promptCall{}
	}
	return s.calls[len(s.calls)-1]
}

func (s *stubGateway) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.calls)
}
