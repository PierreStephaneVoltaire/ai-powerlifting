package adk

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

const (
	headerCustomerID = "x-litellm-customer-id"
	headerTraceID    = "x-litellm-trace-id"
	headerSessionID  = "x-litellm-session-id"
	headerTags       = "x-litellm-tags"
)

type Passthrough struct {
	Base http.RoundTripper
	Tags []string
}

func (p *Passthrough) RoundTrip(request *http.Request) (*http.Response, error) {
	identity := IdentityFrom(request.Context())
	if !identity.Empty() {
		for name, value := range passthroughHeaders(identity, p.Tags) {
			request.Header.Set(name, value)
		}
	}
	if err := injectBodyIdentity(request); err != nil {
		return nil, err
	}
	return p.base().RoundTrip(request)
}

func (p *Passthrough) base() http.RoundTripper {
	if p.Base != nil {
		return p.Base
	}
	return http.DefaultTransport
}

func passthroughHeaders(identity Identity, tags []string) map[string]string {
	headers := map[string]string{}
	if identity.Athlete != "" {
		headers[headerCustomerID] = identity.Athlete
	}
	sessionID := identity.ChatID
	if sessionID == "" {
		sessionID = identity.Source
	}
	if sessionID != "" {
		headers[headerSessionID] = sessionID
	}
	if identity.Person != "" {
		headers[headerTraceID] = identity.Person
	}
	if joined := joinTags(append(append([]string{"assistant"}, tags...), roleTag(identity.Role))); joined != "" {
		headers[headerTags] = joined
	}
	return headers
}

func roleTag(role string) string {
	if role == "" {
		return ""
	}
	return "role:" + role
}

func joinTags(tags []string) string {
	kept := tags[:0]
	for _, tag := range tags {
		if strings.TrimSpace(tag) != "" {
			kept = append(kept, tag)
		}
	}
	return strings.Join(kept, ",")
}

func injectBodyIdentity(request *http.Request) error {
	identity := IdentityFrom(request.Context())
	cache := CacheControlFrom(request.Context())
	if (identity.Empty() && cache.Empty()) || request.Body == nil || !strings.Contains(request.Header.Get("Content-Type"), "application/json") {
		return nil
	}
	raw, err := io.ReadAll(request.Body)
	request.Body.Close()
	if err != nil {
		return err
	}
	var payload map[string]any
	if err := json.Unmarshal(raw, &payload); err != nil {
		return err
	}
	if !identity.Empty() {
		if identity.Athlete != "" {
			payload["user"] = identity.Athlete
		}
		metadata := map[string]any{}
		if existing, ok := payload["metadata"].(map[string]any); ok {
			for key, value := range existing {
				if key != "conversation_id" {
					metadata[key] = value
				}
			}
		}
		for key, value := range map[string]any{
			"tags":    []string{"assistant"},
			"user_id": identity.Athlete,
			"role":    identity.Role,
			"source":  identity.Source,
			"person":  identity.Person,
		} {
			metadata[key] = value
		}
		if identity.ChatID != "" {
			metadata["session_id"] = identity.ChatID
			metadata["chat_id"] = identity.ChatID
		}
		payload["metadata"] = metadata
	}
	if !cache.Empty() {
		cacheMap := map[string]any{}
		if cache.NoCache {
			cacheMap["no-cache"] = true
		}
		if cache.NoStore {
			cacheMap["no-store"] = true
		}
		if cache.Namespace != "" {
			cacheMap["namespace"] = cache.Namespace
		}
		payload["cache"] = cacheMap
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	request.Body = io.NopCloser(bytes.NewReader(encoded))
	request.ContentLength = int64(len(encoded))
	request.GetBody = func() (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(encoded)), nil
	}
	return nil
}
