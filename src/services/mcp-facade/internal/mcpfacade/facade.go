package mcpfacade

import (
	"bytes"
	"context"
	"crypto"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/golang-jwt/jwt/v5"

	"powerlifting/mcp-facade/internal/access"
)

type Config struct {
	OperationsDir      string
	PermissionsPath    string
	ServiceURLTemplate string
	ProfileURL         string
	WakeURL            string
	AuthentikIssuer    string
	AuthentikJWKSURL   string
	AuthentikAudience  string
	ResourceURL        string
}

type Operation struct {
	Name        string         `json:"name"`
	Domain      string         `json:"domain"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"input_schema"`
}

type Server struct {
	cfg      Config
	access   *access.Client
	http     *http.Client
	log      *slog.Logger
	ops      map[string]Operation
	opNames  []string
	excluded map[string]bool
	jwksMu   sync.RWMutex
	jwks     *jose.JSONWebKeySet
	jwksExp  time.Time
}

func New(cfg Config, accessClient *access.Client, log *slog.Logger) (*Server, error) {
	if cfg.PermissionsPath == "" {
		cfg.PermissionsPath = "/permissions.json"
	}
	excluded, err := loadExcludedOperations(cfg.PermissionsPath)
	if err != nil {
		return nil, err
	}
	allOps, allNames, err := loadOperations(cfg.OperationsDir)
	if err != nil {
		return nil, err
	}
	ops := make(map[string]Operation, len(allOps))
	names := make([]string, 0, len(allNames))
	for _, name := range allNames {
		if excluded[name] {
			continue
		}
		ops[name] = allOps[name]
		names = append(names, name)
	}
	if cfg.ServiceURLTemplate == "" {
		cfg.ServiceURLTemplate = "http://pl-{domain}.powerlifting.svc.cluster.local:8000"
	}
	return &Server{
		cfg:      cfg,
		access:   accessClient,
		http:     &http.Client{Timeout: 60 * time.Second},
		log:      log,
		ops:      ops,
		opNames:  names,
		excluded: excluded,
	}, nil
}

func loadExcludedOperations(path string) (map[string]bool, error) {
	excluded := map[string]bool{
		"identity_resolve": true,
		"access_context":   true,
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read permissions file %q: %w", path, err)
	}
	var perms map[string]struct {
		InternalOnly bool `json:"internal_only"`
	}
	if err := json.Unmarshal(raw, &perms); err != nil {
		return nil, fmt.Errorf("parse permissions file %q: %w", path, err)
	}
	for name, rule := range perms {
		if rule.InternalOnly {
			excluded[name] = true
		}
	}
	return excluded, nil
}

var discordSubjectPattern = regexp.MustCompile(`^\d{1,32}$`)

func loadOperations(dir string) (map[string]Operation, []string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, nil, fmt.Errorf("read operations dir %q: %w", dir, err)
	}
	ops := make(map[string]Operation)
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			return nil, nil, err
		}
		var list []Operation
		if err := json.Unmarshal(raw, &list); err != nil {
			var wrapped struct {
				Operations []Operation `json:"operations"`
			}
			if err2 := json.Unmarshal(raw, &wrapped); err2 != nil {
				return nil, nil, fmt.Errorf("parse %s: %w", e.Name(), err)
			}
			list = wrapped.Operations
		}
		defaultDomain := strings.TrimSuffix(e.Name(), ".json")
		for _, op := range list {
			if op.Name == "" {
				continue
			}
			if _, exists := ops[op.Name]; exists {
				return nil, nil, fmt.Errorf("duplicate operation %q in %s", op.Name, e.Name())
			}
			if op.Domain == "" {
				op.Domain = defaultDomain
			}
			ops[op.Name] = op
		}
	}
	names := make([]string, 0, len(ops))
	for k := range ops {
		names = append(names, k)
	}
	sort.Strings(names)
	return ops, names, nil
}

func (s *Server) Mount(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/.well-known/oauth-protected-resource":
			s.handleProtectedResource(w, r)
			return
		case "/mcp":
			s.handleMCP(w, r)
			return
		default:
			next.ServeHTTP(w, r)
		}
	})
}

func (s *Server) handleProtectedResource(w http.ResponseWriter, _ *http.Request) {
	resource := s.cfg.ResourceURL
	if resource == "" {
		resource = s.cfg.AuthentikIssuer
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"resource":              resource,
		"authorization_servers": []string{s.cfg.AuthentikIssuer},
		"scopes_supported": []string{
			"openid",
			"profile",
			"email",
			"offline_access",
			"groups",
			"roles",
			"powerlifting_identity",
		},
	})
}

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}

func writeRPCResult(w http.ResponseWriter, id any, result any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"jsonrpc": "2.0",
		"id":      id,
		"result":  result,
	})
}

func writeRPCError(w http.ResponseWriter, id any, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"jsonrpc": "2.0",
		"id":      id,
		"error": map[string]any{
			"code":    code,
			"message": msg,
		},
	})
}

func (s *Server) handleMCP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var req rpcRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&req); err != nil {
		writeRPCError(w, nil, -32700, "invalid JSON-RPC payload")
		return
	}
	switch req.Method {
	case "initialize":
		writeRPCResult(w, req.ID, map[string]any{
			"protocolVersion": "2025-03-26",
			"capabilities":    map[string]any{"tools": map[string]any{}},
			"serverInfo":      map[string]any{"name": "nolift-mcp", "version": "1.0.0"},
		})
	case "notifications/initialized":
		w.WriteHeader(http.StatusAccepted)
	case "tools/list":
		tools := make([]map[string]any, 0, len(s.opNames))
		for _, name := range s.opNames {
			if s.excluded[name] {
				continue
			}
			op := s.ops[name]
			schema := op.InputSchema
			if schema == nil {
				schema = map[string]any{"type": "object", "properties": map[string]any{}}
			}
			tools = append(tools, map[string]any{
				"name":        op.Name,
				"description": op.Description,
				"inputSchema": schema,
			})
		}
		writeRPCResult(w, req.ID, map[string]any{"tools": tools})
	case "tools/call":
		s.handleToolCall(w, r, req)
	default:
		writeRPCError(w, req.ID, -32601, "method not found")
	}
}

func (s *Server) handleToolCall(w http.ResponseWriter, r *http.Request, req rpcRequest) {
	claims, err := s.verifyBearer(r.Context(), r.Header.Get("Authorization"))
	if err != nil {
		w.Header().Set("WWW-Authenticate", `Bearer error="invalid_token"`)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnauthorized)
		writeRPCError(w, req.ID, -32001, err.Error())
		return
	}
	var params struct {
		Name      string         `json:"name"`
		Arguments map[string]any `json:"arguments"`
	}
	if err := json.Unmarshal(req.Params, &params); err != nil {
		writeRPCError(w, req.ID, -32602, "invalid tools/call params")
		return
	}
	if s.excluded[params.Name] {
		writeRPCError(w, req.ID, -32602, "operation not exposed via MCP: "+params.Name)
		return
	}
	op, ok := s.ops[params.Name]
	if !ok {
		writeRPCError(w, req.ID, -32602, "unknown tool: "+params.Name)
		return
	}
	if params.Arguments == nil {
		params.Arguments = map[string]any{}
	}

	personPK, athletePK, err := s.resolveIdentity(r.Context(), claims)
	if err != nil {
		writeRPCError(w, req.ID, -32002, "identity resolution failed: "+err.Error())
		return
	}
	targetAthletePK := athletePK
	if raw, ok := params.Arguments["athlete_pk"].(string); ok && strings.TrimSpace(raw) != "" {
		targetAthletePK = strings.TrimSpace(raw)
	} else if hdr := strings.TrimSpace(r.Header.Get("X-Athlete-Pk")); hdr != "" {
		targetAthletePK = hdr
	}
	if _, err := s.access.ResolveOperation(r.Context(), personPK, targetAthletePK, op.Name, params.Arguments); err != nil {
		writeRPCError(w, req.ID, -32003, "access denied: "+err.Error())
		return
	}

	resultRaw, err := s.dispatchOperation(r.Context(), op, personPK, targetAthletePK, params.Arguments)
	if err != nil {
		writeRPCError(w, req.ID, -32004, err.Error())
		return
	}
	writeRPCResult(w, req.ID, map[string]any{
		"content": []map[string]any{
			{"type": "text", "text": string(resultRaw)},
		},
	})
}

func (s *Server) verifyBearer(ctx context.Context, authHeader string) (jwt.MapClaims, error) {
	if !strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
		return nil, errors.New("missing bearer token")
	}
	rawToken := strings.TrimSpace(authHeader[len("bearer "):])
	parser := jwt.NewParser(
		jwt.WithValidMethods([]string{"RS256", "ES256"}),
		jwt.WithIssuer(s.cfg.AuthentikIssuer),
		jwt.WithAudience(s.cfg.AuthentikAudience),
		jwt.WithExpirationRequired(),
	)
	claims := jwt.MapClaims{}
	token, err := parser.ParseWithClaims(rawToken, claims, func(t *jwt.Token) (any, error) {
		kid, _ := t.Header["kid"].(string)
		return s.lookupKey(ctx, kid)
	})
	if err != nil || !token.Valid {
		return nil, fmt.Errorf("invalid token: %w", err)
	}
	if sub, _ := claims["sub"].(string); sub == "" {
		return nil, errors.New("token missing sub claim")
	}
	return claims, nil
}

func (s *Server) refreshJWKS(ctx context.Context) (*jose.JSONWebKeySet, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.AuthentikJWKSURL, nil)
	if err != nil {
		return nil, err
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jwks status %d", resp.StatusCode)
	}
	var fresh jose.JSONWebKeySet
	if err := json.NewDecoder(resp.Body).Decode(&fresh); err != nil {
		return nil, err
	}
	s.jwksMu.Lock()
	s.jwks = &fresh
	s.jwksExp = time.Now().Add(10 * time.Minute)
	s.jwksMu.Unlock()
	return &fresh, nil
}

func (s *Server) lookupKey(ctx context.Context, kid string) (crypto.PublicKey, error) {
	s.jwksMu.RLock()
	set := s.jwks
	valid := set != nil && time.Now().Before(s.jwksExp)
	s.jwksMu.RUnlock()

	refreshed := false
	if !valid {
		var err error
		set, err = s.refreshJWKS(ctx)
		if err != nil {
			return nil, err
		}
		refreshed = true
	}
	if kid != "" {
		if keys := set.Key(kid); len(keys) > 0 {
			return keys[0].Key, nil
		}
		if !refreshed {
			var err error
			set, err = s.refreshJWKS(ctx)
			if err != nil {
				return nil, err
			}
			if keys := set.Key(kid); len(keys) > 0 {
				return keys[0].Key, nil
			}
		}
		return nil, fmt.Errorf("JWKS key %q not found", kid)
	}
	if len(set.Keys) > 0 {
		return set.Keys[0].Key, nil
	}
	return nil, errors.New("no matching JWKS key")
}

func claimStrings(raw any) []string {
	items, ok := raw.([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(items))
	for _, item := range items {
		if s, ok := item.(string); ok && s != "" {
			out = append(out, s)
		}
	}
	return out
}

func filterDiscordSubjects(raw any) []string {
	out := []string{}
	for _, s := range claimStrings(raw) {
		if discordSubjectPattern.MatchString(s) {
			out = append(out, s)
		}
	}
	return out
}

func claimExpUnix(raw any) int64 {
	switch v := raw.(type) {
	case float64:
		return int64(v)
	case json.Number:
		n, _ := v.Int64()
		return n
	case int64:
		return v
	default:
		return 0
	}
}

func (s *Server) resolveIdentity(ctx context.Context, claims jwt.MapClaims) (string, string, error) {
	displayName := claims["name"]
	if displayName == nil || displayName == "" {
		displayName = claims["preferred_username"]
	}
	payload := map[string]any{
		"issuer":            s.cfg.AuthentikIssuer,
		"provider":          "authentik",
		"sub":               claims["sub"],
		"display_name":      displayName,
		"avatar_url":        claims["picture"],
		"discord_subjects":  filterDiscordSubjects(claims["discord_subjects"]),
		"ai_access":         slices.Contains(claimStrings(claims["groups"]), "pro"),
		"ai_access_expires": claimExpUnix(claims["exp"]),
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.ProfileURL+"/operations/identity_resolve", bytes.NewReader(body))
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-PL-Source-Principal", "cluster.local/ns/powerlifting/sa/pl-mcp-facade")
	resp, err := s.http.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return "", "", fmt.Errorf("identity_resolve %d: %s", resp.StatusCode, strings.TrimSpace(string(msg)))
	}
	var resolved struct {
		PersonPK  string `json:"person_pk"`
		AthletePK string `json:"athlete_pk"`
		Person    string `json:"person"`
		Athlete   string `json:"athlete"`
		Settings  struct {
			PK       string `json:"pk"`
			MappedPK string `json:"mapped_pk"`
		} `json:"settings"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&resolved); err != nil {
		return "", "", err
	}
	person := resolved.Settings.PK
	if person == "" {
		person = resolved.PersonPK
	}
	if person == "" {
		person = resolved.Person
	}
	athlete := resolved.Settings.MappedPK
	if athlete == "" {
		athlete = resolved.AthletePK
	}
	if athlete == "" {
		athlete = resolved.Athlete
	}
	if athlete == "" {
		athlete = person
	}
	if person == "" || athlete == "" {
		return "", "", errors.New("identity_resolve returned empty person/athlete")
	}
	return person, athlete, nil
}

func (s *Server) dispatchOperation(ctx context.Context, op Operation, personPK, athletePK string, args map[string]any) ([]byte, error) {
	dnsDomain := strings.ReplaceAll(op.Domain, "_", "-")
	baseURL := strings.ReplaceAll(s.cfg.ServiceURLTemplate, "{domain}", dnsDomain)
	targetURL := strings.TrimRight(baseURL, "/") + "/operations/" + op.Name
	body, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	call := func() (*http.Response, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Person-Pk", personPK)
		req.Header.Set("X-Athlete-Pk", athletePK)
		req.Header.Set("X-PL-Source-Principal", "cluster.local/ns/powerlifting/sa/pl-mcp-facade")
		return s.http.Do(req)
	}
	resp, err := call()
	if (err != nil || resp.StatusCode == http.StatusServiceUnavailable) && s.cfg.WakeURL != "" {
		if resp != nil {
			resp.Body.Close()
		}
		s.wakeCluster(ctx)
		resp, err = call()
	}
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("domain %s/%s returned %d: %s", op.Domain, op.Name, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return raw, nil
}

func (s *Server) wakeCluster(ctx context.Context) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.WakeURL, nil)
	if err != nil {
		return
	}
	resp, err := s.http.Do(req)
	if err == nil {
		resp.Body.Close()
	}
}
