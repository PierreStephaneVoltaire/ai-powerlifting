package adk

import "errors"

var (
	ErrModelNameRequired  = errors.New("adk: model name is required")
	ErrAgentUnknown       = errors.New("adk: unknown domain agent")
	ErrInstructionMissing = errors.New("adk: no embedded instruction for domain")
)
