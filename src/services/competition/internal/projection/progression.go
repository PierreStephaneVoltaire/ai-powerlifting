package projection

import (
	"math"
	"sort"
	"time"
)

const lookbackDays = 90

type progression struct {
	slope      float64
	fitQuality float64
}

func progressionRate(sessions []Session, lift Lift, glossary Glossary, programStart string, reference Day, tables ...string) (progression, bool) {
	if programStart == "" {
		programStart = inferProgramStart(sessions)
	}
	matches := func(key string) bool {
		resolved, ok := glossary.ResolveLift(key)
		return ok && resolved == lift
	}
	cutoff := reference.Add(-lookbackDays * 24 * time.Hour)
	effective := map[int64]int{}
	for _, load := range detectWeekLoads(sessions, programStart) {
		if load.hasEffective {
			effective[load.week] = load.effectiveIndex
		}
	}
	byWeek := map[int][]float64{}
	for _, session := range sessions {
		if !session.Completed || !hasExercise(session, matches) {
			continue
		}
		if session.Date == nil || session.Date.Before(cutoff) || session.Date.After(reference) {
			continue
		}
		week, ok := session.Week(programStart)
		if !ok {
			continue
		}
		index, ok := effective[week]
		if !ok {
			continue
		}
		var heaviest float64
		for _, item := range session.Exercises {
			if !matches(item.Key) {
				continue
			}
			for _, set := range exerciseSets(item) {
				if set.status == "completed" && set.reps >= 1 && set.reps <= 10 && set.kg > heaviest {
					heaviest = set.kg
				}
			}
		}
		usedSessionRPE := false
		for _, item := range session.Exercises {
			if !matches(item.Key) {
				continue
			}
			for _, set := range exerciseSets(item) {
				if set.status != "completed" {
					continue
				}
				rpe := set.rpe
				if rpe == nil {
					rpe = item.RPE
				}
				if rpe == nil && !usedSessionRPE && set.kg == heaviest {
					rpe = session.SessionRPE
					usedSessionRPE = true
				}
				if value, ok := estimate(set.kg, int(set.reps), rpe, tables...); ok {
					byWeek[index] = append(byWeek[index], value)
				}
			}
		}
	}
	if len(byWeek) < 2 {
		return progression{}, false
	}
	keys := make([]int, 0, len(byWeek))
	for key := range byWeek {
		keys = append(keys, key)
	}
	sort.Ints(keys)
	xs := make([]float64, len(keys))
	ys := make([]float64, len(keys))
	for index, key := range keys {
		xs[index] = float64(key)
		best := -math.MaxFloat64
		for _, value := range byWeek[key] {
			best = math.Max(best, value)
		}
		ys[index] = best
	}
	line := theilSen(ys, xs)
	return progression{slope: round(line.slope, 2), fitQuality: fitQuality(xs, ys, line)}, true
}

func hasExercise(session Session, matches func(string) bool) bool {
	for _, exercise := range session.Exercises {
		if matches(exercise.Key) {
			return true
		}
	}
	return false
}
