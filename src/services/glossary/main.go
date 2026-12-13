package main

import (
	"powerlifting/glossary/internal/cache"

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
	"github.com/redis/go-redis/v9"

	"powerlifting/glossary/internal/athlete"
	"powerlifting/glossary/internal/auth"
	"powerlifting/glossary/internal/config"
	"powerlifting/glossary/internal/contract"
	"powerlifting/glossary/internal/generic"
	"powerlifting/glossary/internal/promptgate"
	"powerlifting/glossary/internal/serve"
	"powerlifting/glossary/internal/service"
	"powerlifting/glossary/internal/store"
)

const shutdownGrace = 20 * time.Second

func main() {
	_, shutdownOTel, otelErr := plotel.Setup(context.Background(), "pl-glossary", slog.LevelInfo)
	if otelErr != nil {
		slog.Error("otel setup", "error", otelErr)
		os.Exit(1)
	}
	defer func() { _ = shutdownOTel(context.Background()) }()
	if err := run(); err != nil {
		slog.Error("service stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.FromEnv()
	if err != nil {
		return err
	}
	registry, err := contract.Load()
	if err != nil {
		return err
	}
	options, err := redis.ParseURL(cfg.ValkeyURL)
	if err != nil {
		return err
	}
	awsCfg, err := awsconfig.LoadDefaultConfig(context.Background())
	if err != nil {
		return err
	}
	api := dynamodb.NewFromConfig(awsCfg)
	valkey := cache.Valkey{Client: redis.NewClient(options)}
	httpClient := &http.Client{}
	glossary := store.Dynamo{API: api, Table: cfg.GlossaryTable}
	signer, err := a2acall.NewKeySignerFromEnv(5 * time.Minute)
	if err != nil {
		return err
	}
	gateway := promptgate.NewAgentGateway(a2aClient(), signer)
	estimator := &generic.Estimator{Store: glossary, Infer: gateway.For("", generic.Operation), Interval: cfg.GenericInterval, Now: time.Now}
	svc, err := service.New(&service.Service{
		Registry: registry,
		Access:   auth.ProfileClient{URL: cfg.ProfileURL, HTTP: httpClient},
		Store:    glossary,
		Athletes: athlete.Dynamo{API: api, HealthTable: cfg.HealthTable, SessionsTable: cfg.SessionsTable},
		Prompter: gateway,
		Generic:  estimator,
		Cache:    valkey,
		Now:      time.Now,
	})
	if err != nil {
		return err
	}

	stop, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	go estimator.Run(stop)

	server := &http.Server{Addr: ":" + cfg.Port, Handler: plotel.WrapHandler(serve.New(&serve.API{Service: svc, Domain: contract.Domain}), "pl-glossary", slog.Default()), ReadHeaderTimeout: 10 * time.Second}
	failures := make(chan error, 1)
	go func() { failures <- server.ListenAndServe() }()
	slog.Info("serving", "port", cfg.Port)

	select {
	case err := <-failures:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-stop.Done():
	}
	slog.Info("shutting down")
	ctx, release := context.WithTimeout(context.Background(), shutdownGrace)
	defer release()
	return server.Shutdown(ctx)
}

func glossaryBaseURL() string {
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
