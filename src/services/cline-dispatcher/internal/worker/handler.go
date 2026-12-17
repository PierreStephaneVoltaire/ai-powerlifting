package worker

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"powerlifting/cline-dispatcher/internal/jobtoken"
	"powerlifting/cline-dispatcher/internal/store"
)

type handler struct {
	jobs           store.Store
	workerToken    string
	leaseTTL       time.Duration
	minter         *jobtoken.Minter
	operatorPerson string
	log            *slog.Logger
}

type claimRequest struct {
	WorkerID string `json:"worker_id"`
}

type heartbeatRequest struct {
	JobID        string `json:"job_id"`
	WorkerID     string `json:"worker_id"`
	WorktreePath string `json:"worktree_path"`
}

type completeRequest struct {
	JobID    string `json:"job_id"`
	WorkerID string `json:"worker_id"`
	Status   string `json:"status"`
	PRURL    string `json:"pr_url"`
	Summary  string `json:"summary"`
	Error    string `json:"error"`
}

type jobTokenRequest struct {
	AthletePK      string   `json:"athlete_pk"`
	ConversationID string   `json:"conversation_id"`
	WorkflowID     string   `json:"workflow_id"`
	Scope          []string `json:"scope"`
}

type jobTokenResponse struct {
	Token     string    `json:"token"`
	JTI       string    `json:"jti"`
	ExpiresAt time.Time `json:"expires_at"`
}

type errorResponse struct {
	Error string `json:"error"`
}

func NewHandler(jobs store.Store, workerToken string, leaseTTL time.Duration, minter *jobtoken.Minter, operatorPerson string, log *slog.Logger) http.Handler {
	h := &handler{
		jobs:           jobs,
		workerToken:    workerToken,
		leaseTTL:       leaseTTL,
		minter:         minter,
		operatorPerson: operatorPerson,
		log:            log,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/worker/claim", h.handleClaim)
	mux.HandleFunc("/worker/heartbeat", h.handleHeartbeat)
	mux.HandleFunc("/worker/complete", h.handleComplete)
	mux.HandleFunc("/worker/job-token", h.handleJobToken)
	return h.authenticate(mux)
}

func (h *handler) authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !h.authorized(r) {
			writeJSON(w, http.StatusUnauthorized, errorResponse{Error: "unauthorized"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (h *handler) authorized(r *http.Request) bool {
	if h.workerToken == "" {
		return false
	}
	header := r.Header.Get("Authorization")
	token, ok := strings.CutPrefix(header, "Bearer ")
	if !ok || token == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(token), []byte(h.workerToken)) == 1
}

func (h *handler) handleClaim(w http.ResponseWriter, r *http.Request) {
	if !requirePost(w, r) {
		return
	}
	var req claimRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.WorkerID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{Error: "worker_id is required"})
		return
	}
	job, err := h.jobs.ClaimNextJob(r.Context(), req.WorkerID, h.leaseTTL)
	if err != nil {
		h.internalError(w, "claim job failed", err)
		return
	}
	if job == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (h *handler) handleHeartbeat(w http.ResponseWriter, r *http.Request) {
	if !requirePost(w, r) {
		return
	}
	var req heartbeatRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.JobID == "" || req.WorkerID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{Error: "job_id and worker_id are required"})
		return
	}
	job, err := h.jobs.Heartbeat(r.Context(), req.JobID, req.WorkerID, req.WorktreePath, h.leaseTTL)
	if err != nil {
		h.storeError(w, "heartbeat failed", err)
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (h *handler) handleComplete(w http.ResponseWriter, r *http.Request) {
	if !requirePost(w, r) {
		return
	}
	var req completeRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.JobID == "" || req.WorkerID == "" || req.Status == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{Error: "job_id, worker_id and status are required"})
		return
	}
	job, err := h.jobs.CompleteJob(r.Context(), req.JobID, req.WorkerID, req.Status, req.PRURL, req.Summary, req.Error)
	if err != nil {
		h.storeError(w, "complete job failed", err)
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (h *handler) handleJobToken(w http.ResponseWriter, r *http.Request) {
	if !requirePost(w, r) {
		return
	}
	if h.minter == nil || h.operatorPerson == "" {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{Error: "job token minting is not configured"})
		return
	}
	var req jobTokenRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	athletePK := req.AthletePK
	if athletePK == "" {
		athletePK = h.operatorPerson
	}
	scope := req.Scope
	if len(scope) == 0 {
		scope = jobtoken.AllReadOnlyScope()
	}
	issued, err := h.minter.Mint(jobtoken.Subject{
		PersonPK:       h.operatorPerson,
		AthletePK:      athletePK,
		ConversationID: req.ConversationID,
		WorkflowID:     req.WorkflowID,
		Scope:          scope,
	})
	if err != nil {
		if errors.Is(err, jobtoken.ErrOperationNotReadOnly) {
			writeJSON(w, http.StatusBadRequest, errorResponse{Error: err.Error()})
			return
		}
		h.internalError(w, "mint job token failed", err)
		return
	}
	writeJSON(w, http.StatusOK, jobTokenResponse{
		Token:     issued.Token,
		JTI:       issued.JTI,
		ExpiresAt: issued.ExpiresAt,
	})
}

func (h *handler) storeError(w http.ResponseWriter, message string, err error) {
	switch {
	case errors.Is(err, store.ErrInvalidStatus):
		writeJSON(w, http.StatusBadRequest, errorResponse{Error: err.Error()})
	case errors.Is(err, store.ErrNotFound):
		writeJSON(w, http.StatusNotFound, errorResponse{Error: err.Error()})
	case errors.Is(err, store.ErrLeaseConflict):
		writeJSON(w, http.StatusConflict, errorResponse{Error: err.Error()})
	default:
		h.internalError(w, message, err)
	}
}

func (h *handler) internalError(w http.ResponseWriter, message string, err error) {
	if h.log != nil {
		h.log.Error(message, "error", err)
	}
	writeJSON(w, http.StatusInternalServerError, errorResponse{Error: message})
}

func requirePost(w http.ResponseWriter, r *http.Request) bool {
	if r.Method == http.MethodPost {
		return true
	}
	w.Header().Set("Allow", http.MethodPost)
	writeJSON(w, http.StatusMethodNotAllowed, errorResponse{Error: "method not allowed"})
	return false
}

func decodeJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	if err := json.NewDecoder(r.Body).Decode(target); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{Error: "invalid JSON body"})
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
