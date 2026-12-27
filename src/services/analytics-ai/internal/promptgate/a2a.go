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
)

const (
	analyticsDomain       = "analytics"
	maxResponseBytes      = 8 << 20
	DefaultBaseURL        = "http://lobechat.powerlifting.svc.cluster.local:3210"
	DefaultRequestTimeout = 30 * time.Second
	DefaultRunTimeout     = 15 * time.Minute
	DefaultPollInterval   = 2 * time.Second
)

var (
	ErrNoToolCall       = errors.New("promptgate: the agent returned no structured output")
	ErrNotConfigured    = errors.New("promptgate: lobehub webhook is not configured")
	ErrAsyncUnavailable = errors.New("promptgate: cannot poll async lobehub run without topicId and LOBEHUB_API_KEY")
	ErrUnavailable      = errors.New("promptgate: lobehub webhook is unavailable")
	ErrRunTimedOut      = errors.New("promptgate: lobehub analytics run timed out")
)

type Config struct {
	BaseURL        string
	BotID          string
	WebhookSecret  string
	APIKey         string
	AgentID        string
	RequestTimeout time.Duration
	RunTimeout     time.Duration
	PollInterval   time.Duration
	HTTP           *http.Client
	Now            func() time.Time
}

func ConfigFromEnv() Config {
	return Config{
		BaseURL:        strings.TrimSpace(os.Getenv("LOBEHUB_BASE_URL")),
		BotID:          strings.TrimSpace(os.Getenv("LOBEHUB_BOT_ID")),
		WebhookSecret:  strings.TrimSpace(os.Getenv("LOBEHUB_WEBHOOK_SECRET")),
		APIKey:         strings.TrimSpace(os.Getenv("LOBEHUB_API_KEY")),
		AgentID:        strings.TrimSpace(os.Getenv("LOBEHUB_AGENT_ID")),
		RequestTimeout: envDuration("LOBEHUB_REQUEST_TIMEOUT_MS", time.Millisecond, DefaultRequestTimeout),
		RunTimeout:     envDuration("LOBEHUB_RUN_TIMEOUT_SECONDS", time.Second, DefaultRunTimeout),
		PollInterval:   envDuration("LOBEHUB_POLL_INTERVAL_MS", time.Millisecond, DefaultPollInterval),
	}
}

func envDuration(name string, unit, fallback time.Duration) time.Duration {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return time.Duration(parsed) * unit
}

type AgentGateway struct {
	cfg    Config
	domain string
}

func NewAgentGateway(cfg Config) *AgentGateway {
	if strings.TrimSpace(cfg.BaseURL) == "" {
		cfg.BaseURL = DefaultBaseURL
	}
	cfg.BaseURL = strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	cfg.BotID = strings.TrimSpace(cfg.BotID)
	cfg.WebhookSecret = strings.TrimSpace(cfg.WebhookSecret)
	cfg.APIKey = strings.TrimSpace(cfg.APIKey)
	cfg.AgentID = strings.TrimSpace(cfg.AgentID)
	if cfg.RequestTimeout <= 0 {
		cfg.RequestTimeout = DefaultRequestTimeout
	}
	if cfg.RunTimeout <= 0 {
		cfg.RunTimeout = DefaultRunTimeout
	}
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = DefaultPollInterval
	}
	if cfg.HTTP == nil {
		cfg.HTTP = &http.Client{}
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	return &AgentGateway{cfg: cfg, domain: analyticsDomain}
}

func SignWebhook(rawBody []byte, secret string, timestampSeconds int64) (signature, timestamp string) {
	timestamp = strconv.FormatInt(timestampSeconds, 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	return "v1=" + hex.EncodeToString(mac.Sum(nil)), timestamp
}

func (g AgentGateway) Prompt(ctx context.Context, promptID, payload string, tool map[string]any) (map[string]any, error) {
	if g.cfg.BaseURL == "" || g.cfg.BotID == "" || g.cfg.WebhookSecret == "" {
		return nil, ErrNotConfigured
	}
	scope, _ := ctx.Value(scopeKey{}).(Scope)
	athlete := scope.Athlete
	person := scope.Person
	if person == "" {
		person = athlete
	}
	jobID := newJobID()
	convAthlete := athlete
	if convAthlete == "" {
		convAthlete = "unknown"
	}
	conversationID := fmt.Sprintf("powerlifting:%s:domain:%s:%s", convAthlete, g.domain, jobID)

	var topicID string
	if g.cfg.APIKey != "" {
		created, err := g.createTopic(ctx, promptID, conversationID, jobID, person, athlete)
		if err != nil {
			return nil, err
		}
		topicID = created
	}

	metadata := map[string]any{
		"jobId":          jobID,
		"conversationId": conversationID,
		"athlete":        athlete,
		"person":         person,
		"domain":         g.domain,
		"scope":          g.domain,
		"kind":           "domain",
		"task":           promptID,
		"cache": map[string]any{
			"no-store": scope.Refresh,
			"no-cache": scope.Refresh,
		},
		"oauth": map[string]any{
			"provider": "nolift-mcp",
			"refresh":  true,
		},
	}
	if topicID != "" {
		metadata["topicId"] = topicID
	}
	if g.cfg.AgentID != "" {
		metadata["agentId"] = g.cfg.AgentID
	}

	webhookPayload := map[string]any{
		"event":          "message.created",
		"botId":          g.cfg.BotID,
		"conversationId": conversationID,
		"text":           promptRequest(promptID, payload, tool),
		"metadata":       metadata,
	}
	if topicID != "" {
		webhookPayload["topicId"] = topicID
	}

	statusCode, body, err := g.postWebhook(ctx, webhookPayload)
	if err != nil {
		return nil, err
	}
	if statusCode < 200 || statusCode >= 300 {
		return nil, fmt.Errorf("%w: status %d", ErrUnavailable, statusCode)
	}

	outcome := parseWebhookOutcome(body)
	if outcome.topicID != "" {
		topicID = outcome.topicID
	}
	if isFailureStatus(outcome.status) {
		return nil, fmt.Errorf("promptgate: %s", firstNonEmpty(outcome.errText, outcome.status))
	}
	if outcome.errText != "" && outcome.text == "" && !isPendingStatus(outcome.status) {
		return nil, fmt.Errorf("promptgate: %s", outcome.errText)
	}
	if statusCode != http.StatusAccepted && isSuccessStatus(outcome.status) {
		return decodeOutput(outcome.text)
	}
	if statusCode != http.StatusAccepted && outcome.status == "" && outcome.text != "" {
		return decodeOutput(outcome.text)
	}
	if topicID == "" || g.cfg.APIKey == "" {
		return nil, ErrAsyncUnavailable
	}
	reply, err := g.pollTopic(ctx, topicID, jobID)
	if err != nil {
		return nil, err
	}
	return decodeOutput(reply)
}

func (g AgentGateway) createTopic(ctx context.Context, promptID, conversationID, jobID, person, athlete string) (string, error) {
	body := map[string]any{
		"title": fmt.Sprintf("%s:%s", g.domain, promptID),
		"metadata": map[string]any{
			"conversationId": conversationID,
			"jobId":          jobID,
			"athlete":        athlete,
			"person":         person,
			"domain":         g.domain,
			"scope":          g.domain,
			"task":           promptID,
		},
	}
	if g.cfg.AgentID != "" {
		body["agentId"] = g.cfg.AgentID
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return "", err
	}
	statusCode, respBody, err := g.doRequest(ctx, http.MethodPost, g.cfg.BaseURL+"/api/v1/topics", raw, map[string]string{
		"Authorization": "Bearer " + g.cfg.APIKey,
	})
	if err != nil {
		return "", fmt.Errorf("%w: create topic: %v", ErrUnavailable, err)
	}
	if statusCode < 200 || statusCode >= 300 {
		return "", fmt.Errorf("%w: create topic status %d", ErrUnavailable, statusCode)
	}
	var parsed any
	if err := json.Unmarshal(respBody, &parsed); err != nil {
		return "", fmt.Errorf("%w: invalid topic response", ErrUnavailable)
	}
	topicID := extractTopicID(parsed)
	if topicID == "" {
		return "", fmt.Errorf("%w: topic response missing id", ErrUnavailable)
	}
	return topicID, nil
}

func (g AgentGateway) postWebhook(ctx context.Context, payload map[string]any) (int, any, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return 0, nil, err
	}
	signature, timestamp := SignWebhook(raw, g.cfg.WebhookSecret, g.cfg.Now().Unix())
	endpoint := g.cfg.BaseURL + "/api/agent/webhooks/custom/" + url.PathEscape(g.cfg.BotID)
	statusCode, respBody, err := g.doRequest(ctx, http.MethodPost, endpoint, raw, map[string]string{
		"X-LobeHub-Signature": signature,
		"X-LobeHub-Timestamp": timestamp,
	})
	if err != nil {
		return 0, nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	var parsed any
	if len(bytes.TrimSpace(respBody)) > 0 {
		if err := json.Unmarshal(respBody, &parsed); err != nil {
			parsed = map[string]any{"error": string(respBody)}
		}
	}
	return statusCode, parsed, nil
}

func (g AgentGateway) pollTopic(ctx context.Context, topicID, jobID string) (string, error) {
	deadline := g.cfg.Now().Add(g.cfg.RunTimeout)
	endpoint := g.cfg.BaseURL + "/api/v1/topics/" + url.PathEscape(topicID) + "/messages"
	headers := map[string]string{"Authorization": "Bearer " + g.cfg.APIKey}
	for {
		statusCode, respBody, err := g.doRequest(ctx, http.MethodGet, endpoint, nil, headers)
		if err != nil {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			if !g.cfg.Now().Before(deadline) {
				return "", ErrRunTimedOut
			}
			if waitErr := g.waitPoll(ctx); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		if statusCode == http.StatusUnauthorized || statusCode == http.StatusForbidden {
			return "", fmt.Errorf("%w: poll messages status %d", ErrUnavailable, statusCode)
		}
		if statusCode == http.StatusTooManyRequests || statusCode >= 500 {
			if !g.cfg.Now().Before(deadline) {
				return "", ErrRunTimedOut
			}
			if waitErr := g.waitPoll(ctx); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		if statusCode < 200 || statusCode >= 300 {
			return "", fmt.Errorf("%w: poll messages status %d", ErrUnavailable, statusCode)
		}

		var parsed any
		if err := json.Unmarshal(respBody, &parsed); err == nil {
			if reply, done, pollErr := extractAssistantReply(parsed, jobID); pollErr != nil {
				return "", pollErr
			} else if done {
				return reply, nil
			}
		}

		if !g.cfg.Now().Before(deadline) {
			return "", ErrRunTimedOut
		}
		if waitErr := g.waitPoll(ctx); waitErr != nil {
			return "", waitErr
		}
	}
}

func (g AgentGateway) waitPoll(ctx context.Context) error {
	timer := time.NewTimer(g.cfg.PollInterval)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (g AgentGateway) doRequest(ctx context.Context, method, endpoint string, body []byte, headers map[string]string) (int, []byte, error) {
	reqCtx, cancel := context.WithTimeout(ctx, g.cfg.RequestTimeout)
	defer cancel()
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(reqCtx, method, endpoint, reader)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	resp, err := g.cfg.HTTP.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil {
		return 0, nil, err
	}
	if len(data) > maxResponseBytes {
		return 0, nil, fmt.Errorf("response exceeds %d bytes", maxResponseBytes)
	}
	return resp.StatusCode, data, nil
}

type webhookOutcome struct {
	topicID string
	status  string
	text    string
	errText string
}

func parseWebhookOutcome(body any) webhookOutcome {
	root, ok := body.(map[string]any)
	if !ok {
		return webhookOutcome{}
	}
	data := asMap(root["data"])
	resultObj := asMap(root["result"])
	if resultObj == nil && data != nil {
		resultObj = asMap(data["result"])
	}
	outcome := webhookOutcome{
		topicID: extractTopicID(body),
		status:  strings.ToLower(firstNonEmpty(asString(root["status"]), mapString(data, "status"))),
		errText: firstNonEmpty(extractError(root["error"]), extractError(mapValue(data, "error")), extractError(mapValue(resultObj, "error"))),
		text: firstNonEmpty(
			extractText(root["reply"]),
			extractText(root["content"]),
			extractText(root["text"]),
			extractText(mapValue(resultObj, "content")),
			extractText(mapValue(resultObj, "text")),
			extractText(mapValue(resultObj, "reply")),
			extractText(mapValue(data, "reply")),
			extractText(mapValue(data, "content")),
			extractText(mapValue(data, "text")),
		),
	}
	if outcome.text == "" && resultObj != nil && len(resultObj) > 0 {
		if _, hasContent := resultObj["content"]; !hasContent {
			if _, hasErr := resultObj["error"]; !hasErr {
				if encoded, err := json.Marshal(resultObj); err == nil {
					outcome.text = string(encoded)
				}
			}
		}
	}
	return outcome
}

func extractAssistantReply(body any, jobID string) (string, bool, error) {
	messages := extractMessages(body)
	var candidate map[string]any
	for i := len(messages) - 1; i >= 0; i-- {
		msg := messages[i]
		role := strings.ToLower(asString(msg["role"]))
		if role != "assistant" && role != "agent" && role != "model" {
			continue
		}
		meta := asMap(msg["metadata"])
		msgJobID := firstNonEmpty(asString(msg["jobId"]), asString(msg["job_id"]), mapString(meta, "jobId"), mapString(meta, "job_id"))
		if jobID != "" && msgJobID == jobID {
			candidate = msg
			break
		}
		if candidate == nil && (jobID == "" || msgJobID == "") {
			candidate = msg
		}
	}
	if candidate == nil {
		return "", false, nil
	}
	status := strings.ToLower(asString(candidate["status"]))
	errText := extractError(candidate["error"])
	if isFailureStatus(status) || (errText != "" && !isPendingStatus(status)) {
		return "", false, fmt.Errorf("promptgate: %s", firstNonEmpty(errText, status))
	}
	if isPendingStatus(status) {
		return "", false, nil
	}
	text := extractText(candidate["content"])
	if text == "" {
		text = extractText(candidate["text"])
	}
	if strings.TrimSpace(text) == "" {
		if isSuccessStatus(status) {
			return "", true, nil
		}
		return "", false, nil
	}
	return text, true, nil
}

func extractMessages(body any) []map[string]any {
	if list, ok := body.([]any); ok {
		return filterMaps(list)
	}
	root := asMap(body)
	if root == nil {
		return nil
	}
	nested := asMap(root["data"])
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
		if m := asMap(item); m != nil {
			out = append(out, m)
		}
	}
	return out
}

func extractTopicID(body any) string {
	root := asMap(body)
	if root == nil {
		return ""
	}
	nested := asMap(root["data"])
	topic := asMap(root["topic"])
	return firstNonEmpty(
		asString(root["topicId"]),
		asString(root["topic_id"]),
		asString(root["id"]),
		mapString(nested, "topicId"),
		mapString(nested, "topic_id"),
		mapString(nested, "id"),
		mapString(topic, "id"),
	)
}

func extractError(value any) string {
	if text := asString(value); text != "" {
		return text
	}
	if obj := asMap(value); obj != nil {
		return firstNonEmpty(asString(obj["message"]), asString(obj["error"]))
	}
	return ""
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
		} else if obj := asMap(item); obj != nil {
			if text, ok := obj["text"].(string); ok && text != "" {
				parts = append(parts, text)
			}
		}
	}
	return strings.Join(parts, "\n")
}

func isSuccessStatus(status string) bool {
	switch status {
	case "succeeded", "completed", "done", "ok":
		return true
	}
	return false
}

func isFailureStatus(status string) bool {
	switch status {
	case "failed", "error", "errored", "cancelled", "canceled", "aborted", "uncertain":
		return true
	}
	return false
}

func isPendingStatus(status string) bool {
	switch status {
	case "queued", "starting", "running", "pending", "working", "accepted", "in_progress":
		return true
	}
	return false
}

func asMap(value any) map[string]any {
	obj, _ := value.(map[string]any)
	return obj
}

func mapValue(obj map[string]any, key string) any {
	if obj == nil {
		return nil
	}
	return obj[key]
}

func mapString(obj map[string]any, key string) string {
	if obj == nil {
		return ""
	}
	return asString(obj[key])
}

func asString(value any) string {
	text, ok := value.(string)
	if !ok {
		return ""
	}
	return strings.TrimSpace(text)
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func newJobID() string {
	var raw [16]byte
	_, _ = rand.Read(raw[:])
	raw[6] = (raw[6] & 0x0f) | 0x40
	raw[8] = (raw[8] & 0x3f) | 0x80
	encoded := hex.EncodeToString(raw[:])
	return fmt.Sprintf("%s-%s-%s-%s-%s", encoded[0:8], encoded[8:12], encoded[12:16], encoded[16:20], encoded[20:32])
}

func promptRequest(promptID, payload string, tool map[string]any) string {
	encoded, _ := json.Marshal(map[string]any{
		"task":    promptID,
		"payload": payload,
		"tool":    tool,
	})
	return string(encoded)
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
	start := strings.Index(text, "```json")
	if start >= 0 {
		start += len("```json")
	} else {
		start = strings.Index(text, "```")
		if start < 0 {
			return text
		}
		start += len("```")
	}
	end := strings.LastIndex(text, "```")
	if end <= start {
		return text
	}
	return text[start:end]
}

type scopeKey struct{}

type Scope struct {
	Person  string
	Athlete string
	Refresh bool
}

func WithScope(ctx context.Context, athlete string, refresh bool) context.Context {
	return WithCallerScope(ctx, athlete, athlete, refresh)
}

func WithCallerScope(ctx context.Context, person, athlete string, refresh bool) context.Context {
	if person == "" {
		person = athlete
	}
	return context.WithValue(ctx, scopeKey{}, Scope{Person: person, Athlete: athlete, Refresh: refresh})
}
