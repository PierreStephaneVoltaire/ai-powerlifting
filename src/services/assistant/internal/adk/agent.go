package adk

import (
	"context"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/runner"
	"google.golang.org/adk/v2/session"
)

type AgentSpec struct {
	Name        string
	Description string
	Instruction string
	Model       string
	Tags        []string
}

type SessionService = session.Service

type AgentConfig struct {
	AppName        string
	BaseURL        string
	APIKey         string
	SessionService session.Service
}

func NewAgent(ctx context.Context, spec AgentSpec, cfg AgentConfig) (agent.Agent, error) {
	if spec.Model == "" {
		return nil, ErrModelNameRequired
	}
	llmModel, err := NewModel(ctx, spec.Model, ModelConfig{BaseURL: cfg.BaseURL, APIKey: cfg.APIKey, Tags: spec.Tags})
	if err != nil {
		return nil, err
	}
	return llmagent.New(llmagent.Config{
		Name:        spec.Name,
		Description: spec.Description,
		Model:       llmModel,
		Instruction: spec.Instruction,
	})
}

func NewExecutorConfig(spec AgentSpec, cfg AgentConfig) (runner.Config, error) {
	domainAgent, err := NewAgent(context.Background(), spec, cfg)
	if err != nil {
		return runner.Config{}, err
	}
	return runner.Config{
		AppName:           cfg.AppName,
		Agent:             domainAgent,
		SessionService:    cfg.SessionService,
		AutoCreateSession: true,
	}, nil
}
