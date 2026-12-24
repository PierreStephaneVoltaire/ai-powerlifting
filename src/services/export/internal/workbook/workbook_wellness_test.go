package workbook

import (
	"bytes"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestWorkbookSessionsIncludesFormattedLastMealColumn(t *testing.T) {
	program := map[string]any{
		"sessions": []any{
			map[string]any{
				"date": "2026-12-22", "week_number": 1, "status": "completed",
				"wellness": map[string]any{"sleep": 4, "soreness": 3, "mood": 4, "stress": 4, "energy": 3, "last_meal": "within_4h"},
			},
			map[string]any{
				"date": "2026-12-23", "week_number": 1, "status": "completed",
				"wellness": map[string]any{"sleep": 3, "soreness": 2, "mood": 3, "stress": 3, "energy": 2, "last_meal": "none"},
			},
			map[string]any{
				"date": "2026-12-24", "week_number": 1, "status": "completed",
				"wellness": map[string]any{"sleep": 5, "soreness": 5, "mood": 5, "stress": 5, "energy": 5},
			},
		},
	}
	data, err := Render(program, nil)
	if err != nil {
		t.Fatal(err)
	}
	book, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	defer book.Close()
	rows, err := book.GetRows("Sessions")
	if err != nil {
		t.Fatal(err)
	}
	header := rows[0]
	col := -1
	for i, name := range header {
		if name == "Last Meal" {
			col = i
			break
		}
	}
	if col < 0 {
		t.Fatalf("missing Last Meal column in headers %v", header)
	}
	want := []string{"within 4h", "none (no full meal in 24h)", ""}
	for i, expected := range want {
		got := ""
		if col < len(rows[i+1]) {
			got = rows[i+1][col]
		}
		if got != expected {
			t.Errorf("row %d Last Meal = %q, want %q", i, got, expected)
		}
	}
}
