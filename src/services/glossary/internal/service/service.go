package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"powerlifting/glossary/internal/apperr"
	"powerlifting/glossary/internal/athlete"
	"powerlifting/glossary/internal/auth"
	"powerlifting/glossary/internal/cache"
	"powerlifting/glossary/internal/contract"
	"powerlifting/glossary/internal/execution"
	"powerlifting/glossary/internal/generic"
	"powerlifting/glossary/internal/store"
)

type Invalidator interface {
	BumpAnalysis(ctx context.Context, athlete string)
	InvalidateGlossary(ctx context.Context, athlete string)
	InvalidateCatalog(ctx context.Context)
}

type Service struct {
	Registry *contract.Registry
	Access   auth.AccessClient
	Store    store.Store
	Athletes athlete.Reader
	Prompter PromptGateway
	Generic  *generic.Estimator
	Cache    Invalidator
	Now      func() time.Time

	writes   map[string]handler
	planners map[string]planner
}

type PromptGateway interface {
	For(athlete, operation string) execution.Inferer
}

type Response struct {
	Status int
	Body   any
}

type call struct {
	operation *contract.Operation
	arguments map[string]any
	caller    auth.Caller
}

func (c call) athlete() string { return c.caller.Athlete }

func (c call) text(key string) string {
	value, _ := c.arguments[key].(string)
	return value
}

type handler func(ctx context.Context, c call) (map[string]any, error)

type plan struct {
	run    execution.Run
	finish func(ctx context.Context, err error)
}

type planner func(ctx context.Context, c call) (plan, error)

func New(s *Service) (*Service, error) {
	s.writes = map[string]handler{
		"exercise_upsert":    s.upsert,
		"exercise_archive":   s.archive(true),
		"exercise_unarchive": s.archive(false),
		"exercise_remove":    s.remove,
		"exercise_set_e1rm":  s.setE1RM,
	}
	s.planners = map[string]planner{
		batchOperation:    s.planBatch,
		generic.Operation: s.planGeneric,
	}
	for _, operation := range s.Registry.All() {
		_, deterministic := s.writes[operation.Name]
		_, ai := s.planners[operation.Name]
		if operation.Name != "exercise_get_glossary" && !deterministic && !ai {
			return nil, fmt.Errorf("no handler for %s", operation.Name)
		}
	}
	return s, nil
}

func ok(body any) Response { return Response{Status: http.StatusOK, Body: body} }

func (s *Service) timestamp() string { return s.Now().UTC().Format(time.RFC3339Nano) }

func newID() string {
	raw := make([]byte, 16)
	_, _ = rand.Read(raw)
	return hex.EncodeToString(raw)
}

func (s *Service) Call(ctx context.Context, name string, arguments map[string]any, caller auth.Caller) (Response, error) {
	operation, found := s.Registry.Get(name)
	if !found {
		return Response{}, apperr.UnknownOperation()
	}
	for _, key := range auth.Reserved {
		if _, present := arguments[key]; present {
			return Response{}, apperr.Forbidden("Reserved authorization fields cannot be supplied")
		}
	}
	if err := s.Access.Fetch(ctx, name, arguments, caller); err != nil {
		return Response{}, err
	}
	scoped, err := auth.Scope(operation, arguments, caller)
	if err != nil {
		return Response{}, err
	}
	if err := operation.ValidateInput(scoped); err != nil {
		return Response{}, apperr.Validation(err.Error())
	}
	if caller.Nested {
		return Response{}, apperr.NestedWithoutExecution()
	}
	current := call{operation: operation, arguments: scoped, caller: caller}
	if operation.Execution == contract.ExecutionAI {
		if caller.Nested {
			return Response{}, apperr.Uncertain("Active domain execution unavailable; do not replay mutations")
		}
		return s.start(ctx, current)
	}
	result, err := s.deterministic(ctx, current)
	if err != nil {
		return Response{}, err
	}
	if err := operation.ValidateResult(result); err != nil {
		slog.WarnContext(ctx, "invalid result", "operation", name, "error", err.Error())
		return Response{}, apperr.InvalidResult()
	}
	return ok(result), nil
}

func (s *Service) deterministic(ctx context.Context, c call) (map[string]any, error) {
	write, writes := s.writes[c.operation.Name]
	if !writes {
		return s.list(ctx, c)
	}
	result, err := write(ctx, c)
	if err != nil {
		return nil, err
	}
	s.touched(ctx, c.athlete())
	return result, nil
}

func (s *Service) touched(ctx context.Context, athlete string) {
	s.Cache.BumpAnalysis(ctx, athlete)
	s.Cache.InvalidateGlossary(ctx, athlete)
}

func (s *Service) prompter(c call) execution.Inferer {
	if s.Prompter == nil {
		return func(context.Context, cache.Request) (map[string]any, error) {
			return nil, errors.New("No prompt gateway configured")
		}
	}
	return s.Prompter.For(c.athlete(), c.operation.Name)
}

func (s *Service) start(ctx context.Context, c call) (Response, error) {
	prepared, err := s.planners[c.operation.Name](ctx, c)
	if err != nil {
		return Response{}, err
	}
	result, err := prepared.run(ctx, s.prompter(c))
	if prepared.finish != nil {
		prepared.finish(context.WithoutCancel(ctx), err)
	}
	if err != nil {
		return Response{}, err
	}
	if err := c.operation.ValidateResult(result); err != nil {
		slog.WarnContext(ctx, "invalid result", "operation", c.operation.Name, "error", err.Error())
		return Response{}, apperr.InvalidResult()
	}
	return ok(result), nil
}
