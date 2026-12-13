package shape

import "strings"

const ChannelWeb = "web"

type Shaper interface {
	Shape(parts []string) []string
}

func For(channel string) Shaper {
	switch channel {
	case ChannelDiscord:
		return Discord{}
	case ChannelDocument:
		return Document{}
	default:
		return Web{}
	}
}

type Web struct{}

func (Web) Shape(parts []string) []string {
	joined := strings.TrimSpace(strings.Join(parts, ""))
	if joined == "" {
		return parts
	}
	return []string{joined}
}
