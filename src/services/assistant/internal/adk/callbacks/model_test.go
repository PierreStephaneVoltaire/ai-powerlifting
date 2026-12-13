package callbacks

import (
	"context"
	"errors"
	"testing"

	"google.golang.org/adk/v2/model"

	"google.golang.org/genai"
)

type stubGuardrail struct {
	allowed bool
	err     error
	calls   []string
}

func (g *stubGuardrail) ApplyGuardrail(_ context.Context, name, user, message string) (bool, error) {
	g.calls = append(g.calls, name+":"+user)
	return g.allowed, g.err
}

func TestRecitesDetectsEightVerbatimWords(t *testing.T) {
	passages := []Passage{{Text: "The athlete should squat three times per week at RPE eight"}}
	content := &genai.Content{Parts: []*genai.Part{{Text: "the athlete should squat three times per week at RPE eight"}}}
	if !Recites(content, passages) {
		t.Fatal("a verbatim run of eight words should be detected")
	}
}

func TestRecitesIgnoresParaphrase(t *testing.T) {
	passages := []Passage{{Text: "The athlete should squat three times per week at RPE eight"}}
	content := &genai.Content{Parts: []*genai.Part{{Text: "Your program has three squat days with moderate intensity."}}}
	if Recites(content, passages) {
		t.Fatal("a paraphrase must not count as recitation")
	}
}

func TestRecitesWithoutPassagesIsAlwaysFalse(t *testing.T) {
	content := &genai.Content{Parts: []*genai.Part{{Text: "any words at all here now"}}}
	if Recites(content, nil) {
		t.Fatal("no passages means no recitation")
	}
}

func TestValidateOutputAcceptsMatchingJSON(t *testing.T) {
	schema := map[string]any{
		"type":       "object",
		"properties": map[string]any{"verdict": map[string]any{"type": "string"}},
		"required":   []any{"verdict"},
	}
	content := &genai.Content{Parts: []*genai.Part{{Text: `{"verdict":"allow"}`}}}
	if problem := ValidateOutput(content, schema); problem != "" {
		t.Fatalf("problem = %q, want none", problem)
	}
}

func TestValidateOutputRejectsMissingRequiredField(t *testing.T) {
	schema := map[string]any{
		"type":     "object",
		"required": []any{"verdict"},
	}
	content := &genai.Content{Parts: []*genai.Part{{Text: `{"risk":"low"}`}}}
	if problem := ValidateOutput(content, schema); problem == "" {
		t.Fatal("a missing required field should fail validation")
	}
}

func TestValidateOutputRejectsMalformedJSON(t *testing.T) {
	schema := map[string]any{"type": "object"}
	content := &genai.Content{Parts: []*genai.Part{{Text: "not json at all"}}}
	if problem := ValidateOutput(content, schema); problem == "" {
		t.Fatal("malformed JSON should fail validation")
	}
}

func TestValidateOutputIgnoresEmptyContent(t *testing.T) {
	if problem := ValidateOutput(&genai.Content{}, map[string]any{"type": "object"}); problem != "" {
		t.Fatalf("problem = %q, want none", problem)
	}
}

func TestBeforeModelAppliesCacheControls(t *testing.T) {
	request := modelRequest()
	if _, err := BeforeModel(nil, nil)(nil, request); err != nil {
		t.Fatal(err)
	}
	if got := request.Config.HTTPOptions.Headers.Get("Cache-Control"); got == "" {
		t.Fatal("cache controls were not applied")
	}
}

func TestBeforeModelBlocksWhenGuardrailDenies(t *testing.T) {
	guardrail := &stubGuardrail{allowed: false}
	request := modelRequest()
	response, err := BeforeModel([]string{"security"}, guardrail)(nil, request)
	if err != nil {
		t.Fatal(err)
	}
	if response == nil {
		t.Fatal("a denied guardrail must short-circuit the model call")
	}
	if len(guardrail.calls) != 1 {
		t.Fatalf("guardrail calls = %d, want 1", len(guardrail.calls))
	}
}

func TestBeforeModelAllowsWhenGuardrailPermits(t *testing.T) {
	guardrail := &stubGuardrail{allowed: true}
	response, err := BeforeModel([]string{"security"}, guardrail)(nil, modelRequest())
	if err != nil {
		t.Fatal(err)
	}
	if response != nil {
		t.Fatal("a permitted guardrail must not replace the response")
	}
}

func TestBeforeModelSurfacesGuardrailError(t *testing.T) {
	guardrail := &stubGuardrail{err: errors.New("unavailable")}
	if _, err := BeforeModel([]string{"security"}, guardrail)(nil, modelRequest()); err == nil {
		t.Fatal("a guardrail error must be returned")
	}
}

func modelRequest() *model.LLMRequest {
	return &model.LLMRequest{Contents: []*genai.Content{
		{Role: genai.RoleUser, Parts: []*genai.Part{{Text: "check my progression"}}},
	}}
}
