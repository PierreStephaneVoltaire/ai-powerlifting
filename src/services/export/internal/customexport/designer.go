package customexport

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
)

const (
	defaultLobeHubBaseURL  = "http://lobechat.powerlifting.svc.cluster.local:3210"
	defaultWebhookOwnerID  = "nolift-portal"
	defaultRequestTimeout  = 30 * time.Second
	defaultRunTimeout      = 15 * time.Minute
	defaultPollInterval    = 2 * time.Second
	maxWebhookResponseSize = 8 << 20
	maxInboundIDLen        = 255
	maxInboundTextLen      = 32000
	headerSignature        = "X-LobeHub-Signature"
	headerTimestamp        = "X-LobeHub-Timestamp"
)

var (
	ErrDesignerNotConfigured = errors.New("customexport: lobehub webhook is not configured")
	ErrDesignerTimedOut      = errors.New("customexport: lobehub webhook run timed out")
)

type DesignerClient struct {
	BaseURL        string
	BotID          string
	WebhookSecret  string
	WebhookOwnerID string
	RequestTimeout time.Duration
	RunTimeout     time.Duration
	PollInterval   time.Duration
	HTTPClient     *http.Client
	Now            func() time.Time
}

func NewDesignerClientFromEnv(getenv func(string) string) *DesignerClient {
	runTimeout := defaultRunTimeout
	if raw := strings.TrimSpace(getenv("LOBEHUB_RUN_TIMEOUT_SECONDS")); raw != "" {
		if secs, err := strconv.Atoi(raw); err == nil && secs > 0 {
			runTimeout = time.Duration(secs) * time.Second
		}
	}
	reqTimeout := defaultRequestTimeout
	if raw := strings.TrimSpace(getenv("LOBEHUB_REQUEST_TIMEOUT_MS")); raw != "" {
		if ms, err := strconv.Atoi(raw); err == nil && ms > 0 {
			reqTimeout = time.Duration(ms) * time.Millisecond
		}
	}
	pollInterval := defaultPollInterval
	if raw := strings.TrimSpace(getenv("LOBEHUB_POLL_INTERVAL_MS")); raw != "" {
		if ms, err := strconv.Atoi(raw); err == nil && ms > 0 {
			pollInterval = time.Duration(ms) * time.Millisecond
		}
	}
	baseURL := strings.TrimRight(strings.TrimSpace(getenv("LOBEHUB_BASE_URL")), "/")
	if baseURL == "" {
		baseURL = defaultLobeHubBaseURL
	}
	return &DesignerClient{
		BaseURL:        baseURL,
		BotID:          strings.TrimSpace(getenv("LOBEHUB_BOT_ID")),
		WebhookSecret:  strings.TrimSpace(getenv("LOBEHUB_WEBHOOK_SECRET")),
		WebhookOwnerID: strings.TrimSpace(getenv("LOBEHUB_WEBHOOK_OWNER_ID")),
		RequestTimeout: reqTimeout,
		RunTimeout:     runTimeout,
		PollInterval:   pollInterval,
	}
}

func (c *DesignerClient) baseURL() string {
	trimmed := strings.TrimRight(strings.TrimSpace(c.BaseURL), "/")
	if trimmed == "" {
		return defaultLobeHubBaseURL
	}
	return trimmed
}

func (c *DesignerClient) ownerID() string {
	trimmed := strings.TrimSpace(c.WebhookOwnerID)
	if trimmed == "" {
		return defaultWebhookOwnerID
	}
	return trimmed
}

func (c *DesignerClient) requestTimeout() time.Duration {
	if c.RequestTimeout > 0 {
		return c.RequestTimeout
	}
	return defaultRequestTimeout
}

func (c *DesignerClient) runTimeout() time.Duration {
	if c.RunTimeout > 0 {
		return c.RunTimeout
	}
	return defaultRunTimeout
}

func (c *DesignerClient) pollInterval() time.Duration {
	if c.PollInterval > 0 {
		return c.PollInterval
	}
	return defaultPollInterval
}

func (c *DesignerClient) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

func (c *DesignerClient) client() *http.Client {
	if c.HTTPClient != nil {
		return c.HTTPClient
	}
	return &http.Client{}
}

type DesignerRequest struct {
	Inspection     *TemplateInspection  `json:"inspection,omitempty"`
	Instructions   string               `json:"instructions,omitempty"`
	Datasets       CustomExportDatasets `json:"datasets,omitempty"`
	ExistingSpec   *CustomExportSpec    `json:"existing_spec,omitempty"`
	RemoteHeaders  []string             `json:"remote_headers,omitempty"`
	RemoteFormulas []string             `json:"remote_formulas,omitempty"`
}

type DecisionVerdict struct {
	Valid      bool              `json:"valid"`
	Confidence string            `json:"confidence"`
	Blockers   []string          `json:"blockers"`
	Warnings   []string          `json:"warnings"`
	Spec       *CustomExportSpec `json:"spec,omitempty"`
}

type reportExportDecisionParams struct {
	Valid      *bool             `json:"valid"`
	Confidence string            `json:"confidence"`
	Blockers   []string          `json:"blockers"`
	Warnings   []string          `json:"warnings"`
	Spec       *CustomExportSpec `json:"spec,omitempty"`
}

func signWebhook(rawBody []byte, secret string, timestampSeconds int64) (string, string) {
	timestamp := strconv.FormatInt(timestampSeconds, 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	return "v1=" + hex.EncodeToString(mac.Sum(nil)), timestamp
}

func (c *DesignerClient) ValidateAndCompile(ctx context.Context, req DesignerRequest) (*DecisionVerdict, error) {
	verdict, err := c.callDesigner(ctx, req, false)
	if err != nil {
		return nil, err
	}
	if verdict.Valid && verdict.Spec != nil {
		if err := ValidateSpec(*verdict.Spec); err != nil {
			verdict.Valid = false
			verdict.Blockers = append(verdict.Blockers, err.Error())
		}
		if req.Inspection != nil {
			overlaps := checkFormulaOverlap(*verdict.Spec, *req.Inspection)
			if len(overlaps) > 0 {
				verdict.Valid = false
				verdict.Blockers = append(verdict.Blockers, overlaps...)
			}
		}
	}
	return verdict, nil
}

func (c *DesignerClient) ReconcileDrift(ctx context.Context, spec *CustomExportSpec, remoteHeaders, remoteFormulas []string) (*DecisionVerdict, error) {
	req := DesignerRequest{
		ExistingSpec:   spec,
		RemoteHeaders:  remoteHeaders,
		RemoteFormulas: remoteFormulas,
	}
	return c.callDesigner(ctx, req, true)
}

func (c *DesignerClient) callDesigner(ctx context.Context, req DesignerRequest, isDrift bool) (*DecisionVerdict, error) {
	botID := strings.TrimSpace(c.BotID)
	secret := strings.TrimSpace(c.WebhookSecret)
	if c.baseURL() == "" || botID == "" || secret == "" {
		return nil, ErrDesignerNotConfigured
	}
	task := "export-design"
	if isDrift {
		task = "export-drift-reconcile"
	}
	jobID := newDesignerJobID()
	conversationID := truncateRunes(fmt.Sprintf("powerlifting:system:domain:export:%s:%s", task, jobID), maxInboundIDLen)
	messageID := truncateRunes(jobID, maxInboundIDLen)
	text := truncateRunes(designerSystemPrompt(isDrift)+"\n\n"+designerUserPrompt(req, isDrift), maxInboundTextLen)
	payload := map[string]any{
		"type": "message",
		"message": map[string]any{
			"id":             messageID,
			"conversationId": conversationID,
			"isDirect":       true,
			"text":           text,
			"user": map[string]any{
				"id":   truncateRunes(c.ownerID(), maxInboundIDLen),
				"name": "pl-export",
			},
		},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("marshal webhook request: %w", err)
	}
	sig, ts := signWebhook(raw, secret, c.now().Unix())
	endpoint := c.baseURL() + "/api/agent/webhooks/custom/" + url.PathEscape(botID)
	statusCode, respBody, err := c.doRequest(ctx, http.MethodPost, endpoint, raw, map[string]string{
		headerSignature: sig,
		headerTimestamp: ts,
	})
	if err != nil {
		return nil, fmt.Errorf("webhook request: %w", err)
	}
	if statusCode < 200 || statusCode >= 300 {
		return nil, fmt.Errorf("designer webhook error: %d %s", statusCode, strings.TrimSpace(string(respBody)))
	}
	var parsed any
	if len(bytes.TrimSpace(respBody)) > 0 {
		if err := json.Unmarshal(respBody, &parsed); err != nil {
			parsed = map[string]any{"error": string(respBody)}
		}
	}
	outcome := parseDesignerOutcome(parsed)
	if isFailureStatus(outcome.status) {
		return nil, fmt.Errorf("designer webhook failed: %s", firstNonEmpty(outcome.errText, outcome.status))
	}
	if outcome.errText != "" && outcome.text == "" && !isPendingStatus(outcome.status) {
		return nil, fmt.Errorf("designer webhook failed: %s", outcome.errText)
	}
	var reply string
	if statusCode != http.StatusAccepted && isSuccessStatus(outcome.status) && !isPlaceholderText(outcome.text) {
		reply = outcome.text
	} else if statusCode != http.StatusAccepted && outcome.status == "" && outcome.text != "" && !isPlaceholderText(outcome.text) {
		reply = outcome.text
	} else {
		reply, err = c.pollMessages(ctx, botID, secret, conversationID, messageID)
		if err != nil {
			return nil, err
		}
	}
	return parseDecisionVerdict(reply)
}

func (c *DesignerClient) pollMessages(ctx context.Context, botID, secret, conversationID, sentMessageID string) (string, error) {
	deadline := c.now().Add(c.runTimeout())
	pathname := "/api/agent/webhooks/custom/" + url.PathEscape(botID) + "/messages"
	search := "?conversationId=" + url.QueryEscape(conversationID) + "&isDirect=true"
	endpoint := c.baseURL() + pathname + search
	for {
		sig, ts := signWebhook([]byte(pathname+search), secret, c.now().Unix())
		statusCode, respBody, err := c.doRequest(ctx, http.MethodGet, endpoint, nil, map[string]string{
			headerSignature: sig,
			headerTimestamp: ts,
		})
		if err != nil {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			if !c.now().Before(deadline) {
				return "", ErrDesignerTimedOut
			}
			if waitErr := waitPoll(ctx, c.pollInterval()); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		if statusCode == http.StatusUnauthorized || statusCode == http.StatusForbidden {
			return "", fmt.Errorf("designer poll unauthorized: %d", statusCode)
		}
		if statusCode == http.StatusTooManyRequests || statusCode >= 500 {
			if !c.now().Before(deadline) {
				return "", ErrDesignerTimedOut
			}
			if waitErr := waitPoll(ctx, c.pollInterval()); waitErr != nil {
				return "", waitErr
			}
			continue
		}
		if statusCode < 200 || statusCode >= 300 {
			return "", fmt.Errorf("designer poll error: %d", statusCode)
		}
		var parsed any
		if err := json.Unmarshal(respBody, &parsed); err == nil {
			if reply, done, pollErr := extractAssistantReply(parsed, sentMessageID); pollErr != nil {
				return "", pollErr
			} else if done {
				return reply, nil
			}
		}
		if !c.now().Before(deadline) {
			return "", ErrDesignerTimedOut
		}
		if waitErr := waitPoll(ctx, c.pollInterval()); waitErr != nil {
			return "", waitErr
		}
	}
}

func (c *DesignerClient) doRequest(ctx context.Context, method, endpoint string, body []byte, headers map[string]string) (int, []byte, error) {
	reqCtx, cancel := context.WithTimeout(ctx, c.requestTimeout())
	defer cancel()
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	httpReq, err := http.NewRequestWithContext(reqCtx, method, endpoint, reader)
	if err != nil {
		return 0, nil, fmt.Errorf("create request: %w", err)
	}
	if body != nil {
		httpReq.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		httpReq.Header.Set(k, v)
	}
	resp, err := c.client().Do(httpReq)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxWebhookResponseSize+1))
	if err != nil {
		return 0, nil, err
	}
	if len(data) > maxWebhookResponseSize {
		return 0, nil, fmt.Errorf("response exceeds %d bytes", maxWebhookResponseSize)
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

func parseDecisionVerdict(raw string) (*DecisionVerdict, error) {
	trimmed := strings.TrimSpace(trimFence(raw))
	if trimmed == "" {
		return nil, fmt.Errorf("designer returned empty response")
	}
	var params reportExportDecisionParams
	if err := json.Unmarshal([]byte(trimmed), &params); err != nil {
		return nil, fmt.Errorf("unmarshal decision JSON: %w", err)
	}
	if params.Valid == nil {
		return nil, fmt.Errorf("decision JSON missing valid field")
	}
	confidence := strings.ToLower(strings.TrimSpace(params.Confidence))
	switch confidence {
	case "high", "medium", "low":
	default:
		return nil, fmt.Errorf("decision JSON invalid confidence: %q", params.Confidence)
	}
	blockers := params.Blockers
	if blockers == nil {
		blockers = []string{}
	}
	warnings := params.Warnings
	if warnings == nil {
		warnings = []string{}
	}
	return &DecisionVerdict{
		Valid:      *params.Valid,
		Confidence: confidence,
		Blockers:   blockers,
		Warnings:   warnings,
		Spec:       params.Spec,
	}, nil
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

type webhookOutcome struct {
	status  string
	text    string
	errText string
}

func parseDesignerOutcome(body any) webhookOutcome {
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
	return outcome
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
		return "", false, fmt.Errorf("designer webhook failed: %s", firstNonEmpty(errText, status))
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

func newDesignerJobID() string {
	var raw [16]byte
	_, _ = rand.Read(raw[:])
	raw[6] = (raw[6] & 0x0f) | 0x40
	raw[8] = (raw[8] & 0x3f) | 0x80
	encoded := hex.EncodeToString(raw[:])
	return fmt.Sprintf("%s-%s-%s-%s-%s", encoded[0:8], encoded[8:12], encoded[12:16], encoded[16:20], encoded[20:32])
}

func designerSystemPrompt(isDrift bool) string {
	if isDrift {
		return `You are a custom export drift reconciliation assistant. Given an existing CustomExportSpec and the current remote Google Sheet headers and formulas, determine if the spec can still be applied or if modifications are needed. Return ONLY strict JSON (no prose) matching {"valid":boolean,"confidence":"high"|"medium"|"low","blockers":string[],"warnings":string[],"spec":object|null}. Set valid=true if compatible, or valid=false with blockers if layout drift prevents safe application.`
	}
	return `You are a custom export template designer. Inspect the workbook and selected datasets, infer a safe layout and suggested column mappings even when instructions are blank, and flag unmatched columns. Mapping entries provide additional or corrected mappings. Use only enabled datasets and fields from the complete field catalog. Never map formula or merged cells. Preserve exact workbook tab names and use week_sheets for irregular tabs. Return ONLY strict JSON matching {"valid":boolean,"confidence":"high"|"medium"|"low","blockers":string[],"warnings":string[],"spec":object|null}.`
}

func designerUserPrompt(req DesignerRequest, isDrift bool) string {
	var buf bytes.Buffer
	if isDrift {
		buf.WriteString("Existing CustomExportSpec:\n")
		specJSON, _ := json.MarshalIndent(req.ExistingSpec, "", "  ")
		buf.WriteString(string(specJSON))
		buf.WriteString("\n\nRemote sheet headers:\n")
		for _, h := range req.RemoteHeaders {
			buf.WriteString("- " + h + "\n")
		}
		buf.WriteString("\nRemote formula cells:\n")
		for _, f := range req.RemoteFormulas {
			buf.WriteString("- " + f + "\n")
		}
		buf.WriteString("\nDetermine if the spec is still compatible. If headers drifted, suggest adjusted column mappings. If formula cells changed, update protected ranges.")
	} else {
		buf.WriteString("Enabled datasets:\n")
		datasetsJSON, _ := json.Marshal(req.Datasets)
		buf.WriteString(string(datasetsJSON))
		buf.WriteString("\n\nAvailable fields per dataset (complete catalog):\n")
		catalog := FieldCatalog()
		catalogJSON, _ := json.MarshalIndent(catalog, "", "  ")
		buf.WriteString(string(catalogJSON))
		buf.WriteString("\n\nTemplate inspection:\n")
		inspectJSON, _ := json.Marshal(req.Inspection)
		buf.WriteString(string(inspectJSON))
		if strings.TrimSpace(req.Instructions) == "" {
			buf.WriteString("\n\nNo export instructions were supplied. Infer layout and suggested column mappings from tabs, headers, day markers, existing values, formulas, merged cells, hyperlinks, and selected datasets. Flag columns with no reliable match and omit unreliable mappings.\n")
		} else {
			buf.WriteString("\n\nOptional export instructions:\n")
			buf.WriteString(req.Instructions)
		}
		buf.WriteString("\n\nFor irregular week tabs, provide exact week_sheets entries and per-tab row blocks. Match Day N to the Nth training session of that week, regardless of calendar weekday. Preserve tab names exactly. Set a mapped column unit to lb only when the template header explicitly indicates pounds; otherwise retain kilograms.\nValid layout modes: one_sheet_per_week, single_sheet\nValid granularities: exercise, set, session\nValid group_by: day_of_week, session_date, flat\nValid overflow_policy: truncate_with_warning, append_below, error")
	}
	return buf.String()
}

func checkFormulaOverlap(spec CustomExportSpec, inspection TemplateInspection) []string {
	formulaCells := make(map[string]map[string]bool)
	for _, sheet := range inspection.Sheets {
		cells := make(map[string]bool)
		for _, fc := range sheet.FormulaCells {
			cells[fc] = true
		}
		formulaCells[sheet.Name] = cells
	}

	var blockers []string
	for _, mapping := range spec.Mappings {
		sheetTarget := mapping.SheetTarget
		if mapping.Granularity == "exercise" || mapping.Granularity == "set" {
			if mapping.GroupBy == "flat" {
				start := mapping.StartRow
				end := start + mapping.MaxRows - 1
				for _, col := range mapping.Columns {
					for r := start; r <= end; r++ {
						cell := col.Col + fmt.Sprint(r)
						if formulaCells[sheetTarget][cell] {
							blockers = append(blockers, fmt.Sprintf("mapping targets formula cell %s!%s", sheetTarget, cell))
						}
					}
				}
			} else {
				for _, block := range mapping.Blocks {
					start := block.StartRow
					end := start + block.MaxRows - 1
					for _, col := range mapping.Columns {
						for r := start; r <= end; r++ {
							cell := col.Col + fmt.Sprint(r)
							if formulaCells[sheetTarget][cell] {
								blockers = append(blockers, fmt.Sprintf("mapping targets formula cell %s!%s", sheetTarget, cell))
							}
						}
					}
				}
			}
		}
	}
	return blockers
}
