package a2a

import (
	"context"
	"encoding/json"
	"iter"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"github.com/a2aproject/a2a-go/v2/a2asrv"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/model"
	"google.golang.org/adk/v2/runner"
	adka2a "google.golang.org/adk/v2/server/adka2a/v2"
	"google.golang.org/adk/v2/session"
	"google.golang.org/genai"
)

type stubModel struct{}

func (stubModel) Name() string { return "stub" }

func (stubModel) Capabilities() model.Capabilities { return model.Capabilities{} }

func (stubModel) GenerateContent(_ context.Context, _ *model.LLMRequest, _ bool) iter.Seq2[*model.LLMResponse, error] {
	return func(yield func(*model.LLMResponse, error) bool) {
		yield(&model.LLMResponse{Content: &genai.Content{Role: "model", Parts: []*genai.Part{{Text: "pong"}}}}, nil)
	}
}

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	agent, err := llmagent.New(llmagent.Config{Name: "domain", Description: "test", Model: stubModel{}, Instruction: "reply"})
	if err != nil {
		t.Fatal(err)
	}
	runnerCfg := runner.Config{AppName: "test", Agent: agent, SessionService: session.InMemoryService(), AutoCreateSession: true}
	executor := adka2a.NewExecutor(adka2a.ExecutorConfig{RunnerConfig: runnerCfg})
	handler := a2asrv.NewHandler(executor)
	jsonRPC := a2asrv.NewJSONRPCHandler(handler)
	return httptest.NewServer(jsonRPC)
}

func TestMessageSendRoundTrip(t *testing.T) {
	srv := newTestServer(t)
	defer srv.Close()

	params, err := json.Marshal(a2a.SendMessageRequest{
		Message: &a2a.Message{
			ID:    "msg-1",
			Role:  a2a.MessageRoleUser,
			Parts: a2a.ContentParts{a2a.NewTextPart("ping")},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": json.RawMessage(params)})
	if err != nil {
		t.Fatal(err)
	}

	req, err := http.NewRequest(http.MethodPost, srv.URL, strings.NewReader(string(body)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("A2A-Version", "1.0")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	var envelope struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&envelope); err != nil {
		t.Fatal(err)
	}
	if envelope.Error != nil {
		t.Fatalf("jsonrpc error: %s", envelope.Error.Message)
	}

	var result struct {
		Task *a2a.Task `json:"task"`
	}
	if err := json.Unmarshal(envelope.Result, &result); err != nil {
		t.Fatalf("decode result: %v (raw: %s)", err, envelope.Result)
	}
	task := result.Task
	if task == nil {
		t.Fatalf("expected a task result, raw: %s", envelope.Result)
	}
	if task.Status.State != a2a.TaskStateCompleted {
		t.Fatalf("task state = %v, want completed", task.Status.State)
	}
	var text string
	for _, artifact := range task.Artifacts {
		for _, part := range artifact.Parts {
			text += part.Text()
		}
	}
	if !strings.Contains(text, "pong") {
		t.Fatalf("artifacts = %q, want pong", text)
	}
}
