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
	domain              = "glossary"
	defaultBaseURL        = "http://lobechat.powerlifting.svc.cluster.local:3210"
	defaultWebhookOwnerID = "nolift-portal"
	defaultTimeout        = 2 * time.Minute
	defaultPollInterval = 2 * time.Second
	maxResponseBytes    = 10 << 20
	maxInboundIDLen     = 255
	maxInboundTextLen   = 32000
	headerSignature     = "X-LobeHub-Signature"
	headerTimestamp     = "X-LobeHub-Timestamp"
)

var (
	ErrNoToolCall    = errors.New("promptgate: the agent returned no structured output")
	ErrNotConfigured = errors.New("promptgate: LobeHub Custom Webhook is not configured")
	ErrRunTimedOut   = errors.New("promptgate: lobehub glossary run timed out")
)

type Config struct {
	BaseURL       string
	BotID          string
	WebhookSecret  string
	WebhookOwnerID string
	HTTPClient     *http.Client
	Timeout       time.Duration
	PollInterval  time.Duration
	Now           func() time.Time
}

func ConfigFromEnv() Config {
	baseURL := strings.TrimSpace(os.Getenv("LOBEHUB_BASE_URL"))
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	pollInterval := defaultPollInterval
	if raw := strings.TrimSpace(os.Getenv("LOBEHUB_POLL_INTERVAL_MS")); raw != "" {
		if ms, err := strconv.Atoi(raw); err == nil && ms > 0 {
			pollInterval = time.Duration(ms) * time.Millisecond
		}
	}
	return Config{
		BaseURL:       strings.TrimRight(baseURL, "/"),
		BotID:          strings.TrimSpace(os.Getenv("LOBEHUB_BOT_ID")),
		WebhookSecret:  strings.TrimSpace(os.Getenv("LOBEHUB_WEBHOOK_SECRET")),
		WebhookOwnerID: strings.TrimSpace(os.Getenv("LOBEHUB_WEBHOOK_OWNER_ID")),
		PollInterval:   pollInterval,
	}
}

type AgentGateway struct {
	baseURL      string
	botID        string
	secret       string
	ownerID      string
	client       *http.Client
	timeout      time.Duration
	pollInterval time.Duration
	now          func() time.Time
}

func NewAgentGateway(cfg Config) *AgentGateway {
	baseURL := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = defaultTimeout
	}
	pollInterval := cfg.PollInterval
	if pollInterval <= 0 {
		pollInterval = defaultPollInterval
	}
	client := cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: timeout}
	}
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	ownerID := strings.TrimSpace(cfg.WebhookOwnerID)
	if ownerID == "" {
		ownerID = defaultWebhookOwnerID
	}
	return &AgentGateway{
		baseURL:      baseURL,
		botID:        strings.TrimSpace(cfg.BotID),
		secret:       strings.TrimSpace(cfg.WebhookSecret),
		ownerID:      ownerID,
		client:       client,
		timeout:      timeout,
		pollInterval: pollInterval,
		now:          now,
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
	subject := strings.TrimSpace(athlete)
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
	conversationID := boundedConversationID(fmt.Sprintf("domain:%s:%s:%s:%s", domain, subject, promptID, jobID), jobID)
	messageID := truncateRunes(jobID, maxInboundIDLen)
	userID := truncateRunes(subject, maxInboundIDLen)
	rawBody, err := json.Marshal(map[string]any{
		"type": "message",
		"message": map[string]any{
			"id":             messageID,
			"conversationId": conversationID,
			"isDirect":       true,
			"text":           truncateRunes(string(textBytes), maxInboundTextLen),
			"user": map[string]any{
				"id":   truncateRunes(g.ownerID, maxInboundIDLen),
				"name": userID,
			},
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
	output, shouldPoll, err := parseWebhookResponse(body)
	if err != nil {
		return nil, err
	}
	if !shouldPoll {
		return output, nil
	}
	reply, err := g.pollMessages(reqCtx, conversationID, messageID)
	if err != nil {
		return nil, err
	}
	return decodeOutput(reply)
}

func (g *AgentGateway) pollMessages(ctx context.Context, conversationID, sentMessageID string) (string, error) {
	deadline := g.now().Add(g.timeout)
	pathname := "/api/agent/webhooks/custom/" + url.PathEscape(g.botID) + "/messages"
	search := "?conversationId=" + url.QueryEscape(conversationID) + "&isDirect=true"
	endpoint := g.baseURL + pathname + search
	for {
		signature, timestamp := Sign([]byte(pathname+search), g.secret, g.now().Unix())
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return "", fmt.Errorf("promptgate: build poll request: %w", err)
		}
		req.Header.Set(headerSignature, signature)
		req.Header.Set(headerTimestamp, timestamp)

		resp, err := g.client.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return "", ErrRunTimedOut
			}
			if !g.now().Before(deadline) {
				return "", ErrRunTimedOut
			}
			if waitErr := g.waitPoll(ctx); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		respBody, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
		_ = resp.Body.Close()
		if readErr != nil {
			return "", fmt.Errorf("promptgate: read poll response: %w", readErr)
		}
		if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
			return "", fmt.Errorf("promptgate: poll messages rejected (%d)", resp.StatusCode)
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= http.StatusInternalServerError {
			if !g.now().Before(deadline) {
				return "", ErrRunTimedOut
			}
			if waitErr := g.waitPoll(ctx); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
			return "", fmt.Errorf("promptgate: poll messages failed (%d)", resp.StatusCode)
		}

		var parsed any
		if err := json.Unmarshal(respBody, &parsed); err == nil {
			if reply, done, pollErr := extractAssistantReply(parsed, sentMessageID); pollErr != nil {
				return "", pollErr
			} else if done {
				return reply, nil
			}
		}

		if !g.now().Before(deadline) {
			return "", ErrRunTimedOut
		}
		if waitErr := g.waitPoll(ctx); waitErr != nil {
			return "", waitErr
		}
	}
}

func (g *AgentGateway) waitPoll(ctx context.Context) error {
	timer := time.NewTimer(g.pollInterval)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ErrRunTimedOut
	}
}

func parseWebhookResponse(body []byte) (map[string]any, bool, error) {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return nil, false, ErrNoToolCall
	}
	var envelope map[string]any
	if err := json.Unmarshal([]byte(trimmed), &envelope); err != nil {
		return nil, false, fmt.Errorf("promptgate: webhook response is not JSON: %w", err)
	}
	status := strings.ToLower(stringField(envelope, "status"))
	if errMsg := extractError(envelope["error"]); errMsg != "" {
		return nil, false, fmt.Errorf("promptgate: %s", errMsg)
	}
	if isFailureStatus(status) {
		return nil, false, fmt.Errorf("promptgate: %s", status)
	}
	if text, found := extractReplyText(envelope); found && !isEllipsisPlaceholder(text) {
		output, err := decodeOutput(text)
		return output, false, err
	}
	if text, found := extractReplyText(envelope); found && isEllipsisPlaceholder(text) {
		return nil, true, nil
	}
	if result, ok := envelope["result"].(map[string]any); ok && len(result) > 0 && !isPendingStatus(status) {
		return result, false, nil
	}
	if isSuccessStatus(status) {
		return nil, false, ErrNoToolCall
	}
	if isPendingStatus(status) || isAckOnly(envelope) {
		return nil, true, nil
	}
	return nil, false, ErrNoToolCall
}

func isAckOnly(object map[string]any) bool {
	for key := range object {
		switch key {
		case "ok", "status", "threadId", "thread_id", "conversationId", "conversation_id", "jobId", "job_id", "messageId", "message_id":
		default:
			return false
		}
	}
	return true
}

func extractAssistantReply(body any, sentMessageID string) (string, bool, error) {
	messages := extractMessages(body)
	var candidate map[string]any
	for i := len(messages) - 1; i >= 0; i-- {
		msg := messages[i]
		msgID := firstNonEmpty(stringField(msg, "id"), stringField(msg, "messageId"), stringField(msg, "message_id"))
		if sentMessageID != "" && msgID == sentMessageID {
			continue
		}
		if !isAssistantMessage(msg) {
			continue
		}
		candidate = msg
		break
	}
	if candidate == nil {
		return "", false, nil
	}
	status := strings.ToLower(stringField(candidate, "status"))
	errText := extractError(candidate["error"])
	if isFailureStatus(status) || (errText != "" && !isPendingStatus(status)) {
		return "", false, fmt.Errorf("promptgate: %s", firstNonEmpty(errText, status))
	}
	if isPendingStatus(status) {
		return "", false, nil
	}
	text := extractText(candidate["text"])
	if text == "" {
		text = extractText(candidate["content"])
	}
	if isPlaceholderText(text) {
		if strings.TrimSpace(text) == "" && isSuccessStatus(status) {
			return "", true, nil
		}
		return "", false, nil
	}
	return text, true, nil
}

func isPlaceholderText(text string) bool {
	trimmed := strings.TrimSpace(text)
	return trimmed == "" || trimmed == "..."
}

func isEllipsisPlaceholder(text string) bool {
	return strings.TrimSpace(text) == "..."
}

func isAssistantMessage(msg map[string]any) bool {
	if isBot, ok := msg["isBot"].(bool); ok && isBot {
		return true
	}
	role := strings.ToLower(stringField(msg, "role"))
	sender := strings.ToLower(stringField(msg, "sender"))
	if role == "user" || sender == "user" {
		return false
	}
	switch role {
	case "assistant", "agent", "model", "bot":
		return true
	}
	switch sender {
	case "assistant", "agent", "model", "bot":
		return true
	}
	return false
}

func extractMessages(body any) []map[string]any {
	if list, ok := body.([]any); ok {
		return filterMaps(list)
	}
	root, ok := body.(map[string]any)
	if !ok {
		return nil
	}
	nested, _ := root["data"].(map[string]any)
	for _, candidate := range []any{
		root["messages"],
		root["items"],
		mapValue(nested, "messages"),
		mapValue(nested, "items"),
		root["data"],
	} {
		if list, ok := candidate.([]any); ok {
			return filterMaps(list)
		}
	}
	return nil
}

func filterMaps(items []any) []map[string]any {
	out := make([]map[string]any, 0, len(items))
	for _, item := range items {
		if m, ok := item.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

func mapValue(obj map[string]any, key string) any {
	if obj == nil {
		return nil
	}
	return obj[key]
}

func isSuccessStatus(status string) bool {
	switch status {
	case "succeeded", "completed", "done", "ok":
		return true
	default:
		return false
	}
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
	case "queued", "starting", "running", "pending", "working", "accepted", "in_progress":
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

func extractText(value any) string {
	if text, ok := value.(string); ok {
		return text
	}
	list, ok := value.([]any)
	if !ok {
		return ""
	}
	var parts []string
	for _, item := range list {
		if text, ok := item.(string); ok && text != "" {
			parts = append(parts, text)
		} else if obj, ok := item.(map[string]any); ok {
			if text, ok := obj["text"].(string); ok && text != "" {
				parts = append(parts, text)
			}
		}
	}
	return strings.Join(parts, "\n")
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

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func boundedConversationID(raw, suffix string) string {
	if len([]rune(raw)) <= maxInboundIDLen {
		return raw
	}
	tail := ":" + suffix
	keep := maxInboundIDLen - len([]rune(tail))
	if keep <= 0 {
		return truncateRunes(suffix, maxInboundIDLen)
	}
	return truncateRunes(raw, keep) + tail
}

func truncateRunes(value string, max int) string {
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[:max])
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
