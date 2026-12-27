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
	"strconv"
	"strings"
	"time"

	"powerlifting/liftprofiles/internal/cache"
	"powerlifting/liftprofiles/internal/execution"
)

const (
	domain              = "lift_profiles"
	defaultBaseURL        = "http://lobechat.powerlifting.svc.cluster.local:3210"
	defaultWebhookOwnerID = "nolift-portal"
	defaultTimeout        = 15 * time.Minute
	defaultPollInterval = 2 * time.Second
	maxResponseBodySize = 4 << 20
	maxInboundIDLen     = 255
	maxInboundTextLen   = 32000
	headerSignature     = "X-LobeHub-Signature"
	headerTimestamp     = "X-LobeHub-Timestamp"
)

var (
	ErrNoToolCall      = errors.New("promptgate: the agent returned no structured output")
	ErrWebhookDisabled = errors.New("promptgate: lobehub custom webhook is not configured")
	ErrRunTimedOut     = errors.New("promptgate: lobehub lift_profiles run timed out")
)

type Config struct {
	BaseURL       string
	BotID          string
	WebhookSecret  string
	WebhookOwnerID string
	AgentID        string
	HTTPClient    *http.Client
	Timeout       time.Duration
	PollInterval  time.Duration
	Now           func() time.Time
}

type AgentGateway struct {
	baseURL      string
	botID        string
	secret       string
	ownerID      string
	agentID      string
	httpClient   *http.Client
	timeout      time.Duration
	pollInterval time.Duration
	now          func() time.Time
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
		agentID:      strings.TrimSpace(cfg.AgentID),
		httpClient:   client,
		timeout:      timeout,
		pollInterval: pollInterval,
		now:          now,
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
	pollInterval := defaultPollInterval
	if raw := strings.TrimSpace(getenv("LOBEHUB_POLL_INTERVAL_MS")); raw != "" {
		if ms, err := strconv.Atoi(raw); err == nil && ms > 0 {
			pollInterval = time.Duration(ms) * time.Millisecond
		}
	}
	return NewAgentGateway(Config{
		BaseURL:       getenv("LOBEHUB_BASE_URL"),
		BotID:          getenv("LOBEHUB_BOT_ID"),
		WebhookSecret:  getenv("LOBEHUB_WEBHOOK_SECRET"),
		WebhookOwnerID: getenv("LOBEHUB_WEBHOOK_OWNER_ID"),
		AgentID:        getenv("LOBEHUB_AGENT_ID"),
		Timeout:       timeout,
		PollInterval:  pollInterval,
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
	jobID, err := newJobID()
	if err != nil {
		return nil, fmt.Errorf("promptgate: generate job id: %w", err)
	}
	conversationID := boundedConversationID(fmt.Sprintf("domain:%s:%s:%s:%s", domain, subject, promptID, jobID), jobID)
	messageID := truncateRunes(jobID, maxInboundIDLen)
	userID := truncateRunes(subject, maxInboundIDLen)
	body, err := json.Marshal(map[string]any{
		"type": "message",
		"message": map[string]any{
			"id":             messageID,
			"conversationId": conversationID,
			"isDirect":       true,
			"text":           truncateRunes(string(promptJSON), maxInboundTextLen),
			"user": map[string]any{
				"id":   truncateRunes(g.ownerID, maxInboundIDLen),
				"name": userID,
			},
		},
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
	output, shouldPoll, err := decodeWebhookResponse(rawResp)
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
		signature, timestamp := SignWebhook([]byte(pathname+search), g.secret, g.now())
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return "", fmt.Errorf("promptgate: build poll request: %w", err)
		}
		req.Header.Set(headerSignature, signature)
		req.Header.Set(headerTimestamp, timestamp)
		resp, err := g.httpClient.Do(req)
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
		rawResp, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseBodySize))
		_ = resp.Body.Close()
		if readErr != nil {
			return "", fmt.Errorf("promptgate: read poll response: %w", readErr)
		}
		if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
			return "", fmt.Errorf("promptgate: poll messages returned HTTP %d", resp.StatusCode)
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
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return "", fmt.Errorf("promptgate: poll messages returned HTTP %d: %s", resp.StatusCode, summarizeError(rawResp))
		}

		var parsed any
		if err := json.Unmarshal(rawResp, &parsed); err == nil {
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

func decodeWebhookResponse(raw []byte) (map[string]any, bool, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return nil, false, ErrNoToolCall
	}
	var object map[string]any
	if err := json.Unmarshal([]byte(trimmed), &object); err != nil {
		return nil, false, fmt.Errorf("promptgate: webhook response is not JSON: %w", err)
	}
	status := strings.ToLower(strings.TrimSpace(stringField(object, "status")))
	switch status {
	case "failed", "error", "errored", "cancelled", "canceled", "aborted", "uncertain":
		return nil, false, fmt.Errorf("promptgate: %s", extractFailureMessage(object, status))
	}
	if msg := extractErrorField(object); msg != "" {
		return nil, false, fmt.Errorf("promptgate: %s", msg)
	}
	if reply, ok := object["reply"].(string); ok {
		if isEllipsisPlaceholder(reply) {
			return nil, true, nil
		}
		out, err := decodeOutput(reply)
		return out, false, err
	}
	if content, ok := object["content"].(string); ok {
		if isEllipsisPlaceholder(content) {
			return nil, true, nil
		}
		out, err := decodeOutput(content)
		return out, false, err
	}
	if text, ok := object["text"].(string); ok {
		if isEllipsisPlaceholder(text) {
			return nil, true, nil
		}
		out, err := decodeOutput(text)
		return out, false, err
	}
	if result, exists := object["result"]; exists && result != nil {
		switch typed := result.(type) {
		case string:
			out, err := decodeOutput(typed)
			return out, false, err
		case map[string]any:
			if content, ok := typed["content"].(string); ok {
				out, err := decodeOutput(content)
				return out, false, err
			}
			if reply, ok := typed["reply"].(string); ok {
				out, err := decodeOutput(reply)
				return out, false, err
			}
			if text, ok := typed["text"].(string); ok {
				out, err := decodeOutput(text)
				return out, false, err
			}
			if len(typed) == 0 {
				return nil, false, ErrNoToolCall
			}
			return typed, false, nil
		}
	}
	if len(object) == 0 {
		return nil, false, ErrNoToolCall
	}
	if isPendingStatus(status) || isAckOnly(object) {
		return nil, true, nil
	}
	return object, false, nil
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
	status := strings.ToLower(strings.TrimSpace(stringField(candidate, "status")))
	errText := extractErrorField(candidate)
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
	role := strings.ToLower(strings.TrimSpace(stringField(msg, "role")))
	sender := strings.ToLower(strings.TrimSpace(stringField(msg, "sender")))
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
	case "queued", "starting", "running", "working", "pending", "accepted", "in_progress":
		return true
	default:
		return false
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
