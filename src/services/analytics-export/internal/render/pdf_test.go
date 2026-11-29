package render

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBlockPDFAndFilename(t *testing.T) {
	bundle := map[string]any{
		"generatedAt": "2026-11-20T12:00:00Z",
		"block": map[string]any{
			"label":             "Fall Prep 2026",
			"blockKey":          "fall_prep_2026",
			"startDate":         "2026-09-01",
			"endDate":           "2026-11-15",
			"weekCount":         10.0,
			"weekStart":         1.0,
			"weekEnd":           10.0,
			"completedSessions": 38.0,
			"totalSessions":     40.0,
		},
		"historical": map[string]any{
			"analyticsSummary": map[string]any{
				"sessionsAnalyzed": 38.0,
				"compliancePct":    95.0,
				"totalVolumeKg":    142500.0,
				"fatigueIndex":     0.42,
				"acwrComposite":    1.08,
			},
			"startStrength": map[string]any{"squat": 210.0, "bench": 140.0, "deadlift": 245.0, "total": 595.0},
			"endStrength":   map[string]any{"squat": 222.5, "bench": 147.5, "deadlift": 257.5, "total": 627.5},
			"strengthDelta": map[string]any{"squat": 12.5, "bench": 7.5, "deadlift": 12.5, "total": 32.5},
		},
		"weekly": map[string]any{
			"block":             "fall_prep_2026",
			"sessions_analyzed": 38.0,
			"estimated_dots":    441.25,
			"lifts": map[string]any{
				"squat":    map[string]any{"progression_rate_kg_per_week": 1.25, "fit_quality": 0.91, "rpe_trend": "stable"},
				"bench":    map[string]any{"progression_rate_kg_per_week": 0.75, "fit_quality": 0.84, "rpe_trend": "stable"},
				"deadlift": map[string]any{"progression_rate_kg_per_week": 1.25, "fit_quality": 0.88, "rpe_trend": "decreasing"},
			},
		},
	}

	if got := BlockFilename(bundle, "pdf"); got != "block-analysis-fall-prep-2026.pdf" {
		t.Fatalf("pdf filename = %q", got)
	}
	pdfBytes, err := BlockPDF(bundle, time.Date(2026, 11, 28, 18, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("BlockPDF error: %v", err)
	}
	if !bytes.HasPrefix(pdfBytes, []byte("%PDF-1.4\n")) {
		t.Fatalf("invalid PDF header: %q", pdfBytes[:min(16, len(pdfBytes))])
	}
	if pdftotext, err := exec.LookPath("pdftotext"); err == nil {
		file := filepath.Join(t.TempDir(), "block.pdf")
		if err := os.WriteFile(file, pdfBytes, 0o600); err != nil {
			t.Fatal(err)
		}
		extracted, err := exec.Command(pdftotext, file, "-").CombinedOutput()
		if err != nil {
			t.Fatalf("pdftotext failed: %v\n%s", err, extracted)
		}
		text := string(extracted)
		for _, want := range []string{"Fall Prep 2026", "Strength Start / End", "627.5 kg", "441.25", "Lift Metrics"} {
			if !strings.Contains(text, want) {
				t.Errorf("PDF text missing %q:\n%s", want, text)
			}
		}
	}
}

func TestLifetimePDFRendersAllSections(t *testing.T) {
	lifetime := Lifetime{
		Athlete:     "athlete_1",
		GeneratedAt: "2026-11-28T18:00:00Z",
		BlockKeys:   []string{"b1", "b2"},
		Report: map[string]any{
			"block_count": 2.0,
			"blocks": []any{map[string]any{
				"label": "Spring 2026", "start_date": "2026-01-01", "end_date": "2026-03-15", "week_count": 10.0,
				"classification": map[string]any{"overall": map[string]any{"label": "improved"}},
				"outcome":        map[string]any{"e1rm": map[string]any{"squat": map[string]any{"delta": 10.0}}, "dots": map[string]any{"delta": 8.5}},
			}},
			"worked": []any{map[string]any{"variable": "bench frequency", "statement": "4x/wk drove steady gains", "strength": "moderate", "n": 3.0}},
		},
		Narrative: map[string]any{"summary": "Consistent multi-block progression."},
	}
	pdfBytes, err := lifetime.PDF()
	if err != nil {
		t.Fatalf("Lifetime.PDF error: %v", err)
	}
	if !bytes.HasPrefix(pdfBytes, []byte("%PDF-1.4\n")) {
		t.Fatal("invalid PDF header")
	}
	if pdftotext, err := exec.LookPath("pdftotext"); err == nil {
		file := filepath.Join(t.TempDir(), "lifetime.pdf")
		if err := os.WriteFile(file, pdfBytes, 0o600); err != nil {
			t.Fatal(err)
		}
		extracted, err := exec.Command(pdftotext, file, "-").CombinedOutput()
		if err != nil {
			t.Fatalf("pdftotext failed: %v\n%s", err, extracted)
		}
		text := string(extracted)
		for _, want := range []string{"Lifetime Analysis", "Spring 2026", "4x/wk drove steady gains", "Consistent multi-block progression."} {
			if !strings.Contains(text, want) {
				t.Errorf("PDF text missing %q:\n%s", want, text)
			}
		}
	}
}
