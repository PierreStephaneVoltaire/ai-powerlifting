package pdfdoc

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestRenderMarkdownProducesValidMultiPagePDF(t *testing.T) {
	var md strings.Builder
	md.WriteString("# Prep Block 2026\n\n")
	md.WriteString("Generated: 2026-11-28T18:00:00Z\n")
	md.WriteString("Athlete: Test Lifter\n\n")
	md.WriteString("## Summary\n\n")
	md.WriteString("Progression stayed **steady** across `4 weeks` with Kendall τ = 0.82 -> positive trend.\n\n")
	md.WriteString("> Fatigue remained below threshold — no unplanned deload needed.\n\n")
	md.WriteString("- Squat top set: 210.0 kg × 3 @ 8.5\n")
	md.WriteString("- Bench top set: 142.5 kg × 2 @ 8.0\n\n")
	md.WriteString("## Sessions\n\n")
	md.WriteString("| Date | Day | Exercise | Sets x Reps | Load | RPE | Notes |\n")
	md.WriteString("| --- | --- | --- | --- | --- | --- | --- |\n")
	for i := 1; i <= 55; i++ {
		fmt.Fprintf(&md, "| 2026-11-%02d | Day %d | Competition Squat | 4 x 5 | %.1f kg | 8.0 | Controlled tempo \\| strong lockout |\n", (i%28)+1, (i%4)+1, 160.0+float64(i)*0.5)
	}

	pdfBytes, err := RenderMarkdown("Prep Block 2026", "Window W1-W4", md.String())
	if err != nil {
		t.Fatalf("RenderMarkdown error: %v", err)
	}
	if !bytes.HasPrefix(pdfBytes, []byte("%PDF-1.4\n")) {
		t.Fatalf("missing PDF header: %q", pdfBytes[:min(24, len(pdfBytes))])
	}
	if !bytes.Contains(pdfBytes, []byte("%%EOF")) {
		t.Fatal("missing EOF marker")
	}

	if pdftotext, err := exec.LookPath("pdftotext"); err == nil {
		dir := t.TempDir()
		file := filepath.Join(dir, "report.pdf")
		if err := os.WriteFile(file, pdfBytes, 0o600); err != nil {
			t.Fatal(err)
		}
		out, err := exec.Command(pdftotext, file, "-").CombinedOutput()
		if err != nil {
			t.Fatalf("pdftotext failed: %v\n%s", err, out)
		}
		extracted := string(out)
		for _, want := range []string{
			"Prep Block 2026",
			"Summary",
			"Kendall tau = 0.82 -> positive trend",
			"Competition Squat",
			"Controlled tempo | strong lockout",
			"Page 1 of ",
			"Page 2 of ",
		} {
			if !strings.Contains(extracted, want) {
				t.Errorf("extracted PDF text missing %q:\n%s", want, extracted[:min(1500, len(extracted))])
			}
		}
		if pdfinfo, err := exec.LookPath("pdfinfo"); err == nil {
			info, err := exec.Command(pdfinfo, file).CombinedOutput()
			if err != nil {
				t.Fatalf("pdfinfo failed: %v\n%s", err, info)
			}
			for _, want := range []string{"Title:", "Prep Block 2026", "792 x 612 pts", "PDF version:     1.4"} {
				if !strings.Contains(string(info), want) {
					t.Errorf("pdfinfo missing %q:\n%s", want, info)
				}
			}
		}
	}
}
