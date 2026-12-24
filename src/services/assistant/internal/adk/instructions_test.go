package adk

import (
	"strings"
	"testing"
)

func TestEveryRetiredPromptIDResolves(t *testing.T) {
	for _, id := range []string{
		"coach-base", "coach-orchestrator", "coach-security-review",
		"conversation-compact", "reference-intent", "reference-reader", "web-gap-researcher",
	} {
		if InstructionFor(id) == "" {
			t.Fatalf("no embedded instruction for retired prompt %q", id)
		}
	}
}

func TestEveryDomainStillResolves(t *testing.T) {
	for _, domain := range []string{"imports", "analytics", "templates", "glossary", "lift_profiles", "coach", "reference"} {
		if InstructionFor(domain) == "" {
			t.Fatalf("no instruction for domain %q", domain)
		}
	}
}

func TestRetiredPromptContentSurvives(t *testing.T) {
	if len(InstructionFor("conversation-compact")) < 200 {
		t.Fatal("conversation-compact lost its content")
	}
	if len(InstructionFor("coach-orchestrator")) < 200 {
		t.Fatal("coach-orchestrator lost its content")
	}
}

func TestAnalyticsInstructionsDocumentWellnessScaleAndLastMeal(t *testing.T) {
	for _, task := range []string{"analytics-block-eval", "analytics-multiblock", "analytics-program-eval"} {
		text := InstructionForTask("analytics", task)
		for _, want := range []string{"sleep", "soreness", "mood", "stress", "energy", "1-2", "4-5", "last_meal", "within_4h", "4_to_8h", "8_to_12h", "12_to_24h", "none"} {
			if !strings.Contains(text, want) {
				t.Errorf("%s missing %q", task, want)
			}
		}
	}
}
