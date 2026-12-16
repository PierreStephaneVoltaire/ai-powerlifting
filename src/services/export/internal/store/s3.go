package store

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"path"
	"regexp"
	"strings"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

var safeNameRegex = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

type S3Store struct {
	Client   *s3.Client
	Bucket   string
	Prefix   string
}

func NewS3Store(ctx context.Context, bucket, prefix string) (*S3Store, error) {
	cfg, err := config.LoadDefaultConfig(ctx)
	if err != nil {
		return nil, fmt.Errorf("load aws config: %w", err)
	}
	return &S3Store{
		Client: s3.NewFromConfig(cfg),
		Bucket: bucket,
		Prefix: prefix,
	}, nil
}

func sanitizeSegment(segment string) string {
	segment = strings.ToLower(segment)
	segment = safeNameRegex.ReplaceAllString(segment, "-")
	segment = strings.Trim(segment, "-.")
	return segment
}

func (s *S3Store) templateKey(personPK, exportID, version, name string) string {
	safePerson := sanitizeSegment(personPK)
	safeExport := sanitizeSegment(exportID)
	safeName := sanitizeSegment(name)
	return path.Join(s.Prefix, safePerson, safeExport, "v"+version, safeName)
}

func (s *S3Store) PutTemplate(ctx context.Context, personPK, exportID, version, name string, data []byte) error {
	key := s.templateKey(personPK, exportID, version, name)
	_, err := s.Client.PutObject(ctx, &s3.PutObjectInput{
		Bucket: aws.String(s.Bucket),
		Key:    aws.String(key),
		Body:   bytes.NewReader(data),
	})
	return err
}

func (s *S3Store) GetTemplate(ctx context.Context, personPK, exportID, version, name string) ([]byte, error) {
	key := s.templateKey(personPK, exportID, version, name)
	resp, err := s.Client.GetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(s.Bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	return io.ReadAll(resp.Body)
}