package worker

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"powerlifting/cline-dispatcher/internal/jobtoken"
	"powerlifting/cline-dispatcher/internal/store"
)

const testWorkerToken = "worker-secret-token"

var allRoutes = []string{"/worker/claim", "/worker/heartbeat", "/worker/complete", "/worker/job-token"}

func testMinter(t *testing.T) (*ecdsa.PrivateKey, *jobtoken.Minter) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	pemText := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	minter, err := jobtoken.NewMinter(pemText, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	return key, minter
}

func newTestServer(t *testing.T, minter *jobtoken.Minter, operatorPerson string) (*store.MemoryStore, http.Handler) {
	t.Helper()
	jobs := store.NewMemoryStore()
	h := NewHandler(jobs, testWorkerToken, time.Minute, minter, operatorPerson, nil)
	return jobs, h
}

func request(t *testing.T, h http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var payload []byte
	if body != nil {
		var err error
		payload, err = json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, bytes.NewReader(payload))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func post(t *testing.T, h http.Handler, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	return request(t, h, http.MethodPost, path, testWorkerToken, body)
}

func createJob(t *testing.T, jobs *store.MemoryStore, issue int) *store.Job {
	t.Helper()
	job, err := jobs.CreateJob(context.Background(), &store.Job{
		IssueNumber: issue,
		Branch:      "fix/issue-test",
		Prompt:      "fix the bug",
		Mode:        "default",
	})
	if err != nil {
		t.Fatal(err)
	}
	return job
}

func decodeJob(t *testing.T, rec *httptest.ResponseRecorder) store.Job {
	t.Helper()
	var job store.Job
	if err := json.Unmarshal(rec.Body.Bytes(), &job); err != nil {
		t.Fatalf("decode job: %v body=%s", err, rec.Body.String())
	}
	return job
}

func claimJob(t *testing.T, h http.Handler, workerID string) store.Job {
	t.Helper()
	rec := post(t, h, "/worker/claim", map[string]string{"worker_id": workerID})
	if rec.Code != http.StatusOK {
		t.Fatalf("claim status = %d body=%s", rec.Code, rec.Body.String())
	}
	return decodeJob(t, rec)
}

func TestAuthRequiredOnAllRoutes(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	cases := []struct {
		name  string
		token string
		auth  string
	}{
		{name: "missing header"},
		{name: "wrong token", token: "not-the-token"},
		{name: "wrong scheme", auth: "Basic " + testWorkerToken},
		{name: "missing scheme", auth: testWorkerToken},
		{name: "empty bearer", auth: "Bearer "},
	}
	for _, route := range allRoutes {
		for _, tc := range cases {
			t.Run(route+"/"+tc.name, func(t *testing.T) {
				req := httptest.NewRequest(http.MethodPost, route, strings.NewReader("{}"))
				if tc.auth != "" {
					req.Header.Set("Authorization", tc.auth)
				} else if tc.token != "" {
					req.Header.Set("Authorization", "Bearer "+tc.token)
				}
				rec := httptest.NewRecorder()
				h.ServeHTTP(rec, req)
				if rec.Code != http.StatusUnauthorized {
					t.Fatalf("status = %d, want 401 body=%s", rec.Code, rec.Body.String())
				}
			})
		}
	}
}

func TestEmptyServerTokenRejectsAllRoutes(t *testing.T) {
	for _, route := range allRoutes {
		t.Run(route, func(t *testing.T) {
			jobs := store.NewMemoryStore()
			h := NewHandler(jobs, "", time.Minute, nil, "person_operator", nil)
			for _, auth := range []string{"", "Bearer ", "Bearer anything"} {
				req := httptest.NewRequest(http.MethodPost, route, strings.NewReader("{}"))
				if auth != "" {
					req.Header.Set("Authorization", auth)
				}
				rec := httptest.NewRecorder()
				h.ServeHTTP(rec, req)
				if rec.Code != http.StatusUnauthorized {
					t.Fatalf("auth=%q status = %d, want 401", auth, rec.Code)
				}
			}
		})
	}
}

func TestNonPostMethodsReturn405(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	for _, route := range allRoutes {
		for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete, http.MethodPatch} {
			t.Run(route+"/"+method, func(t *testing.T) {
				rec := request(t, h, method, route, testWorkerToken, nil)
				if rec.Code != http.StatusMethodNotAllowed {
					t.Fatalf("status = %d, want 405", rec.Code)
				}
				if rec.Header().Get("Allow") != http.MethodPost {
					t.Fatalf("Allow = %q, want POST", rec.Header().Get("Allow"))
				}
			})
		}
	}
}

func TestClaimEmptyQueueReturns204(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	rec := post(t, h, "/worker/claim", map[string]string{"worker_id": "worker-1"})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want 204 body=%s", rec.Code, rec.Body.String())
	}
	if rec.Body.Len() != 0 {
		t.Fatalf("expected empty body, got %q", rec.Body.String())
	}
}

func TestClaimRequiresWorkerID(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	for _, body := range []any{map[string]string{}, map[string]string{"worker_id": ""}} {
		rec := post(t, h, "/worker/claim", body)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400 body=%s", rec.Code, rec.Body.String())
		}
	}
}

func TestClaimClaimsNextJob(t *testing.T) {
	jobs, h := newTestServer(t, nil, "person_operator")
	created := createJob(t, jobs, 42)
	rec := post(t, h, "/worker/claim", map[string]string{"worker_id": "worker-1"})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 body=%s", rec.Code, rec.Body.String())
	}
	job := decodeJob(t, rec)
	if job.ID != created.ID || job.IssueNumber != 42 {
		t.Fatalf("claimed wrong job: %+v", job)
	}
	if job.Status != store.StatusRunning || job.WorkerID != "worker-1" {
		t.Fatalf("job not leased: %+v", job)
	}
	if !job.LeaseExpiresAt.After(time.Now()) {
		t.Fatalf("lease not set: %v", job.LeaseExpiresAt)
	}
	second := post(t, h, "/worker/claim", map[string]string{"worker_id": "worker-2"})
	if second.Code != http.StatusNoContent {
		t.Fatalf("second claim status = %d, want 204", second.Code)
	}
}

func TestHeartbeatSuccess(t *testing.T) {
	jobs, h := newTestServer(t, nil, "person_operator")
	createJob(t, jobs, 7)
	claimed := claimJob(t, h, "worker-1")
	rec := post(t, h, "/worker/heartbeat", map[string]string{
		"job_id":        claimed.ID,
		"worker_id":     "worker-1",
		"worktree_path": "/tmp/wt-issue-7",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 body=%s", rec.Code, rec.Body.String())
	}
	job := decodeJob(t, rec)
	if job.WorktreePath != "/tmp/wt-issue-7" {
		t.Fatalf("worktree_path = %q", job.WorktreePath)
	}
	if !job.LeaseExpiresAt.After(claimed.LeaseExpiresAt) {
		t.Fatalf("lease not extended: before=%v after=%v", claimed.LeaseExpiresAt, job.LeaseExpiresAt)
	}
}

func TestHeartbeatNotFound(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	rec := post(t, h, "/worker/heartbeat", map[string]string{
		"job_id":    "missing-job",
		"worker_id": "worker-1",
	})
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404 body=%s", rec.Code, rec.Body.String())
	}
}

func TestHeartbeatLeaseConflict(t *testing.T) {
	jobs, h := newTestServer(t, nil, "person_operator")
	createJob(t, jobs, 9)
	claimed := claimJob(t, h, "worker-1")
	rec := post(t, h, "/worker/heartbeat", map[string]string{
		"job_id":    claimed.ID,
		"worker_id": "worker-2",
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409 body=%s", rec.Code, rec.Body.String())
	}
}

func TestHeartbeatRequiresFields(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	for _, body := range []any{
		map[string]string{"worker_id": "worker-1"},
		map[string]string{"job_id": "job-1"},
		map[string]string{},
	} {
		rec := post(t, h, "/worker/heartbeat", body)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400 body=%s", rec.Code, rec.Body.String())
		}
	}
}

func TestCompletePRopened(t *testing.T) {
	jobs, h := newTestServer(t, nil, "person_operator")
	createJob(t, jobs, 12)
	claimed := claimJob(t, h, "worker-1")
	rec := post(t, h, "/worker/complete", map[string]string{
		"job_id":    claimed.ID,
		"worker_id": "worker-1",
		"status":    store.StatusPROpened,
		"pr_url":    "https://github.com/example/repo/pull/99",
		"summary":   "opened draft PR",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 body=%s", rec.Code, rec.Body.String())
	}
	job := decodeJob(t, rec)
	if job.Status != store.StatusPROpened {
		t.Fatalf("status = %q, want pr_opened", job.Status)
	}
	if job.PRURL != "https://github.com/example/repo/pull/99" || job.Summary != "opened draft PR" {
		t.Fatalf("completion fields not recorded: %+v", job)
	}
	if !job.LeaseExpiresAt.IsZero() {
		t.Fatalf("lease not cleared: %v", job.LeaseExpiresAt)
	}
}

func TestCompleteFailed(t *testing.T) {
	jobs, h := newTestServer(t, nil, "person_operator")
	createJob(t, jobs, 13)
	claimed := claimJob(t, h, "worker-1")
	rec := post(t, h, "/worker/complete", map[string]string{
		"job_id":    claimed.ID,
		"worker_id": "worker-1",
		"status":    store.StatusFailed,
		"summary":   "cline failed",
		"error":     "exit status 1",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 body=%s", rec.Code, rec.Body.String())
	}
	job := decodeJob(t, rec)
	if job.Status != store.StatusFailed || job.Error != "exit status 1" || job.Summary != "cline failed" {
		t.Fatalf("failure fields not recorded: %+v", job)
	}
}

func TestCompleteInvalidStatus(t *testing.T) {
	jobs, h := newTestServer(t, nil, "person_operator")
	createJob(t, jobs, 14)
	claimed := claimJob(t, h, "worker-1")
	rec := post(t, h, "/worker/complete", map[string]string{
		"job_id":    claimed.ID,
		"worker_id": "worker-1",
		"status":    "running",
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400 body=%s", rec.Code, rec.Body.String())
	}
	stored, err := jobs.GetJob(context.Background(), claimed.ID)
	if err != nil {
		t.Fatal(err)
	}
	if stored.Status != store.StatusRunning {
		t.Fatalf("job status mutated: %q", stored.Status)
	}
}

func TestCompleteLeaseConflict(t *testing.T) {
	jobs, h := newTestServer(t, nil, "person_operator")
	createJob(t, jobs, 15)
	claimed := claimJob(t, h, "worker-1")
	rec := post(t, h, "/worker/complete", map[string]string{
		"job_id":    claimed.ID,
		"worker_id": "worker-2",
		"status":    store.StatusFailed,
		"error":     "not my lease",
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409 body=%s", rec.Code, rec.Body.String())
	}
}

func TestCompleteNotFound(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	rec := post(t, h, "/worker/complete", map[string]string{
		"job_id":    "missing-job",
		"worker_id": "worker-1",
		"status":    store.StatusFailed,
	})
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404 body=%s", rec.Code, rec.Body.String())
	}
}

func TestCompleteRequiresFields(t *testing.T) {
	_, h := newTestServer(t, nil, "person_operator")
	for _, body := range []any{
		map[string]string{"worker_id": "worker-1", "status": store.StatusFailed},
		map[string]string{"job_id": "job-1", "status": store.StatusFailed},
		map[string]string{"job_id": "job-1", "worker_id": "worker-1"},
		map[string]string{},
	} {
		rec := post(t, h, "/worker/complete", body)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400 body=%s", rec.Code, rec.Body.String())
		}
	}
}

func decodeTokenResponse(t *testing.T, rec *httptest.ResponseRecorder) jobTokenResponse {
	t.Helper()
	var resp jobTokenResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode token response: %v body=%s", err, rec.Body.String())
	}
	return resp
}

func verifyJobToken(t *testing.T, raw string, key *ecdsa.PublicKey) (*jobtoken.Claims, *jwt.Token) {
	t.Helper()
	claims := &jobtoken.Claims{}
	parsed, err := jwt.ParseWithClaims(raw, claims, func(*jwt.Token) (any, error) {
		return key, nil
	},
		jwt.WithValidMethods([]string{jwt.SigningMethodES256.Alg()}),
		jwt.WithIssuer(jobtoken.Issuer),
		jwt.WithAudience(jobtoken.Audience),
		jwt.WithExpirationRequired(),
	)
	if err != nil {
		t.Fatalf("verify token: %v", err)
	}
	return claims, parsed
}

func TestJobTokenMintsReadOnlyES256Token(t *testing.T) {
	key, minter := testMinter(t)
	_, h := newTestServer(t, minter, "person_operator")
	rec := post(t, h, "/worker/job-token", map[string]any{
		"conversation_id": "powerlifting:person_operator:lobechat:conv",
		"workflow_id":     "workflow-1",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 body=%s", rec.Code, rec.Body.String())
	}
	resp := decodeTokenResponse(t, rec)
	if resp.Token == "" || resp.JTI == "" || resp.ExpiresAt.IsZero() {
		t.Fatalf("incomplete token response: %+v", resp)
	}
	claims, parsed := verifyJobToken(t, resp.Token, &key.PublicKey)
	if parsed.Method.Alg() != jwt.SigningMethodES256.Alg() {
		t.Fatalf("alg = %q, want ES256", parsed.Method.Alg())
	}
	if claims.PersonPK != "person_operator" || claims.AthletePK != "person_operator" {
		t.Fatalf("identity mismatch: %+v", claims)
	}
	if claims.ConversationID != "powerlifting:person_operator:lobechat:conv" || claims.WorkflowID != "workflow-1" {
		t.Fatalf("context mismatch: %+v", claims)
	}
	if claims.ID != resp.JTI {
		t.Fatalf("jti mismatch: claim=%q response=%q", claims.ID, resp.JTI)
	}
	if !slices.Equal(claims.Scope, jobtoken.AllReadOnlyScope()) {
		t.Fatalf("scope = %v, want all read-only operations", claims.Scope)
	}
	if claims.ExpiresAt.Unix() != resp.ExpiresAt.Unix() {
		t.Fatalf("expiry mismatch: claim=%v response=%v", claims.ExpiresAt.Time, resp.ExpiresAt)
	}
	now := time.Now()
	if !resp.ExpiresAt.After(now) || resp.ExpiresAt.After(now.Add(2*time.Minute)) {
		t.Fatalf("expiry out of range: %v", resp.ExpiresAt)
	}
}

func TestJobTokenAllowsAthleteOverrideAndScopeSubset(t *testing.T) {
	key, minter := testMinter(t)
	_, h := newTestServer(t, minter, "person_operator")
	rec := post(t, h, "/worker/job-token", map[string]any{
		"athlete_pk":      "person_athlete",
		"conversation_id": "conv-2",
		"scope":           []string{"weight_log_get", "session_get", "weight_log_get"},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 body=%s", rec.Code, rec.Body.String())
	}
	resp := decodeTokenResponse(t, rec)
	claims, _ := verifyJobToken(t, resp.Token, &key.PublicKey)
	if claims.PersonPK != "person_operator" || claims.AthletePK != "person_athlete" {
		t.Fatalf("identity mismatch: %+v", claims)
	}
	if !slices.Equal(claims.Scope, []string{"session_get", "weight_log_get"}) {
		t.Fatalf("scope = %v", claims.Scope)
	}
}

func TestJobTokenRejectsWriteOperation(t *testing.T) {
	_, minter := testMinter(t)
	_, h := newTestServer(t, minter, "person_operator")
	rec := post(t, h, "/worker/job-token", map[string]any{
		"scope": []string{"session_get", "session_patch"},
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400 body=%s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "not read-only") {
		t.Fatalf("error body = %s", rec.Body.String())
	}
}

func TestJobTokenUnconfiguredMinterReturns503(t *testing.T) {
	_, minter := testMinter(t)
	cases := []struct {
		name           string
		minter         *jobtoken.Minter
		operatorPerson string
	}{
		{name: "nil minter", minter: nil, operatorPerson: "person_operator"},
		{name: "empty operator", minter: minter, operatorPerson: ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			jobs := store.NewMemoryStore()
			h := NewHandler(jobs, testWorkerToken, time.Minute, tc.minter, tc.operatorPerson, nil)
			rec := post(t, h, "/worker/job-token", map[string]any{})
			if rec.Code != http.StatusServiceUnavailable {
				t.Fatalf("status = %d, want 503 body=%s", rec.Code, rec.Body.String())
			}
		})
	}
}
