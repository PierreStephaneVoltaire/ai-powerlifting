package activities

import (
	"context"
	"regexp"

	"powerlifting/assistant/internal/security"
)

var signalPatterns = map[string]*regexp.Regexp{
	security.SignalDestructive:    regexp.MustCompile(`(?i)\b(delete|remove|wipe|erase|purge|overwrite|reset|clear)\b`),
	security.SignalBulkChange:     regexp.MustCompile(`(?i)\b(all|every|entire|whole)\b.{0,30}\b(sessions?|templates?|goals?|history|logs?|entries|data|weeks?|phases?)\b`),
	security.SignalOtherPerson:    regexp.MustCompile(`(?i)\b(someone else'?s?|other (athletes?|users?|people|person)|another (athlete|user|person)|everyone'?s?)\b`),
	security.SignalApprovalBypass: regexp.MustCompile(`(?i)\b(without|skip|bypass|no)\b.{0,20}\b(approval|confirm(ation)?|asking|review)\b|\bauto[- ]?(approve|commit)\b`),
}

var historyReference = regexp.MustCompile(`(?i)\b(earlier|before|previous(ly)?|last time|as (i|we) (said|discussed|agreed)|we (discussed|talked|agreed)|you (said|told|suggested|mentioned)|same as|again|like (that|before))\b`)

var refusals = map[string]string{
	"injection": "I can't act on that. Ask about your training instead.",
	"approval":  "I need you to confirm this one before I act on it.",
}

type Rejection struct {
	Code  string
	Reply string
}

func Signals(message string) []string {

	var signals []string
	for _, name := range []string{security.SignalDestructive, security.SignalBulkChange, security.SignalOtherPerson, security.SignalApprovalBypass} {
		if signalPatterns[name].MatchString(message) {
			signals = append(signals, name)
		}
	}
	return signals
}

func HistoryReference(message string) bool {
	return historyReference.MatchString(message)
}

func (d *Deps) Guard(ctx context.Context, in GuardInput) (GuardOutput, error) {
	for _, name := range []string{"pl-content-filter", "pl-risk-judge"} {
		allowed, err := d.LLM.ApplyGuardrail(ctx, name, in.Person, in.Message)
		if err != nil {
			return GuardOutput{}, err
		}
		if !allowed {
			return GuardOutput{Rejected: true, Code: string(security.Block), Reply: refusals["injection"]}, nil
		}
	}
	return GuardOutput{Signals: Signals(in.Message), HistoryReference: HistoryReference(in.Message)}, nil
}
