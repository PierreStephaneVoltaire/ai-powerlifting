package adk

import (
	"embed"
	"path/filepath"
	"strings"
)

//go:embed instructions/*.md
var instructions embed.FS

func InstructionFor(domain string) string {
	raw, err := instructions.ReadFile(filepath.Join("instructions", strings.TrimSpace(domain)+".md"))
	if err != nil {
		return ""
	}
	return string(raw)
}

func InstructionForTask(domain, task string) string {
	task = strings.TrimSpace(task)
	if task != "" {
		if direct := InstructionFor(task); direct != "" {
			return direct
		}
		combined := InstructionFor(domain)
		if section := extractPromptSection(combined, task); section != "" {
			return section
		}
		return combined
	}
	return InstructionFor(domain)
}

func extractPromptSection(combined, task string) string {
	marker := "<!-- migrated from prompts/" + task + ".prompt -->"
	start := strings.Index(combined, marker)
	if start < 0 {
		return ""
	}
	rest := combined[start+len(marker):]
	next := strings.Index(rest, "<!-- migrated from prompts/")
	if next >= 0 {
		rest = rest[:next]
	}
	return strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(rest), "---"))
}

func Domains() []string {
	entries, err := instructions.ReadDir("instructions")
	if err != nil {
		return nil
	}
	var names []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		names = append(names, strings.TrimSuffix(entry.Name(), ".md"))
	}
	return names
}
