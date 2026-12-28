package service

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"powerlifting/export/internal/apperr"
	"powerlifting/export/internal/auth"
	"powerlifting/export/internal/customexport"
	"powerlifting/export/internal/hydration"
	"powerlifting/export/internal/report"
	"powerlifting/export/internal/scope"
	"powerlifting/export/internal/values"
)

func dateOnly(value any) string {
	text := values.Str2(value)
	if len(text) > 10 {
		return text[:10]
	}
	return text
}

func weekdayName(date string) string {
	parsed, err := time.Parse("2006-01-02", date)
	if err != nil {
		return ""
	}
	return parsed.Format("Mon")
}

func (s *Service) customExportBundle(ctx context.Context, athlete string, datasets customexport.CustomExportDatasets, access map[string]any, caller auth.Caller) (customexport.DatasetBundle, error) {
	bundle := customexport.DatasetBundle{}
	if athlete == "" {
		return bundle, apperr.Forbidden("Athlete scope required")
	}
	if !hasPermission(access, "sessions:read") {
		return bundle, apperr.Forbidden("sessions:read required")
	}
	if (datasets.Biometrics || datasets.Supplements || datasets.Logs || datasets.BlockNotes || datasets.DietNotes) && !hasPermission(access, "program:read") {
		return bundle, apperr.Forbidden("program:read required")
	}
	if datasets.WeightLog && !hasPermission(access, "weight-log:read") {
		return bundle, apperr.Forbidden("weight-log:read required")
	}
	if s.Programs == nil {
		return bundle, unavailable("Program source unavailable")
	}
	caller.Athlete = athlete
	loaded, err := s.Programs.Load(ctx, athlete, scope.AllBlocks, "", "", access)
	if err != nil {
		return bundle, apperr.Upstream(err.Error())
	}
	self, _ := access["is_self"].(bool)
	sessions := values.Maps(report.ExpandSessionSets(values.ToList(values.Maps(loaded.Program["sessions"]))))
	weeks := map[string]int{}
	for _, session := range sessions {
		if date := dateOnly(session["date"]); date != "" {
			weeks[date] = values.Int(session["week_number"], 0)
		}
	}
	programName := "Program"
	if loaded != nil && loaded.Program != nil {
		if meta, ok := loaded.Program["meta"].(map[string]any); ok {
			if n := values.Str2(meta["program_name"]); n != "" {
				programName = n
			}
		}
		if programName == "" {
			programName = report.BlockName(loaded.Program, "current")
		}
	}
	bundle.Sessions = sessionRows(sessions, self, loaded)
	for _, session := range sessions {
		for _, v := range values.Maps(session["videos"]) {
			if values.Str2(v["video_id"]) == "" {
				continue
			}
			s3Key := values.Str2(firstSet(v["processed_s3_key"], v["s3_key"]))
			bundle.Videos = append(bundle.Videos, customexport.BundleVideo{
				VideoID:      values.Str2(v["video_id"]),
				S3Key:        s3Key,
				ProgramName:  programName,
				Week:         values.Int(session["week_number"], 0),
				Day:          values.Str2(session["day"]),
				ExerciseName: values.Str2(v["exercise_name"]),
				SetNumber:    values.Int(v["set_number"], 0),
				Filename:     videoFilename(values.Str2(v["exercise_name"]), values.Int(v["set_number"], 0), values.Str2(v["video_id"]), s3Key),
			})
		}
	}
	attachVideoIDs(sessions, bundle.Sessions)
	if datasets.Biometrics {
		bundle.Biometrics = biometricRows(sessions, weeks)
	}
	if datasets.Supplements {
		bundle.Supplements = supplementRows(loaded.Program, weeks)
	}
	if datasets.Logs {
		bundle.Logs = logRows(loaded.Program, self, weeks)
	}
	if datasets.BlockNotes {
		bundle.BlockNotes, _ = splitNoteRows(loaded.Program, self, weeks)
	}
	if datasets.DietNotes {
		_, bundle.DietNotes = splitNoteRows(loaded.Program, self, weeks)
	}
	if datasets.WeightLog {
		bundle.WeightLog = s.weightLogRows(ctx, athlete, weeks)
	}
	return bundle, nil
}

func sessionRows(sessions []map[string]any, self bool, loaded *hydration.Loaded) []map[string]any {
	rows := make([]map[string]any, 0, len(sessions))
	programName := "Program"
	if loaded != nil && loaded.Program != nil {
		if meta, ok := loaded.Program["meta"].(map[string]any); ok {
			if n := values.Str2(meta["program_name"]); n != "" {
				programName = n
			}
		}
		if programName == "" {
			programName = report.BlockName(loaded.Program, "current")
		}
	}
	for _, session := range sessions {
		date := dateOnly(session["date"])
		base := map[string]any{
			"session.id":             values.Str2(session["id"]),
			"session.date":           date,
			"session.week":           session["week"],
			"session.week_number":    values.Int(session["week_number"], 0),
			"session.block":          values.Str2(session["block"]),
			"session.phase_name":     values.Str2(session["phase_name"]),
			"session.day":            values.Str2(session["day"]),
			"session.status":         values.Str2(session["status"]),
			"session.completed":      values.Truthy(session["completed"]),
			"session.body_weight_kg": session["body_weight_kg"],
			"session.session_rpe":    session["session_rpe"],
			"session.session_notes":  session["notes"],
			"session.day_of_week":    weekdayName(date),
			"session.program_name":   programName,
		}
		if !self {
			base["session.session_notes"] = ""
		}
		exercises := values.Maps(session["exercises"])
		if len(exercises) == 0 {
			rows = append(rows, base)
			continue
		}
		for _, exercise := range exercises {
			row := values.CopyMap(base)
			sets := values.Int(exercise["sets"], 0)
			reps := exercise["reps"]
			row["exercise.name"] = values.Str2(exercise["name"])
			row["exercise.sets"] = sets
			row["exercise.reps"] = reps
			row["exercise.kg"] = exercise["kg"]
			row["exercise.distance_km"] = exercise["distance_km"]
			row["exercise.rpe"] = exercise["rpe"]
			row["exercise.notes"] = exercise["notes"]
			row["exercise.top_weight_kg"] = exercise["kg"]
			row["exercise.sets_count"] = sets
			row["exercise.reps_summary"] = repsSummary(sets, reps)
			row["set.reps"] = reps
			row["set.kg"] = exercise["kg"]
			row["set.distance_km"] = exercise["distance_km"]
			row["set.rpe"] = exercise["rpe"]
			if !self {
				row["exercise.notes"] = ""
			}
			rows = append(rows, row)
		}
	}
	return rows
}

func specUsesVideoFields(spec customexport.CustomExportSpec) bool {
	for _, mapping := range spec.Mappings {
		if mapping.Dataset != "sessions" {
			continue
		}
		for _, col := range mapping.Columns {
			if col.Field == "session.video_folder_url" || col.Field == "exercise.video_url" || col.Field == "exercise.video_links" {
				return true
			}
		}
	}
	return false
}

func ApplyVideoLinks(bundle *customexport.DatasetBundle, dest customexport.DestinationConfig) {
	if bundle == nil || len(bundle.Sessions) == 0 {
		return
	}
	for _, row := range bundle.Sessions {
		week := values.Int(row["session.week_number"], 0)
		day := values.Str2(row["session.day"])
		programName := values.Str2(row["session.program_name"])
		if programName == "" {
			programName = "Program"
		}
		if day == "" {
			day = "Day"
		}
		folderPathKey := fmt.Sprintf("%s/%s/Week %d/%s", dest.DriveBaseFolderID, programName, week, day)
		if folderID, ok := dest.VideoFolderIDs[folderPathKey]; ok {
			row["session.video_folder_url"] = "https://drive.google.com/drive/folders/" + folderID
		} else {
			folderURL := ""
			if ids, ok := row["_video_ids"].([]string); ok {
				for _, id := range ids {
					if link, ok := dest.VideoLinks[id]; ok && link.FolderURL != "" {
						folderURL = link.FolderURL
						break
					}
				}
			}
			if folderURL == "" && dest.DriveBasePath != "" {
				basePath := strings.TrimRight(dest.DriveBasePath, "/")
				folderURL = fmt.Sprintf("%s/%s/Week %d/%s", basePath, programName, week, day)
			} else if folderURL == "" && dest.DriveBaseFolderURL != "" {
				folderURL = dest.DriveBaseFolderURL
			}
			row["session.video_folder_url"] = folderURL
		}
		if values.Str2(row["exercise.name"]) == "" {
			row["exercise.video_url"] = ""
			row["exercise.video_links"] = ""
			continue
		}
		ids, _ := row["_video_ids"].([]string)
		links := []string{}
		seen := map[string]bool{}
		for _, id := range ids {
			var link string
			if ref, ok := dest.VideoLinks[id]; ok {
				if dest.VideoLinkMode == "day_folder" && ref.FolderURL != "" {
					link = ref.FolderURL
				} else {
					link = ref.WebViewLink
				}
			} else if dest.DriveBasePath != "" {
				link = ""
			} else if dest.DriveBaseFolderURL != "" {
				link = ""
			}
			if link == "" || seen[link] {
				continue
			}
			seen[link] = true
			links = append(links, link)
		}
		if len(links) > 0 {
			row["exercise.video_url"] = links[0]
			row["exercise.video_links"] = strings.Join(links, "\n")
			row["exercise.video_link_status"] = ""
		} else {
			row["exercise.video_url"] = ""
			row["exercise.video_links"] = ""
			row["exercise.video_link_status"] = "Video link will appear after sync"
		}
	}
}

func attachVideoIDs(sessions []map[string]any, rows []map[string]any) {
	rowIndex := 0
	for _, session := range sessions {
		videos := values.Maps(session["videos"])
		exercises := values.Maps(session["exercises"])
		if len(exercises) == 0 {
			ids := []string{}
			for _, v := range videos {
				if id := values.Str2(v["video_id"]); id != "" {
					ids = append(ids, id)
				}
			}
			if rowIndex < len(rows) {
				rows[rowIndex]["_video_ids"] = ids
			}
			rowIndex++
			continue
		}
		for _, exercise := range exercises {
			name := strings.TrimSpace(strings.ToLower(values.Str2(exercise["name"])))
			ids := []string{}
			for _, v := range videos {
				id := values.Str2(v["video_id"])
				if id == "" {
					continue
				}
				if strings.TrimSpace(strings.ToLower(values.Str2(v["exercise_name"]))) == name {
					ids = append(ids, id)
				}
			}
			if rowIndex < len(rows) {
				rows[rowIndex]["_video_ids"] = ids
			}
			rowIndex++
		}
	}
}

func videoFilename(exerciseName string, setNumber int, videoID, s3Key string) string {
	var b strings.Builder
	prevSep := true
	for _, r := range strings.ToLower(exerciseName) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			if prevSep && b.Len() > 0 {
				b.WriteByte('_')
			}
			b.WriteRune(r)
			prevSep = false
		} else {
			prevSep = true
		}
	}
	name := b.String()
	if setNumber > 0 {
		name += "_set" + strconv.Itoa(setNumber)
	}
	var short strings.Builder
	for _, r := range videoID {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			short.WriteRune(r)
			if short.Len() >= 8 {
				break
			}
		}
	}
	if short.Len() > 0 {
		name += "_" + short.String()
	}
	ext := ""
	if i := strings.LastIndex(s3Key, "."); i >= 0 && i < len(s3Key)-1 {
		ext = s3Key[i:]
	}
	if ext == "" {
		ext = ".mp4"
	}
	return name + ext
}

func repsSummary(sets int, reps any) string {
	text := values.Str2(reps)
	if text == "" {
		return ""
	}
	if sets > 1 {
		return values.Str2(sets) + "x" + text
	}
	return text
}
func biometricRows(sessions []map[string]any, weeks map[string]int) []map[string]any {
	rows := []map[string]any{}
	for _, session := range sessions {
		source, _ := session["biometrics"].(map[string]any)
		date := dateOnly(session["date"])
		row := map[string]any{
			"biometrics.date":           date,
			"biometrics.week":           weeks[date],
			"biometrics.body_weight_kg": firstSet(session["body_weight_kg"], source["body_weight_kg"]),
			"biometrics.sleep_hours":    source["sleep_hours"],
			"biometrics.hrv_ms":         source["hrv_ms"],
			"biometrics.resting_hr_bpm": source["resting_hr_bpm"],
			"biometrics.body_fat_pct":   source["body_fat_pct"],
			"biometrics.muscle_mass_kg": source["muscle_mass_kg"],
			"biometrics.water_intake_l": source["water_intake_l"],
			"biometrics.mood_score":     source["mood_score"],
			"biometrics.energy_score":   source["energy_score"],
			"biometrics.stress_score":   source["stress_score"],
			"biometrics.soreness_score": source["soreness_score"],
			"biometrics.notes":          source["notes"],
		}
		if !hasBiometrics(row) {
			continue
		}
		rows = append(rows, row)
	}
	return rows
}

func hasBiometrics(row map[string]any) bool {
	for _, field := range []string{"biometrics.body_weight_kg", "biometrics.sleep_hours", "biometrics.hrv_ms", "biometrics.resting_hr_bpm", "biometrics.body_fat_pct", "biometrics.muscle_mass_kg", "biometrics.water_intake_l", "biometrics.mood_score", "biometrics.energy_score", "biometrics.stress_score", "biometrics.soreness_score"} {
		if values.Truthy(row[field]) {
			return true
		}
	}
	return false
}

func supplementRows(program map[string]any, weeks map[string]int) []map[string]any {
	rows := []map[string]any{}
	for _, supplement := range values.Maps(program["supplements"]) {
		date := dateOnly(supplement["date"])
		week := values.Int(supplement["week"], 0)
		if week == 0 {
			week = weeks[date]
		}
		rows = append(rows, map[string]any{
			"supplement.name":     values.Str2(supplement["name"]),
			"supplement.dose":     supplement["dose"],
			"supplement.timing":   values.Str2(supplement["timing"]),
			"supplement.notes":    supplement["notes"],
			"supplement.block_id": values.Str2(supplement["block_id"]),
			"supplement.phase":    values.Str2(supplement["phase"]),
			"supplement.week":     week,
		})
	}
	return rows
}

func logRows(program map[string]any, self bool, weeks map[string]int) []map[string]any {
	rows := []map[string]any{}
	appendNotes := func(notes any, kind string) {
		for _, note := range values.Maps(notes) {
			if !self && values.Truthy(note["private"]) {
				continue
			}
			date := dateOnly(note["date"])
			rows = append(rows, map[string]any{
				"log.date":     date,
				"log.type":     kind,
				"log.content":  firstSet(note["notes"], note["text"], note["content"], note["note"]),
				"log.block_id": values.Str2(note["block_id"]),
				"log.week":     weeks[date],
			})
		}
	}
	appendNotes(program["diet_notes"], "diet")
	appendNotes(program["block_notes"], "block")
	if meta, ok := program["meta"].(map[string]any); ok {
		appendNotes(meta["block_notes"], "block")
	}
	return rows
}

func splitNoteRows(program map[string]any, self bool, weeks map[string]int) ([]map[string]any, []map[string]any) {
	blockRows := []map[string]any{}
	dietRows := []map[string]any{}
	appendNotes := func(notes any, kind string) {
		for _, note := range values.Maps(notes) {
			if !self && values.Truthy(note["private"]) {
				continue
			}
			date := dateOnly(note["date"])
			text := firstSet(note["notes"], note["text"], note["content"], note["note"])
			row := map[string]any{}
			if kind == "block" {
				row["block_note.date"] = date
				row["block_note.notes"] = text
				row["block_note.block_id"] = values.Str2(note["block_id"])
				row["block_note.block"] = values.Str2(note["block"])
				row["block_note.week"] = weeks[date]
				blockRows = append(blockRows, row)
				continue
			}
			row["diet_note.date"] = date
			row["diet_note.notes"] = text
			row["diet_note.type"] = kind
			row["diet_note.week"] = weeks[date]
			dietRows = append(dietRows, row)
		}
	}
	appendNotes(program["block_notes"], "block")
	appendNotes(program["diet_notes"], "diet")
	if meta, ok := program["meta"].(map[string]any); ok {
		appendNotes(meta["block_notes"], "block")
	}
	return blockRows, dietRows
}

func (s *Service) weightLogRows(ctx context.Context, athlete string, weeks map[string]int) []map[string]any {
	if s.Store == nil {
		return nil
	}
	item, err := s.Store.Get(ctx, athlete, "weight_log#current")
	if err != nil || item == nil {
		return nil
	}
	rows := []map[string]any{}
	for _, entry := range values.Maps(item["entries"]) {
		date := dateOnly(entry["date"])
		rows = append(rows, map[string]any{
			"weight_log.date":   date,
			"weight_log.kg":     entry["kg"],
			"weight_log.source": values.Str2(entry["source"]),
			"weight_log.week":   weeks[date],
		})
	}
	return rows
}
