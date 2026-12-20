package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	plotel "powerlifting/otel"
	"strings"
	"syscall"
	"time"

	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	dw "github.com/dapr/durabletask-go/workflow"
	"google.golang.org/adk/v2/agent/llmagent"

	"powerlifting/assistant/internal/a2a"
	"powerlifting/assistant/internal/access"
	"powerlifting/assistant/internal/activities"
	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/adk/callbacks"
	adksession "powerlifting/assistant/internal/adk/session"
	"powerlifting/assistant/internal/audit"
	"powerlifting/assistant/internal/config"
	"powerlifting/assistant/internal/httpapi"
	"powerlifting/assistant/internal/llm"
	"powerlifting/assistant/internal/mcpfacade"
	"powerlifting/assistant/internal/s3vectors"
	"powerlifting/assistant/internal/store"
	"powerlifting/assistant/internal/token"
	"powerlifting/assistant/internal/tools"
	"powerlifting/assistant/internal/workflow"
)

const (
	shutdownGrace = 20 * time.Second
	workerRetries = 30
	workerBackoff = 2 * time.Second
)

func main() {
	cfg := config.Load()
	log, shutdownOTel, otelErr := plotel.Setup(context.Background(), "pl-assistant", plotel.ParseLevel(cfg.LogLevel))
	if otelErr != nil {
		slog.Error("otel setup", "error", otelErr)
		os.Exit(1)
	}
	defer func() { _ = shutdownOTel(context.Background()) }()
	if err := run(cfg, log); err != nil {
		log.Error("fatal", "error", err)
		os.Exit(1)
	}
}

func startWorker(ctx context.Context, engine *workflow.Engine, registry *dw.Registry, log *slog.Logger) error {
	var err error
	for attempt := 0; attempt < workerRetries; attempt++ {
		if err = engine.StartWorker(ctx, registry); err == nil {
			return nil
		}
		log.Warn("dapr sidecar not ready", "attempt", attempt+1, "error", err)
		select {
		case <-time.After(workerBackoff):
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return err
}

func run(cfg config.Config, log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	signer, err := token.NewSigner(cfg.PrivateKeyPEM, cfg.TokenTTL)
	if err != nil {
		return err
	}
	if cfg.MCPURL == "" {
		cfg.MCPURL = cfg.LiteLLMBaseURL + "/mcp/"
	}
	mcpClient := tools.NewMCPClient(cfg.MCPURL, cfg.LiteLLMAPIKey, cfg.MCPAliases, cfg.MCPSeparator)
	db, err := store.Open(ctx, store.ConnConfig{Host: cfg.PGHost, Port: cfg.PGPort, Database: cfg.PGDatabase, User: cfg.PGUser, Password: cfg.PGPassword, SSLMode: cfg.PGSSLMode, CredentialsDir: cfg.PGCredentialsDir}, cfg.EmbedDim)
	if err != nil {
		return err
	}
	defer db.Close()

	recorder := &audit.Recorder{Store: db, Log: log}
	resolver := access.New(cfg.ProfileURL)
	llmClient := llm.New(cfg.LiteLLMBaseURL, cfg.LiteLLMAPIKey)
	var vectors activities.ReferenceSearcher
	if cfg.ReferenceVectorBucket != "" {
		region := cfg.AWSRegion
		if region == "" {
			region = "ca-central-1"
		}
		awsCfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(region))
		if err != nil {
			return errors.New("reference vector AWS configuration unavailable")
		}
		vectors = s3vectors.New(s3vectors.Config{
			Region:      region,
			Bucket:      cfg.ReferenceVectorBucket,
			Index:       cfg.ReferenceVectorIndex,
			Credentials: awsCfg.Credentials,
		})
	}
	deps := &activities.Deps{
		Config: cfg, Store: db, Access: resolver, Audit: recorder,
		LLM:     llmClient,
		Vectors: vectors,
		MCP:     mcpClient,
		Signer:  signer, Log: log, Slots: make(chan struct{}, cfg.MaxConcurrency), Now: time.Now,
	}
	adkRunner, err := adk.NewRunner(adk.RunnerConfig{
		AppName:              "pl-assistant",
		Sessions:             adksession.NewService(adksession.Pool{Pool: db.Pool}),
		BaseURL:              cfg.LiteLLMBaseURL,
		APIKey:               cfg.LiteLLMAPIKey,
		MCP:                  adk.NewMCP(mcpClient, tokenMinter{signer: signer, scope: tools.Scope}),
		Aliases:              cfg.MCPAliases,
		Separator:            cfg.MCPSeparator,
		Toolsets:             true,
		Resolver:             accessResolver{client: resolver},
		MaxSteps:             cfg.MaxSteps,
		BeforeModelCallbacks: []llmagent.BeforeModelCallback{callbacks.BeforeModel(nil, nil)},
	})
	if err != nil {
		return err
	}
	deps.Domain = activities.NewADKRunner(adkRunner)
	registry := dw.NewRegistry()
	if err := activities.Register(registry, deps); err != nil {
		return err
	}
	if err := (&workflow.Workflows{Config: cfg}).Register(registry); err != nil {
		return err
	}
	engine, err := workflow.Connect(cfg.DaprGRPCEndpoint, os.Getenv("DAPR_API_TOKEN"))
	if err != nil {
		return err
	}
	defer engine.Close()
	if err := startWorker(ctx, engine, registry, log); err != nil {
		return err
	}

	api := &httpapi.Server{Store: db, Access: resolver, Audit: recorder, Engine: engine, Log: log, AllowedCallers: cfg.AllowedCallers, Now: time.Now}
	root := a2a.Router(api.Handler())
	if len(cfg.ADKDomains) > 0 {
		agents, err := a2a.DomainAgents(cfg.ADKDomains, cfg.ADKDomainModel)
		if err != nil {
			return err
		}
		verifier := a2a.NewVerifier(signer.PublicKey())
		if cfg.CallerAssertionPublicKeys != "" {
			keys, err := token.ParseDomainPublicKeys(cfg.CallerAssertionPublicKeys)
			if err != nil {
				return err
			}
			verifier = a2a.NewDomainVerifier(keys)
		}
		root = a2a.RouterWith(root, &a2a.Server{
			Agents:      agents,
			Log:         log,
			BaseURL:     cfg.LiteLLMBaseURL,
			APIKey:      cfg.LiteLLMAPIKey,
			AppName:     "pl-assistant",
			Sessions:    adksession.NewService(adksession.Pool{Pool: db.Pool}),
			Verifier:    verifier,
			Domain:      engine,
			DomainModel: cfg.ADKDomainModel,
		})
		log.Info("a2a domain agents mounted", "domains", strings.Join(cfg.ADKDomains, ","))
	}
	if cfg.MCPAuthentikJWKSURL != "" && cfg.MCPAuthentikIssuer != "" {
		facade, err := mcpfacade.New(mcpfacade.Config{
			OperationsDir:      cfg.MCPOperationsDir,
			PermissionsPath:    cfg.MCPPermissionsPath,
			ServiceURLTemplate: cfg.ServiceURLTemplate,
			ProfileURL:         cfg.ProfileURL,
			WakeURL:            cfg.WakeURL,
			AuthentikIssuer:    cfg.MCPAuthentikIssuer,
			AuthentikJWKSURL:   cfg.MCPAuthentikJWKSURL,
			AuthentikAudience:  cfg.MCPAuthentikAudience,
			ResourceURL:        cfg.MCPResourceURL,
		}, resolver, log)
		if err != nil {
			return err
		}
		root = facade.Mount(root)
		log.Info("mcp facade mounted", "operations_dir", cfg.MCPOperationsDir, "issuer", cfg.MCPAuthentikIssuer)
	}
	server := &http.Server{Addr: cfg.HTTPAddr, Handler: plotel.WrapHandler(root, "pl-assistant", log), ReadHeaderTimeout: 10 * time.Second}
	failures := make(chan error, 1)
	go func() { failures <- server.ListenAndServe() }()
	log.Info("started", "http", cfg.HTTPAddr, "dapr", cfg.DaprGRPCEndpoint)

	select {
	case err := <-failures:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}
	log.Info("shutting down")
	shutdown, cancel := context.WithTimeout(context.Background(), shutdownGrace)
	defer cancel()
	return server.Shutdown(shutdown)
}

type tokenMinter struct {
	signer *token.Signer
	scope  func([]string) []string
}

func (m tokenMinter) MintToken(ctx context.Context, person, athlete string, permissions []string) (string, error) {
	issued, err := m.signer.Mint(token.Subject{
		PersonPK: person, AthletePK: athlete, Scope: m.scope(permissions),
	})
	if err != nil {
		return "", err
	}
	return issued.Token, nil
}

type accessResolver struct {
	client *access.Client
}

func (r accessResolver) Permissions(ctx context.Context, person, athlete string) ([]string, error) {
	if strings.HasPrefix(person, "system:") {
		return nil, nil
	}
	identity, err := r.client.Resolve(ctx, person, athlete)
	if err != nil {
		return nil, err
	}
	return identity.Permissions, nil
}
