package store

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
)

type EvaluationObjects struct {
	Client *s3.Client
	Bucket string
}

func evaluationKey(person, template string) string {
	return fmt.Sprintf("template-evaluations/%s/%s.json", url.PathEscape(person), url.PathEscape(template))
}

func (s EvaluationObjects) Get(ctx context.Context, person, template string) (map[string]any, bool, error) {
	return s.get(ctx, evaluationKey(person, template))
}

func (s EvaluationObjects) get(ctx context.Context, key string) (map[string]any, bool, error) {
	output, err := s.Client.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(s.Bucket), Key: aws.String(key)})
	if err != nil {
		var missing *types.NoSuchKey
		if errors.As(err, &missing) {
			return nil, false, nil
		}
		return nil, false, err
	}
	defer output.Body.Close()
	body, err := io.ReadAll(output.Body)
	if err != nil {
		return nil, false, err
	}
	var saved map[string]any
	if err = json.Unmarshal(body, &saved); err != nil {
		return nil, false, err
	}
	return saved, true, nil
}

func (s EvaluationObjects) Put(ctx context.Context, person, template string, saved map[string]any) error {
	return s.put(ctx, evaluationKey(person, template), saved)
}

func (s EvaluationObjects) put(ctx context.Context, key string, saved map[string]any) error {
	body, err := json.Marshal(saved)
	if err != nil {
		return err
	}
	_, err = s.Client.PutObject(ctx, &s3.PutObjectInput{Bucket: aws.String(s.Bucket), Key: aws.String(key), Body: bytes.NewReader(body), ContentType: aws.String("application/json")})
	return err
}
