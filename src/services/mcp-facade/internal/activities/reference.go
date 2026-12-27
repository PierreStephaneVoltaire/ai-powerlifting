package activities

import (
	"context"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"time"

	"powerlifting/mcp-facade/internal/llm"
	"powerlifting/mcp-facade/internal/s3vectors"
)

const referenceLimit = 5

var words = regexp.MustCompile(`[\p{L}\p{N}]+`)

type ReferenceSearcher interface {
	Query(ctx context.Context, vector []float32, filter map[string]any, topK int) ([]s3vectors.Hit, error)
}

func (d *Deps) ReferenceLookup(ctx context.Context, in ReferenceLookupInput) (output ReferenceLookupOutput, err error) {
	stage := "configuration"
	defer func() {
		if d.Log != nil {
			d.Log.Info("reference lookup", "collection", in.Collection, "coverage", output.Coverage, "failed", output.Failed, "stage", stage)
		}
	}()
	query := strings.TrimSpace(in.Query)
	if query == "" || d.LLM == nil || d.Vectors == nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: d.LLM == nil || d.Vectors == nil}, nil
	}
	stage = "embed"
	embedModel := d.Config.ReferenceEmbedModel
	if embedModel == "" {
		embedModel = "pl-reference-embed"
	}
	vector, err := d.LLM.EmbedPrivate(ctx, embedModel, strings.TrimSpace(in.Context+"\n"+query))
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	stage = "search"
	clauses := []any{map[string]any{"scope": in.Scope}}
	if in.Collection != "" {
		clauses = append(clauses, map[string]any{"collection": in.Collection})
	}
	if epoch := effectiveEpoch(in.EffectiveDate); epoch > 0 {
		clauses = append(clauses, map[string]any{"effective_date_epoch": map[string]any{"$lte": epoch}})
	}
	var filter map[string]any
	if len(clauses) == 1 {
		filter = clauses[0].(map[string]any)
	} else {
		filter = map[string]any{"$and": clauses}
	}
	hits, err := d.Vectors.Query(ctx, vector, filter, referenceLimit)
	if err != nil || len(hits) == 0 {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: err != nil}, nil
	}
	var passages strings.Builder
	for i, hit := range hits {
		passages.WriteString("[passage ")
		passages.WriteString(strconv.Itoa(i + 1))
		passages.WriteString("] ")
		if hit.Edition != "" {
			passages.WriteString("Edition: " + hit.Edition + "; ")
		}
		if hit.EffectiveAt != "" {
			passages.WriteString("Effective date: " + hit.EffectiveAt + "; ")
		}
		passages.WriteString(hit.Text)
		passages.WriteByte('\n')
	}
	stage = "reader"
	readerModel := d.Config.ReferenceReaderModel
	if readerModel == "" {
		readerModel = "pl-reference"
	}
	messages, err := withEmbeddedInstruction("reference-reader", nil, map[string]any{
		"query":    query,
		"context":  in.Context,
		"passages": passages.String(),
	})
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	request := llm.ChatRequest{
		Model:           readerModel,
		Messages:        messages,
		Private:         true,
		ResponseFormat:  map[string]string{"type": "json_object"},
		ReasoningEffort: "none",
		MaxTokens:       900,
	}
	release, err := d.acquire(ctx)
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	response, err := d.LLM.Chat(ctx, request)
	release()
	if err != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	stage = "reader_json"
	var result struct {
		Coverage string `json:"coverage"`
		Finding  string `json:"finding"`
		Gap      string `json:"gap"`
	}
	if json.Unmarshal([]byte(response.Content), &result) != nil {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	finding, gap := strings.TrimSpace(result.Finding), strings.TrimSpace(result.Gap)
	coverage := strings.ToLower(strings.TrimSpace(result.Coverage))
	stage = "reader_coverage"
	if !validReferenceCoverage(coverage) || (coverage == "none") != (finding == "") {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	if coverage == "full" && gap != "" {
		coverage = "partial"
	}
	stage = "reader_recitation"
	if containsPassageRecitation(finding, hits) || containsPassageRecitation(gap, hits) {
		return ReferenceLookupOutput{Scope: in.Scope, Coverage: "none", Gap: query, Failed: true}, nil
	}
	if coverage == "none" && gap == "" {
		gap = query
	}
	stage = "complete"
	return ReferenceLookupOutput{Scope: in.Scope, Coverage: coverage, Finding: finding, Gap: gap}, nil
}

func validReferenceCoverage(value string) bool {
	return value == "full" || value == "partial" || value == "none"
}

func containsPassageRecitation(answer string, hits []s3vectors.Hit) bool {
	const verbatimWords = 8
	parts := words.FindAllString(strings.ToLower(answer), -1)
	if len(parts) < verbatimWords {
		return false
	}
	answerWords := " " + strings.Join(parts, " ") + " "
	for _, hit := range hits {
		passageWords := words.FindAllString(strings.ToLower(hit.Text), -1)
		for i := 0; i+verbatimWords <= len(passageWords); i++ {
			if strings.Contains(answerWords, " "+strings.Join(passageWords[i:i+verbatimWords], " ")+" ") {
				return true
			}
		}
	}
	return false
}

func effectiveEpoch(value string) int64 {
	if value == "" {
		return 0
	}
	parsed, err := time.Parse("2006-01-02", value)
	if err != nil {
		return 0
	}
	return parsed.Unix()
}
