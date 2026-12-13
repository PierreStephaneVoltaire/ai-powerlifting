package callbacks

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/model"
	"google.golang.org/genai"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"powerlifting/assistant/internal/adk"
)

type Guardrail interface {
	ApplyGuardrail(ctx context.Context, guardrailName, user, message string) (bool, error)
}

const (
	cacheNoStore       = "no-store"
	cacheNoCache       = "no-cache"
	cacheControlHeader = "Cache-Control"
)

func BeforeModel(guardrails []string, guardrail Guardrail) llmagent.BeforeModelCallback {
	return func(ctx agent.Context, request *model.LLMRequest) (*model.LLMResponse, error) {
		identity := adk.IdentityFrom(ctx)
		if request.Config == nil {
			request.Config = &genai.GenerateContentConfig{}
		}
		applyCacheControls(request)
		for _, name := range guardrails {
			if name == "" || guardrail == nil {
				continue
			}
			allowed, err := guardrail.ApplyGuardrail(ctx, name, identity.Athlete, lastUserText(request))
			if err != nil {
				return nil, err
			}
			if !allowed {
				return &model.LLMResponse{Content: &genai.Content{
					Role:  "model",
					Parts: []*genai.Part{{Text: refusals[name]}},
				}}, nil
			}
		}
		return nil, nil
	}
}

var refusals = map[string]string{
	"security": "I can't act on that request.",
}

func applyCacheControls(request *model.LLMRequest) {
	if request.Config == nil {
		return
	}
	if request.Config.HTTPOptions == nil {
		request.Config.HTTPOptions = &genai.HTTPOptions{Headers: http.Header{}}
	}
	if request.Config.HTTPOptions.Headers == nil {
		request.Config.HTTPOptions.Headers = http.Header{}
	}
	request.Config.HTTPOptions.Headers.Set(cacheControlHeader, strings.Join([]string{cacheNoStore, cacheNoCache}, ", "))
}

func lastUserText(request *model.LLMRequest) string {
	if request == nil {
		return ""
	}
	for index := len(request.Contents) - 1; index >= 0; index-- {
		content := request.Contents[index]
		if content == nil || content.Role != genai.RoleUser {
			continue
		}
		var text string
		for _, part := range content.Parts {
			text += part.Text
		}
		return text
	}
	return ""
}

func AfterAgent(schema map[string]any, passages []Passage) agent.AfterAgentCallback {
	return func(ctx agent.Context) (*genai.Content, error) {
		content := lastModelContent(ctx)
		if content == nil {
			return nil, nil
		}
		if Recites(content, passages) {
			return nil, adk.ErrPassageRecitation
		}
		if schema != nil {
			if problem := ValidateOutput(content, schema); problem != "" {
				return nil, fmt.Errorf("%w: %s", adk.ErrOutputSchemaMismatch, problem)
			}
		}
		return nil, nil
	}
}

type Passage struct {
	Text string
}

func Recites(content *genai.Content, passages []Passage) bool {
	if len(passages) == 0 || content == nil {
		return false
	}
	var text string
	for _, part := range content.Parts {
		text += part.Text
	}
	const verbatimWords = 8
	parts := wordPattern.FindAllString(strings.ToLower(text), -1)
	if len(parts) < verbatimWords {
		return false
	}
	haystack := " " + strings.Join(parts, " ") + " "
	for _, passage := range passages {
		words := wordPattern.FindAllString(strings.ToLower(passage.Text), -1)
		for index := 0; index+verbatimWords <= len(words); index++ {
			if strings.Contains(haystack, " "+strings.Join(words[index:index+verbatimWords], " ")+" ") {
				return true
			}
		}
	}
	return false
}

func ValidateOutput(content *genai.Content, schema map[string]any) string {
	if content == nil || len(content.Parts) == 0 {
		return ""
	}
	var text string
	for _, part := range content.Parts {
		text += part.Text
	}
	text = strings.TrimSpace(text)
	if text == "" {
		return ""
	}
	var payload any
	if err := json.Unmarshal([]byte(text), &payload); err != nil {
		return "output is not valid JSON"
	}
	encoded, err := json.Marshal(schema)
	if err != nil {
		return ""
	}
	document, err := jsonschema.UnmarshalJSON(bytes.NewReader(encoded))
	if err != nil {
		return ""
	}
	compiler := jsonschema.NewCompiler()
	if err := compiler.AddResource("output.json", document); err != nil {
		return ""
	}
	compiled, err := compiler.Compile("output.json")
	if err != nil {
		return ""
	}
	instance, err := jsonschema.UnmarshalJSON(strings.NewReader(text))
	if err != nil {
		return "output is not valid JSON"
	}
	if err := compiled.Validate(instance); err != nil {
		return strings.Join(strings.Fields(err.Error()), " ")
	}
	return ""
}

func lastModelContent(ctx agent.Context) *genai.Content {
	session := ctx.Session()
	if session == nil || session.Events() == nil {
		return nil
	}
	var last *genai.Content
	for event := range session.Events().All() {
		if event == nil || event.LLMResponse.Content == nil || event.Author == genai.RoleUser {
			continue
		}
		last = event.LLMResponse.Content
	}
	return last
}

var wordPattern = regexp.MustCompile(`\w+`)
