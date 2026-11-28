package pdfdoc

import (
	"fmt"
	"strings"
	"unicode"
)

type FontName string

const (
	FontRegular FontName = "F1"
	FontBold    FontName = "F2"
	FontMono    FontName = "F3"
)

var helveticaWidths = map[byte]int{
	32: 278, 33: 278, 34: 355, 35: 556, 36: 556, 37: 889, 38: 667, 39: 191,
	40: 333, 41: 333, 42: 389, 43: 584, 44: 278, 45: 333, 46: 278, 47: 278,
	48: 556, 49: 556, 50: 556, 51: 556, 52: 556, 53: 556, 54: 556, 55: 556,
	56: 556, 57: 556, 58: 278, 59: 278, 60: 584, 61: 584, 62: 584, 63: 556,
	64: 1015, 65: 667, 66: 667, 67: 722, 68: 722, 69: 667, 70: 611, 71: 778,
	72: 722, 73: 278, 74: 500, 75: 667, 76: 556, 77: 833, 78: 722, 79: 778,
	80: 667, 81: 778, 82: 722, 83: 667, 84: 611, 85: 722, 86: 667, 87: 944,
	88: 667, 89: 667, 90: 611, 91: 278, 92: 278, 93: 278, 94: 469, 95: 556,
	96: 333, 97: 556, 98: 556, 99: 500, 100: 556, 101: 556, 102: 278, 103: 556,
	104: 556, 105: 222, 106: 222, 107: 500, 108: 222, 109: 833, 110: 556, 111: 556,
	112: 556, 113: 556, 114: 333, 115: 500, 116: 278, 117: 556, 118: 500, 119: 722,
	120: 500, 121: 500, 122: 500, 123: 334, 124: 260, 125: 334, 126: 584,
	0x95: 350, 0x96: 556, 0x97: 1000, 0xB0: 400, 0xB1: 549, 0xB7: 278, 0xD7: 584,
}

var helveticaBoldWidths = map[byte]int{
	32: 278, 33: 333, 34: 474, 35: 556, 36: 556, 37: 889, 38: 722, 39: 238,
	40: 333, 41: 333, 42: 389, 43: 584, 44: 278, 45: 333, 46: 278, 47: 278,
	48: 556, 49: 556, 50: 556, 51: 556, 52: 556, 53: 556, 54: 556, 55: 556,
	56: 556, 57: 556, 58: 333, 59: 333, 60: 584, 61: 584, 62: 584, 63: 611,
	64: 975, 65: 722, 66: 722, 67: 722, 68: 722, 69: 667, 70: 611, 71: 778,
	72: 722, 73: 278, 74: 556, 75: 722, 76: 611, 77: 833, 78: 722, 79: 778,
	80: 667, 81: 778, 82: 722, 83: 667, 84: 611, 85: 722, 86: 667, 87: 944,
	88: 667, 89: 667, 90: 611, 91: 333, 92: 278, 93: 333, 94: 584, 95: 556,
	96: 333, 97: 556, 98: 611, 99: 556, 100: 611, 101: 556, 102: 333, 103: 611,
	104: 611, 105: 278, 106: 278, 107: 556, 108: 278, 109: 889, 110: 611, 111: 611,
	112: 611, 113: 611, 114: 389, 115: 556, 116: 333, 117: 611, 118: 556, 119: 778,
	120: 556, 121: 556, 122: 500, 123: 389, 124: 280, 125: 389, 126: 584,
	0x95: 350, 0x96: 556, 0x97: 1000, 0xB0: 400, 0xB1: 549, 0xB7: 278, 0xD7: 584,
}

var unicodeReplacements = map[rune]string{
	'\u2018': "'",
	'\u2019': "'",
	'\u201C': "\"",
	'\u201D': "\"",
	'\u2026': "...",
	'\u2192': "->",
	'\u2190': "<-",
	'\u2194': "<->",
	'\u2191': "^",
	'\u2193': "v",
	'\u2264': "<=",
	'\u2265': ">=",
	'\u2248': "~=",
	'\u2260': "!=",
	'\u03C4': "tau",
	'\u0394': "delta",
	'\u03B4': "delta",
	'\u03C3': "sigma",
	'\u03BB': "lambda",
	'\u03C1': "rho",
	'\u2713': "OK",
	'\u2714': "OK",
	'\u2717': "X",
	'\u2718': "X",
	'\u2212': "-",
	'\u00A0': " ",
	'\u2009': " ",
	'\u202F': " ",
	'\t':     "    ",
}

func encodeWinAnsi(text string) []byte {
	out := make([]byte, 0, len(text))
	for _, r := range text {
		if r == '\r' || r == '\n' {
			out = append(out, ' ')
			continue
		}
		if replacement, ok := unicodeReplacements[r]; ok {
			out = append(out, replacement...)
			continue
		}
		switch r {
		case '\u2022':
			out = append(out, 0x95)
		case '\u2013':
			out = append(out, 0x96)
		case '\u2014':
			out = append(out, 0x97)
		case '\u20AC':
			out = append(out, 0x80)
		default:
			if r >= 0x20 && r <= 0x7E {
				out = append(out, byte(r))
			} else if r >= 0xA0 && r <= 0xFF {
				out = append(out, byte(r))
			} else if unicode.IsSpace(r) {
				out = append(out, ' ')
			} else if r > 0xFF {
				out = append(out, '?')
			}
		}
	}
	return out
}

func escapePDFBytes(raw []byte) string {
	var b strings.Builder
	b.Grow(len(raw) + 8)
	b.WriteByte('(')
	for _, c := range raw {
		switch {
		case c == '\\' || c == '(' || c == ')':
			b.WriteByte('\\')
			b.WriteByte(c)
		case c >= 0x20 && c <= 0x7E:
			b.WriteByte(c)
		default:
			fmt.Fprintf(&b, "\\%03o", c)
		}
	}
	b.WriteByte(')')
	return b.String()
}

func escapePDFText(text string) string {
	return escapePDFBytes(encodeWinAnsi(text))
}

func byteWidth(font FontName, c byte) int {
	if font == FontMono {
		return 600
	}
	table := helveticaWidths
	if font == FontBold {
		table = helveticaBoldWidths
	}
	if w, ok := table[c]; ok {
		return w
	}
	if c >= 0xC0 {
		return 556
	}
	return 556
}

func measureText(font FontName, size float64, text string) float64 {
	raw := encodeWinAnsi(text)
	total := 0
	for _, c := range raw {
		total += byteWidth(font, c)
	}
	return float64(total) * size / 1000.0
}

func wrapParagraph(font FontName, size float64, text string, maxWidth float64) []string {
	if maxWidth <= 12 {
		maxWidth = 12
	}
	normalized := strings.ReplaceAll(text, "\r\n", "\n")
	rawLines := strings.Split(normalized, "\n")
	var result []string
	for _, rawLine := range rawLines {
		trimmed := strings.TrimRight(rawLine, " \t")
		if trimmed == "" {
			result = append(result, "")
			continue
		}
		words := strings.Fields(trimmed)
		if len(words) == 0 {
			result = append(result, "")
			continue
		}
		current := ""
		for _, word := range words {
			if measureText(font, size, word) > maxWidth {
				if current != "" {
					result = append(result, current)
					current = ""
				}
				chunks := breakLongToken(font, size, word, maxWidth)
				if len(chunks) > 1 {
					result = append(result, chunks[:len(chunks)-1]...)
				}
				if len(chunks) > 0 {
					current = chunks[len(chunks)-1]
				}
				continue
			}
			candidate := word
			if current != "" {
				candidate = current + " " + word
			}
			if measureText(font, size, candidate) <= maxWidth {
				current = candidate
			} else {
				if current != "" {
					result = append(result, current)
				}
				current = word
			}
		}
		if current != "" {
			result = append(result, current)
		}
	}
	if len(result) == 0 {
		return []string{""}
	}
	return result
}

func breakLongToken(font FontName, size float64, token string, maxWidth float64) []string {
	runes := []rune(token)
	var chunks []string
	start := 0
	for start < len(runes) {
		end := start + 1
		for end < len(runes) {
			candidate := string(runes[start : end+1])
			if measureText(font, size, candidate) > maxWidth {
				break
			}
			end++
		}
		chunks = append(chunks, string(runes[start:end]))
		start = end
	}
	return chunks
}
