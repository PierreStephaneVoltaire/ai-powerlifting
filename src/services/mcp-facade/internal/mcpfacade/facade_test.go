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
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/golang-jwt/jwt/v5"

	"powerlifting/mcp-facade/internal/access"
)

const (
	testIssuer      = "https://auth.example.test/application/o/nolift-mcp/"
	testAudience    = "nolift-mcp"
	testResourceURL = "https://llm.example.test/mcp"
	testPermsPath   = "../../../runtime/permissions.json"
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
		PermissionsPath:   testPermsPath,
		AuthentikIssuer:   testIssuer,
		AuthentikJWKSURL:  jwks.URL,
		AuthentikAudience: testAudience,
		ResourceURL:       testResourceURL,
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
	var wkResp map[string]any
	if err := json.Unmarshal(wkRec.Body.Bytes(), &wkResp); err != nil {
		t.Fatalf("decode well-known: %v", err)
	}
	if wkResp["resource"] != testResourceURL {
		t.Fatalf("expected resource=%q, got %v", testResourceURL, wkResp["resource"])
	}
	rawScopes, ok := wkResp["scopes_supported"].([]any)
	if !ok {
		t.Fatalf("expected scopes_supported array, got %T (%v)", wkResp["scopes_supported"], wkResp["scopes_supported"])
	}
	gotScopes := make([]string, 0, len(rawScopes))
	for _, s := range rawScopes {
		str, ok := s.(string)
		if !ok {
			t.Fatalf("expected string scope, got %T (%v)", s, s)
		}
		gotScopes = append(gotScopes, str)
	}
	wantScopes := []string{"openid", "profile", "email", "offline_access", "groups", "roles", "powerlifting_identity"}
	if !slices.Equal(gotScopes, wantScopes) {
		t.Fatalf("expected scopes_supported=%v, got %v", wantScopes, gotScopes)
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
	if len(resp.Result.Tools) != 176 {
		t.Fatalf("expected 176 tools after excluding internal operations, got %d", len(resp.Result.Tools))
	}
	excludedNames := map[string]bool{
		"identity_resolve":             true,
		"access_context":               true,
		"program_apply_session_import": true,
		"template_delete":              true,
		"video_upload_confirm":         true,
		"video_upload_presign":         true,
	}
	for _, tool := range resp.Result.Tools {
		name, _ := tool["name"].(string)
		if excludedNames[name] {
			t.Fatalf("excluded operation %q must not appear in tools/list", name)
		}
	}
}

func TestToolsCallRejectsInvalidTokens(t *testing.T) {
	key, jwks := newTestSigner(t)
	srv, err := New(Config{
		OperationsDir:     "../../../operations",
		PermissionsPath:   testPermsPath,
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
				"params":  map[string]any{"name": "session_list", "arguments": map[string]any{}},
			})
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401, got %d body=%s", rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Header().Get("WWW-Authenticate"), "Bearer") {
				t.Fatalf("missing WWW-Authenticate header")
			}
			if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
				t.Fatalf("expected Content-Type application/json, got %q", ct)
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
		PermissionsPath:    testPermsPath,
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
		PermissionsPath:    testPermsPath,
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
	if gotPerson != "person_001" || gotAthlete != "athlete_001" || gotPrincipal != "cluster.local/ns/powerlifting/sa/pl-mcp-facade" {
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

func TestToolsCallRejectsExcludedOperations(t *testing.T) {
	key, jwks := newTestSigner(t)
	var profileCalls atomic.Int32
	profile := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		profileCalls.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer profile.Close()

	srv, err := New(Config{
		OperationsDir:      "../../../operations",
		PermissionsPath:    testPermsPath,
		ServiceURLTemplate: profile.URL,
		ProfileURL:         profile.URL,
		AuthentikIssuer:    testIssuer,
		AuthentikJWKSURL:   jwks.URL,
		AuthentikAudience:  testAudience,
	}, access.New(profile.URL), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	handler := srv.Mount(http.NotFoundHandler())
	tok := "Bearer " + signTestToken(t, key, testIssuer, testAudience, time.Now().Add(time.Hour), nil)

	for _, name := range []string{"identity_resolve", "access_context", "program_apply_session_import", "template_delete", "video_upload_confirm", "video_upload_presign"} {
		t.Run(name, func(t *testing.T) {
			rec := callRPC(t, handler, tok, map[string]any{
				"jsonrpc": "2.0",
				"id":      10,
				"method":  "tools/call",
				"params":  map[string]any{"name": name, "arguments": map[string]any{}},
			})
			if !strings.Contains(rec.Body.String(), "operation not exposed via MCP") {
				t.Fatalf("expected excluded operation error for %s, got %s", name, rec.Body.String())
			}
		})
	}
	if profileCalls.Load() != 0 {
		t.Fatalf("expected no profile/domain calls for excluded ops, got %d", profileCalls.Load())
	}
}

func TestToolsCallDelegatedAthleteTargeting(t *testing.T) {
	key, jwks := newTestSigner(t)
	var accessAthlete, dispatchAthlete, accessPerson, dispatchPerson string
	srvHTTP := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/operations/identity_resolve":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"settings": map[string]any{"pk": "coach_person", "mapped_pk": "coach_athlete"},
			})
		case "/operations/access_context":
			accessPerson = r.Header.Get("X-Person-Pk")
			accessAthlete = r.Header.Get("X-Athlete-Pk")
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"permissions": []string{"sessions:read"}})
		default:
			dispatchPerson = r.Header.Get("X-Person-Pk")
			dispatchAthlete = r.Header.Get("X-Athlete-Pk")
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true}`))
		}
	}))
	defer srvHTTP.Close()

	srv, err := New(Config{
		OperationsDir:      "../../../operations",
		PermissionsPath:    testPermsPath,
		ServiceURLTemplate: srvHTTP.URL,
		ProfileURL:         srvHTTP.URL,
		AuthentikIssuer:    testIssuer,
		AuthentikJWKSURL:   jwks.URL,
		AuthentikAudience:  testAudience,
	}, access.New(srvHTTP.URL), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	handler := srv.Mount(http.NotFoundHandler())
	tok := "Bearer " + signTestToken(t, key, testIssuer, testAudience, time.Now().Add(time.Hour), nil)

	rec := callRPC(t, handler, tok, map[string]any{
		"jsonrpc": "2.0",
		"id":      11,
		"method":  "tools/call",
		"params": map[string]any{
			"name":      "session_list",
			"arguments": map[string]any{"athlete_pk": "target_athlete_arg"},
		},
	})
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), `"error"`) {
		t.Fatalf("arg override failed: status=%d body=%s", rec.Code, rec.Body.String())
	}
	if accessPerson != "coach_person" || dispatchPerson != "coach_person" {
		t.Fatalf("unexpected person headers: access=%q dispatch=%q", accessPerson, dispatchPerson)
	}
	if accessAthlete != "target_athlete_arg" || dispatchAthlete != "target_athlete_arg" {
		t.Fatalf("expected arg athlete override, got access=%q dispatch=%q", accessAthlete, dispatchAthlete)
	}

	raw, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      12,
		"method":  "tools/call",
		"params":  map[string]any{"name": "session_list", "arguments": map[string]any{}},
	})
	req := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", tok)
	req.Header.Set("X-Athlete-Pk", "target_athlete_hdr")
	hdrRec := httptest.NewRecorder()
	handler.ServeHTTP(hdrRec, req)
	if hdrRec.Code != http.StatusOK || strings.Contains(hdrRec.Body.String(), `"error"`) {
		t.Fatalf("header override failed: status=%d body=%s", hdrRec.Code, hdrRec.Body.String())
	}
	if accessAthlete != "target_athlete_hdr" || dispatchAthlete != "target_athlete_hdr" {
		t.Fatalf("expected header athlete override, got access=%q dispatch=%q", accessAthlete, dispatchAthlete)
	}
}

func TestJWKSKeyRotationRefreshesOnKidMiss(t *testing.T) {
	key1, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate key1: %v", err)
	}
	key2, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate key2: %v", err)
	}
	var rotated atomic.Bool
	var jwksHits atomic.Int32
	jwksSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		jwksHits.Add(1)
		jwk := jose.JSONWebKey{Key: &key1.PublicKey, KeyID: "kid-1", Algorithm: string(jose.RS256), Use: "sig"}
		if rotated.Load() {
			jwk = jose.JSONWebKey{Key: &key2.PublicKey, KeyID: "kid-2", Algorithm: string(jose.RS256), Use: "sig"}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{jwk}})
	}))
	defer jwksSrv.Close()

	domainSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/operations/identity_resolve":
			_ = json.NewEncoder(w).Encode(map[string]any{"settings": map[string]any{"pk": "p1", "mapped_pk": "a1"}})
		case "/operations/access_context":
			_ = json.NewEncoder(w).Encode(map[string]any{"permissions": []string{"sessions:read"}})
		default:
			_, _ = w.Write([]byte(`{"ok":true}`))
		}
	}))
	defer domainSrv.Close()

	srv, err := New(Config{
		OperationsDir:      "../../../operations",
		PermissionsPath:    testPermsPath,
		ServiceURLTemplate: domainSrv.URL,
		ProfileURL:         domainSrv.URL,
		AuthentikIssuer:    testIssuer,
		AuthentikJWKSURL:   jwksSrv.URL,
		AuthentikAudience:  testAudience,
	}, access.New(domainSrv.URL), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	handler := srv.Mount(http.NotFoundHandler())

	signWithKID := func(k *rsa.PrivateKey, kid string) string {
		tok := jwt.NewWithClaims(jwt.SigningMethodRS256, jwt.MapClaims{
			"iss": testIssuer,
			"aud": testAudience,
			"sub": "authentik-sub-rotate",
			"exp": time.Now().Add(time.Hour).Unix(),
		})
		tok.Header["kid"] = kid
		raw, err := tok.SignedString(k)
		if err != nil {
			t.Fatalf("sign token: %v", err)
		}
		return "Bearer " + raw
	}

	rec1 := callRPC(t, handler, signWithKID(key1, "kid-1"), map[string]any{
		"jsonrpc": "2.0",
		"id":      20,
		"method":  "tools/call",
		"params":  map[string]any{"name": "session_list", "arguments": map[string]any{}},
	})
	if rec1.Code != http.StatusOK || strings.Contains(rec1.Body.String(), `"error"`) {
		t.Fatalf("initial kid-1 call failed: %d %s", rec1.Code, rec1.Body.String())
	}

	rotated.Store(true)
	rec2 := callRPC(t, handler, signWithKID(key2, "kid-2"), map[string]any{
		"jsonrpc": "2.0",
		"id":      21,
		"method":  "tools/call",
		"params":  map[string]any{"name": "session_list", "arguments": map[string]any{}},
	})
	if rec2.Code != http.StatusOK || strings.Contains(rec2.Body.String(), `"error"`) {
		t.Fatalf("rotated kid-2 call failed: %d %s", rec2.Code, rec2.Body.String())
	}
	if jwksHits.Load() != 2 {
		t.Fatalf("expected 2 JWKS fetches (initial + rotation refresh), got %d", jwksHits.Load())
	}

	rec3 := callRPC(t, handler, signWithKID(key2, "kid-missing"), map[string]any{
		"jsonrpc": "2.0",
		"id":      22,
		"method":  "tools/call",
		"params":  map[string]any{"name": "session_list", "arguments": map[string]any{}},
	})
	if rec3.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for missing kid, got %d %s", rec3.Code, rec3.Body.String())
	}
	if jwksHits.Load() != 3 {
		t.Fatalf("expected 1 extra JWKS refresh on unknown kid, got total=%d", jwksHits.Load())
	}
}
