package s3vectors

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	v4 "github.com/aws/aws-sdk-go-v2/aws/signer/v4"
)

type Config struct {
	Region      string
	Bucket      string
	Index       string
	BaseURL     string
	Credentials aws.CredentialsProvider
	HTTP        *http.Client
	Now         func() time.Time
}

type Client struct {
	region      string
	bucket      string
	index       string
	baseURL     string
	credentials aws.CredentialsProvider
	http        *http.Client
	signer      *v4.Signer
	now         func() time.Time
}

type Vector struct {
	Key      string         `json:"key"`
	Values   []float32      `json:"-"`
	Metadata map[string]any `json:"metadata,omitempty"`
}

type Hit struct {
	Key         string
	Text        string
	SourceKey   string
	Edition     string
	EffectiveAt string
	Page        int
	Distance    float64
	Metadata    map[string]any
}

type ListedVector struct {
	Key      string
	Metadata map[string]any
}

func New(cfg Config) *Client {
	baseURL := strings.TrimRight(cfg.BaseURL, "/")
	if baseURL == "" {
		baseURL = fmt.Sprintf("https://s3vectors.%s.api.aws", cfg.Region)
	}
	httpClient := cfg.HTTP
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 60 * time.Second}
	}
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	return &Client{
		region:      cfg.Region,
		bucket:      cfg.Bucket,
		index:       cfg.Index,
		baseURL:     baseURL,
		credentials: cfg.Credentials,
		http:        httpClient,
		signer:      v4.NewSigner(),
		now:         now,
	}
}

func (c *Client) post(ctx context.Context, path string, body any, out any) error {
	encoded, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+path, bytes.NewReader(encoded))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if c.credentials != nil {
		creds, err := c.credentials.Retrieve(ctx)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(encoded)
		if err := c.signer.SignHTTP(ctx, creds, req, hex.EncodeToString(sum[:]), "s3vectors", c.region, c.now()); err != nil {
			return err
		}
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return fmt.Errorf("s3vectors %s failed with status %d", path, resp.StatusCode)
	}
	if out == nil || len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, out)
}

func (c *Client) Query(ctx context.Context, vector []float32, filter map[string]any, topK int) ([]Hit, error) {
	payload := map[string]any{
		"vectorBucketName": c.bucket,
		"indexName":        c.index,
		"queryVector":      map[string]any{"float32": vector},
		"topK":             topK,
		"returnDistance":   true,
		"returnMetadata":   true,
	}
	if len(filter) > 0 {
		payload["filter"] = filter
	}
	var resp struct {
		Vectors []struct {
			Key      string         `json:"key"`
			Distance float64        `json:"distance"`
			Metadata map[string]any `json:"metadata"`
		} `json:"vectors"`
	}
	if err := c.post(ctx, "/QueryVectors", payload, &resp); err != nil {
		return nil, err
	}
	hits := make([]Hit, 0, len(resp.Vectors))
	for _, item := range resp.Vectors {
		effective := stringVal(item.Metadata["effective_date"])
		if effective == "" {
			if epoch := int64Val(item.Metadata["effective_date_epoch"]); epoch > 0 {
				effective = time.Unix(epoch, 0).UTC().Format("2006-01-02")
			}
		}
		hits = append(hits, Hit{
			Key:         item.Key,
			Text:        stringVal(item.Metadata["source_text"]),
			SourceKey:   stringVal(item.Metadata["source_key"]),
			Edition:     stringVal(item.Metadata["edition"]),
			EffectiveAt: effective,
			Page:        int(int64Val(item.Metadata["page"])),
			Distance:    item.Distance,
			Metadata:    item.Metadata,
		})
	}
	return hits, nil
}

func (c *Client) Put(ctx context.Context, vectors []Vector) error {
	if len(vectors) == 0 {
		return nil
	}
	items := make([]map[string]any, 0, len(vectors))
	for _, v := range vectors {
		items = append(items, map[string]any{
			"key":      v.Key,
			"data":     map[string]any{"float32": v.Values},
			"metadata": v.Metadata,
		})
	}
	return c.post(ctx, "/PutVectors", map[string]any{
		"vectorBucketName": c.bucket,
		"indexName":        c.index,
		"vectors":          items,
	}, nil)
}

func (c *Client) Delete(ctx context.Context, keys []string) error {
	if len(keys) == 0 {
		return nil
	}
	return c.post(ctx, "/DeleteVectors", map[string]any{
		"vectorBucketName": c.bucket,
		"indexName":        c.index,
		"keys":             keys,
	}, nil)
}

func (c *Client) List(ctx context.Context) ([]ListedVector, error) {
	var all []ListedVector
	nextToken := ""
	for {
		payload := map[string]any{
			"vectorBucketName": c.bucket,
			"indexName":        c.index,
			"maxResults":       500,
			"returnMetadata":   true,
		}
		if nextToken != "" {
			payload["nextToken"] = nextToken
		}
		var resp struct {
			Vectors []struct {
				Key      string         `json:"key"`
				Metadata map[string]any `json:"metadata"`
			} `json:"vectors"`
			NextToken string `json:"nextToken"`
		}
		if err := c.post(ctx, "/ListVectors", payload, &resp); err != nil {
			return nil, err
		}
		for _, item := range resp.Vectors {
			all = append(all, ListedVector{Key: item.Key, Metadata: item.Metadata})
		}
		if resp.NextToken == "" {
			return all, nil
		}
		nextToken = resp.NextToken
	}
}

func stringVal(value any) string {
	text, _ := value.(string)
	return text
}

func int64Val(value any) int64 {
	switch number := value.(type) {
	case float64:
		return int64(number)
	case int64:
		return number
	case int:
		return int64(number)
	case json.Number:
		parsed, _ := number.Int64()
		return parsed
	}
	return 0
}
