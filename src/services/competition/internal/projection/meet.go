package projection

import (
	"math"
	"strings"
)

const (
	minMultiplier            = 0.92
	maxMultiplier            = 1.05
	minCalibratedMeets       = 2
	calibrationMeetsCap      = 3
	minProgressionMultiplier = 0.75
	maxProgressionMultiplier = 1.25
	minPredictedGainKg       = 10.0
)

func progressionAlpha(meets int) float64 {
	switch meets {
	case 0:
		return 0
	case 1:
		return 0.25
	case 2:
		return 0.40
	case 3, 4:
		return 0.50
	default:
		return 0.65
	}
}

type Calibration struct {
	Calibrated             bool
	Meets                  int
	MedianPRR              *float64
	LambdaMultiplier       *float64
	PlatformMultiplier     *float64
	ProgressionMeets       int
	MedianProgressionRatio *float64
	ProgressionAlpha       float64
	ProgressionMultiplier  *float64
	Mode                   string
}

func (c Calibration) EffectivePlatformMultiplier() float64 {
	if c.PlatformMultiplier != nil && !math.IsNaN(*c.PlatformMultiplier) && !math.IsInf(*c.PlatformMultiplier, 0) && *c.PlatformMultiplier > 0 {
		return *c.PlatformMultiplier
	}
	return 1.0
}

func (c Calibration) EffectiveProgressionMultiplier() float64 {
	if c.ProgressionMultiplier != nil && !math.IsNaN(*c.ProgressionMultiplier) && !math.IsInf(*c.ProgressionMultiplier, 0) && *c.ProgressionMultiplier > 0 {
		return *c.ProgressionMultiplier
	}
	return 1.0
}

func calibrate(competitions []Competition, reference Day) Calibration {
	var eligible []Competition
	for _, competition := range sortCompetitionsDescending(competitions) {
		if competition.ExcludeFromCalibration || competition.Date == nil || competition.Date.After(reference) || competition.Status != "completed" {
			continue
		}
		eligible = append(eligible, competition)
	}
	var totals []float64
	for _, competition := range eligible {
		if total, ok := competition.prrTotal(); ok && !math.IsNaN(total) && !math.IsInf(total, 0) && total > 0 {
			totals = append(totals, total)
		}
	}
	result := Calibration{Meets: len(totals), Mode: "baseline"}
	platformCalibrated := false
	if len(totals) > 0 {
		value := round(median(totals[:min(len(totals), calibrationMeetsCap)]), 3)
		result.MedianPRR = &value
		platformCalibrated = len(totals) >= minCalibratedMeets
		if platformCalibrated {
			multiplier := round(clamp(value, minMultiplier, maxMultiplier), 3)
			result.PlatformMultiplier = &multiplier
		}
	}
	effectiveCP := result.EffectivePlatformMultiplier()
	var ratios []float64
	for _, competition := range eligible {
		if ratio, ok := competition.progressionRatio(effectiveCP); ok && !math.IsNaN(ratio) && !math.IsInf(ratio, 0) {
			ratios = append(ratios, ratio)
		}
	}
	result.ProgressionMeets = len(ratios)
	result.ProgressionAlpha = progressionAlpha(len(ratios))
	if len(ratios) > 0 {
		rawMedian := median(ratios)
		roundedMedian := round(rawMedian, 3)
		result.MedianProgressionRatio = &roundedMedian
		multiplier := round(clamp(1.0+result.ProgressionAlpha*(rawMedian-1.0), minProgressionMultiplier, maxProgressionMultiplier), 3)
		result.ProgressionMultiplier = &multiplier
	}
	result.Calibrated = platformCalibrated || result.ProgressionMeets > 0
	switch {
	case result.PlatformMultiplier != nil && result.ProgressionMultiplier != nil:
		result.Mode = "combined"
	case result.PlatformMultiplier != nil:
		result.Mode = "platform"
	case result.ProgressionMultiplier != nil:
		result.Mode = "progression"
	default:
		result.Mode = "baseline"
	}
	return result
}

type LiftProjection struct {
	Current                float64
	Projected              float64
	UncalibratedProjected  float64
	Slope                  float64
	Confidence             float64
	Clamped                bool
	UncertaintyLow         float64
	UncertaintyHigh        float64
}

type Projection struct {
	Total             float64
	BaselineTotal     float64
	UncalibratedTotal float64
	PredictedGainKg   float64
	PeakFactor        float64
	Confidence        float64
	WeeksToComp       float64
	Lifts             map[string]LiftProjection
	Calibration       Calibration
}

func currentWeek(programStart string, sessions []Session, today Day) int64 {
	if len(sessions) > 0 {
		var started []int64
		var all []int64
		for _, session := range sessions {
			if session.WeekNumber == nil {
				continue
			}
			all = append(all, *session.WeekNumber)
			if session.Completed || (session.Date != nil && !session.Date.After(today)) {
				started = append(started, *session.WeekNumber)
			}
		}
		if len(started) > 0 {
			return maxOf(started)
		}
		if len(all) > 0 {
			return minOf(all)
		}
	}
	start, ok := ParseDay(programStart)
	if !ok {
		return 1
	}
	return max(floorDiv(daysBetween(today, start), 7)+1, 1)
}

func maxOf(values []int64) int64 {
	best := values[0]
	for _, value := range values[1:] {
		best = max(best, value)
	}
	return best
}

func minOf(values []int64) int64 {
	best := values[0]
	for _, value := range values[1:] {
		best = min(best, value)
	}
	return best
}

func firstNumber(meta map[string]any, keys ...string) float64 {
	for _, key := range keys {
		if value, present := meta[key]; present {
			return numOf(value)
		}
	}
	return 0
}

func dots(total, bodyweight float64, sex string) (float64, bool) {
	coefficients, ok := dotsFor(sex)
	if !ok {
		return 0, false
	}
	if math.IsNaN(total) || math.IsInf(total, 0) || math.IsNaN(bodyweight) || math.IsInf(bodyweight, 0) || total < 0 || bodyweight <= 0 {
		return 0, false
	}
	denominator := coefficients.A + coefficients.B*bodyweight + coefficients.C*math.Pow(bodyweight, 2) + coefficients.D*math.Pow(bodyweight, 3) + coefficients.E*math.Pow(bodyweight, 4)
	if math.Abs(denominator) >= 1e-12 {
		return round(500*total/denominator, 2), true
	}
	return 0, true
}

func Meet(program Program, compDate string, reference, today Day) (*Projection, string) {
	if compDate == "" {
		return nil, "No competition date set"
	}
	comp, ok := ParseDay(compDate)
	if !ok {
		return nil, "Invalid competition date: " + compDate
	}
	if !comp.After(reference) {
		return nil, "Competition date is in the past"
	}
	weeksToComp := float64(daysBetween(comp, reference)) / 7.0
	sessions := program.Sessions
	calendarSessions := make([]Session, 0, len(sessions))
	for _, session := range sessions {
		if session.Completed && session.Date != nil && !session.Date.After(reference) {
			calendarSessions = append(calendarSessions, session)
		}
	}
	start := inferProgramStart(calendarSessions)
	if first, ok := ParseDay(start); ok {
		for index := range calendarSessions {
			if calendarSessions[index].Date != nil {
				week := floorDiv(daysBetween(*calendarSessions[index].Date, first), 7) + 1
				calendarSessions[index].WeekNumber = &week
			}
		}
	}
	programStart := program.ProgramStart()
	if programStart == "" {
		programStart = inferProgramStart(sessions)
	}
	maxes := maxesFromSessions(calendarSessions, 42, reference, program.RpeTable)
	competitionMaxes := maxesFromCompetitions(program.Competitions, reference)
	for _, lift := range lifts {
		if _, ok := maxes.Get(lift); !ok {
			if value, found := competitionMaxes.Get(lift); found {
				maxes.Set(lift, value)
			}
		}
	}
	if maxes.Empty() {
		return nil, "No session data to estimate maxes from"
	}
	calibration := calibrate(program.Competitions, reference)
	bodyweight := firstNumber(program.Meta, "current_body_weight_kg", "bodyweight_kg")
	sex := "male"
	if value, present := program.Meta["sex"]; present {
		sex, _ = value.(string)
		sex = strings.ToLower(sex)
	}
	totalNow := 0.0
	for _, lift := range lifts {
		value, _ := maxes.Get(lift)
		totalNow += value
	}
	dotsNow := 0.0
	if bodyweight > 0 && totalNow > 0 {
		dotsNow, _ = dots(totalNow, bodyweight, sex)
	}
	baseLambda, peakFactor := projectionFactors(dotsNow)
	lambda := math.Min(baseLambda, 0.995)
	platformMultiplier := calibration.EffectivePlatformMultiplier()
	progressionMultiplier := calibration.EffectiveProgressionMultiplier()
	taper := 1.0
	switch {
	case weeksToComp >= 12:
		taper = 3
	case weeksToComp >= 8:
		taper = 2
	}
	planSessions := program.PlanSessions
	if planSessions == nil {
		planSessions = sessions
	}
	weekNow := currentWeek(programStart, planSessions, reference)
	compWeek := float64(weekNow) + weeksToComp
	remaining := 0.0
	for _, load := range detectWeekLoads(planSessions, programStart) {
		if load.isDeload && weekNow <= load.week && float64(load.week) <= compWeek {
			remaining++
		}
	}
	plannedDeloads := remaining
	if remaining == 0 && weeksToComp > 4 {
		plannedDeloads = math.Floor(weeksToComp / 4)
	}
	nT := math.Max(weeksToComp-taper-plannedDeloads, 0)
	ceilingPct := math.Min(0.20, 0.10+0.005*math.Max(weeksToComp-8, 0))

	projection := &Projection{Lifts: map[string]LiftProjection{}, Calibration: calibration, PeakFactor: round(peakFactor, 4)}
	hasProgression := false
	totalPredictedGain := 0.0
	for _, lift := range lifts {
		current, ok := maxes.Get(lift)
		if !ok {
			continue
		}
		slope, fitValue := 0.0, 0.0
		if result, ok := progressionRate(calendarSessions, lift, program.Glossary, programStart, reference, program.RpeTable); ok {
			hasProgression = true
			slope, fitValue = result.slope, result.fitQuality
		}
		gain := 0.0
		if nT > 0 && slope > 0 {
			if lambda < 0.999999 {
				gain = slope * lambda * (1 - math.Pow(lambda, nT)) / (1 - lambda)
			} else {
				gain = slope * nT
			}
		}
		if weeksToComp > 4 {
			totalPredictedGain += gain
		}
		gymProjected := current
		if weeksToComp > 4 {
			gymProjected = (current + gain*progressionMultiplier) * peakFactor
		}
		gymProjected = math.Max(current, gymProjected)
		ceiling := current * (1 + ceilingPct)
		uncalibratedProjected := math.Min(gymProjected, ceiling)
		projected := gymProjected * platformMultiplier
		clamped := projected > ceiling
		if clamped {
			projected = ceiling
		}
		projection.Lifts[lift.Key()] = LiftProjection{
			Current:               round(current, 1),
			Projected:             round(projected, 1),
			UncalibratedProjected: round(uncalibratedProjected, 1),
			Slope:                 slope,
			Confidence:            round(clamp(fitValue, 0, 1), 2),
			Clamped:               clamped,
			UncertaintyLow:        round(projected*0.95, 1),
			UncertaintyHigh:       round(projected*1.05, 1),
		}
	}
	if len(projection.Lifts) == 0 {
		return nil, "No lift maxes found (squat, bench, deadlift)"
	}
	if !hasProgression && weeksToComp > 4 {
		return nil, "Insufficient session data to estimate progression"
	}
	total, baselineTotal, uncalibratedTotal, confidence := 0.0, 0.0, 0.0, 0.0
	for _, key := range []string{"bench", "deadlift", "squat"} {
		if value, ok := projection.Lifts[key]; ok {
			total += value.Projected
			baselineTotal += value.Current
			uncalibratedTotal += value.UncalibratedProjected
			confidence += value.Confidence
		}
	}
	projection.Total = round(total, 1)
	projection.BaselineTotal = round(baselineTotal, 1)
	projection.UncalibratedTotal = round(uncalibratedTotal, 1)
	projection.PredictedGainKg = round(totalPredictedGain, 1)
	projection.Confidence = round(confidence/float64(len(projection.Lifts)), 2)
	projection.WeeksToComp = round(weeksToComp, 1)
	return projection, ""
}

func projectionFactors(dots float64) (float64, float64) {
	if dots <= 250 {
		return 0.96, 1.01
	}
	if dots >= 450 {
		return 0.85, 1.05
	}
	if dots <= 350 {
		fraction := (dots - 250) / 100
		return 0.96 - 0.06*fraction, 1.01 + 0.02*fraction
	}
	fraction := (dots - 350) / 100
	return 0.90 - 0.05*fraction, 1.03 + 0.02*fraction
}
