package adk

import (
	"context"
	"strings"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/tool"
	"google.golang.org/adk/v2/tool/functiontool"

	"powerlifting/assistant/internal/tools"
)

type Caller struct {
	Person      string
	Athlete     string
	Permissions []string
}

type MCP interface {
	List(ctx context.Context, jobToken string) ([]tools.Tool, error)
	Call(ctx context.Context, jobToken, name string, arguments map[string]any) (tools.CallResult, error)
	Bearer(ctx context.Context, caller Caller) (string, error)
}

type Toolset struct {
	client    MCP
	caller    Caller
	aliases   []string
	separator string
}

func NewToolset(client MCP, caller Caller, aliases []string, separator string) *Toolset {
	if separator == "" {
		separator = "-"
	}
	return &Toolset{client: client, caller: caller, aliases: aliases, separator: separator}
}

func (t *Toolset) Name() string { return "nolift" }

func (t *Toolset) Tools(ctx agent.ReadonlyContext) ([]tool.Tool, error) {
	if t.client == nil {
		return nil, nil
	}
	jobToken, err := t.client.Bearer(ctx, t.caller)
	if err != nil {
		return nil, err
	}
	listed, err := t.client.List(ctx, jobToken)
	if err != nil {
		return nil, err
	}
	allowed := make([]tool.Tool, 0, len(listed))
	for _, entry := range listed {
		if !Permitted(t.caller.Permissions, entry.Name, t.aliases, t.separator) {
			continue
		}
		remote, err := newRemoteTool(t.client, jobToken, entry)
		if err != nil {
			return nil, err
		}
		allowed = append(allowed, remote)
	}
	return allowed, nil
}

func Permitted(permissions []string, namespaced string, aliases []string, separator string) bool {
	name := unnamespace(namespaced, aliases, separator)
	if name == "" {
		return false
	}
	operation, ok := tools.Lookup(name)
	if !ok {
		return false
	}
	for _, permission := range permissions {
		if permission == operation.Permission {
			return true
		}
	}
	return false
}

func unnamespace(namespaced string, aliases []string, separator string) string {
	for _, alias := range aliases {
		prefix := alias + separator
		if strings.HasPrefix(namespaced, prefix) {
			return strings.TrimPrefix(namespaced, prefix)
		}
	}
	return namespaced
}

func newRemoteTool(client MCP, jobToken string, entry tools.Tool) (tool.Tool, error) {
	handler := func(_ agent.Context, arguments map[string]any) (map[string]any, error) {
		result, err := client.Call(context.Background(), jobToken, entry.Name, arguments)
		if err != nil {
			return nil, err
		}
		return map[string]any{"result": result.Text, "is_error": result.IsError}, nil
	}
	return functiontool.New(functiontool.Config{
		Name:          entry.Namespaced,
		Description:   entry.Description,
		IsLongRunning: tools.IsMutating(entry.Name),
	}, handler)
}
