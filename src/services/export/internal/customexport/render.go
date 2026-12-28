package customexport

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"
)

type BundleVideo struct {
	VideoID      string
	S3Key        string
	ProgramName  string
	Week         int
	Day          string
	ExerciseName string
	SetNumber    int
	Filename     string
}

type DatasetBundle struct {
	Sessions    []map[string]any `json:"sessions"`
	Biometrics  []map[string]any `json:"biometrics"`
	Supplements []map[string]any `json:"supplements"`
	Logs        []map[string]any `json:"logs"`
	BlockNotes  []map[string]any `json:"block_notes"`
	DietNotes   []map[string]any `json:"diet_notes"`
	WeightLog   []map[string]any `json:"weight_log"`
	Videos      []BundleVideo    `json:"-"`
}

type RenderedExport struct {
	Format     string
	Filename   string
	Content    []byte
	WeekHashes map[string]string
	Sheets     map[string][][]string
	Warnings   []string
	Conflicts  []string
}

type PreviewResult struct {
	Sheets         map[string][][]string `json:"sheets"`
	WeekHashes     map[string]string     `json:"week_hashes"`
	Truncated      bool                  `json:"truncated"`
	Warnings       []string              `json:"warnings"`
	Conflicts      []string              `json:"conflicts"`
	WouldOverwrite int                   `json:"would_overwrite"`
}

const (
	prefixFormulaChars = "=+-@\t\r"
	maxPreviewWeeks    = 2
	maxPreviewRows     = 50
)

func Render(spec CustomExportSpec, bundle DatasetBundle, templateBytes []byte) (*RenderedExport, error) {
	switch spec.Format {
	case "xlsx":
		return renderXLSX(spec, bundle, templateBytes)
	case "csv":
		return renderCSV(spec, bundle)
	case "md":
		return renderMarkdown(spec, bundle)
	case "txt":
		return renderText(spec, bundle)
	default:
		return nil, fmt.Errorf("unsupported format: %s", spec.Format)
	}
}

func Preview(spec CustomExportSpec, bundle DatasetBundle, templateBytes []byte) (*PreviewResult, error) {
	limitedBundle := limitBundleForPreview(bundle)
	rendered, err := Render(spec, limitedBundle, templateBytes)
	if err != nil {
		return nil, err
	}
	return &PreviewResult{
		Sheets:         rendered.Sheets,
		WeekHashes:     rendered.WeekHashes,
		Truncated:      true,
		Warnings:       rendered.Warnings,
		Conflicts:      rendered.Conflicts,
		WouldOverwrite: len(rendered.Conflicts),
	}, nil
}

func ComputeWeekHashes(spec CustomExportSpec, bundle DatasetBundle) map[string]string {
	weeks := extractWeeks(bundle.Sessions)
	hashes := make(map[string]string)
	for _, week := range weeks {
		weekBundle := filterBundleByWeek(bundle, week)
		hash := computeWeekHash(spec, weekBundle)
		hashes[week] = hash
	}
	return hashes
}

func limitBundleForPreview(bundle DatasetBundle) DatasetBundle {
	weeks := extractWeeks(bundle.Sessions)
	sort.Strings(weeks)
	previewWeeks := weeks
	if len(previewWeeks) > maxPreviewWeeks {
		previewWeeks = previewWeeks[:maxPreviewWeeks]
	}
	filtered := filterBundleByWeeks(bundle, previewWeeks)
	for dsName, rows := range map[string][]map[string]any{
		"sessions":    filtered.Sessions,
		"biometrics":  filtered.Biometrics,
		"supplements": filtered.Supplements,
		"logs":        filtered.Logs,
		"block_notes": filtered.BlockNotes,
		"diet_notes":  filtered.DietNotes,
		"weight_log":  filtered.WeightLog,
	} {
		if len(rows) > maxPreviewRows {
			switch dsName {
			case "sessions":
				filtered.Sessions = rows[:maxPreviewRows]
			case "biometrics":
				filtered.Biometrics = rows[:maxPreviewRows]
			case "supplements":
				filtered.Supplements = rows[:maxPreviewRows]
			case "logs":
				filtered.Logs = rows[:maxPreviewRows]
			case "block_notes":
				filtered.BlockNotes = rows[:maxPreviewRows]
			case "diet_notes":
				filtered.DietNotes = rows[:maxPreviewRows]
			case "weight_log":
				filtered.WeightLog = rows[:maxPreviewRows]
			}
		}
	}
	return filtered
}

func extractWeeks(sessions []map[string]any) []string {
	weekSet := make(map[string]bool)
	for _, s := range sessions {
		if w, ok := s["session.week_number"]; ok {
			weekSet[fmt.Sprint(w)] = true
		} else if w, ok := s["session.week"]; ok {
			weekSet[fmt.Sprint(w)] = true
		}
	}
	weeks := make([]string, 0, len(weekSet))
	for w := range weekSet {
		weeks = append(weeks, w)
	}
	sort.Strings(weeks)
	return weeks
}

func renderXLSX(spec CustomExportSpec, bundle DatasetBundle, templateBytes []byte) (*RenderedExport, error) {
	var f *excelize.File
	var err error
	if len(templateBytes) > 0 {
		f, err = excelize.OpenReader(bytes.NewReader(templateBytes))
		if err != nil {
			return nil, fmt.Errorf("open template: %w", err)
		}
	} else {
		f = excelize.NewFile()
		defer func() { _ = f.Close() }()
	}

	fullCalcOnLoad := true
	_ = f.SetCalcProps(&excelize.CalcPropsOptions{FullCalcOnLoad: &fullCalcOnLoad})

	weekHashes := make(map[string]string)
	sheetsData := make(map[string][][]string)
	warnings := []string{}
	sheetsConflicts := []string{}

	weeks := extractWeeks(bundle.Sessions)
	sort.Strings(weeks)

	for _, mapping := range spec.Mappings {
		if spec.Layout.Mode == "one_sheet_per_week" {
			templateSheet := spec.Layout.TemplateWeekSheet
			for _, week := range weeks {
				if mapping.Week != "" && mapping.Week != week {
					continue
				}
				sheetName := spec.Layout.WeekSheets[week]
				if sheetName == "" {
					if mapping.Week == week && mapping.SheetTarget != "" {
						sheetName = mapping.SheetTarget
					} else {
						sheetName = strings.Replace(spec.Layout.WeekSheetPattern, "{week}", week, -1)
					}
				}
				weekBundle := filterBundleByWeek(bundle, week)
				weekHashes[week] = computeWeekHash(spec, weekBundle)

				if index, _ := f.GetSheetIndex(sheetName); index < 0 {
					if templateSheet != "" {
						if templateIndex, _ := f.GetSheetIndex(templateSheet); templateIndex >= 0 {
							created, err := f.NewSheet(sheetName)
							if err != nil {
								return nil, fmt.Errorf("new sheet: %w", err)
							}
							if err := f.CopySheet(templateIndex, created); err != nil {
								return nil, fmt.Errorf("copy template sheet: %w", err)
							}
						} else if _, err := f.NewSheet(sheetName); err != nil {
							return nil, fmt.Errorf("new sheet: %w", err)
						}
					} else if _, err := f.NewSheet(sheetName); err != nil {
						return nil, fmt.Errorf("new sheet: %w", err)
					}
				}

				formulaCells := getProtectedCells(f, sheetName, spec.ProtectedRanges)
				conflicts := mappingConflictCells(f, sheetName, mapping, weekBundle, formulaCells, spec.ReplaceExisting)
				sheetsConflicts = append(sheetsConflicts, conflicts...)
				w := writeMappingToSheet(f, sheetName, mapping, weekBundle, formulaCells, spec.ReplaceExisting)
				warnings = append(warnings, w...)

				rows, _ := f.GetRows(sheetName)
				sheetsData[sheetName] = rows
			}
			for _, summary := range spec.Layout.SummarySheets {
				if index, _ := f.GetSheetIndex(summary); index >= 0 {
					formulaCells := getProtectedCells(f, summary, spec.ProtectedRanges)
					sheetsConflicts = append(sheetsConflicts, mappingConflictCells(f, summary, mapping, bundle, formulaCells, spec.ReplaceExisting)...)
					w := writeMappingToSheet(f, summary, mapping, bundle, formulaCells, spec.ReplaceExisting)
					warnings = append(warnings, w...)
					rows, _ := f.GetRows(summary)
					sheetsData[summary] = rows
				}
			}
		} else {
			sheetName := mapping.SheetTarget
			if index, _ := f.GetSheetIndex(sheetName); index < 0 {
				f.NewSheet(sheetName)
			}
			formulaCells := getProtectedCells(f, sheetName, spec.ProtectedRanges)
			sheetsConflicts = append(sheetsConflicts, mappingConflictCells(f, sheetName, mapping, bundle, formulaCells, spec.ReplaceExisting)...)
			w := writeMappingToSheet(f, sheetName, mapping, bundle, formulaCells, spec.ReplaceExisting)
			warnings = append(warnings, w...)
			rows, _ := f.GetRows(sheetName)
			sheetsData[sheetName] = rows
		}
	}

	if len(templateBytes) == 0 {
		if idx, err := f.GetSheetIndex("Sheet1"); err == nil && idx > 0 {
			f.DeleteSheet("Sheet1")
		}
	}

	content, err := f.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("write xlsx: %w", err)
	}

	return &RenderedExport{
		Format:     "xlsx",
		Filename:   "export.xlsx",
		Content:    content.Bytes(),
		WeekHashes: weekHashes,
		Sheets:     sheetsData,
		Warnings:   warnings,
		Conflicts:  uniqueStrings(sheetsConflicts),
	}, nil
}

func filterBundleByWeek(bundle DatasetBundle, week string) DatasetBundle {
	return filterBundleByWeeks(bundle, []string{week})
}

func filterBundleByWeeks(bundle DatasetBundle, weeks []string) DatasetBundle {
	weekSet := make(map[string]bool)
	for _, w := range weeks {
		weekSet[w] = true
	}
	filter := func(rows []map[string]any, weekKey string) []map[string]any {
		var out []map[string]any
		for _, r := range rows {
			if w, ok := r[weekKey]; ok && weekSet[fmt.Sprint(w)] {
				out = append(out, r)
			}
		}
		return out
	}
	return DatasetBundle{
		Sessions:    filter(bundle.Sessions, "session.week_number"),
		Biometrics:  filter(bundle.Biometrics, "biometrics.week"),
		Supplements: filter(bundle.Supplements, "supplement.week"),
		Logs:        filter(bundle.Logs, "log.week"),
		BlockNotes:  filter(bundle.BlockNotes, "block_note.week"),
		DietNotes:   filter(bundle.DietNotes, "diet_note.week"),
		WeightLog:   filter(bundle.WeightLog, "weight_log.week"),
	}
}

func getFormulaCells(f *excelize.File, sheetName string) map[string]bool {
	cells := make(map[string]bool)
	rows, _ := f.GetRows(sheetName)
	colCount := 0
	for _, row := range rows {
		if len(row) > colCount {
			colCount = len(row)
		}
	}
	for rowIdx := 1; rowIdx <= len(rows); rowIdx++ {
		for colIdx := 1; colIdx <= colCount; colIdx++ {
			cellName, _ := excelize.CoordinatesToCellName(colIdx, rowIdx)
			formula, _ := f.GetCellFormula(sheetName, cellName)
			if formula != "" {
				cells[cellName] = true
			}
		}
	}
	return cells
}

func getProtectedCells(f *excelize.File, sheetName string, protected []CustomExportProtectedRange) map[string]bool {
	cells := getFormulaCells(f, sheetName)
	addRange := func(start, end string) {
		startCol, startRow, startErr := excelize.CellNameToCoordinates(start)
		endCol, endRow, endErr := excelize.CellNameToCoordinates(end)
		if startErr != nil || endErr != nil {
			return
		}
		for row := startRow; row <= endRow; row++ {
			for col := startCol; col <= endCol; col++ {
				cell, err := excelize.CoordinatesToCellName(col, row)
				if err == nil {
					cells[cell] = true
				}
			}
		}
	}
	merged, _ := f.GetMergeCells(sheetName)
	for _, area := range merged {
		addRange(area.GetStartAxis(), area.GetEndAxis())
	}
	for _, area := range protected {
		if area.Sheet != sheetName {
			continue
		}
		parts := strings.Split(strings.TrimSpace(area.Range), ":")
		if len(parts) == 1 {
			parts = append(parts, parts[0])
		}
		if len(parts) == 2 {
			addRange(parts[0], parts[1])
		}
	}
	return cells
}

func mappingConflictCells(f *excelize.File, sheetName string, mapping CustomExportMapping, bundle DatasetBundle, protected map[string]bool, replaceExisting bool) []string {
	if replaceExisting {
		return nil
	}
	rows := getDatasetRows(bundle, mapping.Dataset)
	addresses := []string{}
	appendRow := func(index, start int, row map[string]any) {
		for _, col := range mapping.Columns {
			if row[col.Field] == nil {
				continue
			}
			cell := col.Col + strconv.Itoa(start+index)
			if protected[cell] {
				continue
			}
			value, err := f.GetCellValue(sheetName, cell)
			if err == nil && strings.TrimSpace(value) != "" {
				addresses = append(addresses, sheetName+"!"+cell)
			}
		}
	}
	if mapping.Granularity == "exercise" || mapping.Granularity == "set" {
		if mapping.GroupBy != "flat" {
			byDay := groupRowsByBlockDay(rows, mapping.Blocks)
			for _, block := range mapping.Blocks {
				for index, row := range byDay[block.Day] {
					if index >= block.MaxRows {
						break
					}
					appendRow(index, block.StartRow, row)
				}
			}
		} else {
			for index, row := range rows {
				if index >= mapping.MaxRows {
					break
				}
				appendRow(index, mapping.StartRow, row)
			}
		}
	} else {
		start, max := mapping.StartRow, mapping.MaxRows
		if start <= 0 {
			start = 1
		}
		if max <= 0 {
			max = len(rows)
		}
		for index, row := range rows {
			if index >= max {
				break
			}
			appendRow(index, start, row)
		}
	}
	return addresses
}

func uniqueStrings(values []string) []string {
	seen := map[string]bool{}
	result := []string{}
	for _, value := range values {
		if !seen[value] {
			seen[value] = true
			result = append(result, value)
		}
	}
	return result
}

func writeMappingToSheet(f *excelize.File, sheetName string, mapping CustomExportMapping, bundle DatasetBundle, formulaCells map[string]bool, replaceExisting bool) []string {
	warnings := []string{}
	rows := getDatasetRows(bundle, mapping.Dataset)

	if mapping.Granularity == "exercise" || mapping.Granularity == "set" {
		if mapping.GroupBy == "flat" {
			w := writeFlat(f, sheetName, mapping, rows, formulaCells, replaceExisting)
			warnings = append(warnings, w...)
		} else {
			w := writeDayBlocks(f, sheetName, mapping, rows, formulaCells, replaceExisting)
			warnings = append(warnings, w...)
		}
	} else if mapping.Granularity == "session" {
		w := writeSessions(f, sheetName, mapping, rows, formulaCells, replaceExisting)
		warnings = append(warnings, w...)
	}
	return warnings
}

func writeFlat(f *excelize.File, sheetName string, mapping CustomExportMapping, rows []map[string]any, formulaCells map[string]bool, replaceExisting bool) []string {
	warnings := []string{}
	startRow := mapping.StartRow
	maxRows := mapping.MaxRows
	for i, row := range rows {
		if i >= maxRows {
			if mapping.OverflowPolicy == "truncate_with_warning" {
				warnings = append(warnings, fmt.Sprintf("truncated %d rows exceeding max_rows %d", len(rows)-i, maxRows))
			} else if mapping.OverflowPolicy == "error" {
				warnings = append(warnings, fmt.Sprintf("overflow error: %d rows exceed max_rows %d", len(rows), maxRows))
			}
			break
		}
		targetRow := startRow + i
		for _, col := range mapping.Columns {
			cell := col.Col + strconv.Itoa(targetRow)
			if formulaCells[cell] || !canWriteCell(f, sheetName, cell, replaceExisting) {
				continue
			}
			val := mappedColumnValue(row, col)
			if val != nil {
				f.SetCellValue(sheetName, cell, val)
				if (col.Field == "exercise.video_url" || col.Field == "session.video_folder_url") && isHTTPURL(fmt.Sprint(val)) {
					f.SetCellHyperLink(sheetName, cell, fmt.Sprint(val), "External")
				}
			}
		}
	}
	if mapping.OverflowPolicy == "append_below" && len(rows) > maxRows {
		for i := maxRows; i < len(rows); i++ {
			targetRow := startRow + i
			for _, col := range mapping.Columns {
				cell := col.Col + strconv.Itoa(targetRow)
				if formulaCells[cell] || !canWriteCell(f, sheetName, cell, replaceExisting) {
					continue
				}
				val := mappedColumnValue(rows[i], col)
				if val != nil {
					f.SetCellValue(sheetName, cell, val)
					if (col.Field == "exercise.video_url" || col.Field == "session.video_folder_url") && isHTTPURL(fmt.Sprint(val)) {
						f.SetCellHyperLink(sheetName, cell, fmt.Sprint(val), "External")
					}
				}
			}
		}
	}
	return warnings
}

func mappedColumnValue(row map[string]any, column CustomExportColumnMapping) any {
	value := row[column.Field]
	if value == nil || column.Unit != "lb" || !strings.HasSuffix(column.Field, "_kg") && !strings.HasSuffix(column.Field, ".kg") {
		return value
	}
	parsed, err := strconv.ParseFloat(fmt.Sprint(value), 64)
	if err != nil {
		return value
	}
	return parsed * 2.2046226218
}

func isHTTPURL(s string) bool {
	return strings.HasPrefix(s, "http://") || strings.HasPrefix(s, "https://")
}

func canWriteCell(f *excelize.File, sheetName, cell string, replaceExisting bool) bool {
	value, err := f.GetCellValue(sheetName, cell)
	return err == nil && (replaceExisting || strings.TrimSpace(value) == "")
}

func writeDayBlocks(f *excelize.File, sheetName string, mapping CustomExportMapping, rows []map[string]any, formulaCells map[string]bool, replaceExisting bool) []string {
	warnings := []string{}
	byDay := groupRowsByBlockDay(rows, mapping.Blocks)
	for _, block := range mapping.Blocks {
		dayRows := byDay[block.Day]
		for i, row := range dayRows {
			if i >= block.MaxRows {
				if mapping.OverflowPolicy == "truncate_with_warning" {
					warnings = append(warnings, fmt.Sprintf("day %s truncated %d rows exceeding max_rows %d", block.Day, len(dayRows)-i, block.MaxRows))
				} else if mapping.OverflowPolicy == "error" {
					warnings = append(warnings, fmt.Sprintf("day %s overflow error: %d rows exceed max_rows %d", block.Day, len(dayRows), block.MaxRows))
				}
				break
			}
			targetRow := block.StartRow + i
			for _, col := range mapping.Columns {
				cell := col.Col + strconv.Itoa(targetRow)
				if formulaCells[cell] || !canWriteCell(f, sheetName, cell, replaceExisting) {
					continue
				}
				val := mappedColumnValue(row, col)
				if val != nil {
					if col.FirstRowOnly && i > 0 {
						continue
					}
					f.SetCellValue(sheetName, cell, val)
					if (col.Field == "exercise.video_url" || col.Field == "session.video_folder_url") && isHTTPURL(fmt.Sprint(val)) {
						f.SetCellHyperLink(sheetName, cell, fmt.Sprint(val), "External")
					}
				}
			}
		}
		if mapping.OverflowPolicy == "append_below" && len(dayRows) > block.MaxRows {
			for i := block.MaxRows; i < len(dayRows); i++ {
				targetRow := block.StartRow + i
				for _, col := range mapping.Columns {
					cell := col.Col + strconv.Itoa(targetRow)
					if formulaCells[cell] || !canWriteCell(f, sheetName, cell, replaceExisting) {
						continue
					}
					val := mappedColumnValue(dayRows[i], col)
					if val != nil {
						if col.FirstRowOnly {
							continue
						}
						f.SetCellValue(sheetName, cell, val)
						if (col.Field == "exercise.video_url" || col.Field == "session.video_folder_url") && isHTTPURL(fmt.Sprint(val)) {
							f.SetCellHyperLink(sheetName, cell, fmt.Sprint(val), "External")
						}
					}
				}
			}
		}
	}
	return warnings
}

func groupRowsByBlockDay(rows []map[string]any, blocks []CustomExportDayBlock) map[string][]map[string]any {
	byDay := make(map[string][]map[string]any)
	useProgramDay := false
	for _, block := range blocks {
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(block.Day)), "day ") {
			useProgramDay = true
			break
		}
	}
	sessionOrder := make(map[string]int)
	for _, row := range rows {
		day := fmt.Sprint(row["session.day_of_week"])
		if useProgramDay {
			day = strings.TrimSpace(fmt.Sprint(row["session.day"]))
			if !strings.HasPrefix(strings.ToLower(day), "day ") {
				key := strings.TrimSpace(fmt.Sprint(row["session.id"]))
				if key == "" {
					key = strings.TrimSpace(fmt.Sprint(row["session.date"])) + "/" + day
				}
				if sessionOrder[key] == 0 {
					sessionOrder[key] = len(sessionOrder) + 1
				}
				day = fmt.Sprintf("Day %d", sessionOrder[key])
			}
		}
		byDay[day] = append(byDay[day], row)
	}
	return byDay
}

func renderCSV(spec CustomExportSpec, bundle DatasetBundle) (*RenderedExport, error) {
	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)

	for _, mapping := range spec.Mappings {
		rows := getDatasetRows(bundle, mapping.Dataset)
		headers := make([]string, len(mapping.Columns))
		for i, col := range mapping.Columns {
			headers[i] = escapeCSVFormula(col.Header)
		}
		if err := writer.Write(headers); err != nil {
			return nil, err
		}

		for _, row := range rows {
			record := make([]string, len(mapping.Columns))
			for i, col := range mapping.Columns {
				val := mappedColumnValue(row, col)
				if val != nil {
					record[i] = escapeCSVFormula(fmt.Sprint(val))
				}
			}
			if err := writer.Write(record); err != nil {
				return nil, err
			}
		}
	}

	writer.Flush()
	if err := writer.Error(); err != nil {
		return nil, err
	}

	return &RenderedExport{
		Format:   "csv",
		Filename: "export.csv",
		Content:  buf.Bytes(),
	}, nil
}

func escapeCSVFormula(s string) string {
	if len(s) > 0 && strings.ContainsAny(string(s[0]), prefixFormulaChars) {
		return "'" + s
	}
	return s
}

func renderMarkdown(spec CustomExportSpec, bundle DatasetBundle) (*RenderedExport, error) {
	var buf bytes.Buffer

	if spec.TextTemplate != nil {
		content := *spec.TextTemplate
		for _, mapping := range spec.Mappings {
			rows := getDatasetRows(bundle, mapping.Dataset)
			table := buildMarkdownTable(mapping, rows)
			content = strings.ReplaceAll(content, "{{table}}", table)
		}
		buf.WriteString(content)
	} else {
		for _, mapping := range spec.Mappings {
			rows := getDatasetRows(bundle, mapping.Dataset)
			buf.WriteString(buildMarkdownTable(mapping, rows))
			buf.WriteString("\n\n")
		}
	}

	return &RenderedExport{
		Format:   "md",
		Filename: "export.md",
		Content:  buf.Bytes(),
	}, nil
}

func buildMarkdownTable(mapping CustomExportMapping, rows []map[string]any) string {
	var buf bytes.Buffer
	headers := make([]string, len(mapping.Columns))
	for i, col := range mapping.Columns {
		headers[i] = col.Header
	}
	buf.WriteString("| " + strings.Join(headers, " | ") + " |\n")
	buf.WriteString("| " + strings.Repeat("--- | ", len(headers)) + "\n")
	for _, row := range rows {
		cells := make([]string, len(mapping.Columns))
		for i, col := range mapping.Columns {
			val := mappedColumnValue(row, col)
			if val != nil {
				cells[i] = fmt.Sprint(val)
			}
		}
		buf.WriteString("| " + strings.Join(cells, " | ") + " |\n")
	}
	return buf.String()
}

func renderText(spec CustomExportSpec, bundle DatasetBundle) (*RenderedExport, error) {
	var buf bytes.Buffer

	if spec.TextTemplate != nil {
		content := *spec.TextTemplate
		for _, mapping := range spec.Mappings {
			rows := getDatasetRows(bundle, mapping.Dataset)
			table := buildTextTable(mapping, rows)
			content = strings.ReplaceAll(content, "{{table}}", table)
		}
		buf.WriteString(content)
	} else {
		for _, mapping := range spec.Mappings {
			rows := getDatasetRows(bundle, mapping.Dataset)
			buf.WriteString(buildTextTable(mapping, rows))
			buf.WriteString("\n\n")
		}
	}

	return &RenderedExport{
		Format:   "txt",
		Filename: "export.txt",
		Content:  buf.Bytes(),
	}, nil
}

func buildTextTable(mapping CustomExportMapping, rows []map[string]any) string {
	var buf bytes.Buffer
	headers := make([]string, len(mapping.Columns))
	widths := make([]int, len(mapping.Columns))
	for i, col := range mapping.Columns {
		headers[i] = col.Header
		widths[i] = len(col.Header)
	}
	allRows := make([][]string, len(rows))
	for r, row := range rows {
		allRows[r] = make([]string, len(mapping.Columns))
		for i, col := range mapping.Columns {
			val := mappedColumnValue(row, col)
			if val != nil {
				s := fmt.Sprint(val)
				allRows[r][i] = s
				if len(s) > widths[i] {
					widths[i] = len(s)
				}
			}
		}
	}
	format := make([]string, len(widths))
	for i, w := range widths {
		format[i] = "%-" + strconv.Itoa(w) + "s"
	}
	headerFmt := strings.Join(format, " | ")
	buf.WriteString(fmt.Sprintf(headerFmt+"\n", toInterfaceSlice(headers)...))
	sep := make([]string, len(widths))
	for i, w := range widths {
		sep[i] = strings.Repeat("-", w)
	}
	buf.WriteString(strings.Join(sep, "-+-") + "\n")
	for _, row := range allRows {
		buf.WriteString(fmt.Sprintf(headerFmt+"\n", toInterfaceSlice(row)...))
	}
	return buf.String()
}

func toInterfaceSlice(s []string) []any {
	out := make([]any, len(s))
	for i, v := range s {
		out[i] = v
	}
	return out
}

func writeSessions(f *excelize.File, sheetName string, mapping CustomExportMapping, rows []map[string]any, formulaCells map[string]bool, replaceExisting bool) []string {
	warnings := []string{}
	startRow := mapping.StartRow
	if startRow <= 0 {
		startRow = 1
	}
	maxRows := mapping.MaxRows
	if maxRows <= 0 {
		maxRows = len(rows)
	}
	for i, row := range rows {
		if i >= maxRows {
			if mapping.OverflowPolicy == "truncate_with_warning" {
				warnings = append(warnings, fmt.Sprintf("truncated %d rows exceeding max_rows %d", len(rows)-i, maxRows))
			} else if mapping.OverflowPolicy == "error" {
				warnings = append(warnings, fmt.Sprintf("overflow error: %d rows exceed max_rows %d", len(rows), maxRows))
			}
			break
		}
		targetRow := startRow + i
		for _, col := range mapping.Columns {
			cell := col.Col + strconv.Itoa(targetRow)
			if formulaCells[cell] || !canWriteCell(f, sheetName, cell, replaceExisting) {
				continue
			}
			val := mappedColumnValue(row, col)
			if val != nil {
				f.SetCellValue(sheetName, cell, val)
				if (col.Field == "exercise.video_url" || col.Field == "session.video_folder_url") && isHTTPURL(fmt.Sprint(val)) {
					f.SetCellHyperLink(sheetName, cell, fmt.Sprint(val), "External")
				}
			}
		}
	}
	if mapping.OverflowPolicy == "append_below" && len(rows) > maxRows {
		for i := maxRows; i < len(rows); i++ {
			targetRow := startRow + i
			for _, col := range mapping.Columns {
				cell := col.Col + strconv.Itoa(targetRow)
				if formulaCells[cell] || !canWriteCell(f, sheetName, cell, replaceExisting) {
					continue
				}
				val := mappedColumnValue(rows[i], col)
				if val != nil {
					f.SetCellValue(sheetName, cell, val)
					if (col.Field == "exercise.video_url" || col.Field == "session.video_folder_url") && isHTTPURL(fmt.Sprint(val)) {
						f.SetCellHyperLink(sheetName, cell, fmt.Sprint(val), "External")
					}
				}
			}
		}
	}
	return warnings
}

func getDatasetRows(bundle DatasetBundle, dataset string) []map[string]any {
	switch dataset {
	case "sessions":
		return bundle.Sessions
	case "biometrics":
		return bundle.Biometrics
	case "supplements":
		return bundle.Supplements
	case "logs":
		return bundle.Logs
	case "block_notes":
		return bundle.BlockNotes
	case "diet_notes":
		return bundle.DietNotes
	case "weight_log":
		return bundle.WeightLog
	default:
		return nil
	}
}
func computeWeekHash(spec CustomExportSpec, bundle DatasetBundle) string {
	var buf bytes.Buffer
	for _, mapping := range spec.Mappings {
		rows := getDatasetRows(bundle, mapping.Dataset)
		for _, row := range rows {
			for _, col := range mapping.Columns {
				buf.WriteString(fmt.Sprint(row[col.Field]))
			}
		}
	}
	hash := sha256.Sum256(buf.Bytes())
	return "sha256:" + hex.EncodeToString(hash[:])
}
