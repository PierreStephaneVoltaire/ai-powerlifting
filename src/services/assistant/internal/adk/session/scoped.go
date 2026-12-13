package session

import (
	"context"
	"encoding/json"
	"google.golang.org/adk/v2/session"
	"strings"
)

const (
	appPrefix  = "app:"
	userPrefix = "user:"
	tempPrefix = "temp:"
)

type scoped struct {
	app  map[string]any
	user map[string]any
}

func splitState(delta map[string]any) (scoped, map[string]any) {
	result := scoped{app: map[string]any{}, user: map[string]any{}}
	session := map[string]any{}
	for key, value := range delta {
		switch {
		case strings.HasPrefix(key, tempPrefix):
		case strings.HasPrefix(key, appPrefix):
			result.app[strings.TrimPrefix(key, appPrefix)] = value
		case strings.HasPrefix(key, userPrefix):
			result.user[strings.TrimPrefix(key, userPrefix)] = value
		default:
			session[key] = value
		}
	}
	return result, session
}

func (s scoped) empty() bool {
	return len(s.app) == 0 && len(s.user) == 0
}

func (s *Service) saveScoped(ctx context.Context, conn conn, appName, userID string, delta scoped) error {
	if delta.empty() {
		return nil
	}
	if len(delta.app) > 0 {
		if _, err := conn.Exec(ctx, `
			INSERT INTO adk_app_state (app_name, state) VALUES ($1, $2)
			ON CONFLICT (app_name) DO UPDATE SET state = adk_app_state.state || EXCLUDED.state`,
			appName, mustEncode(delta.app)); err != nil {
			return err
		}
	}
	if len(delta.user) > 0 {
		if _, err := conn.Exec(ctx, `
			INSERT INTO adk_user_state (app_name, user_id, state) VALUES ($1, $2, $3)
			ON CONFLICT (app_name, user_id) DO UPDATE SET state = adk_user_state.state || EXCLUDED.state`,
			appName, userID, mustEncode(delta.user)); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) loadScoped(ctx context.Context, conn conn, appName, userID string) (scoped, error) {
	result := scoped{app: map[string]any{}, user: map[string]any{}}
	var raw []byte
	err := conn.QueryRow(ctx, `SELECT state FROM adk_app_state WHERE app_name = $1`, appName).Scan(&raw)
	if err == nil && len(raw) > 0 {
		if err := decodeInto(raw, &result.app); err != nil {
			return scoped{}, err
		}
	}
	raw = nil
	err = conn.QueryRow(ctx, `SELECT state FROM adk_user_state WHERE app_name = $1 AND user_id = $2`, appName, userID).Scan(&raw)
	if err == nil && len(raw) > 0 {
		if err := decodeInto(raw, &result.user); err != nil {
			return scoped{}, err
		}
	}
	return result, nil
}

func decodeInto(raw []byte, into *map[string]any) error {
	decoded := map[string]any{}
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return err
	}
	*into = decoded
	return nil
}
func (s *Service) viewState(ctx context.Context, conn conn, appName, userID string, session map[string]any) (map[string]any, error) {
	scoped, err := s.loadScoped(ctx, conn, appName, userID)
	if err != nil {
		return nil, err
	}
	merged := map[string]any{}
	for key, value := range session {
		merged[key] = value
	}
	for key, value := range scoped.user {
		merged[userPrefix+key] = value
	}
	for key, value := range scoped.app {
		merged[appPrefix+key] = value
	}
	return merged, nil
}

func trimTemp(event *session.Event) *session.Event {
	if len(event.Actions.StateDelta) == 0 {
		return event
	}
	trimmed := &session.Event{}
	*trimmed = *event
	delta := map[string]any{}
	for key, value := range event.Actions.StateDelta {
		if !strings.HasPrefix(key, tempPrefix) {
			delta[key] = value
		}
	}
	trimmed.Actions.StateDelta = delta
	return trimmed
}
