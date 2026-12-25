package apply

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"powerlifting/templates/internal/payload"
)

var weekdays = []string{"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"}

func text(v any) string { s, _ := v.(string); return s }
func number(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case int:
		return float64(x)
	case int64:
		return float64(x)
	case json.Number:
		n, _ := x.Float64()
		return n
	case string:
		n, _ := strconv.ParseFloat(x, 64)
		return n
	}
	return 0
}
func maps(v any) []map[string]any {
	if list, ok := v.([]map[string]any); ok {
		return list
	}
	list, _ := v.([]any)
	result := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if m, ok := item.(map[string]any); ok {
			result = append(result, m)
		}
	}
	return result
}
func weekDay(value string) string {
	for _, day := range weekdays {
		if strings.EqualFold(strings.TrimSpace(value), day) {
			return day
		}
	}
	return "Monday"
}
func weekdayIndex(day string) int {
	for i, value := range weekdays {
		if value == day {
			return i
		}
	}
	return 0
}

type loadInputs struct {
	maxes map[string]any
	byID  map[string]map[string]any
}

func indexLoads(maxes map[string]any, glossary []map[string]any) loadInputs {
	byID := make(map[string]map[string]any, len(glossary))
	for _, entry := range glossary {
		byID[text(entry["id"])] = entry
	}
	return loadInputs{maxes: maxes, byID: byID}
}

func (loads loadInputs) estimate(id string) float64 {
	if id == "" {
		return 0
	}
	if value, ok := loads.maxes[id]; ok {
		return number(value)
	}
	estimate, _ := loads.byID[id]["e1rm_estimate"].(map[string]any)
	return number(estimate["value_kg"])
}

func Missing(template map[string]any, maxes map[string]any, glossary []map[string]any) []string {
	loads := indexLoads(maxes, glossary)
	required := map[string]bool{}
	for _, session := range maps(template["sessions"]) {
		for _, ex := range maps(session["exercises"]) {
			if ex["load_type"] == "percentage" && text(ex["glossary_id"]) != "" {
				required[text(ex["glossary_id"])] = true
			}
		}
	}
	missing := []string{}
	for id := range required {
		if id == "squat" || id == "bench" || id == "deadlift" {
			if number(maxes[id]) == 0 {
				missing = append(missing, id)
			}
			continue
		}
		if loads.estimate(id) == 0 {
			missing = append(missing, id)
		}
	}
	sort.Strings(missing)
	return missing
}
func Concretize(template map[string]any, maxes map[string]any, glossary []map[string]any, start time.Time, startDay string) ([]map[string]any, error) {
	loads := indexLoads(maxes, glossary)
	startDay = weekDay(startDay)
	start = time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, time.UTC)
	startIndex := weekdayIndex(startDay)
	dateIndex := (int(start.Weekday()) + 6) % 7
	anchor := start.AddDate(0, 0, -((dateIndex - startIndex + 7) % 7))
	result := []map[string]any{}
	for _, session := range maps(template["sessions"]) {
		week := int(number(session["week_number"]))
		if week == 0 {
			week = 1
		}
		offset := 0
		day := text(session["day_of_week"])
		found := false
		for i, name := range weekdays {
			if name == day {
				offset = (i - startIndex + 7) % 7
				found = true
				break
			}
		}
		if !found {
			index := int(number(session["day_index"]))
			if index >= 1 && index <= 7 {
				offset = index - 1
			} else {
				offset = max(0, min(6, index))
			}
		}
		date := anchor.AddDate(0, 0, (week-1)*7+offset)
		if date.Before(start) {
			continue
		}
		planned, err := loads.concretizeWorkout(session, false)
		if err != nil {
			return nil, fmt.Errorf("session on %s: %w", date.Format("2006-01-02"), err)
		}
		label := session["label"]
		if label == nil {
			label = fmt.Sprintf("W%d", week)
		}
		scheduled := map[string]any{
			"date": date.Format("2006-01-02"), "day": date.Weekday().String(), "week": label,
			"week_number": week, "status": "planned", "completed": false,
			"planned_exercises": planned, "exercises": []any{}, "session_notes": "",
			"coach_notes": text(session["coach_notes"]),
		}
		if alternatives := maps(session["alternatives"]); len(alternatives) > 0 {
			workouts := make([]map[string]any, 0, len(alternatives))
			for _, alternative := range alternatives {
				exercises, err := loads.concretizeWorkout(alternative, true)
				if err != nil {
					return nil, fmt.Errorf("alternative workout %q: %w", alternative["label"], err)
				}
				workouts = append(workouts, map[string]any{
					"id": alternative["id"], "label": alternative["label"],
					"coach_notes": text(alternative["coach_notes"]), "planned_exercises": exercises,
				})
			}
			scheduled["alternatives"] = workouts
		}
		result = append(result, scheduled)
	}
	return result, nil
}

func (loads loadInputs) concretizeWorkout(workout map[string]any, optional bool) ([]map[string]any, error) {
	exercises := maps(workout["exercises"])
	planned := make([]map[string]any, 0, len(exercises))
	for _, original := range exercises {
		exercise, err := loads.concretizeExercise(original, optional)
		if err != nil {
			return nil, fmt.Errorf("exercise %q: %w", original["name"], err)
		}
		if alternatives := maps(original["alternatives"]); len(alternatives) > 0 {
			substitutes := make([]map[string]any, 0, len(alternatives))
			for _, alternative := range alternatives {
				substitute, err := loads.concretizeExercise(alternative, true)
				if err != nil {
					return nil, fmt.Errorf("exercise alternative %q: %w", alternative["name"], err)
				}
				substitutes = append(substitutes, substitute)
			}
			exercise["alternatives"] = substitutes
		}
		planned = append(planned, exercise)
	}
	return planned, nil
}

func (loads loadInputs) concretizeExercise(original map[string]any, optional bool) (map[string]any, error) {
	ex, err := payload.Clone(original)
	if err != nil {
		return nil, err
	}
	if err := payload.NormalizePrescription(ex); err != nil {
		return nil, err
	}
	loadType := text(ex["load_type"])
	if loadType == "" {
		loadType = "unresolvable"
	}
	source := loadType
	load := number(ex["load_value"])
	var kg any
	rpe := ex["rpe_target"]
	if rpe == nil && loadType == "rpe" {
		rpe = ex["load_value"]
	}
	e1rm := loads.estimate(text(ex["glossary_id"]))
	if optional && (e1rm <= 0 || math.IsNaN(e1rm) || math.IsInf(e1rm, 0)) {
		e1rm = 0
	}
	switch loadType {
	case "percentage":
		switch {
		case load != 0 && e1rm != 0:
			kg = math.RoundToEven(e1rm*load/2.5) * 2.5
		case optional || load != 0:
			source = "unresolvable"
		}
	case "absolute":
		kg = ex["load_value"]
	case "distance":
		source = "distance"
		if optional && kg == nil {
			source = "unresolvable"
		}
	case "rpe":
		nonWeight := ex["rep_mode"] == "amrap" || ex["rep_unit"] == "minutes" || ex["rep_unit"] == "seconds"
		if !nonWeight {
			reps, target := number(ex["reps"]), number(rpe)
			if reps > 0 && target > 0 && e1rm != 0 {
				pct := 1 / (1 + (reps+math.Max(0, 10-target))/30)
				kg = math.RoundToEven(e1rm*pct/2.5) * 2.5
				source = "rpe_estimate"
			} else if optional {
				source = "unresolvable"
			}
		}
	}
	notes := ex["notes"]
	if notes == nil {
		notes = ""
	}
	planned := map[string]any{
		"name": ex["name"], "glossary_id": ex["glossary_id"], "sets": ex["sets"], "reps": ex["reps"],
		"kg": kg, "distance_km": ex["distance_km"], "rpe_target": rpe, "load_source": source, "notes": notes, "coach_notes": text(ex["coach_notes"]),
	}
	if optional {
		planned["load_type"], planned["load_value"] = loadType, ex["load_value"]
	}
	if ex["rep_mode"] == "amrap" {
		planned["rep_mode"] = "amrap"
	}
	if ex["rep_unit"] != nil {
		planned["rep_unit"] = ex["rep_unit"]
	}
	return planned, nil
}
