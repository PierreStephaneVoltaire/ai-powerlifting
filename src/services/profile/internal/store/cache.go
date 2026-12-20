package store

import (
	"context"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"
)

func (v Valkey) Get(ctx context.Context, key string) ([]byte, bool) {
	if v.Client == nil || key == "" {
		return nil, false
	}
	data, err := v.Client.Get(ctx, key).Bytes()
	if err != nil {
		if !errors.Is(err, redis.Nil) && v.Log != nil {
			v.Log.Warn("valkey get failed", "key", key, "error", err)
		}
		return nil, false
	}
	return data, true
}

func (v Valkey) Set(ctx context.Context, key string, value []byte, ttl time.Duration) {
	if v.Client == nil || key == "" {
		return
	}
	if err := v.Client.Set(ctx, key, value, ttl).Err(); err != nil && v.Log != nil {
		v.Log.Warn("valkey set failed", "key", key, "error", err)
	}
}

func (v Valkey) Del(ctx context.Context, keys ...string) {
	if v.Client == nil || len(keys) == 0 {
		return
	}
	if err := v.Client.Del(ctx, keys...).Err(); err != nil && v.Log != nil {
		v.Log.Warn("valkey del failed", "error", err)
	}
}

func (v Valkey) Remember(ctx context.Context, index, key string, ttl time.Duration) {
	if v.Client == nil || index == "" || key == "" {
		return
	}
	if err := v.Client.SAdd(ctx, index, key).Err(); err != nil && v.Log != nil {
		v.Log.Warn("valkey sadd failed", "index", index, "error", err)
		return
	}
	if err := v.Client.Expire(ctx, index, ttl).Err(); err != nil && v.Log != nil {
		v.Log.Warn("valkey expire failed", "index", index, "error", err)
	}
}

func (v Valkey) ForgetIndex(ctx context.Context, index string) {
	if v.Client == nil || index == "" {
		return
	}
	members, err := v.Client.SMembers(ctx, index).Result()
	if err != nil {
		if !errors.Is(err, redis.Nil) && v.Log != nil {
			v.Log.Warn("valkey smembers failed", "index", index, "error", err)
		}
		return
	}
	keys := make([]string, 0, len(members)+1)
	keys = append(keys, members...)
	keys = append(keys, index)
	if err := v.Client.Del(ctx, keys...).Err(); err != nil && v.Log != nil {
		v.Log.Warn("valkey forget failed", "index", index, "error", err)
	}
}
