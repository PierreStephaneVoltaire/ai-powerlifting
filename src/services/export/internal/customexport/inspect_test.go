package customexport

import (
	"archive/zip"
	"bytes"
	"io"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestInspectTemplate_XLSX(t *testing.T) {
	xlsx := createTestXLSX(t)
	inspection, err := InspectTemplate("test.xlsx", xlsx)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if inspection.Format != "xlsx" {
		t.Errorf("expected format xlsx, got %s", inspection.Format)
	}

	sheetNames := make(map[string]bool)
	for _, sheet := range inspection.Sheets {
		sheetNames[sheet.Name] = true
		if sheet.Name == "Block" {
			if sheet.RowCount < 5 {
				t.Errorf("Block sheet should have at least 5 rows, got %d", sheet.RowCount)
			}
			if len(sheet.FormulaCells) == 0 {
				t.Errorf("Block sheet should have formula cells, got: %v", sheet.FormulaCells)
			}
		}
		if sheet.Name == "Week 1" {
			if len(sheet.MergedCells) == 0 {
				t.Error("Week 1 sheet should have merged cells")
			}
		}
	}

	expectedSheets := []string{"Block", "Week 1", "Week 2"}
	for _, name := range expectedSheets {
		if !sheetNames[name] {
			t.Errorf("missing sheet: %s", name)
		}
	}
}

func TestInspectTemplate_XLSX_MacroRejection(t *testing.T) {
	xlsm := createTestXLSM(t)
	_, err := InspectTemplate("test.xlsm", xlsm)
	if err == nil {
		t.Error("expected error for .xlsm file")
	}
	if !strings.Contains(err.Error(), "macro-enabled") {
		t.Errorf("expected macro error, got: %v", err)
	}
}

func TestInspectTemplate_XLSX_VBAProjectRejection(t *testing.T) {
	xlsxWithVBA := createXLSXWithVBA(t)
	_, err := InspectTemplate("test.xlsx", xlsxWithVBA)
	if err == nil {
		t.Error("expected error for xlsx with vbaProject.bin")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "vba") {
		t.Errorf("expected VBA error, got: %v", err)
	}
}

func TestInspectTemplate_XLSX_OversizeRejection(t *testing.T) {
	largeXLSX := createLargeXLSX(t)
	_, err := InspectTemplate("test.xlsx", largeXLSX)
	if err == nil {
		t.Error("expected error for oversized xlsx")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "decompressed") &&
		!strings.Contains(strings.ToLower(err.Error()), "size") {
		t.Errorf("expected size error, got: %v", err)
	}
}

func TestInspectTemplate_CSV(t *testing.T) {
	csvData := []byte("Name,Weight,Reps\nSquat,100,5\nBench,80,5\n")
	inspection, err := InspectTemplate("test.csv", csvData)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if inspection.Format != "csv" {
		t.Errorf("expected format csv, got %s", inspection.Format)
	}

	if len(inspection.Headers) != 3 {
		t.Errorf("expected 3 headers, got %d", len(inspection.Headers))
	}
	if inspection.Headers[0] != "Name" || inspection.Headers[1] != "Weight" || inspection.Headers[2] != "Reps" {
		t.Errorf("unexpected headers: %v", inspection.Headers)
	}

	if len(inspection.SampleRows) != 3 {
		t.Errorf("expected 3 sample rows, got %d", len(inspection.SampleRows))
	}
}

func TestInspectTemplate_CSV_WithPlaceholders(t *testing.T) {
	csvData := []byte("Name,{{weight}},{reps}\nSquat,100,5\n")
	inspection, err := InspectTemplate("test.csv", csvData)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	placeholderTokens := inspection.PlaceholderTokens
	foundDouble := false
	foundSingle := false
	for _, token := range placeholderTokens {
		if token == "{{weight}}" {
			foundDouble = true
		}
		if token == "{reps}" {
			foundSingle = true
		}
	}
	if !foundDouble {
		t.Error("expected {{weight}} placeholder token")
	}
	if !foundSingle {
		t.Error("expected {reps} placeholder token")
	}
}

func TestInspectTemplate_Markdown(t *testing.T) {
	mdData := []byte("# Week 1\n## Monday\n- Squat: 100kg\n## Tuesday\n- Bench: 80kg\n")
	inspection, err := InspectTemplate("test.md", mdData)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if inspection.Format != "md" {
		t.Errorf("expected format md, got %s", inspection.Format)
	}

	if len(inspection.Headers) != 3 {
		t.Errorf("expected 3 headers, got %d", len(inspection.Headers))
	}
}

func TestInspectTemplate_Markdown_WithPlaceholders(t *testing.T) {
	mdData := []byte("# Week {{week}}\n- {{exercise}}: {weight}kg\n")
	inspection, err := InspectTemplate("test.md", mdData)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	placeholderTokens := inspection.PlaceholderTokens
	foundDouble := false
	foundSingle := false
	for _, token := range placeholderTokens {
		if token == "{{week}}" {
			foundDouble = true
		}
		if token == "{exercise}" || token == "{weight}" {
			foundSingle = true
		}
	}
	if !foundDouble {
		t.Error("expected {{week}} placeholder token")
	}
	if !foundSingle {
		t.Error("expected single-brace placeholder token")
	}
}
func TestInspectTemplate_Text(t *testing.T) {
	txtData := []byte("Week 1\nMonday: Squat 100kg\nTuesday: Bench 80kg")
	inspection, err := InspectTemplate("test.txt", txtData)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if inspection.Format != "txt" {
		t.Errorf("expected format txt, got %s", inspection.Format)
	}

	if inspection.LineCount != 3 {
		t.Errorf("expected 3 lines, got %d", inspection.LineCount)
	}
}

func TestInspectTemplate_Text_WithPlaceholders(t *testing.T) {
	txtData := []byte("Week {{week}}\n{{day}}: {exercise} {weight}kg\n")
	inspection, err := InspectTemplate("test.txt", txtData)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	placeholderTokens := inspection.PlaceholderTokens
	foundDouble := false
	foundSingle := false
	for _, token := range placeholderTokens {
		if token == "{{week}}" || token == "{{day}}" {
			foundDouble = true
		}
		if token == "{exercise}" || token == "{weight}" {
			foundSingle = true
		}
	}
	if !foundDouble {
		t.Error("expected double-brace placeholder token")
	}
	if !foundSingle {
		t.Error("expected single-brace placeholder token")
	}
}

func TestInspectTemplate_UnsupportedExtension(t *testing.T) {
	_, err := InspectTemplate("test.pdf", []byte("test"))
	if err == nil {
		t.Error("expected error for unsupported extension")
	}
}

func TestInspectTemplate_SizeLimit(t *testing.T) {
	largeData := bytes.Repeat([]byte("x"), MaxUploadSize+1)
	_, err := InspectTemplate("test.xlsx", largeData)
	if err == nil {
		t.Error("expected error for oversized file")
	}
	if !strings.Contains(err.Error(), "exceeds maximum") {
		t.Errorf("expected size limit error, got: %v", err)
	}
}

func TestInspectTemplate_XLSX_MagicBytes(t *testing.T) {
	invalidXLSX := []byte("not an xlsx file")
	_, err := InspectTemplate("test.xlsx", invalidXLSX)
	if err == nil {
		t.Error("expected error for invalid magic bytes")
	}
	if !strings.Contains(err.Error(), "magic bytes") {
		t.Errorf("expected magic bytes error, got: %v", err)
	}
}

func createTestXLSX(t *testing.T) []byte {
	f := excelize.NewFile()
	defer f.Close()

	// Create Block sheet with formulas
	blockIdx, _ := f.NewSheet("Block")
	f.SetCellValue("Block", "A1", "Week")
	f.SetCellValue("Block", "B1", "Squat")
	f.SetCellValue("Block", "C1", "Formula")
	f.SetCellValue("Block", "B2", 110)
	f.SetCellValue("Block", "B3", 120)
	f.SetCellFormula("Block", "C2", "=B2*1.1")
	f.SetCellFormula("Block", "C3", "=B3*1.1")
	f.SetCellFormula("Block", "C4", "=SUM(C2:C3)")
	for i := 5; i <= 10; i++ {
		f.SetCellValue("Block", "A"+string(rune('0'+i)), i-1)
		f.SetCellValue("Block", "B"+string(rune('0'+i)), 100+i*5)
	}

	// Create Week 1 sheet with merged cells and day blocks
	_, _ = f.NewSheet("Week 1")
	f.SetCellValue("Week 1", "A1", "Day")
	f.SetCellValue("Week 1", "B1", "Lift")
	f.SetCellValue("Week 1", "C1", "Weight")
	f.MergeCell("Week 1", "A1", "A2")
	f.MergeCell("Week 1", "B3", "C3")
	f.SetCellFormula("Week 1", "E16", "=SUM(C4:C15)")

	for i := 4; i <= 15; i++ {
		f.SetCellValue("Week 1", "A"+string(rune('0'+i)), "Mon")
		f.SetCellValue("Week 1", "B"+string(rune('0'+i)), "Squat")
		f.SetCellValue("Week 1", "C"+string(rune('0'+i)), 100)
	}

	// Create Week 2 sheet
	_, _ = f.NewSheet("Week 2")
	f.SetCellValue("Week 2", "A1", "Day")
	f.SetCellValue("Week 2", "B1", "Lift")

	// Delete default Sheet1
	f.DeleteSheet("Sheet1")

	// Set active sheet
	f.SetActiveSheet(blockIdx)

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("failed to write xlsx: %v", err)
	}
	return buf.Bytes()
}

func createTestXLSM(t *testing.T) []byte {
	// Create a minimal .xlsm by creating an xlsx and changing extension logic
	// The inspector checks extension first, so we just need valid xlsx content with .xlsm extension
	return createTestXLSX(t)
}

func createXLSXWithVBA(t *testing.T) []byte {
	f := excelize.NewFile()
	defer f.Close()

	f.SetCellValue("Sheet1", "A1", "test")

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("failed to write xlsx: %v", err)
	}

	// Manually inject vbaProject.bin into the zip
	existing := buf.Bytes()
	zr, err := zip.NewReader(bytes.NewReader(existing), int64(len(existing)))
	if err != nil {
		t.Fatalf("failed to read zip: %v", err)
	}

	var newBuf bytes.Buffer
	zw := zip.NewWriter(&newBuf)

	for _, zf := range zr.File {
		rc, err := zf.Open()
		if err != nil {
			t.Fatalf("failed to open zip entry: %v", err)
		}
		data, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			t.Fatalf("failed to read zip entry: %v", err)
		}

		w, err := zw.Create(zf.Name)
		if err != nil {
			t.Fatalf("failed to create zip entry: %v", err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatalf("failed to write zip entry: %v", err)
		}
	}

	// Add vbaProject.bin
	vbaEntry, err := zw.Create("xl/vbaProject.bin")
	if err != nil {
		t.Fatalf("failed to create vba entry: %v", err)
	}
	vbaEntry.Write([]byte("fake vba content"))

	if err := zw.Close(); err != nil {
		t.Fatalf("failed to close zip writer: %v", err)
	}

	return newBuf.Bytes()
}

func createLargeXLSX(t *testing.T) []byte {
	f := excelize.NewFile()
	defer f.Close()

	// Create a sheet with lots of data to exceed decompressed limit
	// We'll create many sheets with data
	for sheetNum := 0; sheetNum < 50; sheetNum++ {
		sheetName := "Sheet" + string(rune('0'+sheetNum))
		_, _ = f.NewSheet(sheetName)
		for row := 1; row <= 1000; row++ {
			for col := 1; col <= 50; col++ {
				cellName, _ := excelize.CoordinatesToCellName(col, row)
				f.SetCellValue(sheetName, cellName, "data")
			}
		}
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("failed to write xlsx: %v", err)
	}
	return buf.Bytes()
}
