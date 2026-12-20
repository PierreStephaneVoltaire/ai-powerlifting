package service

import (
	"context"
	"encoding/base64"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/service/dynamodb"

	"powerlifting/profile/internal/auth"
	"powerlifting/profile/internal/clock"
	"powerlifting/profile/internal/contract"
	"powerlifting/profile/internal/fakedb"
	"powerlifting/profile/internal/store"
)

type memCache struct {
	mu    sync.Mutex
	data  map[string][]byte
	index map[string]map[string]bool
	hits  int64
	sets  int64
	dels  int64
}

func newMemCache() *memCache {
	return &memCache{
		data:  map[string][]byte{},
		index: map[string]map[string]bool{},
	}
}

func (m *memCache) Get(_ context.Context, key string) ([]byte, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	val, ok := m.data[key]
	if ok {
		atomic.AddInt64(&m.hits, 1)
	}
	return val, ok
}

func (m *memCache) Set(_ context.Context, key string, val []byte, _ time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	cp := make([]byte, len(val))
	copy(cp, val)
	m.data[key] = cp
	atomic.AddInt64(&m.sets, 1)
}

func (m *memCache) Del(_ context.Context, keys ...string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, key := range keys {
		delete(m.data, key)
		atomic.AddInt64(&m.dels, 1)
	}
}

func (m *memCache) Remember(_ context.Context, index, key string, _ time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.index[index] == nil {
		m.index[index] = map[string]bool{}
	}
	m.index[index][key] = true
}

func (m *memCache) ForgetIndex(_ context.Context, index string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for key := range m.index[index] {
		delete(m.data, key)
		atomic.AddInt64(&m.dels, 1)
	}
	delete(m.index, index)
}

type countingDB struct {
	*fakedb.DB
	gets int64
}

func (c *countingDB) GetItem(ctx context.Context, in *dynamodb.GetItemInput, optFns ...func(*dynamodb.Options)) (*dynamodb.GetItemOutput, error) {
	atomic.AddInt64(&c.gets, 1)
	return c.DB.GetItem(ctx, in, optFns...)
}

type countingDiscord struct {
	avatars map[string]string
	calls   int64
}

func (c *countingDiscord) Avatar(_ context.Context, userID string) string {
	atomic.AddInt64(&c.calls, 1)
	return c.avatars[userID]
}

func newCachedHarness(t *testing.T, avatars map[string]string) (*Service, *countingDB, *memCache, *countingDiscord) {
	t.Helper()
	registry, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	rawDB := fakedb.New(schema())
	cdb := &countingDB{DB: rawDB}
	cache := newMemCache()
	disc := &countingDiscord{avatars: avatars}
	now := parseStamp(t, "2026-11-14T12:00:00.123456+00:00")
	counter := 0
	env := clock.Env{
		Now: func() time.Time { return now },
		ID:  func() string { counter++; return defaultID(counter) },
	}
	svc, err := New(Deps{
		Registry:  registry,
		DB:        &store.DB{API: cdb, Tables: tables()},
		Env:       env,
		Versions:  &bumps{},
		Cache:     cache,
		Discord:   disc,
		Analytics: analytics{},
		Avatars:   &bucket{objects: map[string]s3Object{}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return svc, cdb, cache, disc
}

func TestIdentityCacheHitSkipsDynamoAndDiscord(t *testing.T) {
	svc, db, cache, disc := newCachedHarness(t, map[string]string{
		"12345": "https://cdn.discordapp.com/avatars/12345/hash.png?size=256",
	})
	backend := auth.Caller{Source: "spiffe://cluster.local/ns/powerlifting/sa/powerlifting-app-backend"}
	args := map[string]any{
		"provider":         "authentik",
		"issuer":           "https://auth.example/application/o/nolift/",
		"sub":              "sub-1",
		"display_name":     "Luna",
		"ai_access":        true,
		"ai_access_expires": int64(0),
		"discord_subjects": []any{"12345"},
	}

	first, err := svc.Call(context.Background(), "identity_resolve", args, backend)
	if err != nil {
		t.Fatalf("first resolve failed: %v", err)
	}
	if first.(map[string]any)["created"] != true {
		t.Fatalf("expected created=true on first resolve")
	}
	if got := atomic.LoadInt64(&disc.calls); got != 1 {
		t.Fatalf("expected 1 discord lookup on first resolve, got %d", got)
	}

	getsBefore := atomic.LoadInt64(&db.gets)
	discBefore := atomic.LoadInt64(&disc.calls)

	second, err := svc.Call(context.Background(), "identity_resolve", args, backend)
	if err != nil {
		t.Fatalf("second resolve failed: %v", err)
	}
	if second.(map[string]any)["created"] != false {
		t.Fatalf("expected created=false on second resolve")
	}
	if atomic.LoadInt64(&disc.calls) != discBefore {
		t.Fatalf("expected 0 discord lookups on second resolve")
	}
	if atomic.LoadInt64(&db.gets) != getsBefore {
		t.Fatalf("expected 0 DynamoDB GetItem calls on cache hit, got %d more", atomic.LoadInt64(&db.gets)-getsBefore)
	}
	if atomic.LoadInt64(&cache.hits) == 0 {
		t.Fatalf("expected cache hit counter to increment")
	}
	if second.(map[string]any)["settings"].(map[string]any)["display_name"] != "Luna" {
		t.Fatalf("unexpected cached display_name: %v", second)
	}
}

func TestIdentityCacheDoesNotCallDiscordWhenAvatarCached(t *testing.T) {
	svc, _, _, disc := newCachedHarness(t, map[string]string{
		"99999": "https://cdn.discordapp.com/avatars/99999/abc.png?size=256",
	})
	backend := auth.Caller{Source: "spiffe://cluster.local/ns/powerlifting/sa/powerlifting-app-backend"}
	args := map[string]any{
		"provider":         "discord",
		"issuer":           discordIssuer,
		"sub":              "99999",
		"display_name":     "Alex",
		"discord_subjects": []any{"99999"},
	}

	if _, err := svc.Call(context.Background(), "identity_resolve", args, backend); err != nil {
		t.Fatal(err)
	}
	if got := atomic.LoadInt64(&disc.calls); got != 1 {
		t.Fatalf("expected 1 discord call on initial creation, got %d", got)
	}
	if _, err := svc.Call(context.Background(), "identity_resolve", args, backend); err != nil {
		t.Fatal(err)
	}
	if got := atomic.LoadInt64(&disc.calls); got != 1 {
		t.Fatalf("expected no extra discord calls when avatar is cached, got %d", got)
	}
}

func TestIdentityCacheNegativeDiscordAvatarCached(t *testing.T) {
	svc, _, cache, disc := newCachedHarness(t, map[string]string{})
	backend := auth.Caller{Source: "spiffe://cluster.local/ns/powerlifting/sa/powerlifting-app-backend"}
	args := map[string]any{
		"provider":         "discord",
		"issuer":           discordIssuer,
		"sub":              "77777",
		"display_name":     "NoAvatar",
		"discord_subjects": []any{"77777"},
	}

	if _, err := svc.Call(context.Background(), "identity_resolve", args, backend); err != nil {
		t.Fatal(err)
	}
	if got := atomic.LoadInt64(&disc.calls); got != 1 {
		t.Fatalf("expected 1 discord call, got %d", got)
	}
	cache.ForgetIndex(context.Background(), identityIndexKey(firstPK(t, svc, args, backend)))
	if _, err := svc.Call(context.Background(), "identity_resolve", args, backend); err != nil {
		t.Fatal(err)
	}
	if got := atomic.LoadInt64(&disc.calls); got != 1 {
		t.Fatalf("expected negative discord cache hit to skip API call, got %d", got)
	}
}

func firstPK(t *testing.T, svc *Service, args map[string]any, backend auth.Caller) string {
	t.Helper()
	res, err := svc.Call(context.Background(), "identity_resolve", args, backend)
	if err != nil {
		t.Fatal(err)
	}
	return res.(map[string]any)["settings"].(map[string]any)["pk"].(string)
}

func TestIdentityCacheInvalidatedOnProfileAndAvatarUpdate(t *testing.T) {
	svc, db, _, _ := newCachedHarness(t, map[string]string{})
	backend := auth.Caller{Source: "spiffe://cluster.local/ns/powerlifting/sa/powerlifting-app-backend"}
	args := map[string]any{
		"provider":     "authentik",
		"issuer":       "https://auth.example/application/o/nolift/",
		"sub":          "sub-inv",
		"display_name": "Before",
	}

	first, err := svc.Call(context.Background(), "identity_resolve", args, backend)
	if err != nil {
		t.Fatal(err)
	}
	pk := first.(map[string]any)["settings"].(map[string]any)["pk"].(string)
	user := auth.Caller{Person: pk, Athlete: pk, Source: "spiffe://cluster.local/ns/powerlifting/sa/powerlifting-app-backend"}

	if _, err := svc.Call(context.Background(), "settings_update_profile", map[string]any{"display_name": "After"}, user); err != nil {
		t.Fatal(err)
	}

	getsBefore := atomic.LoadInt64(&db.gets)
	afterProfile, err := svc.Call(context.Background(), "identity_resolve", args, backend)
	if err != nil {
		t.Fatal(err)
	}
	if atomic.LoadInt64(&db.gets) <= getsBefore {
		t.Fatalf("expected cache invalidation after settings_update_profile")
	}
	if got := afterProfile.(map[string]any)["settings"].(map[string]any)["display_name"]; got != "After" {
		t.Fatalf("expected updated display_name 'After', got %v", got)
	}

	png := base64.StdEncoding.EncodeToString([]byte("fake-png-bytes"))
	if _, err := svc.Call(context.Background(), "settings_update_avatar", map[string]any{"file_b64": png, "mimetype": "image/png", "filename": "pic.png"}, user); err != nil {
		t.Fatal(err)
	}
	getsBefore = atomic.LoadInt64(&db.gets)
	afterAvatar, err := svc.Call(context.Background(), "identity_resolve", args, backend)
	if err != nil {
		t.Fatal(err)
	}
	if atomic.LoadInt64(&db.gets) <= getsBefore {
		t.Fatalf("expected cache invalidation after settings_update_avatar")
	}
	if got, _ := afterAvatar.(map[string]any)["settings"].(map[string]any)["avatar_url"].(string); got == "" || len(got) < 9 || got[:9] != "profiles/" {
		t.Fatalf("expected uploaded avatar_url under profiles/, got %v", got)
	}
}
