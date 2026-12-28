package customexport

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/xuri/excelize/v2"
)

const (
	MaxUploadSize       = 5 * 1024 * 1024
	MaxDecompressedSize = 25 * 1024 * 1024
)

type TemplateInspection struct {
	Filename          string            `json:"filename"`
	Format            string            `json:"format"`
	Sheets            []SheetInspection `json:"sheets,omitempty"`
	Headers           []string          `json:"headers,omitempty"`
	SampleRows        [][]string        `json:"sample_rows,omitempty"`
	PlaceholderTokens []string          `json:"placeholder_tokens,omitempty"`
	LineCount         int               `json:"line_count,omitempty"`
}

type SheetInspection struct {
	Name              string     `json:"name"`
	RowCount          int        `json:"row_count"`
	ColCount          int        `json:"col_count"`
	HeaderRows        [][]string `json:"header_rows,omitempty"`
	SampleRows        [][]string `json:"sample_rows,omitempty"`
	MergedCells       []string   `json:"merged_cells,omitempty"`
	FormulaCells      []string   `json:"formula_cells,omitempty"`
	Hyperlinks        []string   `json:"hyperlinks,omitempty"`
	DayMarkers        []string   `json:"day_markers,omitempty"`
	CoordinateSummary []string   `json:"coordinate_summary,omitempty"`
}

var magicBytes = map[string][]byte{
	"xlsx": {0x50, 0x4B, 0x03, 0x04},
	"xlsm": {0x50, 0x4B, 0x03, 0x04},
}

func InspectTemplate(filename string, raw []byte) (*TemplateInspection, error) {
	if len(raw) > MaxUploadSize {
		return nil, fmt.Errorf("file size %d bytes exceeds maximum %d bytes", len(raw), MaxUploadSize)
	}

	ext := strings.ToLower(filepath.Ext(filename))
	switch ext {
	case ".xlsx", ".xlsm":
		return inspectXLSX(filename, raw, ext)
	case ".csv":
		return inspectCSV(filename, raw)
	case ".md":
		return inspectMarkdown(filename, raw)
	case ".txt":
		return inspectText(filename, raw)
	default:
		return nil, fmt.Errorf("unsupported file extension: %s", ext)
	}
}

func inspectXLSX(filename string, raw []byte, ext string) (*TemplateInspection, error) {
	if ext == ".xlsm" {
		return nil, fmt.Errorf("macro-enabled workbooks (.xlsm) are not allowed")
	}

	if len(raw) < 4 || !bytes.Equal(raw[:4], magicBytes["xlsx"]) {
		return nil, fmt.Errorf("invalid xlsx file: magic bytes mismatch")
	}

	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, fmt.Errorf("failed to read zip: %w", err)
	}

	var totalDecompressed uint64
	for _, f := range zr.File {
		if strings.Contains(strings.ToLower(f.Name), "vbaproject.bin") {
			return nil, fmt.Errorf("workbook contains VBA project (macros not allowed)")
		}
		totalDecompressed += f.UncompressedSize64
		if totalDecompressed > MaxDecompressedSize {
			return nil, fmt.Errorf("decompressed size %d bytes exceeds maximum %d bytes", totalDecompressed, MaxDecompressedSize)
		}
	}

	f, err := excelize.OpenReader(bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("failed to open xlsx: %w", err)
	}
	defer f.Close()

	sheetNames := f.GetSheetList()
	sheets := make([]SheetInspection, 0, len(sheetNames))

	for _, name := range sheetNames {
		sheet, err := inspectSheet(f, name)
		if err != nil {
			return nil, fmt.Errorf("sheet %s: %w", name, err)
		}
		sheets = append(sheets, sheet)
	}

	return &TemplateInspection{
		Filename: filename,
		Format:   "xlsx",
		Sheets:   sheets,
	}, nil
}

func inspectSheet(f *excelize.File, name string) (SheetInspection, error) {
	rows, err := f.GetRows(name)
	if err != nil {
		return SheetInspection{}, err
	}

	rowCount := len(rows)
	colCount := 0
	for _, row := range rows {
		if len(row) > colCount {
			colCount = len(row)
		}
	}

	headerRows := [][]string{}
	if rowCount > 0 {
		headerRows = append(headerRows, rows[0])
	}
	if rowCount > 1 {
		headerRows = append(headerRows, rows[1])
	}

	sampleRows := [][]string{}
	for i := 0; i < rowCount && i < 12; i++ {
		sampleRows = append(sampleRows, rows[i])
	}

	mergedCells, err := f.GetMergeCells(name)
	if err != nil {
		return SheetInspection{}, err
	}
	mergedRanges := make([]string, len(mergedCells))
	for i, mc := range mergedCells {
		mergedRanges[i] = mc.GetStartAxis() + ":" + mc.GetEndAxis()
	}

	formulaCells := []string{}
	hyperlinks := []string{}
	dayMarkers := []string{}
	coordinateSummary := []string{}
	for rowIdx := 1; rowIdx <= rowCount; rowIdx++ {
		for colIdx := 1; colIdx <= colCount; colIdx++ {
			cellName, _ := excelize.CoordinatesToCellName(colIdx, rowIdx)
			value, _ := f.GetCellValue(name, cellName)
			if strings.TrimSpace(value) != "" {
				coordinateSummary = append(coordinateSummary, fmt.Sprintf("%s=%s", cellName, strings.TrimSpace(value)))
				if regexp.MustCompile(`(?i)^day\s*\d+$`).MatchString(strings.TrimSpace(value)) {
					dayMarkers = append(dayMarkers, fmt.Sprintf("%s=%s", cellName, strings.TrimSpace(value)))
				}
			}
			if link, target, err := f.GetCellHyperLink(name, cellName); err == nil && link {
				hyperlinks = append(hyperlinks, fmt.Sprintf("%s=%s", cellName, target))
			}
			formula, err := f.GetCellFormula(name, cellName)
			if err != nil {
				continue
			}
			if formula != "" {
				formulaCells = append(formulaCells, cellName)
				if len(coordinateSummary) < 1800 {
					coordinateSummary = append(coordinateSummary, fmt.Sprintf("%s=FORMULA:%s", cellName, formula))
				}
			}
		}
	}
	if len(coordinateSummary) > 400 {
		coordinateSummary = append(coordinateSummary[:400], fmt.Sprintf("... %d populated cells omitted", len(coordinateSummary)-400))
	}

	return SheetInspection{
		Name:              name,
		RowCount:          rowCount,
		ColCount:          colCount,
		HeaderRows:        headerRows,
		SampleRows:        sampleRows,
		MergedCells:       mergedRanges,
		FormulaCells:      formulaCells,
		Hyperlinks:        hyperlinks,
		DayMarkers:        dayMarkers,
		CoordinateSummary: coordinateSummary,
	}, nil
}

func inspectCSV(filename string, raw []byte) (*TemplateInspection, error) {
	r := csv.NewReader(bytes.NewReader(raw))
	r.ReuseRecord = true
	r.FieldsPerRecord = -1

	records, err := r.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("failed to parse csv: %w", err)
	}

	headers := []string{}
	if len(records) > 0 {
		headers = records[0]
	}

	sampleRows := [][]string{}
	maxSamples := 12
	for i := 0; i < len(records) && i < maxSamples; i++ {
		sampleRows = append(sampleRows, records[i])
	}

	placeholderTokens := extractPlaceholders(string(raw))

	return &TemplateInspection{
		Filename:          filename,
		Format:            "csv",
		Headers:           headers,
		SampleRows:        sampleRows,
		PlaceholderTokens: placeholderTokens,
		LineCount:         len(records),
	}, nil
}

func inspectMarkdown(filename string, raw []byte) (*TemplateInspection, error) {
	content := string(raw)
	lines := strings.Split(content, "\n")

	headers := []string{}
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "#") {
			headers = append(headers, trimmed)
		}
	}

	sampleRows := [][]string{}
	maxSamples := 12
	for i := 0; i < len(lines) && i < maxSamples; i++ {
		sampleRows = append(sampleRows, []string{lines[i]})
	}

	placeholderTokens := extractPlaceholders(content)

	return &TemplateInspection{
		Filename:          filename,
		Format:            "md",
		Headers:           headers,
		SampleRows:        sampleRows,
		PlaceholderTokens: placeholderTokens,
		LineCount:         len(lines),
	}, nil
}

func inspectText(filename string, raw []byte) (*TemplateInspection, error) {
	content := string(raw)
	lines := strings.Split(content, "\n")

	sampleRows := [][]string{}
	maxSamples := 12
	for i := 0; i < len(lines) && i < maxSamples; i++ {
		sampleRows = append(sampleRows, []string{lines[i]})
	}

	placeholderTokens := extractPlaceholders(content)

	return &TemplateInspection{
		Filename:          filename,
		Format:            "txt",
		SampleRows:        sampleRows,
		PlaceholderTokens: placeholderTokens,
		LineCount:         len(lines),
	}, nil
}

func extractPlaceholders(content string) []string {
	tokens := make(map[string]bool)

	doubleBrace := regexp.MustCompile(`\{\{([^}]+)\}\}`)
	for _, match := range doubleBrace.FindAllStringSubmatch(content, -1) {
		if len(match) > 1 {
			tokens["{{"+match[1]+"}}"] = true
		}
	}

	singleBrace := regexp.MustCompile(`\{([^}]+)\}`)
	for _, match := range singleBrace.FindAllStringSubmatch(content, -1) {
		if len(match) > 1 {
			tokens["{"+match[1]+"}"] = true
		}
	}

	result := make([]string, 0, len(tokens))
	for token := range tokens {
		result = append(result, token)
	}
	return result
}
