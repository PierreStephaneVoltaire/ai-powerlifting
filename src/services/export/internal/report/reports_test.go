package report

import (
	"reflect"
	"testing"
)

func TestCachedReportsRespectAnalysisPermissionAndCurrentBlock(t *testing.T) {
	if got := CachedReports("current", nil, nil, map[string]any{"permissions": []any{"analytics:read"}}); !reflect.DeepEqual(got, []string{"analytics.correlation", "analytics.block_evaluation"}) {
		t.Fatal(got)
	}
	if got := CachedReports("current", nil, nil, map[string]any{"permissions": []any{"program:read"}}); len(got) != 0 {
		t.Fatal(got)
	}
	if got := CachedReports("current", nil, nil, map[string]any{"is_self": true}); len(got) != 2 {
		t.Fatal(got)
	}
	if got := CachedReports("old", nil, nil, nil); len(got) != 0 {
		t.Fatal(got)
	}
}
