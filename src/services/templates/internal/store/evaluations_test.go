package store

import "testing"

func TestEvaluationKeySeparatesPersonAndTemplate(t *testing.T) {
	first := evaluationKey("person/one", "template#1")
	second := evaluationKey("person/two", "template#1")
	if first == second || first != "template-evaluations/person%2Fone/template%231.json" {
		t.Fatalf("unexpected evaluation keys %q and %q", first, second)
	}
}
