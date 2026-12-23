package projection

import (
	"math"
	"testing"
	"time"
)

func compPRR(t *testing.T, date string, totalPRR float64) Competition {
	t.Helper()
	parsed := day(t, date)
	return Competition{
		DateText: date,
		Date:     &parsed,
		Status:   "completed",
		Results:  map[string]any{"prr": map[string]any{"total": totalPRR}},
	}
}

func compUncalibrated(t *testing.T, date string, uncalibrated, displayed, actualTotal float64) Competition {
	t.Helper()
	parsed := day(t, date)
	lift := actualTotal / 3.0
	return Competition{
		DateText:          date,
		Date:              &parsed,
		Status:            "completed",
		ProjectedTMinus1w: map[string]any{"total_kg": displayed, "uncalibrated_total_kg": uncalibrated},
		Results:           map[string]any{"squat_kg": lift, "bench_kg": lift, "deadlift_kg": lift},
	}
}

func compLongHorizon(t *testing.T, date string, baseline, predictedGain, peakFactor float64, gym1w, actualTotal *float64) Competition {
	t.Helper()
	parsed := day(t, date)
	comp := Competition{
		DateText: date,
		Date:     &parsed,
		Status:   "completed",
		ProjectedTMinus8To12w: map[string]any{
			"baseline_total_kg": baseline,
			"predicted_gain_kg": predictedGain,
			"peak_factor":       peakFactor,
		},
	}
	if gym1w != nil {
		comp.ProjectedTMinus1w = map[string]any{"uncalibrated_total_kg": *gym1w, "total_kg": *gym1w}
	}
	if actualTotal != nil {
		lift := *actualTotal / 3.0
		comp.Results = map[string]any{"squat_kg": lift, "bench_kg": lift, "deadlift_kg": lift}
	}
	return comp
}

func buildCalibrationProgram(reference Day, comps []Competition, squat, bench, deadlift, slope float64) Program {
	var sessions []Session
	for week := range 6 {
		date := reference.AddDate(0, 0, -(5-week)*7)
		number := int64(week + 1)
		delta := float64(5-week) * slope
		sessions = append(sessions, Session{
			Date:       &date,
			WeekNumber: &number,
			Completed:  true,
			Exercises: []Exercise{
				{Key: "squat", Kg: squat - delta, Reps: 1, Sets: 1},
				{Key: "bench press", Kg: bench - delta, Reps: 1, Sets: 1},
				{Key: "deadlift", Kg: deadlift - delta, Reps: 1, Sets: 1},
			},
		})
	}
	return Program{
		Meta: map[string]any{
			"program_start":          reference.AddDate(0, 0, -35).Format("2006-01-02"),
			"current_body_weight_kg": 90.0,
			"sex":                    "male",
		},
		Sessions:     sessions,
		Competitions: comps,
	}
}

func floatPtr(value float64) *float64 { return &value }

func TestPRRClampBoundariesAndLambdaNotDistorted(t *testing.T) {
	reference := day(t, "2027-01-01")
	for _, tc := range []struct {
		input float64
		want  float64
	}{
		{0.88, 0.92},
		{0.95, 0.95},
		{1.00, 1.00},
		{1.03, 1.03},
		{1.09, 1.05},
	} {
		cal := calibrate([]Competition{compPRR(t, "2026-06-01", tc.input), compPRR(t, "2026-09-01", tc.input)}, reference)
		if !cal.Calibrated || cal.Mode != "platform" || cal.LambdaMultiplier != nil || cal.PlatformMultiplier == nil || *cal.PlatformMultiplier != tc.want || cal.ProgressionMultiplier != nil || cal.EffectiveProgressionMultiplier() != 1.0 {
			t.Fatalf("input %v: got %+v", tc.input, cal)
		}
	}
}

func TestDownwardPlatformCalibrationAcrossHorizons(t *testing.T) {
	reference := day(t, "2027-01-01")
	comps := []Competition{compPRR(t, "2026-06-01", 0.95), compPRR(t, "2026-09-01", 0.95)}
	baseProgram := buildCalibrationProgram(reference, nil, 220, 140, 240, 0)
	calProgram := buildCalibrationProgram(reference, comps, 220, 140, 240, 0)
	for _, days := range []int{7, 28, 29, 56, 84} {
		target := reference.AddDate(0, 0, days).Format("2006-01-02")
		base, reasonB := Meet(baseProgram, target, reference, reference)
		cal, reasonC := Meet(calProgram, target, reference, reference)
		if base == nil || cal == nil {
			t.Fatalf("days %d: base=%v (%s) cal=%v (%s)", days, base, reasonB, cal, reasonC)
		}
		if days <= 28 {
			if base.Total != 600 || cal.Total != 570 || cal.UncalibratedTotal != 600 {
				t.Fatalf("days %d: base=%.1f cal=%.1f uncal=%.1f", days, base.Total, cal.Total, cal.UncalibratedTotal)
			}
		} else {
			if math.Abs(cal.Total-base.Total*0.95) > 0.2 || cal.UncalibratedTotal != base.UncalibratedTotal {
				t.Fatalf("days %d: base=%.1f cal=%.1f uncal=%.1f baseUncal=%.1f", days, base.Total, cal.Total, cal.UncalibratedTotal, base.UncalibratedTotal)
			}
		}
	}
	slopeBaseProg := buildCalibrationProgram(reference, nil, 220, 140, 240, 2.0)
	slopeCalProg := buildCalibrationProgram(reference, comps, 220, 140, 240, 2.0)
	target12w := reference.AddDate(0, 0, 84).Format("2006-01-02")
	slopeBase, reasonB := Meet(slopeBaseProg, target12w, reference, reference)
	slopeCal, reasonC := Meet(slopeCalProg, target12w, reference, reference)
	if slopeBase == nil || slopeCal == nil {
		t.Fatalf("12w slope: base=%v (%s) cal=%v (%s)", slopeBase, reasonB, slopeCal, reasonC)
	}
	if slopeBase.PredictedGainKg <= 10 || slopeCal.PredictedGainKg != slopeBase.PredictedGainKg || slopeCal.UncalibratedTotal != slopeBase.UncalibratedTotal || math.Abs(slopeCal.Total-slopeBase.Total*0.95) > 0.2 {
		t.Fatalf("12w slope: base=%+v cal=%+v", slopeBase, slopeCal)
	}
}

func TestProgressionGainBoundaryAndInvalidInputs(t *testing.T) {
	reference := day(t, "2027-01-01")
	nanComp := Competition{
		DateText:              "2026-09-05",
		Date:                  ptrDay(day(t, "2026-09-05")),
		Status:                "completed",
		ProjectedTMinus8To12w: map[string]any{"baseline_total_kg": 550.0, "predicted_gain_kg": "NaN", "peak_factor": 1.03},
		ProjectedTMinus1w:     map[string]any{"uncalibrated_total_kg": 570.0},
	}
	rejected := calibrate([]Competition{
		compLongHorizon(t, "2026-09-01", 550, 9.99, 1.03, floatPtr(570), nil),
		compLongHorizon(t, "2026-09-02", 550, 0, 1.03, floatPtr(570), nil),
		compLongHorizon(t, "2026-09-03", 550, -5, 1.03, floatPtr(570), nil),
		compLongHorizon(t, "2026-09-04", 0, 20, 1.03, floatPtr(570), nil),
		nanComp,
	}, reference)
	if rejected.Calibrated || rejected.ProgressionMeets != 0 || rejected.ProgressionAlpha != 0 || rejected.ProgressionMultiplier != nil || rejected.Mode != "baseline" {
		t.Fatalf("rejected: %+v", rejected)
	}
	accepted := calibrate([]Competition{
		compLongHorizon(t, "2026-09-01", 550, 10.0, 1.03, floatPtr(554), nil),
	}, reference)
	if !accepted.Calibrated || accepted.ProgressionMeets != 1 || accepted.ProgressionAlpha != 0.25 || *accepted.MedianProgressionRatio != 0.4 || *accepted.ProgressionMultiplier != 0.85 || accepted.Mode != "progression" {
		t.Fatalf("accepted: %+v", accepted)
	}
}

func ptrDay(value Day) *time.Time { return &value }

func TestProgressionDampingAlphaAndClamping(t *testing.T) {
	reference := day(t, "2027-01-01")
	for _, tc := range []struct {
		count int
		alpha float64
	}{
		{0, 0}, {1, 0.25}, {2, 0.40}, {3, 0.50}, {4, 0.50}, {5, 0.65}, {6, 0.65},
	} {
		var comps []Competition
		for i := range tc.count {
			comps = append(comps, compLongHorizon(t, time.Date(2026, time.Month(i+1), 1, 0, 0, 0, 0, time.UTC).Format("2006-01-02"), 500, 20, 1.03, floatPtr(510), nil))
		}
		cal := calibrate(comps, reference)
		if cal.ProgressionMeets != tc.count || cal.ProgressionAlpha != tc.alpha {
			t.Fatalf("count %d: %+v", tc.count, cal)
		}
		if tc.count > 0 {
			want := round(clamp(1.0+tc.alpha*(0.5-1.0), minProgressionMultiplier, maxProgressionMultiplier), 3)
			if cal.ProgressionMultiplier == nil || *cal.ProgressionMultiplier != want {
				t.Fatalf("count %d: got %v want %v", tc.count, cal.ProgressionMultiplier, want)
			}
		}
	}
	var low, high []Competition
	for i := range 5 {
		date := time.Date(2026, time.Month(i+1), 1, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
		low = append(low, compLongHorizon(t, date, 500, 20, 1.03, floatPtr(480), nil))
		high = append(high, compLongHorizon(t, date, 500, 20, 1.03, floatPtr(560), nil))
	}
	if got := *calibrate(low, reference).ProgressionMultiplier; got != 0.75 {
		t.Fatalf("low clamp: %v", got)
	}
	if got := *calibrate(high, reference).ProgressionMultiplier; got != 1.25 {
		t.Fatalf("high clamp: %v", got)
	}
}

func TestCombinedCalibrationFeedbackLoopAndFallback(t *testing.T) {
	reference := day(t, "2027-01-01")
	meet1 := compUncalibrated(t, "2026-06-01", 600, 600, 570)
	meet2 := compUncalibrated(t, "2026-09-01", 600, 570, 570)
	meet3 := compLongHorizon(t, "2026-11-01", 570, 30, 1.03, floatPtr(582), floatPtr(570))
	cal := calibrate([]Competition{meet1, meet2, meet3}, reference)
	if cal.Mode != "combined" || *cal.PlatformMultiplier != 0.95 || *cal.MedianPRR != 0.95 || cal.ProgressionMeets != 1 || *cal.MedianProgressionRatio != 0.4 || *cal.ProgressionMultiplier != 0.85 {
		t.Fatalf("%+v", cal)
	}
	combined := (600 + 30*cal.EffectiveProgressionMultiplier()) * 1.03 * cal.EffectivePlatformMultiplier()
	if math.Abs(combined-612.05175) > 1e-6 {
		t.Fatalf("combined=%f", combined)
	}
	fallbackOnly := compLongHorizon(t, "2026-11-01", 570, 30, 1.03, nil, floatPtr(570*1.03*0.95+15*1.03*0.95))
	calFallback := calibrate([]Competition{compPRR(t, "2026-06-01", 0.95), compPRR(t, "2026-09-01", 0.95), fallbackOnly}, reference)
	if calFallback.MedianProgressionRatio == nil || *calFallback.MedianProgressionRatio != 0.5 {
		t.Fatalf("fallback: %+v", calFallback)
	}
}

func TestLegacySnapshotsRemainCompatible(t *testing.T) {
	reference := day(t, "2027-01-01")
	parsed := day(t, "2026-06-01")
	legacy1 := Competition{
		DateText:          "2026-06-01",
		Date:              &parsed,
		Status:            "completed",
		ProjectedTMinus1w: map[string]any{"total_kg": 600.0},
		Results:           map[string]any{"squat_kg": 200.0, "bench_kg": 130.0, "deadlift_kg": 240.0},
	}
	cal := calibrate([]Competition{legacy1, compPRR(t, "2026-09-01", 0.95)}, reference)
	if cal.Mode != "platform" || cal.Meets != 2 || *cal.PlatformMultiplier != 0.95 {
		t.Fatalf("%+v", cal)
	}
}
