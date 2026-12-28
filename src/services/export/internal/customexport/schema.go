package customexport

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

type VideoStore interface {
	GetVideo(ctx context.Context, s3Key string) ([]byte, string, error)
}

type CustomExportDatasets struct {
	Sessions    bool `json:"sessions"`
	Biometrics  bool `json:"biometrics"`
	Supplements bool `json:"supplements"`
	Logs        bool `json:"logs"`
	BlockNotes  bool `json:"block_notes"`
	DietNotes   bool `json:"diet_notes"`
	WeightLog   bool `json:"weight_log"`
}

type CustomExportColumnMapping struct {
	Col          string `json:"col"`
	Header       string `json:"header"`
	Field        string `json:"field"`
	Unit         string `json:"unit,omitempty"`
	FirstRowOnly bool   `json:"first_row_only,omitempty"`
}

type CustomExportDayBlock struct {
	Day      string `json:"day"`
	StartRow int    `json:"start_row"`
	MaxRows  int    `json:"max_rows"`
}

type CustomExportMapping struct {
	Dataset        string                      `json:"dataset"`
	Week           string                      `json:"week,omitempty"`
	SheetTarget    string                      `json:"sheet_target"`
	Granularity    string                      `json:"granularity"`
	GroupBy        string                      `json:"group_by"`
	OverflowPolicy string                      `json:"overflow_policy"`
	StartRow       int                         `json:"start_row,omitempty"`
	MaxRows        int                         `json:"max_rows,omitempty"`
	Blocks         []CustomExportDayBlock      `json:"blocks,omitempty"`
	Columns        []CustomExportColumnMapping `json:"columns"`
}

type CustomExportProtectedRange struct {
	Sheet  string `json:"sheet"`
	Range  string `json:"range"`
	Reason string `json:"reason"`
}

type CustomExportLayout struct {
	Mode              string            `json:"mode"`
	WeekSheetPattern  string            `json:"week_sheet_pattern,omitempty"`
	TemplateWeekSheet string            `json:"template_week_sheet,omitempty"`
	SummarySheets     []string          `json:"summary_sheets,omitempty"`
	WeekSheets        map[string]string `json:"week_sheets,omitempty"`
}

type CustomExportSpec struct {
	Version         int                          `json:"version"`
	Format          string                       `json:"format"`
	Datasets        CustomExportDatasets         `json:"datasets"`
	Layout          CustomExportLayout           `json:"layout"`
	ProtectedRanges []CustomExportProtectedRange `json:"protected_ranges"`
	Mappings        []CustomExportMapping        `json:"mappings"`
	TextTemplate    *string                      `json:"text_template"`
	ReplaceExisting bool                         `json:"replace_existing,omitempty"`
}

var validFormats = map[string]bool{
	"xlsx": true,
	"csv":  true,
	"md":   true,
	"txt":  true,
}

var validGranularities = map[string]bool{
	"exercise": true,
	"set":      true,
	"session":  true,
}

var validGroupBys = map[string]bool{
	"day_of_week":  true,
	"session_date": true,
	"flat":         true,
}

var validOverflowPolicies = map[string]bool{
	"truncate_with_warning": true,
	"append_below":          true,
	"error":                 true,
}

var validLayoutModes = map[string]bool{
	"one_sheet_per_week": true,
	"single_sheet":       true,
}

var validDatasets = map[string]bool{
	"sessions":    true,
	"biometrics":  true,
	"supplements": true,
	"logs":        true,
	"block_notes": true,
	"diet_notes":  true,
	"weight_log":  true,
}

var fieldCatalog = map[string][]string{
	"sessions": {
		"session.id", "session.date", "session.week", "session.week_number",
		"session.block", "session.phase_name", "session.day", "session.status",
		"session.completed", "session.body_weight_kg", "session.session_rpe",
		"session.session_notes", "session.day_of_week", "session.program_name",
		"session.video_folder_url",
		"exercise.name", "exercise.sets", "exercise.reps", "exercise.kg", "exercise.distance_km",
		"exercise.rpe", "exercise.notes", "exercise.top_weight_kg",
		"exercise.reps_summary", "exercise.sets_count", "exercise.video_url",
		"exercise.video_links",
		"exercise.video_link_status",
		"set.reps", "set.kg", "set.rpe", "set.distance_km",
	},
	"biometrics": {
		"biometrics.date", "biometrics.sleep_hours", "biometrics.hrv_ms",
		"biometrics.resting_hr_bpm", "biometrics.body_weight_kg",
		"biometrics.body_fat_pct", "biometrics.muscle_mass_kg",
		"biometrics.water_intake_l", "biometrics.mood_score",
		"biometrics.energy_score", "biometrics.stress_score",
		"biometrics.soreness_score", "biometrics.notes",
	},
	"supplements": {
		"supplement.name", "supplement.dose", "supplement.timing",
		"supplement.notes", "supplement.block_id", "supplement.phase",
	},
	"logs": {
		"log.date", "log.type", "log.content", "log.block_id",
	},
	"block_notes": {"block_note.date", "block_note.notes", "block_note.block_id", "block_note.block"},
	"diet_notes":  {"diet_note.date", "diet_note.notes", "diet_note.type"},
	"weight_log": {
		"weight_log.date", "weight_log.kg", "weight_log.source",
	},
}

var datasetFields = map[string]map[string]bool{
	"sessions":    make(map[string]bool),
	"biometrics":  make(map[string]bool),
	"supplements": make(map[string]bool),
	"logs":        make(map[string]bool),
	"block_notes": make(map[string]bool),
	"diet_notes":  make(map[string]bool),
	"weight_log":  make(map[string]bool),
}

func init() {
	for dataset, fields := range fieldCatalog {
		for _, field := range fields {
			datasetFields[dataset][field] = true
		}
	}
}

func FieldCatalog() map[string][]string {
	catalog := make(map[string][]string, len(fieldCatalog))
	for dataset, fields := range fieldCatalog {
		catalog[dataset] = make([]string, len(fields))
		copy(catalog[dataset], fields)
	}
	return catalog
}

func ValidateSpec(spec CustomExportSpec) error {
	if spec.Version != 1 {
		return fmt.Errorf("unsupported version: %d", spec.Version)
	}

	if !validFormats[spec.Format] {
		return fmt.Errorf("invalid format: %s (must be xlsx, csv, md, or txt)", spec.Format)
	}

	if !spec.Datasets.Sessions {
		return errors.New("sessions dataset is required")
	}

	enabledDatasets := map[string]bool{
		"sessions":    spec.Datasets.Sessions,
		"biometrics":  spec.Datasets.Biometrics,
		"supplements": spec.Datasets.Supplements,
		"logs":        spec.Datasets.Logs,
		"block_notes": spec.Datasets.BlockNotes,
		"diet_notes":  spec.Datasets.DietNotes,
		"weight_log":  spec.Datasets.WeightLog,
	}

	if !validLayoutModes[spec.Layout.Mode] {
		return fmt.Errorf("invalid layout mode: %s", spec.Layout.Mode)
	}

	if spec.Layout.Mode == "one_sheet_per_week" {
		if spec.Layout.WeekSheetPattern == "" && len(spec.Layout.WeekSheets) == 0 {
			return errors.New("week_sheet_pattern is required for one_sheet_per_week mode")
		}
		if spec.Layout.TemplateWeekSheet == "" && len(spec.Layout.WeekSheets) == 0 {
			return errors.New("template_week_sheet is required for one_sheet_per_week mode")
		}
		if spec.Layout.WeekSheetPattern != "" && !strings.Contains(spec.Layout.WeekSheetPattern, "{week}") {
			return errors.New("week_sheet_pattern must contain {week} placeholder")
		}
	}

	for _, pr := range spec.ProtectedRanges {
		if pr.Sheet == "" || pr.Range == "" || pr.Reason == "" {
			return errors.New("protected range must have sheet, range, and reason")
		}
	}

	if len(spec.Mappings) == 0 {
		return errors.New("at least one mapping is required")
	}

	for i, mapping := range spec.Mappings {
		if !validDatasets[mapping.Dataset] {
			return fmt.Errorf("mapping %d: invalid dataset: %s", i, mapping.Dataset)
		}
		if !enabledDatasets[mapping.Dataset] {
			return fmt.Errorf("mapping %d: dataset %s is not enabled", i, mapping.Dataset)
		}
		if mapping.SheetTarget == "" {
			return fmt.Errorf("mapping %d: sheet_target is required", i)
		}
		if !validGranularities[mapping.Granularity] {
			return fmt.Errorf("mapping %d: invalid granularity: %s", i, mapping.Granularity)
		}
		if !validGroupBys[mapping.GroupBy] {
			return fmt.Errorf("mapping %d: invalid group_by: %s", i, mapping.GroupBy)
		}
		if !validOverflowPolicies[mapping.OverflowPolicy] {
			return fmt.Errorf("mapping %d: invalid overflow_policy: %s", i, mapping.OverflowPolicy)
		}

		if mapping.Granularity == "exercise" || mapping.Granularity == "set" {
			if mapping.GroupBy == "flat" {
				if mapping.StartRow <= 0 {
					return fmt.Errorf("mapping %d: start_row must be positive for flat group_by", i)
				}
				if mapping.MaxRows <= 0 {
					return fmt.Errorf("mapping %d: max_rows must be positive for flat group_by", i)
				}
			} else {
				if len(mapping.Blocks) == 0 {
					return fmt.Errorf("mapping %d: blocks required for day_of_week or session_date group_by", i)
				}
				for j, block := range mapping.Blocks {
					if block.Day == "" {
						return fmt.Errorf("mapping %d block %d: day is required", i, j)
					}
					if block.StartRow <= 0 {
						return fmt.Errorf("mapping %d block %d: start_row must be positive", i, j)
					}
					if block.MaxRows <= 0 {
						return fmt.Errorf("mapping %d block %d: max_rows must be positive", i, j)
					}
				}
			}
		}

		if len(mapping.Columns) == 0 {
			return fmt.Errorf("mapping %d: at least one column mapping is required", i)
		}

		colRegex := regexp.MustCompile(`^[A-Z]+$`)
		usedCols := make(map[string]bool)
		for j, col := range mapping.Columns {
			if col.Unit != "" && col.Unit != "kg" && col.Unit != "lb" {
				return fmt.Errorf("mapping %d column %d: unit must be kg or lb", i, j)
			}
			if !colRegex.MatchString(col.Col) {
				return fmt.Errorf("mapping %d column %d: invalid column letter: %s", i, j, col.Col)
			}
			if usedCols[col.Col] {
				return fmt.Errorf("mapping %d column %d: duplicate column: %s", i, j, col.Col)
			}
			usedCols[col.Col] = true
			if col.Field == "" {
				return fmt.Errorf("mapping %d column %d: field is required", i, j)
			}
			if !datasetFields[mapping.Dataset][col.Field] {
				return fmt.Errorf("mapping %d column %d: field %s does not belong to dataset %s", i, j, col.Field, mapping.Dataset)
			}
		}
	}

	if spec.TextTemplate != nil && spec.Format != "md" && spec.Format != "txt" {
		return errors.New("text_template is only supported for md and txt formats")
	}

	return nil
}
