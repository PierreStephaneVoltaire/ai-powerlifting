package main

import (
	plotel "powerlifting/otel"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/redis/go-redis/v9"

	"powerlifting/competition/internal/auth"
	"powerlifting/competition/internal/config"
	"powerlifting/competition/internal/contract"
	"powerlifting/competition/internal/serve"
	"powerlifting/competition/internal/service"
	"powerlifting/competition/internal/store"
)

const shutdownGrace = 20 * time.Second

func main() {
	cfg := config.Load()
	log, shutdownOTel, otelErr := plotel.Setup(context.Background(), "pl-competition", plotel.ParseLevel(cfg.LogLevel))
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

func run(cfg config.Config, log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	registry, err := contract.Load()
	if err != nil {
		return err
	}
	awsCfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(cfg.Region))
	if err != nil {
		return err
	}
	options, err := redis.ParseURL(cfg.ValkeyURL)
	if err != nil {
		return err
	}
	options.ReadTimeout, options.WriteTimeout, options.DialTimeout = 2*time.Second, 2*time.Second, 2*time.Second
	valkey := redis.NewClient(options)
	defer valkey.Close()

	if cfg.GlossaryTable == "" {
		return errors.New("missing environment: GLOSSARY_TABLE_NAME")
	}
	tables := store.Dynamo{
		API:    dynamodb.NewFromConfig(awsCfg),
		Tables: store.Tables{Entries: cfg.EntriesTable, Health: cfg.HealthTable, Sessions: cfg.SessionsTable, Glossary: cfg.GlossaryTable},
	}
	svc, err := service.New(registry, auth.NewAccess(cfg.ProfileURL), tables, tables, store.Valkey{Client: valkey}, time.Now, log)
	if err != nil {
		return err
	}

	server := &http.Server{Addr: cfg.HTTPAddr, Handler: plotel.WrapHandler(serve.Handler(svc, log), "pl-competition", log), ReadHeaderTimeout: 10 * time.Second}
	failures := make(chan error, 1)
	go func() { failures <- server.ListenAndServe() }()
	log.Info("started", "http", cfg.HTTPAddr)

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
