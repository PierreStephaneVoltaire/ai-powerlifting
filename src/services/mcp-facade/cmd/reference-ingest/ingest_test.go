package main

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"

	"powerlifting/mcp-facade/internal/s3vectors"
)

type fakeS3 struct {
	objects map[string]struct {
		version string
		body    []byte
		meta    map[string]string
	}
}

func (f *fakeS3) ListObjectVersions(_ context.Context, in *s3.ListObjectVersionsInput, _ ...func(*s3.Options)) (*s3.ListObjectVersionsOutput, error) {
	var versions []types.ObjectVersion
	prefix := aws.ToString(in.Prefix)
	for key, obj := range f.objects {
		if strings.HasPrefix(key, prefix) {
			versions = append(versions, types.ObjectVersion{
				Key:       aws.String(key),
				VersionId: aws.String(obj.version),
				IsLatest:  aws.Bool(true),
			})
		}
	}
	return &s3.ListObjectVersionsOutput{Versions: versions}, nil
}

func (f *fakeS3) GetObject(_ context.Context, in *s3.GetObjectInput, _ ...func(*s3.Options)) (*s3.GetObjectOutput, error) {
	obj := f.objects[aws.ToString(in.Key)]
	return &s3.GetObjectOutput{
		Body:     io.NopCloser(bytes.NewReader(obj.body)),
		Metadata: obj.meta,
	}, nil
}

type fakeVectorStore struct {
	items   map[string]s3vectors.Vector
	deleted []string
}

func (f *fakeVectorStore) List(context.Context) ([]s3vectors.ListedVector, error) {
	var out []s3vectors.ListedVector
	for key, item := range f.items {
		out = append(out, s3vectors.ListedVector{Key: key, Metadata: item.Metadata})
	}
	return out, nil
}

func (f *fakeVectorStore) Put(_ context.Context, vectors []s3vectors.Vector) error {
	for _, v := range vectors {
		f.items[v.Key] = v
	}
	return nil
}

func (f *fakeVectorStore) Delete(_ context.Context, keys []string) error {
	for _, key := range keys {
		delete(f.items, key)
		f.deleted = append(f.deleted, key)
	}
	return nil
}

func TestIngesterChunksEmbedsMetadataAndDeletesStaleVectors(t *testing.T) {
	store := &fakeVectorStore{
		items: map[string]s3vectors.Vector{
			"stale-key": {Key: "stale-key", Metadata: map[string]any{"source_key": "references/supplements/old.pdf", "content_sha256": "deadbeef"}},
		},
	}
	embedCalls := 0
	job := &ingester{
		s3: &fakeS3{
			objects: map[string]struct {
				version string
				body    []byte
				meta    map[string]string
			}{
				"references/federation-rules/ipf/rulebook-2026-01-01.pdf": {
					version: "v1",
					body:    []byte("pdf-bytes"),
					meta:    map[string]string{"edition": "2026"},
				},
			},
		},
		bucket:  "ref-bucket",
		vectors: store,
		embed: func(_ context.Context, texts []string) ([][]float32, error) {
			embedCalls++
			out := make([][]float32, len(texts))
			for i := range texts {
				out[i] = []float32{0.1, 0.2}
			}
			return out, nil
		},
		extract: func(_ string, consume func(int, string) error) error {
			return consume(1, strings.Repeat("wrist wraps rules ", 100))
		},
		log: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	if err := job.sync(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(store.deleted) != 1 || store.deleted[0] != "stale-key" {
		t.Fatalf("expected stale-key deletion, got %v", store.deleted)
	}
	if len(store.items) < 2 || embedCalls != 1 {
		t.Fatalf("expected chunked vectors and 1 batch embed, got items=%d calls=%d", len(store.items), embedCalls)
	}
	for _, item := range store.items {
		if item.Metadata["scope"] != "federation:ipf" || item.Metadata["federation_id"] != "ipf" || item.Metadata["edition"] != "2026" || item.Metadata["effective_date_epoch"] != int64(1767225600) {
			t.Fatalf("unexpected metadata %+v", item.Metadata)
		}
	}
	if err := job.sync(context.Background()); err != nil {
		t.Fatal(err)
	}
	if embedCalls != 1 {
		t.Fatalf("unchanged pdf must not re-embed, got %d calls", embedCalls)
	}
}
