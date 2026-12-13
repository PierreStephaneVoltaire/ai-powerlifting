package shape

import "strings"

const ChannelDocument = "document"

type Document struct{}

func (Document) Shape(parts []string) []string {
	kept := make([]string, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed == "" {
			continue
		}
		kept = append(kept, trimmed)
	}
	if len(kept) == 0 {
		return parts
	}
	return kept
}
