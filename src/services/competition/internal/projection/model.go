package projection

import (
	"encoding/json"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

type Day = time.Time

func ParseDay(text string) (Day, bool) {
	parsed, err := time.Parse("2006-01-02", text)
	return parsed, err == nil
}

func daysBetween(later, earlier Day) int64 {
	return int64(later.Sub(earlier) / (24 * time.Hour))
}

func floorDiv(value, divisor int64) int64 {
	quotient := value / divisor
	if value%divisor != 0 && (value < 0) != (divisor < 0) {
		quotient--
	}
	return quotient
}

type Lift int

const (
	Squat Lift = iota
	Bench
	Deadlift
)

var lifts = [3]Lift{Squat, Bench, Deadlift}

func (l Lift) Key() string {
	return [3]string{"squat", "bench", "deadlift"}[l]
}

func liftFromName(key string) (Lift, bool) {
	switch key {
	case "squat":
		return Squat, true
	case "bench press", "bench":
		return Bench, true
	case "deadlift":
		return Deadlift, true
	}
	return 0, false
}

func isPrimary(key string) bool { return key == "squat" || key == "deadlift" }

type Maxes struct {
	value [3]float64
	set   [3]bool
}

func (m *Maxes) Set(lift Lift, value float64) {
	m.value[lift], m.set[lift] = value, true
}

func (m Maxes) Get(lift Lift) (float64, bool) { return m.value[lift], m.set[lift] }

func (m Maxes) Empty() bool { return !m.set[0] && !m.set[1] && !m.set[2] }

type Exercise struct {
	Key      string
	Kg       float64
	Reps     float64
	Sets     float64
	RPE      *float64
	Statuses []string
	SetData  []ExerciseSet
}

type ExerciseSet struct {
	Kg   float64
	Reps float64
	RPE  *float64
}

func (e Exercise) FailedSets() int {
	count := 0
	for _, status := range e.Statuses {
		if status == "failed" {
			count++
		}
	}
	return count
}

func (e Exercise) ExecutedSets() float64 {
	if len(e.Statuses) == 0 {
		return e.Sets
	}
	count := 0
	for _, status := range e.Statuses {
		if status == "completed" || status == "failed" {
			count++
		}
	}
	return float64(count)
}

func (e Exercise) ExecutedVolume() float64 { return e.ExecutedSets() * e.Reps * e.Kg }

func (e Exercise) RepsInt() int { return int(math.Trunc(e.Reps)) }

type Session struct {
	DateText   string
	Date       *Day
	WeekNumber *int64
	Completed  bool
	Status     string
	SessionRPE *float64
	Exercises  []Exercise
}

func (s Session) Week(programStart string) (int64, bool) {
	if s.WeekNumber != nil {
		return *s.WeekNumber, true
	}
	start, ok := ParseDay(programStart)
	if !ok || s.Date == nil {
		return 0, false
	}
	return max(floorDiv(daysBetween(*s.Date, start), 7)+1, 1), true
}

type Competition struct {
	DateText               string
	Date                   *Day
	Status                 string
	Results                map[string]any
	ExcludeFromCalibration bool
	ProjectedTMinus1w      map[string]any
	ProjectedTMinus8To12w  map[string]any
}

func (c Competition) resultKg(key string) (float64, bool) {
	value, present := c.Results[key]
	if !present || value == nil {
		return 0, false
	}
	parsed := numOf(value)
	if math.IsNaN(parsed) || math.IsInf(parsed, 0) {
		return 0, false
	}
	return parsed, true
}

func (c Competition) snapshot1w() map[string]any {
	if c.ProjectedTMinus1w != nil {
		return c.ProjectedTMinus1w
	}
	if nested, ok := c.Results["projected_at_t_minus_1w"].(map[string]any); ok {
		return nested
	}
	return nil
}

func (c Competition) snapshotLongHorizon() map[string]any {
	if c.ProjectedTMinus8To12w != nil {
		return c.ProjectedTMinus8To12w
	}
	if nested, ok := c.Results["projected_at_t_minus_8_to_12w"].(map[string]any); ok {
		return nested
	}
	return nil
}

func positiveFiniteField(object map[string]any, key string) (float64, bool) {
	if object == nil {
		return 0, false
	}
	value, present := object[key]
	if !present || value == nil {
		return 0, false
	}
	parsed := numOf(value)
	if math.IsNaN(parsed) || math.IsInf(parsed, 0) || parsed <= 0 {
		return 0, false
	}
	return parsed, true
}

func finiteField(object map[string]any, key string) (float64, bool) {
	if object == nil {
		return 0, false
	}
	value, present := object[key]
	if !present || value == nil {
		return 0, false
	}
	parsed := numOf(value)
	if math.IsNaN(parsed) || math.IsInf(parsed, 0) {
		return 0, false
	}
	return parsed, true
}

func (c Competition) actualTotal() (float64, bool) {
	squat, okS := c.resultKg("squat_kg")
	bench, okB := c.resultKg("bench_kg")
	deadlift, okD := c.resultKg("deadlift_kg")
	if !okS || !okB || !okD || squat <= 0 || bench <= 0 || deadlift <= 0 {
		return 0, false
	}
	total := squat + bench + deadlift
	if math.IsNaN(total) || math.IsInf(total, 0) || total <= 0 {
		return 0, false
	}
	return total, true
}

func (c Competition) uncalibrated1wTotal() (float64, bool) {
	return positiveFiniteField(c.snapshot1w(), "uncalibrated_total_kg")
}

func (c Competition) gym1wTotal() (float64, bool) {
	if value, ok := c.uncalibrated1wTotal(); ok {
		return value, true
	}
	return positiveFiniteField(c.snapshot1w(), "total_kg")
}

func (c Competition) prrTotal() (float64, bool) {
	if actual, okA := c.actualTotal(); okA {
		if baseline, okB := c.uncalibrated1wTotal(); okB {
			ratio := actual / baseline
			if !math.IsNaN(ratio) && !math.IsInf(ratio, 0) && ratio > 0 {
				return ratio, true
			}
		}
	}
	if prr, ok := c.Results["prr"].(map[string]any); ok {
		if value, ok := positiveFiniteField(prr, "total"); ok {
			return value, true
		}
	}
	if actual, okA := c.actualTotal(); okA {
		if snapTotal, okS := c.gym1wTotal(); okS {
			ratio := actual / snapTotal
			if !math.IsNaN(ratio) && !math.IsInf(ratio, 0) && ratio > 0 {
				return ratio, true
			}
		}
	}
	return 0, false
}

func (c Competition) progressionRatio(platformMultiplier float64) (float64, bool) {
	snap := c.snapshotLongHorizon()
	baseline, okB := positiveFiniteField(snap, "baseline_total_kg")
	predictedGain, okG := finiteField(snap, "predicted_gain_kg")
	if !okB || !okG || predictedGain < minPredictedGainKg {
		return 0, false
	}
	var realizedGym float64
	if gym1w, ok := c.gym1wTotal(); ok {
		realizedGym = gym1w
	} else {
		actual, ok := c.actualTotal()
		if !ok {
			return 0, false
		}
		peak := 1.0
		if candidate, ok := positiveFiniteField(snap, "peak_factor"); ok {
			peak = candidate
		}
		denom := peak * platformMultiplier
		if math.IsNaN(denom) || math.IsInf(denom, 0) || denom <= 0 {
			return 0, false
		}
		realizedGym = actual / denom
	}
	ratio := (realizedGym - baseline) / predictedGain
	if math.IsNaN(ratio) || math.IsInf(ratio, 0) {
		return 0, false
	}
	return ratio, true
}

type Program struct {
	Meta         map[string]any
	RpeTable     string
	Sessions     []Session
	PlanSessions []Session
	Competitions []Competition
	Glossary     Glossary
}

func (p Program) ProgramStart() string { return textOf(p.Meta["program_start"]) }

func textOf(value any) string {
	switch typed := value.(type) {
	case nil:
		return ""
	case string:
		return typed
	}
	encoded, _ := json.Marshal(value)
	return string(encoded)
}

func numOf(value any) float64 {
	switch typed := value.(type) {
	case nil:
		return 0
	case bool:
		if typed {
			return 1
		}
		return 0
	case float64:
		return typed
	case json.Number:
		parsed, _ := typed.Float64()
		return parsed
	case string:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(typed), 64)
		if err != nil {
			return 0
		}
		return parsed
	}
	return 0
}

func present(value any) bool { return value != nil }

func singularize(word string) string {
	switch {
	case strings.HasSuffix(word, "sses"), strings.HasSuffix(word, "ches"), strings.HasSuffix(word, "shes"), strings.HasSuffix(word, "xes"):
		return word[:len(word)-2]
	case strings.HasSuffix(word, "s") && !strings.HasSuffix(word, "ss"):
		return word[:len(word)-1]
	}
	return word
}

func NormalizeName(name string) string {
	var stripped strings.Builder
	depth := 0
	for _, character := range name {
		switch {
		case character == '(':
			depth++
			stripped.WriteRune(' ')
		case character == ')' && depth > 0:
			depth--
		case depth == 0:
			stripped.WriteRune(character)
		}
	}
	words := strings.Fields(strings.ToLower(stripped.String()))
	for index, word := range words {
		words[index] = singularize(word)
	}
	return strings.Join(words, " ")
}

func sortCompetitionsDescending(competitions []Competition) []Competition {
	ordered := append([]Competition(nil), competitions...)
	sort.SliceStable(ordered, func(i, j int) bool { return ordered[i].DateText > ordered[j].DateText })
	return ordered
}
