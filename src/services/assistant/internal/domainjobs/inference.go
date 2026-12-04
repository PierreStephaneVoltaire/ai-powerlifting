package domainjobs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"powerlifting/assistant/internal/llm"
)

const inlineCharacters = 1048576 * 85 / 100
const chunkCharacters = 64000

var readInput = llm.ToolDef{Type: "function", Function: llm.FunctionDef{
	Name: "read_job_input", Description: "Read the next chunk of the current job's input.",
	Parameters: json.RawMessage(`{"type":"object","properties":{"offset":{"type":"integer","minimum":0}},"required":["offset"]}`),
}}

type inferenceError struct {
	userMessage string
	cause       error
}

func (e *inferenceError) Error() string {
	if e.cause != nil {
		return fmt.Sprintf("%s: %v", e.userMessage, e.cause)
	}
	return e.userMessage
}

func (e *inferenceError) Unwrap() error { return e.cause }

func answerSchema(challenge continuation) json.RawMessage {
	if len(challenge.Tools) != 0 {
		return challenge.Tools[0].Function.Parameters
	}
	var format struct {
		JSONSchema struct {
			Schema json.RawMessage `json:"schema"`
		} `json:"json_schema"`
	}
	_ = json.Unmarshal(challenge.ResponseFormat, &format)
	return format.JSONSchema.Schema
}

func completionText(text string) string {
	text = strings.TrimSpace(text)
	if start := strings.Index(text, "```"); start >= 0 {
		after := text[start+3:]
		if newline := strings.IndexByte(after, '\n'); newline >= 0 {
			body := after[newline+1:]
			if end := strings.LastIndex(body, "```"); end >= 0 {
				return strings.TrimSpace(body[:end])
			}
		}
	}
	return text
}

func classifyChatError(err error) *inferenceError {
	var limit *llm.LimitError
	if errors.As(err, &limit) {
		return &inferenceError{
			userMessage: "The file is too large for the AI model context window. Try splitting it into smaller sheets or weeks.",
			cause:       err,
		}
	}
	var netErr net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
		return &inferenceError{
			userMessage: "AI processing timed out waiting for the model to finish. Try retrying or splitting the file into smaller parts.",
			cause:       err,
		}
	}
	return &inferenceError{
		userMessage: "The AI service failed while processing this request. Please retry in a moment.",
		cause:       err,
	}
}

func (s *Service) infer(ctx context.Context, settings Model, jobID, person string, challenge continuation, report string) (json.RawMessage, error) {
	var system, prompt []string
	for _, message := range challenge.Messages {
		switch message.Role {
		case "system", "developer":
			system = append(system, message.Content)
		default:
			prompt = append(prompt, "["+message.Role+"]\n"+message.Content)
		}
	}
	if report != "" {
		prompt = append(prompt, "Lifetime training report for reference:\n"+report)
	}
	source := strings.Join(prompt, "\n\n")
	rawSchema := answerSchema(challenge)
	var schema *jsonschema.Schema
	if len(rawSchema) != 0 && string(rawSchema) != "null" {
		var err error
		schema, err = compileSchema(rawSchema)
		if err != nil {
			return nil, &inferenceError{userMessage: "Internal error preparing the AI output format.", cause: err}
		}
		system = append(system, "Reply with exactly one JSON object matching this JSON Schema:\n"+string(rawSchema))
	}
	request := llm.ChatRequest{
		Model: settings.Model, ReasoningEffort: settings.Effort,
		Meta:     llm.Metadata{Role: "domain-job", WorkflowID: jobID, UserID: person},
		Messages: []llm.Message{{Role: "system", Content: strings.Join(system, "\n\n")}},
	}
	var input []rune
	offset := 0
	if len(source) >= inlineCharacters {
		input = []rune(source)
	}
	if len(input) >= inlineCharacters {
		request.Tools = []llm.ToolDef{readInput}
		request.Messages = append(request.Messages, llm.Message{Role: "user", Content: "Read the full job input with read_job_input, starting at offset 0 and following next_offset until it is null. Then complete the task."})
	} else {
		input = nil
		request.Messages = append(request.Messages, llm.Message{Role: "user", Content: source})
	}
	var lastFailure *inferenceError
	for attempts := 0; attempts < 3; {
		response, err := s.Chat(ctx, request)
		if err != nil {
			return nil, classifyChatError(err)
		}
		if len(response.ToolCalls) == 1 && offset < len(input) {
			call := response.ToolCalls[0]
			var arg struct {
				Offset *int `json:"offset"`
			}
			if call.Function.Name == readInput.Function.Name && json.Unmarshal([]byte(call.Function.Arguments), &arg) == nil && arg.Offset != nil && *arg.Offset == offset {
				end := min(offset+chunkCharacters, len(input))
				part := map[string]any{"text": string(input[offset:end]), "next_offset": nil}
				if end < len(input) {
					part["next_offset"] = end
				}
				offset = end
				request.Messages = append(request.Messages,
					llm.Message{Role: "assistant", Content: response.Content, ToolCalls: response.ToolCalls, ReasoningDetails: response.ReasoningDetails},
					llm.Message{Role: "tool", ToolCallID: call.ID, Content: string(marshal(part))},
				)
				if offset == len(input) {
					request.Tools = nil
				}
				continue
			}
		}
		attempts++
		if offset < len(input) {
			lastFailure = &inferenceError{userMessage: "The AI stopped reading the file before finishing. Try retrying or splitting the file."}
			request.Messages = append(request.Messages, llm.Message{Role: "user", Content: fmt.Sprintf("Continue reading the job input from offset %d before answering.", offset)})
			continue
		}
		if response.FinishReason == "length" || response.FinishReason == "max_tokens" {
			lastFailure = &inferenceError{
				userMessage: "The AI output was cut off before finishing. Try importing fewer sheets or weeks at once.",
				cause:       fmt.Errorf("finish_reason=%s", response.FinishReason),
			}
			request.Messages = append(request.Messages,
				llm.Message{Role: "assistant", Content: response.Content},
				llm.Message{Role: "user", Content: "Your previous response was truncated due to length. Return a complete, concise JSON object matching the schema."},
			)
			continue
		}
		if schema == nil && response.Content != "" {
			return marshal(response.Content), nil
		}
		if schema != nil {
			candidate := completionText(response.Content)
			value, err := jsonschema.UnmarshalJSON(strings.NewReader(candidate))
			if err != nil {
				lastFailure = &inferenceError{
					userMessage: "The AI returned malformed JSON that could not be parsed. Please retry.",
					cause:       err,
				}
				request.Messages = append(request.Messages,
					llm.Message{Role: "assistant", Content: response.Content},
					llm.Message{Role: "user", Content: fmt.Sprintf("The previous response was not valid JSON (%v). Return only one valid JSON object matching the schema.", err)},
				)
				continue
			}
			if err := schema.Validate(value); err != nil {
				lastFailure = &inferenceError{
					userMessage: "The AI returned data that did not match the expected structure. Please retry.",
					cause:       err,
				}
				request.Messages = append(request.Messages,
					llm.Message{Role: "assistant", Content: response.Content},
					llm.Message{Role: "user", Content: fmt.Sprintf("The previous JSON failed schema validation (%v). Fix it and return only one valid JSON object matching the schema.", err)},
				)
				continue
			}
			return json.RawMessage(candidate), nil
		}
		lastFailure = &inferenceError{userMessage: "The AI returned an empty response. Please retry."}
		request.Messages = append(request.Messages,
			llm.Message{Role: "assistant", Content: response.Content},
			llm.Message{Role: "user", Content: "The previous answer was empty. Return a complete answer in the requested format."},
		)
	}
	if lastFailure != nil {
		return nil, lastFailure
	}
	return nil, &inferenceError{userMessage: "The AI did not produce a valid response. Please retry."}
}
