package pdfdoc

import (
	"bytes"
	"compress/zlib"
	"fmt"
)

type rgb struct {
	r, g, b float64
}

var (
	colorBannerBg   = rgb{0.059, 0.090, 0.165}
	colorAccent     = rgb{0.231, 0.510, 0.965}
	colorHeading    = rgb{0.059, 0.090, 0.165}
	colorSubheading = rgb{0.118, 0.161, 0.231}
	colorBody       = rgb{0.145, 0.173, 0.220}
	colorMuted      = rgb{0.392, 0.455, 0.545}
	colorWhite      = rgb{1.0, 1.0, 1.0}
	colorTableHead  = rgb{0.118, 0.161, 0.231}
	colorRowAlt     = rgb{0.973, 0.980, 0.988}
	colorCalloutBg  = rgb{0.945, 0.961, 0.976}
	colorCodeBg     = rgb{0.965, 0.973, 0.980}
	colorBorder     = rgb{0.820, 0.855, 0.902}
	colorRule       = rgb{0.796, 0.835, 0.882}
)

type pageBuffer struct {
	stream bytes.Buffer
}

func (p *pageBuffer) setFill(c rgb) {
	fmt.Fprintf(&p.stream, "%.3f %.3f %.3f rg\n", c.r, c.g, c.b)
}

func (p *pageBuffer) setStroke(c rgb) {
	fmt.Fprintf(&p.stream, "%.3f %.3f %.3f RG\n", c.r, c.g, c.b)
}

func (p *pageBuffer) fillRect(x, y, w, h float64, c rgb) {
	p.setFill(c)
	fmt.Fprintf(&p.stream, "%.2f %.2f %.2f %.2f re f\n", x, y, w, h)
}

func (p *pageBuffer) strokeRect(x, y, w, h, lineWidth float64, c rgb) {
	p.setStroke(c)
	fmt.Fprintf(&p.stream, "%.2f w %.2f %.2f %.2f %.2f re S\n", lineWidth, x, y, w, h)
}

func (p *pageBuffer) line(x1, y1, x2, y2, lineWidth float64, c rgb) {
	p.setStroke(c)
	fmt.Fprintf(&p.stream, "%.2f w %.2f %.2f m %.2f %.2f l S\n", lineWidth, x1, y1, x2, y2)
}

func (p *pageBuffer) text(x, y float64, font FontName, size float64, c rgb, content string) {
	if content == "" {
		return
	}
	p.setFill(c)
	fmt.Fprintf(&p.stream, "BT /%s %.2f Tf 1 0 0 1 %.2f %.2f Tm %s Tj ET\n", font, size, x, y, escapePDFText(content))
}

func serializePDF(title string, pageW, pageH float64, pages []*pageBuffer) ([]byte, error) {
	totalPages := len(pages)
	if totalPages == 0 {
		pages = []*pageBuffer{{}}
		totalPages = 1
	}

	var out bytes.Buffer
	out.WriteString("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")

	objectCount := 6 + totalPages*2
	offsets := make([]int, objectCount+1)

	writeObj := func(id int, body []byte) {
		offsets[id] = out.Len()
		fmt.Fprintf(&out, "%d 0 obj\n", id)
		out.Write(body)
		if len(body) == 0 || body[len(body)-1] != '\n' {
			out.WriteByte('\n')
		}
		out.WriteString("endobj\n")
	}

	writeObj(1, []byte("<< /Type /Catalog /Pages 2 0 R >>"))

	var kids bytes.Buffer
	kids.WriteString("[")
	for i := 0; i < totalPages; i++ {
		if i > 0 {
			kids.WriteByte(' ')
		}
		fmt.Fprintf(&kids, "%d 0 R", 7+i*2)
	}
	kids.WriteString("]")
	writeObj(2, []byte(fmt.Sprintf("<< /Type /Pages /Kids %s /Count %d >>", kids.String(), totalPages)))

	writeObj(3, []byte("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"))
	writeObj(4, []byte("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"))
	writeObj(5, []byte("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>"))
	writeObj(6, []byte(fmt.Sprintf("<< /Title %s /Creator (NoLift) /Producer (NoLift PDF Engine) >>", escapePDFText(title))))

	for i, page := range pages {
		pageID := 7 + i*2
		contentID := pageID + 1
		var compressed bytes.Buffer
		zw, err := zlib.NewWriterLevel(&compressed, zlib.DefaultCompression)
		if err != nil {
			return nil, err
		}
		if _, err := zw.Write(page.stream.Bytes()); err != nil {
			_ = zw.Close()
			return nil, err
		}
		if err := zw.Close(); err != nil {
			return nil, err
		}
		pageDict := fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2f %.2f] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents %d 0 R >>",
			pageW, pageH, contentID,
		)
		writeObj(pageID, []byte(pageDict))

		var streamObj bytes.Buffer
		fmt.Fprintf(&streamObj, "<< /Length %d /Filter /FlateDecode >>\nstream\n", compressed.Len())
		streamObj.Write(compressed.Bytes())
		streamObj.WriteString("\nendstream")
		writeObj(contentID, streamObj.Bytes())
	}

	xrefPos := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n", objectCount+1)
	out.WriteString("0000000000 65535 f \n")
	for id := 1; id <= objectCount; id++ {
		fmt.Fprintf(&out, "%010d 00000 n \n", offsets[id])
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root 1 0 R /Info 6 0 R >>\nstartxref\n%d\n%%%%EOF\n", objectCount+1, xrefPos)

	return out.Bytes(), nil
}
