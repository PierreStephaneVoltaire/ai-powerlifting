package activities

import (
	"strings"
	"testing"
)

func TestWithEmbeddedInstructionRendersJinjaAndSplitsSections(t *testing.T) {
	messages, err := withEmbeddedInstruction("reference-reader", nil, map[string]any{
		"query":    "What are IPF singlet rules?",
		"context":  "Competing raw",
		"passages": "[passage 1] Singlet must be one-piece.",
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 || messages[0].Role != "system" || messages[1].Role != "user" {
		t.Fatalf("messages = %+v", messages)
	}
	if strings.Contains(messages[0].Content, "{{") || strings.Contains(messages[1].Content, "{{") || strings.Contains(messages[1].Content, "{%") {
		t.Fatalf("unrendered template tokens remain: %+v", messages)
	}
	if !strings.Contains(messages[1].Content, "What are IPF singlet rules?") || !strings.Contains(messages[1].Content, "Competing raw") {
		t.Fatalf("rendered user message missing values: %q", messages[1].Content)
	}
}

func TestWithEmbeddedInstructionOmitsFalsyBlocks(t *testing.T) {
	messages, err := withEmbeddedInstruction("coach-security-review", nil, map[string]any{
		"triggers": "bulk_write",
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 {
		t.Fatalf("messages = %+v", messages)
	}
	if strings.Contains(messages[1].Content, "Guard signals:") || strings.Contains(messages[1].Content, "Proposed operation:") {
		t.Fatalf("falsy conditional blocks were included: %q", messages[1].Content)
	}
	if !strings.Contains(messages[1].Content, "Triggers: bulk_write") {
		t.Fatalf("missing rendered trigger: %q", messages[1].Content)
	}
}
