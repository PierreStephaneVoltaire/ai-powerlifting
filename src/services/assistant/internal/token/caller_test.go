package token

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"errors"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func callerKey(t *testing.T) *ecdsa.PrivateKey {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func TestCallerAssertionRoundTrip(t *testing.T) {
	key := callerKey(t)
	signer := &CallerSigner{Key: key, TTL: time.Minute, Now: time.Now}
	raw, err := signer.Mint("analytics", []string{"analytics:read"}, "person_1", "athlete_1")
	if err != nil {
		t.Fatal(err)
	}
	verified, err := VerifyCaller(raw, &key.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	if verified.Domain != "analytics" {
		t.Fatalf("domain = %q, want analytics", verified.Domain)
	}
	if verified.Person != "person_1" {
		t.Fatalf("person = %q, want person_1", verified.Person)
	}
	if verified.Athlete != "athlete_1" {
		t.Fatalf("athlete = %q, want athlete_1", verified.Athlete)
	}
	if !verified.Matches("analytics") {
		t.Fatal("Matches should accept the signing domain")
	}
	if verified.Matches("imports") {
		t.Fatal("Matches must not accept a different domain")
	}
}

func TestCallerAssertionRejectsWrongKey(t *testing.T) {
	signer := &CallerSigner{Key: callerKey(t), TTL: time.Minute, Now: time.Now}
	raw, err := signer.Mint("analytics", nil, "person_1", "athlete_1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := VerifyCaller(raw, &callerKey(t).PublicKey); !errors.Is(err, ErrCallerUntrusted) {
		t.Fatalf("error = %v, want ErrCallerUntrusted", err)
	}
}

func TestCallerAssertionRejectsNilKey(t *testing.T) {
	signer := &CallerSigner{Key: callerKey(t), TTL: time.Minute, Now: time.Now}
	raw, err := signer.Mint("analytics", nil, "person_1", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := VerifyCaller(raw, nil); !errors.Is(err, ErrCallerUntrusted) {
		t.Fatalf("error = %v, want ErrCallerUntrusted", err)
	}
}

func TestCallerAssertionRejectsExpired(t *testing.T) {
	key := callerKey(t)
	now := time.Now()
	signer := &CallerSigner{Key: key, TTL: time.Minute, Now: func() time.Time { return now.Add(-2 * time.Minute) }}
	raw, err := signer.Mint("analytics", nil, "person_1", "athlete_1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := VerifyCaller(raw, &key.PublicKey); !errors.Is(err, ErrCallerExpired) {
		t.Fatalf("error = %v, want ErrCallerExpired", err)
	}
}

func TestCallerAssertionRejectsHS256(t *testing.T) {
	claims := CallerClaims{Domain: "analytics", RegisteredClaims: jwt.RegisteredClaims{Subject: "person_1"}}
	raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte("secret"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := VerifyCaller(raw, &callerKey(t).PublicKey); !errors.Is(err, ErrCallerUntrusted) {
		t.Fatalf("error = %v, want ErrCallerUntrusted", err)
	}
}

func TestCallerSignerRejectsEmptyDomain(t *testing.T) {
	signer := &CallerSigner{Key: callerKey(t), TTL: time.Minute, Now: time.Now}
	if _, err := signer.Mint("", nil, "person_1", ""); err == nil {
		t.Fatal("want error for empty domain")
	}
}
