package store

import (
	"context"
	"errors"
	"sort"
	"time"

	"github.com/google/uuid"
)

const (
	StatusQueued   = "queued"
	StatusRunning  = "running"
	StatusPROpened = "pr_opened"
	StatusFailed   = "failed"
)

var (
	ErrNotFound      = errors.New("job not found")
	ErrAlreadyExists = errors.New("job already exists")
	ErrLeaseConflict = errors.New("job lease conflict")
	ErrInvalidStatus = errors.New("invalid job status")
	ErrInvalidJob    = errors.New("invalid job")
)

type Job struct {
	ID             string    `json:"id"`
	IssueNumber    int       `json:"issue_number"`
	Branch         string    `json:"branch"`
	Prompt         string    `json:"prompt"`
	Mode           string    `json:"mode"`
	Status         string    `json:"status"`
	WorkerID       string    `json:"worker_id"`
	WorktreePath   string    `json:"worktree_path"`
	PRURL          string    `json:"pr_url"`
	Summary        string    `json:"summary"`
	Error          string    `json:"error"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
	LeaseExpiresAt time.Time `json:"lease_expires_at"`
}

type Store interface {
	CreateJob(ctx context.Context, job *Job) (*Job, error)
	GetJob(ctx context.Context, id string) (*Job, error)
	ListJobs(ctx context.Context) ([]*Job, error)
	ClaimNextJob(ctx context.Context, workerID string, leaseTTL time.Duration) (*Job, error)
	Heartbeat(ctx context.Context, id, workerID, worktreePath string, leaseTTL time.Duration) (*Job, error)
	CompleteJob(ctx context.Context, id, workerID, status, prURL, summary, errMsg string) (*Job, error)
}

func cloneJob(job *Job) *Job {
	if job == nil {
		return nil
	}
	copied := *job
	return &copied
}

func normalizeCreate(job *Job, now time.Time) (*Job, error) {
	if job == nil {
		return nil, ErrInvalidJob
	}
	created := *job
	if created.ID == "" {
		created.ID = uuid.NewString()
	}
	created.Status = StatusQueued
	created.WorkerID = ""
	created.WorktreePath = ""
	created.PRURL = ""
	created.Summary = ""
	created.Error = ""
	created.CreatedAt = now
	created.UpdatedAt = now
	created.LeaseExpiresAt = time.Time{}
	return &created, nil
}

func leaseActive(job *Job, now time.Time) bool {
	return job.LeaseExpiresAt.After(now)
}

func eligibleForClaim(job *Job, now time.Time) bool {
	if job.Status == StatusQueued {
		return true
	}
	return job.Status == StatusRunning && !leaseActive(job, now)
}

func olderJob(first, second *Job) bool {
	if first.CreatedAt.Equal(second.CreatedAt) {
		return first.ID < second.ID
	}
	return first.CreatedAt.Before(second.CreatedAt)
}

func sortJobs(jobs []*Job) {
	sort.Slice(jobs, func(i, j int) bool { return olderJob(jobs[i], jobs[j]) })
}

func claimJob(job *Job, workerID string, leaseTTL time.Duration, now time.Time) {
	job.Status = StatusRunning
	job.WorkerID = workerID
	job.WorktreePath = ""
	job.UpdatedAt = now
	job.LeaseExpiresAt = now.Add(leaseTTL)
}

func heartbeatJob(job *Job, workerID, worktreePath string, leaseTTL time.Duration, now time.Time) error {
	if job.Status != StatusRunning || job.WorkerID != workerID || !leaseActive(job, now) {
		return ErrLeaseConflict
	}
	if worktreePath != "" {
		job.WorktreePath = worktreePath
	}
	job.UpdatedAt = now
	job.LeaseExpiresAt = now.Add(leaseTTL)
	return nil
}

func completeJob(job *Job, workerID, status, prURL, summary, errMsg string, now time.Time) error {
	if status != StatusPROpened && status != StatusFailed {
		return ErrInvalidStatus
	}
	if job.Status != StatusRunning || job.WorkerID != workerID || !leaseActive(job, now) {
		return ErrLeaseConflict
	}
	job.Status = status
	job.PRURL = prURL
	job.Summary = summary
	job.Error = errMsg
	job.UpdatedAt = now
	job.LeaseExpiresAt = time.Time{}
	return nil
}
