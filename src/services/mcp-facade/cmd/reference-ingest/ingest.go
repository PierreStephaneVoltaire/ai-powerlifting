package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path"
	"regexp"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	pdf "github.com/ledongthuc/pdf"

	"powerlifting/mcp-facade/internal/s3vectors"
)

const (
	passageSize    = 1200
	passageOverlap = 150
	embedBatchSize = 32
	deleteBatchMax = 500
)

var datePattern = regexp.MustCompile(`\b(20\d{2}-\d{2}-\d{2})\b`)
var yearPattern = regexp.MustCompile(`\b(20\d{2})\b`)

type collection struct {
	name   string
	prefix string
	scope  string
}

var collections = []collection{
	{name: "supplements", prefix: "references/supplements/", scope: "supplements"},
	{name: "federations", prefix: "references/federation-rules/", scope: "federation:*"},
}

type s3Reader interface {
	ListObjectVersions(ctx context.Context, params *s3.ListObjectVersionsInput, optFns ...func(*s3.Options)) (*s3.ListObjectVersionsOutput, error)
	GetObject(ctx context.Context, params *s3.GetObjectInput, optFns ...func(*s3.Options)) (*s3.GetObjectOutput, error)
}

type vectorStore interface {
	List(ctx context.Context) ([]s3vectors.ListedVector, error)
	Put(ctx context.Context, vectors []s3vectors.Vector) error
	Delete(ctx context.Context, keys []string) error
}

type embedder func(ctx context.Context, texts []string) ([][]float32, error)

type extractedPassage struct {
	text string
	page int
}

type ingester struct {
	s3      s3Reader
	bucket  string
	vectors vectorStore
	embed   embedder
	extract func(filePath string, consume func(int, string) error) error
	log     *slog.Logger
}

type existingDoc struct {
	sha256 string
	keys   []string
}

func (in *ingester) sync(ctx context.Context) error {
	listed, err := in.vectors.List(ctx)
	if err != nil {
		return fmt.Errorf("list vectors: %w", err)
	}
	indexed := map[string]*existingDoc{}
	for _, item := range listed {
		sourceKey, _ := item.Metadata["source_key"].(string)
		if sourceKey == "" {
			continue
		}
		entry := indexed[sourceKey]
		if entry == nil {
			entry = &existingDoc{}
			indexed[sourceKey] = entry
		}
		if sha, _ := item.Metadata["content_sha256"].(string); sha != "" && entry.sha256 == "" {
			entry.sha256 = sha
		}
		entry.keys = append(entry.keys, item.Key)
	}

	seen := map[string]bool{}
	var failed bool
	for _, col := range collections {
		objects, err := in.currentPDFs(ctx, col)
		if err != nil {
			return fmt.Errorf("list s3 %s: %w", col.name, err)
		}
		for key, versionID := range objects {
			seen[key] = true
			if err := in.syncDocument(ctx, col, key, versionID, indexed[key]); err != nil {
				in.log.Error("document sync failed", "collection", col.name, "error", err)
				failed = true
			}
		}
	}

	var staleKeys []string
	for sourceKey, entry := range indexed {
		if !seen[sourceKey] {
			staleKeys = append(staleKeys, entry.keys...)
		}
	}
	if err := in.deleteKeys(ctx, staleKeys); err != nil {
		return fmt.Errorf("delete stale vectors: %w", err)
	}
	if failed {
		return errors.New("one or more reference documents failed")
	}
	in.log.Info("reference ingest complete", "documents", len(seen), "deleted_stale", len(staleKeys))
	return nil
}

func (in *ingester) currentPDFs(ctx context.Context, col collection) (map[string]string, error) {
	objects := map[string]string{}
	var keyMarker, versionMarker *string
	for {
		out, err := in.s3.ListObjectVersions(ctx, &s3.ListObjectVersionsInput{
			Bucket:          aws.String(in.bucket),
			Prefix:          aws.String(col.prefix),
			KeyMarker:       keyMarker,
			VersionIdMarker: versionMarker,
		})
		if err != nil {
			return nil, err
		}
		for _, v := range out.Versions {
			if !aws.ToBool(v.IsLatest) {
				continue
			}
			key := aws.ToString(v.Key)
			if !strings.HasSuffix(strings.ToLower(key), ".pdf") {
				continue
			}
			objects[key] = aws.ToString(v.VersionId)
		}
		if !aws.ToBool(out.IsTruncated) {
			return objects, nil
		}
		keyMarker = out.NextKeyMarker
		versionMarker = out.NextVersionIdMarker
	}
}

func (in *ingester) syncDocument(ctx context.Context, col collection, key, versionID string, existing *existingDoc) error {
	scope, federationID, err := scopeForKey(col, key)
	if err != nil {
		return err
	}
	obj, err := in.s3.GetObject(ctx, &s3.GetObjectInput{
		Bucket:    aws.String(in.bucket),
		Key:       aws.String(key),
		VersionId: optionalString(versionID),
	})
	if err != nil {
		return err
	}
	defer obj.Body.Close()

	tmp, err := os.CreateTemp("", "ref-*.pdf")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	defer os.Remove(tmpPath)

	hasher := sha256.New()
	if _, err := io.Copy(io.MultiWriter(tmp, hasher), obj.Body); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	contentSHA := hex.EncodeToString(hasher.Sum(nil))
	if existing != nil && existing.sha256 == contentSHA && len(existing.keys) > 0 {
		return nil
	}

	edition, effectiveDate, effectiveEpoch := parseDocumentMetadata(key, obj.Metadata)
	var passages []extractedPassage
	extractFn := in.extract
	if extractFn == nil {
		extractFn = extractPages
	}
	if err := extractFn(tmpPath, func(pageNo int, pageText string) error {
		for _, chunk := range splitPassages(pageText, passageSize, passageOverlap) {
			passages = append(passages, extractedPassage{text: chunk, page: pageNo})
		}
		return nil
	}); err != nil {
		return err
	}
	if len(passages) == 0 {
		return errors.New("pdf contains no extractable text")
	}

	var putKeys []string
	for start := 0; start < len(passages); start += embedBatchSize {
		end := start + embedBatchSize
		if end > len(passages) {
			end = len(passages)
		}
		batch := passages[start:end]
		texts := make([]string, len(batch))
		for i, p := range batch {
			texts[i] = p.text
		}
		embeddings, err := in.embed(ctx, texts)
		if err != nil {
			return err
		}
		if len(embeddings) != len(batch) {
			return errors.New("embedding batch length mismatch")
		}
		vectors := make([]s3vectors.Vector, len(batch))
		for i, p := range batch {
			idx := start + i
			vKey := vectorKey(key, contentSHA, idx)
			putKeys = append(putKeys, vKey)
			meta := map[string]any{
				"source_text":    p.text,
				"collection":     col.name,
				"scope":          scope,
				"source_key":     key,
				"content_sha256": contentSHA,
				"page":           p.page,
			}
			if federationID != "" {
				meta["federation_id"] = federationID
			}
			if edition != "" {
				meta["edition"] = edition
			}
			if effectiveDate != "" {
				meta["effective_date"] = effectiveDate
			}
			if effectiveEpoch > 0 {
				meta["effective_date_epoch"] = effectiveEpoch
			}
			vectors[i] = s3vectors.Vector{Key: vKey, Values: embeddings[i], Metadata: meta}
		}
		if err := in.vectors.Put(ctx, vectors); err != nil {
			return err
		}
	}

	if existing != nil && len(existing.keys) > 0 {
		keep := map[string]bool{}
		for _, k := range putKeys {
			keep[k] = true
		}
		var obsolete []string
		for _, k := range existing.keys {
			if !keep[k] {
				obsolete = append(obsolete, k)
			}
		}
		if err := in.deleteKeys(ctx, obsolete); err != nil {
			return err
		}
	}
	in.log.Info("reference document indexed", "collection", col.name, "passages", len(passages))
	return nil
}

func (in *ingester) deleteKeys(ctx context.Context, keys []string) error {
	for start := 0; start < len(keys); start += deleteBatchMax {
		end := start + deleteBatchMax
		if end > len(keys) {
			end = len(keys)
		}
		if err := in.vectors.Delete(ctx, keys[start:end]); err != nil {
			return err
		}
	}
	return nil
}

func vectorKey(sourceKey, contentSHA string, idx int) string {
	sum := sha256.Sum256([]byte(sourceKey))
	return fmt.Sprintf("%s-%s-%05d", hex.EncodeToString(sum[:8]), contentSHA[:12], idx)
}

func optionalString(value string) *string {
	if value == "" {
		return nil
	}
	return aws.String(value)
}

func scopeForKey(col collection, key string) (string, string, error) {
	if col.scope != "federation:*" {
		return col.scope, "", nil
	}
	if !strings.HasPrefix(key, col.prefix) {
		return "", "", fmt.Errorf("federation rulebook key outside collection prefix")
	}
	relative := strings.TrimPrefix(key, col.prefix)
	federation, _, found := strings.Cut(relative, "/")
	federation = strings.ToLower(strings.TrimSpace(federation))
	if !found || federation == "" {
		return "", "", fmt.Errorf("federation rulebook key missing federation id")
	}
	return "federation:" + federation, federation, nil
}

func parseDocumentMetadata(key string, metadata map[string]string) (edition, effectiveDate string, effectiveEpoch int64) {
	edition = strings.TrimSpace(metadata["edition"])
	effectiveDate = strings.TrimSpace(metadata["effective_date"])
	base := path.Base(key)
	if effectiveDate == "" {
		if match := datePattern.FindStringSubmatch(base); len(match) == 2 {
			effectiveDate = match[1]
		} else if match := yearPattern.FindStringSubmatch(base); len(match) == 2 {
			effectiveDate = match[1] + "-01-01"
		}
	}
	if edition == "" {
		if match := yearPattern.FindStringSubmatch(base); len(match) == 2 {
			edition = match[1]
		}
	}
	if effectiveDate != "" {
		if parsed, err := time.Parse("2006-01-02", effectiveDate); err == nil {
			effectiveEpoch = parsed.Unix()
		}
	}
	return edition, effectiveDate, effectiveEpoch
}

func extractPages(filePath string, consume func(int, string) error) (err error) {
	defer func() {
		if recover() != nil {
			err = errors.New("malformed PDF")
		}
	}()
	file, reader, err := pdf.Open(filePath)
	if err != nil {
		return err
	}
	defer file.Close()
	for pageNo := 1; pageNo <= reader.NumPage(); pageNo++ {
		text, err := reader.Page(pageNo).GetPlainText(nil)
		if err != nil {
			return fmt.Errorf("extract page %d: %w", pageNo, err)
		}
		if err := consume(pageNo, text); err != nil {
			return err
		}
	}
	return nil
}

func splitPassages(text string, size, overlap int) []string {
	text = strings.Join(strings.Fields(text), " ")
	if text == "" {
		return nil
	}
	runes := []rune(text)
	var passages []string
	for start := 0; start < len(runes); {
		end := start + size
		if end >= len(runes) {
			passages = append(passages, string(runes[start:]))
			break
		}
		for boundary := end - 1; boundary > start+size/2; boundary-- {
			if runes[boundary] == ' ' {
				end = boundary
				break
			}
		}
		passages = append(passages, strings.TrimSpace(string(runes[start:end])))
		start = end - overlap
		for start < len(runes) && runes[start] == ' ' {
			start++
		}
	}
	return passages
}
