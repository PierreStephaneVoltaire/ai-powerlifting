package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	plotel "powerlifting/otel"

	"powerlifting/cline-dispatcher/internal/config"
	"powerlifting/cline-dispatcher/internal/jobtoken"
	"powerlifting/cline-dispatcher/internal/mcp"
	"powerlifting/cline-dispatcher/internal/store"
	"powerlifting/cline-dispatcher/internal/worker"
)

const shutdownGrace = 20 * time.Second

type healthResponse struct {
	Status string `json:"status"`
}

func main() {
	cfg := config.Load()
	log, shutdownOTel, otelErr := plotel.Setup(context.Background(), "pl-cline-dispatcher", plotel.ParseLevel(cfg.LogLevel))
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

	jobs := store.NewDaprStore(cfg.DaprHTTPPort, cfg.DaprStateStore)
	var minter *jobtoken.Minter
	if cfg.JobTokenPrivateKey != "" {
		built, err := jobtoken.NewMinter(cfg.JobTokenPrivateKey, 0)
		if err != nil {
			log.Error("invalid job token private key", "error", err)
			return err
		}
		minter = built
	}

	server := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           plotel.WrapHandler(newMux(jobs, cfg, minter, log), "pl-cline-dispatcher", log),
		ReadHeaderTimeout: 10 * time.Second,
	}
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

func newMux(jobs store.Store, cfg config.Config, minter *jobtoken.Minter, log *slog.Logger) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(healthResponse{Status: "ok"})
	})
	mux.Handle("/mcp", mcp.NewHandler(jobs, log))
	mux.Handle("/worker/", worker.NewHandler(jobs, cfg.ClineWorkerToken, cfg.LeaseTTL, minter, cfg.OperatorPerson, log))
	return mux
}
