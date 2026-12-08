package workflow

import (
	"errors"
	"slices"
	"strings"

	"github.com/dapr/durabletask-go/workflow"

	"powerlifting/assistant/internal/access"
	"powerlifting/assistant/internal/activities"
	"powerlifting/assistant/internal/llm"
	"powerlifting/assistant/internal/visibility"
)

type compactSummary struct {
	text        string
	ids         []string
	permissions []string
}

func (w *Workflows) compact(
	ctx *workflow.WorkflowContext,
	in TurnInput,
	identity access.Identity,
) (compactSummary, error) {
	read := func(before string) (activities.HistoryOutput, error) {
		return call[activities.HistoryOutput](ctx, activities.NameHistory, activities.HistoryInput{
			Identity: identity, ConversationID: in.ConversationID, TurnID: before, IncludeIDs: true,
		}, quickRetry)
	}
	summarize := func(recent, earlier string) (string, error) {
		response, err := call[activities.ModelCallOutput](ctx, activities.NameModelCall, activities.ModelCallInput{
			Model: w.Config.FastModel, PromptID: "conversation-compact", MaxTokens: 1600,
			Meta:      llm.Metadata{UserID: in.Person, ConversationID: in.ConversationID, WorkflowID: ctx.ID(), Role: "compact"},
			Messages:  []llm.Message{},
			Variables: map[string]any{"recent_summary": recent, "earlier_turns": earlier},
		}, modelRetry)
		if err != nil {
			return "", err
		}
		if response.Limit != "" || strings.TrimSpace(response.Content) == "" {
			return "", errors.New("incomplete conversation summary")
		}
		return response.Content, nil
	}
	return compactHistory(in.TurnID, read, summarize)
}

func compactHistory(
	before string,
	read func(string) (activities.HistoryOutput, error),
	summarize func(string, string) (string, error),
) (compactSummary, error) {
	result := compactSummary{}
	for before != "" {
		page, err := read(before)
		if err != nil {
			return compactSummary{}, err
		}
		var transcript strings.Builder
		for _, message := range page.Messages {
			transcript.WriteString(message.Role + ": " + message.Content + "\n\n")
		}
		chunks := slices.Collect(slices.Chunk([]rune(transcript.String()), 12000))
		for _, chunk := range slices.Backward(chunks) {
			result.text, err = summarize(result.text, string(chunk))
			if err != nil {
				return compactSummary{}, err
			}
		}
		result.permissions = visibility.Union(result.permissions, page.Permissions)
		result.ids = append(result.ids, page.TurnIDs...)
		before = page.NextBefore
	}
	if len(result.ids) == 0 {
		result.text = "There are no previous messages to compact."
	}
	return result, nil
}
