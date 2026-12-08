package workflow

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"powerlifting/assistant/internal/activities"
	"powerlifting/assistant/internal/llm"
)

func TestCompactPaginatesAndPreservesLongMessages(t *testing.T) {
	long := strings.Repeat("é", 13000) + " end"
	pages := map[string]activities.HistoryOutput{
		"command": {Messages: []llm.Message{{Role: "user", Content: long}}, TurnIDs: []string{"new"}, NextBefore: "new", Permissions: []string{"program:read"}},
		"new":     {Messages: []llm.Message{{Role: "assistant", Content: "old"}}, TurnIDs: []string{"old"}, Permissions: []string{"goals:read"}},
	}
	read := func(before string) (activities.HistoryOutput, error) { return pages[before], nil }
	summary, err := compactHistory("command", read, func(recent, earlier string) (string, error) { return earlier + recent, nil })
	if err != nil || summary.text != "assistant: old\n\nuser: "+long+"\n\n" ||
		!slices.Equal(summary.ids, []string{"new", "old"}) || !slices.Contains(summary.permissions, "goals:read") ||
		!slices.Contains(summary.permissions, "program:read") {
		t.Fatal("incomplete compacted history", err)
	}
	result, err := compactHistory("command", read, func(recent, earlier string) (string, error) {
		if recent != "" {
			return "", errors.New("model unavailable")
		}
		return earlier, nil
	})
	if err == nil || len(result.ids) != 0 {
		t.Fatal("failed compaction produced a partial replacement")
	}
}
