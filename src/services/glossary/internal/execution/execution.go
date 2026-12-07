package execution

import (
	"context"

	"powerlifting/glossary/internal/cache"
)

type Inferer func(ctx context.Context, request cache.Request) (map[string]any, error)

type Run func(ctx context.Context, infer Inferer) (any, error)
