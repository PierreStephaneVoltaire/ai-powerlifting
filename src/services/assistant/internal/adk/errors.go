package adk

import "errors"

var (
	ErrModelNameRequired  = errors.New("adk: model name is required")
	ErrAgentUnknown       = errors.New("adk: unknown domain agent")
	ErrInstructionMissing = errors.New("adk: no embedded instruction for domain")
)

var (
	ErrCallerIdentityRequired = errors.New("adk: caller identity is required")
	ErrCallerDenied           = errors.New("adk: caller is denied")
)

var ErrConfirmationRequired = errors.New("adk: tool requires human confirmation")

var ErrToolNotAllowed = errors.New("adk: tool is not allowed for this caller")

var (
	ErrPassageRecitation    = errors.New("adk: output recites a source passage")
	ErrOutputSchemaMismatch = errors.New("adk: output does not match the schema")
)

var ErrDomainRequired = errors.New("adk: a domain is required")
