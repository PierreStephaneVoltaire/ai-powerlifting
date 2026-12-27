package customexport

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const (
	testDesignerBotID  = "If-coach"
	testDesignerSecret = "whsec_export_test"
)

func expectedDesignerSig(raw []byte, ts, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "." + string(raw)))
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

func newWebhookTestServer(t *testing.T, reply string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		sig := r.Header.Get(headerSignature)
		ts := r.Header.Get(headerTimestamp)
		if want := expectedDesignerSig(raw, ts, testDesignerSecret); sig != want {
			t.Errorf("POST signature = %q, want %q", sig, want)
		}
		var payload map[string]any
		if err := json.Unmarshal(raw, &payload); err != nil {
			t.Errorf("invalid payload JSON: %v", err)
		}
		msg := payload["message"].(map[string]any)
		user := msg["user"].(map[string]any)
		if user["id"] != "nolift-portal" {
			t.Errorf("user.id = %v, want nolift-portal", user["id"])
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status": "succeeded",
			"reply":  reply,
		})
	}))
}

func newTestDesignerClient(baseURL string) *DesignerClient {
	return &DesignerClient{
		BaseURL:       baseURL,
		BotID:         testDesignerBotID,
		WebhookSecret: testDesignerSecret,
		PollInterval:  time.Millisecond,
		RunTimeout:    2 * time.Second,
		Now:           func() time.Time { return time.Unix(1700000000, 0) },
	}
}

func TestDesignerClient_ValidateAndCompile_Success(t *testing.T) {
	reply := "```json\n" + `{"valid":true,"confidence":"high","blockers":[],"warnings":[],"spec":{"version":1,"format":"xlsx","datasets":{"sessions":true,"biometrics":false,"supplements":false,"logs":false,"weight_log":false},"layout":{"mode":"one_sheet_per_week","week_sheet_pattern":"Week {week}","template_week_sheet":"Week 1","summary_sheets":["Block"]},"protected_ranges":[{"sheet":"Block","range":"A1:T130","reason":"Master progression formulas"},{"sheet":"Week *","range":"E16:E16","reason":"Set balance formula"}],"mappings":[{"dataset":"sessions","sheet_target":"Week {week}","granularity":"exercise","group_by":"day_of_week","overflow_policy":"truncate_with_warning","blocks":[{"day":"Sat","start_row":4,"max_rows":12},{"day":"Sun","start_row":18,"max_rows":10},{"day":"Tue","start_row":30,"max_rows":11},{"day":"Thu","start_row":43,"max_rows":10}],"columns":[{"col":"A","header":"day","field":"session.day_of_week","first_row_only":true},{"col":"B","header":"lift","field":"exercise.name"},{"col":"C","header":"weight (kg)","field":"exercise.top_weight_kg"},{"col":"D","header":"reps / time","field":"exercise.reps_summary"},{"col":"E","header":"sets","field":"exercise.sets_count"}]}],"text_template":null}}` + "\n```"
	server := newWebhookTestServer(t, reply)
	defer server.Close()

	inspection := &TemplateInspection{
		Filename: "test.xlsx",
		Format:   "xlsx",
		Sheets: []SheetInspection{
			{Name: "Week 1", FormulaCells: []string{"E16"}, RowCount: 50, ColCount: 5},
			{Name: "Block", FormulaCells: []string{"A1", "B2"}, RowCount: 130, ColCount: 20},
		},
	}

	verdict, err := newTestDesignerClient(server.URL).ValidateAndCompile(context.Background(), DesignerRequest{
		Inspection:   inspection,
		Instructions: "Map sessions to weekly sheets",
		Datasets:     CustomExportDatasets{Sessions: true},
	})
	if err != nil {
		t.Fatalf("ValidateAndCompile error: %v", err)
	}
	if !verdict.Valid {
		t.Errorf("expected valid=true, got false: blockers=%v", verdict.Blockers)
	}
	if verdict.Spec == nil || verdict.Spec.Version != 1 || verdict.Spec.Format != "xlsx" || len(verdict.Spec.Mappings) != 1 {
		t.Fatalf("unexpected spec: %+v", verdict.Spec)
	}
}

func TestDesignerClient_ValidateAndCompile_PollsAndIgnoresPlaceholder(t *testing.T) {
	var polls atomic.Int32
	var sentMsgID, sentConvID string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.Method {
		case http.MethodPost:
			raw, _ := io.ReadAll(r.Body)
			var payload map[string]any
			_ = json.Unmarshal(raw, &payload)
			msg := payload["message"].(map[string]any)
			sentMsgID = msg["id"].(string)
			sentConvID = msg["conversationId"].(string)
			user := msg["user"].(map[string]any)
			if user["id"] != "custom-owner" {
				t.Errorf("user.id = %v, want custom-owner", user["id"])
			}
			w.WriteHeader(http.StatusAccepted)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "threadId": "t-exp"})
		case http.MethodGet:
			search := "?" + r.URL.RawQuery
			want := expectedDesignerSig([]byte(r.URL.EscapedPath()+search), r.Header.Get(headerTimestamp), testDesignerSecret)
			if got := r.Header.Get(headerSignature); got != want {
				t.Errorf("GET signature = %q, want %q", got, want)
			}
			if r.URL.Query().Get("conversationId") != sentConvID {
				t.Errorf("conversationId = %q, want %q", r.URL.Query().Get("conversationId"), sentConvID)
			}
			n := polls.Add(1)
			if n == 1 {
				_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
					map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
					map[string]any{"id": "out-1", "role": "assistant", "text": "..."},
				}})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"messages": []any{
				map[string]any{"id": sentMsgID, "role": "user", "text": "prompt"},
				map[string]any{"id": "out-1", "role": "assistant", "text": `{"valid":false,"confidence":"low","blockers":["missing header"],"warnings":[],"spec":null}`},
			}})
		}
	}))
	defer server.Close()

	client := newTestDesignerClient(server.URL)
	client.WebhookOwnerID = "custom-owner"
	verdict, err := client.ValidateAndCompile(context.Background(), DesignerRequest{
		Inspection: &TemplateInspection{Format: "xlsx"},
	})
	if err != nil {
		t.Fatalf("ValidateAndCompile error: %v", err)
	}
	if polls.Load() != 2 {
		t.Fatalf("polls = %d, want 2", polls.Load())
	}
	if verdict.Valid || verdict.Confidence != "low" || len(verdict.Blockers) != 1 || verdict.Blockers[0] != "missing header" {
		t.Fatalf("unexpected verdict: %+v", verdict)
	}
}

func TestDesignerClient_ValidateAndCompile_FormulaOverlap(t *testing.T) {
	reply := `{"valid":true,"confidence":"high","blockers":[],"warnings":[],"spec":{"version":1,"format":"xlsx","datasets":{"sessions":true,"biometrics":false,"supplements":false,"logs":false,"weight_log":false},"layout":{"mode":"single_sheet","week_sheet_pattern":"","template_week_sheet":"","summary_sheets":[]},"protected_ranges":[],"mappings":[{"dataset":"sessions","sheet_target":"Sheet1","granularity":"exercise","group_by":"flat","overflow_policy":"truncate_with_warning","start_row":10,"max_rows":20,"blocks":null,"columns":[{"col":"E","header":"sets","field":"exercise.sets_count"}]}],"text_template":null}}`
	server := newWebhookTestServer(t, reply)
	defer server.Close()

	inspection := &TemplateInspection{
		Filename: "test.xlsx",
		Format:   "xlsx",
		Sheets: []SheetInspection{
			{Name: "Sheet1", FormulaCells: []string{"E15", "E16", "E17"}, RowCount: 30, ColCount: 5},
		},
	}

	verdict, err := newTestDesignerClient(server.URL).ValidateAndCompile(context.Background(), DesignerRequest{
		Inspection:   inspection,
		Instructions: "Map sessions",
		Datasets:     CustomExportDatasets{Sessions: true},
	})
	if err != nil {
		t.Fatalf("ValidateAndCompile error: %v", err)
	}
	if verdict.Valid {
		t.Errorf("expected valid=false due to formula overlap")
	}
	found := false
	for _, b := range verdict.Blockers {
		if bytes.Contains([]byte(b), []byte("E15")) || bytes.Contains([]byte(b), []byte("E16")) || bytes.Contains([]byte(b), []byte("E17")) {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("expected blocker mentioning formula cell overlap, got: %v", verdict.Blockers)
	}
}

func TestDesignerClient_ValidateAndCompile_InvalidSpec(t *testing.T) {
	reply := `{"valid":true,"confidence":"high","blockers":[],"warnings":[],"spec":{"version":2,"format":"xlsx","datasets":{"sessions":true},"layout":{"mode":"invalid"},"protected_ranges":[],"mappings":[],"text_template":null}}`
	server := newWebhookTestServer(t, reply)
	defer server.Close()

	verdict, err := newTestDesignerClient(server.URL).ValidateAndCompile(context.Background(), DesignerRequest{
		Inspection: &TemplateInspection{Format: "xlsx"},
		Datasets:   CustomExportDatasets{Sessions: true},
	})
	if err != nil {
		t.Fatalf("ValidateAndCompile error: %v", err)
	}
	if verdict.Valid {
		t.Errorf("expected valid=false due to invalid spec")
	}
	found := false
	for _, b := range verdict.Blockers {
		if strings.Contains(b, "unsupported version") || strings.Contains(b, "invalid layout") || strings.Contains(b, "at least one mapping") {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("expected validation error blocker, got: %v", verdict.Blockers)
	}
}

func TestDesignerClient_ReconcileDrift(t *testing.T) {
	reply := `{"valid":true,"confidence":"medium","blockers":[],"warnings":["Header drift detected in column C"],"spec":{"version":1,"format":"xlsx","datasets":{"sessions":true},"layout":{"mode":"one_sheet_per_week","week_sheet_pattern":"Week {week}","template_week_sheet":"Week 1"},"protected_ranges":[{"sheet":"Week *","range":"E16:E16","reason":"Set balance formula"}],"mappings":[{"dataset":"sessions","sheet_target":"Week {week}","granularity":"exercise","group_by":"day_of_week","overflow_policy":"truncate_with_warning","blocks":[{"day":"Sat","start_row":4,"max_rows":12}],"columns":[{"col":"A","header":"day","field":"session.day_of_week"},{"col":"B","header":"lift","field":"exercise.name"},{"col":"C","header":"weight (kg)","field":"exercise.top_weight_kg"}]}],"text_template":null}}`
	server := newWebhookTestServer(t, reply)
	defer server.Close()

	spec := &CustomExportSpec{
		Version:  1,
		Format:   "xlsx",
		Datasets: CustomExportDatasets{Sessions: true},
		Layout:   CustomExportLayout{Mode: "one_sheet_per_week", WeekSheetPattern: "Week {week}", TemplateWeekSheet: "Week 1"},
		Mappings: []CustomExportMapping{
			{Dataset: "sessions", SheetTarget: "Week {week}", Granularity: "exercise", GroupBy: "day_of_week", OverflowPolicy: "truncate_with_warning", Blocks: []CustomExportDayBlock{{Day: "Sat", StartRow: 4, MaxRows: 12}}, Columns: []CustomExportColumnMapping{{Col: "A", Header: "day", Field: "session.day_of_week"}, {Col: "B", Header: "lift", Field: "exercise.name"}, {Col: "C", Header: "weight (kg)", Field: "exercise.top_weight_kg"}}},
		},
	}

	verdict, err := newTestDesignerClient(server.URL).ReconcileDrift(context.Background(), spec, []string{"day", "lift", "weight (kg)"}, []string{"E16"})
	if err != nil {
		t.Fatalf("ReconcileDrift error: %v", err)
	}
	if !verdict.Valid || len(verdict.Warnings) == 0 || verdict.Spec == nil {
		t.Fatalf("unexpected drift verdict: %+v", verdict)
	}
}
