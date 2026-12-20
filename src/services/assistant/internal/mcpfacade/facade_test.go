package mcpfacade

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/golang-jwt/jwt/v5"

	"powerlifting/assistant/internal/access"
)

const (
	testIssuer   = "https://auth.example.test/application/o/nolift-mcp/"
	testAudience = "nolift-mcp"
)

func newTestSigner(t *testing.T) (*rsa.PrivateKey, *httptest.Server) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}
	jwk := jose.JSONWebKey{
		Key:       &key.PublicKey,
		KeyID:     "test-kid-1",
		Algorithm: string(jose.RS256),
		Use:       "sig",
	}
	jwksServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{jwk}})
	}))
	t.Cleanup(jwksServer.Close)
	return key, jwksServer
}

func signTestToken(t *testing.T, key *rsa.PrivateKey, issuer, audience string, exp time.Time, extra map[string]any) string {
	t.Helper()
	claims := jwt.MapClaims{
		"iss": issuer,
		"aud": audience,
		"sub": "authentik-sub-123",
		"exp": exp.Unix(),
	}
	for k, v := range extra {
		claims[k] = v
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	tok.Header["kid"] = "test-kid-1"
	raw, err := tok.SignedString(key)
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return raw
}

func callRPC(t *testing.T, handler http.Handler, authHeader string, body map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("marshal rpc: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	if authHeader != "" {
		req.Header.Set("Authorization", authHeader)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestLoadAllOperationsNoDuplicates(t *testing.T) {
	ops, names, err := loadOperations("../../../operations")
	if err != nil {
		t.Fatalf("loadOperations failed: %v", err)
	}
	if len(ops) != 182 || len(names) != 182 {
		t.Fatalf("expected 182 unique operations, got ops=%d names=%d", len(ops), len(names))
	}
	seen := make(map[string]bool, len(names))
	for _, n := range names {
		if seen[n] {
			t.Fatalf("duplicate operation name: %s", n)
		}
		seen[n] = true
	}
}

func TestToolsListUnauthenticatedAndProtectedResource(t *testing.T) {
	_, jwks := newTestSigner(t)
	srv, err := New(Config{
		OperationsDir:     "../../../operations",
		AuthentikIssuer:   testIssuer,
		AuthentikJWKSURL:  jwks.URL,
		AuthentikAudience: testAudience,
	}, access.New("http://unused"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	handler := srv.Mount(http.NotFoundHandler())

	wkReq := httptest.NewRequest(http.MethodGet, "/.well-known/oauth-protected-resource", nil)
	wkRec := httptest.NewRecorder()
	handler.ServeHTTP(wkRec, wkReq)
	if wkRec.Code != http.StatusOK {
		t.Fatalf("well-known status=%d body=%s", wkRec.Code, wkRec.Body.String())
	}

	rec := callRPC(t, handler, "", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
	if rec.Code != http.StatusOK {
		t.Fatalf("tools/list status=%d", rec.Code)
	}
	var resp struct {
		Result struct {
			Tools []map[string]any `json:"tools"`
		} `json:"result"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode tools/list: %v", err)
	}
	if len(resp.Result.Tools) != 182 {
		t.Fatalf("expected 182 tools, got %d", len(resp.Result.Tools))
	}
}

func TestToolsCallRejectsInvalidTokens(t *testing.T) {
	key, jwks := newTestSigner(t)
	srv, err := New(Config{
		OperationsDir:     "../../../operations",
		AuthentikIssuer:   testIssuer,
		AuthentikJWKSURL:  jwks.URL,
		AuthentikAudience: testAudience,
	}, access.New("http://unused"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	handler := srv.Mount(http.NotFoundHandler())

	cases := []struct {
		name string
		auth string
	}{
		{"missing bearer", ""},
		{"expired", "Bearer " + signTestToken(t, key, testIssuer, testAudience, time.Now().Add(-time.Minute), nil)},
		{"wrong issuer", "Bearer " + signTestToken(t, key, "https://other.example/o/mcp/", testAudience, time.Now().Add(time.Hour), nil)},
		{"wrong audience", "Bearer " + signTestToken(t, key, testIssuer, "wrong-aud", time.Now().Add(time.Hour), nil)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := callRPC(t, handler, tc.auth, map[string]any{
				"jsonrpc": "2.0",
				"id":      2,
				"method":  "tools/call",
				"params":  map[string]any{"name": "session_list_summary", "arguments": map[string]any{}},
			})
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401, got %d body=%s", rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Header().Get("WWW-Authenticate"), "Bearer") {
				t.Fatalf("missing WWW-Authenticate header")
			}
		})
	}
}

func TestToolsCallAccessContextDenied(t *testing.T) {
	key, jwks := newTestSigner(t)
	var dispatched atomic.Bool
	profile := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/operations/identity_resolve":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body["sub"] != "authentik-sub-123" || body["ai_access"] != true {
				t.Errorf("unexpected identity_resolve payload: %+v", body)
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"created": false,
				"settings": map[string]any{
					"pk":        "person_abc",
					"mapped_pk": "person_abc",
				},
			})
		case "/operations/access_context":
			w.WriteHeader(http.StatusForbidden)
		default:
			dispatched.Store(true)
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer profile.Close()

	srv, err := New(Config{
		OperationsDir:      "../../../operations",
		ServiceURLTemplate: profile.URL,
		ProfileURL:         profile.URL,
		AuthentikIssuer:    testIssuer,
		AuthentikJWKSURL:   jwks.URL,
		AuthentikAudience:  testAudience,
	}, access.New(profile.URL), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	tok := signTestToken(t, key, testIssuer, testAudience, time.Now().Add(time.Hour), map[string]any{
		"name":             "Luna",
		"groups":           []string{"athletes", "pro"},
		"discord_subjects": []string{"123456789012345", "not-a-discord-id"},
	})
	rec := callRPC(t, srv.Mount(http.NotFoundHandler()), "Bearer "+tok, map[string]any{
		"jsonrpc": "2.0",
		"id":      3,
		"method":  "tools/call",
		"params":  map[string]any{"name": srv.opNames[0], "arguments": map[string]any{}},
	})
	if !strings.Contains(rec.Body.String(), "access denied") {
		t.Fatalf("expected access denied error, got %s", rec.Body.String())
	}
	if dispatched.Load() {
		t.Fatalf("domain operation must not be dispatched when access_context denies")
	}
}

func TestDispatchConvertsDomainAndRetriesOnWake503(t *testing.T) {
	key, jwks := newTestSigner(t)
	var domainCalls atomic.Int32
	var wakeCalls atomic.Int32
	var gotPerson, gotAthlete, gotPrincipal string

	wake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		wakeCalls.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer wake.Close()

	domainSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/operations/identity_resolve":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"created": false,
				"settings": map[string]any{
					"pk":        "person_001",
					"mapped_pk": "athlete_001",
				},
			})
		case "/operations/access_context":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"permissions": []string{"lift-profiles:read"},
			})
		default:
			attempt := domainCalls.Add(1)
			gotPerson = r.Header.Get("X-Person-Pk")
			gotAthlete = r.Header.Get("X-Athlete-Pk")
			gotPrincipal = r.Header.Get("X-PL-Source-Principal")
			if attempt == 1 {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"path":"` + r.URL.Path + `"}`))
		}
	}))
	defer domainSrv.Close()

	srv, err := New(Config{
		OperationsDir:      "../../../operations",
		ServiceURLTemplate: domainSrv.URL,
		ProfileURL:         domainSrv.URL,
		WakeURL:            wake.URL,
		AuthentikIssuer:    testIssuer,
		AuthentikJWKSURL:   jwks.URL,
		AuthentikAudience:  testAudience,
	}, access.New(domainSrv.URL), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	var underscoreOp string
	for name, op := range srv.ops {
		if strings.Contains(op.Domain, "-") {
			underscoreOp = name
			break
		}
	}
	if underscoreOp == "" {
		t.Fatalf("expected at least one hyphenated domain op")
	}

	tok := signTestToken(t, key, testIssuer, testAudience, time.Now().Add(time.Hour), nil)
	rec := callRPC(t, srv.Mount(http.NotFoundHandler()), "Bearer "+tok, map[string]any{
		"jsonrpc": "2.0",
		"id":      4,
		"method":  "tools/call",
		"params":  map[string]any{"name": underscoreOp, "arguments": map[string]any{}},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	if wakeCalls.Load() != 1 || domainCalls.Load() != 2 {
		t.Fatalf("expected wake=1 domainCalls=2, got wake=%d domainCalls=%d", wakeCalls.Load(), domainCalls.Load())
	}
	if gotPerson != "person_001" || gotAthlete != "athlete_001" || gotPrincipal != "cluster.local/ns/powerlifting/sa/pl-assistant" {
		t.Fatalf("unexpected headers: person=%q athlete=%q principal=%q", gotPerson, gotAthlete, gotPrincipal)
	}
	var rpcResp struct {
		Result struct {
			Content []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
		} `json:"result"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &rpcResp); err != nil {
		t.Fatalf("decode rpc response: %v", err)
	}
	if len(rpcResp.Result.Content) != 1 || !strings.Contains(rpcResp.Result.Content[0].Text, `"ok":true`) {
		t.Fatalf("expected ok result, got %s", rec.Body.String())
	}
}

func TestDispatchReplacesUnderscoreInDomainTemplate(t *testing.T) {
	srv := &Server{
		cfg:  Config{ServiceURLTemplate: "http://pl-{domain}.powerlifting.svc.cluster.local:8000"},
		http: &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			if r.URL.Host != "pl-lift-profiles.powerlifting.svc.cluster.local:8000" {
				t.Errorf("unexpected host: %s", r.URL.Host)
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(strings.NewReader(`{"ok":true}`)),
				Header:     make(http.Header),
			}, nil
		})},
	}
	raw, err := srv.dispatchOperation(t.Context(), Operation{Name: "lift_profile_get", Domain: "lift_profiles"}, "p1", "a1", map[string]any{})
	if err != nil {
		t.Fatalf("dispatchOperation: %v", err)
	}
	if string(raw) != `{"ok":true}` {
		t.Fatalf("unexpected response: %s", raw)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
