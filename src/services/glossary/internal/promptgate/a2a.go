package promptgate

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"powerlifting/glossary/internal/cache"
	"powerlifting/glossary/internal/execution"
)

const (
	domain           = "glossary"
	defaultBaseURL   = "http://lobechat.powerlifting.svc.cluster.local:3210"
	defaultTimeout   = 2 * time.Minute
	maxResponseBytes = 10 << 20
	headerSignature  = "X-LobeHub-Signature"
	headerTimestamp  = "X-LobeHub-Timestamp"
)

var (
	ErrNoToolCall    = errors.New("promptgate: the agent returned no structured output")
	ErrNotConfigured = errors.New("promptgate: LobeHub Custom Webhook is not configured")
)

type Config struct {
	BaseURL       string
	BotID         string
	WebhookSecret string
	HTTPClient    *http.Client
	Timeout       time.Duration
	Now           func() time.Time
}

func ConfigFromEnv() Config {
	baseURL := strings.TrimSpace(os.Getenv("LOBEHUB_BASE_URL"))
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	return Config{
		BaseURL:       strings.TrimRight(baseURL, "/"),
		BotID:         strings.TrimSpace(os.Getenv("LOBEHUB_BOT_ID")),
		WebhookSecret: strings.TrimSpace(os.Getenv("LOBEHUB_WEBHOOK_SECRET")),
	}
}

type AgentGateway struct {
	baseURL string
	botID   string
	secret  string
	client  *http.Client
	timeout time.Duration
	now     func() time.Time
}

func NewAgentGateway(cfg Config) *AgentGateway {
	baseURL := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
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
		baseURL: baseURL,
		botID:   strings.TrimSpace(cfg.BotID),
		secret:  strings.TrimSpace(cfg.WebhookSecret),
		client:  client,
		timeout: timeout,
		now:     now,
	}
}

func Sign(rawBody []byte, secret string, timestampSeconds int64) (string, string) {
	ts := strconv.FormatInt(timestampSeconds, 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	return "v1=" + hex.EncodeToString(mac.Sum(nil)), ts
}

func (g *AgentGateway) Send(ctx context.Context, athlete, promptID string, variables map[string]any) (map[string]any, error) {
	if g.baseURL == "" || g.botID == "" || g.secret == "" {
		return nil, ErrNotConfigured
	}
	subject := athlete
	if subject == "" {
		subject = "system:glossary"
	}
	textBytes, err := json.Marshal(map[string]any{"task": promptID, "variables": variables})
	if err != nil {
		return nil, fmt.Errorf("promptgate: marshal prompt text: %w", err)
	}
	jobID, err := newJobID()
	if err != nil {
		return nil, fmt.Errorf("promptgate: generate job id: %w", err)
	}
	conversationID := fmt.Sprintf("domain:%s:%s:%s", domain, subject, promptID)
	rawBody, err := json.Marshal(map[string]any{
		"event":          "message.created",
		"botId":          g.botID,
		"conversationId": conversationID,
		"topicId":        conversationID,
		"text":           string(textBytes),
		"metadata": map[string]any{
			"jobId":          jobID,
			"conversationId": conversationID,
			"topicId":        conversationID,
			"athlete":        subject,
			"person":         subject,
			"scope":          domain,
			"kind":           "domain",
			"domain":         domain,
			"task":           promptID,
		},
	})
	if err != nil {
		return nil, fmt.Errorf("promptgate: marshal webhook payload: %w", err)
	}

	reqCtx := ctx
	var cancel context.CancelFunc
	if g.timeout > 0 {
		reqCtx, cancel = context.WithTimeout(ctx, g.timeout)
		defer cancel()
	}

	endpoint := g.baseURL + "/api/agent/webhooks/custom/" + url.PathEscape(g.botID)
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return nil, fmt.Errorf("promptgate: build webhook request: %w", err)
	}
	signature, timestamp := Sign(rawBody, g.secret, g.now().Unix())
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(headerSignature, signature)
	req.Header.Set(headerTimestamp, timestamp)

	resp, err := g.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("promptgate: webhook request failed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil {
		return nil, fmt.Errorf("promptgate: read webhook response: %w", err)
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("promptgate: webhook rejected request (%d): %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return parseWebhookResponse(body)
}

func parseWebhookResponse(body []byte) (map[string]any, error) {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return nil, ErrNoToolCall
	}
	var envelope map[string]any
	if err := json.Unmarshal([]byte(trimmed), &envelope); err != nil {
		return nil, fmt.Errorf("promptgate: webhook response is not JSON: %w", err)
	}
	status := strings.ToLower(stringField(envelope, "status"))
	if errMsg := extractError(envelope["error"]); errMsg != "" {
		return nil, fmt.Errorf("promptgate: %s", errMsg)
	}
	if isFailureStatus(status) {
		return nil, fmt.Errorf("promptgate: %s", status)
	}
	if text, found := extractReplyText(envelope); found {
		return decodeOutput(text)
	}
	if result, ok := envelope["result"].(map[string]any); ok && len(result) > 0 && !isPendingStatus(status) {
		return result, nil
	}
	return nil, ErrNoToolCall
}

func isFailureStatus(status string) bool {
	switch status {
	case "failed", "error", "errored", "cancelled", "canceled", "aborted", "uncertain":
		return true
	default:
		return false
	}
}

func isPendingStatus(status string) bool {
	switch status {
	case "queued", "starting", "running", "pending", "working":
		return true
	default:
		return false
	}
}

func extractError(raw any) string {
	switch value := raw.(type) {
	case string:
		return strings.TrimSpace(value)
	case map[string]any:
		return stringField(value, "message")
	default:
		return ""
	}
}

func extractReplyText(envelope map[string]any) (string, bool) {
	if text, ok := envelope["reply"].(string); ok {
		return text, true
	}
	if text, ok := envelope["content"].(string); ok {
		return text, true
	}
	if result, ok := envelope["result"].(map[string]any); ok {
		if text, ok := result["content"].(string); ok {
			return text, true
		}
	}
	if text, ok := envelope["text"].(string); ok {
		return text, true
	}
	return "", false
}

func stringField(object map[string]any, key string) string {
	value, _ := object[key].(string)
	return strings.TrimSpace(value)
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
	if at := strings.Index(text, marker); at >= 0 {
		return at + len(marker)
	}
	return -1
}

func lastIndex(text, marker string) int {
	return strings.LastIndex(text, marker)
}

func newJobID() (string, error) {
	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf[:]), nil
}

func (g *AgentGateway) For(athlete, operation string) execution.Inferer {
	return func(ctx context.Context, request cache.Request) (map[string]any, error) {
		return g.Send(ctx, athlete, request.PromptID, request.Variables)
	}
}
