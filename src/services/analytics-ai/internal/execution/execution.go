package execution

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"powerlifting/analytics-ai/internal/apperr"
	"powerlifting/analytics-ai/internal/cache"
	"powerlifting/analytics-ai/internal/contract"
	"powerlifting/analytics-ai/internal/pyjson"
)

const (
	Instruction = "Use a native Specialist child to answer these messages. Return its structured result using domain_resume. Do not submit another IF job."

	StatusSucceeded      = "succeeded"
	StatusNeedsInference = "needs_inference"
	StatusRunning        = "running"
	StatusFailed         = "failed"

	timeoutMessage = "Native delegation response timed out; reconcile this operation before retrying"
	unavailable    = "Domain execution unavailable; do not replay mutations"
	staleChallenge = "Challenge is stale or already answered"

	pollInterval = 50 * time.Millisecond
	ttlPadding   = 5 * time.Minute
	keyPrefix    = "pl:exec:"
)

var errSuspended = errors.New("execution suspended for inference")

type Challenge struct {
	ID             string `json:"challenge_id"`
	Messages       []any  `json:"messages"`
	Tools          []any  `json:"tools"`
	ResponseFormat any    `json:"response_format"`
	Instruction    string `json:"instruction"`
}

type Meta struct {
	JobID             string         `json:"job_id"`
	Athlete           string         `json:"athlete"`
	Person            string         `json:"person"`
	Operation         string         `json:"operation"`
	GenerationID      string         `json:"generation_id,omitempty"`
	GenerationAttempt int            `json:"generation_attempt,omitempty"`
	Arguments         map[string]any `json:"arguments,omitempty"`
	Access            map[string]any `json:"access,omitempty"`
}

type Outcome struct {
	Status      string
	Result      any
	ExecutionID string
	Challenge   *Challenge
}

type storedError struct {
	Status  int    `json:"status"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

func fromError(err error) *storedError {
	if err == nil {
		return nil
	}
	var failure *apperr.Error
	if errors.As(err, &failure) {
		return &storedError{Status: failure.Status, Code: failure.Code, Message: failure.Message}
	}
	return &storedError{Status: http.StatusInternalServerError, Code: "internal", Message: err.Error()}
}

func (e *storedError) asError() error {
	if e == nil {
		return nil
	}
	status := e.Status
	if status == 0 {
		status = http.StatusInternalServerError
	}
	return &apperr.Error{Status: status, Code: e.Code, Message: e.Message}
}

type storedRequest struct {
	Messages       []any `json:"messages,omitempty"`
	Tools          []any `json:"tools,omitempty"`
	ResponseFormat any   `json:"response_format,omitempty"`
}

func (r *storedRequest) toCache() cache.Request {
	if r == nil {
		return cache.Request{}
	}
	return cache.Request{Messages: r.Messages, Tools: r.Tools, ResponseFormat: r.ResponseFormat}
}

type record struct {
	ID           string           `json:"id"`
	Meta         Meta             `json:"meta"`
	Status       string           `json:"status"`
	Challenge    *Challenge       `json:"challenge,omitempty"`
	Request      *storedRequest   `json:"request,omitempty"`
	Result       any              `json:"result,omitempty"`
	Error        *storedError     `json:"error,omitempty"`
	Answers      []map[string]any `json:"answers,omitempty"`
	DeadlineNano int64            `json:"deadline_nano"`
}

type Inferer func(ctx context.Context, request cache.Request) (map[string]any, error)

type Run func(ctx context.Context, infer Inferer) (any, error)

type Finish func(ctx context.Context, meta Meta, result any, err error)

type Factory func(meta Meta) (Run, Finish, error)

type Manager struct {
	Prompts    cache.Prompts
	Store      Store
	Deadline   time.Duration
	PollWindow time.Duration

	mu       sync.Mutex
	watchers map[string]chan struct{}
}

func New(prompts cache.Prompts) *Manager {
	return NewWithStore(prompts, NewMemoryStore())
}

func NewWithStore(prompts cache.Prompts, store Store) *Manager {
	if store == nil {
		store = NewMemoryStore()
	}
	return &Manager{
		Prompts:    prompts,
		Store:      store,
		Deadline:   900 * time.Second,
		PollWindow: 2 * time.Second,
		watchers:   map[string]chan struct{}{},
	}
}

func newID() string {
	raw := make([]byte, 16)
	_, _ = rand.Read(raw)
	return hex.EncodeToString(raw)
}

func execKey(id string) string {
	return keyPrefix + id
}

func (m *Manager) ttl() time.Duration {
	return m.Deadline + ttlPadding
}

func (m *Manager) store() Store {
	if m.Store == nil {
		m.mu.Lock()
		if m.Store == nil {
			m.Store = NewMemoryStore()
		}
		m.mu.Unlock()
	}
	return m.Store
}

func (m *Manager) watcher(id string) chan struct{} {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.watchers == nil {
		m.watchers = map[string]chan struct{}{}
	}
	ch, ok := m.watchers[id]
	if !ok {
		ch = make(chan struct{}, 1)
		m.watchers[id] = ch
	}
	return ch
}

func (m *Manager) notify(id string) {
	m.mu.Lock()
	ch := m.watchers[id]
	m.mu.Unlock()
	if ch != nil {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

func (m *Manager) clearWatcher(id string) {
	m.mu.Lock()
	delete(m.watchers, id)
	m.mu.Unlock()
}

func encodeRecord(rec record) (string, error) {
	raw, err := json.Marshal(rec)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func decodeRecord(raw string) (record, error) {
	var rec record
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&rec); err != nil {
		return record{}, err
	}
	return rec, nil
}

func (m *Manager) load(ctx context.Context, id string) (string, record, bool, error) {
	raw, found, err := m.store().Get(ctx, execKey(id))
	if err != nil || !found {
		return "", record{}, false, err
	}
	rec, err := decodeRecord(raw)
	if err != nil {
		return "", record{}, false, err
	}
	return raw, rec, true, nil
}

func (m *Manager) save(ctx context.Context, rec record) error {
	encoded, err := encodeRecord(rec)
	if err != nil {
		return err
	}
	return m.store().Set(ctx, execKey(rec.ID), encoded, m.ttl())
}

func (m *Manager) Start(ctx context.Context, meta Meta, run Run, finish Finish) (Outcome, error) {
	deadline := time.Now().Add(m.Deadline)
	rec := record{
		ID:           newID(),
		Meta:         meta,
		Status:       StatusRunning,
		DeadlineNano: deadline.UnixNano(),
	}
	if err := m.save(ctx, rec); err != nil {
		return Outcome{}, apperr.Internal("Failed to persist execution state")
	}
	m.launch(ctx, rec, run, finish)
	return m.wait(ctx, rec.ID, finish)
}

func (m *Manager) launch(ctx context.Context, initial record, run Run, finish Finish) {
	_ = m.watcher(initial.ID)
	deadline := time.Unix(0, initial.DeadlineNano)
	runCtx, cancel := context.WithDeadline(context.WithoutCancel(ctx), deadline)
	answers := make([]map[string]any, len(initial.Answers))
	copy(answers, initial.Answers)

	go func() {
		defer cancel()
		callIndex := 0
		result, err := run(runCtx, func(ctx context.Context, request cache.Request) (map[string]any, error) {
			if callIndex < len(answers) {
				answer := answers[callIndex]
				callIndex++
				return answer, nil
			}
			started := time.Now()
			hash, _ := request.Hash()
			if response, layer, hit := m.Prompts.Lookup(ctx, initial.Meta.Athlete, initial.Meta.Operation, request); hit {
				m.log(initial.Meta, layer, hash, started)
				return response, nil
			}
			if ctx.Err() != nil {
				return nil, apperr.Uncertain(timeoutMessage)
			}
			challenge := &Challenge{
				ID:             newID(),
				Messages:       request.Messages,
				Tools:          request.Tools,
				ResponseFormat: request.ResponseFormat,
				Instruction:    Instruction,
			}
			suspended := record{
				ID:           initial.ID,
				Meta:         initial.Meta,
				Status:       StatusNeedsInference,
				Challenge:    challenge,
				Request:      &storedRequest{Messages: request.Messages, Tools: request.Tools, ResponseFormat: request.ResponseFormat},
				Answers:      answers,
				DeadlineNano: initial.DeadlineNano,
			}
			if saveErr := m.save(context.WithoutCancel(ctx), suspended); saveErr != nil {
				return nil, apperr.Internal("Failed to persist inference challenge")
			}
			m.notify(initial.ID)
			return nil, errSuspended
		})
		if errors.Is(err, errSuspended) {
			return
		}
		if runCtx.Err() != nil && err != nil {
			err = apperr.Uncertain(timeoutMessage)
		}
		finish(context.WithoutCancel(ctx), initial.Meta, result, err)
		terminal := record{
			ID:           initial.ID,
			Meta:         initial.Meta,
			Status:       StatusSucceeded,
			Result:       result,
			Answers:      answers,
			DeadlineNano: initial.DeadlineNano,
		}
		if err != nil {
			terminal.Status = StatusFailed
			terminal.Result = nil
			terminal.Error = fromError(err)
		}
		_ = m.save(context.WithoutCancel(ctx), terminal)
		m.notify(initial.ID)
	}()
}

func (m *Manager) log(meta Meta, layer, hash string, started time.Time) {
	slog.Info("ai_request", "operation", meta.Operation, "athlete", meta.Athlete, "person", meta.Person,
		"job_id", meta.JobID, "cache_layer", layer, "request_hash", hash, "latency_ms", time.Since(started).Milliseconds())
}

func (m *Manager) expire(ctx context.Context, rec record, finish Finish) error {
	timeoutErr := apperr.Uncertain(timeoutMessage)
	if finish != nil {
		finish(context.WithoutCancel(ctx), rec.Meta, nil, timeoutErr)
	}
	_ = m.store().Delete(context.WithoutCancel(ctx), execKey(rec.ID))
	m.clearWatcher(rec.ID)
	return timeoutErr
}

func (m *Manager) wait(ctx context.Context, id string, finish Finish) (Outcome, error) {
	ch := m.watcher(id)
	deadline := time.NewTimer(m.PollWindow)
	defer deadline.Stop()
	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()

	for {
		_, rec, found, err := m.load(ctx, id)
		if err != nil {
			return Outcome{}, apperr.Uncertain(unavailable)
		}
		if !found {
			return Outcome{}, apperr.Uncertain(unavailable)
		}
		switch rec.Status {
		case StatusSucceeded:
			_ = m.store().Delete(context.WithoutCancel(ctx), execKey(id))
			m.clearWatcher(id)
			return Outcome{Status: StatusSucceeded, Result: rec.Result}, nil
		case StatusFailed:
			_ = m.store().Delete(context.WithoutCancel(ctx), execKey(id))
			m.clearWatcher(id)
			return Outcome{}, rec.Error.asError()
		case StatusNeedsInference:
			if time.Now().UnixNano() > rec.DeadlineNano {
				return Outcome{}, m.expire(ctx, rec, finish)
			}
			return Outcome{Status: StatusNeedsInference, ExecutionID: id, Challenge: rec.Challenge}, nil
		}
		if time.Now().UnixNano() > rec.DeadlineNano {
			return Outcome{}, m.expire(ctx, rec, finish)
		}
		select {
		case <-ch:
		case <-ticker.C:
		case <-deadline.C:
			return Outcome{Status: StatusRunning, ExecutionID: id}, nil
		case <-ctx.Done():
			return Outcome{Status: StatusRunning, ExecutionID: id}, nil
		}
	}
}

func (m *Manager) Lookup(ctx context.Context, id string) (Meta, bool) {
	_, rec, found, err := m.load(ctx, id)
	if err != nil || !found {
		return Meta{}, false
	}
	return rec.Meta, true
}

func (m *Manager) Resume(ctx context.Context, id, jobID, athlete, challengeID string, content any, factory Factory) (Outcome, error) {
	raw, rec, found, err := m.load(ctx, id)
	if err != nil || !found || rec.Meta.JobID != jobID || rec.Meta.Athlete != athlete {
		return Outcome{}, apperr.Uncertain(unavailable)
	}
	if rec.Status == StatusSucceeded {
		_ = m.store().Delete(context.WithoutCancel(ctx), execKey(id))
		m.clearWatcher(id)
		return Outcome{Status: StatusSucceeded, Result: rec.Result}, nil
	}
	if rec.Status == StatusFailed {
		_ = m.store().Delete(context.WithoutCancel(ctx), execKey(id))
		m.clearWatcher(id)
		return Outcome{}, rec.Error.asError()
	}
	run, finish, err := factory(rec.Meta)
	if err != nil {
		return Outcome{}, err
	}
	if time.Now().UnixNano() > rec.DeadlineNano {
		return Outcome{}, m.expire(ctx, rec, finish)
	}
	if challengeID == "" {
		return m.wait(ctx, id, finish)
	}
	if rec.Challenge == nil || rec.Challenge.ID != challengeID {
		return Outcome{}, apperr.Uncertain(staleChallenge)
	}
	response, err := buildAnswer(rec.Challenge, content)
	if err != nil {
		return Outcome{}, err
	}
	savedRequest := rec.Request.toCache()
	next := record{
		ID:           rec.ID,
		Meta:         rec.Meta,
		Status:       StatusRunning,
		Answers:      append(append([]map[string]any(nil), rec.Answers...), response),
		DeadlineNano: rec.DeadlineNano,
	}
	encoded, err := encodeRecord(next)
	if err != nil {
		return Outcome{}, apperr.Internal("Failed to encode execution state")
	}
	swapped, err := m.store().Swap(ctx, execKey(id), raw, encoded, m.ttl())
	if err != nil || !swapped {
		return Outcome{}, apperr.Uncertain(staleChallenge)
	}
	if len(savedRequest.Messages) > 0 {
		started := time.Now()
		hash, _ := savedRequest.Hash()
		m.Prompts.Remember(ctx, rec.Meta.Athlete, rec.Meta.Operation, savedRequest, response)
		m.log(rec.Meta, "none", hash, started)
	}
	m.launch(ctx, next, run, finish)
	return m.wait(ctx, id, finish)
}

func schemaOf(challenge *Challenge) map[string]any {
	if len(challenge.Tools) > 0 {
		tool, _ := challenge.Tools[0].(map[string]any)
		function, _ := tool["function"].(map[string]any)
		schema, _ := function["parameters"].(map[string]any)
		return schema
	}
	format, _ := challenge.ResponseFormat.(map[string]any)
	wrapper, _ := format["json_schema"].(map[string]any)
	schema, _ := wrapper["schema"].(map[string]any)
	return schema
}

func buildAnswer(challenge *Challenge, content any) (map[string]any, error) {
	text, isText := content.(string)
	if !isText {
		encoded, err := pyjson.Encode(content)
		if err != nil {
			return nil, apperr.Validation(err.Error())
		}
		text = string(encoded)
	}
	parsed, err := pyjson.Decode([]byte(text))
	if err != nil {
		return nil, apperr.Validation("Answer is not valid JSON: " + err.Error())
	}
	if schema := schemaOf(challenge); schema != nil {
		if err := contract.ValidateAgainst(schema, parsed); err != nil {
			return nil, apperr.Validation(err.Error())
		}
	}
	message := map[string]any{"role": "assistant", "content": text}
	finish := "stop"
	if len(challenge.Tools) > 0 {
		tool, _ := challenge.Tools[0].(map[string]any)
		function, _ := tool["function"].(map[string]any)
		message["tool_calls"] = []any{map[string]any{"id": newID(), "type": "function", "function": map[string]any{"name": function["name"], "arguments": text}}}
		finish = "tool_calls"
	}
	return map[string]any{"choices": []any{map[string]any{"message": message, "finish_reason": finish}}}, nil
}
