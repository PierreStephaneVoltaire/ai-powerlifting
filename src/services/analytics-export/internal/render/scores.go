package render

import (
	_ "embed"
	"encoding/json"
	"math"
	"sort"
)

//go:embed calculation_constants.json
var calculationConstants []byte

var scores struct {
	RPE  map[string]map[string]float64            `json:"rpe_tables"`
	DOTS map[string]map[string]float64            `json:"dots_coefficients"`
	IPF  map[string]map[string]map[string]float64 `json:"ipf_gl_coefficients"`
}

func init() {
	if err := json.Unmarshal(calculationConstants, &scores); err != nil {
		panic(err)
	}
}

type scoreWeek struct {
	lifts  map[string]float64
	weight float64
	date   string
}

func (b block) scoreTrendRows() []Row {
	e1rm := record(b.weekly["e1rm"])
	canonical, hasCanonical := e1rm["weekly"].([]any)
	weeks := map[int]*scoreWeek{}
	for _, session := range sortedSessions(sessionList(b.bundle["sessions"])) {
		completed, _ := session["completed"].(bool)
		block, sessionBlock := text(b.meta["block"]), text(session["block"])
		week, ok := number(session["week_number"])
		if !completed || !ok || week < 1 || week != math.Trunc(week) || !b.inWindow(text(session["date"])) || (block != "" && sessionBlock != block) {
			continue
		}
		if start, ok := number(b.meta["weekStart"]); ok && week < start {
			continue
		}
		if end, ok := number(b.meta["weekEnd"]); ok && week > end {
			continue
		}
		item := weeks[int(week)]
		if item == nil {
			item = &scoreWeek{lifts: map[string]float64{}, date: text(session["date"])}
			weeks[int(week)] = item
		}
		if weight, ok := number(session["body_weight_kg"]); ok && weight > item.weight {
			item.weight = weight
		}
		if !hasCanonical {
			table := text(e1rm["rpe_table"])
			if table == "" {
				table = "rts"
			}
			for lift, value := range sessionLiftEstimates(session, table) {
				item.lifts[lift] = math.Max(item.lifts[lift], value)
			}
		}
	}
	for _, raw := range canonical {
		row := record(raw)
		week, ok := number(row["week"])
		if !ok || week < 1 || week != math.Trunc(week) {
			continue
		}
		item := weeks[int(week)]
		if item == nil {
			item = &scoreWeek{lifts: map[string]float64{}}
			weeks[int(week)] = item
		}
		item.date = text(row["date"])
		for _, lift := range []string{"squat", "bench", "deadlift"} {
			if value, ok := number(row[lift]); ok {
				item.lifts[lift] = math.Max(item.lifts[lift], value)
			}
		}
	}
	keys := make([]int, 0, len(weeks))
	for key := range weeks {
		keys = append(keys, key)
	}
	sort.Ints(keys)
	rows := []Row{{"Week", "Squat kg", "Bench kg", "Deadlift kg", "Total kg", "DOTS", "IPF GL", "IPF GL mode", "Squat change kg", "Bench change kg", "Deadlift change kg"}}
	sex := text(b.bundle["athleteSex"])
	carried := map[string]float64{}
	prior := record(e1rm["prior"])
	for _, lift := range []string{"squat", "bench", "deadlift"} {
		if value, ok := number(prior[lift]); ok && value > 0 {
			carried[lift] = value
		}
	}
	for _, week := range keys {
		item := weeks[week]
		squat, bench, deadlift := item.lifts["squat"], item.lifts["bench"], item.lifts["deadlift"]
		if squat == 0 && bench == 0 && deadlift == 0 {
			continue
		}
		for _, lift := range []string{"squat", "bench", "deadlift"} {
			if item.lifts[lift] > 0 {
				carried[lift] = item.lifts[lift]
			}
		}
		effSquat, effBench, effDeadlift := carried["squat"], carried["bench"], carried["deadlift"]
		total := effSquat + effBench + effDeadlift
		weight := item.weight
		if weight <= 0 {
			weight = b.nearestWeight(item.date)
		}
		var dots, ipf any
		mode := ""
		if c, ok := scores.DOTS[sex]; ok && weight > 0 {
			denominator := c["a"] + c["b"]*weight + c["c"]*math.Pow(weight, 2) + c["d"]*math.Pow(weight, 3) + c["e"]*math.Pow(weight, 4)
			result := 0.0
			if effSquat > 0 && effBench > 0 && effDeadlift > 0 {
				if math.Abs(denominator) < 1e-12 {
					dots = 0
				} else {
					dots = math.Round(500*total/denominator*100) / 100
				}
				mode = "classic_powerlifting"
				result = total
			} else if effSquat == 0 && effBench > 0 && effDeadlift == 0 {
				mode = "classic_bench"
				result = effBench
			}
			if mode != "" {
				coeff := scores.IPF[mode][sex]
				denominator = coeff["a"] - coeff["b"]*math.Exp(-coeff["c"]*weight)
				if math.Abs(denominator) >= 1e-12 {
					ipf = math.Round(result*100/denominator*100) / 100
				}
			}
		}
		present := func(value float64) any {
			if value == 0 {
				return nil
			}
			return value
		}
		previous := weeks[week-1]
		delta := func(lift string) any {
			if previous == nil || item.lifts[lift] == 0 || previous.lifts[lift] == 0 {
				return nil
			}
			return math.Round((item.lifts[lift]-previous.lifts[lift])*10) / 10
		}
		rows = append(rows, Row{week, present(squat), present(bench), present(deadlift), math.Round(total*10) / 10, dots, ipf, mode, delta("squat"), delta("bench"), delta("deadlift")})
	}
	if len(rows) == 1 {
		return nil
	}
	return rows
}

func (b block) nearestWeight(date string) float64 {
	latest := ""
	weight := 0.0
	for _, raw := range list(b.bundle["weightLog"]) {
		entry := record(raw)
		entryDate := text(entry["date"])
		kg, ok := number(entry["kg"])
		if ok && kg > 0 && entryDate <= date && entryDate >= latest {
			latest, weight = entryDate, kg
		}
	}
	for _, session := range sortedSessions(sessionList(b.bundle["sessions"])) {
		entryDate := text(session["date"])
		kg, ok := number(session["body_weight_kg"])
		block, sessionBlock := text(b.meta["block"]), text(session["block"])
		if ok && kg > 0 && text(session["status"]) != "skipped" && b.inWindow(entryDate) && (block == "" || sessionBlock == block) && entryDate <= date && entryDate >= latest {
			latest, weight = entryDate, kg
		}
	}
	return weight
}
