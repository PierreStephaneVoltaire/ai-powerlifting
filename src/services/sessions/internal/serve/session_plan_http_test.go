package serve

import (
	"encoding/json"
	"net/http"
	"reflect"
	"testing"
)

const (
	planSelector = `"date":"2026-09-14","index":0,"session_id":"plan-swap"`
	planRead     = `{` + planSelector + `}`
	planIdentity = `"id":"plan-swap","date":"2026-09-14","day":"Monday"`
	planLog      = `"session_notes":"Left knee felt good","exercises":[
		{"id":"logged-squat","name":"Squat","sets":1,"reps":3,"kg":100,
		 "set_ids":["logged-squat-1"],"set_statuses":["completed"]}
	]`

	baseDayNotes = `"coach_notes":"Keep the main lifts crisp"`
	primarySquat = `"id":"squat","name":"Squat","sets":3,"reps":4,"kg":140,` +
		`"coach_notes":"Brace before descent"`
	pauseSquat = `"id":"pause-squat","name":"Pause squat","sets":2,"reps":3,"kg":115,` +
		`"coach_notes":"Pause for two counts"`
	benchPlan   = `{"name":"Bench press","sets":4,"reps":5,"kg":75,"coach_notes":"Hold the touch"}`
	primaryPlan = `[{` + primarySquat + `,"alternatives":[{` + pauseSquat + `}]},` + benchPlan + `]`

	travelDayNotes = `"coach_notes":"No rack needed"`
	travelPlan     = `[
		{"name":"Dumbbell row","sets":3,"reps":10,"kg":25,"coach_notes":"Control the lowering",
		 "alternatives":[{"name":"Band row","sets":2,"reps":15,"coach_notes":"Keep tension"}]}
	]`
	travelOption = `{"id":"travel","label":"Travel day",` + travelDayNotes +
		`,"planned_exercises":` + travelPlan + `}`
	originalDayOption = `{"id":"regular","label":"Regular day",` + baseDayNotes +
		`,"planned_exercises":` + primaryPlan + `}`
	baseDay = baseDayNotes + `,"planned_exercises":` + primaryPlan + `,"alternatives":[` + travelOption + `]`

	exerciseSwapPlan = `[{` + pauseSquat + `,"alternatives":[{` + primarySquat + `}]},` + benchPlan + `]`
)

func TestSessionCreateRetainsPlanCoachNotesAndAlternatives(t *testing.T) {
	e := newEnv(t, http.StatusOK)
	createPlanSession(t, e)
}

func TestSessionPatchSwapsPlanAndPreservesLog(t *testing.T) {
	const (
		exerciseWithoutOriginal = `"planned_exercises":[{` + pauseSquat + `},` + benchPlan + `]`
		exerciseWithOriginal    = `"planned_exercises":` + exerciseSwapPlan
		dayWithoutOriginal      = travelDayNotes + `,"planned_exercises":` + travelPlan + `,"alternatives":[]`
		dayWithOriginal         = travelDayNotes + `,"planned_exercises":` + travelPlan +
			`,"alternatives":[` + originalDayOption + `]`
	)
	swaps := []struct {
		name            string
		withoutOriginal string
		withOriginal    string
		unchangedPlan   string
	}{
		{
			name:            "single exercise",
			withoutOriginal: exerciseWithoutOriginal,
			withOriginal:    exerciseWithOriginal,
			unchangedPlan:   `,` + baseDayNotes + `,"alternatives":[` + travelOption + `]`,
		},
		{
			name:            "whole day",
			withoutOriginal: dayWithoutOriginal,
			withOriginal:    dayWithOriginal,
		},
	}
	for _, swap := range swaps {
		t.Run(swap.name, func(t *testing.T) {
			t.Run("does not auto-save original", func(t *testing.T) {
				e := newEnv(t, http.StatusOK)
				createPlanSession(t, e)
				patchPlanAndRead(t, e, swap.withoutOriginal, swap.withoutOriginal+swap.unchangedPlan)
			})
			t.Run("caller retains original for reversal", func(t *testing.T) {
				e := newEnv(t, http.StatusOK)
				createPlanSession(t, e)
				patchPlanAndRead(t, e, swap.withOriginal, swap.withOriginal+swap.unchangedPlan)
				patchPlanAndRead(t, e, baseDay, baseDay)
			})
		})
	}
}

func TestSessionPatchDaySwapCanRetainPreviouslySwappedExercise(t *testing.T) {
	e := newEnv(t, http.StatusOK)
	createPlanSession(t, e)

	exercisePatch := `"planned_exercises":` + exerciseSwapPlan
	patchPlanAndRead(
		t,
		e,
		exercisePatch,
		baseDayNotes+`,`+exercisePatch+`,"alternatives":[`+travelOption+`]`,
	)

	swapBackDay := `{"id":"regular","label":"Regular day",` + baseDayNotes +
		`,"planned_exercises":` + exerciseSwapPlan + `}`
	dayPatch := travelDayNotes + `,"planned_exercises":` + travelPlan + `,"alternatives":[` + swapBackDay + `]`
	patchPlanAndRead(t, e, dayPatch, dayPatch)
}

func TestSessionPatchRequiresDateIndexAndPatch(t *testing.T) {
	e := newEnv(t, http.StatusOK)
	createPlanSession(t, e)
	invalid := []struct {
		name string
		body string
	}{
		{name: "missing date", body: `{"index":0,"session_id":"plan-swap","patch":{}}`},
		{name: "missing index", body: `{"date":"2026-09-14","session_id":"plan-swap","patch":{}}`},
		{name: "missing wrapper", body: `{` + planSelector + `,"planned_exercises":[]}`},
		{name: "session_id in patch", body: `{` + planSelector + `,"patch":{"session_id":"plan-swap"}}`},
		{name: "id in patch", body: `{` + planSelector + `,"patch":{"id":"plan-swap"}}`},
	}
	for _, tt := range invalid {
		t.Run(tt.name, func(t *testing.T) {
			response := e.do(
				http.MethodPost,
				"/operations/session_patch",
				tt.body,
				identity,
			)
			if response.Code != http.StatusUnprocessableEntity {
				t.Fatalf("status = %d, want 422; body: %s", response.Code, response.Body)
			}
		})
	}
	assertSessionPlanFields(t, e, "session_get", planRead, baseDay)
}

func createPlanSession(t *testing.T, e *env) {
	t.Helper()
	body := `{"session":{` + planIdentity + `,"week_number":1,` + planLog + `,` + baseDay + `}}`
	assertSessionPlanFields(t, e, "session_create", body, baseDay)
	assertSessionPlanFields(t, e, "session_get", planRead, baseDay)
}

func patchPlanAndRead(t *testing.T, e *env, patch, wantPlan string) {
	t.Helper()
	body := `{` + planSelector + `,"patch":{` + patch + `}}`
	assertSessionPlanFields(t, e, "session_patch", body, wantPlan)
	assertSessionPlanFields(t, e, "session_get", planRead, wantPlan)
}

func assertSessionPlanFields(t *testing.T, e *env, operation, body, wantPlan string) {
	t.Helper()
	response := e.do(
		http.MethodPost,
		"/operations/"+operation,
		body,
		identity,
	)
	if response.Code != http.StatusOK {
		t.Fatalf("%s status = %d, want 200; body: %s", operation, response.Code, response.Body)
	}
	got := map[string]any{}
	if err := json.Unmarshal(response.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode %s response: %v", operation, err)
	}
	want := map[string]any{}
	if err := json.Unmarshal([]byte(`{`+planIdentity+`,`+planLog+`,`+wantPlan+`}`), &want); err != nil {
		t.Fatalf("decode expected session: %v", err)
	}
	for key, expected := range want {
		if !reflect.DeepEqual(got[key], expected) {
			t.Errorf("%s %s = %#v, want %#v", operation, key, got[key], expected)
		}
	}
}
