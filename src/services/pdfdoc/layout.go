package pdfdoc

import (
	"fmt"
	"math"
	"strings"
)

const (
	landscapeWidth  = 792.0
	landscapeHeight = 612.0
	marginX         = 36.0
	marginTop       = 36.0
	marginBottom    = 44.0
)

type Document struct {
	title   string
	pageW   float64
	pageH   float64
	usableW float64
	pages   []*pageBuffer
	current *pageBuffer
	cursorY float64
}

func NewDocument(title string) *Document {
	doc := &Document{
		title:   strings.TrimSpace(title),
		pageW:   landscapeWidth,
		pageH:   landscapeHeight,
		usableW: landscapeWidth - 2*marginX,
	}
	doc.newPage()
	return doc
}

func (d *Document) newPage() {
	page := &pageBuffer{}
	d.pages = append(d.pages, page)
	d.current = page
	d.cursorY = d.pageH - marginTop
}

func (d *Document) ensureSpace(needed float64) {
	if d.cursorY-needed < marginBottom {
		d.newPage()
	}
}

func (d *Document) Banner(title string, metaLines ...string) {
	if strings.TrimSpace(title) != "" {
		d.title = strings.TrimSpace(title)
	}
	titleLines := wrapParagraph(FontBold, 16, d.title, d.usableW-28)
	var cleanMeta []string
	for _, line := range metaLines {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			cleanMeta = append(cleanMeta, wrapParagraph(FontRegular, 8.5, trimmed, d.usableW-28)...)
		}
	}
	height := 16.0 + float64(len(titleLines))*20.0 + float64(len(cleanMeta))*12.0
	if len(cleanMeta) > 0 {
		height += 4.0
	}
	d.ensureSpace(height + 10)
	bottomY := d.cursorY - height
	d.current.fillRect(marginX, bottomY, d.usableW, height, colorBannerBg)
	d.current.fillRect(marginX, bottomY, 4.5, height, colorAccent)

	y := d.cursorY - 22.0
	for _, line := range titleLines {
		d.current.text(marginX+14, y, FontBold, 16, colorWhite, line)
		y -= 20.0
	}
	if len(cleanMeta) > 0 {
		y -= 2.0
		for _, line := range cleanMeta {
			d.current.text(marginX+14, y, FontRegular, 8.5, rgb{0.796, 0.835, 0.882}, line)
			y -= 12.0
		}
	}
	d.cursorY = bottomY - 14.0
}

func (d *Document) Heading(level int, text string) {
	cleaned := strings.TrimSpace(text)
	if cleaned == "" {
		return
	}
	switch {
	case level <= 2:
		lines := wrapParagraph(FontBold, 12.5, cleaned, d.usableW-12)
		needed := float64(len(lines))*15.5 + 34.0
		d.ensureSpace(needed)
		d.cursorY -= 6.0
		topY := d.cursorY
		d.current.fillRect(marginX, topY-float64(len(lines))*15.5-2.0, 3.0, float64(len(lines))*15.5+2.0, colorAccent)
		y := topY - 11.5
		for _, line := range lines {
			d.current.text(marginX+9, y, FontBold, 12.5, colorHeading, line)
			y -= 15.5
		}
		ruleY := topY - float64(len(lines))*15.5 - 4.0
		d.current.line(marginX, ruleY, marginX+d.usableW, ruleY, 0.6, colorRule)
		d.cursorY = ruleY - 8.0
	case level == 3:
		lines := wrapParagraph(FontBold, 10.5, cleaned, d.usableW)
		d.ensureSpace(float64(len(lines))*13.5 + 24.0)
		d.cursorY -= 4.0
		y := d.cursorY - 10.0
		for _, line := range lines {
			d.current.text(marginX, y, FontBold, 10.5, colorSubheading, line)
			y -= 13.5
		}
		d.cursorY = y - 2.0
	default:
		lines := wrapParagraph(FontBold, 9.5, cleaned, d.usableW)
		d.ensureSpace(float64(len(lines))*12.5 + 18.0)
		d.cursorY -= 3.0
		y := d.cursorY - 9.0
		for _, line := range lines {
			d.current.text(marginX, y, FontBold, 9.5, colorMuted, line)
			y -= 12.5
		}
		d.cursorY = y - 2.0
	}
}

func (d *Document) Paragraph(text string) {
	cleaned := strings.TrimSpace(text)
	if cleaned == "" {
		return
	}
	lines := wrapParagraph(FontRegular, 9.0, cleaned, d.usableW)
	lineH := 12.5
	for _, line := range lines {
		d.ensureSpace(lineH)
		d.current.text(marginX, d.cursorY-9.0, FontRegular, 9.0, colorBody, line)
		d.cursorY -= lineH
	}
	d.cursorY -= 4.5
}

func (d *Document) Bullet(marker, text string, indentLevel int) {
	cleaned := strings.TrimSpace(text)
	if cleaned == "" {
		return
	}
	indent := float64(indentLevel) * 12.0
	bulletX := marginX + 6.0 + indent
	textX := bulletX + 11.0
	maxW := d.usableW - (textX - marginX)
	if maxW < 80 {
		textX = marginX + 18.0
		maxW = d.usableW - 18.0
	}
	lines := wrapParagraph(FontRegular, 9.0, cleaned, maxW)
	lineH := 12.2
	for i, line := range lines {
		d.ensureSpace(lineH)
		if i == 0 {
			d.current.text(bulletX, d.cursorY-9.0, FontBold, 9.0, colorAccent, marker)
		}
		d.current.text(textX, d.cursorY-9.0, FontRegular, 9.0, colorBody, line)
		d.cursorY -= lineH
	}
	d.cursorY -= 2.5
}

func (d *Document) Callout(text string) {
	cleaned := strings.TrimSpace(text)
	if cleaned == "" {
		return
	}
	lines := wrapParagraph(FontRegular, 8.8, cleaned, d.usableW-20)
	lineH := 12.0
	boxH := float64(len(lines))*lineH + 10.0
	if boxH > d.pageH-marginTop-marginBottom-20 {
		d.Paragraph(cleaned)
		return
	}
	d.ensureSpace(boxH + 6)
	bottomY := d.cursorY - boxH
	d.current.fillRect(marginX, bottomY, d.usableW, boxH, colorCalloutBg)
	d.current.fillRect(marginX, bottomY, 3.0, boxH, colorMuted)
	y := d.cursorY - 13.0
	for _, line := range lines {
		d.current.text(marginX+10, y, FontRegular, 8.8, colorSubheading, line)
		y -= lineH
	}
	d.cursorY = bottomY - 6.0
}

func (d *Document) CodeBlock(lines []string) {
	if len(lines) == 0 {
		return
	}
	var wrapped []string
	for _, line := range lines {
		wrapped = append(wrapped, wrapParagraph(FontMono, 7.8, line, d.usableW-16)...)
	}
	lineH := 10.5
	for len(wrapped) > 0 {
		avail := d.cursorY - marginBottom - 14.0
		maxLines := int(avail / lineH)
		if maxLines < 2 {
			d.newPage()
			avail = d.cursorY - marginBottom - 14.0
			maxLines = int(avail / lineH)
		}
		if maxLines < 1 {
			maxLines = 1
		}
		chunkLen := min(len(wrapped), maxLines)
		chunk := wrapped[:chunkLen]
		wrapped = wrapped[chunkLen:]
		boxH := float64(len(chunk))*lineH + 8.0
		bottomY := d.cursorY - boxH
		d.current.fillRect(marginX, bottomY, d.usableW, boxH, colorCodeBg)
		d.current.strokeRect(marginX, bottomY, d.usableW, boxH, 0.5, colorBorder)
		y := d.cursorY - 11.5
		for _, line := range chunk {
			d.current.text(marginX+8, y, FontMono, 7.8, colorBody, line)
			y -= lineH
		}
		d.cursorY = bottomY - 6.0
	}
}

func (d *Document) Rule() {
	d.ensureSpace(12)
	y := d.cursorY - 5.0
	d.current.line(marginX, y, marginX+d.usableW, y, 0.6, colorRule)
	d.cursorY -= 12.0
}

func (d *Document) Table(headers []string, rows [][]string) {
	colCount := len(headers)
	for _, row := range rows {
		if len(row) > colCount {
			colCount = len(row)
		}
	}
	if colCount == 0 {
		return
	}
	normHeader := normalizeRow(headers, colCount)
	normRows := make([][]string, len(rows))
	for i, row := range rows {
		normRows[i] = normalizeRow(row, colCount)
	}

	fontSize := 8.0
	headerSize := 8.2
	lineH := 10.4
	padX := 4.0
	padY := 3.5
	if colCount >= 10 {
		fontSize = 7.0
		headerSize = 7.2
		lineH = 9.2
		padX = 3.0
		padY = 2.8
	} else if colCount >= 7 {
		fontSize = 7.5
		headerSize = 7.7
		lineH = 9.8
		padX = 3.5
		padY = 3.0
	}

	widths := computeColumnWidths(d.usableW, colCount, normHeader, normRows)
	headerLines, headerH := layoutTableRow(FontBold, headerSize, lineH, padX, padY, normHeader, widths)

	drawHeader := func() {
		bottomY := d.cursorY - headerH
		d.current.fillRect(marginX, bottomY, d.usableW, headerH, colorTableHead)
		x := marginX
		for col := 0; col < colCount; col++ {
			y := d.cursorY - padY - headerSize + 1.0
			for _, line := range headerLines[col] {
				d.current.text(x+padX, y, FontBold, headerSize, colorWhite, line)
				y -= lineH
			}
			if col > 0 {
				d.current.line(x, bottomY, x, d.cursorY, 0.35, rgb{0.278, 0.333, 0.412})
			}
			x += widths[col]
		}
		d.cursorY = bottomY
	}

	d.ensureSpace(headerH + 22.0)
	drawHeader()

	maxRowBodyH := d.pageH - marginTop - marginBottom - headerH - 8.0
	if maxRowBodyH < 40 {
		maxRowBodyH = 40
	}

	for rowIdx, row := range normRows {
		cellLines, rowH := layoutTableRow(FontRegular, fontSize, lineH, padX, padY, row, widths)
		if rowH > maxRowBodyH {
			maxLines := max(1, int((maxRowBodyH-2*padY)/lineH))
			for col := range cellLines {
				if len(cellLines[col]) > maxLines {
					cellLines[col] = append(cellLines[col][:maxLines-1], cellLines[col][maxLines-1]+" ...")
				}
			}
			rowH = float64(maxLines)*lineH + 2*padY
		}
		if d.cursorY-rowH < marginBottom {
			d.newPage()
			drawHeader()
		}
		bottomY := d.cursorY - rowH
		if rowIdx%2 == 1 {
			d.current.fillRect(marginX, bottomY, d.usableW, rowH, colorRowAlt)
		}
		d.current.strokeRect(marginX, bottomY, d.usableW, rowH, 0.35, colorBorder)
		x := marginX
		for col := 0; col < colCount; col++ {
			if col > 0 {
				d.current.line(x, bottomY, x, d.cursorY, 0.35, colorBorder)
			}
			y := d.cursorY - padY - fontSize + 1.0
			for _, line := range cellLines[col] {
				d.current.text(x+padX, y, FontRegular, fontSize, colorBody, line)
				y -= lineH
			}
			x += widths[col]
		}
		d.cursorY = bottomY
	}
	d.cursorY -= 10.0
}

func normalizeRow(row []string, count int) []string {
	out := make([]string, count)
	for i := 0; i < count && i < len(row); i++ {
		out[i] = strings.TrimSpace(row[i])
	}
	return out
}

func computeColumnWidths(totalW float64, colCount int, header []string, rows [][]string) []float64 {
	if colCount == 1 {
		return []float64{totalW}
	}
	if colCount == 2 {
		keyLen := len([]rune(header[0]))
		valLen := len([]rune(header[1]))
		for i := 0; i < len(rows) && i < 60; i++ {
			if l := len([]rune(rows[i][0])); l > keyLen {
				keyLen = l
			}
			if l := len([]rune(rows[i][1])); l > valLen {
				valLen = l
			}
		}
		if keyLen <= 32 && valLen >= keyLen {
			left := math.Max(130.0, math.Min(230.0, float64(keyLen)*5.8+24.0))
			return []float64{left, totalW - left}
		}
	}
	scores := make([]float64, colCount)
	for col := 0; col < colCount; col++ {
		hScore := float64(len([]rune(header[col]))) + 2.0
		var sum float64
		var count float64
		maxLen := hScore
		limit := min(len(rows), 80)
		for i := 0; i < limit; i++ {
			l := float64(len([]rune(rows[i][col])))
			sum += math.Min(l, 80.0)
			count++
			if l > maxLen {
				maxLen = math.Min(l, 90.0)
			}
		}
		avg := hScore
		if count > 0 {
			avg = math.Max(hScore, sum/count)
		}
		scores[col] = math.Max(6.0, 0.65*avg+0.35*maxLen)
	}
	minW := math.Min(42.0, totalW/float64(colCount)*0.65)
	maxW := totalW * 0.48
	if colCount <= 3 {
		maxW = totalW * 0.65
	}
	totalScore := 0.0
	for _, s := range scores {
		totalScore += s
	}
	widths := make([]float64, colCount)
	sumW := 0.0
	for col := 0; col < colCount; col++ {
		w := totalW * scores[col] / totalScore
		w = math.Max(minW, math.Min(maxW, w))
		widths[col] = w
		sumW += w
	}
	scale := totalW / sumW
	for col := range widths {
		widths[col] *= scale
	}
	return widths
}

func layoutTableRow(font FontName, size, lineH, padX, padY float64, cells []string, widths []float64) ([][]string, float64) {
	wrapped := make([][]string, len(cells))
	maxLines := 1
	for col, cell := range cells {
		lines := wrapParagraph(font, size, cell, widths[col]-2*padX)
		if len(lines) > maxLines {
			maxLines = len(lines)
		}
		wrapped[col] = lines
	}
	return wrapped, float64(maxLines)*lineH + 2*padY
}

func (d *Document) Bytes() ([]byte, error) {
	total := len(d.pages)
	footerTitle := d.title
	if footerTitle == "" {
		footerTitle = "NoLift Analytics Export"
	}
	for idx, page := range d.pages {
		page.line(marginX, 30.0, d.pageW-marginX, 30.0, 0.5, colorRule)
		page.text(marginX, 18.0, FontRegular, 7.5, colorMuted, footerTitle)
		label := fmt.Sprintf("Page %d of %d", idx+1, total)
		labelW := measureText(FontRegular, 7.5, label)
		page.text(d.pageW-marginX-labelW, 18.0, FontRegular, 7.5, colorMuted, label)
	}
	return serializePDF(footerTitle, d.pageW, d.pageH, d.pages)
}
