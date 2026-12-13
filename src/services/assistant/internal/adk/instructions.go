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
