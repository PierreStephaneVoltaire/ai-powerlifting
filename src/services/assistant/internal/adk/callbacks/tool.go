package callbacks

import (
	"context"
	"errors"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/genai"

	"powerlifting/assistant/internal/access"
	"powerlifting/assistant/internal/adk"
)

var ErrToolNotAllowed = adk.ErrToolNotAllowed

type Resolver interface {
	Resolve(ctx context.Context, person, athlete string) (access.Identity, error)
}

func BeforeTool() llmagent.BeforeToolCallback {
	return adk.BeforeTool()
}

func Allows(permissions []string, name string) bool {
	return adk.PermittedOperation(permissions, name)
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
