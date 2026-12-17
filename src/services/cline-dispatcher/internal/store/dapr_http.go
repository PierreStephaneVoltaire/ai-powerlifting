package store

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sync"
	"time"
)

const (
	indexKey         = "job-index"
	jobKeyPrefix     = "job:"
	daprStateAPIRoot = "/v1.0/state/"
	daprHTTPTimeout  = 10 * time.Second
)

type DaprStore struct {
	baseURL string
	client  *http.Client
	mu      sync.Mutex
	now     func() time.Time
}

type stateEntry struct {
	Key   string `json:"key"`
	Value any    `json:"value"`
}

func NewDaprStore(port, stateStore string) *DaprStore {
	return &DaprStore{
		baseURL: fmt.Sprintf("http://127.0.0.1:%s%s%s", port, daprStateAPIRoot, stateStore),
		client:  &http.Client{Timeout: daprHTTPTimeout},
		now:     time.Now,
	}
}

func (s *DaprStore) clock() time.Time {
	if s.now != nil {
		return s.now()
	}
	return time.Now()
}

func (s *DaprStore) httpClient() *http.Client {
	if s.client != nil {
		return s.client
	}
	return http.DefaultClient
}

func (s *DaprStore) getRaw(ctx context.Context, key string) ([]byte, bool, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.baseURL+"/"+url.PathEscape(key), nil)
	if err != nil {
		return nil, false, err
	}
	response, err := s.httpClient().Do(request)
	if err != nil {
		return nil, false, err
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, false, err
	}
	switch response.StatusCode {
	case http.StatusOK:
		return body, true, nil
	case http.StatusNoContent, http.StatusNotFound:
		return nil, false, nil
	default:
		return nil, false, fmt.Errorf("dapr state get %s: status %d", key, response.StatusCode)
	}
}

func (s *DaprStore) setRaw(ctx context.Context, entries []stateEntry) error {
	payload, err := json.Marshal(entries)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, s.baseURL, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := s.httpClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, response.Body)
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("dapr state set: status %d", response.StatusCode)
	}
	return nil
}

func (s *DaprStore) readIndex(ctx context.Context) ([]string, error) {
	raw, found, err := s.getRaw(ctx, indexKey)
	if err != nil {
		return nil, err
	}
	if !found {
		return []string{}, nil
	}
	var ids []string
	if err := json.Unmarshal(raw, &ids); err != nil {
		return nil, fmt.Errorf("decode job index: %w", err)
	}
	return ids, nil
}

func (s *DaprStore) readJob(ctx context.Context, id string) (*Job, error) {
	raw, found, err := s.getRaw(ctx, jobKeyPrefix+id)
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, ErrNotFound
	}
	var job Job
	if err := json.Unmarshal(raw, &job); err != nil {
		return nil, fmt.Errorf("decode job %s: %w", id, err)
	}
	if job.ID == "" {
		job.ID = id
	}
	return &job, nil
}

func containsID(ids []string, id string) bool {
	for _, existing := range ids {
		if existing == id {
			return true
		}
	}
	return false
}
