package service

import (
	"context"
	"strings"
	"time"

	"powerlifting/competition/internal/apperr"
	"powerlifting/competition/internal/attempts"
	"powerlifting/competition/internal/entries"
	"powerlifting/competition/internal/projection"
	"powerlifting/competition/internal/pyval"
	"powerlifting/competition/internal/store"
)

func (s *Service) calculateAttempts(ctx context.Context, arguments map[string]any) (any, error) {
	program, err := s.currentProgram(ctx, pk(arguments))
	if err != nil {
		return nil, err
	}
	lift, _ := arguments["lift"].(string)
	felt, _ := arguments["last_felt"].(string)
	request := attempts.Request{Lift: lift, Opener: arguments["opener_kg"], J1Override: arguments["j1_override"], J2Override: arguments["j2_override"], LastFelt: felt}
	return attempts.Calculate(request, attempts.PreferencesFrom(program)), nil
}

func (s *Service) locateProgram(ctx context.Context, athlete string) (string, map[string]any, error) {
	pointer, err := s.Programs.Pointer(ctx, athlete)
	if err != nil {
		return "", nil, err
	}
	sk, _ := pointer["ref_sk"].(string)
	if sk == "" {
		return "", nil, apperr.NotFound("No program found for this athlete")
	}
	item, err := s.Programs.Item(ctx, athlete, sk)
	if err != nil {
		return "", nil, err
	}
	if item == nil {
		return "", nil, apperr.Internal("Program item not found at " + sk)
	}
	return sk, item, nil
}

func (s *Service) currentProgram(ctx context.Context, athlete string) (map[string]any, error) {
	_, item, err := s.locateProgram(ctx, athlete)
	return item, err
}

func competitionOperation(arguments map[string]any) string {
	if operation := textArg(arguments["op"]); operation != "" {
		return operation
	}
	switch {
	case pyval.Truthy(arguments["master_id"]) && arguments["patch"] != nil:
		return "update"
	case pyval.Truthy(arguments["master_id"]) && arguments["results"] != nil:
		return "complete"
	}
	return "list"
}

func (s *Service) competitions(ctx context.Context, arguments map[string]any) (any, error) {
	athlete := pk(arguments)
	operation := competitionOperation(arguments)
	switch operation {
	case "list":
		list, err := s.rows.List(ctx, athlete, arguments)
		if err != nil {
			return nil, err
		}
		return map[string]any{"competitions": list}, nil
	case "update":
		return s.rows.Update(ctx, athlete, arguments)
	case "complete":
		return s.rows.Complete(ctx, athlete, arguments)
	}
	return nil, apperr.Validation("unknown op: " + operation)
}

func textArg(value any) string {
	if pyval.Truthy(value) {
		return pyval.Str(value)
	}
	return ""
}

func snapshotFields(computed *projection.Projection, rpeTable string, longHorizon bool) []store.Field {
	fields := make([]store.Field, 0, 12)
	uncertainty := map[string]any{}
	for _, lift := range []string{"squat", "bench", "deadlift"} {
		var value any
		var uncalibrated any
		if projected, present := computed.Lifts[lift]; present {
			value = projected.Projected
			uncalibrated = projected.UncalibratedProjected
			uncertainty[lift] = map[string]any{"low": projected.UncertaintyLow, "high": projected.UncertaintyHigh}
		}
		fields = append(fields, store.Field{Name: lift + "_kg", Value: value})
		if !longHorizon {
			fields = append(fields, store.Field{Name: "uncalibrated_" + lift + "_kg", Value: uncalibrated})
		}
	}
	fields = append(fields, store.Field{Name: "total_kg", Value: computed.Total})
	fields = append(fields, store.Field{Name: "uncalibrated_total_kg", Value: computed.UncalibratedTotal})
	fields = append(fields, store.Field{Name: "platform_multiplier_used", Value: computed.Calibration.EffectivePlatformMultiplier()})
	fields = append(fields, store.Field{Name: "progression_multiplier_used", Value: computed.Calibration.EffectiveProgressionMultiplier()})
	if longHorizon {
		fields = append(fields, store.Field{Name: "baseline_total_kg", Value: computed.BaselineTotal})
		fields = append(fields, store.Field{Name: "predicted_gain_kg", Value: computed.PredictedGainKg})
		fields = append(fields, store.Field{Name: "peak_factor", Value: computed.PeakFactor})
		fields = append(fields, store.Field{Name: "weeks_to_comp", Value: computed.WeeksToComp})
	}
	fields = append(fields, store.Field{Name: "rpe_table", Value: rpeTable})
	fields = append(fields, store.Field{Name: "uncertainty", Value: uncertainty})
	return fields
}

const (
	longHorizonMinDays = 56
	longHorizonMaxDays = 84
)

func (s *Service) snapshot(ctx context.Context, arguments map[string]any) (any, error) {
	athlete := pk(arguments)
	dateText, _ := arguments["date"].(string)
	snapshotDate, ok := projection.ParseDay(dateText)
	if !ok {
		return nil, apperr.Validation("time data '" + dateText + "' does not match format '%Y-%m-%d'")
	}
	rows, err := s.Entries.QueryByDate(ctx, athlete)
	if err != nil {
		return nil, err
	}
	program, err := s.snapshotProgram(ctx, athlete, rows)
	if err != nil {
		return nil, err
	}
	retrospective := pyval.Truthy(arguments["allow_retrospective"])
	today := s.Today().UTC()
	today = time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	formattedSnapshot := snapshotDate.Format("2006-01-02")

	type update struct {
		sk          string
		name        any
		date        string
		longHorizon bool
		values      []store.Field
	}
	var updates []update
	computedByDate := map[string]*projection.Projection{}
	evaluatedDates := map[string]bool{}
	compute := func(target string) *projection.Projection {
		if !evaluatedDates[target] {
			computedByDate[target], _ = projection.Meet(program, target, snapshotDate, today)
			evaluatedDates[target] = true
		}
		return computedByDate[target]
	}

	for _, entry := range rows {
		status := pyval.Or(entry["user_status"], entry["status"])
		if status != "confirmed" && status != "optional" && !(retrospective && status == "completed") {
			continue
		}
		entryDateStr, ok := pyval.Or(entry["start_date"], entry["date"]).(string)
		if !ok {
			continue
		}
		entryDate, ok := projection.ParseDay(entryDateStr)
		if !ok {
			continue
		}
		daysOut := int(entryDate.Sub(snapshotDate) / (24 * time.Hour))
		if daysOut == 7 && entry["projected_at_t_minus_1w"] == nil {
			computed := compute(entryDateStr)
			if computed == nil {
				continue
			}
			updates = append(updates, update{
				sk:          entry["sk"].(string),
				name:        entry["name"],
				date:        entryDateStr,
				longHorizon: false,
				values:      snapshotFields(computed, program.RpeTable, false),
			})
		} else if daysOut >= longHorizonMinDays && daysOut <= longHorizonMaxDays && entry["projected_at_t_minus_8_to_12w"] == nil {
			computed := compute(entryDateStr)
			if computed == nil {
				continue
			}
			updates = append(updates, update{
				sk:          entry["sk"].(string),
				name:        entry["name"],
				date:        entryDateStr,
				longHorizon: true,
				values:      snapshotFields(computed, program.RpeTable, true),
			})
		}
	}

	now := entries.FormatTimestamp(s.Now())
	competitions := make([]any, 0, len(updates))
	for _, item := range updates {
		projectionValues := store.Projection{Values: item.values, SnapshotDate: formattedSnapshot, UpdatedAt: now}
		if item.longHorizon {
			if err := s.Entries.SaveLongHorizonProjection(ctx, athlete, item.sk, projectionValues); err != nil {
				return nil, err
			}
		} else {
			if err := s.Entries.SaveProjection(ctx, athlete, item.sk, projectionValues); err != nil {
				return nil, err
			}
		}
		values := map[string]any{}
		for _, field := range item.values {
			values[field.Name] = field.Value
		}
		if item.longHorizon {
			competitions = append(competitions, map[string]any{
				"date":                                  item.date,
				"name":                                  item.name,
				"projected_at_t_minus_8_to_12w":         values,
				"projection_long_horizon_snapshot_date": formattedSnapshot,
			})
		} else {
			competitions = append(competitions, map[string]any{
				"date":                     item.date,
				"name":                     item.name,
				"projected_at_t_minus_1w":  values,
				"projection_snapshot_date": formattedSnapshot,
			})
		}
	}
	return map[string]any{"snapshot_date": formattedSnapshot, "updated": len(updates), "competitions": competitions}, nil
}

func (s *Service) snapshotProgram(ctx context.Context, athlete string, rows []store.Item) (projection.Program, error) {
	programSK, item, err := s.locateProgram(ctx, athlete)
	if err != nil {
		return projection.Program{}, err
	}
	items, err := s.Programs.Sessions(ctx, athlete, "")
	if err != nil {
		return projection.Program{}, err
	}
	sessionItems := make([]map[string]any, len(items))
	planItems := []map[string]any{}
	for index, row := range items {
		sessionItems[index] = row
		if sk, _ := row["sk"].(string); strings.HasPrefix(sk, store.SessionSKPrefix+programSK+"#") {
			planItems = append(planItems, row)
		}
	}
	entryItems := make([]map[string]any, len(rows))
	for index, row := range rows {
		entryItems[index] = row
	}
	exercises, err := s.effectiveExercises(ctx, athlete)
	if err != nil {
		return projection.Program{}, err
	}
	meta, _ := item["meta"].(map[string]any)
	settings, _ := item["settings"].(map[string]any)
	rpeTable, _ := meta["e1rm_rpe_table"].(string)
	if rpeTable == "" {
		rpeTable, _ = settings["e1rm_rpe_table"].(string)
	}
	if rpeTable != "helms" {
		rpeTable = "rts"
	}
	return projection.Program{
		Glossary:     projection.GlossaryFromItems(exercises),
		Meta:         meta,
		RpeTable:     rpeTable,
		Sessions:     projection.SessionsFromItems(sessionItems),
		PlanSessions: projection.SessionsFromItems(planItems),
		Competitions: projection.CompetitionsFromEntries(entryItems),
	}, nil
}
