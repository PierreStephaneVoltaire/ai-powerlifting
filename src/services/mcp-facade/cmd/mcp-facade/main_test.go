package main

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHealthHandlerReturnsOK(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	newHandler(nil).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if strings.TrimSpace(rec.Body.String()) != `{"status":"ok"}` {
		t.Fatalf("unexpected body: %s", rec.Body.String())
	}
}

func TestRunRequiresAuthentikConfig(t *testing.T) {
	err := run(config{}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err == nil {
		t.Fatal("expected error when Authentik issuer and JWKS URL are missing")
	}
}

func TestLoadConfigUsesEnvDefaults(t *testing.T) {
	t.Setenv("HTTP_ADDR", "")
	t.Setenv("PL_MCP_OPERATIONS_DIR", "")
	t.Setenv("PL_MCP_PERMISSIONS_PATH", "")
	t.Setenv("PL_MCP_AUTHENTIK_AUDIENCE", "")
	t.Setenv("PL_PROFILE_URL", "http://profile.local:8000/")
	cfg := loadConfig()
	if cfg.HTTPAddr != ":8000" {
		t.Fatalf("expected default HTTPAddr :8000, got %q", cfg.HTTPAddr)
	}
	if cfg.OperationsDir != "/operations" || cfg.PermissionsPath != "/permissions.json" {
		t.Fatalf("unexpected paths: ops=%q perms=%q", cfg.OperationsDir, cfg.PermissionsPath)
	}
	if cfg.AuthentikAudience != "nolift-mcp" {
		t.Fatalf("unexpected audience: %q", cfg.AuthentikAudience)
	}
	if cfg.ProfileURL != "http://profile.local:8000" {
		t.Fatalf("expected trimmed ProfileURL, got %q", cfg.ProfileURL)
	}
}
