package render

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

var sessionExerciseParentheses = regexp.MustCompile(`\s*\(.*?\)\s*`)

func sessionLiftEstimates(session map[string]any, tables ...string) map[string]float64 {
	type set struct {
		lift     string
		kg, reps float64
		rpe      any
	}
	var sets []set
	for _, exercise := range sessionExercises(session["exercises"]) {
		if nonStrengthExercise(exercise) {
			continue
		}
		name, _ := exercise["name"].(string)
		words := strings.Fields(strings.ToLower(sessionExerciseParentheses.ReplaceAllString(name, " ")))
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
			row := record(raw)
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
		if value, ok := estimatedMax(set.kg, set.reps, parsed, tables...); ok {
			best[set.lift] = math.Max(best[set.lift], value)
		}
	}
	return best
}

func nonStrengthExercise(exercise map[string]any) bool {
	if exercise["rep_unit"] == "minutes" || exercise["rep_unit"] == "seconds" || exercise["duration_minutes"] != nil || exercise["distance_km"] != nil || exercise["load_source"] == "duration" || exercise["load_source"] == "distance" || exercise["load_type"] == "duration" || exercise["load_type"] == "distance" {
		return true
	}
	for _, raw := range list(exercise["sets_data"]) {
		if record(raw)["distance_km"] != nil {
			return true
		}
	}
	for _, raw := range list(exercise["set_plan"]) {
		if record(raw)["distance_km"] != nil {
			return true
		}
	}
	return false
}

func sessionExercises(raw any) []map[string]any {
	var exercises []map[string]any
	for _, item := range list(raw) {
		exercises = append(exercises, record(item))
	}
	return exercises
}

func estimatedMax(weight, reps float64, rpe *float64, tables ...string) (float64, bool) {
	if reps < 1 || reps > 10 || reps != math.Trunc(reps) {
		return 0, false
	}
	level := 10.0
	if rpe != nil {
		level = *rpe
	}
	table := "rts"
	if len(tables) > 0 && tables[0] == "helms" {
		table = "helms"
	}
	percent := scores.RPE[table][fmt.Sprintf("%d-%g", int(reps), level)]
	if percent <= 0 {
		return 0, false
	}
	return math.Round(weight/percent*10) / 10, true
}
