package adk

import (
	"context"
	"errors"

	"powerlifting/assistant/internal/tools"
)

type TokenMinter interface {
	MintToken(ctx context.Context, person, athlete string, scope []string) (string, error)
}

type mcpAdapter struct {
	client *tools.MCPClient
	minter TokenMinter
}

func NewMCP(client *tools.MCPClient, minter TokenMinter) MCP {
	if client == nil {
		return nil
	}
	return &mcpAdapter{client: client, minter: minter}
}

func (a *mcpAdapter) List(ctx context.Context, jobToken string) ([]tools.Tool, error) {
	return a.client.List(ctx, jobToken)
}

func (a *mcpAdapter) Call(ctx context.Context, jobToken, name string, arguments map[string]any) (tools.CallResult, error) {
	return a.client.Call(ctx, jobToken, name, arguments)
}

func (a *mcpAdapter) Bearer(ctx context.Context, caller Caller) (string, error) {
	if a.minter == nil {
		return "", errors.New("no token minter is configured")
	}
	return a.minter.MintToken(ctx, caller.Person, caller.Athlete, caller.Permissions)
}
