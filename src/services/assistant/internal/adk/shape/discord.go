package shape

import "strings"

const (
	ChannelDiscord = "discord"
	discordLimit   = 2000
)

type Discord struct{}

func (Discord) Shape(parts []string) []string {
	joined := strings.TrimSpace(strings.Join(parts, ""))
	if joined == "" {
		return parts
	}
	return split(joined, discordLimit)
}

func split(text string, limit int) []string {
	if len(text) <= limit {
		return []string{text}
	}
	var chunks []string
	for len(text) > limit {
		cut := strings.LastIndex(text[:limit], "\n")
		if cut <= 0 {
			cut = strings.LastIndex(text[:limit], " ")
		}
		if cut <= 0 {
			cut = limit
		}
		chunks = append(chunks, strings.TrimSpace(text[:cut]))
		text = strings.TrimSpace(text[cut:])
	}
	if text != "" {
		chunks = append(chunks, text)
	}
	return chunks
}
