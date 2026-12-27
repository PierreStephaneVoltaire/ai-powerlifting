package activities

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"powerlifting/mcp-facade/internal/llm"
)

type Config struct {
	ReferenceEmbedModel  string
	ReferenceReaderModel string
	LobeHubBaseURL       string
	LobeHubBotID         string
	LobeHubSecret        string
	LobeHubOwnerID       string
	PollInterval         time.Duration
	RunTimeout           time.Duration
	RequestTimeout       time.Duration
	HTTPClient           *http.Client
	Now                  func() time.Time
}

type Deps struct {
	Config  Config
	LLM     *llm.Client
	Vectors ReferenceSearcher
	Slots   chan struct{}
	Log     *slog.Logger
}

type ReferenceLookupInput struct {
	Collection    string `json:"collection"`
	Scope         string `json:"scope"`
	Query         string `json:"query"`
	EffectiveDate string `json:"effective_date,omitempty"`
	Context       string `json:"context,omitempty"`
}

type ReferenceLookupOutput struct {
	Scope    string `json:"scope,omitempty"`
	Coverage string `json:"coverage,omitempty"`
	Finding  string `json:"finding,omitempty"`
	Gap      string `json:"gap,omitempty"`
	Failed   bool   `json:"failed,omitempty"`
	NoWeb    bool   `json:"no_web,omitempty"`
}

func (d *Deps) acquire(ctx context.Context) (func(), error) {
	if d.Slots == nil {
		return func() {}, nil
	}
	select {
	case d.Slots <- struct{}{}:
		return func() { <-d.Slots }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
