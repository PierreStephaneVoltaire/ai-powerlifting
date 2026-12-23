package markdown

import "strings"

func formatLastMeal(raw any) string {
	switch strings.TrimSpace(str(raw)) {
	case "within_4h":
		return "within 4h"
	case "4_to_8h":
		return "4–8h ago"
	case "8_to_12h":
		return "8–12h ago"
	case "12_to_24h":
		return "12–24h ago"
	case "none":
		return "none (no full meal in 24h)"
	default:
		return ""
	}
}
