package activities

import (
	"embed"
	"fmt"
	"regexp"
	"strings"

	"powerlifting/mcp-facade/internal/llm"
)

//go:embed instructions/*.md
var instructionFS embed.FS

var (
	ifBlockPattern  = regexp.MustCompile(`(?s)\{%\s*if\s+([a-zA-Z0-9_]+)\s*%\}(.*?)\{%\s*endif\s*%\}`)
	varTokenPattern = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_]+)\s*\}\}`)
	htmlCommentLine = regexp.MustCompile(`(?m)^<!--.*?-->\s*\n?`)
)

func instructionFor(id string) string {
	data, err := instructionFS.ReadFile("instructions/" + id + ".md")
	if err != nil {
		return ""
	}
	return string(data)
}

func withEmbeddedInstruction(instructionID string, messages []llm.Message, variables map[string]any) ([]llm.Message, error) {
	if strings.TrimSpace(instructionID) == "" {
		return messages, nil
	}
	instruction := instructionFor(instructionID)
	if instruction == "" {
		return nil, fmt.Errorf("no embedded instruction for %q", instructionID)
	}
	rendered := renderInstruction(instruction, variables)
	systemText, userText := splitInstructionSections(rendered)
	out := make([]llm.Message, 0, len(messages)+2)
	if systemText != "" {
		out = append(out, llm.Message{Role: "system", Content: systemText})
	}
	out = append(out, messages...)
	if userText != "" {
		out = append(out, llm.Message{Role: "user", Content: userText})
	}
	return out, nil
}

func renderInstruction(instruction string, variables map[string]any) string {
	cleaned := htmlCommentLine.ReplaceAllString(instruction, "")
	cleaned = strings.TrimSpace(cleaned)
	cleaned = strings.TrimSuffix(cleaned, "---")
	cleaned = strings.TrimSpace(cleaned)

	for i := 0; i < 16; i++ {
		next := ifBlockPattern.ReplaceAllStringFunc(cleaned, func(match string) string {
			sub := ifBlockPattern.FindStringSubmatch(match)
			if len(sub) != 3 {
				return ""
			}
			if isTruthy(variables[sub[1]]) {
				return strings.Trim(sub[2], "\n")
			}
			return ""
		})
		if next == cleaned {
			break
		}
		cleaned = next
	}

	rendered := varTokenPattern.ReplaceAllStringFunc(cleaned, func(match string) string {
		sub := varTokenPattern.FindStringSubmatch(match)
		if len(sub) != 2 {
			return ""
		}
		value, ok := variables[sub[1]]
		if !ok || value == nil {
			return ""
		}
		return fmt.Sprint(value)
	})
	return strings.TrimSpace(rendered)
}

func splitInstructionSections(rendered string) (string, string) {
	text := strings.TrimSpace(rendered)
	if strings.HasPrefix(text, "System:") {
		text = strings.TrimSpace(strings.TrimPrefix(text, "System:"))
	}
	idx := strings.Index(text, "\nUser:")
	if idx < 0 {
		if strings.HasPrefix(text, "User:") {
			return "", strings.TrimSpace(strings.TrimPrefix(text, "User:"))
		}
		return text, ""
	}
	systemPart := strings.TrimSpace(text[:idx])
	userPart := strings.TrimSpace(strings.TrimPrefix(text[idx+1:], "User:"))
	return systemPart, userPart
}

func isTruthy(value any) bool {
	if value == nil {
		return false
	}
	switch v := value.(type) {
	case bool:
		return v
	case string:
		return strings.TrimSpace(v) != ""
	case int:
		return v != 0
	case int64:
		return v != 0
	case float64:
		return v != 0
	case []string:
		return len(v) > 0
	case []any:
		return len(v) > 0
	default:
		return strings.TrimSpace(fmt.Sprint(v)) != ""
	}
}
