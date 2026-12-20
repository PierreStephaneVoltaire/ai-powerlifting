package service

import (
	"context"
	"time"
)

type AvatarSource interface {
	Avatar(ctx context.Context, userID string) string
}

type Analytics interface {
	EstimatedMaxes(ctx context.Context, person, athlete string) map[string]any
}

type AvatarStore interface {
	Put(ctx context.Context, key, contentType string, body []byte, metadata map[string]string) error
	Delete(ctx context.Context, key string) error
}

type Cache interface {
	Get(ctx context.Context, key string) ([]byte, bool)
	Set(ctx context.Context, key string, value []byte, ttl time.Duration)
	Del(ctx context.Context, keys ...string)
	Remember(ctx context.Context, index, key string, ttl time.Duration)
	ForgetIndex(ctx context.Context, index string)
}
