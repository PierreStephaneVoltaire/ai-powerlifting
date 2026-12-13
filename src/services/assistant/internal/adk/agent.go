package adk

import (
	"context"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/runner"
	"google.golang.org/adk/v2/session"
	"google.golang.org/adk/v2/tool"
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
	AppName              string
	BaseURL              string
	APIKey               string
	SessionService       session.Service
	MCP                  MCP
	Aliases              []string
	Separator            string
	Toolsets             bool
	BeforeAgentCallbacks []agent.BeforeAgentCallback
	BeforeModelCallbacks []llmagent.BeforeModelCallback
	AfterAgentCallbacks  []agent.AfterAgentCallback
}

func NewAgent(ctx context.Context, spec AgentSpec, cfg AgentConfig) (agent.Agent, error) {
	if spec.Model == "" {
		return nil, ErrModelNameRequired
	}
	llmModel, err := NewModel(ctx, spec.Model, ModelConfig{BaseURL: cfg.BaseURL, APIKey: cfg.APIKey, Tags: spec.Tags})
	if err != nil {
		return nil, err
	}
	config := llmagent.Config{
		Name:                 spec.Name,
		Description:          spec.Description,
		Model:                llmModel,
		Instruction:          spec.Instruction,
		BeforeAgentCallbacks: cfg.BeforeAgentCallbacks,
		BeforeModelCallbacks: cfg.BeforeModelCallbacks,
		AfterAgentCallbacks:  cfg.AfterAgentCallbacks,
		BeforeToolCallbacks: []llmagent.BeforeToolCallback{
			BeforeTool(),
		},
	}
	if cfg.Toolsets && cfg.MCP != nil {
		config.Toolsets = []tool.Toolset{&scopedToolset{mcp: cfg.MCP, caller: callerFrom(ctx), aliases: cfg.Aliases, separator: cfg.Separator}}
	}
	return llmagent.New(config)
}

type scopedToolset struct {
	mcp       MCP
	caller    Caller
	aliases   []string
	separator string
}

func (s *scopedToolset) Name() string { return "nolift" }

func (s *scopedToolset) Tools(ctx agent.ReadonlyContext) ([]tool.Tool, error) {
	identity := IdentityFrom(ctx)
	permissions := PermissionsFrom(ctx)
	caller := Caller{Person: identity.Person, Athlete: identity.Athlete, Permissions: permissions}
	return NewToolset(s.mcp, caller, s.aliases, s.separator).Tools(ctx)
}

func callerFrom(ctx context.Context) Caller {
	identity := IdentityFrom(ctx)
	return Caller{Person: identity.Person, Athlete: identity.Athlete}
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
