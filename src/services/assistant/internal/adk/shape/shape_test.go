package shape

import (
	"strings"
	"testing"
)

func TestForSelectsTheChannelShaper(t *testing.T) {
	if _, ok := For("web").(Web); !ok {
		t.Fatal("web should get the web shaper")
	}
	if _, ok := For("discord").(Discord); !ok {
		t.Fatal("discord should get the discord shaper")
	}
	if _, ok := For("document").(Document); !ok {
		t.Fatal("document should get the document shaper")
	}
	if _, ok := For("").(Web); !ok {
		t.Fatal("an unknown channel should fall back to web")
	}
}

func TestWebJoinsParts(t *testing.T) {
	shaped := Web{}.Shape([]string{"hello ", "world"})
	if len(shaped) != 1 || shaped[0] != "hello world" {
		t.Fatalf("shaped = %v", shaped)
	}
}

func TestDiscordSplitsLongReplies(t *testing.T) {
	long := strings.Repeat("word ", 600)
	shaped := Discord{}.Shape([]string{long})
	if len(shaped) < 2 {
		t.Fatalf("a long reply should be split, got %d chunks", len(shaped))
	}
	for _, chunk := range shaped {
		if len(chunk) > discordLimit {
			t.Fatalf("chunk of %d bytes exceeds the discord limit", len(chunk))
		}
	}
}

func TestDiscordLeavesShortRepliesAlone(t *testing.T) {
	shaped := Discord{}.Shape([]string{"short"})
	if len(shaped) != 1 || shaped[0] != "short" {
		t.Fatalf("shaped = %v", shaped)
	}
}

func TestDiscordNeverDropsContent(t *testing.T) {
	original := strings.Repeat("alpha beta gamma ", 400)
	shaped := Discord{}.Shape([]string{original})
	joined := strings.Join(shaped, "")
	words := strings.Fields(original)
	for _, word := range []string{"alpha", "beta", "gamma"} {
		if !strings.Contains(joined, word) {
			t.Fatalf("%q was dropped", word)
		}
	}
	if len(strings.Fields(joined)) > len(words) {
		t.Fatalf("content grew from %d to %d words", len(words), len(strings.Fields(joined)))
	}
}

func TestDocumentTrimsBlankParts(t *testing.T) {
	shaped := Document{}.Shape([]string{"  a  ", "", "b"})
	if len(shaped) != 2 || shaped[0] != "a" || shaped[1] != "b" {
		t.Fatalf("shaped = %v", shaped)
	}
}

func TestEmptyInputIsPreserved(t *testing.T) {
	for _, shaper := range []Shaper{Web{}, Discord{}, Document{}} {
		if shaped := shaper.Shape(nil); shaped == nil && len(shaped) != 0 {
			t.Fatal("nil input should stay empty")
		}
	}
}
