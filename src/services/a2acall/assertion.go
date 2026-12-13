package a2acall

import (
	"context"
	"crypto/ecdsa"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"os"
	"strings"
	"time"
)

const EnvCallerAssertionPrivateKey = "PL_CALLER_ASSERTION_PRIVATE_KEY"

var ErrAssertionKeyUnavailable = errors.New("a2acall: no key to sign the caller assertion")

func NewKeySignerFromEnv(ttl time.Duration) (AssertionSigner, error) {
	raw := strings.TrimSpace(os.Getenv(EnvCallerAssertionPrivateKey))
	if raw == "" {
		if strings.TrimSpace(os.Getenv("LITELLM_API_KEY")) != "" {
			return nil, ErrAssertionKeyUnavailable
		}
		return NoSigner{}, nil
	}
	return NewKeySigner(raw, ttl)
}

type AssertionSigner interface {
	Assertion(ctx context.Context, domain, person, athlete string) (string, error)
}

type KeySigner struct {
	key *ecdsa.PrivateKey
	ttl time.Duration
	now func() time.Time
}

func NewKeySigner(privateKeyPEM string, ttl time.Duration) (*KeySigner, error) {
	key, err := ParseECPrivateKey(privateKeyPEM)
	if err != nil {
		return nil, err
	}
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	return &KeySigner{key: key, ttl: ttl, now: time.Now}, nil
}

func ParseECPrivateKey(pemText string) (*ecdsa.PrivateKey, error) {
	block, _ := pem.Decode([]byte(pemText))
	if block == nil {
		return nil, errors.New("a2acall: private key is not PEM")
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	key, ok := parsed.(*ecdsa.PrivateKey)
	if !ok {
		return nil, errors.New("a2acall: private key is not ECDSA")
	}
	return key, nil
}

func (s *KeySigner) Public() *ecdsa.PublicKey {
	if s == nil || s.key == nil {
		return nil
	}
	return &s.key.PublicKey
}

func (s *KeySigner) Assertion(ctx context.Context, domain, person, athlete string) (string, error) {
	if s == nil || s.key == nil {
		return "", ErrAssertionKeyUnavailable
	}
	return SignAssertion(s.key, domain, person, athlete, s.ttl, s.now())
}

type NoSigner struct{}

func (NoSigner) Assertion(context.Context, string, string, string) (string, error) {
	return "", nil
}
