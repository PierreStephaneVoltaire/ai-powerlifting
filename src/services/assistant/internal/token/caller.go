package token

import (
	"crypto/ecdsa"
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	CallerIssuerPrefix = "pl-domain-"
	CallerAudience     = "pl-assistant-a2a"
)

var (
	ErrCallerUntrusted   = errors.New("caller assertion is not trusted")
	ErrCallerExpired     = errors.New("caller assertion has expired")
	ErrCallerWrongMethod = errors.New("caller assertion uses an unexpected signing method")
)

type CallerClaims struct {
	Domain  string   `json:"domain"`
	Athlete string   `json:"athlete,omitempty"`
	Scope   []string `json:"scope,omitempty"`
	jwt.RegisteredClaims
}

type CallerSigner struct {
	Key *ecdsa.PrivateKey
	TTL time.Duration
	Now func() time.Time
}

func NewCallerSigner(pemText string, ttl time.Duration) (*CallerSigner, error) {
	key, err := ParsePrivateKey(pemText)
	if err != nil {
		return nil, err
	}
	return &CallerSigner{Key: key, TTL: ttl, Now: time.Now}, nil
}

func (s *CallerSigner) Mint(domain string, scope []string, person, athlete string) (string, error) {
	if domain == "" {
		return "", errors.New("domain is required")
	}
	now := time.Now()
	if s.Now != nil {
		now = s.Now()
	}
	claims := CallerClaims{
		Domain:  domain,
		Athlete: athlete,
		Scope:   scope,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    CallerIssuerPrefix + domain,
			Audience:  jwt.ClaimStrings{CallerAudience},
			Subject:   person,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.TTL)),
			NotBefore: jwt.NewNumericDate(now.Add(-skew)),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodES256, claims).SignedString(s.Key)
}

const skew = 30 * time.Second

type CallerVerified struct {
	Domain  string
	Person  string
	Athlete string
	Scope   []string
}

func VerifyCaller(raw string, publicKey *ecdsa.PublicKey) (CallerVerified, error) {
	if publicKey == nil {
		return CallerVerified{}, ErrCallerUntrusted
	}
	claims := &CallerClaims{}
	parsed, err := jwt.ParseWithClaims(raw, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodECDSA); !ok {
			return nil, ErrCallerWrongMethod
		}
		return publicKey, nil
	}, jwt.WithValidMethods([]string{"ES256"}))
	if err != nil {
		if errors.Is(err, jwt.ErrTokenExpired) {
			return CallerVerified{}, ErrCallerExpired
		}
		return CallerVerified{}, ErrCallerUntrusted
	}
	if !parsed.Valid {
		return CallerVerified{}, ErrCallerUntrusted
	}
	return CallerVerified{
		Domain:  claims.Domain,
		Person:  claims.Subject,
		Athlete: claims.Athlete,
		Scope:   claims.Scope,
	}, nil
}

func (v CallerVerified) Matches(domain string) bool {
	return domain != "" && v.Domain == domain
}
