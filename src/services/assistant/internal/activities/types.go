package activities

import (
	"encoding/json"
	"time"

	"powerlifting/assistant/internal/access"
	"powerlifting/assistant/internal/agent"
	"powerlifting/assistant/internal/llm"
	"powerlifting/assistant/internal/security"
	"powerlifting/assistant/internal/store"
	"powerlifting/assistant/internal/tools"
)

const (
	NameResolveIdentity = "ResolveIdentity"
	NameMintToken       = "MintToken"
	NameGuard           = "Guard"
	NameSecurityReview  = "SecurityReview"
	NameRecord          = "RecordOrchestration"
	NameRetrieve        = "Retrieve"
	NameReferenceLookup = "ReferenceLookup"
	NameHistory         = "History"
	NameListTools       = "ListTools"
	NameModelCall       = "ModelCall"
	NameToolCall        = "ToolCall"
	NamePropose         = "Propose"
	NameExpireProposal  = "ExpireProposal"
	NameCommit          = "Commit"
	NameDeliver         = "Deliver"
	NameDomainStep      = "DomainStep"
	NameDomainApproval  = "DomainApproval"
)

type Subject struct {
	Person         string   `json:"person"`
	Athlete        string   `json:"athlete"`
	ConversationID string   `json:"conversation_id"`
	WorkflowID     string   `json:"workflow_id"`
	Scope          []string `json:"scope"`
}

type ResolveInput struct {
	TurnID         string `json:"turn_id"`
	Person         string `json:"person"`
	Athlete        string `json:"athlete"`
	ConversationID string `json:"conversation_id"`
	WorkflowID     string `json:"workflow_id"`
}

type ResolveOutput struct {
	Allowed  bool            `json:"allowed"`
	Reason   string          `json:"reason"`
	Identity access.Identity `json:"identity"`
}

type MintInput struct {
	Identity       access.Identity `json:"identity"`
	ConversationID string          `json:"conversation_id"`
	WorkflowID     string          `json:"workflow_id"`
}

type MintOutput struct {
	Subject   Subject   `json:"subject"`
	ExpiresAt time.Time `json:"expires_at"`
}

type GuardInput struct {
	Person  string `json:"person"`
	Message string `json:"message"`
}

type GuardOutput struct {
	Rejected bool   `json:"rejected"`
	Code     string `json:"code"`
	Reply    string `json:"reply"`

	Signals          []string `json:"signals"`
	HistoryReference bool     `json:"history_reference"`
}

type RetrieveInput struct {
	Identity       access.Identity `json:"identity"`
	Query          string          `json:"query"`
	ConversationID string          `json:"conversation_id"`
	WorkflowID     string          `json:"workflow_id"`
}

type RetrieveOutput struct {
}

type ReferenceLookupInput struct {
	Collection    string `json:"collection"`
	Scope         string `json:"scope"`
	Query         string `json:"query"`
	EffectiveDate string `json:"effective_date,omitempty"`
	Context       string `json:"context,omitempty"`
}

type ReferenceLookupOutput = agent.ReferenceLookupOutput

type HistoryInput struct {
	IncludeIDs     bool            `json:"include_ids,omitempty"`
	Identity       access.Identity `json:"identity"`
	ConversationID string          `json:"conversation_id"`
	TurnID         string          `json:"turn_id"`
}

type HistoryOutput struct {
	TurnIDs     []string      `json:"turn_ids,omitempty"`
	Messages    []llm.Message `json:"messages"`
	Turns       int           `json:"turns"`
	Permissions []string      `json:"permissions"`
	Shared      bool          `json:"shared"`
	NextBefore  string        `json:"next_before,omitempty"`
}

type ListToolsInput struct {
	Subject Subject `json:"subject"`
}

type ListToolsOutput struct {
	Tools []tools.Tool `json:"tools"`
}

type ModelCallInput struct {
	Model           string         `json:"model"`
	ReasoningEffort string         `json:"reasoning_effort,omitempty"`
	Meta            llm.Metadata   `json:"meta"`
	Messages        []llm.Message  `json:"messages"`
	Tools           []llm.ToolDef  `json:"tools"`
	MaxTokens       int            `json:"max_tokens"`
	PromptID        string         `json:"prompt_id,omitempty"`
	Variables       map[string]any `json:"prompt_variables,omitempty"`
}

type ToolCallInput struct {
	Subject       Subject        `json:"subject"`
	Name          string         `json:"name"`
	Arguments     map[string]any `json:"arguments"`
	AllowMutation bool           `json:"allow_mutation"`
}

type ToolCallOutput struct {
	Text    string `json:"text"`
	IsError bool   `json:"is_error"`
	Denied  bool   `json:"denied"`
	JTI     string `json:"jti"`
}

type ProposeInput struct {
	ID               string                `json:"id"`
	TurnID           string                `json:"turn_id"`
	Subject          Subject               `json:"subject"`
	Request          agent.ProposalRequest `json:"request"`
	ForceDestructive bool                  `json:"force_destructive"`
	Assessment       *security.Assessment  `json:"assessment,omitempty"`
}

type SecurityReviewInput struct {
	Person         string   `json:"person"`
	ConversationID string   `json:"conversation_id"`
	WorkflowID     string   `json:"workflow_id"`
	Triggers       []string `json:"triggers"`
	Signals        []string `json:"signals"`
	Message        string   `json:"message"`
	Reason         string   `json:"reason"`
	Operation      string   `json:"operation"`
	Summary        string   `json:"summary"`
	Arguments      string   `json:"arguments"`
	HistoryGap     bool     `json:"history_gap"`
}

type RecordInput struct {
	Kind           string         `json:"kind"`
	Person         string         `json:"person"`
	ConversationID string         `json:"conversation_id"`
	WorkflowID     string         `json:"workflow_id"`
	Model          string         `json:"model"`
	Outcome        string         `json:"outcome"`
	Detail         map[string]any `json:"detail"`
}

type ProposalView struct {
	ID          string          `json:"id"`
	Operation   string          `json:"operation"`
	Summary     string          `json:"summary"`
	TargetID    string          `json:"target_id"`
	Destructive bool            `json:"destructive"`
	State       store.State     `json:"state"`
	Diff        json.RawMessage `json:"diff,omitempty"`
	Error       string          `json:"error,omitempty"`
}

type ExpireInput struct {
	ID string `json:"id"`
}

type CommitInput struct {
	ProposalID string `json:"proposal_id"`
}

type CommitOutput struct {
	Outcome string `json:"outcome"`
	Text    string `json:"text"`
}

type DeliverOutput struct {
	Reply    string `json:"reply"`
	Withheld bool   `json:"withheld"`
}

type DeliverInput struct {
	CompactedTurns []string `json:"compacted_turns,omitempty"`
	Person         string   `json:"person"`
	TurnID         string   `json:"turn_id"`
	ConversationID string   `json:"conversation_id"`
	Athlete        string   `json:"athlete"`
	Request        string   `json:"request"`
	Status         string   `json:"status"`
	Reply          string   `json:"reply"`
	Error          string   `json:"error"`
	UsedOperations []string `json:"used_operations"`

	ExtraPermissions []string `json:"extra_permissions"`
}

type ApprovalEvent struct {
	Approve  bool   `json:"approve"`
	Approver string `json:"approver"`
}

func ApprovalEventName(proposalID string) string {
	return "proposal-" + proposalID
}
