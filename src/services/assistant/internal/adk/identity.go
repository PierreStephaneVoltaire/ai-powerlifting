package adk

import "context"

type identityKey struct{}

type Identity struct {
	Person  string
	Athlete string
	Source  string
	Role    string
	ChatID  string
}

func (i Identity) Empty() bool {
	return i == Identity{}
}

func WithIdentity(ctx context.Context, person, athlete, source, role string) context.Context {
	return context.WithValue(ctx, identityKey{}, Identity{Person: person, Athlete: athlete, Source: source, Role: role})
}

func WithChatIdentity(ctx context.Context, person, athlete, source, role, chatID string) context.Context {
	return context.WithValue(ctx, identityKey{}, Identity{Person: person, Athlete: athlete, Source: source, Role: role, ChatID: chatID})
}

func IdentityFrom(ctx context.Context) Identity {
	if ctx == nil {
		return Identity{}
	}
	identity, _ := ctx.Value(identityKey{}).(Identity)
	return identity
}

type agentKey struct{}

func WithAgent(ctx context.Context, name string) context.Context {
	return context.WithValue(ctx, agentKey{}, name)
}

func AgentFrom(ctx context.Context) string {
	name, _ := ctx.Value(agentKey{}).(string)
	return name
}

type permissionsKey struct{}

func SetPermissions(ctx context.Context, permissions []string) context.Context {
	return context.WithValue(ctx, permissionsKey{}, append([]string(nil), permissions...))
}

func PermissionsFrom(ctx context.Context) []string {
	if ctx == nil {
		return nil
	}
	permissions, _ := ctx.Value(permissionsKey{}).([]string)
	return permissions
}

type CacheControl struct {
	NoCache   bool   `json:"no_cache,omitempty"`
	NoStore   bool   `json:"no_store,omitempty"`
	Namespace string `json:"namespace,omitempty"`
}

func (c CacheControl) Empty() bool {
	return !c.NoCache && !c.NoStore && c.Namespace == ""
}

type cacheControlKey struct{}

func WithCacheControl(ctx context.Context, control CacheControl) context.Context {
	return context.WithValue(ctx, cacheControlKey{}, control)
}

func CacheControlFrom(ctx context.Context) CacheControl {
	if ctx == nil {
		return CacheControl{}
	}
	control, _ := ctx.Value(cacheControlKey{}).(CacheControl)
	return control
}
