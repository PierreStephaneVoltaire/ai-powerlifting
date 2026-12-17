package store

import (
	"context"
	"sync"
	"time"
)

type MemoryStore struct {
	mu   sync.Mutex
	jobs map[string]*Job
	now  func() time.Time
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{jobs: map[string]*Job{}, now: time.Now}
}

func (s *MemoryStore) clock() time.Time {
	if s.now != nil {
		return s.now()
	}
	return time.Now()
}

func (s *MemoryStore) CreateJob(ctx context.Context, job *Job) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	created, err := normalizeCreate(job, s.clock())
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.jobs[created.ID]; exists {
		return nil, ErrAlreadyExists
	}
	s.jobs[created.ID] = created
	return cloneJob(created), nil
}

func (s *MemoryStore) GetJob(ctx context.Context, id string) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	job, ok := s.jobs[id]
	if !ok {
		return nil, ErrNotFound
	}
	return cloneJob(job), nil
}

func (s *MemoryStore) ListJobs(ctx context.Context) ([]*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	jobs := make([]*Job, 0, len(s.jobs))
	for _, job := range s.jobs {
		jobs = append(jobs, cloneJob(job))
	}
	sortJobs(jobs)
	return jobs, nil
}

func (s *MemoryStore) ClaimNextJob(ctx context.Context, workerID string, leaseTTL time.Duration) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.clock()
	var selected *Job
	for _, job := range s.jobs {
		if !eligibleForClaim(job, now) {
			continue
		}
		if selected == nil || olderJob(job, selected) {
			selected = job
		}
	}
	if selected == nil {
		return nil, nil
	}
	claimJob(selected, workerID, leaseTTL, now)
	return cloneJob(selected), nil
}

func (s *MemoryStore) Heartbeat(ctx context.Context, id, workerID, worktreePath string, leaseTTL time.Duration) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	job, ok := s.jobs[id]
	if !ok {
		return nil, ErrNotFound
	}
	if err := heartbeatJob(job, workerID, worktreePath, leaseTTL, s.clock()); err != nil {
		return nil, err
	}
	return cloneJob(job), nil
}

func (s *MemoryStore) CompleteJob(ctx context.Context, id, workerID, status, prURL, summary, errMsg string) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	job, ok := s.jobs[id]
	if !ok {
		return nil, ErrNotFound
	}
	if err := completeJob(job, workerID, status, prURL, summary, errMsg, s.clock()); err != nil {
		return nil, err
	}
	return cloneJob(job), nil
}

var _ Store = (*MemoryStore)(nil)
