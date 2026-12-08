package store

const visibleConversation = `c.athlete_pk = $1 AND (
		(NOT c.shared AND c.owner_person = $2)
		OR (c.shared AND EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.person_pk = $2))
	)`

type HistoryQuery struct {
	ConversationID string
	Athlete        string
	Person         string
	Permissions    []string
	Before         string
	Limit          int
}

func BuildHistory(query HistoryQuery) (string, []any) {
	sql := `SELECT t.id, t.person_pk, t.status, t.request, t.reply, t.summary, t.error, t.created_at, t.required_permissions, c.shared
FROM turns t
JOIN conversations c ON c.id = t.conversation_id
WHERE ` + visibleConversation + `
	AND c.id = $6 AND NOT t.archived
	AND t.required_permissions <@ $3::text[]
	AND ($4 = '' OR (t.created_at, t.id) < (SELECT created_at, id FROM turns WHERE id = $4 AND conversation_id = $6))
ORDER BY t.created_at DESC, t.id DESC
LIMIT $5`
	limit := query.Limit
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	permissions := query.Permissions
	if permissions == nil {
		permissions = []string{}
	}
	return sql, []any{query.Athlete, query.Person, permissions, query.Before, limit, query.ConversationID}
}
