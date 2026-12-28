package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
	"github.com/xuri/excelize/v2"

	"powerlifting/export/internal/apperr"
	"powerlifting/export/internal/auth"
	"powerlifting/export/internal/contract"
	"powerlifting/export/internal/customexport"
	"powerlifting/export/internal/hydration"
)

type customExportStore struct {
	items           map[string]map[string]any
	puts            []map[string]any
	condition       string
	conditionValues map[string]types.AttributeValue
}

func newCustomExportStore() *customExportStore {
	return &customExportStore{items: map[string]map[string]any{}}
}

func customExportStoreKey(pk, sk string) string {
	return pk + "|" + sk
}

func (s *customExportStore) Get(_ context.Context, pk, sk string) (map[string]any, error) {
	item := s.items[customExportStoreKey(pk, sk)]
	if item == nil {
		return nil, nil
	}
	return copyItem(item), nil
}

func (s *customExportStore) Put(_ context.Context, item map[string]any) error {
	copied := copyItem(item)
	s.items[customExportStoreKey(stringValue(copied["pk"]), stringValue(copied["sk"]))] = copied
	s.puts = append(s.puts, copied)
	return nil
}

func (s *customExportStore) PutConditional(_ context.Context, item map[string]any, condition string, values map[string]types.AttributeValue) error {
	s.condition = condition
	s.conditionValues = values
	return s.Put(context.Background(), item)
}

func (s *customExportStore) QueryPrefix(_ context.Context, pk, prefix string) ([]map[string]any, error) {
	keys := make([]string, 0, len(s.items))
	for key := range s.items {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	out := []map[string]any{}
	for _, key := range keys {
		item := s.items[key]
		if stringValue(item["pk"]) == pk && strings.HasPrefix(stringValue(item["sk"]), prefix) {
			out = append(out, copyItem(item))
		}
	}
	return out, nil
}

func (s *customExportStore) Competitions(context.Context, string) ([]map[string]any, error) {
	return nil, nil
}

func (s *customExportStore) Programs(context.Context, string) ([]map[string]any, error) {
	return nil, nil
}

func copyItem(item map[string]any) map[string]any {
	copied := make(map[string]any, len(item))
	for key, value := range item {
		copied[key] = value
	}
	return copied
}

func stringValue(value any) string {
	text, _ := value.(string)
	return text
}

type customExportStates struct {
	records map[string]map[string]any
	ttl     time.Duration
}

func newCustomExportStates() *customExportStates {
	return &customExportStates{records: map[string]map[string]any{}}
}

func (s *customExportStates) PutState(_ context.Context, key string, record map[string]any, ttl time.Duration) error {
	s.records[key] = copyItem(record)
	s.ttl = ttl
	return nil
}

func (s *customExportStates) TakeState(_ context.Context, key string) (map[string]any, error) {
	record, ok := s.records[key]
	if !ok {
		return nil, nil
	}
	delete(s.records, key)
	return record, nil
}

type customExportDesigner struct {
	request customexport.DesignerRequest
	verdict *customexport.DecisionVerdict
}

func (d *customExportDesigner) ValidateAndCompile(_ context.Context, request customexport.DesignerRequest) (*customexport.DecisionVerdict, error) {
	d.request = request
	if d.verdict != nil {
		return d.verdict, nil
	}
	spec := customExportTestSpec()
	return &customexport.DecisionVerdict{Valid: true, Confidence: "high", Blockers: []string{}, Warnings: []string{}, Spec: &spec}, nil
}

type customExportTemplates struct {
	stored map[string][]byte
}

func (t *customExportTemplates) PutTemplate(_ context.Context, personPK, exportID, version, name string, data []byte) error {
	if t.stored == nil {
		t.stored = map[string][]byte{}
	}
	t.stored[personPK+"/"+exportID+"/"+version+"/"+name] = data
	return nil
}

func (t *customExportTemplates) GetTemplate(_ context.Context, personPK, exportID, version, name string) ([]byte, error) {
	data := t.stored[personPK+"/"+exportID+"/"+version+"/"+name]
	if data == nil {
		return nil, errors.New("template not found")
	}
	return data, nil
}
func customExportTestSpec() customexport.CustomExportSpec {
	return customexport.CustomExportSpec{
		Version:  1,
		Format:   "md",
		Datasets: customexport.CustomExportDatasets{Sessions: true},
		Layout:   customexport.CustomExportLayout{Mode: "single_sheet"},
		Mappings: []customexport.CustomExportMapping{
			{
				Dataset:        "sessions",
				SheetTarget:    "Export",
				Granularity:    "session",
				GroupBy:        "flat",
				OverflowPolicy: "truncate_with_warning",
				Columns: []customexport.CustomExportColumnMapping{
					{Col: "A", Header: "date", Field: "session.date"},
					{Col: "B", Header: "lift", Field: "exercise.name"},
				},
			},
		},
	}
}

func customExportSpecArgs(t *testing.T, spec customexport.CustomExportSpec) map[string]any {
	t.Helper()
	raw, err := json.Marshal(spec)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]any{}
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func customExportTestProgram() map[string]any {
	return map[string]any{
		"sessions": []any{
			map[string]any{
				"id": "session-one", "date": "2026-11-02", "week_number": int64(1), "day": "Sat",
				"block": "active", "status": "completed", "completed": true, "body_weight_kg": 90.0,
				"notes": "private session note",
				"exercises": []any{
					map[string]any{"name": "Squat", "sets": int64(3), "reps": int64(5), "kg": 150.0, "rpe": 7.5, "notes": "private exercise note"},
				},
			},
			map[string]any{
				"id": "session-two", "date": "2026-11-09", "week_number": int64(2), "day": "Sat",
				"block": "active", "status": "planned", "completed": false,
				"exercises": []any{
					map[string]any{"name": "Bench", "sets": int64(2), "reps": int64(8), "kg": 100.0, "rpe": 6.0},
				},
			},
		},
		"supplements": []any{
			map[string]any{"name": "Creatine", "dose": "5g", "timing": "daily", "block_id": "active", "phase": "base"},
		},
		"diet_notes": []any{
			map[string]any{"date": "2026-11-02", "notes": "shared diet note"},
			map[string]any{"date": "2026-11-02", "notes": "secret diet note", "private": true},
		},
	}
}

func customExportTestService(t *testing.T, access map[string]any) (*Service, *customExportStore, *customExportDesigner, *customExportStates) {
	t.Helper()
	registry, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	storage := newCustomExportStore()
	states := newCustomExportStates()
	designer := &customExportDesigner{}
	svc := New(registry, accessValue(access), storage, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
	svc.Programs = testLoader{program: customExportTestProgram()}
	svc.Designer = designer
	svc.States = states
	svc.Templates = &customExportTemplates{}
	svc.Now = func() time.Time { return time.Date(2026, 12, 16, 8, 0, 0, 0, time.UTC) }
	return svc, storage, designer, states
}

func expectStatus(t *testing.T, err error, status int) {
	t.Helper()
	var typed *apperr.Error
	if !errors.As(err, &typed) || typed.Status != status {
		t.Fatalf("expected status %d, got %v", status, err)
	}
}

func TestCustomExportRequiresExplicitAiUseForSelf(t *testing.T) {
	svc, _, _, _ := customExportTestService(t, map[string]any{"is_self": true, "permissions": []any{"sessions:read", "program:read", "weight-log:read"}})
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	spec := customExportSpecArgs(t, customExportTestSpec())
	for _, operation := range []struct {
		name string
		args map[string]any
	}{
		{"custom_export_fields", map[string]any{}},
		{"custom_export_list", map[string]any{}},
		{"custom_export_get", map[string]any{"export_id": "missing"}},
		{"custom_export_validate", map[string]any{}},
		{"custom_export_save", map[string]any{"spec": spec}},
		{"custom_export_delete", map[string]any{"export_id": "missing"}},
		{"custom_export_preview", map[string]any{"spec": spec}},
		{"custom_export_run", map[string]any{"spec": spec}},
		{"custom_export_gdrive_auth_url", map[string]any{"person_pk": "person", "cookie_nonce": "nonce", "return_to": "/custom-exports"}},
		{"custom_export_gdrive_callback", map[string]any{"code": "code", "state": "state", "cookie_nonce": "nonce", "person_pk": "person"}},
		{"custom_export_gdrive_picker_token", map[string]any{}},
		{"custom_export_gdrive_create_sheet", map[string]any{}},
	} {
		_, err := svc.Call(context.Background(), operation.name, operation.args, caller)
		expectStatus(t, err, http.StatusForbidden)
	}
}

func TestCustomExportLifecycleWithAiUse(t *testing.T) {
	svc, storage, designer, _ := customExportTestService(t, map[string]any{"permissions": []any{"ai:use", "sessions:read", "program:read", "weight-log:read"}})
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	ctx := context.Background()

	fields, err := svc.Call(ctx, "custom_export_fields", map[string]any{}, caller)
	if err != nil {
		t.Fatalf("fields: %v", err)
	}
	catalog, _ := fields.(map[string]any)["fields"].(map[string]any)
	if entries, _ := catalog["sessions"].([]any); len(entries) == 0 {
		t.Fatalf("expected session fields in catalog, got %#v", catalog)
	}

	validated, err := svc.Call(ctx, "custom_export_validate", map[string]any{"instructions": "weekly plan", "datasets": map[string]any{"sessions": true}}, caller)
	if err != nil {
		t.Fatalf("validate: %v", err)
	}
	verdict, _ := validated.(map[string]any)["verdict"].(*customexport.DecisionVerdict)
	if verdict == nil || !verdict.Valid {
		t.Fatalf("expected valid verdict, got %#v", validated)
	}
	if designer.request.Instructions != "weekly plan" {
		t.Fatalf("expected instructions forwarded, got %q", designer.request.Instructions)
	}

	saved, err := svc.Call(ctx, "custom_export_save", map[string]any{"spec": customExportSpecArgs(t, customExportTestSpec()), "name": "Peaking Plan"}, caller)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	exportID, _ := saved.(map[string]any)["export_id"].(string)
	if exportID == "" {
		t.Fatalf("expected export_id, got %#v", saved)
	}
	stored, ok := storage.items["person|custom_export#"+exportID]
	if !ok || stringValue(stored["deleted_at"]) != "" {
		t.Fatalf("expected stored definition, got %#v", storage.items)
	}

	listing, err := svc.Call(ctx, "custom_export_list", map[string]any{}, caller)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if items, _ := listing.(map[string]any)["items"].([]any); len(items) != 1 {
		t.Fatalf("expected one definition, got %#v", listing)
	}

	fetched, err := svc.Call(ctx, "custom_export_get", map[string]any{"export_id": exportID}, caller)
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	definition, _ := fetched.(map[string]any)["definition"].(map[string]any)
	if definition["export_id"] != exportID || definition["name"] != "Peaking Plan" {
		t.Fatalf("unexpected definition %#v", definition)
	}

	preview, err := svc.Call(ctx, "custom_export_preview", map[string]any{"export_id": exportID}, caller)
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	if preview.(map[string]any)["truncated"] != true {
		t.Fatalf("expected truncated preview, got %#v", preview)
	}

	run, err := svc.Call(ctx, "custom_export_run", map[string]any{"export_id": exportID}, caller)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	output := run.(map[string]any)
	content, err := base64.StdEncoding.DecodeString(output["content_base64"].(string))
	if err != nil {
		t.Fatalf("decode content: %v", err)
	}
	for _, expected := range []string{"2026-11-02", "Squat", "Bench"} {
		if !strings.Contains(string(content), expected) {
			t.Fatalf("expected %q in export output: %s", expected, content)
		}
	}
	if output["format"] != "md" || output["mime_type"] != "text/markdown" {
		t.Fatalf("unexpected run metadata %#v", output)
	}

	removed, err := svc.Call(ctx, "custom_export_delete", map[string]any{"export_id": exportID}, caller)
	if err != nil {
		t.Fatalf("delete: %v", err)
	}
	if removed.(map[string]any)["deleted"] != true {
		t.Fatalf("expected deleted flag, got %#v", removed)
	}
	if stringValue(storage.items["person|custom_export#"+exportID]["deleted_at"]) == "" {
		t.Fatal("expected soft-deleted definition")
	}
	listing, err = svc.Call(ctx, "custom_export_list", map[string]any{}, caller)
	if err != nil {
		t.Fatalf("list after delete: %v", err)
	}
	if items, _ := listing.(map[string]any)["items"].([]any); len(items) != 0 {
		t.Fatalf("expected empty listing, got %#v", listing)
	}
	_, err = svc.Call(ctx, "custom_export_get", map[string]any{"export_id": exportID}, caller)
	expectStatus(t, err, http.StatusNotFound)
}

func TestCustomExportPreviewStripsPrivateNotesForDelegates(t *testing.T) {
	svc, _, _, _ := customExportTestService(t, map[string]any{"is_self": false, "permissions": []any{"ai:use", "sessions:read", "program:read"}})
	spec := customexport.CustomExportSpec{
		Version:  1,
		Format:   "md",
		Datasets: customexport.CustomExportDatasets{Sessions: true, Logs: true},
		Layout:   customexport.CustomExportLayout{Mode: "single_sheet"},
		Mappings: []customexport.CustomExportMapping{
			{
				Dataset: "logs", SheetTarget: "Export", Granularity: "session", GroupBy: "flat", OverflowPolicy: "truncate_with_warning",
				Columns: []customexport.CustomExportColumnMapping{{Col: "A", Header: "note", Field: "log.content"}},
			},
			{
				Dataset: "sessions", SheetTarget: "Export", Granularity: "session", GroupBy: "flat", OverflowPolicy: "truncate_with_warning",
				Columns: []customexport.CustomExportColumnMapping{{Col: "A", Header: "notes", Field: "session.session_notes"}},
			},
		},
	}
	run, err := svc.Call(context.Background(), "custom_export_run", map[string]any{"spec": customExportSpecArgs(t, spec)}, auth.Caller{Person: "coach", Athlete: "athlete"})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	content, err := base64.StdEncoding.DecodeString(run.(map[string]any)["content_base64"].(string))
	if err != nil {
		t.Fatalf("decode content: %v", err)
	}
	if !strings.Contains(string(content), "shared diet note") {
		t.Fatalf("expected shared note in output: %s", content)
	}
	for _, secret := range []string{"secret diet note", "private session note"} {
		if strings.Contains(string(content), secret) {
			t.Fatalf("private data %q leaked: %s", secret, content)
		}
	}
}

func TestCustomExportGDriveStatusAndDisconnectWithoutAiUse(t *testing.T) {
	key := make([]byte, 32)
	for index := range key {
		key[index] = byte(index)
	}
	ciphertext, nonce, err := customexport.EncryptRefreshToken(key, "v1", "person", "1//refresh-token")
	if err != nil {
		t.Fatal(err)
	}
	revoked := ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/revoke" || r.Method != http.MethodPost {
			http.NotFound(w, r)
			return
		}
		_ = r.ParseForm()
		revoked = r.PostForm.Get("token")
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	svc, storage, _, _ := customExportTestService(t, map[string]any{"is_self": true})
	svc.Google = customexport.GoogleOAuthConfig{
		ClientID:          "client-id",
		ClientSecret:      "client-secret",
		RedirectURI:       "https://nolift.example/api/custom-exports/integrations/google-drive/callback",
		TokenEncKeyBase64: base64.StdEncoding.EncodeToString(key),
		KeyID:             "v1",
		RevokeURL:         server.URL + "/revoke",
	}
	svc.GoogleHTTP = server.Client()
	storage.items["person|integration#google_drive"] = map[string]any{
		"pk": "person", "sk": "integration#google_drive", "status": "connected", "email": "user@example.com",
		"refresh_token_ciphertext": ciphertext, "refresh_token_nonce": nonce, "token_kid": "v1",
	}
	caller := auth.Caller{Person: "person", Athlete: "athlete"}

	status, err := svc.Call(context.Background(), "custom_export_gdrive_status", map[string]any{}, caller)
	if err != nil {
		t.Fatalf("status: %v", err)
	}
	if status.(map[string]any)["connected"] != true || status.(map[string]any)["email"] != "user@example.com" {
		t.Fatalf("unexpected status %#v", status)
	}

	disconnected, err := svc.Call(context.Background(), "custom_export_gdrive_disconnect", map[string]any{}, caller)
	if err != nil {
		t.Fatalf("disconnect: %v", err)
	}
	if disconnected.(map[string]any)["connected"] != false || disconnected.(map[string]any)["status"] != "disconnected" {
		t.Fatalf("unexpected disconnect result %#v", disconnected)
	}
	if revoked != "1//refresh-token" {
		t.Fatalf("expected google revoke with refresh token, got %q", revoked)
	}
	tombstone := storage.items["person|integration#google_drive"]
	if stringValue(tombstone["status"]) != "disconnected" || stringValue(tombstone["refresh_token_ciphertext"]) != "" {
		t.Fatalf("expected tombstone, got %#v", tombstone)
	}
}

func TestCustomExportMCPExcludesDriveOperations(t *testing.T) {
	registry, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	excluded := []string{
		"custom_export_run",
		"custom_export_gdrive_status",
		"custom_export_gdrive_auth_url",
		"custom_export_gdrive_callback",
		"custom_export_gdrive_picker_token",
		"custom_export_gdrive_create_sheet",
		"custom_export_gdrive_disconnect",
	}
	exposed := []string{
		"custom_export_fields",
		"custom_export_list",
		"custom_export_get",
		"custom_export_validate",
		"custom_export_save",
		"custom_export_delete",
		"custom_export_preview",
	}
	for _, name := range append(append([]string{}, excluded...), exposed...) {
		if _, ok := registry.Get(name); !ok {
			t.Fatalf("operation %s is not registered", name)
		}
	}
	for _, name := range excluded {
		if !contract.MCPExcluded(name) {
			t.Errorf("expected %s to be excluded from MCP", name)
		}
	}
	for _, name := range exposed {
		if contract.MCPExcluded(name) {
			t.Errorf("expected %s to be exposed through MCP", name)
		}
	}
}
func customExportSyncSpec() customexport.CustomExportSpec {
	return customexport.CustomExportSpec{
		Version:  1,
		Format:   "xlsx",
		Datasets: customexport.CustomExportDatasets{Sessions: true},
		Layout: customexport.CustomExportLayout{
			Mode:              "one_sheet_per_week",
			WeekSheetPattern:  "Week {week}",
			TemplateWeekSheet: "Week 1",
		},
		Mappings: []customexport.CustomExportMapping{
			{
				Dataset: "sessions", SheetTarget: "Week {week}", Granularity: "session", GroupBy: "flat", OverflowPolicy: "truncate_with_warning",
				Columns: []customexport.CustomExportColumnMapping{{Col: "A", Header: "date", Field: "session.date"}},
			},
		},
	}
}

func TestCustomExportRunSyncsGoogleSheetsWithOptimisticUpdate(t *testing.T) {
	key := make([]byte, 32)
	for index := range key {
		key[index] = byte(index + 1)
	}
	ciphertext, nonce, err := customexport.EncryptRefreshToken(key, "v1", "person", "1//sync-token")
	if err != nil {
		t.Fatal(err)
	}
	batchUpdates := 0
	remoteSheets := []string{"Week 1"}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/token" && r.Method == http.MethodPost:
			writeTestJSON(w, map[string]any{"access_token": "ya29.test", "expires_in": 3600})
		case r.URL.Path == "/v4/spreadsheets/sheet123" && r.Method == http.MethodGet:
			sheets := make([]any, len(remoteSheets))
			for index, title := range remoteSheets {
				sheets[index] = map[string]any{
					"properties": map[string]any{"sheetId": index, "title": title, "index": index, "gridProperties": map[string]any{"rowCount": 10, "columnCount": 2}},
				}
			}
			writeTestJSON(w, map[string]any{
				"properties":      map[string]any{"title": "Peaking Plan"},
				"sheets":          sheets,
				"protectedRanges": []any{},
			})
		case r.URL.Path == "/v4/spreadsheets/sheet123/values:batchGet" && r.Method == http.MethodGet:
			ranges := make([]any, len(remoteSheets))
			for index, title := range remoteSheets {
				ranges[index] = map[string]any{"range": title + "!A1:B10", "values": []any{[]any{"=SUM(A2:A3)", "x"}}}
			}
			writeTestJSON(w, map[string]any{"valueRanges": ranges})
		case r.URL.Path == "/v4/spreadsheets/sheet123:batchUpdate" && r.Method == http.MethodPost:
			batchUpdates++
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			for _, raw := range body["requests"].([]any) {
				request, _ := raw.(map[string]any)
				add, ok := request["addSheet"].(map[string]any)
				if !ok {
					continue
				}
				properties, _ := add["properties"].(map[string]any)
				remoteSheets = append(remoteSheets, stringValue(properties["title"]))
			}
			writeTestJSON(w, map[string]any{"replies": []any{}})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc, storage, _, _ := customExportTestService(t, map[string]any{"permissions": []any{"ai:use", "sessions:read", "program:read"}})
	svc.Google = customexport.GoogleOAuthConfig{
		ClientID:          "client-id",
		ClientSecret:      "client-secret",
		RedirectURI:       "https://nolift.example/api/custom-exports/integrations/google-drive/callback",
		TokenEncKeyBase64: base64.StdEncoding.EncodeToString(key),
		KeyID:             "v1",
		TokenURL:          server.URL + "/token",
		SheetsBaseURL:     server.URL,
	}
	svc.GoogleHTTP = server.Client()
	storage.items["person|integration#google_drive"] = map[string]any{
		"pk": "person", "sk": "integration#google_drive", "status": "connected", "email": "user@example.com",
		"refresh_token_ciphertext": ciphertext, "refresh_token_nonce": nonce, "token_kid": "v1",
	}
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	ctx := context.Background()

	saved, err := svc.Call(ctx, "custom_export_save", map[string]any{"spec": customExportSpecArgs(t, customExportSyncSpec()), "name": "Sheets Plan"}, caller)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	exportID := stringValue(saved.(map[string]any)["export_id"])

	destination := map[string]any{"provider": "google_sheets", "spreadsheet_id": "sheet123", "write_mode": "sync_missing_weeks"}
	run, err := svc.Call(ctx, "custom_export_run", map[string]any{"export_id": exportID, "destination": destination}, caller)
	if err != nil {
		t.Fatalf("run sync: %v", err)
	}
	result := run.(map[string]any)
	if result["mode"] != "google_sheets" {
		t.Fatalf("expected google_sheets mode, got %#v", result)
	}
	synced, _ := result["weeks_synced"].([]any)
	if len(synced) != 2 {
		t.Fatalf("expected both weeks synced, got %#v", result)
	}
	stored := storage.items["person|custom_export#"+exportID]
	storedDestination, _ := stored["destination"].(map[string]any)
	hashes, _ := storedDestination["week_hashes"].(map[string]any)
	if len(hashes) != 2 || stringValue(storedDestination["last_synced_at"]) == "" {
		t.Fatalf("expected persisted week hashes and last_synced_at, got %#v", storedDestination)
	}
	if storage.condition != "updated_at = :previous" || storage.conditionValues[":previous"] == nil {
		t.Fatalf("expected optimistic condition, got %q %#v", storage.condition, storage.conditionValues)
	}

	run, err = svc.Call(ctx, "custom_export_run", map[string]any{"export_id": exportID}, caller)
	if err != nil {
		t.Fatalf("second run sync: %v", err)
	}
	skipped, _ := run.(map[string]any)["weeks_skipped"].([]any)
	if len(skipped) != 2 {
		t.Fatalf("expected both weeks skipped on unchanged sync, got %#v", run)
	}
	if batchUpdates != 1 {
		t.Fatalf("expected a single batchUpdate, got %d", batchUpdates)
	}
}

func writeTestJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}
func TestCustomExportValidateInspectsUploadAndSaveStoresTemplate(t *testing.T) {
	svc, storage, designer, _ := customExportTestService(t, map[string]any{"permissions": []any{"ai:use", "sessions:read", "program:read"}})
	templates, _ := svc.Templates.(*customExportTemplates)
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	ctx := context.Background()
	template := base64.StdEncoding.EncodeToString([]byte("date,lift\n2026-11-02,Squat\n"))

	validated, err := svc.Call(ctx, "custom_export_validate", map[string]any{"base64_content": template, "filename": "template.csv", "instructions": "fit to csv"}, caller)
	if err != nil {
		t.Fatalf("validate: %v", err)
	}
	if designer.request.Inspection == nil || designer.request.Inspection.Format != "csv" || designer.request.Inspection.Filename != "template.csv" {
		t.Fatalf("expected inspection forwarded, got %#v", designer.request.Inspection)
	}
	if designer.request.Instructions != "fit to csv" {
		t.Fatalf("expected instructions forwarded, got %q", designer.request.Instructions)
	}
	if validated.(map[string]any)["inspection"] == nil {
		t.Fatalf("expected inspection in result, got %#v", validated)
	}

	saved, err := svc.Call(ctx, "custom_export_save", map[string]any{"spec": customExportSpecArgs(t, customExportTestSpec()), "base64_content": template, "filename": "template.csv"}, caller)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	exportID := stringValue(saved.(map[string]any)["export_id"])
	key := "person/" + exportID + "/1/template.csv"
	if templates.stored[key] == nil {
		t.Fatalf("expected template bytes stored, got %#v", templates.stored)
	}
	definition, _ := saved.(map[string]any)["template"].(map[string]any)
	if stringValue(definition["filename"]) != "template.csv" || stringValue(definition["version"]) != "1" {
		t.Fatalf("expected template metadata on definition, got %#v", definition)
	}
	stored := storage.items["person|custom_export#"+exportID]
	if _, ok := stored["template"].(map[string]any); !ok {
		t.Fatalf("expected stored template metadata, got %#v", stored)
	}
}

func TestCustomExportDatasetsRequirePerDatasetPermissions(t *testing.T) {
	svc, _, _, _ := customExportTestService(t, map[string]any{"permissions": []any{"ai:use", "sessions:read"}})
	spec := customexport.CustomExportSpec{
		Version:  1,
		Format:   "md",
		Datasets: customexport.CustomExportDatasets{Sessions: true, Logs: true},
		Layout:   customexport.CustomExportLayout{Mode: "single_sheet"},
		Mappings: []customexport.CustomExportMapping{
			{
				Dataset: "logs", SheetTarget: "Export", Granularity: "session", GroupBy: "flat", OverflowPolicy: "truncate_with_warning",
				Columns: []customexport.CustomExportColumnMapping{{Col: "A", Header: "note", Field: "log.content"}},
			},
		},
	}
	args := map[string]any{"spec": customExportSpecArgs(t, spec)}
	_, err := svc.Call(context.Background(), "custom_export_preview", args, auth.Caller{Person: "person", Athlete: "athlete"})
	expectStatus(t, err, http.StatusForbidden)

	weightSpec := customexport.CustomExportSpec{
		Version:  1,
		Format:   "md",
		Datasets: customexport.CustomExportDatasets{Sessions: true, WeightLog: true},
		Layout:   customexport.CustomExportLayout{Mode: "single_sheet"},
		Mappings: []customexport.CustomExportMapping{
			{
				Dataset: "weight_log", SheetTarget: "Export", Granularity: "session", GroupBy: "flat", OverflowPolicy: "truncate_with_warning",
				Columns: []customexport.CustomExportColumnMapping{{Col: "A", Header: "kg", Field: "weight_log.kg"}},
			},
		},
	}
	_, err = svc.Call(context.Background(), "custom_export_run", map[string]any{"spec": customExportSpecArgs(t, weightSpec)}, auth.Caller{Person: "person", Athlete: "athlete"})
	expectStatus(t, err, http.StatusForbidden)
}
func TestCustomExportGDriveAuthURLAndCallback(t *testing.T) {
	key := make([]byte, 32)
	for index := range key {
		key[index] = byte(index + 3)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v4/spreadsheets" && r.Method == http.MethodPost {
			writeTestJSON(w, map[string]any{
				"spreadsheetId":  "sheet-created",
				"spreadsheetUrl": "https://docs.google.com/spreadsheets/d/sheet-created/edit",
				"properties":     map[string]any{"title": "Plan"},
			})
			return
		}
		if r.URL.Path != "/token" || r.Method != http.MethodPost {
			http.NotFound(w, r)
			return
		}
		_ = r.ParseForm()
		if r.PostForm.Get("grant_type") == "authorization_code" && r.PostForm.Get("code_verifier") == "" {
			t.Errorf("expected PKCE code_verifier in token exchange")
		}
		if r.PostForm.Get("grant_type") == "refresh_token" && r.PostForm.Get("refresh_token") != "1//stored-refresh" {
			t.Errorf("expected refresh token in refresh exchange")
		}
		writeTestJSON(w, map[string]any{"access_token": "ya29.callback", "refresh_token": "1//stored-refresh", "expires_in": 3600})
	}))
	defer server.Close()

	svc, storage, _, states := customExportTestService(t, map[string]any{"permissions": []any{"ai:use"}})
	svc.Google = customexport.GoogleOAuthConfig{
		ClientID:          "client-id",
		ClientSecret:      "client-secret",
		RedirectURI:       "https://nolift.example/api/custom-exports/integrations/google-drive/callback",
		PickerAPIKey:      "picker-key",
		CloudAppID:        "app-id",
		TokenEncKeyBase64: base64.StdEncoding.EncodeToString(key),
		KeyID:             "v1",
		TokenURL:          server.URL + "/token",
		SheetsBaseURL:     server.URL,
	}
	svc.GoogleHTTP = server.Client()
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	ctx := context.Background()

	authResult, err := svc.Call(ctx, "custom_export_gdrive_auth_url", map[string]any{"person_pk": "person", "cookie_nonce": "nonce-1", "return_to": "/custom-exports"}, caller)
	if err != nil {
		t.Fatalf("auth url: %v", err)
	}
	state := stringValue(authResult.(map[string]any)["state"])
	authURL := stringValue(authResult.(map[string]any)["auth_url"])
	if state == "" || !strings.Contains(authURL, "accounts.google.com/o/oauth2/v2/auth") || !strings.Contains(authURL, "code_challenge_method=S256") {
		t.Fatalf("unexpected auth url result %#v", authResult)
	}
	record := states.records["oauth:gdrive:state:"+state]
	if record == nil || stringValue(record["person_pk"]) != "person" || stringValue(record["cookie_nonce"]) != "nonce-1" || stringValue(record["code_verifier"]) == "" {
		t.Fatalf("unexpected stored state %#v", record)
	}
	if states.ttl != 10*time.Minute {
		t.Fatalf("expected ten minute state ttl, got %v", states.ttl)
	}

	_, err = svc.Call(ctx, "custom_export_gdrive_callback", map[string]any{"code": "code", "state": state, "cookie_nonce": "wrong", "person_pk": "person"}, caller)
	expectStatus(t, err, http.StatusForbidden)

	_, err = svc.Call(ctx, "custom_export_gdrive_auth_url", map[string]any{"person_pk": "person", "cookie_nonce": "nonce-2", "return_to": "/evil"}, caller)
	expectStatus(t, err, http.StatusForbidden)

	authResult, err = svc.Call(ctx, "custom_export_gdrive_auth_url", map[string]any{"person_pk": "person", "cookie_nonce": "nonce-3", "return_to": "/custom-exports"}, caller)
	if err != nil {
		t.Fatalf("second auth url: %v", err)
	}
	state = stringValue(authResult.(map[string]any)["state"])
	connected, err := svc.Call(ctx, "custom_export_gdrive_callback", map[string]any{"code": "code", "state": state, "cookie_nonce": "nonce-3", "person_pk": "person"}, caller)
	if err != nil {
		t.Fatalf("callback: %v", err)
	}
	if connected.(map[string]any)["connected"] != true {
		t.Fatalf("unexpected callback result %#v", connected)
	}
	integration := storage.items["person|integration#google_drive"]
	if stringValue(integration["status"]) != "connected" {
		t.Fatalf("expected connected integration, got %#v", integration)
	}
	decrypted, err := customexport.DecryptRefreshToken(key, "v1", "person", stringValue(integration["refresh_token_ciphertext"]), stringValue(integration["refresh_token_nonce"]))
	if err != nil || decrypted != "1//stored-refresh" {
		t.Fatalf("expected encrypted refresh token, got %q err %v", decrypted, err)
	}
	_, err = svc.Call(ctx, "custom_export_gdrive_callback", map[string]any{"code": "code", "state": state, "cookie_nonce": "nonce-3", "person_pk": "person"}, caller)
	expectStatus(t, err, http.StatusUnprocessableEntity)

	picker, err := svc.Call(ctx, "custom_export_gdrive_picker_token", map[string]any{}, caller)
	if err != nil {
		t.Fatalf("picker token: %v", err)
	}
	if picker.(map[string]any)["access_token"] != "ya29.callback" || picker.(map[string]any)["developer_key"] != "picker-key" || picker.(map[string]any)["app_id"] != "app-id" {
		t.Fatalf("unexpected picker token %#v", picker)
	}

	saved, err := svc.Call(ctx, "custom_export_save", map[string]any{"spec": customExportSpecArgs(t, customExportTestSpec())}, caller)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	exportID := stringValue(saved.(map[string]any)["export_id"])
	created, err := svc.Call(ctx, "custom_export_gdrive_create_sheet", map[string]any{"export_id": exportID, "title": "Plan", "write_mode": "replace_sheet"}, caller)
	if err != nil {
		t.Fatalf("create sheet: %v", err)
	}
	spreadsheet, _ := created.(map[string]any)["spreadsheet"].(customexport.SpreadsheetRef)
	if spreadsheet.ID != "sheet-created" || created.(map[string]any)["write_mode"] != "replace_sheet" {
		t.Fatalf("unexpected create sheet result %#v", created)
	}
	destination, _ := storage.items["person|custom_export#"+exportID]["destination"].(map[string]any)
	if stringValue(destination["spreadsheet_id"]) != "sheet-created" || stringValue(destination["provider"]) != "google_sheets" {
		t.Fatalf("expected registered destination, got %#v", destination)
	}
}

type videoProgramLoader struct {
	program map[string]any
}

func (l videoProgramLoader) Load(_ context.Context, _ string, _ string, _ string, _ string, _ map[string]any) (*hydration.Loaded, error) {
	return &hydration.Loaded{Program: l.program}, nil
}

type fakeVideoStore struct {
	data        []byte
	contentType string
	getCalls    int
	lastS3Key   string
}

func (f *fakeVideoStore) GetVideo(_ context.Context, s3Key string) ([]byte, string, error) {
	f.getCalls++
	f.lastS3Key = s3Key
	return f.data, f.contentType, nil
}

func videoProgram() map[string]any {
	return map[string]any{
		"meta": map[string]any{"program_name": "MyProgram"},
		"sessions": []any{
			map[string]any{
				"id": "session-one", "date": "2026-11-02", "week_number": int64(1), "day": "Sat",
				"block": "active", "status": "completed", "completed": true, "body_weight_kg": 90.0,
				"exercises": []any{
					map[string]any{"name": "Squat", "sets": int64(3), "reps": int64(5), "kg": 150.0, "rpe": 8.0},
					map[string]any{"name": "Bench", "sets": int64(2), "reps": int64(8), "kg": 100.0, "rpe": 6.0},
				},
				"videos": []any{
					map[string]any{"video_id": "vid-1", "exercise_name": "Squat", "set_number": int64(1), "processed_s3_key": "videos/squat.mp4", "s3_key": "videos/squat.mp4"},
					map[string]any{"video_id": "vid-2", "exercise_name": "Squat", "set_number": int64(2), "s3_key": "videos/squat-set2.mov"},
					map[string]any{"video_id": "vid-3", "exercise_name": "", "s3_key": "videos/session-level.mp4"},
				},
			},
		},
	}
}

func videoExportSpec() customexport.CustomExportSpec {
	return customexport.CustomExportSpec{
		Version:  1,
		Format:   "xlsx",
		Datasets: customexport.CustomExportDatasets{Sessions: true},
		Layout:   customexport.CustomExportLayout{Mode: "single_sheet"},
		Mappings: []customexport.CustomExportMapping{
			{
				Dataset:        "sessions",
				SheetTarget:    "Export",
				Granularity:    "exercise",
				GroupBy:        "flat",
				StartRow:       1,
				MaxRows:        10,
				OverflowPolicy: "truncate_with_warning",
				Columns: []customexport.CustomExportColumnMapping{
					{Col: "A", Header: "date", Field: "session.date"},
					{Col: "B", Header: "lift", Field: "exercise.name"},
					{Col: "C", Header: "video", Field: "exercise.video_url"},
					{Col: "D", Header: "folder", Field: "session.video_folder_url"},
					{Col: "E", Header: "video status", Field: "exercise.video_link_status"},
				},
			},
		},
	}
}

func TestApplyVideoLinks(t *testing.T) {
	videoLinks := map[string]customexport.DriveVideoRef{
		"vid-1": {DriveFileID: "file-1", WebViewLink: "https://drive.google.com/file/d/file-1/view", FolderID: "fold-1", FolderURL: "https://drive.google.com/drive/folders/fold-1"},
		"vid-2": {DriveFileID: "file-2", WebViewLink: "https://drive.google.com/file/d/file-2/view"},
	}
	byID := map[string]customexport.BundleVideo{
		"vid-1": {VideoID: "vid-1", Filename: "squat_set1_vid1.mp4"},
		"vid-2": {VideoID: "vid-2", Filename: "squat_set2_vid2.mp4"},
	}

	sessionRow := func(exName string, ids ...string) map[string]any {
		row := map[string]any{
			"session.week_number":  1,
			"session.day":          "Sat",
			"session.program_name": "MyProgram",
		}
		if exName != "" {
			row["exercise.name"] = exName
		}
		if len(ids) > 0 {
			row["_video_ids"] = ids
		}
		return row
	}

	t.Run("file mode sets web view link and folder url", func(t *testing.T) {
		bundle := &customexport.DatasetBundle{Sessions: []map[string]any{sessionRow("Squat", "vid-1")}, Videos: []customexport.BundleVideo{byID["vid-1"]}}
		dest := customexport.DestinationConfig{VideoLinks: videoLinks}
		ApplyVideoLinks(bundle, dest)
		row := bundle.Sessions[0]
		if row["exercise.video_url"] != "https://drive.google.com/file/d/file-1/view" {
			t.Errorf("video_url: %v", row["exercise.video_url"])
		}
		if row["exercise.video_links"] != "https://drive.google.com/file/d/file-1/view" {
			t.Errorf("video_links: %v", row["exercise.video_links"])
		}
		if row["session.video_folder_url"] != "https://drive.google.com/drive/folders/fold-1" {
			t.Errorf("session.video_folder_url: %v", row["session.video_folder_url"])
		}
	})

	t.Run("day folder mode uses folder url", func(t *testing.T) {
		bundle := &customexport.DatasetBundle{Sessions: []map[string]any{sessionRow("Squat", "vid-1")}, Videos: []customexport.BundleVideo{byID["vid-1"]}}
		dest := customexport.DestinationConfig{VideoLinkMode: "day_folder", VideoLinks: videoLinks}
		ApplyVideoLinks(bundle, dest)
		if bundle.Sessions[0]["exercise.video_url"] != "https://drive.google.com/drive/folders/fold-1" {
			t.Errorf("video_url: %v", bundle.Sessions[0]["exercise.video_url"])
		}
	})

	t.Run("multiple videos joined and deduplicated", func(t *testing.T) {
		bundle := &customexport.DatasetBundle{Sessions: []map[string]any{sessionRow("Squat", "vid-1", "vid-2")}, Videos: []customexport.BundleVideo{byID["vid-1"], byID["vid-2"]}}
		dest := customexport.DestinationConfig{VideoLinks: videoLinks}
		ApplyVideoLinks(bundle, dest)
		row := bundle.Sessions[0]
		got := fmt.Sprint(row["exercise.video_links"])
		if got != "https://drive.google.com/file/d/file-1/view\nhttps://drive.google.com/file/d/file-2/view" && got != "https://drive.google.com/file/d/file-2/view\nhttps://drive.google.com/file/d/file-1/view" {
			t.Errorf("video_links: %v", got)
		}
		if u := fmt.Sprint(row["exercise.video_url"]); u != "https://drive.google.com/file/d/file-1/view" && u != "https://drive.google.com/file/d/file-2/view" {
			t.Errorf("video_url: %v", u)
		}

		same := map[string]customexport.DriveVideoRef{
			"vid-1": {WebViewLink: "https://drive.google.com/file/d/file-1/view"},
			"vid-2": {WebViewLink: "https://drive.google.com/file/d/file-1/view"},
		}
		bundle2 := &customexport.DatasetBundle{Sessions: []map[string]any{sessionRow("Squat", "vid-1", "vid-2")}, Videos: []customexport.BundleVideo{byID["vid-1"], byID["vid-2"]}}
		dest2 := customexport.DestinationConfig{VideoLinks: same}
		ApplyVideoLinks(bundle2, dest2)
		if bundle2.Sessions[0]["exercise.video_links"] != "https://drive.google.com/file/d/file-1/view" {
			t.Errorf("deduped video_links: %v", bundle2.Sessions[0]["exercise.video_links"])
		}
		if bundle2.Sessions[0]["exercise.video_url"] != "https://drive.google.com/file/d/file-1/view" {
			t.Errorf("video_url: %v", bundle2.Sessions[0]["exercise.video_url"])
		}
	})

	t.Run("drive base path fallback keeps the path as-is", func(t *testing.T) {
		bundle := &customexport.DatasetBundle{Sessions: []map[string]any{sessionRow("Squat", "vid-1")}, Videos: []customexport.BundleVideo{byID["vid-1"]}}
		dest := customexport.DestinationConfig{DriveBasePath: "https://example.com/exports/"}
		ApplyVideoLinks(bundle, dest)
		row := bundle.Sessions[0]
		expected := ""
		if row["exercise.video_url"] != expected {
			t.Errorf("video_url: %v", row["exercise.video_url"])
		}
		if row["exercise.video_link_status"] != "Video link will appear after sync" {
			t.Errorf("video_link_status: %v", row["exercise.video_link_status"])
		}
		if row["session.video_folder_url"] != "https://example.com/exports/MyProgram/Week 1/Sat" {
			t.Errorf("session.video_folder_url: %v", row["session.video_folder_url"])
		}

		rendered, err := customexport.Render(videoExportSpec(), *bundle, nil)
		if err != nil {
			t.Fatalf("render: %v", err)
		}
		xlsx, err := excelize.OpenReader(bytes.NewReader(rendered.Content))
		if err != nil {
			t.Fatalf("open xlsx: %v", err)
		}
		ok, link, err := xlsx.GetCellHyperLink("Export", "C1")
		if ok || err != nil || link != "" {
			t.Errorf("expected hyperlink %q on C1, got %q ok %v err %v", expected, link, ok, err)
		}
		value, _ := xlsx.GetCellValue("Export", "C1")
		if value != "" {
			t.Errorf("cell value: %v", value)
		}
	})

	t.Run("exercises without videos stay blank", func(t *testing.T) {
		bundle := &customexport.DatasetBundle{
			Sessions: []map[string]any{sessionRow("Squat"), {"session.week_number": 1, "session.day": "Sat", "session.program_name": "MyProgram"}},
		}
		dest := customexport.DestinationConfig{DriveBasePath: "https://example.com/exports"}
		ApplyVideoLinks(bundle, dest)
		for _, row := range bundle.Sessions {
			if row["exercise.video_url"] != "" || row["exercise.video_links"] != "" {
				t.Errorf("exercise video fields should be blank: %v", row)
			}
		}
	})
}

func TestCustomExportSaveDestination(t *testing.T) {
	svc, storage, _, _ := customExportTestService(t, map[string]any{"permissions": []any{"ai:use", "sessions:read", "program:read", "weight-log:read"}})
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	ctx := context.Background()
	specArgs := customExportSpecArgs(t, customExportTestSpec())

	dest1 := map[string]any{"provider": "google_sheets", "spreadsheet_id": "sheet1", "spreadsheet_title": "One", "spreadsheet_url": "https://docs.google.com/spreadsheets/d/sheet1/edit", "write_mode": "replace_sheet", "drive_base_path": "https://example.com/base"}
	saved, err := svc.Call(ctx, "custom_export_save", map[string]any{"spec": specArgs, "name": "Ex One", "destination": dest1}, caller)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	exportID := stringValue(saved.(map[string]any)["export_id"])
	if exportID == "" {
		t.Fatal("expected export_id")
	}

	stored := storage.items["person|custom_export#"+exportID]
	d, _ := stored["destination"].(map[string]any)
	if stringValue(d["provider"]) != "google_sheets" || stringValue(d["spreadsheet_id"]) != "sheet1" || stringValue(d["drive_base_path"]) != "https://example.com/base" {
		t.Errorf("expected stored destination, got %#v", d)
	}

	dest2 := map[string]any{"provider": "google_sheets", "spreadsheet_id": "sheet2", "write_mode": "sync_missing_weeks"}
	if _, err := svc.Call(ctx, "custom_export_save", map[string]any{"export_id": exportID, "spec": specArgs, "destination": dest2}, caller); err != nil {
		t.Fatalf("save update: %v", err)
	}
	stored = storage.items["person|custom_export#"+exportID]
	d, _ = stored["destination"].(map[string]any)
	if stringValue(d["spreadsheet_id"]) != "sheet2" || stringValue(d["write_mode"]) != "sync_missing_weeks" {
		t.Errorf("expected updated destination, got %#v", d)
	}

	if _, err := svc.Call(ctx, "custom_export_save", map[string]any{"export_id": exportID, "spec": specArgs}, caller); err != nil {
		t.Fatalf("save preserve: %v", err)
	}
	stored = storage.items["person|custom_export#"+exportID]
	d, _ = stored["destination"].(map[string]any)
	if stringValue(d["spreadsheet_id"]) != "sheet2" {
		t.Errorf("expected destination preserved when absent, got %#v", d)
	}

	if _, err := svc.Call(ctx, "custom_export_save", map[string]any{"export_id": exportID, "spec": specArgs, "destination": nil}, caller); err != nil {
		t.Fatalf("save clear: %v", err)
	}
	stored = storage.items["person|custom_export#"+exportID]
	if _, ok := stored["destination"]; ok {
		t.Errorf("expected destination cleared, got %#v", stored["destination"])
	}
}

func TestCustomExportRunDownloadIgnoresSheetsDestination(t *testing.T) {
	svc, storage, _, _ := customExportTestService(t, map[string]any{"permissions": []any{"ai:use", "sessions:read", "program:read", "weight-log:read"}})
	svc.Programs = videoProgramLoader{program: videoProgram()}
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	ctx := context.Background()

	dest := map[string]any{"provider": "google_sheets", "spreadsheet_id": "sheet1", "drive_base_path": "https://example.com/base"}
	saved, err := svc.Call(ctx, "custom_export_save", map[string]any{"spec": customExportSpecArgs(t, videoExportSpec()), "name": "DL", "destination": dest}, caller)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	exportID := stringValue(saved.(map[string]any)["export_id"])

	run, err := svc.Call(ctx, "custom_export_run", map[string]any{"export_id": exportID, "mode": "download"}, caller)
	if err != nil {
		t.Fatalf("run download: %v", err)
	}
	output := run.(map[string]any)
	content, err := base64.StdEncoding.DecodeString(output["content_base64"].(string))
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	expected := ""
	xlsx, err := excelize.OpenReader(bytes.NewReader(content))
	if err != nil {
		t.Fatalf("open xlsx: %v", err)
	}
	value, err := xlsx.GetCellValue("Export", "C1")
	if err != nil || value != expected {
		t.Errorf("expected cell C1 %q, got %q err %v", expected, value, err)
	}
	ok, link, err := xlsx.GetCellHyperLink("Export", "C1")
	if ok || err != nil || link != "" {
		t.Errorf("expected hyperlink %q on C1, got %q ok %v err %v", expected, link, ok, err)
	}
	status, err := xlsx.GetCellValue("Export", "E1")
	if err != nil || status != "Video link will appear after sync" {
		t.Errorf("expected plain-language video link status, got %q err %v", status, err)
	}
	if output["mime_type"] != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" {
		t.Errorf("unexpected mime_type: %v", output["mime_type"])
	}

	stored := storage.items["person|custom_export#"+exportID]
	storedDest, _ := stored["destination"].(map[string]any)
	if stringValue(storedDest["drive_base_path"]) != "https://example.com/base" {
		t.Errorf("expected destination preserved, got %#v", storedDest)
	}
}

func TestCustomExportSyncUploadsAndDedupsVideos(t *testing.T) {
	key := make([]byte, 32)
	for i := range key {
		key[i] = byte(i)
	}
	ciphertext, nonce, err := customexport.EncryptRefreshToken(key, "v1", "person", "1//sync-token")
	if err != nil {
		t.Fatal(err)
	}
	uploads := 0
	batchUpdates := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/token" && r.Method == http.MethodPost:
			writeTestJSON(w, map[string]any{"access_token": "ya29.sync", "expires_in": 3600})
		case r.URL.Path == "/v4/spreadsheets/sheet123" && r.Method == http.MethodGet:
			writeTestJSON(w, map[string]any{
				"properties":      map[string]any{"title": "Peaking Plan"},
				"protectedRanges": []any{},
				"sheets": []any{
					map[string]any{"properties": map[string]any{"sheetId": int64(0), "title": "Week 1", "index": int64(0), "gridProperties": map[string]any{"rowCount": int64(1000), "columnCount": int64(26)}}},
				},
			})
		case r.URL.Path == "/v4/spreadsheets/sheet123/values:batchGet" && r.Method == http.MethodGet:
			writeTestJSON(w, map[string]any{"valueRanges": []any{map[string]any{"range": "Week 1!A1:Z1000", "values": []any{[]any{"=SUM(A2:A3)", "x"}}}}})
		case r.URL.Path == "/v4/spreadsheets/sheet123:batchUpdate" && r.Method == http.MethodPost:
			batchUpdates++
			writeTestJSON(w, map[string]any{"replies": []any{}})
		case strings.HasPrefix(r.URL.Path, "/drive/v3/files") && r.Method == http.MethodGet:
			writeTestJSON(w, map[string]any{"files": []any{map[string]any{"id": "existing-folder-123", "webViewLink": "https://drive.google.com/drive/folders/existing-folder-123"}}})
		case strings.HasPrefix(r.URL.Path, "/upload/drive/v3/files") && r.Method == http.MethodPost && strings.Contains(r.URL.RawQuery, "uploadType=multipart"):
			uploads++
			writeTestJSON(w, map[string]any{"id": "video-file-456", "webViewLink": "https://drive.google.com/file/d/video-file-456/view"})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc, storage, _, _ := customExportTestService(t, map[string]any{"permissions": []any{"ai:use", "sessions:read", "program:read", "weight-log:read"}})
	svc.Programs = videoProgramLoader{program: videoProgram()}
	svc.Google = customexport.GoogleOAuthConfig{
		ClientID:          "client-id",
		ClientSecret:      "client-secret",
		RedirectURI:       "https://nolift.example/cb",
		TokenEncKeyBase64: base64.StdEncoding.EncodeToString(key),
		KeyID:             "v1",
		TokenURL:          server.URL + "/token",
		DriveBaseURL:      server.URL,
		SheetsBaseURL:     server.URL,
	}
	svc.GoogleHTTP = server.Client()
	svc.Videos = &fakeVideoStore{data: []byte("video-bytes"), contentType: "video/mp4"}
	storage.items["person|integration#google_drive"] = map[string]any{
		"pk": "person", "sk": "integration#google_drive", "status": "connected", "email": "user@example.com",
		"refresh_token_ciphertext": ciphertext, "refresh_token_nonce": nonce, "token_kid": "v1",
	}
	caller := auth.Caller{Person: "person", Athlete: "athlete"}
	ctx := context.Background()

	specArgs := customExportSpecArgs(t, customExportSyncSpec())
	saved, err := svc.Call(ctx, "custom_export_save", map[string]any{"spec": specArgs, "name": "Sync Plan"}, caller)
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	exportID := stringValue(saved.(map[string]any)["export_id"])

	destination := map[string]any{"provider": "google_sheets", "spreadsheet_id": "sheet123", "sync_videos": true, "write_mode": "sync_missing_weeks"}
	run, err := svc.Call(ctx, "custom_export_run", map[string]any{"export_id": exportID, "destination": destination}, caller)
	if err != nil {
		t.Fatalf("run sync: %v", err)
	}
	result := run.(map[string]any)
	if result["mode"] != "google_sheets" {
		t.Fatalf("unexpected mode: %#v", result)
	}
	if fmt.Sprint(result["videos_uploaded"]) != "3" {
		t.Errorf("expected videos_uploaded 3, got %v", result["videos_uploaded"])
	}
	if uploads != 3 {
		t.Errorf("expected 3 uploads, got %d", uploads)
	}
	if batchUpdates != 1 {
		t.Errorf("expected 1 batchUpdate, got %d", batchUpdates)
	}

	stored := storage.items["person|custom_export#"+exportID]
	storedDest, _ := stored["destination"].(map[string]any)
	videoLinks, _ := storedDest["video_links"].(map[string]any)
	ref, _ := videoLinks["vid-1"].(map[string]any)
	if stringValue(ref["drive_file_id"]) != "video-file-456" {
		t.Errorf("expected persisted drive file id, got %#v", ref)
	}
	folderIDs, _ := storedDest["video_folder_ids"].(map[string]any)
	if stringValue(folderIDs["/MyProgram/Week 1/Sat"]) != "existing-folder-123" {
		t.Errorf("expected persisted folder id, got %#v", folderIDs)
	}

	run, err = svc.Call(ctx, "custom_export_run", map[string]any{"export_id": exportID}, caller)
	if err != nil {
		t.Fatalf("second run sync: %v", err)
	}
	if fmt.Sprint(run.(map[string]any)["videos_uploaded"]) != "0" {
		t.Errorf("expected videos_uploaded 0 on second run, got %v", run)
	}
	if uploads != 3 {
		t.Errorf("expected no additional uploads, got %d", uploads)
	}
	stored = storage.items["person|custom_export#"+exportID]
	storedDest, _ = stored["destination"].(map[string]any)
	videoLinks, _ = storedDest["video_links"].(map[string]any)
	if _, ok := videoLinks["vid-1"]; !ok {
		t.Error("expected video links to persist on second run")
	}
}
