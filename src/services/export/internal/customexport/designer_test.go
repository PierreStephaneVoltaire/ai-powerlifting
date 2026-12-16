package customexport

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDesignerClient_ValidateAndCompile_Success(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			http.NotFound(w, r)
			return
		}
		var req map[string]any
		json.NewDecoder(r.Body).Decode(&req)
		if req["cache"] != nil {
			cache := req["cache"].(map[string]any)
			if cache["no-cache"] != true || cache["no-store"] != true {
				t.Errorf("expected cache no-cache and no-store true")
			}
		}
		resp := map[string]any{
			"choices": []any{
				map[string]any{
					"message": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"function": map[string]any{
									"arguments": `{"valid":true,"confidence":"high","blockers":[],"warnings":[],"spec":{"version":1,"format":"xlsx","datasets":{"sessions":true,"biometrics":false,"supplements":false,"logs":false,"weight_log":false},"layout":{"mode":"one_sheet_per_week","week_sheet_pattern":"Week {week}","template_week_sheet":"Week 1","summary_sheets":["Block"]},"protected_ranges":[{"sheet":"Block","range":"A1:T130","reason":"Master progression formulas"},{"sheet":"Week *","range":"E16:E16","reason":"Set balance formula"}],"mappings":[{"dataset":"sessions","sheet_target":"Week {week}","granularity":"exercise","group_by":"day_of_week","overflow_policy":"truncate_with_warning","blocks":[{"day":"Sat","start_row":4,"max_rows":12},{"day":"Sun","start_row":18,"max_rows":10},{"day":"Tue","start_row":30,"max_rows":11},{"day":"Thu","start_row":43,"max_rows":10}],"columns":[{"col":"A","header":"day","field":"session.day_of_week","first_row_only":true},{"col":"B","header":"lift","field":"exercise.name"},{"col":"C","header":"weight (kg)","field":"exercise.top_weight_kg"},{"col":"D","header":"reps / time","field":"exercise.reps_summary"},{"col":"E","header":"sets","field":"exercise.sets_count"}]}],"text_template":null}}`,
								},
							},
						},
					},
				},
			},
		}
		json.NewEncoder(w).Encode(resp)
	}))
	defer server.Close()

	client := &DesignerClient{
		BaseURL: server.URL,
		APIKey:  "test-key",
	}

	inspection := &TemplateInspection{
		Filename: "test.xlsx",
		Format:   "xlsx",
		Sheets: []SheetInspection{
			{Name: "Week 1", FormulaCells: []string{"E16"}, RowCount: 50, ColCount: 5},
			{Name: "Block", FormulaCells: []string{"A1", "B2"}, RowCount: 130, ColCount: 20},
		},
	}

	verdict, err := client.ValidateAndCompile(context.Background(), DesignerRequest{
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
	if verdict.Spec == nil {
		t.Fatal("expected spec to be non-nil")
	}
	if verdict.Spec.Version != 1 {
		t.Errorf("expected version 1, got %d", verdict.Spec.Version)
	}
	if verdict.Spec.Format != "xlsx" {
		t.Errorf("expected format xlsx, got %s", verdict.Spec.Format)
	}
	if len(verdict.Spec.Mappings) != 1 {
		t.Errorf("expected 1 mapping, got %d", len(verdict.Spec.Mappings))
	}
}
func TestDesignerClient_ValidateAndCompile_FormulaOverlap(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		resp := map[string]any{
			"choices": []any{
				map[string]any{
					"message": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"function": map[string]any{
									"arguments": `{"valid":true,"confidence":"high","blockers":[],"warnings":[],"spec":{"version":1,"format":"xlsx","datasets":{"sessions":true,"biometrics":false,"supplements":false,"logs":false,"weight_log":false},"layout":{"mode":"single_sheet","week_sheet_pattern":"","template_week_sheet":"","summary_sheets":[]},"protected_ranges":[],"mappings":[{"dataset":"sessions","sheet_target":"Sheet1","granularity":"exercise","group_by":"flat","overflow_policy":"truncate_with_warning","start_row":10,"max_rows":20,"blocks":null,"columns":[{"col":"E","header":"sets","field":"exercise.sets_count"}]}],"text_template":null}}`,
								},
							},
						},
					},
				},
			},
		}
		json.NewEncoder(w).Encode(resp)
	}))
	defer server.Close()

	client := &DesignerClient{
		BaseURL: server.URL,
		APIKey:  "test-key",
	}

	inspection := &TemplateInspection{
		Filename: "test.xlsx",
		Format:   "xlsx",
		Sheets: []SheetInspection{
			{Name: "Sheet1", FormulaCells: []string{"E15", "E16", "E17"}, RowCount: 30, ColCount: 5},
		},
	}

	verdict, err := client.ValidateAndCompile(context.Background(), DesignerRequest{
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
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		resp := map[string]any{
			"choices": []any{
				map[string]any{
					"message": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"function": map[string]any{
									"arguments": `{"valid":true,"confidence":"high","blockers":[],"warnings":[],"spec":{"version":2,"format":"xlsx","datasets":{"sessions":true},"layout":{"mode":"invalid"},"protected_ranges":[],"mappings":[],"text_template":null}}`,
								},
							},
						},
					},
				},
			},
		}
		json.NewEncoder(w).Encode(resp)
	}))
	defer server.Close()

	client := &DesignerClient{
		BaseURL: server.URL,
		APIKey:  "test-key",
	}

	verdict, err := client.ValidateAndCompile(context.Background(), DesignerRequest{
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
		if bytes.Contains([]byte(b), []byte("unsupported version")) || bytes.Contains([]byte(b), []byte("invalid layout")) || bytes.Contains([]byte(b), []byte("at least one mapping")) {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("expected validation error blocker, got: %v", verdict.Blockers)
	}
}
func TestDesignerClient_ReconcileDrift(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		resp := map[string]any{
			"choices": []any{
				map[string]any{
					"message": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"function": map[string]any{
									"arguments": `{"valid":true,"confidence":"medium","blockers":[],"warnings":["Header drift detected in column C"],"spec":{"version":1,"format":"xlsx","datasets":{"sessions":true},"layout":{"mode":"one_sheet_per_week","week_sheet_pattern":"Week {week}","template_week_sheet":"Week 1"},"protected_ranges":[{"sheet":"Week *","range":"E16:E16","reason":"Set balance formula"}],"mappings":[{"dataset":"sessions","sheet_target":"Week {week}","granularity":"exercise","group_by":"day_of_week","overflow_policy":"truncate_with_warning","blocks":[{"day":"Sat","start_row":4,"max_rows":12}],"columns":[{"col":"A","header":"day","field":"session.day_of_week"},{"col":"B","header":"lift","field":"exercise.name"},{"col":"C","header":"weight (kg)","field":"exercise.top_weight_kg"}]}],"text_template":null}}`,
								},
							},
						},
					},
				},
			},
		}
		json.NewEncoder(w).Encode(resp)
	}))
	defer server.Close()

	client := &DesignerClient{
		BaseURL: server.URL,
		APIKey:  "test-key",
	}

	spec := &CustomExportSpec{
		Version:  1,
		Format:   "xlsx",
		Datasets: CustomExportDatasets{Sessions: true},
		Layout: CustomExportLayout{Mode: "one_sheet_per_week", WeekSheetPattern: "Week {week}", TemplateWeekSheet: "Week 1"},
		Mappings: []CustomExportMapping{
			{Dataset: "sessions", SheetTarget: "Week {week}", Granularity: "exercise", GroupBy: "day_of_week", OverflowPolicy: "truncate_with_warning", Blocks: []CustomExportDayBlock{{Day: "Sat", StartRow: 4, MaxRows: 12}}, Columns: []CustomExportColumnMapping{{Col: "A", Header: "day", Field: "session.day_of_week"}, {Col: "B", Header: "lift", Field: "exercise.name"}, {Col: "C", Header: "weight (kg)", Field: "exercise.top_weight_kg"}}},
		},
	}

	verdict, err := client.ReconcileDrift(context.Background(), spec, []string{"day", "lift", "weight (kg)"}, []string{"E16"})
	if err != nil {
		t.Fatalf("ReconcileDrift error: %v", err)
	}
	if !verdict.Valid {
		t.Errorf("expected valid=true for compatible drift")
	}
	if len(verdict.Warnings) == 0 {
		t.Errorf("expected warnings about header drift")
	}
	if verdict.Spec == nil {
		t.Fatal("expected updated spec")
	}
}
