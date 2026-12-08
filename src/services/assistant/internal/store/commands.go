package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

var ErrConversationBusy = errors.New("finish the active turn or resolve its proposals before changing conversation history")

func lockConversation(ctx context.Context, tx pgx.Tx, id string) error {
	var locked string
	return tx.QueryRow(ctx, "SELECT id FROM conversations WHERE id=$1 FOR UPDATE", id).Scan(&locked)
}

func checkConversationBusy(ctx context.Context, tx pgx.Tx, id string, managing bool) error {
	var busy bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (
        SELECT 1 FROM turns WHERE conversation_id=$1 AND NOT archived AND status IN ('queued','running')
        AND ($2 OR is_compaction)
    ) OR ($2 AND EXISTS (
        SELECT 1 FROM proposals WHERE conversation_id=$1 AND state IN ('pending','approved','committing')
    ))`, id, managing).Scan(&busy)
	if err == nil && busy {
		return ErrConversationBusy
	}
	return err
}

func (s *Store) InsertTurn(ctx context.Context, turn Turn) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if err := lockConversation(ctx, tx, turn.ConversationID); err != nil {
			return err
		}
		if err := checkConversationBusy(ctx, tx, turn.ConversationID, turn.Compact); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO turns (id,conversation_id,person_pk,workflow_id,status,request,is_compaction)
            VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
			turn.ID, turn.ConversationID, turn.PersonPK, turn.WorkflowID, turn.Status, turn.Request, turn.Compact)
		return err
	})
}

func (s *Store) ClearHistory(ctx context.Context, ref ConversationRef) error {
	if ref.Kind != "web" || ref.Shared {
		return ErrBadConversationID
	}
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if err := lockConversation(ctx, tx, ref.ID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			return err
		}
		if err := checkConversationBusy(ctx, tx, ref.ID, true); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE turns SET archived=true WHERE conversation_id=$1 AND NOT archived`, ref.ID)
		return err
	})
}

func (s *Store) completeCompaction(ctx context.Context, done Completion) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		var conversation string
		err := tx.QueryRow(ctx, `UPDATE turns SET status='succeeded',reply=$2,summary=$3,
            required_permissions=COALESCE($4,'{}'::text[]),updated_at=now()
            WHERE id=$1 AND is_compaction AND NOT archived AND status IN ('queued','running')
            RETURNING conversation_id`, done.TurnID, done.Reply, done.Summary, done.RequiredPermissions).Scan(&conversation)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE turns SET archived=true WHERE conversation_id=$1 AND id=ANY($2::text[]) AND id<>$3`,
			conversation, done.CompactedTurns, done.TurnID)
		return err
	})
}
