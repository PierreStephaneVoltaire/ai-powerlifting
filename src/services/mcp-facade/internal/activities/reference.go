package activities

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
	"regexp"
	"strconv"
	"strings"
	"time"

	"powerlifting/mcp-facade/internal/s3vectors"
)

const (
	referenceLimit         = 5
	defaultLobeHubBaseURL  = "http://lobechat.powerlifting.svc.cluster.local:3210"
	defaultWebhookOwnerID  = "nolift-portal"
	defaultRequestTimeout  = 30 * time.Second
	defaultRunTimeout      = 2 * time.Minute
	defaultPollInterval    = 2 * time.Second
	maxWebhookResponseSize = 8 << 20
	maxInboundIDLen        = 255
	maxInboundTextLen      = 32000
	headerSignature        = "X-LobeHub-Signature"
	headerTimestamp        = "X-LobeHub-Timestamp"
)

var (
	words                 = regexp.MustCompile(`[\p{L}\p{N}]+`)
	errWebhookUnavailable = errors.New("reference reader webhook unavailable")
	errWebhookTimedOut    = errors.New("reference reader webhook timed out")
)

type ReferenceSearcher interface {
	Query(ctx context.Context, vector []float32, filter map[string]any, topK int) ([]s3vectors.Hit, error)
}

func (d *Deps) ReferenceLookup(ctx context.Context, in ReferenceLookupInput) (output ReferenceLookupOutput, err error) {
	stage := "configuration"
	defer func() {
		if d.Log != nil {
			d.Log.Info("reference lookup", "collection", in.Collection, "coverage", output.Coverage, "failed", output.Failed, "stage", stage)
		}
	}()
	query := strings.TrimSpace(in.Query)
	if query == "" || d.LLM == nil || d.Vectors == nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: d.LLM == nil || d.Vectors == nil}, nil
	}
	stage = "embed"
	embedModel := strings.TrimSpace(d.Config.ReferenceEmbedModel)
	if embedModel == "" {
		embedModel = "pl-embed"
	}
	vector, err := d.LLM.EmbedPrivate(ctx, embedModel, strings.TrimSpace(in.Context+"\n"+query))
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	stage = "search"
	clauses := []any{map[string]any{"scope": in.Scope}}
	if in.Collection != "" {
		clauses = append(clauses, map[string]any{"collection": in.Collection})
	}
	if epoch := effectiveEpoch(in.EffectiveDate); epoch > 0 {
		clauses = append(clauses, map[string]any{"effective_date_epoch": map[string]any{"$lte": epoch}})
	}
	var filter map[string]any
	if len(clauses) == 1 {
		filter = clauses[0].(map[string]any)
	} else {
		filter = map[string]any{"$and": clauses}
	}
	hits, err := d.Vectors.Query(ctx, vector, filter, referenceLimit)
	if err != nil || len(hits) == 0 {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: err != nil}, nil
	}
	var passages strings.Builder
	for i, hit := range hits {
		passages.WriteString("[passage ")
		passages.WriteString(strconv.Itoa(i + 1))
		passages.WriteString("] ")
		if hit.Edition != "" {
			passages.WriteString("Edition: " + hit.Edition + "; ")
		}
		if hit.EffectiveAt != "" {
			passages.WriteString("Effective date: " + hit.EffectiveAt + "; ")
		}
		passages.WriteString(hit.Text)
		passages.WriteByte('\n')
	}
	stage = "reader"
	messages, err := withEmbeddedInstruction("reference-reader", nil, map[string]any{
		"query":    query,
		"context":  in.Context,
		"passages": passages.String(),
	})
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	var promptParts []string
	for _, msg := range messages {
		if strings.TrimSpace(msg.Content) != "" {
			promptParts = append(promptParts, msg.Content)
		}
	}
	promptParts = append(promptParts, `Return ONLY strict JSON matching {"coverage":"full"|"partial"|"none","finding":"...","gap":"..."}.`)
	promptText := strings.Join(promptParts, "\n\n")

	release, err := d.acquire(ctx)
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	reply, err := d.callReferenceWebhook(ctx, promptText)
	release()
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	stage = "reader_json"
	var result struct {
		Coverage string `json:"coverage"`
		Finding  string `json:"finding"`
		Gap      string `json:"gap"`
	}
	if json.Unmarshal([]byte(strings.TrimSpace(trimFence(reply))), &result) != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	finding, gap := strings.TrimSpace(result.Finding), strings.TrimSpace(result.Gap)
	coverage := strings.ToLower(strings.TrimSpace(result.Coverage))
	stage = "reader_coverage"
	if !validReferenceCoverage(coverage) || (coverage == "none") != (finding == "") {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	if coverage == "full" && gap != "" {
		coverage = "partial"
	}
	stage = "reader_recitation"
	if containsPassageRecitation(finding, hits) || containsPassageRecitation(gap, hits) {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	if coverage == "none" && gap == "" {
		gap = query
	}
	stage = "complete"
	return ReferenceLookupOutput{Scope: in.Scope, Coverage: coverage, Finding: finding, Gap: gap}, nil
}

func (d *Deps) callReferenceWebhook(ctx context.Context, text string) (string, error) {
	baseURL := firstNonEmpty(d.Config.LobeHubBaseURL, os.Getenv("LOBEHUB_BASE_URL"), defaultLobeHubBaseURL)
	baseURL = strings.TrimRight(baseURL, "/")
	botID := firstNonEmpty(d.Config.LobeHubBotID, os.Getenv("LOBEHUB_BOT_ID"))
	secret := firstNonEmpty(d.Config.LobeHubSecret, os.Getenv("LOBEHUB_WEBHOOK_SECRET"))
	ownerID := firstNonEmpty(d.Config.LobeHubOwnerID, os.Getenv("LOBEHUB_WEBHOOK_OWNER_ID"), defaultWebhookOwnerID)
	if baseURL == "" || botID == "" || secret == "" {
		return "", errWebhookUnavailable
	}
	httpClient := d.Config.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{}
	}
	nowFn := d.Config.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	reqTimeout := d.Config.RequestTimeout
	if reqTimeout <= 0 {
		reqTimeout = defaultRequestTimeout
	}
	runTimeout := d.Config.RunTimeout
	if runTimeout <= 0 {
		runTimeout = defaultRunTimeout
	}
	pollInterval := d.Config.PollInterval
	if pollInterval <= 0 {
		pollInterval = defaultPollInterval
	}

	jobID := newReferenceJobID()
	conversationID := truncateRunes(fmt.Sprintf("powerlifting:system:domain:reference:%s", jobID), maxInboundIDLen)
	messageID := truncateRunes(jobID, maxInboundIDLen)
	payload := map[string]any{
		"type": "message",
		"message": map[string]any{
			"id":             messageID,
			"conversationId": conversationID,
			"isDirect":       true,
			"text":           truncateRunes(text, maxInboundTextLen),
			"user": map[string]any{
				"id":   truncateRunes(ownerID, maxInboundIDLen),
				"name": "pl-mcp-facade",
			},
		},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	sig, ts := signWebhook(raw, secret, nowFn().Unix())
	endpoint := baseURL + "/api/agent/webhooks/custom/" + url.PathEscape(botID)
	statusCode, respBody, err := doWebhookRequest(ctx, httpClient, reqTimeout, http.MethodPost, endpoint, raw, map[string]string{
		headerSignature: sig,
		headerTimestamp: ts,
	})
	if err != nil || statusCode < 200 || statusCode >= 300 {
		return "", errWebhookUnavailable
	}
	var parsed any
	if len(bytes.TrimSpace(respBody)) > 0 {
		if err := json.Unmarshal(respBody, &parsed); err != nil {
			parsed = map[string]any{"error": string(respBody)}
		}
	}
	outcome := parseWebhookOutcome(parsed)
	if isFailureStatus(outcome.status) || (outcome.errText != "" && outcome.text == "" && !isPendingStatus(outcome.status)) {
		return "", errWebhookUnavailable
	}
	if statusCode != http.StatusAccepted && isSuccessStatus(outcome.status) && !isPlaceholderText(outcome.text) {
		return outcome.text, nil
	}
	if statusCode != http.StatusAccepted && outcome.status == "" && outcome.text != "" && !isPlaceholderText(outcome.text) {
		return outcome.text, nil
	}
	deadline := nowFn().Add(runTimeout)
	pathname := "/api/agent/webhooks/custom/" + url.PathEscape(botID) + "/messages"
	search := "?conversationId=" + url.QueryEscape(conversationID) + "&isDirect=true"
	pollEndpoint := baseURL + pathname + search
	for {
		pollSig, pollTS := signWebhook([]byte(pathname+search), secret, nowFn().Unix())
		code, body, pollErr := doWebhookRequest(ctx, httpClient, reqTimeout, http.MethodGet, pollEndpoint, nil, map[string]string{
			headerSignature: pollSig,
			headerTimestamp: pollTS,
		})
		if pollErr != nil {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			if !nowFn().Before(deadline) {
				return "", errWebhookTimedOut
			}
			if waitErr := waitPoll(ctx, pollInterval); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		if code == http.StatusUnauthorized || code == http.StatusForbidden {
			return "", errWebhookUnavailable
		}
		if code == http.StatusTooManyRequests || code >= 500 {
			if !nowFn().Before(deadline) {
				return "", errWebhookTimedOut
			}
			if waitErr := waitPoll(ctx, pollInterval); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		if code < 200 || code >= 300 {
			return "", errWebhookUnavailable
		}
		var pollParsed any
		if json.Unmarshal(body, &pollParsed) == nil {
			if reply, done, replyErr := extractAssistantReply(pollParsed, messageID); replyErr != nil {
				return "", replyErr
			} else if done {
				return reply, nil
			}
		}
		if !nowFn().Before(deadline) {
			return "", errWebhookTimedOut
		}
		if waitErr := waitPoll(ctx, pollInterval); waitErr != nil {
			return "", waitErr
		}
	}
}

func doWebhookRequest(ctx context.Context, client *http.Client, timeout time.Duration, method, endpoint string, body []byte, headers map[string]string) (int, []byte, error) {
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(reqCtx, method, endpoint, reader)
	if err != nil {
		return 0, nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxWebhookResponseSize+1))
	if err != nil {
		return 0, nil, err
	}
	if len(data) > maxWebhookResponseSize {
		return 0, nil, errWebhookUnavailable
	}
	return resp.StatusCode, data, nil
}

func waitPoll(ctx context.Context, interval time.Duration) error {
	timer := time.NewTimer(interval)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func signWebhook(rawBody []byte, secret string, timestampSeconds int64) (string, string) {
	timestamp := strconv.FormatInt(timestampSeconds, 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	return "v1=" + hex.EncodeToString(mac.Sum(nil)), timestamp
}

type webhookOutcome struct {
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
	return webhookOutcome{
		status:  strings.ToLower(firstNonEmpty(asString(root["status"]), asString(mapValue(data, "status")))),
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
}

func extractAssistantReply(body any, sentMessageID string) (string, bool, error) {
	messages := extractMessages(body)
	var candidate map[string]any
	for i := len(messages) - 1; i >= 0; i-- {
		msg := messages[i]
		msgID := firstNonEmpty(asString(msg["id"]), asString(msg["messageId"]), asString(msg["message_id"]))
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
	status := strings.ToLower(asString(candidate["status"]))
	errText := extractError(candidate["error"])
	if isFailureStatus(status) || (errText != "" && !isPendingStatus(status)) {
		return "", false, errWebhookUnavailable
	}
	if isPendingStatus(status) {
		return "", false, nil
	}
	text := extractText(candidate["text"])
	if text == "" {
		text = extractText(candidate["content"])
	}
	if isPlaceholderText(text) {
		return "", false, nil
	}
	return text, true, nil
}

func isPlaceholderText(text string) bool {
	trimmed := strings.TrimSpace(text)
	return trimmed == "" || trimmed == "..."
}

func isAssistantMessage(msg map[string]any) bool {
	if isBot, ok := msg["isBot"].(bool); ok && isBot {
		return true
	}
	role := strings.ToLower(asString(msg["role"]))
	sender := strings.ToLower(asString(msg["sender"]))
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

func truncateRunes(value string, max int) string {
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[:max])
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

func newReferenceJobID() string {
	var raw [16]byte
	_, _ = rand.Read(raw[:])
	raw[6] = (raw[6] & 0x0f) | 0x40
	raw[8] = (raw[8] & 0x3f) | 0x80
	encoded := hex.EncodeToString(raw[:])
	return fmt.Sprintf("%s-%s-%s-%s-%s", encoded[0:8], encoded[8:12], encoded[12:16], encoded[16:20], encoded[20:32])
}

func validReferenceCoverage(value string) bool {
	return value == "full" || value == "partial" || value == "none"
}

func containsPassageRecitation(answer string, hits []s3vectors.Hit) bool {
	const verbatimWords = 8
	parts := words.FindAllString(strings.ToLower(answer), -1)
	if len(parts) < verbatimWords {
		return false
	}
	answerWords := " " + strings.Join(parts, " ") + " "
	for _, hit := range hits {
		passageWords := words.FindAllString(strings.ToLower(hit.Text), -1)
		for i := 0; i+verbatimWords <= len(passageWords); i++ {
			if strings.Contains(answerWords, " "+strings.Join(passageWords[i:i+verbatimWords], " ")+" ") {
				return true
			}
		}
	}
	return false
}

func effectiveEpoch(value string) int64 {
	if value == "" {
		return 0
	}
	parsed, err := time.Parse("2006-01-02", value)
	if err != nil {
		return 0
	}
	return parsed.Unix()
}
