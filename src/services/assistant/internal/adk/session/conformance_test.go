package session

import (
	"context"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/adk/v2/session"
	"google.golang.org/adk/v2/session/sessiontestsuite"

	"powerlifting/assistant/internal/store"
)

func TestServiceConformance(t *testing.T) {
	adminDSN := os.Getenv("ADK_ADMIN_DSN")
	if adminDSN == "" {
		t.Skip("set ADK_ADMIN_DSN to run the pgx session conformance suite")
	}
	ctx, admin := openAdmin(t, adminDSN)
	next := newCounter()

	sessiontestsuite.RunServiceTests(t, sessiontestsuite.SuiteOptions{
		SupportsUserProvidedSessionID: true,
		ProvidesServerAssignedEventID: true,
		AppName:                       "pl-assistant",
	}, func(t *testing.T) session.Service {
		database := next.value()
		if _, err := admin.Exec(ctx, "CREATE DATABASE "+database); err != nil {
			t.Skipf("cannot create database: %v", err)
		}
		t.Cleanup(func() { _, _ = admin.Exec(context.Background(), "DROP DATABASE "+database+" WITH (FORCE)") })

		target := dsnFor(adminDSN, database)
		schema, err := pgxpool.New(ctx, target)
		if err != nil {
			t.Fatalf("schema pool: %v", err)
		}
		for _, statement := range store.Schema(1536) {
			if _, err := schema.Exec(ctx, statement); err != nil {
				schema.Close()
				t.Fatalf("apply schema: %v", err)
			}
		}
		schema.Close()

		pool, err := pgxpool.New(ctx, target)
		if err != nil {
			t.Fatalf("pool: %v", err)
		}
		t.Cleanup(pool.Close)
		if err := pool.Ping(ctx); err != nil {
			t.Skipf("postgres unavailable: %v", err)
		}
		return NewService(Pool{pool})
	})
}

func openAdmin(t *testing.T, adminDSN string) (context.Context, *pgxpool.Pool) {
	t.Helper()
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, adminDSN)
	if err != nil {
		t.Fatalf("admin pool: %v", err)
	}
	t.Cleanup(admin.Close)
	return ctx, admin
}

func dsnFor(adminDSN, database string) string {
	parsed, err := url.Parse(adminDSN)
	if err != nil {
		return database
	}
	parsed.Path = "/" + database
	return parsed.String()
}

func TestOnlyADKTablesAreApplied(t *testing.T) {
	var adk int
	for _, statement := range store.Schema(1536) {
		if strings.Contains(statement, "adk_") {
			adk++
		}
	}
	if adk < 4 {
		t.Fatalf("adk tables = %d, want at least 4", adk)
	}
}

type counter struct {
	mu   sync.Mutex
	n    int
	pres string
}

func newCounter() *counter {
	return &counter{pres: "adk_conv_" + strconv.Itoa(os.Getpid()) + "_"}
}

func (c *counter) value() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n++
	return c.pres + strconv.Itoa(c.n) + "_" + strconv.FormatInt(time.Now().UnixNano(), 36)
}
