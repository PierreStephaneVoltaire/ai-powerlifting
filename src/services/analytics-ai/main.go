package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	a2acall "powerlifting/a2acall"
	"powerlifting/analytics-ai/internal/reports"
	plotel "powerlifting/otel"
	"strings"
	"syscall"
	"time"

	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/redis/go-redis/v9"

	analyticsv1 "powerlifting/analytics-ai/gen/analytics"
	exportv1 "powerlifting/analytics-ai/gen/export"
	"powerlifting/analytics-ai/internal/auth"
	"powerlifting/analytics-ai/internal/config"
	"powerlifting/analytics-ai/internal/contract"
	"powerlifting/analytics-ai/internal/data"
	"powerlifting/analytics-ai/internal/generation"
	"powerlifting/analytics-ai/internal/grpcapi"
	"powerlifting/analytics-ai/internal/httpapi"
	"powerlifting/analytics-ai/internal/promptgate"
	"powerlifting/analytics-ai/internal/service"
	litellm "powerlifting/prompts"
)

const shutdownGrace = 20 * time.Second

func main() {
	_, shutdownOTel, otelErr := plotel.Setup(context.Background(), "pl-analytics-ai", slog.LevelInfo)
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

type analysisVersions struct{ client redis.Cmdable }

func (v analysisVersions) AnalysisVersion(ctx context.Context, athlete string) string {
	value, err := v.client.Get(ctx, "pl:analysis-version:"+athlete).Result()
	if err != nil || value == "" {
		return "0"
	}
	return value
}

func run() error {
	cfg := config.FromEnv()
	if cfg.Bucket == "" {
		return errors.New("POWERLIFTING_S3_BUCKET is required")
	}
	registry, err := contract.Load()
	if err != nil {
		return err
	}
	options, err := redis.ParseURL(cfg.ValkeyURL)
	if err != nil {
		return err
	}
	awsCfg, err := awsconfig.LoadDefaultConfig(context.Background(), awsconfig.WithRegion(cfg.Region))
	if err != nil {
		return err
	}
	analyticsConn, err := data.Dial(cfg.AnalyticsGRPC)
	if err != nil {
		return err
	}
	defer analyticsConn.Close()
	exportConn, err := data.Dial(cfg.ExportGRPC)
	if err != nil {
		return err
	}
	defer exportConn.Close()

	redisClient := redis.NewClient(options)
	httpClient := &http.Client{}
	var infer reports.Prompter = promptgate.New(litellm.FromEnv(cfg.AIModel), analysisVersions{client: redisClient})
	if analyticsViaAgent() {
		infer = promptgate.NewAgentGateway(a2acall.New(a2acall.Config{
			BaseURL: analyticsBaseURL(),
			APIKey:  os.Getenv("LITELLM_API_KEY"),
		}), nil)
	}
	svc := &service.Service{
		Registry: registry,
		Access:   auth.ProfileClient{URL: cfg.ProfileURL, HTTP: httpClient},
		Source:   data.Analytics{Client: analyticsv1.NewAnalyticsDataClient(analyticsConn)},
		Exporter: data.Export{Client: exportv1.NewExportsClient(exportConn)},
		Backend:  generation.Reports{Pointers: generation.Valkey{Client: redisClient}, Objects: generation.S3{Client: s3.NewFromConfig(awsCfg), Bucket: cfg.Bucket}, Prefix: cfg.ReportsPrefix},
		Infer:    infer,

		Now: time.Now,
	}

	httpServer := &http.Server{Addr: ":" + cfg.Port, Handler: plotel.WrapHandler(httpapi.New(&httpapi.API{Service: svc, Domain: contract.Domain}), "pl-analytics-ai", slog.Default()), ReadHeaderTimeout: 10 * time.Second}
	grpcServer := grpcapi.New(&grpcapi.Server{Service: svc, Now: time.Now}, cfg.AllowedCallers)
	listener, err := net.Listen("tcp", ":"+cfg.GRPCPort)
	if err != nil {
		return err
	}

	stop, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	failures := make(chan error, 2)
	go func() { failures <- httpServer.ListenAndServe() }()
	go func() { failures <- grpcServer.Serve(listener) }()
	slog.Info("serving", "http", cfg.Port, "grpc", cfg.GRPCPort)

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
	done := make(chan struct{})
	go func() { grpcServer.GracefulStop(); close(done) }()
	_ = httpServer.Shutdown(ctx)
	select {
	case <-done:
	case <-ctx.Done():
		grpcServer.Stop()
	}
	return nil
}

func analyticsViaAgent() bool {
	value := strings.TrimSpace(os.Getenv("PL_ANALYTICS_AI_VIA_AGENT"))
	return value == "1" || strings.EqualFold(value, "true")
}

func analyticsBaseURL() string {
	value := strings.TrimSpace(os.Getenv("LITELLM_BASE_URL"))
	if value == "" {
		return "http://litellm:4000"
	}
	return strings.TrimRight(value, "/")
}
