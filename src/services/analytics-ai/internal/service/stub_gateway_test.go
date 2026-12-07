package service

import (
	"context"
	"sync"
)

type promptCall struct {
	PromptID string
	Payload  string
	Tool     string
}

type stubGateway struct {
	mu      sync.Mutex
	calls   []promptCall
	answers []map[string]any
	err     error
}

func (s *stubGateway) Prompt(_ context.Context, promptID, payload string, tool map[string]any) (map[string]any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	name := ""
	if function, ok := tool["function"].(map[string]any); ok {
		name, _ = function["name"].(string)
	}
	s.calls = append(s.calls, promptCall{PromptID: promptID, Payload: payload, Tool: name})
	if s.err != nil {
		return nil, s.err
	}
	if len(s.answers) == 0 {
		return nil, context.DeadlineExceeded
	}
	answer := s.answers[0]
	if len(s.answers) > 1 {
		s.answers = s.answers[1:]
	} else {
		s.answers = nil
	}
	return answer, nil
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
