package markdown

import (
	"strings"
	"testing"
)

func TestProgramMarkdownRendersLastMealCategoriesAndOmitsBlank(t *testing.T) {
	cases := []struct {
		name  string
		meal  any
		want  string
		noTag bool
	}{
		{"within_4h", "within_4h", "Last meal: within 4h", false},
		{"4_to_8h", "4_to_8h", "Last meal: 4–8h ago", false},
		{"8_to_12h", "8_to_12h", "Last meal: 8–12h ago", false},
		{"12_to_24h", "12_to_24h", "Last meal: 12–24h ago", false},
		{"none", "none", "Last meal: none (no full meal in 24h)", false},
		{"blank_empty", "", "", true},
		{"blank_nil", nil, "", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			wellness := M{"sleep": 4, "soreness": 3, "mood": 4, "stress": 4, "energy": 3}
			if tc.meal != nil {
				wellness["last_meal"] = tc.meal
			}
			program := M{
				"sessions": []any{M{
					"date": "2026-12-23", "week_number": 1, "status": "completed",
					"wellness": wellness,
				}},
			}
			text, err := Render(Input{Program: program})
			if err != nil {
				t.Fatal(err)
			}
			if tc.noTag {
				if strings.Contains(text, "Last meal:") {
					t.Fatalf("unexpected Last meal tag in %s", text)
				}
				return
			}
			if !strings.Contains(text, tc.want) {
				t.Fatalf("missing %q in %s", tc.want, text)
			}
		})
	}
}
