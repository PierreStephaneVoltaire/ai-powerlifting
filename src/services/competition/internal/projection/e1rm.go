package projection

import (
	"math"
	"sort"
	"time"
)

func estimate(weight float64, reps int, rpe *float64, tables ...string) (float64, bool) {
	if math.IsNaN(weight) || math.IsInf(weight, 0) || weight <= 0 {
		return 0, false
	}
	table := "rts"
	if len(tables) > 0 && (tables[0] == "rts" || tables[0] == "helms") {
		table = tables[0]
	}
	var percent float64
	var found bool
	switch {
	case rpe != nil && reps >= 1 && reps <= 10 && *rpe >= 6 && *rpe <= 10:
		percent, found = rpePercent(reps, *rpe, table)
	case rpe == nil && reps >= 1 && reps <= 10:
		percent, found = rpePercent(reps, 10, table)
	}
	if !found || percent == 0 {
		return 0, false
	}
	return weight / percent, true
}

func maxesFromCompetitions(competitions []Competition, reference Day) Maxes {
	for _, competition := range sortCompetitionsDescending(competitions) {
		if competition.Status == "skipped" || competition.Date == nil || competition.Date.After(reference) {
			continue
		}
		if len(competition.Results) == 0 {
			continue
		}
		var best Maxes
		for _, lift := range lifts {
			if value, ok := competition.resultKg(lift.Key() + "_kg"); ok {
				best.Set(lift, value)
			}
		}
		if !best.Empty() {
			return best
		}
	}
	return Maxes{}
}

func maxesFromSessions(sessions []Session, lookbackDays int, reference Day, tables ...string) Maxes {
	cutoff := reference.Add(-time.Duration(lookbackDays) * 24 * time.Hour)
	var estimates [3][]float64
	for _, session := range sessions {
		if session.Date == nil || session.Date.Before(cutoff) || session.Date.After(reference) {
			continue
		}
		if session.Status == "planned" || session.Status == "skipped" {
			continue
		}
		var best [3]float64
		var found [3]bool
		var heaviest [3]float64
		var sessionRPEUsed [3]bool
		for _, exercise := range session.Exercises {
			lift, ok := liftFromName(exercise.Key)
			if !ok {
				continue
			}
			for _, set := range exerciseSets(exercise) {
				if set.status != "completed" || set.kg <= 0 || set.reps < 1 || set.reps > 10 {
					continue
				}
				if set.kg > heaviest[lift] {
					heaviest[lift] = set.kg
				}
			}
		}
		for _, exercise := range session.Exercises {
			lift, ok := liftFromName(exercise.Key)
			if !ok {
				continue
			}
			for _, set := range exerciseSets(exercise) {
				if set.status != "completed" || set.kg <= 0 || set.reps < 1 || set.reps > 10 {
					continue
				}
				rpe := set.rpe
				if rpe == nil {
					rpe = exercise.RPE
				}
				if rpe == nil && !sessionRPEUsed[lift] && set.kg == heaviest[lift] {
					rpe = session.SessionRPE
					sessionRPEUsed[lift] = true
				}
				if value, ok := estimate(set.kg, int(set.reps), rpe, tables...); ok && (!found[lift] || value > best[lift]) {
					best[lift], found[lift] = value, true
				}
			}
		}
		for _, lift := range lifts {
			if found[lift] {
				estimates[lift] = append(estimates[lift], best[lift])
			}
		}
	}
	var maxes Maxes
	found := 0
	for _, lift := range lifts {
		values := estimates[lift]
		if len(values) >= 3 {
			sort.Float64s(values)
			index := min(int(float64(len(values))*0.9), len(values)-1)
			maxes.Set(lift, values[index])
			found++
		}
	}
	if found >= 2 {
		return maxes
	}
	return Maxes{}
}

type qualifyingSet struct {
	kg, reps float64
	rpe      *float64
	status   string
}

func exerciseSets(exercise Exercise) []qualifyingSet {
	if len(exercise.SetData) > 0 {
		sets := make([]qualifyingSet, len(exercise.SetData))
		for index, set := range exercise.SetData {
			status := "completed"
			if index < len(exercise.Statuses) {
				status = exercise.Statuses[index]
			}
			sets[index] = qualifyingSet{kg: set.Kg, reps: set.Reps, rpe: set.RPE, status: status}
		}
		return sets
	}
	count := int(exercise.Sets)
	if len(exercise.Statuses) > count {
		count = len(exercise.Statuses)
	}
	sets := make([]qualifyingSet, count)
	for index := range sets {
		status := "completed"
		if index < len(exercise.Statuses) {
			status = exercise.Statuses[index]
		}
		sets[index] = qualifyingSet{kg: exercise.Kg, reps: exercise.Reps, rpe: exercise.RPE, status: status}
	}
	return sets
}
