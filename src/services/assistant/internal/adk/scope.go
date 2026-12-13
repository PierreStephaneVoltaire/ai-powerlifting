package adk

import (
	"fmt"

	"google.golang.org/adk/v2/agent"
	"google.golang.org/adk/v2/agent/llmagent"
	"google.golang.org/adk/v2/tool"

	"powerlifting/assistant/internal/tools"
)

func BeforeTool() llmagent.BeforeToolCallback {
	return func(ctx agent.Context, target tool.Tool, args map[string]any) (map[string]any, error) {
		name := target.Name()
		if !Permitted(PermissionsFrom(ctx), name, nil, "") {
			return nil, fmt.Errorf("%w: %s", ErrToolNotAllowed, name)
		}
		if tools.IsDestructive(unnamespace(name, nil, "")) {
			return nil, fmt.Errorf("%w: %s requires approval", ErrConfirmationRequired, name)
		}
		return args, nil
	}
}

func PermittedOperation(permissions []string, name string) bool {
	return Permitted(permissions, name, nil, "")
}
