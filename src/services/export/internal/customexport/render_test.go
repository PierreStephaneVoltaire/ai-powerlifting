package customexport

import (
	"bytes"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

func renderTestSpec(format string) CustomExportSpec {
	return CustomExportSpec{
		Version:  1,
		Format:   format,
		Datasets: CustomExportDatasets{Sessions: true},
		Layout: CustomExportLayout{
			Mode: "single_sheet",
		},
		Mappings: []CustomExportMapping{
			{
				Dataset:        "sessions",
				SheetTarget:    "Sheet1",
				Granularity:    "session",
				GroupBy:        "flat",
				OverflowPolicy: "truncate_with_warning",
				StartRow:       1,
				MaxRows:        10,
				Columns: []CustomExportColumnMapping{
					{Col: "A", Header: "date", Field: "session.date"},
					{Col: "B", Header: "day", Field: "session.day"},
				},
			},
		},
	}
}

func renderTestBundle() DatasetBundle {
	return DatasetBundle{
		Sessions: []map[string]any{
			{"session.date": "2026-11-02", "session.day": "=SUM(A1:A2)", "session.week_number": 1},
			{"session.date": "2026-11-09", "session.day": "Saturday", "session.week_number": 2},
		},
	}
}

func TestRenderCSVEscapesFormulaInjection(t *testing.T) {
	rendered, err := Render(renderTestSpec("csv"), renderTestBundle(), nil)
	if err != nil {
		t.Fatalf("Render error: %v", err)
	}
	content := string(rendered.Content)
	if !strings.Contains(content, "'=SUM(A1:A2)") {
		t.Fatalf("expected escaped formula cell, got %q", content)
	}
	if strings.Contains(content, "\n=SUM(A1:A2)") {
		t.Fatalf("formula injection was not escaped: %q", content)
	}
	if rendered.Format != "csv" || rendered.Filename != "export.csv" {
		t.Fatalf("unexpected metadata: %#v", rendered)
	}
}

func TestRenderMarkdownTable(t *testing.T) {
	rendered, err := Render(renderTestSpec("md"), renderTestBundle(), nil)
	if err != nil {
		t.Fatalf("Render error: %v", err)
	}
	content := string(rendered.Content)
	for _, expected := range []string{"| date | day |", "| 2026-11-02 | =SUM(A1:A2) |", "| 2026-11-09 | Saturday |"} {
		if !strings.Contains(content, expected) {
			t.Fatalf("expected %q in markdown output: %q", expected, content)
		}
	}
}

func TestRenderTextTable(t *testing.T) {
	rendered, err := Render(renderTestSpec("txt"), renderTestBundle(), nil)
	if err != nil {
		t.Fatalf("Render error: %v", err)
	}
	content := string(rendered.Content)
	if !strings.Contains(content, "2026-11-02") || !strings.Contains(content, "Saturday") {
		t.Fatalf("expected text table rows, got %q", content)
	}
	if !strings.Contains(content, "date") || !strings.Contains(content, "day") {
		t.Fatalf("expected text table headers, got %q", content)
	}
}

func TestRenderXLSXProtectsFormulasAndForcesRecalculation(t *testing.T) {
	template := excelize.NewFile()
	if err := template.SetCellFormula("Sheet1", "A1", "SUM(B1:B2)"); err != nil {
		t.Fatalf("SetCellFormula: %v", err)
	}
	if err := template.SetCellValue("Sheet1", "B1", 1); err != nil {
		t.Fatalf("SetCellValue: %v", err)
	}
	if err := template.SetCellValue("Sheet1", "B2", 2); err != nil {
		t.Fatalf("SetCellValue: %v", err)
	}
	buffer, err := template.WriteToBuffer()
	if err != nil {
		t.Fatalf("WriteToBuffer: %v", err)
	}
	rendered, err := Render(renderTestSpec("xlsx"), renderTestBundle(), buffer.Bytes())
	if err != nil {
		t.Fatalf("Render error: %v", err)
	}
	book, err := excelize.OpenReader(bytes.NewReader(rendered.Content))
	if err != nil {
		t.Fatalf("OpenReader: %v", err)
	}
	defer book.Close()
	formula, err := book.GetCellFormula("Sheet1", "A1")
	if err != nil {
		t.Fatalf("GetCellFormula: %v", err)
	}
	if formula != "SUM(B1:B2)" {
		t.Fatalf("expected formula preserved, got %q", formula)
	}
	cell, err := book.GetCellValue("Sheet1", "A2")
	if err != nil {
		t.Fatalf("GetCellValue: %v", err)
	}
	if cell != "2026-11-09" {
		t.Fatalf("expected second row written below protected formula cell, got %q", cell)
	}
	props, err := book.GetCalcProps()
	if err != nil {
		t.Fatalf("GetCalcProps: %v", err)
	}
	if props.FullCalcOnLoad == nil || !*props.FullCalcOnLoad {
		t.Fatalf("expected FullCalcOnLoad, got %#v", props.FullCalcOnLoad)
	}
	hashes := ComputeWeekHashes(renderTestSpec("xlsx"), renderTestBundle())
	if len(hashes) != 2 || !strings.HasPrefix(hashes["1"], "sha256:") {
		t.Fatalf("unexpected week hashes: %#v", hashes)
	}
}

func TestRenderXLSXPreservesPopulatedCellsUntilReplaceIsEnabled(t *testing.T) {
	template := excelize.NewFile()
	if err := template.SetCellValue("Sheet1", "A1", "template date"); err != nil {
		t.Fatal(err)
	}
	buffer, err := template.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	spec := renderTestSpec("xlsx")
	rendered, err := Render(spec, renderTestBundle(), buffer.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	book, err := excelize.OpenReader(bytes.NewReader(rendered.Content))
	if err != nil {
		t.Fatal(err)
	}
	value, err := book.GetCellValue("Sheet1", "A1")
	if err != nil || value != "template date" {
		t.Fatalf("existing value changed: %q %v", value, err)
	}
	if len(rendered.Conflicts) != 1 || rendered.Conflicts[0] != "Sheet1!A1" {
		t.Fatalf("conflicts: %#v", rendered.Conflicts)
	}
	_ = book.Close()
	spec.ReplaceExisting = true
	rendered, err = Render(spec, renderTestBundle(), buffer.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	book, err = excelize.OpenReader(bytes.NewReader(rendered.Content))
	if err != nil {
		t.Fatal(err)
	}
	defer book.Close()
	value, err = book.GetCellValue("Sheet1", "A1")
	if err != nil || value != "2026-11-02" {
		t.Fatalf("replace_existing did not replace value: %q %v", value, err)
	}
	if len(rendered.Conflicts) != 0 {
		t.Fatalf("unexpected conflicts after replacement: %#v", rendered.Conflicts)
	}
}
