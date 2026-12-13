package adk

import (
	"context"
	"iter"
	"testing"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/model"
	"google.golang.org/adk/v2/runner"
	"google.golang.org/adk/v2/session"
	"google.golang.org/adk/v2/tool"
	"google.golang.org/adk/v2/tool/functiontool"
	"google.golang.org/genai"
)

type confirmArgs struct {
	Target string `json:"target"`
}

type confirmingModel struct {
	calls int
}

func (m *confirmingModel) Name() string { return "confirming" }

func (m *confirmingModel) Capabilities() model.Capabilities { return model.Capabilities{} }

func (m *confirmingModel) GenerateContent(_ context.Context, req *model.LLMRequest, _ bool) iter.Seq2[*model.LLMResponse, error] {
	return func(yield func(*model.LLMResponse, error) bool) {
		m.calls++
		if m.calls == 1 {
			yield(&model.LLMResponse{Content: &genai.Content{
				Role: "model",
				Parts: []*genai.Part{{
					FunctionCall: &genai.FunctionCall{ID: "call-1", Name: "mutate_thing", Args: map[string]any{"target": "session"}},
				}},
			}}, nil)
			return
		}
		yield(&model.LLMResponse{Content: &genai.Content{Role: "model", Parts: []*genai.Part{{Text: "mutation applied"}}}}, nil)
	}
}

func TestPausedRunnerResumesInAFreshRunnerSharingASession(t *testing.T) {
	mutating, err := functiontool.New(functiontool.Config{
		Name:          "mutate_thing",
		Description:   "mutates",
		IsLongRunning: true,
	}, func(_ agent.Context, args confirmArgs) (map[string]string, error) {
		return map[string]string{"result": "done:" + args.Target}, nil
	})
	if err != nil {
		t.Fatal(err)
	}

	sessions := session.InMemoryService()
	ctx := context.Background()
	const userID, sessionID = "person_1", "session-1"

	first, err := newRunner(ctx, sessions, &confirmingModel{}, mutating)
	if err != nil {
		t.Fatal(err)
	}
	paused := false
	for event, err := range first.Run(ctx, userID, sessionID, userContent("delete it"), agent.RunConfig{}) {
		if err != nil {
			t.Fatal(err)
		}
		if len(event.LongRunningToolIDs) > 0 {
			paused = true
		}
	}
	if !paused {
		t.Fatal("first runner did not park on a long-running tool call")
	}

	second, err := newRunner(ctx, sessions, &confirmingModel{calls: 1}, mutating)
	if err != nil {
		t.Fatal(err)
	}
	resumed := ""
	for event, err := range second.Run(ctx, userID, sessionID, userContent(""), agent.RunConfig{}) {
		if err != nil {
			t.Fatal(err)
		}
		for _, part := range event.Content.Parts {
			resumed += part.Text
		}
	}
	if resumed != "mutation applied" {
		t.Fatalf("resumed reply = %q, want the post-approval answer", resumed)
	}
}

func userContent(text string) *genai.Content {
	return &genai.Content{Role: genai.RoleUser, Parts: []*genai.Part{{Text: text}}}
}

func newRunner(ctx context.Context, sessions session.Service, llm model.LLM, tools ...tool.Tool) (*runner.Runner, error) {
	domainAgent, err := llmagent.New(llmagent.Config{Name: "coach", Description: "test", Model: llm, Instruction: "help", Tools: tools})
	if err != nil {
		return nil, err
	}
	return runner.New(runner.Config{AppName: "pl-assistant", Agent: domainAgent, SessionService: sessions, AutoCreateSession: true})
}
