package a2a

import (
	"embed"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"powerlifting/assistant/internal/adk"
)

//go:embed instructions/*.md
var instructions embed.FS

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
	raw, err := instructions.ReadFile(filepath.Join("instructions", domain+".md"))
	if err == nil {
		return string(raw), nil
	}
	if !os.IsNotExist(err) {
		return "", err
	}
	return "", fmt.Errorf("%w: %s", adk.ErrInstructionMissing, domain)
}
