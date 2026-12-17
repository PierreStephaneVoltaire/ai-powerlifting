package customexport

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeGoogleServer struct {
	mu                 sync.Mutex
	tokenForms         []url.Values
	revokeTokens       []string
	createBodies       []map[string]any
	batchBodies        []map[string]any
	batchRaws          [][]byte
	batchCount         int
	uploadRaws         [][]byte
	uploadContentTypes []string
}

func newFakeGoogleServer() *fakeGoogleServer {
	return &fakeGoogleServer{}
}

func respondJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func fixtureValues(sheet string) []any {
	switch sheet {
	case "Week 1":
		return []any{[]any{"=SUM(A1:A2)", "Name"}, []any{float64(5), float64(6)}}
	case "Week 2":
		return []any{[]any{"x"}}
	default:
		return []any{[]any{"z"}}
	}
}

func (f *fakeGoogleServer) handler(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	switch {
	case path == "/token" && r.Method == http.MethodPost:
		_ = r.ParseForm()
		f.mu.Lock()
		f.tokenForms = append(f.tokenForms, r.PostForm)
		f.mu.Unlock()
		payload := base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString([]byte(`{"email":"user@example.com","sub":"1234567890"}`))
		header := base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString([]byte(`{"alg":"RS256"}`))
		respondJSON(w, 200, map[string]any{
			"access_token":  "ya29.a0At",
			"refresh_token": "1//0abc",
			"expires_in":    3600,
			"id_token":      header + "." + payload + ".sig",
		})
	case path == "/revoke" && r.Method == http.MethodPost:
		_ = r.ParseForm()
		f.mu.Lock()
		f.revokeTokens = append(f.revokeTokens, r.PostForm.Get("token"))
		f.mu.Unlock()
		respondJSON(w, 200, map[string]any{})
	case path == "/v4/spreadsheets" && r.Method == http.MethodPost:
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.mu.Lock()
		f.createBodies = append(f.createBodies, body)
		f.mu.Unlock()
		sheetTitle := "Sheet1"
		if sheets, ok := body["sheets"].([]any); ok && len(sheets) > 0 {
			if props, ok := sheets[0].(map[string]any)["properties"].(map[string]any); ok {
				if v, ok := props["title"].(string); ok && v != "" {
					sheetTitle = v
				}
			}
		}
		title := ""
		if props, ok := body["properties"].(map[string]any); ok {
			title, _ = props["title"].(string)
		}
		respondJSON(w, 200, map[string]any{
			"spreadsheetId":  "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
			"spreadsheetUrl": "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit",
			"properties":     map[string]any{"title": title},
			"sheets":         []any{map[string]any{"properties": map[string]any{"sheetId": int64(0), "title": sheetTitle, "index": int64(0)}}},
		})
	case strings.HasPrefix(path, "/v4/spreadsheets/"):
		rest := strings.TrimPrefix(path, "/v4/spreadsheets/")
		id := strings.Split(rest, "/")[0]
		id = strings.Split(id, ":")[0]
		_ = id
		if strings.Contains(rest, ":batchUpdate") && r.Method == http.MethodPost {
			raw, _ := io.ReadAll(r.Body)
			var body map[string]any
			_ = json.Unmarshal(raw, &body)
			f.mu.Lock()
			f.batchBodies = append(f.batchBodies, body)
			f.batchRaws = append(f.batchRaws, raw)
			f.batchCount++
			f.mu.Unlock()
			var replies []any
			for _, req := range body["requests"].([]any) {
				m := req.(map[string]any)
				if add, ok := m["addSheet"].(map[string]any); ok {
					props := add["properties"].(map[string]any)
					replies = append(replies, map[string]any{"addSheet": map[string]any{"properties": map[string]any{"sheetId": props["sheetId"], "title": props["title"]}}})
				} else {
					replies = append(replies, map[string]any{})
				}
			}
			respondJSON(w, 200, map[string]any{"replies": replies})
			return
		}
		if strings.Contains(rest, "/values:batchGet") && r.Method == http.MethodGet {
			ranges := r.URL.Query()["ranges"]
			var valueRanges []any
			for _, rg := range ranges {
				values := fixtureValues(rangeSheetName(rg))
				valueRanges = append(valueRanges, map[string]any{"range": rg, "values": values})
			}
			respondJSON(w, 200, map[string]any{"valueRanges": valueRanges})
			return
		}
		respondJSON(w, 200, map[string]any{
			"properties": map[string]any{"title": "My Sheet"},
			"sheets": []any{
				map[string]any{
					"properties": map[string]any{"sheetId": int64(0), "title": "Week 1", "index": int64(0), "gridProperties": map[string]any{"rowCount": int64(1000), "columnCount": int64(26)}},
					"merges":     []any{map[string]any{"startRowIndex": float64(0), "endRowIndex": float64(2), "startColumnIndex": float64(0), "endColumnIndex": float64(2)}},
				},
				map[string]any{"properties": map[string]any{"sheetId": int64(1), "title": "Week 2", "index": int64(1), "gridProperties": map[string]any{"rowCount": int64(1000), "columnCount": int64(26)}}},
			},
			"protectedRanges": []any{map[string]any{"sheetId": int64(0), "range": map[string]any{"sheetId": int64(0), "startRowIndex": float64(5), "endRowIndex": float64(6), "startColumnIndex": float64(1), "endColumnIndex": float64(2)}}},
		})
	case (strings.HasPrefix(path, "/drive/v3/files") || strings.HasPrefix(path, "/upload/drive/v3/files")) && r.Method == http.MethodGet:
		_ = r.ParseForm()
		q := r.URL.Query().Get("q")
		_ = q
		respondJSON(w, 200, map[string]any{
			"files": []any{map[string]any{"id": "existing-folder-123", "webViewLink": "https://drive.google.com/drive/folders/existing-folder-123"}},
		})
	case (strings.HasPrefix(path, "/drive/v3/files") || strings.HasPrefix(path, "/upload/drive/v3/files")) && r.Method == http.MethodPost:
		if strings.Contains(r.URL.RawQuery, "uploadType=multipart") {
			raw, _ := io.ReadAll(r.Body)
			f.mu.Lock()
			f.uploadRaws = append(f.uploadRaws, raw)
			f.uploadContentTypes = append(f.uploadContentTypes, r.Header.Get("Content-Type"))
			f.mu.Unlock()
			respondJSON(w, 200, map[string]any{
				"id":          "video-file-456",
				"webViewLink": "https://drive.google.com/file/d/video-file-456/view",
			})
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		folderID := "new-folder-" + fmt.Sprintf("%d", time.Now().UnixNano())
		respondJSON(w, 200, map[string]any{
			"id":          folderID,
			"webViewLink": "https://drive.google.com/drive/folders/" + folderID,
		})
	default:
		http.NotFound(w, r)
	}
}

func lastBatch(f *fakeGoogleServer) map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.batchBodies[len(f.batchBodies)-1]
}

func lastBatchRaw(f *fakeGoogleServer) []byte {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.batchRaws[len(f.batchRaws)-1]
}

func lastUploadRaw(f *fakeGoogleServer) []byte {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.uploadRaws[len(f.uploadRaws)-1]
}

func lastUploadContentType(f *fakeGoogleServer) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.uploadContentTypes[len(f.uploadContentTypes)-1]
}

func updateCellReqs(body map[string]any) []map[string]any {
	var out []map[string]any
	for _, req := range body["requests"].([]any) {
		m := req.(map[string]any)
		if _, ok := m["updateCells"].(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

func addSheetReqs(body map[string]any) []map[string]any {
	var out []map[string]any
	for _, req := range body["requests"].([]any) {
		m := req.(map[string]any)
		if _, ok := m["addSheet"].(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

func TestDefaults(t *testing.T) {
	cfg := GoogleOAuthConfig{}
	d := cfg.withDefaults()
	if d.TokenURL != "https://oauth2.googleapis.com/token" {
		t.Errorf("unexpected TokenURL: %s", d.TokenURL)
	}
	if d.RevokeURL != "https://oauth2.googleapis.com/revoke" {
		t.Errorf("unexpected RevokeURL: %s", d.RevokeURL)
	}
	if d.DriveBaseURL != "https://www.googleapis.com" {
		t.Errorf("unexpected DriveBaseURL: %s", d.DriveBaseURL)
	}
	if d.SheetsBaseURL != "https://sheets.googleapis.com" {
		t.Errorf("unexpected SheetsBaseURL: %s", d.SheetsBaseURL)
	}
}

func TestGeneratePKCE(t *testing.T) {
	v1, c1 := GeneratePKCE()
	v2, c2 := GeneratePKCE()
	if v1 == "" || c1 == "" {
		t.Fatal("empty PKCE output")
	}
	if v1 == v2 || c1 == c2 {
		t.Error("PKCE output not random")
	}
	if strings.Contains(v1, "=") || strings.Contains(c1, "=") {
		t.Error("base64 padding must be stripped")
	}
	sum := sha256Of(v1)
	if c1 != sum {
		t.Errorf("challenge mismatch: got %s want %s", c1, sum)
	}
}

func sha256Of(s string) string {
	h := sha256.Sum256([]byte(s))
	return base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString(h[:])
}

func TestBuildAuthURL(t *testing.T) {
	cfg := GoogleOAuthConfig{ClientID: "client-id", RedirectURI: "https://app.example/cb"}
	u := BuildAuthURL(cfg, "state-123", "challenge-abc")
	parsed, err := url.Parse(u)
	if err != nil {
		t.Fatal(err)
	}
	q := parsed.Query()
	if q.Get("client_id") != "client-id" {
		t.Errorf("client_id: %s", q.Get("client_id"))
	}
	if q.Get("redirect_uri") != "https://app.example/cb" {
		t.Errorf("redirect_uri: %s", q.Get("redirect_uri"))
	}
	if q.Get("scope") != "https://www.googleapis.com/auth/drive.file openid email" {
		t.Errorf("scope: %s", q.Get("scope"))
	}
	if q.Get("access_type") != "offline" {
		t.Errorf("access_type: %s", q.Get("access_type"))
	}
	if q.Get("prompt") != "consent" {
		t.Errorf("prompt: %s", q.Get("prompt"))
	}
	if q.Get("response_type") != "code" {
		t.Errorf("response_type: %s", q.Get("response_type"))
	}
	if q.Get("state") != "state-123" {
		t.Errorf("state: %s", q.Get("state"))
	}
	if q.Get("code_challenge") != "challenge-abc" {
		t.Errorf("code_challenge: %s", q.Get("code_challenge"))
	}
	if q.Get("code_challenge_method") != "S256" {
		t.Errorf("code_challenge_method: %s", q.Get("code_challenge_method"))
	}
}

func TestEncryptDecryptRoundTrip(t *testing.T) {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatal(err)
	}
	ct, nonce, err := EncryptRefreshToken(key, "k1", "person-1", "refresh-token-abc")
	if err != nil {
		t.Fatal(err)
	}
	pt, err := DecryptRefreshToken(key, "k1", "person-1", ct, nonce)
	if err != nil {
		t.Fatal(err)
	}
	if pt != "refresh-token-abc" {
		t.Errorf("round trip mismatch: %s", pt)
	}
}

func TestEncryptDecrypt_AADMismatch(t *testing.T) {
	key := make([]byte, 32)
	ct, nonce, err := EncryptRefreshToken(key, "k1", "person-1", "refresh-token-abc")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := DecryptRefreshToken(key, "k2", "person-1", ct, nonce); err == nil {
		t.Error("expected error for wrong kid")
	}
	if _, err := DecryptRefreshToken(key, "k1", "person-2", ct, nonce); err == nil {
		t.Error("expected error for wrong personPK")
	}
}

func TestEncryptDecrypt_Tampered(t *testing.T) {
	key := make([]byte, 32)
	ct, nonce, err := EncryptRefreshToken(key, "k1", "person-1", "refresh-token-abc")
	if err != nil {
		t.Fatal(err)
	}
	ctBytes, _ := base64.StdEncoding.DecodeString(ct)
	ctBytes[len(ctBytes)-1] ^= 0xFF
	if _, err := DecryptRefreshToken(key, "k1", "person-1", base64.StdEncoding.EncodeToString(ctBytes), nonce); err == nil {
		t.Error("expected error for tampered ciphertext")
	}
}

func TestExchangeCode(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{
		ClientID:     "client-id",
		ClientSecret: "client-secret",
		RedirectURI:  ts.URL + "/callback",
		TokenURL:     ts.URL + "/token",
	}
	result, err := ExchangeCode(context.Background(), cfg, &http.Client{}, "auth-code", "verifier-123")
	if err != nil {
		t.Fatal(err)
	}
	if result.AccessToken != "ya29.a0At" {
		t.Errorf("access_token: %s", result.AccessToken)
	}
	if result.RefreshToken != "1//0abc" {
		t.Errorf("refresh_token: %s", result.RefreshToken)
	}
	if result.ExpiresIn != 3600 {
		t.Errorf("expires_in: %d", result.ExpiresIn)
	}
	if result.Email != "user@example.com" {
		t.Errorf("email: %s", result.Email)
	}
	if result.Sub != "1234567890" {
		t.Errorf("sub: %s", result.Sub)
	}
	f.mu.Lock()
	form := f.tokenForms[0]
	f.mu.Unlock()
	if form.Get("grant_type") != "authorization_code" {
		t.Errorf("grant_type: %s", form.Get("grant_type"))
	}
	if form.Get("code") != "auth-code" {
		t.Errorf("code: %s", form.Get("code"))
	}
	if form.Get("code_verifier") != "verifier-123" {
		t.Errorf("code_verifier: %s", form.Get("code_verifier"))
	}
	if form.Get("redirect_uri") != ts.URL+"/callback" {
		t.Errorf("redirect_uri: %s", form.Get("redirect_uri"))
	}
	if form.Get("client_id") != "client-id" {
		t.Errorf("client_id: %s", form.Get("client_id"))
	}
}

func TestExchangeCode_ServerError(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		respondJSON(w, 400, map[string]any{"error": "invalid_grant", "error_description": "bad code"})
	}))
	defer ts.Close()
	cfg := GoogleOAuthConfig{ClientID: "id", ClientSecret: "secret", TokenURL: ts.URL}
	if _, err := ExchangeCode(context.Background(), cfg, &http.Client{}, "code", "verifier"); err == nil {
		t.Error("expected error for failed token exchange")
	}
}

func TestRefreshAccessToken(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{ClientID: "id", ClientSecret: "secret", TokenURL: ts.URL + "/token"}
	result, err := RefreshAccessToken(context.Background(), cfg, &http.Client{}, "refresh-token")
	if err != nil {
		t.Fatal(err)
	}
	if result.AccessToken != "ya29.a0At" || result.ExpiresIn != 3600 {
		t.Errorf("unexpected refresh result: %+v", result)
	}
}

func TestRefreshAccessToken_InvalidGrant(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		respondJSON(w, 400, map[string]any{"error": "invalid_grant"})
	}))
	defer ts.Close()
	cfg := GoogleOAuthConfig{TokenURL: ts.URL}
	if _, err := RefreshAccessToken(context.Background(), cfg, &http.Client{}, "bad"); !errors.Is(err, ErrGoogleInvalidGrant) {
		t.Errorf("expected ErrGoogleInvalidGrant, got %v", err)
	}
}

func TestRefreshAccessToken_OtherError(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		respondJSON(w, 400, map[string]any{"error": "invalid_request"})
	}))
	defer ts.Close()
	cfg := GoogleOAuthConfig{TokenURL: ts.URL}
	if _, err := RefreshAccessToken(context.Background(), cfg, &http.Client{}, "bad"); errors.Is(err, ErrGoogleInvalidGrant) {
		t.Error("did not expect ErrGoogleInvalidGrant")
	}
}

func TestRevokeToken(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{RevokeURL: ts.URL + "/revoke"}
	if err := RevokeToken(context.Background(), cfg, &http.Client{}, "token-abc"); err != nil {
		t.Fatal(err)
	}
	f.mu.Lock()
	tokens := f.revokeTokens
	f.mu.Unlock()
	if len(tokens) != 1 || tokens[0] != "token-abc" {
		t.Errorf("revoke tokens: %v", tokens)
	}
}

func TestRevokeToken_Error(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		respondJSON(w, 401, map[string]any{})
	}))
	defer ts.Close()
	cfg := GoogleOAuthConfig{RevokeURL: ts.URL}
	if err := RevokeToken(context.Background(), cfg, &http.Client{}, "token"); err == nil {
		t.Error("expected error on revoke failure")
	}
}

func TestCreateSpreadsheet(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	ref, err := CreateSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", "My Sheet", []string{"Week 1"})
	if err != nil {
		t.Fatal(err)
	}
	if ref.ID != "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms" {
		t.Errorf("id: %s", ref.ID)
	}
	if ref.Title != "My Sheet" {
		t.Errorf("title: %s", ref.Title)
	}
	if ref.URL != "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit" {
		t.Errorf("url: %s", ref.URL)
	}
	f.mu.Lock()
	body := f.createBodies[0]
	f.mu.Unlock()
	if props, ok := body["properties"].(map[string]any); !ok || props["title"] != "My Sheet" {
		t.Errorf("missing title in create body: %v", body["properties"])
	}
	sheets := body["sheets"].([]any)
	first := sheets[0].(map[string]any)["properties"].(map[string]any)
	if first["title"] != "Week 1" {
		t.Errorf("first sheet title: %v", first["title"])
	}
}

func TestInspectSpreadsheet(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	remote, err := InspectSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", "1abc")
	if err != nil {
		t.Fatal(err)
	}
	if remote.ID != "1abc" {
		t.Errorf("id: %s", remote.ID)
	}
	if len(remote.Sheets) != 2 {
		t.Fatalf("expected 2 sheets, got %d", len(remote.Sheets))
	}
	if remote.Sheets[0].SheetID != 0 || remote.Sheets[0].Title != "Week 1" {
		t.Errorf("sheet0: %+v", remote.Sheets[0])
	}
	if remote.Sheets[1].SheetID != 1 || remote.Sheets[1].Title != "Week 2" {
		t.Errorf("sheet1: %+v", remote.Sheets[1])
	}
	if len(remote.Sheets[0].MergedRanges) != 1 || remote.Sheets[0].MergedRanges[0] != "A1:B2" {
		t.Errorf("merged ranges: %v", remote.Sheets[0].MergedRanges)
	}
	if len(remote.Sheets[0].ProtectedRanges) != 1 || remote.Sheets[0].ProtectedRanges[0] != "B6:B6" {
		t.Errorf("protected ranges: %v", remote.Sheets[0].ProtectedRanges)
	}
	if !remote.FormulaCells["Week 1"]["A1"] {
		t.Error("expected A1 to be a live formula cell")
	}
	if remote.FormulaCells["Week 1"]["B1"] {
		t.Error("expected B1 to not be a formula cell")
	}
	if len(remote.FormulaCells["Week 2"]) != 0 {
		t.Errorf("unexpected formula cells for Week 2: %v", remote.FormulaCells["Week 2"])
	}
}

func TestSyncSpreadsheet_ReplaceSheet(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	dest := DestinationConfig{Provider: "google_sheets", SpreadsheetID: "1abc", WriteMode: "replace_sheet"}
	spec := CustomExportSpec{Layout: CustomExportLayout{Mode: "one_sheet_per_week", WeekSheetPattern: "Week {week}", TemplateWeekSheet: "Week 1"}}
	rows := map[string][][]any{"1": {{"skip-me", float64(100.5)}, {"Sun", float64(200)}}}
	hashes := map[string]string{"1": "sha256:stale"}
	result, err := SyncSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", dest, spec, rows, hashes)
	if err != nil {
		t.Fatal(err)
	}
	body := lastBatch(f)
	if len(addSheetReqs(body)) != 0 {
		t.Error("replace_sheet on existing tab must not addSheet")
	}
	reqs := updateCellReqs(body)
	if len(reqs) != 1 {
		t.Fatalf("expected 1 updateCells request, got %d", len(reqs))
	}
	uc := reqs[0]["updateCells"].(map[string]any)
	rng := uc["range"].(map[string]any)
	if rng["sheetId"] != float64(0) || rng["endRowIndex"] != float64(2) || rng["endColumnIndex"] != float64(2) {
		t.Errorf("unexpected range: %v", rng)
	}
	gridRows := uc["rows"].([]any)
	row0 := gridRows[0].(map[string]any)["values"].([]any)
	if len(row0) != 1 {
		t.Errorf("expected formula cell A1 to be skipped, got %d values", len(row0))
	}
	nv := row0[0].(map[string]any)["userEnteredValue"].(map[string]any)["numberValue"]
	if nv != float64(100.5) {
		t.Errorf("expected numberValue 100.5, got %v", nv)
	}
	row1 := gridRows[1].(map[string]any)["values"].([]any)
	if len(row1) != 2 {
		t.Errorf("expected 2 values in row 2, got %d", len(row1))
	}
	if uc["fields"] != "userEnteredValue" {
		t.Errorf("fields must be userEnteredValue, got %v", uc["fields"])
	}
	raw := string(lastBatchRaw(f))
	if strings.Contains(raw, "skip-me") || strings.Contains(raw, "=SUM") {
		t.Error("live formula cell must not be written")
	}
	if result.Spreadsheet.ID != "1abc" || result.Spreadsheet.Title != "My Sheet" {
		t.Errorf("spreadsheet ref: %+v", result.Spreadsheet)
	}
	if len(result.WeeksSynced) != 1 || result.WeeksSynced[0] != "1" {
		t.Errorf("weeks synced: %v", result.WeeksSynced)
	}
}

func TestSyncSpreadsheet_AddSheet(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	dest := DestinationConfig{Provider: "google_sheets", SpreadsheetID: "1abc", WriteMode: "add_sheet"}
	spec := CustomExportSpec{Layout: CustomExportLayout{Mode: "one_sheet_per_week", WeekSheetPattern: "Week {week}", TemplateWeekSheet: "Week 1"}}
	rows := map[string][][]any{"1": {{"A", float64(1)}}}
	result, err := SyncSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", dest, spec, rows, nil)
	if err != nil {
		t.Fatal(err)
	}
	body := lastBatch(f)
	adds := addSheetReqs(body)
	if len(adds) != 1 {
		t.Fatalf("expected 1 addSheet request, got %d", len(adds))
	}
	props := adds[0]["addSheet"].(map[string]any)["properties"].(map[string]any)
	if props["title"] != "Week 1 (2)" {
		t.Errorf("disambiguated title: %v", props["title"])
	}
	newID := props["sheetId"]
	reqs := updateCellReqs(body)
	if len(reqs) != 1 {
		t.Fatalf("expected 1 updateCells request, got %d", len(reqs))
	}
	rng := reqs[0]["updateCells"].(map[string]any)["range"].(map[string]any)
	if rng["sheetId"] != newID {
		t.Errorf("updateCells sheetId %v != addSheet sheetId %v", rng["sheetId"], newID)
	}
	raw := string(lastBatchRaw(f))
	if !strings.Contains(raw, "Week 1 (2)") {
		t.Error("expected disambiguated sheet name in batch body")
	}
	if len(result.WeeksSynced) != 1 || result.WeeksSynced[0] != "1" {
		t.Errorf("weeks synced: %v", result.WeeksSynced)
	}
	if len(result.SheetsAdded) != 1 || result.SheetsAdded[0] != "Week 1 (2)" {
		t.Errorf("sheets added: %v", result.SheetsAdded)
	}
}

func TestSyncSpreadsheet_SyncMissingWeeks(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	dest := DestinationConfig{Provider: "google_sheets", SpreadsheetID: "1abc", WriteMode: "sync_missing_weeks"}
	spec := CustomExportSpec{Layout: CustomExportLayout{Mode: "one_sheet_per_week", WeekSheetPattern: "Week {week}", TemplateWeekSheet: "Week 1"}}
	r1 := [][]any{{"Sat", float64(1)}}
	r2 := [][]any{{"Tue", float64(2)}}
	rows := map[string][][]any{"1": r1, "2": r2}
	hashes := map[string]string{"1": contentHash(r1)}
	result, err := SyncSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", dest, spec, rows, hashes)
	if err != nil {
		t.Fatal(err)
	}
	body := lastBatch(f)
	reqs := updateCellReqs(body)
	if len(reqs) != 1 {
		t.Fatalf("expected 1 updateCells request (changed/new week only), got %d", len(reqs))
	}
	rng := reqs[0]["updateCells"].(map[string]any)["range"].(map[string]any)
	if rng["sheetId"] != float64(1) {
		t.Errorf("expected write to Week 2 (sheetId 1), got %v", rng["sheetId"])
	}
	raw := string(lastBatchRaw(f))
	if strings.Contains(raw, "Sat") {
		t.Error("unchanged past week must be skipped")
	}
	if len(result.WeeksSynced) != 1 || result.WeeksSynced[0] != "2" {
		t.Errorf("weeks synced: %v", result.WeeksSynced)
	}
	if len(result.WeeksSkipped) != 1 || result.WeeksSkipped[0] != "1" {
		t.Errorf("weeks skipped: %v", result.WeeksSkipped)
	}
}

func TestSyncSpreadsheet_SyncMissingWeeks_NewTab(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	dest := DestinationConfig{Provider: "google_sheets", SpreadsheetID: "1abc", WriteMode: "sync_missing_weeks"}
	spec := CustomExportSpec{Layout: CustomExportLayout{Mode: "one_sheet_per_week", WeekSheetPattern: "Week {week}", TemplateWeekSheet: "Week 1"}}
	rows := map[string][][]any{"3": {{"X"}}}
	result, err := SyncSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", dest, spec, rows, nil)
	if err != nil {
		t.Fatal(err)
	}
	body := lastBatch(f)
	if len(addSheetReqs(body)) != 1 {
		t.Error("missing tab must be added")
	}
	props := addSheetReqs(body)[0]["addSheet"].(map[string]any)["properties"].(map[string]any)
	if props["title"] != "Week 3" {
		t.Errorf("new tab title: %v", props["title"])
	}
	reqs := updateCellReqs(body)
	if len(reqs) != 1 {
		t.Errorf("expected 1 updateCells request, got %d", len(reqs))
	}
	if len(result.WeeksSynced) != 1 || result.WeeksSynced[0] != "3" {
		t.Errorf("weeks synced: %v", result.WeeksSynced)
	}
}

func TestSyncSpreadsheet_AllSkipped(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	dest := DestinationConfig{Provider: "google_sheets", SpreadsheetID: "1abc", WriteMode: "sync_missing_weeks"}
	spec := CustomExportSpec{Layout: CustomExportLayout{Mode: "one_sheet_per_week", WeekSheetPattern: "Week {week}", TemplateWeekSheet: "Week 1"}}
	r1 := [][]any{{"Sat", float64(1)}}
	r2 := [][]any{{"Tue", float64(2)}}
	rows := map[string][][]any{"1": r1, "2": r2}
	hashes := map[string]string{"1": contentHash(r1), "2": contentHash(r2)}
	result, err := SyncSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", dest, spec, rows, hashes)
	if err != nil {
		t.Fatal(err)
	}
	if f.batchCount != 0 {
		t.Errorf("expected no batchUpdate call when nothing changed, got %d", f.batchCount)
	}
	if len(result.WeeksSkipped) != 2 || result.WeeksSkipped[0] != "1" || result.WeeksSkipped[1] != "2" {
		t.Errorf("weeks skipped: %v", result.WeeksSkipped)
	}
	if len(result.WeeksSynced) != 0 {
		t.Errorf("weeks synced: %v", result.WeeksSynced)
	}
}

func TestSyncSpreadsheet_UnsupportedMode(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{SheetsBaseURL: ts.URL}
	dest := DestinationConfig{Provider: "google_sheets", SpreadsheetID: "1abc", WriteMode: "weird"}
	if _, err := SyncSpreadsheet(context.Background(), cfg, &http.Client{}, "access-token", dest, CustomExportSpec{}, map[string][][]any{"1": {{"x"}}}, nil); err == nil {
		t.Error("expected error for unsupported write mode")
	}
}

func TestEnsureDriveFolder_CreateAndReuse(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{DriveBaseURL: ts.URL}
	ctx := context.Background()
	client := ts.Client()
	token := "test-token"

	folderID1, folderURL1, err := EnsureDriveFolder(ctx, cfg, client, token, "parent-123", "Test Folder")
	if err != nil {
		t.Fatalf("first create failed: %v", err)
	}
	if folderID1 == "" || folderURL1 == "" {
		t.Fatal("expected non-empty folder ID and URL")
	}

	folderID2, folderURL2, err := EnsureDriveFolder(ctx, cfg, client, token, "parent-123", "Test Folder")
	if err != nil {
		t.Fatalf("second call (reuse) failed: %v", err)
	}
	if folderID2 != folderID1 || folderURL2 != folderURL1 {
		t.Errorf("expected same folder on reuse: got %s/%s vs %s/%s", folderID2, folderURL2, folderID1, folderURL1)
	}
}

func TestEnsureVideoFolderHierarchy(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{DriveBaseURL: ts.URL}
	ctx := context.Background()
	client := ts.Client()
	token := "test-token"
	cache := make(map[string]string)

	dayID, dayURL, err := EnsureVideoFolderHierarchy(ctx, cfg, client, token, "base-123", "MyProgram", 3, "Monday", cache)
	if err != nil {
		t.Fatalf("ensure hierarchy failed: %v", err)
	}
	if dayID == "" || dayURL == "" {
		t.Fatal("expected non-empty day folder ID and URL")
	}
	if !strings.Contains(dayURL, dayID) {
		t.Errorf("day URL should contain folder ID: %s", dayURL)
	}
	if len(cache) != 3 {
		t.Errorf("expected 3 cached entries (program, week, day), got %d", len(cache))
	}

	dayID2, dayURL2, err := EnsureVideoFolderHierarchy(ctx, cfg, client, token, "base-123", "MyProgram", 3, "Monday", cache)
	if err != nil {
		t.Fatalf("second call failed: %v", err)
	}
	if dayID2 != dayID || dayURL2 != dayURL {
		t.Errorf("expected cached result on second call")
	}
	if len(cache) != 3 {
		t.Errorf("cache should not grow on reuse, got %d", len(cache))
	}
}

func TestUploadDriveVideo(t *testing.T) {
	f := newFakeGoogleServer()
	ts := httptest.NewServer(http.HandlerFunc(f.handler))
	defer ts.Close()
	cfg := GoogleOAuthConfig{DriveBaseURL: ts.URL}
	ctx := context.Background()
	client := ts.Client()
	token := "test-token"
	videoData := []byte("fake video content")

	ref, err := UploadDriveVideo(ctx, cfg, client, token, "folder-123", "test.mp4", "video/mp4", videoData)
	if err != nil {
		t.Fatalf("upload failed: %v", err)
	}
	if ref.DriveFileID == "" || ref.WebViewLink == "" {
		t.Fatal("expected non-empty file ID and web view link")
	}
	if ref.FolderID != "folder-123" {
		t.Errorf("expected folder ID to match parent: %s", ref.FolderID)
	}
	if ref.Filename != "test.mp4" {
		t.Errorf("expected filename to be preserved: %s", ref.Filename)
	}

	contentType := lastUploadContentType(f)
	if !strings.HasPrefix(contentType, "multipart/related; boundary=") {
		t.Errorf("expected multipart/related content type, got %q", contentType)
	}
	boundary := strings.TrimPrefix(contentType, "multipart/related; boundary=")
	reader := multipart.NewReader(bytes.NewReader(lastUploadRaw(f)), boundary)
	part1, err := reader.NextPart()
	if err != nil {
		t.Fatalf("expected metadata part: %v", err)
	}
	if part1.Header.Get("Content-Type") != "application/json; charset=UTF-8" {
		t.Errorf("expected part 1 content type application/json, got %q", part1.Header.Get("Content-Type"))
	}
	raw1, _ := io.ReadAll(part1)
	var meta map[string]any
	if err := json.Unmarshal(raw1, &meta); err != nil {
		t.Fatalf("expected part 1 to be JSON metadata: %v", err)
	}
	if meta["name"] != "test.mp4" {
		t.Errorf("expected metadata name test.mp4, got %v", meta["name"])
	}
	parents, _ := meta["parents"].([]any)
	if len(parents) != 1 || parents[0] != "folder-123" {
		t.Errorf("expected metadata parents [folder-123], got %v", meta["parents"])
	}
	part2, err := reader.NextPart()
	if err != nil {
		t.Fatalf("expected data part: %v", err)
	}
	raw2, _ := io.ReadAll(part2)
	if string(raw2) != string(videoData) {
		t.Error("expected part 2 body to equal upload data")
	}
}
