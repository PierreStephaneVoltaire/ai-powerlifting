package execution

import (
	"context"

	"powerlifting/liftprofiles/internal/cache"
)

type Inferer func(ctx context.Context, request cache.Request) (map[string]any, error)
