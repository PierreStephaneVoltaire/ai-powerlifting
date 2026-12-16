package service

import (
	"context"
	"time"

	"powerlifting/export/internal/apperr"
	"powerlifting/export/internal/auth"
	"powerlifting/export/internal/customexport"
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
	if (datasets.Biometrics || datasets.Supplements || datasets.Logs) && !hasPermission(access, "program:read") {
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
	bundle.Sessions = sessionRows(sessions, self)
	if datasets.Biometrics {
		bundle.Biometrics = biometricRows(sessions, weeks)
	}
	if datasets.Supplements {
		bundle.Supplements = supplementRows(loaded.Program, weeks)
	}
	if datasets.Logs {
		bundle.Logs = logRows(loaded.Program, self, weeks)
	}
	if datasets.WeightLog {
		bundle.WeightLog = s.weightLogRows(ctx, athlete, weeks)
	}
	return bundle, nil
}

func sessionRows(sessions []map[string]any, self bool) []map[string]any {
	rows := make([]map[string]any, 0, len(sessions))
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
			row["exercise.rpe"] = exercise["rpe"]
			row["exercise.notes"] = exercise["notes"]
			row["exercise.top_weight_kg"] = exercise["kg"]
			row["exercise.sets_count"] = sets
			row["exercise.reps_summary"] = repsSummary(sets, reps)
			row["set.reps"] = reps
			row["set.kg"] = exercise["kg"]
			row["set.rpe"] = exercise["rpe"]
			if !self {
				row["exercise.notes"] = ""
			}
			rows = append(rows, row)
		}
	}
	return rows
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
