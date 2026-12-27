package promptgate

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"powerlifting/liftprofiles/internal/cache"
	"powerlifting/liftprofiles/internal/execution"
)

const (
	domain              = "lift_profiles"
	defaultBaseURL      = "http://lobechat.powerlifting.svc.cluster.local:3210"
	defaultTimeout      = 15 * time.Minute
	maxResponseBodySize = 4 << 20
	headerSignature     = "X-LobeHub-Signature"
	headerTimestamp     = "X-LobeHub-Timestamp"
)

var (
	ErrNoToolCall      = errors.New("promptgate: the agent returned no structured output")
	ErrWebhookDisabled = errors.New("promptgate: lobehub custom webhook is not configured")
)

type Config struct {
	BaseURL       string
	BotID         string
	WebhookSecret string
	AgentID       string
	HTTPClient    *http.Client
	Timeout       time.Duration
	Now           func() time.Time
}

type AgentGateway struct {
	baseURL    string
	botID      string
	secret     string
	agentID    string
	httpClient *http.Client
	timeout    time.Duration
	now        func() time.Time
}

func NewAgentGateway(cfg Config) *AgentGateway {
	baseURL := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = defaultTimeout
	}
	client := cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: timeout}
	}
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	return &AgentGateway{
		baseURL:    baseURL,
		botID:      strings.TrimSpace(cfg.BotID),
		secret:     strings.TrimSpace(cfg.WebhookSecret),
		agentID:    strings.TrimSpace(cfg.AgentID),
		httpClient: client,
		timeout:    timeout,
		now:        now,
	}
}

func NewAgentGatewayFromEnv(getenv func(string) string) *AgentGateway {
	timeout := defaultTimeout
	if raw := strings.TrimSpace(getenv("LOBEHUB_RUN_TIMEOUT_SECONDS")); raw != "" {
		if secs, err := strconv.Atoi(raw); err == nil && secs > 0 {
			timeout = time.Duration(secs) * time.Second
		}
	}
	if raw := strings.TrimSpace(getenv("LOBEHUB_REQUEST_TIMEOUT_MS")); raw != "" {
		if ms, err := strconv.Atoi(raw); err == nil && ms > 0 {
			timeout = time.Duration(ms) * time.Millisecond
		}
	}
	return NewAgentGateway(Config{
		BaseURL:       getenv("LOBEHUB_BASE_URL"),
		BotID:         getenv("LOBEHUB_BOT_ID"),
		WebhookSecret: getenv("LOBEHUB_WEBHOOK_SECRET"),
		AgentID:       getenv("LOBEHUB_AGENT_ID"),
		Timeout:       timeout,
	})
}

func SignWebhook(rawBody []byte, secret string, now time.Time) (string, string) {
	timestamp := strconv.FormatInt(now.Unix(), 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	return "v1=" + hex.EncodeToString(mac.Sum(nil)), timestamp
}

func (g *AgentGateway) Send(ctx context.Context, athlete, promptID string, variables map[string]any) (map[string]any, error) {
	if g.baseURL == "" || g.botID == "" || g.secret == "" {
		return nil, ErrWebhookDisabled
	}
	subject := strings.TrimSpace(athlete)
	if subject == "" {
		subject = "system:" + domain
	}
	promptJSON, err := json.Marshal(map[string]any{
		"task":      promptID,
		"variables": variables,
	})
	if err != nil {
		return nil, fmt.Errorf("promptgate: encode prompt: %w", err)
	}
	conversationID := fmt.Sprintf("domain:%s:%s:%s", domain, subject, promptID)
	metadata := map[string]any{
		"conversationId": conversationID,
		"topicId":        conversationID,
		"scope":          domain,
		"domain":         domain,
		"kind":           "domain",
		"task":           promptID,
		"athlete":        subject,
		"person":         subject,
		"variables":      variables,
	}
	if g.agentID != "" {
		metadata["agentId"] = g.agentID
	}
	body, err := json.Marshal(map[string]any{
		"event":          "message.created",
		"botId":          g.botID,
		"conversationId": conversationID,
		"topicId":        conversationID,
		"text":           string(promptJSON),
		"metadata":       metadata,
	})
	if err != nil {
		return nil, fmt.Errorf("promptgate: encode webhook payload: %w", err)
	}
	reqCtx, cancel := context.WithTimeout(ctx, g.timeout)
	defer cancel()
	endpoint := g.baseURL + "/api/agent/webhooks/custom/" + url.PathEscape(g.botID)
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("promptgate: build webhook request: %w", err)
	}
	signature, timestamp := SignWebhook(body, g.secret, g.now())
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(headerSignature, signature)
	req.Header.Set(headerTimestamp, timestamp)
	resp, err := g.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("promptgate: send webhook request: %w", err)
	}
	defer resp.Body.Close()
	rawResp, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBodySize))
	if err != nil {
		return nil, fmt.Errorf("promptgate: read webhook response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("promptgate: webhook returned HTTP %d: %s", resp.StatusCode, summarizeError(rawResp))
	}
	return decodeWebhookResponse(rawResp)
}

func decodeWebhookResponse(raw []byte) (map[string]any, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return nil, ErrNoToolCall
	}
	var object map[string]any
	if err := json.Unmarshal([]byte(trimmed), &object); err != nil {
		return nil, fmt.Errorf("promptgate: webhook response is not JSON: %w", err)
	}
	status := strings.ToLower(strings.TrimSpace(stringField(object, "status")))
	switch status {
	case "failed", "error", "errored", "cancelled", "canceled", "aborted":
		return nil, fmt.Errorf("promptgate: %s", extractFailureMessage(object, status))
	case "queued", "starting", "running", "working", "pending":
		return nil, fmt.Errorf("promptgate: webhook returned non-terminal status %q", status)
	}
	if msg := extractErrorField(object); msg != "" {
		return nil, fmt.Errorf("promptgate: %s", msg)
	}
	if reply, ok := object["reply"].(string); ok {
		return decodeOutput(reply)
	}
	if content, ok := object["content"].(string); ok {
		return decodeOutput(content)
	}
	if text, ok := object["text"].(string); ok {
		return decodeOutput(text)
	}
	if result, exists := object["result"]; exists && result != nil {
		switch typed := result.(type) {
		case string:
			return decodeOutput(typed)
		case map[string]any:
			if content, ok := typed["content"].(string); ok {
				return decodeOutput(content)
			}
			if reply, ok := typed["reply"].(string); ok {
				return decodeOutput(reply)
			}
			if text, ok := typed["text"].(string); ok {
				return decodeOutput(text)
			}
			if len(typed) == 0 {
				return nil, ErrNoToolCall
			}
			return typed, nil
		}
	}
	if len(object) == 0 || isAckOnly(object) {
		return nil, ErrNoToolCall
	}
	return object, nil
}

func isAckOnly(object map[string]any) bool {
	for key := range object {
		switch key {
		case "ok", "status", "topicId", "topic_id", "conversationId", "conversation_id", "jobId", "job_id", "messageId", "message_id":
		default:
			return false
		}
	}
	return true
}

func extractFailureMessage(object map[string]any, fallback string) string {
	if msg := extractErrorField(object); msg != "" {
		return msg
	}
	for _, key := range []string{"reply", "content", "text", "message"} {
		if value := strings.TrimSpace(stringField(object, key)); value != "" {
			return value
		}
	}
	return fallback
}

func extractErrorField(object map[string]any) string {
	switch typed := object["error"].(type) {
	case string:
		return strings.TrimSpace(typed)
	case map[string]any:
		return strings.TrimSpace(stringField(typed, "message"))
	default:
		return ""
	}
}

func stringField(object map[string]any, key string) string {
	value, _ := object[key].(string)
	return value
}

func summarizeError(raw []byte) string {
	text := strings.TrimSpace(string(raw))
	if text == "" {
		return "empty response"
	}
	var object map[string]any
	if json.Unmarshal(raw, &object) == nil {
		if msg := extractErrorField(object); msg != "" {
			return msg
		}
		if msg := strings.TrimSpace(stringField(object, "message")); msg != "" {
			return msg
		}
	}
	if len(text) > 256 {
		return text[:256]
	}
	return text
}

func decodeOutput(text string) (map[string]any, error) {
	trimmed := strings.TrimSpace(trimFence(text))
	if trimmed == "" {
		return nil, ErrNoToolCall
	}
	var object map[string]any
	if err := json.Unmarshal([]byte(trimmed), &object); err != nil {
		return nil, fmt.Errorf("promptgate: agent output is not JSON: %w", err)
	}
	return object, nil
}

func trimFence(text string) string {
	start := indexAfter(text, "```json")
	if start < 0 {
		start = indexAfter(text, "```")
	}
	if start < 0 {
		return text
	}
	end := lastIndex(text, "```")
	if end <= start {
		return text
	}
	return text[start:end]
}

func indexAfter(text, marker string) int {
	if at := indexOf(text, marker); at >= 0 {
		return at + len(marker)
	}
	return -1
}

func lastIndex(text, marker string) int {
	for i := len(text) - len(marker); i >= 0; i-- {
		if text[i:i+len(marker)] == marker {
			return i
		}
	}
	return -1
}

func indexOf(text, marker string) int {
	for i := 0; i+len(marker) <= len(text); i++ {
		if text[i:i+len(marker)] == marker {
			return i
		}
	}
	return -1
}

func (g *AgentGateway) For(athlete, operation string) execution.Inferer {
	return func(ctx context.Context, request cache.Request) (map[string]any, error) {
		return g.Send(ctx, athlete, request.PromptID, request.Variables)
	}
}
