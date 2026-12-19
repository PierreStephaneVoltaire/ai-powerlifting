package a2a

import (
	"context"
	"log/slog"
	"net/http"
	"sort"
	"strings"
	"sync"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"github.com/a2aproject/a2a-go/v2/a2asrv"
	adka2a "google.golang.org/adk/v2/server/adka2a/v2"
	"google.golang.org/adk/v2/session"

	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/workflow"
)

type Agent = adk.AgentSpec

type Server struct {
	Agents      map[string]Agent
	Log         *slog.Logger
	BaseURL     string
	APIKey      string
	AppName     string
	Sessions    session.Service
	Verifier    *Verifier
	Domain      DomainScheduler
	MCP         adk.MCP
	Aliases     []string
	Separator   string
	DomainModel string
	PublicURL   string

	once sync.Once
	mux  http.Handler
}

type DomainScheduler interface {
	ScheduleDomain(ctx context.Context, id string, input workflow.DomainInput) error
	WaitDomain(ctx context.Context, id string) (workflow.DomainOutput, error)
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler().ServeHTTP(w, r)
}

func (s *Server) handler() http.Handler {
	s.once.Do(s.build)
	return s.mux
}

func (s *Server) Handler() http.Handler {
	return s.handler()
}

func (s *Server) build() {
	mux := http.NewServeMux()
	for _, name := range s.Names() {
		mux.Handle("/a2a/"+name, s.routeFor(name))
		cardHandler := s.agentCardHandler(name)
		mux.Handle("/a2a/"+name+"/.well-known/agent-card.json", cardHandler)
		mux.Handle("/a2a/"+name+"/.well-known/agent.json", cardHandler)
	}
	s.mux = mux
}

func (s *Server) agentCardHandler(name string) http.Handler {
	spec := s.Agents[name]
	agentName := spec.Name
	if agentName == "" {
		agentName = name
	}
	description := spec.Description
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var endpoint string
		if s.PublicURL != "" {
			endpoint = strings.TrimRight(s.PublicURL, "/") + "/a2a/" + name
		} else {
			scheme := "http"
			if r.TLS != nil {
				scheme = "https"
			}
			if xfp := r.Header.Get("X-Forwarded-Proto"); xfp != "" {
				parts := strings.Split(xfp, ",")
				scheme = strings.TrimSpace(parts[0])
			}
			host := r.Host
			if host != "" {
				endpoint = scheme + "://" + host + "/a2a/" + name
			} else {
				endpoint = "/a2a/" + name
			}
		}
		card := &a2a.AgentCard{
			Name:               agentName,
			Description:        description,
			Version:            "1.0.0",
			DefaultInputModes:  []string{"text/plain"},
			DefaultOutputModes: []string{"text/plain"},
			SupportedInterfaces: []*a2a.AgentInterface{
				{
					URL:             endpoint,
					ProtocolBinding: a2a.TransportProtocolJSONRPC,
					ProtocolVersion: a2a.Version,
				},
			},
			Skills: []a2a.AgentSkill{
				{
					ID:          name,
					Name:        agentName,
					Description: description,
					Tags:        spec.Tags,
				},
			},
		}
		a2asrv.NewStaticAgentCardHandler(card).ServeHTTP(w, r)
	})
}

func (s *Server) Names() []string {
	names := make([]string, 0, len(s.Agents))
	for name := range s.Agents {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

func Router(fallback http.Handler) http.Handler {
	return RouterWith(fallback, nil)
}

func RouterWith(fallback http.Handler, a2a http.Handler) http.Handler {
	if a2a == nil {
		return fallback
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/a2a/") {
			a2a.ServeHTTP(w, r)
			return
		}
		fallback.ServeHTTP(w, r)
	})
}

func (s *Server) routeFor(name string) http.Handler {
	spec := s.Agents[name]
	runnerConfig, err := adk.NewExecutorConfig(spec, adk.AgentConfig{
		AppName:        s.AppName,
		BaseURL:        s.BaseURL,
		APIKey:         s.APIKey,
		SessionService: s.Sessions,
		MCP:            s.MCP,
		Aliases:        s.Aliases,
		Separator:      s.Separator,
		Toolsets:       s.MCP != nil,
	})
	if err != nil {
		if s.Log != nil {
			s.Log.Error("adk agent unavailable", "agent", name, "error", err)
		}
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "agent unavailable", http.StatusServiceUnavailable)
		})
	}
	if s.Domain != nil {
		return a2asrv.NewJSONRPCHandler(a2asrv.NewHandler(newDaprExecutor(s, name, runnerConfig), s.handlerOptions()...))
	}
	executor := adka2a.NewExecutor(adka2a.ExecutorConfig{
		RunnerConfig: runnerConfig,
		BeforeExecuteCallback: func(ctx context.Context, execCtx *a2asrv.ExecutorContext) (context.Context, error) {
			identity, ok := identityFrom(execCtx, name, s.Verifier)
			if !ok {
				if s.Log != nil {
					s.Log.Warn("a2a caller rejected", "agent", name)
				}
				return ctx, adk.ErrCallerIdentityRequired
			}
			ctx = adk.WithChatIdentity(ctx, identity.Person, identity.Athlete, identity.Source, name, identity.ChatID)
			return adk.WithAgent(ctx, name), nil
		},
	})
	return a2asrv.NewJSONRPCHandler(a2asrv.NewHandler(executor, s.handlerOptions()...))
}

func (s *Server) DomainModelName() string {
	if s.DomainModel != "" {
		return s.DomainModel
	}
	return adk.DefaultModel
}

func (s *Server) handlerOptions() []a2asrv.RequestHandlerOption {
	var options []a2asrv.RequestHandlerOption
	if s.Log != nil {
		options = append(options, a2asrv.WithLogger(s.Log))
	}
	return options
}

func (s *Server) callerContext(ctx context.Context, execCtx *a2asrv.ExecutorContext, domain string) (context.Context, error) {
	identity, ok := identityFrom(execCtx, domain, s.Verifier)
	if !ok {
		if s.Log != nil {
			s.Log.Warn("a2a caller rejected", "agent", domain)
		}
		return ctx, adk.ErrCallerIdentityRequired
	}
	ctx = adk.WithChatIdentity(ctx, identity.Person, identity.Athlete, identity.Source, domain, identity.ChatID)
	return adk.WithAgent(ctx, domain), nil
}
