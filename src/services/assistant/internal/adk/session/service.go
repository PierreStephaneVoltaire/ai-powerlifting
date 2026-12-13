package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"iter"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	pgconn "github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/adk/v2/session"
)

var ErrNotFound = session.ErrNotFound

type conn interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Release()
}

type Store interface {
	Acquire(ctx context.Context) (conn, error)
}

type Pool struct{ *pgxpool.Pool }

func (p Pool) Acquire(ctx context.Context) (conn, error) { return p.Pool.Acquire(ctx) }

type Service struct {
	pool Store
}

func NewService(pool Store) *Service {
	return &Service{pool: pool}
}

func (s *Service) Create(ctx context.Context, req *session.CreateRequest) (*session.CreateResponse, error) {
	if req == nil {
		return nil, errors.New("session: create request is required")
	}
	if req.AppName == "" || req.UserID == "" {
		return nil, errors.New("session: app name and user id are required")
	}
	sessionID := strings.TrimSpace(req.SessionID)
	if sessionID == "" {
		sessionID = newID()
	}
	now := time.Now().UTC()
	state := map[string]any{}
	maps.Copy(state, req.State)
	encoded, err := json.Marshal(state)
	if err != nil {
		return nil, err
	}
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Release()
	scoped, sessionDelta := splitState(req.State)
	_, err = conn.Exec(ctx, `
		INSERT INTO adk_sessions (app_name, user_id, session_id, state, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6)`,
		req.AppName, req.UserID, sessionID, encoded, now, now)
	if err != nil {
		return nil, err
	}
	if err := s.saveScoped(ctx, conn, req.AppName, req.UserID, scoped); err != nil {
		return nil, err
	}
	merged, err := s.viewState(ctx, conn, req.AppName, req.UserID, sessionDelta)
	if err != nil {
		return nil, err
	}
	return &session.CreateResponse{Session: &stored{
		appName: req.AppName, userID: req.UserID, sessionID: sessionID,
		state: merged, updatedAt: now,
	}}, nil
}

func (s *Service) Get(ctx context.Context, req *session.GetRequest) (*session.GetResponse, error) {
	if req == nil || req.AppName == "" || req.UserID == "" || req.SessionID == "" {
		return nil, fmt.Errorf("%w: app name, user id and session id are required", session.ErrNotFound)
	}
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Release()

	sess, err := s.load(ctx, conn, req.AppName, req.UserID, req.SessionID, req.NumRecentEvents, req.After, req.ExcludeEvents)
	if err != nil {
		return nil, err
	}
	return &session.GetResponse{Session: sess}, nil
}

func (s *Service) load(ctx context.Context, conn conn, appName, userID, sessionID string, recent int, after time.Time, excludeEvents bool) (*stored, error) {
	var (
		state     []byte
		updatedAt time.Time
	)
	err := conn.QueryRow(ctx, `
		SELECT state, updated_at FROM adk_sessions
		WHERE app_name = $1 AND user_id = $2 AND session_id = $3`,
		appName, userID, sessionID).Scan(&state, &updatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("%w: %q", session.ErrNotFound, sessionID)
	}
	if err != nil {
		return nil, err
	}

	decoded := map[string]any{}
	if len(state) > 0 {
		if err := json.Unmarshal(state, &decoded); err != nil {
			return nil, err
		}
	}
	merged, err := s.viewState(ctx, conn, appName, userID, decoded)
	if err != nil {
		return nil, err
	}
	result := &stored{appName: appName, userID: userID, sessionID: sessionID, state: merged, updatedAt: updatedAt}
	if excludeEvents {
		return result, nil
	}

	loaded, err := s.loadEvents(ctx, conn, appName, userID, sessionID, recent, after)
	if err != nil {
		return nil, err
	}
	result.events = loaded
	return result, nil
}

func (s *Service) loadEvents(ctx context.Context, conn conn, appName, userID, sessionID string, recent int, after time.Time) (events, error) {
	args := []any{appName, userID, sessionID}
	query := `SELECT event FROM adk_events
		WHERE app_name = $1 AND user_id = $2 AND session_id = $3`
	if !after.IsZero() {
		args = append(args, after.UTC())
		query += fmt.Sprintf(" AND created_at >= $%d", len(args))
	}
	if recent > 0 {
		args = append(args, recent)
		query += fmt.Sprintf(" ORDER BY seq DESC LIMIT $%d", len(args))
	} else {
		query += " ORDER BY seq ASC"
	}
	rows, err := conn.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	loaded := events{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		event := &session.Event{}
		if err := json.Unmarshal(raw, event); err != nil {
			return nil, err
		}
		loaded = append(loaded, event)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if recent > 0 {
		slices.Reverse(loaded)
	}
	return loaded, nil
}
func (s *Service) List(ctx context.Context, req *session.ListRequest) (*session.ListResponse, error) {
	if req == nil || req.AppName == "" {
		return nil, fmt.Errorf("%w: app name is required", session.ErrNotFound)
	}
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Release()

	type sessionRow struct {
		userID    string
		sessionID string
		state     []byte
		updatedAt time.Time
	}
	query := `
		SELECT user_id, session_id, state, updated_at FROM adk_sessions
		WHERE app_name = $1`
	args := []any{req.AppName}
	if req.UserID != "" {
		args = append(args, req.UserID)
		query += fmt.Sprintf(" AND user_id = $%d", len(args))
	}
	query += " ORDER BY updated_at ASC, user_id ASC, session_id ASC"

	rows, err := conn.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	var listed []sessionRow
	for rows.Next() {
		var row sessionRow
		if err := rows.Scan(&row.userID, &row.sessionID, &row.state, &row.updatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		listed = append(listed, row)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	sessions := []session.Session{}
	for _, row := range listed {
		decoded := map[string]any{}
		if len(row.state) > 0 {
			if err := json.Unmarshal(row.state, &decoded); err != nil {
				return nil, err
			}
		}
		merged, err := s.viewState(ctx, conn, req.AppName, row.userID, decoded)
		if err != nil {
			return nil, err
		}
		loaded, err := s.loadEvents(ctx, conn, req.AppName, row.userID, row.sessionID, 0, time.Time{})
		if err != nil {
			return nil, err
		}
		sessions = append(sessions, &stored{
			appName: req.AppName, userID: row.userID, sessionID: row.sessionID,
			state: merged, events: loaded, updatedAt: row.updatedAt,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &session.ListResponse{Sessions: sessions}, nil
}

func (s *Service) Delete(ctx context.Context, req *session.DeleteRequest) error {
	if req == nil || req.AppName == "" || req.UserID == "" || req.SessionID == "" {
		return fmt.Errorf("%w: app name, user id and session id are required", session.ErrNotFound)
	}
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	tag, err := conn.Exec(ctx, `
		DELETE FROM adk_sessions WHERE app_name = $1 AND user_id = $2 AND session_id = $3`,
		req.AppName, req.UserID, req.SessionID)
	if err != nil {
		return err
	}
	if _, err := conn.Exec(ctx, `
		DELETE FROM adk_events WHERE app_name = $1 AND user_id = $2 AND session_id = $3`,
		req.AppName, req.UserID, req.SessionID); err != nil {
		return err
	}
	_ = tag
	return nil
}

func (s *Service) AppendEvent(ctx context.Context, current session.Session, event *session.Event) error {
	if current == nil || event == nil {
		return errors.New("session: session and event are required")
	}
	if event.Partial {
		return nil
	}
	if event.ID == "" {
		event.ID = newID()
	}
	if event.Timestamp.IsZero() {
		event.Timestamp = time.Now().UTC()
	}
	event = trimTemp(event)
	identity, ok := current.(*stored)
	if !ok {
		return fmt.Errorf("session: unexpected session type %T", current)
	}

	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	var exists bool
	if err := conn.QueryRow(ctx, `
		SELECT true FROM adk_sessions
		WHERE app_name = $1 AND user_id = $2 AND session_id = $3`,
		identity.appName, identity.userID, identity.sessionID).Scan(&exists); err != nil {
		return fmt.Errorf("%w: %q", session.ErrNotFound, identity.sessionID)
	}

	encoded := mustEncode(event)
	_, err = conn.Exec(ctx, `
		INSERT INTO adk_events (app_name, user_id, session_id, seq, event_id, created_at, event)
		VALUES ($1, $2, $3,
			coalesce((SELECT max(seq) FROM adk_events
			          WHERE app_name = $1 AND user_id = $2 AND session_id = $3), -1) + 1,
			$4, $5, $6)`,
		identity.appName, identity.userID, identity.sessionID,
		event.ID, event.Timestamp.UTC(), encoded)
	if err != nil {
		return err
	}

	identity.append(event)
	if len(event.Actions.StateDelta) > 0 {
		scoped, sessionDelta := splitState(event.Actions.StateDelta)
		if err := s.saveScoped(ctx, conn, identity.appName, identity.userID, scoped); err != nil {
			return err
		}
		identity.mu.Lock()
		for key, value := range sessionDelta {
			identity.state[key] = value
		}
		next := mustEncode(identity.state)
		identity.mu.Unlock()
		_, err = conn.Exec(ctx, `
			UPDATE adk_sessions SET state = $4, updated_at = $5
			WHERE app_name = $1 AND user_id = $2 AND session_id = $3`,
			identity.appName, identity.userID, identity.sessionID,
			next, event.Timestamp.UTC())
		return err
	}
	identity.mu.Lock()
	identity.updatedAt = event.Timestamp
	identity.mu.Unlock()
	_, err = conn.Exec(ctx, `
		UPDATE adk_sessions SET updated_at = $4
		WHERE app_name = $1 AND user_id = $2 AND session_id = $3`,
		identity.appName, identity.userID, identity.sessionID, event.Timestamp.UTC())
	return err
}

func mustEncode(value any) []byte {
	encoded, err := json.Marshal(value)
	if err != nil {
		return []byte("{}")
	}
	return encoded
}

type stored struct {
	appName   string
	userID    string
	sessionID string
	state     map[string]any
	events    events
	updatedAt time.Time

	mu sync.Mutex
}

func (s *stored) ID() string      { return s.sessionID }
func (s *stored) AppName() string { return s.appName }
func (s *stored) UserID() string  { return s.userID }

func (s *stored) State() session.State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return &mutableState{values: maps.Clone(s.state)}
}

func (s *stored) Events() session.Events {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.events
}

func (s *stored) LastUpdateTime() time.Time { return s.updatedAt }

func (s *stored) append(event *session.Event) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.events = append(s.events, event)
	s.updatedAt = event.Timestamp
}

type events []*session.Event

func (e events) All() iter.Seq[*session.Event] {
	return slices.Values(e)
}

func (e events) Len() int { return len(e) }

func (e events) At(i int) *session.Event {
	if i < 0 || i >= len(e) {
		return nil
	}
	return e[i]
}

type mutableState struct{ values map[string]any }

func (m *mutableState) Get(key string) (any, error) {
	value, ok := m.values[key]
	if !ok {
		return nil, session.ErrStateKeyNotExist
	}
	return value, nil
}

func (m *mutableState) Set(key string, value any) error {
	m.values[key] = value
	return nil
}

func (m *mutableState) All() iter.Seq2[string, any] {
	return maps.All(m.values)
}
