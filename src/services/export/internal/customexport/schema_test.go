package customexport

import (
	"testing"
)

func TestFieldCatalog(t *testing.T) {
	catalog := FieldCatalog()

	expectedDatasets := []string{"sessions", "biometrics", "supplements", "logs", "weight_log"}
	for _, dataset := range expectedDatasets {
		fields, ok := catalog[dataset]
		if !ok {
			t.Errorf("missing dataset: %s", dataset)
		}
		if len(fields) == 0 {
			t.Errorf("empty fields for dataset: %s", dataset)
		}
	}

	if len(catalog["sessions"]) == 0 {
		t.Error("sessions should have fields")
	}
	if len(catalog["biometrics"]) == 0 {
		t.Error("biometrics should have fields")
	}
}

func TestValidateSpec_Valid(t *testing.T) {
	spec := CustomExportSpec{
		Version: 1,
		Format:  "xlsx",
		Datasets: CustomExportDatasets{
			Sessions:    true,
			Biometrics:  false,
			Supplements: false,
			Logs:        false,
			WeightLog:   false,
		},
		Layout: CustomExportLayout{
			Mode:              "one_sheet_per_week",
			WeekSheetPattern:  "Week {week}",
			TemplateWeekSheet: "Week 1",
			SummarySheets:     []string{"Block", "Notes"},
		},
		ProtectedRanges: []CustomExportProtectedRange{
			{Sheet: "Block", Range: "A1:T130", Reason: "Master progression formulas"},
			{Sheet: "Week *", Range: "E16:E16", Reason: "Set balance formula"},
		},
		Mappings: []CustomExportMapping{
			{
				Dataset:        "sessions",
				SheetTarget:    "Week {week}",
				Granularity:    "exercise",
				GroupBy:        "day_of_week",
				OverflowPolicy: "truncate_with_warning",
				Blocks: []CustomExportDayBlock{
					{Day: "Sat", StartRow: 4, MaxRows: 12},
					{Day: "Sun", StartRow: 18, MaxRows: 10},
					{Day: "Tue", StartRow: 30, MaxRows: 11},
					{Day: "Thu", StartRow: 43, MaxRows: 10},
				},
				Columns: []CustomExportColumnMapping{
					{Col: "A", Header: "day", Field: "session.day_of_week", FirstRowOnly: true},
					{Col: "B", Header: "lift", Field: "exercise.name"},
					{Col: "C", Header: "weight (kg)", Field: "exercise.top_weight_kg"},
					{Col: "D", Header: "reps / time", Field: "exercise.reps_summary"},
					{Col: "E", Header: "sets", Field: "exercise.sets_count"},
				},
			},
		},
		TextTemplate: nil,
	}

	err := ValidateSpec(spec)
	if err != nil {
		t.Errorf("valid spec should not error: %v", err)
	}
}

func TestValidateSpec_InvalidVersion(t *testing.T) {
	spec := minimalValidSpec()
	spec.Version = 2

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid version")
	}
}

func TestValidateSpec_InvalidFormat(t *testing.T) {
	spec := minimalValidSpec()
	spec.Format = "pdf"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid format")
	}
}

func TestValidateSpec_MissingSessions(t *testing.T) {
	spec := minimalValidSpec()
	spec.Datasets.Sessions = false

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for missing sessions dataset")
	}
}

func TestValidateSpec_InvalidLayoutMode(t *testing.T) {
	spec := minimalValidSpec()
	spec.Layout.Mode = "invalid"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid layout mode")
	}
}

func TestValidateSpec_OneSheetPerWeekMissingPattern(t *testing.T) {
	spec := minimalValidSpec()
	spec.Layout.Mode = "one_sheet_per_week"
	spec.Layout.WeekSheetPattern = ""

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for missing week_sheet_pattern")
	}
}

func TestValidateSpec_OneSheetPerWeekMissingTemplate(t *testing.T) {
	spec := minimalValidSpec()
	spec.Layout.Mode = "one_sheet_per_week"
	spec.Layout.TemplateWeekSheet = ""

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for missing template_week_sheet")
	}
}

func TestValidateSpec_WeekSheetPatternMissingPlaceholder(t *testing.T) {
	spec := minimalValidSpec()
	spec.Layout.Mode = "one_sheet_per_week"
	spec.Layout.WeekSheetPattern = "Week 1"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for week_sheet_pattern without {week} placeholder")
	}
}
func TestValidateSpec_InvalidDatasetInMapping(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Dataset = "invalid"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid dataset in mapping")
	}
}

func TestValidateSpec_DatasetNotEnabled(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Dataset = "biometrics"
	spec.Datasets.Biometrics = false

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for disabled dataset in mapping")
	}
}

func TestValidateSpec_InvalidGranularity(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Granularity = "invalid"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid granularity")
	}
}

func TestValidateSpec_InvalidGroupBy(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].GroupBy = "invalid"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid group_by")
	}
}

func TestValidateSpec_InvalidOverflowPolicy(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].OverflowPolicy = "invalid"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid overflow_policy")
	}
}

func TestValidateSpec_MissingBlocksForDayOfWeek(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Blocks = nil

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for missing blocks with day_of_week group_by")
	}
}

func TestValidateSpec_EmptyBlocks(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Blocks = []CustomExportDayBlock{}

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for empty blocks")
	}
}

func TestValidateSpec_BlockMissingDay(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Blocks[0].Day = ""

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for block missing day")
	}
}

func TestValidateSpec_BlockNonPositiveStartRow(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Blocks[0].StartRow = 0

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for non-positive start_row")
	}
}

func TestValidateSpec_BlockNonPositiveMaxRows(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Blocks[0].MaxRows = -1

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for non-positive max_rows")
	}
}

func TestValidateSpec_MissingColumns(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Columns = nil

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for missing columns")
	}
}

func TestValidateSpec_InvalidColumnLetter(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Columns[0].Col = "1A"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for invalid column letter")
	}
}

func TestValidateSpec_DuplicateColumns(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Columns = []CustomExportColumnMapping{
		{Col: "A", Header: "h1", Field: "exercise.name"},
		{Col: "A", Header: "h2", Field: "exercise.sets"},
	}

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for duplicate columns")
	}
}

func TestValidateSpec_FieldNotInDataset(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Columns[0].Field = "nonexistent.field"

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for field not in dataset")
	}
}

func TestValidateSpec_TextTemplateOnlyForMdTxt(t *testing.T) {
	spec := minimalValidSpec()
	spec.Format = "xlsx"
	template := "some template"
	spec.TextTemplate = &template

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for text_template with xlsx format")
	}
}

func TestValidateSpec_TextTemplateValidForMd(t *testing.T) {
	spec := minimalValidSpec()
	spec.Format = "md"
	template := "some template"
	spec.TextTemplate = &template

	err := ValidateSpec(spec)
	if err != nil {
		t.Errorf("text_template should be valid for md: %v", err)
	}
}

func TestValidateSpec_TextTemplateValidForTxt(t *testing.T) {
	spec := minimalValidSpec()
	spec.Format = "txt"
	template := "some template"
	spec.TextTemplate = &template

	err := ValidateSpec(spec)
	if err != nil {
		t.Errorf("text_template should be valid for txt: %v", err)
	}
}

func TestValidateSpec_ProtectedRangeMissingFields(t *testing.T) {
	spec := minimalValidSpec()
	spec.ProtectedRanges = []CustomExportProtectedRange{
		{Sheet: "", Range: "A1:B2", Reason: "test"},
	}

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for protected range missing sheet")
	}
}

func TestValidateSpec_FlatGroupByRequiresStartRowMaxRows(t *testing.T) {
	spec := minimalValidSpec()
	spec.Mappings[0].Granularity = "exercise"
	spec.Mappings[0].GroupBy = "flat"
	spec.Mappings[0].Blocks = nil
	spec.Mappings[0].StartRow = 0
	spec.Mappings[0].MaxRows = 0

	err := ValidateSpec(spec)
	if err == nil {
		t.Error("expected error for flat group_by without start_row/max_rows")
	}
}

func minimalValidSpec() CustomExportSpec {
	return CustomExportSpec{
		Version: 1,
		Format:  "xlsx",
		Datasets: CustomExportDatasets{
			Sessions:    true,
			Biometrics:  false,
			Supplements: false,
			Logs:        false,
			WeightLog:   false,
		},
		Layout: CustomExportLayout{
			Mode: "single_sheet",
		},
		ProtectedRanges: []CustomExportProtectedRange{},
		Mappings: []CustomExportMapping{
			{
				Dataset:        "sessions",
				SheetTarget:    "Sheet1",
				Granularity:    "exercise",
				GroupBy:        "day_of_week",
				OverflowPolicy: "truncate_with_warning",
				Blocks: []CustomExportDayBlock{
					{Day: "Mon", StartRow: 1, MaxRows: 10},
				},
				Columns: []CustomExportColumnMapping{
					{Col: "A", Header: "lift", Field: "exercise.name"},
				},
			},
		},
		TextTemplate: nil,
	}
}
