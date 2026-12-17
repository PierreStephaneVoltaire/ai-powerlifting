package store

import (
	"context"
	"errors"
	"time"
)

func (s *DaprStore) CreateJob(ctx context.Context, job *Job) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	created, err := normalizeCreate(job, s.clock())
	if err != nil {
		return nil, err
	}
	ids, err := s.readIndex(ctx)
	if err != nil {
		return nil, err
	}
	if containsID(ids, created.ID) {
		return nil, ErrAlreadyExists
	}
	ids = append(ids, created.ID)
	if err := s.setRaw(ctx, []stateEntry{
		{Key: jobKeyPrefix + created.ID, Value: created},
		{Key: indexKey, Value: ids},
	}); err != nil {
		return nil, err
	}
	return cloneJob(created), nil
}

func (s *DaprStore) GetJob(ctx context.Context, id string) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readJob(ctx, id)
}

func (s *DaprStore) ListJobs(ctx context.Context) ([]*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ids, err := s.readIndex(ctx)
	if err != nil {
		return nil, err
	}
	jobs := make([]*Job, 0, len(ids))
	for _, id := range ids {
		job, err := s.readJob(ctx, id)
		if errors.Is(err, ErrNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		jobs = append(jobs, job)
	}
	sortJobs(jobs)
	return jobs, nil
}

func (s *DaprStore) ClaimNextJob(ctx context.Context, workerID string, leaseTTL time.Duration) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ids, err := s.readIndex(ctx)
	if err != nil {
		return nil, err
	}
	now := s.clock()
	var selected *Job
	for _, id := range ids {
		job, err := s.readJob(ctx, id)
		if errors.Is(err, ErrNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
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
	if err := s.setRaw(ctx, []stateEntry{{Key: jobKeyPrefix + selected.ID, Value: selected}}); err != nil {
		return nil, err
	}
	return cloneJob(selected), nil
}

func (s *DaprStore) Heartbeat(ctx context.Context, id, workerID, worktreePath string, leaseTTL time.Duration) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	job, err := s.readJob(ctx, id)
	if err != nil {
		return nil, err
	}
	if err := heartbeatJob(job, workerID, worktreePath, leaseTTL, s.clock()); err != nil {
		return nil, err
	}
	if err := s.setRaw(ctx, []stateEntry{{Key: jobKeyPrefix + job.ID, Value: job}}); err != nil {
		return nil, err
	}
	return cloneJob(job), nil
}

func (s *DaprStore) CompleteJob(ctx context.Context, id, workerID, status, prURL, summary, errMsg string) (*Job, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	job, err := s.readJob(ctx, id)
	if err != nil {
		return nil, err
	}
	if err := completeJob(job, workerID, status, prURL, summary, errMsg, s.clock()); err != nil {
		return nil, err
	}
	if err := s.setRaw(ctx, []stateEntry{{Key: jobKeyPrefix + job.ID, Value: job}}); err != nil {
		return nil, err
	}
	return cloneJob(job), nil
}

var _ Store = (*DaprStore)(nil)
