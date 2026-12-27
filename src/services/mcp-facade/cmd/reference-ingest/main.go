package main

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"strings"

	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	"powerlifting/mcp-facade/internal/llm"
	"powerlifting/mcp-facade/internal/s3vectors"
)

func env(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}

func run(ctx context.Context, log *slog.Logger) error {
	region := env("AWS_REGION", env("AWS_DEFAULT_REGION", "ca-central-1"))
	bucket := env("PL_REFERENCE_BUCKET", "")
	vectorBucket := env("PL_REFERENCE_VECTOR_BUCKET", "")
	vectorIndex := env("PL_REFERENCE_VECTOR_INDEX", "powerlifting-reference")
	baseURL := strings.TrimRight(env("LITELLM_BASE_URL", "http://litellm.powerlifting.svc.cluster.local:4000"), "/")
	apiKey := env("LITELLM_API_KEY", "")
	embedModel := env("PL_MODEL_REFERENCE_EMBED", "pl-reference-embed")
	if bucket == "" || vectorBucket == "" || apiKey == "" {
		return errors.New("PL_REFERENCE_BUCKET, PL_REFERENCE_VECTOR_BUCKET, and LITELLM_API_KEY are required")
	}
	awsCfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(region))
	if err != nil {
		return err
	}
	llmClient := llm.New(baseURL, apiKey)
	vectors := s3vectors.New(s3vectors.Config{
		Region:      region,
		Bucket:      vectorBucket,
		Index:       vectorIndex,
		Credentials: awsCfg.Credentials,
	})
	job := &ingester{
		s3:      s3.NewFromConfig(awsCfg),
		bucket:  bucket,
		vectors: vectors,
		embed: func(ctx context.Context, texts []string) ([][]float32, error) {
			return llmClient.EmbedPrivateBatch(ctx, embedModel, texts)
		},
		log: log,
	}
	return job.sync(ctx)
}

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(context.Background(), log); err != nil {
		log.Error("reference ingest failed", "error", err)
		os.Exit(1)
	}
}
