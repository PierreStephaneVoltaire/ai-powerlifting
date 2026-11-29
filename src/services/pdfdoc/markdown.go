package pdfdoc

import (
	"regexp"
	"strings"
)

var (
	mdLinkPattern       = regexp.MustCompile(`\[([^\]]+)\]\([^)]+\)`)
	mdBoldPattern       = regexp.MustCompile(`\*\*([^*]+)\*\*`)
	mdUnderBoldPattern  = regexp.MustCompile(`__([^_]+)__`)
	mdItalicPattern     = regexp.MustCompile(`\*([^*\n]+)\*`)
	mdCodeSpanPattern   = regexp.MustCompile("`([^`]+)`")
	mdOrderedListPrefix = regexp.MustCompile(`^(\d+)\.\s+(.*)$`)
	mdRuleLine          = regexp.MustCompile(`^(\s*[-*_]\s*){3,}$`)
	mdTableSepCell      = regexp.MustCompile(`^:?-{2,}:?$`)
)

func RenderMarkdown(title, subtitle, content string) ([]byte, error) {
	doc := NewDocument(title)
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")

	index := 0
	bannerTitle := strings.TrimSpace(title)
	var bannerMeta []string
	if strings.TrimSpace(subtitle) != "" {
		bannerMeta = append(bannerMeta, strings.TrimSpace(subtitle))
	}
	for index < len(lines) && strings.TrimSpace(lines[index]) == "" {
		index++
	}
	if index < len(lines) && strings.HasPrefix(lines[index], "# ") {
		heading := cleanInlineMarkdown(strings.TrimSpace(strings.TrimPrefix(lines[index], "# ")))
		if heading != "" {
			bannerTitle = heading
		}
		index++
		for index < len(lines) {
			trimmed := strings.TrimSpace(lines[index])
			if trimmed == "" {
				index++
				continue
			}
			if isBannerMetaLine(trimmed) && len(bannerMeta) < 4 {
				bannerMeta = append(bannerMeta, cleanInlineMarkdown(trimmed))
				index++
				continue
			}
			break
		}
	}
	doc.Banner(bannerTitle, bannerMeta...)

	for index < len(lines) {
		raw := lines[index]
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			index++
			continue
		}
		if strings.HasPrefix(trimmed, "```") {
			index++
			var codeLines []string
			for index < len(lines) && !strings.HasPrefix(strings.TrimSpace(lines[index]), "```") {
				codeLines = append(codeLines, lines[index])
				index++
			}
			if index < len(lines) {
				index++
			}
			doc.CodeBlock(codeLines)
			continue
		}
		if level, headingText, ok := parseHeading(trimmed); ok {
			doc.Heading(level, cleanInlineMarkdown(headingText))
			index++
			continue
		}
		if mdRuleLine.MatchString(trimmed) {
			doc.Rule()
			index++
			continue
		}
		if index+1 < len(lines) && isTableHeader(trimmed, strings.TrimSpace(lines[index+1])) {
			headers := splitTableRow(trimmed)
			index += 2
			var rows [][]string
			for index < len(lines) {
				rowLine := strings.TrimSpace(lines[index])
				if rowLine == "" || !strings.Contains(rowLine, "|") {
					break
				}
				rows = append(rows, splitTableRow(rowLine))
				index++
			}
			doc.Table(headers, rows)
			continue
		}
		if strings.HasPrefix(trimmed, ">") {
			var quoteParts []string
			for index < len(lines) && strings.HasPrefix(strings.TrimSpace(lines[index]), ">") {
				part := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(lines[index]), ">"))
				if part != "" {
					quoteParts = append(quoteParts, cleanInlineMarkdown(part))
				}
				index++
			}
			doc.Callout(strings.Join(quoteParts, " "))
			continue
		}
		if marker, body, indent, ok := parseListItem(raw); ok {
			doc.Bullet(marker, cleanInlineMarkdown(body), indent)
			index++
			continue
		}
		var para []string
		for index < len(lines) {
			candidate := strings.TrimSpace(lines[index])
			if candidate == "" ||
				strings.HasPrefix(candidate, "```") ||
				strings.HasPrefix(candidate, ">") ||
				mdRuleLine.MatchString(candidate) {
				break
			}
			if _, _, ok := parseHeading(candidate); ok {
				break
			}
			if _, _, _, ok := parseListItem(lines[index]); ok {
				break
			}
			if index+1 < len(lines) && isTableHeader(candidate, strings.TrimSpace(lines[index+1])) {
				break
			}
			para = append(para, cleanInlineMarkdown(candidate))
			index++
		}
		if len(para) > 0 {
			doc.Paragraph(strings.Join(para, " "))
		}
	}
	return doc.Bytes()
}

func isBannerMetaLine(line string) bool {
	if strings.HasPrefix(line, "#") || strings.HasPrefix(line, "|") || strings.HasPrefix(line, "-") || strings.HasPrefix(line, "*") || strings.HasPrefix(line, ">") {
		return false
	}
	if len(line) > 160 {
		return false
	}
	return strings.Contains(line, ":")
}

func parseHeading(line string) (int, string, bool) {
	level := 0
	for level < len(line) && line[level] == '#' {
		level++
	}
	if level == 0 || level > 6 || level >= len(line) || line[level] != ' ' {
		return 0, "", false
	}
	return level, strings.TrimSpace(line[level+1:]), true
}

func parseListItem(raw string) (string, string, int, bool) {
	leading := 0
	for leading < len(raw) && raw[leading] == ' ' {
		leading++
	}
	trimmed := strings.TrimSpace(raw)
	indent := leading / 2
	if strings.HasPrefix(trimmed, "- ") || strings.HasPrefix(trimmed, "* ") {
		return "\u2022", strings.TrimSpace(trimmed[2:]), indent, true
	}
	if match := mdOrderedListPrefix.FindStringSubmatch(trimmed); len(match) == 3 {
		return match[1] + ".", strings.TrimSpace(match[2]), indent, true
	}
	return "", "", 0, false
}

func isTableHeader(headerLine, sepLine string) bool {
	if !strings.Contains(headerLine, "|") || !strings.Contains(sepLine, "|") {
		return false
	}
	cells := splitRawCells(sepLine)
	if len(cells) == 0 {
		return false
	}
	for _, cell := range cells {
		if !mdTableSepCell.MatchString(strings.TrimSpace(cell)) {
			return false
		}
	}
	return true
}

func splitTableRow(line string) []string {
	cells := splitRawCells(line)
	out := make([]string, len(cells))
	for i, cell := range cells {
		cleaned := strings.ReplaceAll(cell, "<br>", "\n")
		cleaned = strings.ReplaceAll(cleaned, "<br/>", "\n")
		cleaned = strings.ReplaceAll(cleaned, "<br />", "\n")
		out[i] = cleanInlineMarkdown(strings.TrimSpace(cleaned))
	}
	return out
}

func splitRawCells(line string) []string {
	trimmed := strings.TrimSpace(line)
	trimmed = strings.TrimPrefix(trimmed, "|")
	trimmed = strings.TrimSuffix(trimmed, "|")
	var cells []string
	var cur strings.Builder
	escaped := false
	for i := 0; i < len(trimmed); i++ {
		ch := trimmed[i]
		if escaped {
			cur.WriteByte(ch)
			escaped = false
			continue
		}
		if ch == '\\' && i+1 < len(trimmed) && trimmed[i+1] == '|' {
			escaped = true
			continue
		}
		if ch == '|' {
			cells = append(cells, cur.String())
			cur.Reset()
			continue
		}
		cur.WriteByte(ch)
	}
	cells = append(cells, cur.String())
	return cells
}

func cleanInlineMarkdown(text string) string {
	result := mdLinkPattern.ReplaceAllString(text, "$1")
	result = mdBoldPattern.ReplaceAllString(result, "$1")
	result = mdUnderBoldPattern.ReplaceAllString(result, "$1")
	result = mdCodeSpanPattern.ReplaceAllString(result, "$1")
	result = mdItalicPattern.ReplaceAllString(result, "$1")
	return result
}
