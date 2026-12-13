package a2a

import (
	"context"
	"log/slog"
	"net/http"
	"sort"
	"strings"

	"github.com/a2aproject/a2a-go/v2/a2asrv"
	adka2a "google.golang.org/adk/v2/server/adka2a/v2"
	"google.golang.org/adk/v2/session"

	"powerlifting/assistant/internal/adk"
)

type Agent = adk.AgentSpec

type Server struct {
	Agents   map[string]Agent
	Log      *slog.Logger
	BaseURL  string
	APIKey   string
	AppName  string
	Sessions session.Service
	Verifier *Verifier
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.Handler().ServeHTTP(w, r)
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	for _, name := range s.Names() {
		mux.Handle("/a2a/"+name, s.routeFor(name))
	}
	return mux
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
	})
	if err != nil {
		if s.Log != nil {
			s.Log.Error("adk agent unavailable", "agent", name, "error", err)
		}
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "agent unavailable", http.StatusServiceUnavailable)
		})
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
			ctx = adk.WithIdentity(ctx, identity.Person, identity.Athlete, identity.Source, name)
			return adk.WithAgent(ctx, name), nil
		},
	})
	options := []a2asrv.RequestHandlerOption{}
	if s.Log != nil {
		options = append(options, a2asrv.WithLogger(s.Log))
	}
	return a2asrv.NewJSONRPCHandler(a2asrv.NewHandler(executor, options...))
}
