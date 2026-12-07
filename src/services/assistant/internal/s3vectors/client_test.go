package s3vectors

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/credentials"
)

func TestQuerySignsRequestAndParsesEpochMetadata(t *testing.T) {
	var seenPath, seenAuth string
	var seenBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenPath = r.URL.Path
		seenAuth = r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&seenBody)
		_, _ = w.Write([]byte(`{"vectors":[{"key":"k1","distance":0.12,"metadata":{"source_text":"passage","edition":"2026","effective_date_epoch":1767225600,"page":4,"source_key":"references/federation-rules/ipf/2026.pdf"}}]}`))
	}))
	defer server.Close()

	client := New(Config{
		Region:      "ca-central-1",
		Bucket:      "powerlifting-reference-vectors",
		Index:       "powerlifting-reference",
		BaseURL:     server.URL,
		Credentials: credentials.NewStaticCredentialsProvider("AKIA", "SECRET", ""),
	})
	filter := map[string]any{"$and": []any{map[string]any{"scope": "federation:ipf"}, map[string]any{"effective_date_epoch": map[string]any{"$lte": int64(1767225600)}}}}
	hits, err := client.Query(context.Background(), []float32{0.1, 0.2}, filter, 5)
	if err != nil {
		t.Fatal(err)
	}
	if seenPath != "/QueryVectors" || !strings.Contains(seenAuth, "AWS4-HMAC-SHA256") || !strings.Contains(seenAuth, "/ca-central-1/s3vectors/aws4_request") {
		t.Fatalf("unexpected request path=%s auth=%s", seenPath, seenAuth)
	}
	if seenBody["vectorBucketName"] != "powerlifting-reference-vectors" || seenBody["indexName"] != "powerlifting-reference" || seenBody["filter"] == nil {
		t.Fatalf("unexpected payload %+v", seenBody)
	}
	if len(hits) != 1 || hits[0].Text != "passage" || hits[0].EffectiveAt != "2026-01-01" || hits[0].Page != 4 {
		t.Fatalf("unexpected hits %+v", hits)
	}
}
