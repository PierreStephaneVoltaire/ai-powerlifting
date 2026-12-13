package a2a

import (
	"fmt"
	"strings"

	"powerlifting/assistant/internal/adk"
)

func DomainAgents(domains []string, model string) (map[string]adk.AgentSpec, error) {
	agents := make(map[string]adk.AgentSpec, len(domains))
	for _, domain := range domains {
		domain = strings.TrimSpace(domain)
		if domain == "" {
			continue
		}
		instruction, err := instructionFor(domain)
		if err != nil {
			return nil, err
		}
		agents[domain] = adk.AgentSpec{
			Name:        "pl-" + domain,
			Description: "NoLift " + domain + " domain agent",
			Instruction: instruction,
			Model:       model,
			Tags:        []string{"domain", domain},
		}
	}
	return agents, nil
}

func instructionFor(domain string) (string, error) {
	if instruction := adk.InstructionFor(domain); instruction != "" {
		return instruction, nil
	}
	return "", fmt.Errorf("%w: %s", adk.ErrInstructionMissing, domain)
}
