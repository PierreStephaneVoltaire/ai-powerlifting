package report

import (
	"math"
	"regexp"
	"strings"

	"powerlifting/export/internal/calc"
)

var exerciseParentheses = regexp.MustCompile(`\s*\(.*?\)\s*`)

func sessionLiftEstimates(session map[string]any, tables ...string) map[string]float64 {
	type set struct {
		lift     string
		kg, reps float64
		rpe      any
	}
	var sets []set
	for _, exercise := range records(session["exercises"]) {
		if nonStrengthExercise(exercise) {
			continue
		}
		name, _ := exercise["name"].(string)
		words := strings.Fields(strings.ToLower(exerciseParentheses.ReplaceAllString(name, " ")))
		for i, word := range words {
			if strings.HasSuffix(word, "sses") || strings.HasSuffix(word, "ches") || strings.HasSuffix(word, "shes") || strings.HasSuffix(word, "xes") {
				words[i] = word[:len(word)-2]
			} else if strings.HasSuffix(word, "s") && !strings.HasSuffix(word, "ss") {
				words[i] = word[:len(word)-1]
			}
		}
		name = strings.Join(words, " ")
		if name == "bench press" {
			name = "bench"
		}
		if name != "squat" && name != "bench" && name != "deadlift" {
			continue
		}
		statuses, _ := exercise["set_statuses"].([]any)
		details, _ := exercise["sets_data"].([]any)
		if len(details) == 0 {
			completed := false
			if len(statuses) == 0 {
				count, _ := number(exercise["sets"])
				completed = count > 0
			} else {
				for _, status := range statuses {
					completed = completed || status == "completed"
				}
			}
			if completed {
				details = []any{exercise}
				statuses = nil
			}
		}
		for i, raw := range details {
			if len(statuses) > 0 && (i >= len(statuses) || statuses[i] != "completed") {
				continue
			}
			row := object(raw)
			kg, ok := number(row["kg"])
			if !ok {
				kg, _ = number(exercise["kg"])
			}
			reps, ok := number(row["reps"])
			if !ok {
				reps, _ = number(exercise["reps"])
			}
			rpe := row["rpe"]
			if rpe == nil {
				rpe = exercise["rpe"]
			}
			if kg > 0 && reps > 0 {
				sets = append(sets, set{name, kg, reps, rpe})
			}
		}
	}
	heaviest := map[string]int{}
	for i, set := range sets {
		previous, found := heaviest[set.lift]
		if !found || set.kg > sets[previous].kg {
			heaviest[set.lift] = i
		}
	}
	best := map[string]float64{}
	for i, set := range sets {
		rpe := set.rpe
		if rpe == nil && heaviest[set.lift] == i {
			rpe = session["session_rpe"]
		}
		var parsed *float64
		if rpe != nil {
			value, ok := number(rpe)
			if !ok {
				continue
			}
			parsed = &value
		}
		if value, ok := calc.EstimatedMax(set.kg, set.reps, parsed, tables...); ok {
			best[set.lift] = math.Max(best[set.lift], value)
		}
	}
	return best
}

func nonStrengthExercise(exercise map[string]any) bool {
	if exercise["rep_unit"] == "minutes" || exercise["rep_unit"] == "seconds" || exercise["duration_minutes"] != nil || exercise["distance_km"] != nil || exercise["load_source"] == "duration" || exercise["load_source"] == "distance" || exercise["load_type"] == "duration" || exercise["load_type"] == "distance" {
		return true
	}
	for _, raw := range records(exercise["sets_data"]) {
		if raw["distance_km"] != nil {
			return true
		}
	}
	for _, raw := range records(exercise["set_plan"]) {
		if raw["distance_km"] != nil {
			return true
		}
	}
	return false
}
