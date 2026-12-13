package adk

import "context"

type identityKey struct{}

type Identity struct {
	Person  string
	Athlete string
	Source  string
	Role    string
}

func (i Identity) Empty() bool {
	return i == Identity{}
}

func WithIdentity(ctx context.Context, person, athlete, source, role string) context.Context {
	return context.WithValue(ctx, identityKey{}, Identity{Person: person, Athlete: athlete, Source: source, Role: role})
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
