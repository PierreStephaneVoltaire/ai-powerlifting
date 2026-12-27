package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	plotel "powerlifting/otel"

	"powerlifting/mcp-facade/internal/access"
	"powerlifting/mcp-facade/internal/mcpfacade"
)

const shutdownGrace = 20 * time.Second

type config struct {
	HTTPAddr           string
	LogLevel           string
	ProfileURL         string
	ServiceURLTemplate string
	WakeURL            string
	OperationsDir      string
	PermissionsPath    string
	AuthentikIssuer    string
	AuthentikJWKSURL   string
	AuthentikAudience  string
	ResourceURL        string
}

func env(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}

func loadConfig() config {
	return config{
		HTTPAddr:           env("HTTP_ADDR", ":8000"),
		LogLevel:           env("LOG_LEVEL", "info"),
		ProfileURL:         strings.TrimRight(env("PL_PROFILE_URL", "http://pl-profile.powerlifting.svc.cluster.local:8000"), "/"),
		ServiceURLTemplate: env("PL_SERVICE_URL_TEMPLATE", "http://pl-{domain}.powerlifting.svc.cluster.local:8000"),
		WakeURL:            env("POWERLIFTING_WAKE_URL", ""),
		OperationsDir:      env("PL_MCP_OPERATIONS_DIR", "/operations"),
		PermissionsPath:    env("PL_MCP_PERMISSIONS_PATH", "/permissions.json"),
		AuthentikIssuer:    env("PL_MCP_AUTHENTIK_ISSUER", ""),
		AuthentikJWKSURL:   env("PL_MCP_AUTHENTIK_JWKS_URL", ""),
		AuthentikAudience:  env("PL_MCP_AUTHENTIK_AUDIENCE", "nolift-mcp"),
		ResourceURL:        env("PL_MCP_RESOURCE_URL", ""),
	}
}

func newHandler(facade *mcpfacade.Server) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	if facade == nil {
		return mux
	}
	return facade.Mount(mux)
}

func run(cfg config, log *slog.Logger) error {
	if cfg.AuthentikIssuer == "" || cfg.AuthentikJWKSURL == "" {
		return errors.New("PL_MCP_AUTHENTIK_ISSUER and PL_MCP_AUTHENTIK_JWKS_URL are required")
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	resolver := access.New(cfg.ProfileURL)
	facade, err := mcpfacade.New(mcpfacade.Config{
		OperationsDir:      cfg.OperationsDir,
		PermissionsPath:    cfg.PermissionsPath,
		ServiceURLTemplate: cfg.ServiceURLTemplate,
		ProfileURL:         cfg.ProfileURL,
		WakeURL:            cfg.WakeURL,
		AuthentikIssuer:    cfg.AuthentikIssuer,
		AuthentikJWKSURL:   cfg.AuthentikJWKSURL,
		AuthentikAudience:  cfg.AuthentikAudience,
		ResourceURL:        cfg.ResourceURL,
	}, resolver, log)
	if err != nil {
		return err
	}

	server := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           plotel.WrapHandler(newHandler(facade), "pl-mcp-facade", log),
		ReadHeaderTimeout: 10 * time.Second,
	}
	failures := make(chan error, 1)
	go func() { failures <- server.ListenAndServe() }()
	log.Info("started", "http", cfg.HTTPAddr, "operations_dir", cfg.OperationsDir, "issuer", cfg.AuthentikIssuer)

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

func main() {
	cfg := loadConfig()
	log, shutdownOTel, otelErr := plotel.Setup(context.Background(), "pl-mcp-facade", plotel.ParseLevel(cfg.LogLevel))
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
