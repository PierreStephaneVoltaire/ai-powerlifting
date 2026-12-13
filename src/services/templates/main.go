package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	a2acall "powerlifting/a2acall"
	plotel "powerlifting/otel"
	"strings"
	"syscall"
	"time"

	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/redis/go-redis/v9"
	"powerlifting/templates/internal/auth"
	"powerlifting/templates/internal/contract"
	"powerlifting/templates/internal/domain"
	"powerlifting/templates/internal/library"
	"powerlifting/templates/internal/promptgate"
	"powerlifting/templates/internal/serve"
	"powerlifting/templates/internal/service"
	"powerlifting/templates/internal/store"
)

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
func main() {
	log, shutdownOTel, otelErr := plotel.Setup(context.Background(), "pl-templates", slog.LevelInfo)
	if otelErr != nil {
		slog.Error("otel setup", "error", otelErr)
		os.Exit(1)
	}
	defer func() { _ = shutdownOTel(context.Background()) }()
	registry, err := contract.Load()
	if err != nil {
		log.Error("load operations", "error", err)
		os.Exit(1)
	}
	cfg, err := awsconfig.LoadDefaultConfig(context.Background(), awsconfig.WithRegion(env("AWS_REGION", "ca-central-1")))
	if err != nil {
		log.Error("AWS configuration", "error", err)
		os.Exit(1)
	}
	options, err := redis.ParseURL(env("VALKEY_URL", "redis://pl-valkey:6379"))
	if err != nil {
		log.Error("invalid cache URL", "error", err)
		os.Exit(1)
	}
	options.ReadTimeout, options.WriteTimeout, options.DialTimeout = 2*time.Second, 2*time.Second, 2*time.Second
	cacheClient := redis.NewClient(options)
	defer cacheClient.Close()
	glossaryTable := os.Getenv("GLOSSARY_TABLE_NAME")
	if glossaryTable == "" {
		log.Error("missing glossary table")
		os.Exit(1)
	}
	evaluationBucket := os.Getenv("POWERLIFTING_S3_BUCKET")
	if evaluationBucket == "" {
		log.Error("missing evaluation bucket")
		os.Exit(1)
	}
	backend := store.Repository{Client: dynamodb.NewFromConfig(cfg), Table: env("IF_TEMPLATES_TABLE_NAME", "if-health-templates"), HealthTable: env("IF_HEALTH_TABLE_NAME", "if-health"), GlossaryTable: glossaryTable, SessionsTable: env("IF_SESSIONS_TABLE_NAME", "if-sessions")}
	signer, err := a2acall.NewKeySignerFromEnv(5 * time.Minute)
	if err != nil {
		log.Error("caller assertion signer", "error", err)
		os.Exit(1)
	}
	gateway := promptgate.NewAgentGateway(a2aClient(), signer)
	svc := &service.Service{Domain: domain.Client{URLTemplate: env("PL_SERVICE_URL_TEMPLATE", "http://pl-{domain}:8000")}, Sources: backend, Registry: registry, Access: auth.NewAccess(strings.TrimRight(env("PL_PROFILE_URL", "http://pl-profile:8000"), "/")), Library: library.Library{Backend: backend, Partition: env("IF_TEMPLATES_LIBRARY_PK", "template_library")}, Evaluations: store.EvaluationObjects{Client: s3.NewFromConfig(cfg), Bucket: evaluationBucket}, Claims: backend, Prompter: gateway}
	server := &http.Server{Addr: ":" + env("PORT", "8000"), Handler: plotel.WrapHandler(serve.Handler(svc, log), "pl-templates", log), ReadHeaderTimeout: 10 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	failures := make(chan error, 1)
	go func() { failures <- server.ListenAndServe() }()
	select {
	case err = <-failures:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Error("server stopped", "error", err)
			os.Exit(1)
		}
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			log.Error("shutdown failed", "error", err)
		}
	}
}

func templatesBaseURL() string {
	value := strings.TrimSpace(os.Getenv("LITELLM_BASE_URL"))
	if value == "" {
		return "http://litellm:4000"
	}
	return strings.TrimRight(value, "/")
}

func a2aClient() *a2acall.Client {
	return a2acall.New(a2acall.Config{
		BaseURL: litellmBaseURL(),
		APIKey:  os.Getenv("LITELLM_API_KEY"),
	})
}

func litellmBaseURL() string {
	value := strings.TrimSpace(os.Getenv("LITELLM_BASE_URL"))
	if value == "" {
		return "http://litellm:4000"
	}
	return strings.TrimRight(value, "/")
}
