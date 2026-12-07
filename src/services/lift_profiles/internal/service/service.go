package service

import (
	"context"
	"errors"
	"net/http"

	"powerlifting/liftprofiles/internal/apperr"
	"powerlifting/liftprofiles/internal/auth"
	"powerlifting/liftprofiles/internal/cache"
	"powerlifting/liftprofiles/internal/contract"
	"powerlifting/liftprofiles/internal/execution"
)

type PromptGateway interface {
	For(athlete, operation string) execution.Inferer
}

type Response struct {
	Status int
	Body   any
}

type Service struct {
	Registry *contract.Registry
	Access   auth.AccessClient
	Prompter PromptGateway
	Handlers map[string]func(context.Context, map[string]any, execution.Inferer) (any, error)
}

func ok(body any) Response { return Response{Status: http.StatusOK, Body: body} }

func (s *Service) Call(ctx context.Context, name string, args map[string]any, caller auth.Caller) (Response, error) {
	op, found := s.Registry.Get(name)
	if !found {
		return Response{}, apperr.UnknownOperation()
	}
	for _, key := range auth.Reserved {
		if _, present := args[key]; present {
			return Response{}, apperr.Forbidden("Reserved authorization fields cannot be supplied")
		}
	}
	access, err := s.Access.Fetch(ctx, name, args, caller)
	if err != nil {
		return Response{}, err
	}
	if op.InternalOnly && !caller.IsBackend() {
		return Response{}, apperr.Forbidden("Operation is internal to the gateway")
	}
	scoped, err := auth.Scope(op, args, caller)
	if err != nil {
		return Response{}, err
	}
	if err = op.ValidateInput(scoped); err != nil {
		return Response{}, apperr.Validation(err.Error())
	}
	if caller.Nested {
		return Response{}, apperr.NestedWithoutExecution()
	}
	handler := s.Handlers[name]
	if handler == nil {
		return Response{}, apperr.ExecutionFailed(http.StatusServiceUnavailable, "Operation rewrite is incomplete")
	}
	if op.Execution != contract.ExecutionAI {
		result, err := handler(ctx, scoped, nil)
		if err != nil {
			return Response{}, err
		}
		if err = op.ValidateResult(result); err != nil {
			return Response{}, apperr.InvalidResult()
		}
		return ok(result), nil
	}
	if caller.Nested {
		return Response{}, apperr.Uncertain("Active domain execution unavailable; do not replay mutations")
	}
	if caller.Person == "" {
		return Response{}, apperr.Forbidden("Verified acting Person required")
	}
	if name == "lift_profile_estimate_stimulus" {
		scoped["_athlete_sex"] = access["athlete_sex"]
	}
	result, err := handler(ctx, scoped, s.prompter(caller.Athlete, name))
	if err != nil {
		return Response{}, err
	}
	if err = op.ValidateResult(result); err != nil {
		return Response{}, apperr.InvalidResult()
	}
	return ok(result), nil
}

func (s *Service) prompter(athlete, operation string) execution.Inferer {
	if s.Prompter == nil {
		return func(context.Context, cache.Request) (map[string]any, error) {
			return nil, errors.New("No prompt gateway configured")
		}
	}
	return s.Prompter.For(athlete, operation)
}
