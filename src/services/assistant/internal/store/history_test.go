package store

import (
	"strings"
	"testing"
)

func TestHistoryAppliesVisibilityAndPermissions(t *testing.T) {
	sql, args := BuildHistory(HistoryQuery{ConversationID: "powerlifting:a1:discord:c", Athlete: "a1", Person: "p2", Permissions: []string{"goals:read"}, Limit: 500})
	where, order := strings.Index(sql, "WHERE"), strings.Index(sql, "ORDER BY")
	if !strings.Contains(sql[where:order], "t.required_permissions <@ $3::text[]") || !strings.Contains(sql[where:order], "participants") {
		t.Fatalf("history filter incomplete:\n%s", sql)
	}
	if args[4] != 20 || args[5] != "powerlifting:a1:discord:c" {
		t.Fatalf("args: %#v", args)
	}
}

func TestParseConversationID(t *testing.T) {
	discord, err := ParseConversationID("powerlifting:a1:discord:chan9")
	if err != nil || !discord.Shared || discord.Athlete != "a1" || discord.Scope != "chan9" {
		t.Fatalf("discord: %+v %v", discord, err)
	}
	web, err := ParseConversationID("powerlifting:a1:web:p2:session:2026-01-01")
	if err != nil || web.Shared || web.Owner != "p2" || web.Scope != "session:2026-01-01" {
		t.Fatalf("web: %+v %v", web, err)
	}
	for _, bad := range []string{"", "powerlifting:a1", "other:a1:discord:c", "powerlifting:a1:web:p2", "powerlifting:a1:slack:c", "powerlifting::discord:c", "powerlifting:a1:discord:c:extra"} {
		if _, err := ParseConversationID(bad); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
}
