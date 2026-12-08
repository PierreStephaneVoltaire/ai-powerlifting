package activities

import (
	"context"
	"errors"
	"testing"

	"powerlifting/assistant/internal/store"
)

func TestCommandsChangeSavedAndModelHistory(t *testing.T) {
	s, ref := assistantTestStore(t)
	ctx := context.Background()
	insert := func(id string, compact bool) error {
		return s.InsertTurn(ctx, store.Turn{
			ID: id, WorkflowID: id, ConversationID: ref.ID, PersonPK: ref.Owner,
			Status: "queued", Request: []byte(`{"messages":[{"role":"user","content":"Previous question"}]}`), Compact: compact,
		})
	}
	if err := insert("old", false); err != nil {
		t.Fatal(err)
	}
	if err := s.ClearHistory(ctx, ref); !errors.Is(err, store.ErrConversationBusy) {
		t.Fatalf("clear during active turn: %v", err)
	}
	if err := s.CompleteTurn(ctx, store.Completion{TurnID: "old", Status: "succeeded", Reply: "original reply"}); err != nil {
		t.Fatal(err)
	}
	if err := insert("digest", true); err != nil {
		t.Fatal(err)
	}
	if err := insert("overlap", false); !errors.Is(err, store.ErrConversationBusy) {
		t.Fatalf("send during compaction: %v", err)
	}
	done := store.Completion{TurnID: "digest", Status: "succeeded", Reply: "saved summary", RequiredPermissions: []string{"program:read"}, CompactedTurns: []string{"old"}}
	for range 2 {
		if err := s.CompleteTurn(ctx, done); err != nil {
			t.Fatal(err)
		}
	}
	query := store.HistoryQuery{ConversationID: ref.ID, Person: ref.Owner, Athlete: ref.Athlete, Permissions: done.RequiredPermissions}
	history, err := s.History(ctx, query)
	if err != nil || len(history) != 1 || history[0].Reply != "saved summary" {
		t.Fatalf("compacted history: %v %v", history, err)
	}
	query.Permissions = nil
	if history, err = s.History(ctx, query); err != nil || len(history) != 0 {
		t.Fatalf("summary permissions: %v %v", history, err)
	}
	if err := s.ClearHistory(ctx, ref); err != nil {
		t.Fatal(err)
	}
	query.Permissions = done.RequiredPermissions
	if history, err = s.History(ctx, query); err != nil || len(history) != 0 {
		t.Fatalf("cleared history: %v %v", history, err)
	}
	if _, err := s.Turn(ctx, "digest"); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("archived job: %v", err)
	}
	if err := insert("next", false); err != nil {
		t.Fatal(err)
	}
	query.Before = "next"
	if history, err = s.History(ctx, query); err != nil || len(history) != 0 {
		t.Fatalf("model saw cleared history: %v %v", history, err)
	}
}

func TestCancelledCompactionPreservesPreviousTurns(t *testing.T) {
	s, ref := assistantTestStore(t)
	ctx := context.Background()
	for _, id := range []string{"prior", "summary"} {
		turn := store.Turn{ID: id, ConversationID: ref.ID, PersonPK: ref.Owner, WorkflowID: id,
			Status: "queued", Request: []byte("{}"), Compact: id == "summary"}
		if err := s.InsertTurn(ctx, turn); err != nil {
			t.Fatal(err)
		}
		if id == "prior" {
			if err := s.CompleteTurn(ctx, store.Completion{TurnID: id, Status: "succeeded", Reply: "original"}); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := s.CancelTurn(ctx, "summary"); err != nil {
		t.Fatal(err)
	}
	if err := s.CompleteTurn(ctx, store.Completion{TurnID: "summary", Status: "succeeded", Reply: "late", CompactedTurns: []string{"prior"}}); err != nil {
		t.Fatal(err)
	}
	if turn, err := s.Turn(ctx, "prior"); err != nil || turn.Reply != "original" {
		t.Fatalf("original lost: %v", err)
	}
	if turn, err := s.Turn(ctx, "summary"); err != nil || turn.Status != "cancelled" || turn.Reply != "" {
		t.Fatalf("cancelled summary published: %v", err)
	}
}
