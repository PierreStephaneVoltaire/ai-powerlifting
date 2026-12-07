package execution

import (
	"context"

	"powerlifting/templates/internal/cache"
)

type Inferer func(ctx context.Context, request cache.Request) (map[string]any, error)
