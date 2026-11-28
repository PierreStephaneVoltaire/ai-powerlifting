package render

import (
	"fmt"
	"strings"
	"time"

	"powerlifting/analytics-export/internal/pdfdoc"
)

const PDFType = "application/pdf"

func renderTablesPDF(title string, metaLines []string, tables []Table) ([]byte, error) {
	doc := pdfdoc.NewDocument(title)
	doc.Banner(title, metaLines...)
	for _, table := range tables {
		if len(table.Rows) == 0 {
			continue
		}
		doc.Heading(2, table.Title)
		headers := rowStrings(table.Rows[0])
		body := make([][]string, 0, max(0, len(table.Rows)-1))
		for _, row := range table.Rows[1:] {
			body = append(body, rowStrings(row))
		}
		doc.Table(headers, body)
	}
	return doc.Bytes()
}

func rowStrings(row Row) []string {
	cells := make([]string, len(row))
	for index, cell := range row {
		cells[index] = strings.TrimSpace(compact(cell))
	}
	return cells
}

func BlockPDF(bundle map[string]any, now time.Time) ([]byte, error) {
	b := newBlock(bundle)
	label := firstText(b.meta["label"], b.meta["block"], b.meta["blockKey"])
	title := "Block Analysis"
	if label != "" {
		title = label + " — Block Analysis"
	}
	metaLines := []string{
		"Generated: " + now.UTC().Format(timestampLayout),
	}
	if generatedAt := text(bundle["generatedAt"]); generatedAt != "" {
		metaLines = append(metaLines, "Cached analysis generated: "+generatedAt)
	}
	if start, end := compact(b.meta["startDate"]), compact(b.meta["endDate"]); start != "" || end != "" {
		metaLines = append(metaLines, fmt.Sprintf("Block window: %s to %s", start, end))
	}
	return renderTablesPDF(title, metaLines, b.tables())
}

func (l Lifetime) PDF() ([]byte, error) {
	title := "Lifetime Analysis"
	if l.Athlete != "" {
		title = "Lifetime Analysis — " + l.Athlete
	}
	metaLines := []string{}
	if l.GeneratedAt != "" {
		metaLines = append(metaLines, "Generated: "+l.GeneratedAt)
	}
	if len(l.BlockKeys) > 0 {
		metaLines = append(metaLines, fmt.Sprintf("Blocks analyzed: %d (%s)", len(l.BlockKeys), strings.Join(l.BlockKeys, ", ")))
	}
	return renderTablesPDF(title, metaLines, l.tables())
}

func MarkdownPDF(title, subtitle, content string) ([]byte, error) {
	return pdfdoc.RenderMarkdown(title, subtitle, content)
}
