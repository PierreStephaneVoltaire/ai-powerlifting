package adk

import (
	"context"
	"net/http"
	"time"

	"google.golang.org/adk/v2/model"
	"google.golang.org/adk/v2/model/openaimodel"
)

const modelTimeout = 120 * time.Second

type ModelConfig struct {
	BaseURL string
	APIKey  string
	Tags    []string
	HTTP    *http.Client
}

func NewModel(ctx context.Context, name string, cfg ModelConfig) (model.LLM, error) {
	client := cfg.HTTP
	if client == nil {
		client = &http.Client{Timeout: modelTimeout, Transport: &Passthrough{Tags: cfg.Tags}}
	} else if client.Transport == nil {
		client.Transport = &Passthrough{Tags: cfg.Tags}
	}
	return openaimodel.NewModel(ctx, name, &openaimodel.ClientConfig{
		APIKey:     cfg.APIKey,
		BaseURL:    cfg.BaseURL,
		HTTPClient: client,
		API:        openaimodel.APIChatCompletions,
	})
}
