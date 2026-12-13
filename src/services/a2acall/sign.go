package a2acall

import (
	"crypto/ecdsa"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	Audience      = "pl-assistant-a2a"
	IssuerPrefix  = "pl-domain-"
	leewaySeconds = 30
)

type claims struct {
	Domain  string   `json:"domain"`
	Athlete string   `json:"athlete,omitempty"`
	Scope   []string `json:"scope,omitempty"`
	jwt.RegisteredClaims
}

func SignAssertion(key *ecdsa.PrivateKey, domain, person, athlete string, ttl time.Duration, now time.Time) (string, error) {
	if domain == "" {
		return "", errors_domainRequired
	}
	if person == "" {
		return "", errors_personRequired
	}
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	token := jwt.NewWithClaims(jwt.SigningMethodES256, claims{
		Domain:  domain,
		Athlete: athlete,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    IssuerPrefix + domain,
			Audience:  jwt.ClaimStrings{Audience},
			Subject:   person,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
			NotBefore: jwt.NewNumericDate(now.Add(-leewaySeconds * time.Second)),
			ID:        hex.EncodeToString(raw),
		},
	})
	return token.SignedString(key)
}

var (
	errors_domainRequired = errors.New("a2acall: domain is required")
	errors_personRequired = errors.New("a2acall: person is required")
)
