package adk

import (
	"context"
	"errors"
)

type IdentityResolver interface {
	Permissions(ctx context.Context, person, athlete string) ([]string, error)
}

type StaticResolver struct {
	permissions []string
	err         error
}

func NewStaticResolver(permissions []string) *StaticResolver {
	return &StaticResolver{permissions: permissions}
}

func NewFailingResolver(err error) *StaticResolver {
	return &StaticResolver{err: err}
}

func (r *StaticResolver) Permissions(context.Context, string, string) ([]string, error) {
	if r.err != nil {
		return nil, r.err
	}
	return append([]string(nil), r.permissions...), nil
}

var ErrIdentityUnavailable = errors.New("adk: caller identity could not be resolved")
