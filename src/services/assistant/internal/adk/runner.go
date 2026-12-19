package adk

import (
	"context"
	"errors"
	"fmt"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/runner"
)

type StepInput struct {
	Domain         string
	Task           string
	Person         string
	Athlete        string
	ConversationID string
	ChatID         string
	WorkflowID     string
	Request        string
	Model          string
	Scope          []string
	Decisions      []string
	Resume         []Decision
	Cache          CacheControl
}

type Confirmation struct {
	ToolCallID string
	Operation  string
	Arguments  map[string]any
	Summary    string
	ReadOp     string
	ReadArgs   map[string]any
	TargetID   string
}

type Decision struct {
	ToolCallID string
	Operation  string
	Approved   bool
}

type StepOutput struct {
	Reply         string
	Confirmations []Confirmation
	Decisions     []Decision
}

const DefaultModel = "pl-coordinator"

type PermissionResolver interface {
	Permissions(ctx context.Context, person, athlete string) ([]string, error)
}

type RunnerConfig struct {
	AppName              string
	Sessions             SessionService
	BaseURL              string
	APIKey               string
	MCP                  MCP
	Aliases              []string
	Separator            string
	Toolsets             bool
	Resolver             PermissionResolver
	MaxSteps             int
	BeforeAgentCallbacks []agent.BeforeAgentCallback
	BeforeModelCallbacks []llmagent.BeforeModelCallback
	AfterAgentCallbacks  []agent.AfterAgentCallback
}

type Runner struct {
	sessions SessionService
	config   AgentConfig
	appName  string
	resolver PermissionResolver
	maxSteps int
	instr    func(string) string
}

func NewRunner(cfg RunnerConfig) (*Runner, error) {
	if cfg.Sessions == nil {
		return nil, errors.New("adk: a session service is required")
	}
	if cfg.Resolver == nil {
		return nil, errors.New("adk: a permission resolver is required")
	}
	if cfg.MaxSteps <= 0 {
		cfg.MaxSteps = 8
	}
	if cfg.AppName == "" {
		cfg.AppName = "pl-assistant"
	}
	return &Runner{
		sessions: cfg.Sessions,
		appName:  cfg.AppName,
		resolver: cfg.Resolver,
		maxSteps: cfg.MaxSteps,
		instr:    InstructionFor,
		config: AgentConfig{
			AppName:              cfg.AppName,
			BaseURL:              cfg.BaseURL,
			APIKey:               cfg.APIKey,
			SessionService:       cfg.Sessions,
			MCP:                  cfg.MCP,
			Aliases:              cfg.Aliases,
			Separator:            cfg.Separator,
			Toolsets:             cfg.Toolsets && cfg.MCP != nil,
			BeforeAgentCallbacks: cfg.BeforeAgentCallbacks,
			BeforeModelCallbacks: cfg.BeforeModelCallbacks,
			AfterAgentCallbacks:  cfg.AfterAgentCallbacks,
		},
	}, nil
}

func (r *Runner) Run(ctx context.Context, input StepInput) (StepOutput, error) {
	if input.Domain == "" {
		return StepOutput{}, ErrDomainRequired
	}
	if input.Person == "" || input.Athlete == "" {
		return StepOutput{}, ErrCallerIdentityRequired
	}
	permissions, err := r.resolver.Permissions(ctx, input.Person, input.Athlete)
	if err != nil {
		return StepOutput{}, err
	}
	instruction := r.instr(input.Domain)
	if input.Task != "" {
		if taskInstr := InstructionForTask(input.Domain, input.Task); taskInstr != "" {
			instruction = taskInstr
		}
	}
	if instruction == "" {
		return StepOutput{}, fmt.Errorf("%w: %s", ErrInstructionMissing, input.Domain)
	}
	model := input.Model
	if model == "" {
		model = DefaultModel
	}

	domainAgent, err := NewAgent(ctx, AgentSpec{
		Name:        "pl-" + input.Domain,
		Description: "NoLift " + input.Domain + " domain agent",
		Instruction: instruction,
		Model:       model,
		Tags:        []string{"domain", input.Domain},
	}, r.config)
	if err != nil {
		return StepOutput{}, err
	}
	domainRunner, err := runner.New(runner.Config{
		AppName:           r.appName,
		Agent:             domainAgent,
		SessionService:    r.sessions,
		AutoCreateSession: true,
	})
	if err != nil {
		return StepOutput{}, err
	}

	chatID := input.ChatID
	if chatID == "" {
		chatID = input.ConversationID
	}
	if chatID == "" {
		chatID = input.WorkflowID
	}
	ctx = WithChatIdentity(ctx, input.Person, input.Athlete, input.Domain, input.Domain, chatID)
	ctx = SetPermissions(ctx, permissions)
	ctx = WithAgent(ctx, input.Domain)
	if !input.Cache.Empty() {
		ctx = WithCacheControl(ctx, input.Cache)
	}

	return r.drive(ctx, domainRunner, input, permissions)
}

func sessionIDFor(input StepInput) string {
	if input.WorkflowID != "" {
		return input.WorkflowID
	}
	if input.ChatID != "" {
		return input.ChatID
	}
	if input.ConversationID != "" {
		return input.ConversationID
	}
	return input.Person + ":" + input.Athlete
}
