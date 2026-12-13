package callbacks

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/tool"
	"google.golang.org/genai"

	"powerlifting/assistant/internal/access"
	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/tools"
)

var ErrToolNotAllowed = errors.New("adk: tool is not allowed for this caller")

func Allows(permissions []string, name string) bool {
	return slices.Contains(tools.Scope(permissions), name)
}

func BeforeTool() llmagent.BeforeToolCallback {
	return func(ctx agent.Context, target tool.Tool, args map[string]any) (map[string]any, error) {
		name := target.Name()
		permissions := adk.PermissionsFrom(ctx)
		if !Allows(permissions, name) {
			return nil, fmt.Errorf("%w: %s", ErrToolNotAllowed, name)
		}
		if tools.IsDestructive(name) {
			return nil, fmt.Errorf("%w: %s requires approval", adk.ErrConfirmationRequired, name)
		}
		return args, nil
	}
}

type Resolver interface {
	Resolve(ctx context.Context, person, athlete string) (access.Identity, error)
}

func Identity(resolver Resolver) agent.BeforeAgentCallback {
	return func(ctx agent.Context) (*genai.Content, error) {
		identity := adk.IdentityFrom(ctx)
		if identity.Person == "" || identity.Athlete == "" {
			return nil, adk.ErrCallerIdentityRequired
		}
		resolved, err := resolver.Resolve(ctx, identity.Person, identity.Athlete)
		if err != nil {
			if errors.Is(err, access.ErrDenied) {
				return nil, adk.ErrCallerDenied
			}
			return nil, adk.ErrCallerIdentityRequired
		}
		adk.SetPermissions(ctx, resolved.Permissions)
		return nil, nil
	}
}
